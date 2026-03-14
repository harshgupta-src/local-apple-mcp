import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { execFile } from "child_process";
import { promisify } from "util";
import { fileURLToPath } from "url";
import { dirname, join } from "path";

const execFileAsync = promisify(execFile);
const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const CONTACTS_HELPER = join(__dirname, "..", "contacts-helper");

export function registerContactsTools(server: McpServer): void {
  // ── Search Contacts ──────────────────────────────────────────────────────────
  server.tool(
    "search_contacts",
    "Search for contacts in Apple Contacts by name. Returns matching names, phone numbers, emails, organization, job title, and notes.",
    {
      query: z.string().describe("Name or partial name to search for."),
    },
    async ({ query }) => {
      try {
        const { stdout, stderr } = await execFileAsync(CONTACTS_HELPER, [
          "search",
          `query:${query}`,
        ]);
        if (stderr && stderr.trim()) throw new Error(stderr.trim());
        const result = stdout.trim();
        if (!result || result.startsWith("No contacts found")) {
          return {
            content: [{ type: "text", text: `No contacts found matching "${query}".` }],
          };
        }

        const lines = result.split("\n").filter((l) => l.trim());
        const contacts = lines.map((line, i) => {
          const [name, phones, emails, org, title] = line.split("|");
          let entry = `${i + 1}. ${name}`;
          if (phones && phones.trim()) entry += `\n   Phone: ${phones}`;
          if (emails && emails.trim()) entry += `\n   Email: ${emails}`;
          if (org && org.trim()) entry += `\n   Organization: ${org}`;
          if (title && title.trim()) entry += `\n   Title: ${title}`;
          return entry;
        });

        return {
          content: [
            {
              type: "text",
              text: `Found ${contacts.length} contact(s):\n\n${contacts.join("\n\n")}`,
            },
          ],
        };
      } catch (error) {
        const errMsg = error instanceof Error ? error.message : String(error);
        return {
          content: [{ type: "text", text: `Failed to search contacts: ${errMsg}` }],
          isError: true,
        };
      }
    }
  );

  // ── Create Contact ───────────────────────────────────────────────────────────
  server.tool(
    "create_contact",
    "Create a new contact in Apple Contacts.",
    {
      givenName: z.string().optional().describe("First name of the contact."),
      familyName: z.string().optional().describe("Last name of the contact."),
      phone: z.string().optional().describe("Phone number to add."),
      phoneLabel: z
        .string()
        .optional()
        .describe('Label for the phone number (e.g. "mobile", "home", "work"). Defaults to mobile.'),
      email: z.string().optional().describe("Email address to add."),
      emailLabel: z
        .string()
        .optional()
        .describe('Label for the email (e.g. "home", "work"). Defaults to home.'),
      organization: z.string().optional().describe("Company or organization name."),
      jobTitle: z.string().optional().describe("Job title."),
    },
    async ({ givenName, familyName, phone, phoneLabel, email, emailLabel, organization, jobTitle }) => {
      if (!givenName && !familyName) {
        return {
          content: [{ type: "text", text: "At least one of givenName or familyName is required." }],
          isError: true,
        };
      }

      const args = ["create"];
      if (givenName) args.push(`givenName:${givenName}`);
      if (familyName) args.push(`familyName:${familyName}`);
      if (phone) args.push(`phone:${phone}`);
      if (phoneLabel) args.push(`phoneLabel:${phoneLabel}`);
      if (email) args.push(`email:${email}`);
      if (emailLabel) args.push(`emailLabel:${emailLabel}`);
      if (organization) args.push(`organization:${organization}`);
      if (jobTitle) args.push(`jobTitle:${jobTitle}`);

      try {
        const { stdout, stderr } = await execFileAsync(CONTACTS_HELPER, args);
        const result = (stdout || stderr).trim();
        return {
          content: [{ type: "text", text: result }],
          isError: result.startsWith("ERROR:"),
        };
      } catch (error) {
        const errMsg = error instanceof Error ? error.message : String(error);
        return {
          content: [{ type: "text", text: `Failed to create contact: ${errMsg}` }],
          isError: true,
        };
      }
    }
  );

  // ── Update Contact ───────────────────────────────────────────────────────────
  server.tool(
    "update_contact",
    "Update an existing contact in Apple Contacts. Searches by name to find the contact, then applies the specified changes.",
    {
      query: z
        .string()
        .describe("Name to search for to find the contact to update."),
      newGivenName: z.string().optional().describe("New first name."),
      newFamilyName: z.string().optional().describe("New last name."),
      addPhone: z.string().optional().describe("Phone number to add to the contact."),
      addPhoneLabel: z
        .string()
        .optional()
        .describe('Label for the new phone number (e.g. "mobile", "home", "work"). Defaults to mobile.'),
      addEmail: z.string().optional().describe("Email address to add to the contact."),
      addEmailLabel: z
        .string()
        .optional()
        .describe('Label for the new email (e.g. "home", "work"). Defaults to home.'),
      newOrganization: z.string().optional().describe("New company or organization name."),
      newJobTitle: z.string().optional().describe("New job title."),
    },
    async ({ query, newGivenName, newFamilyName, addPhone, addPhoneLabel, addEmail, addEmailLabel, newOrganization, newJobTitle }) => {
      if (
        newGivenName === undefined &&
        newFamilyName === undefined &&
        addPhone === undefined &&
        addEmail === undefined &&
        newOrganization === undefined &&
        newJobTitle === undefined
      ) {
        return {
          content: [
            { type: "text", text: "No updates provided. Please specify at least one field to change." },
          ],
          isError: true,
        };
      }

      const args = ["update", `query:${query}`];
      if (newGivenName !== undefined) args.push(`newGivenName:${newGivenName}`);
      if (newFamilyName !== undefined) args.push(`newFamilyName:${newFamilyName}`);
      if (addPhone !== undefined) args.push(`addPhone:${addPhone}`);
      if (addPhoneLabel !== undefined) args.push(`addPhoneLabel:${addPhoneLabel}`);
      if (addEmail !== undefined) args.push(`addEmail:${addEmail}`);
      if (addEmailLabel !== undefined) args.push(`addEmailLabel:${addEmailLabel}`);
      if (newOrganization !== undefined) args.push(`newOrganization:${newOrganization}`);
      if (newJobTitle !== undefined) args.push(`newJobTitle:${newJobTitle}`);

      try {
        const { stdout, stderr } = await execFileAsync(CONTACTS_HELPER, args);
        const result = (stdout || stderr).trim();
        return {
          content: [{ type: "text", text: result }],
          isError: result.startsWith("ERROR:"),
        };
      } catch (error) {
        const errMsg = error instanceof Error ? error.message : String(error);
        return {
          content: [{ type: "text", text: `Failed to update contact: ${errMsg}` }],
          isError: true,
        };
      }
    }
  );

  // ── Delete Contact ───────────────────────────────────────────────────────────
  server.tool(
    "delete_contact",
    "Delete a contact from Apple Contacts. Searches by name to find the contact to delete.",
    {
      query: z.string().describe("Name to search for to find the contact to delete."),
    },
    async ({ query }) => {
      try {
        const { stdout, stderr } = await execFileAsync(CONTACTS_HELPER, [
          "delete",
          `query:${query}`,
        ]);
        const result = (stdout || stderr).trim();
        return {
          content: [{ type: "text", text: result }],
          isError: result.startsWith("ERROR:"),
        };
      } catch (error) {
        const errMsg = error instanceof Error ? error.message : String(error);
        return {
          content: [{ type: "text", text: `Failed to delete contact: ${errMsg}` }],
          isError: true,
        };
      }
    }
  );
}
