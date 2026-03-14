import EventKit
import Foundation

// Usage: reminders-helper [command] [list:<listName>] [completed:<true|false|all>] [limit:<n>] [name:<reminderName>]
let store = EKEventStore()

let semaphore = DispatchSemaphore(value: 0)
var accessGranted = false

store.requestAccess(to: .reminder) { (granted: Bool, _: Error?) in
    accessGranted = granted
    semaphore.signal()
}
semaphore.wait()

guard accessGranted else {
    print("ERROR: Reminders access not granted")
    exit(1)
}

// Parse arguments
var listName: String? = nil
var completedFilter: String = "all"
var limit = 20
var command = "get"
var reminderName: String? = nil
var newName: String? = nil
var newDueDate: String? = nil
var newNotes: String? = nil

for arg in CommandLine.arguments.dropFirst() {
    if arg.hasPrefix("list:") {
        listName = String(arg.dropFirst(5))
    } else if arg.hasPrefix("completed:") {
        completedFilter = String(arg.dropFirst(10))
    } else if arg.hasPrefix("limit:") {
        limit = Int(String(arg.dropFirst(6))) ?? 20
    } else if arg.hasPrefix("name:") {
        reminderName = String(arg.dropFirst(5))
    } else if arg.hasPrefix("newName:") {
        newName = String(arg.dropFirst(8))
    } else if arg.hasPrefix("newDueDate:") {
        newDueDate = String(arg.dropFirst(11))
    } else if arg.hasPrefix("newNotes:") {
        newNotes = String(arg.dropFirst(9))
    } else if arg == "lists" {
        command = "lists"
    } else if arg == "complete" {
        command = "complete"
    } else if arg == "delete" {
        command = "delete"
    } else if arg == "edit" {
        command = "edit"
    } else if arg == "create" {
        command = "create"
    } else if arg == "create_list" {
        command = "create_list"
    }
}

if command == "lists" {
    let calendars = store.calendars(for: .reminder)
    for cal in calendars {
        print(cal.title)
    }
    exit(0)
}

if command == "create_list" {
    guard let rName = reminderName else {
        print("ERROR: name: argument is required for create_list")
        exit(1)
    }
    let newList = EKCalendar(for: .reminder, eventStore: store)
    newList.title = rName
    if let defaultCal = store.defaultCalendarForNewReminders() {
        newList.source = defaultCal.source
    } else if let localSource = store.sources.first(where: { $0.sourceType == .local }) {
        newList.source = localSource
    }
    do {
        try store.saveCalendar(newList, commit: true)
        print("Created list: \(rName)")
    } catch {
        print("ERROR: Failed to create list: \(error.localizedDescription)")
        exit(1)
    }
    exit(0)
}

// Handle create command
if command == "create" {
    guard let rName = reminderName else {
        print("ERROR: name: argument is required for create")
        exit(1)
    }
    let targetCal: EKCalendar
    if let ln = listName {
        guard let cal = store.calendars(for: .reminder).first(where: { $0.title == ln }) else {
            print("ERROR: List \"\(ln)\" not found")
            exit(1)
        }
        targetCal = cal
    } else {
        guard let cal = store.defaultCalendarForNewReminders() else {
            print("ERROR: No default reminders calendar")
            exit(1)
        }
        targetCal = cal
    }
    let reminder = EKReminder(eventStore: store)
    reminder.title = rName
    reminder.calendar = targetCal
    if let dd = newDueDate, !dd.isEmpty {
        var parsedDate: Date?

        // Prefer ISO 8601 parsing (supports timezone/offset and fractional seconds)
        let isoFormatter = ISO8601DateFormatter()
        isoFormatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        parsedDate = isoFormatter.date(from: dd)

        // Fallback to legacy fixed format to preserve existing behavior
        if parsedDate == nil {
            let legacyFormatter = DateFormatter()
            legacyFormatter.dateFormat = "yyyy-MM-dd'T'HH:mm:ss"
            legacyFormatter.locale = Locale(identifier: "en_US_POSIX")
            parsedDate = legacyFormatter.date(from: dd)
        }

        guard let date = parsedDate else {
            print("ERROR: Invalid due date format. Use ISO 8601, e.g. 2025-01-20T09:00:00Z")
            exit(1)
        }

        reminder.dueDateComponents = Calendar.current.dateComponents([.year, .month, .day, .hour, .minute], from: date)
    }
    if let nn = newNotes, !nn.isEmpty {
        reminder.notes = nn
    }
    do {
        try store.save(reminder, commit: true)
        print("Reminder created: \(rName) in list \(targetCal.title)")
    } catch {
        print("ERROR: Failed to create reminder: \(error.localizedDescription)")
        exit(1)
    }
    exit(0)
}

