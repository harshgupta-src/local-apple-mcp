import Contacts
import Foundation

// Usage:
//   contacts-helper search query:<text>
//   contacts-helper create givenName:<name> familyName:<name> phone:<number> phoneLabel:<label> email:<addr> emailLabel:<label> organization:<org> jobTitle:<title>
//   contacts-helper update query:<text> newGivenName:<name> newFamilyName:<name> addPhone:<number> addPhoneLabel:<label> addEmail:<addr> addEmailLabel:<label> newOrganization:<org> newJobTitle:<title>
//   contacts-helper delete query:<text>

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

// Parse arguments
var command = "search"
var query: String? = nil
var givenName: String? = nil
var familyName: String? = nil
var phone: String? = nil
var phoneLabel: String? = nil
var email: String? = nil
var emailLabel: String? = nil
var organization: String? = nil
var jobTitle: String? = nil
var newGivenName: String? = nil
var newFamilyName: String? = nil
var addPhone: String? = nil
var addPhoneLabel: String? = nil
var addEmail: String? = nil
var addEmailLabel: String? = nil
var newOrganization: String? = nil
var newJobTitle: String? = nil
for arg in CommandLine.arguments.dropFirst() {
    if arg.hasPrefix("query:") {
        query = String(arg.dropFirst(6))
    } else if arg.hasPrefix("givenName:") {
        givenName = String(arg.dropFirst(10))
    } else if arg.hasPrefix("familyName:") {
        familyName = String(arg.dropFirst(11))
    } else if arg.hasPrefix("phone:") {
        phone = String(arg.dropFirst(6))
    } else if arg.hasPrefix("phoneLabel:") {
        phoneLabel = String(arg.dropFirst(11))
    } else if arg.hasPrefix("email:") {
        email = String(arg.dropFirst(6))
    } else if arg.hasPrefix("emailLabel:") {
        emailLabel = String(arg.dropFirst(11))
    } else if arg.hasPrefix("organization:") {
        organization = String(arg.dropFirst(13))
    } else if arg.hasPrefix("jobTitle:") {
        jobTitle = String(arg.dropFirst(9))
    } else if arg.hasPrefix("newGivenName:") {
        newGivenName = String(arg.dropFirst(13))
    } else if arg.hasPrefix("newFamilyName:") {
        newFamilyName = String(arg.dropFirst(14))
    } else if arg.hasPrefix("addPhone:") {
        addPhone = String(arg.dropFirst(9))
    } else if arg.hasPrefix("addPhoneLabel:") {
        addPhoneLabel = String(arg.dropFirst(14))
    } else if arg.hasPrefix("addEmail:") {
        addEmail = String(arg.dropFirst(9))
    } else if arg.hasPrefix("addEmailLabel:") {
        addEmailLabel = String(arg.dropFirst(14))
    } else if arg.hasPrefix("newOrganization:") {
        newOrganization = String(arg.dropFirst(16))
    } else if arg.hasPrefix("newJobTitle:") {
        newJobTitle = String(arg.dropFirst(12))
    } else if arg == "search" || arg == "create" || arg == "update" || arg == "delete" {
        command = arg
    }
}

let allKeysToFetch: [CNKeyDescriptor] = [
    CNContactGivenNameKey as CNKeyDescriptor,
    CNContactFamilyNameKey as CNKeyDescriptor,
    CNContactPhoneNumbersKey as CNKeyDescriptor,
    CNContactEmailAddressesKey as CNKeyDescriptor,
    CNContactOrganizationNameKey as CNKeyDescriptor,
    CNContactJobTitleKey as CNKeyDescriptor,
    CNContactIdentifierKey as CNKeyDescriptor,
]

func cleanLabel(_ label: String?) -> String {
    guard let l = label else { return "other" }
    return l.replacingOccurrences(of: "_$!<", with: "").replacingOccurrences(of: ">!$_", with: "")
}

func formatContact(_ contact: CNContact) -> String {
    let fullName = "\(contact.givenName) \(contact.familyName)".trimmingCharacters(in: .whitespaces)
    let phones = contact.phoneNumbers.map { "\(cleanLabel($0.label)): \($0.value.stringValue)" }
    let emails = contact.emailAddresses.map { String($0.value) }
    let phoneStr = phones.joined(separator: ", ")
    let emailStr = emails.joined(separator: ", ")
    let org = contact.organizationName
    let title = contact.jobTitle
    return "\(fullName)|\(phoneStr)|\(emailStr)|\(org)|\(title)"
}

func searchContacts(_ searchQuery: String) throws -> [CNContact] {
    let predicate = CNContact.predicateForContacts(matchingName: searchQuery)
    return try store.unifiedContacts(matching: predicate, keysToFetch: allKeysToFetch)
}

