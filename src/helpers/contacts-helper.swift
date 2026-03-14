import Contacts
import Foundation

// Usage: contacts-helper search <query>
// Searches contacts by name and returns matching names, phone numbers, and emails.

let store = CNContactStore()
let semaphore = DispatchSemaphore(value: 0)
var accessGranted = false

store.requestAccess(for: .contacts) { (granted: Bool, _: Error?) in
    accessGranted = granted
    semaphore.signal()
}
semaphore.wait()

guard accessGranted else {
    print("ERROR: Contacts access not granted")
    exit(1)
}

guard CommandLine.arguments.count >= 3 else {
    print("ERROR: Usage: contacts-helper search <query>")
    exit(1)
}

let command = CommandLine.arguments[1]
let query = CommandLine.arguments[2]

if command == "search" {
    let keysToFetch: [CNKeyDescriptor] = [
        CNContactGivenNameKey as CNKeyDescriptor,
        CNContactFamilyNameKey as CNKeyDescriptor,
        CNContactPhoneNumbersKey as CNKeyDescriptor,
        CNContactEmailAddressesKey as CNKeyDescriptor,
    ]

    let predicate = CNContact.predicateForContacts(matchingName: query)
    do {
        let contacts = try store.unifiedContacts(matching: predicate, keysToFetch: keysToFetch)
        if contacts.isEmpty {
            print("No contacts found matching \"\(query)\"")
            exit(0)
        }
        for contact in contacts {
            let fullName = "\(contact.givenName) \(contact.familyName)".trimmingCharacters(in: .whitespaces)
            let phones = contact.phoneNumbers.map { "\($0.label?.replacingOccurrences(of: "_$!<", with: "").replacingOccurrences(of: ">!$_", with: "") ?? "Phone"): \($0.value.stringValue)" }
            let emails = contact.emailAddresses.map { String($0.value) }
            let phoneStr = phones.joined(separator: ", ")
            let emailStr = emails.joined(separator: ", ")
            print("\(fullName)|\(phoneStr)|\(emailStr)")
        }
    } catch {
        print("ERROR: \(error.localizedDescription)")
        exit(1)
    }
}