// Helper: fetch reminders synchronously
func fetchAllReminders(in calendars: [EKCalendar]?) -> [EKReminder] {
    let pred = store.predicateForReminders(in: calendars)
    var result: [EKReminder]? = nil
    let sem = DispatchSemaphore(value: 0)
    store.fetchReminders(matching: pred) { fetched in
        result = fetched
        sem.signal()
    }
    sem.wait()
    return result ?? []
}

// Resolve target calendars
let targetCalendars: [EKCalendar]?
if let name = listName {
    let matched = store.calendars(for: .reminder).filter { $0.title == name }
    if matched.isEmpty {
        print("ERROR: List \"\(name)\" not found")
        exit(1)
    }
    targetCalendars = matched
} else {
    targetCalendars = nil
}

// Handle complete/delete/edit commands
if command == "complete" || command == "delete" || command == "edit" {
    guard let rName = reminderName else {
        print("ERROR: name: argument is required for \(command)")
        exit(1)
    }
    let all = fetchAllReminders(in: targetCalendars)
    guard let match = all.first(where: { $0.title == rName }) else {
        print("ERROR: Reminder \"\(rName)\" not found\(listName != nil ? " in list \"\(listName!)\"" : "")")
        exit(1)
    }
    if command == "complete" {
        match.isCompleted = true
        do {
            try store.save(match, commit: true)
            print("Reminder \"\(rName)\" in list \"\(match.calendar.title)\" marked as completed")
        } catch {
            print("ERROR: Failed to complete reminder: \(error.localizedDescription)")
            exit(1)
        }
    } else if command == "delete" {
        let calTitle = match.calendar.title
        do {
            try store.remove(match, commit: true)
            print("Reminder \"\(rName)\" deleted from list \"\(calTitle)\"")
        } catch {
            print("ERROR: Failed to delete reminder: \(error.localizedDescription)")
            exit(1)
        }
    } else if command == "edit" {
        if let nn = newName {
            match.title = nn
        }
        if let nd = newDueDate {
            if nd.isEmpty {
                match.dueDateComponents = nil
            } else {
                let fmt = DateFormatter()
                fmt.dateFormat = "yyyy-MM-dd'T'HH:mm:ss"
                fmt.locale = Locale(identifier: "en_US_POSIX")
                if let date = fmt.date(from: nd) {
                    match.dueDateComponents = Calendar.current.dateComponents([.year, .month, .day, .hour, .minute], from: date)
                }
            }
        }
        if let nn = newNotes {
            match.notes = nn.isEmpty ? nil : nn
        }
        do {
            try store.save(match, commit: true)
            print("Reminder updated successfully")
        } catch {
            print("ERROR: Failed to edit reminder: \(error.localizedDescription)")
            exit(1)
        }
    }
    exit(0)
}

// Get reminders
let allReminders = fetchAllReminders(in: targetCalendars)

var count = 0
for r in allReminders {
    if completedFilter == "true" && !r.isCompleted { continue }
    if completedFilter == "false" && r.isCompleted { continue }

    let calName = r.calendar.title
    let name = r.title ?? ""
    let completed = r.isCompleted ? "true" : "false"

    var dueDate = ""
    if let dc = r.dueDateComponents, let date = Calendar.current.date(from: dc) {
        let fmt = DateFormatter()
        fmt.dateFormat = "yyyy-MM-dd HH:mm"
        dueDate = fmt.string(from: date)
    }

    let notes = (r.notes ?? "").replacingOccurrences(of: "\n", with: " ")
    print("\(calName)|\(name)|\(completed)|\(dueDate)|\(notes)")

    count += 1
    if count >= limit { break }
}