// ── Search ──────────────────────────────────────────────────────────────────────
if command == "search" {
    guard let q = query else {
        print("ERROR: query: argument is required for search")
        exit(1)
    }
    do {
        let contacts = try searchContacts(q)
        if contacts.isEmpty {
            print("No contacts found matching \"\(q)\"")
            exit(0)
        }
        for contact in contacts {
            print(formatContact(contact))
        }
    } catch {
        print("ERROR: \(error.localizedDescription)")
        exit(1)
    }
    exit(0)
}

// ── Create ──────────────────────────────────────────────────────────────────────
if command == "create" {
    let contact = CNMutableContact()

    if let gn = givenName { contact.givenName = gn }
    if let fn = familyName { contact.familyName = fn }

    if givenName == nil && familyName == nil {
        print("ERROR: At least one of givenName: or familyName: is required")
        exit(1)
    }

    if let p = phone {
        let label = phoneLabel ?? CNLabelPhoneNumberMobile
        contact.phoneNumbers.append(CNLabeledValue(label: label, value: CNPhoneNumber(stringValue: p)))
    }
    if let e = email {
        let label = emailLabel ?? CNLabelHome
        contact.emailAddresses.append(CNLabeledValue(label: label, value: e as NSString))
    }
    if let org = organization { contact.organizationName = org }
    if let jt = jobTitle { contact.jobTitle = jt }

    let saveRequest = CNSaveRequest()
    saveRequest.add(contact, toContainerWithIdentifier: nil)
    do {
        try store.execute(saveRequest)
        let fullName = "\(contact.givenName) \(contact.familyName)".trimmingCharacters(in: .whitespaces)
        print("Contact created: \(fullName)")
    } catch {
        print("ERROR: Failed to create contact: \(error.localizedDescription)")
        exit(1)
    }
    exit(0)
}

// ── Update ──────────────────────────────────────────────────────────────────────
if command == "update" {
    guard let q = query else {
        print("ERROR: query: argument is required for update")
        exit(1)
    }

    do {
        let contacts = try searchContacts(q)
        guard let first = contacts.first else {
            print("ERROR: No contact found matching \"\(q)\"")
            exit(1)
        }
        if contacts.count > 1 {
            print("WARNING: Multiple contacts match \"\(q)\", updating the first: \(first.givenName) \(first.familyName)")
        }
        let mutable = first.mutableCopy() as! CNMutableContact

        if let gn = newGivenName { mutable.givenName = gn }
        if let fn = newFamilyName { mutable.familyName = fn }
        if let p = addPhone {
            let label = addPhoneLabel ?? CNLabelPhoneNumberMobile
            mutable.phoneNumbers.append(CNLabeledValue(label: label, value: CNPhoneNumber(stringValue: p)))
        }
        if let e = addEmail {
            let label = addEmailLabel ?? CNLabelHome
            mutable.emailAddresses.append(CNLabeledValue(label: label, value: e as NSString))
        }
        if let org = newOrganization { mutable.organizationName = org }
        if let jt = newJobTitle { mutable.jobTitle = jt }

        let saveRequest = CNSaveRequest()
        saveRequest.update(mutable)
        try store.execute(saveRequest)
        let fullName = "\(mutable.givenName) \(mutable.familyName)".trimmingCharacters(in: .whitespaces)
        print("Contact updated: \(fullName)")
    } catch {
        print("ERROR: Failed to update contact: \(error.localizedDescription)")
        exit(1)
    }
    exit(0)
}

// ── Delete ──────────────────────────────────────────────────────────────────────
if command == "delete" {
    guard let q = query else {
        print("ERROR: query: argument is required for delete")
        exit(1)
    }

    do {
        let contacts = try searchContacts(q)
        guard let first = contacts.first else {
            print("ERROR: No contact found matching \"\(q)\"")
            exit(1)
        }
        if contacts.count > 1 {
            print("WARNING: Multiple contacts match \"\(q)\", deleting the first: \(first.givenName) \(first.familyName)")
        }
        let mutable = first.mutableCopy() as! CNMutableContact

        let saveRequest = CNSaveRequest()
        saveRequest.delete(mutable)
        try store.execute(saveRequest)
        let fullName = "\(first.givenName) \(first.familyName)".trimmingCharacters(in: .whitespaces)
        print("Contact deleted: \(fullName)")
    } catch {
        print("ERROR: Failed to delete contact: \(error.localizedDescription)")
        exit(1)
    }
    exit(0)
}

print("ERROR: Unknown command: \(command)")
exit(1)
