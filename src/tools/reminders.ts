import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { runAppleScript, escapeAppleScriptString } from "../utils/applescript.js";

export function registerRemindersTools(server: McpServer): void {
  // ── List Reminder Lists ──────────────────────────────────────────────────────
  server.tool(
    "get_reminder_lists",
    "List all reminder lists in Apple Reminders.",
    {},
    async () => {
      const script = `
tell application "Reminders"
  set listNames to {}
  repeat with l in lists
    set end of listNames to (name of l)
  end repeat
  set AppleScript's text item delimiters to linefeed
  set result to listNames as text
  set AppleScript's text item delimiters to ""
  return result
end tell`;

      try {
        const result = await runAppleScript(script);
        const lists = result.split("\n").filter((l) => l.trim());
        return {
          content: [
            {
              type: "text",
              text:
                lists.length > 0
                  ? `Reminder lists:\n${lists.map((l, i) => `${i + 1}. ${l}`).join("\n")}`
                  : "No reminder lists found.",
            },
          ],
        };
      } catch (error) {
        const errMsg = error instanceof Error ? error.message : String(error);
        return {
          content: [{ type: "text", text: `Failed to list reminder lists: ${errMsg}` }],
          isError: true,
        };
      }
    }
  );

  // ── Create Reminder List ─────────────────────────────────────────────────────
  server.tool(
    "create_reminder_list",
    "Create a new reminder list in Apple Reminders.",
    {
      name: z.string().describe("Name of the new reminder list."),
    },
    async ({ name }) => {
      const safeName = escapeAppleScriptString(name);
      const script = `
tell application "Reminders"
  set newList to make new list with properties {name:"${safeName}"}
  return "Created list: " & name of newList
end tell`;

      try {
        const result = await runAppleScript(script);
        return {
          content: [{ type: "text", text: result }],
        };
      } catch (error) {
        const errMsg = error instanceof Error ? error.message : String(error);
        return {
          content: [{ type: "text", text: `Failed to create list: ${errMsg}` }],
          isError: true,
        };
      }
    }
  );

  // ── Get Reminders ────────────────────────────────────────────────────────────
  server.tool(
    "get_reminders",
    "Get reminders from Apple Reminders, optionally filtered by list and completion status.",
    {
      listName: z
        .string()
        .optional()
        .describe("Name of the reminder list to fetch from. If omitted, fetches from all lists."),
      completed: z
        .boolean()
        .optional()
        .describe(
          "Filter by completion: true for completed, false for incomplete. Omit to get both."
        ),
      limit: z
        .number()
        .int()
        .min(1)
        .max(100)
        .default(20)
        .describe("Maximum number of reminders to return (default 20)."),
    },
    async ({ listName, completed, limit }) => {
      const listSelector = listName
        ? `list "${escapeAppleScriptString(listName)}"`
        : `every list`;

      let completedFilter = "";
      if (completed === true) completedFilter = "whose completed is true";
      else if (completed === false) completedFilter = "whose completed is false";

      const script = `
tell application "Reminders"
  set reminderList to {}
  
  if "${listName ? "specific" : "all"}" is "specific" then
    set targetLists to {${listSelector}}
  else
    set targetLists to every list
  end if
  
  repeat with l in targetLists
    set listName to name of l
    set theReminders to reminders ${completedFilter} of l
    repeat with r in theReminders
      set rName to name of r
      set rCompleted to completed of r as string
      set rDueDate to ""
      try
        set rDueDate to (due date of r) as string
        if rDueDate is missing value then set rDueDate to ""
      end try
      set rBody to ""
      try
        set rBody to body of r
        if rBody is missing value then set rBody to ""
      end try
      set end of reminderList to (listName & "|" & rName & "|" & rCompleted & "|" & rDueDate & "|" & rBody)
      if (count of reminderList) ≥ ${limit} then exit repeat
    end repeat
    if (count of reminderList) ≥ ${limit} then exit repeat
  end repeat
  
  set AppleScript's text item delimiters to linefeed
  set result to reminderList as text
  set AppleScript's text item delimiters to ""
  return result
end tell`;

      try {
        const result = await runAppleScript(script);
        if (!result || result.trim() === "") {
          return {
            content: [
              {
                type: "text",
                text: `No reminders found${listName ? ` in list "${listName}"` : ""}${completed !== undefined ? ` (${completed ? "completed" : "incomplete"})` : ""}.`,
              },
            ],
          };
        }

        const lines = result.split("\n").filter((l) => l.trim());
        const reminders = lines.slice(0, limit).map((line, i) => {
          const [list, name, isCompleted, dueDate, body] = line.split("|");
          const status = isCompleted === "true" ? "✅" : "⬜";
          let entry = `${i + 1}. ${status} [${list}] ${name}`;
          if (dueDate && dueDate.trim()) entry += `\n   Due: ${dueDate.trim()}`;
          if (body && body.trim()) entry += `\n   Notes: ${body.trim().slice(0, 100)}`;
          return entry;
        });

        return {
          content: [
            {
              type: "text",
              text: `Reminders (${reminders.length}):\n\n${reminders.join("\n\n")}`,
            },
          ],
        };
      } catch (error) {
        const errMsg = error instanceof Error ? error.message : String(error);
        return {
          content: [{ type: "text", text: `Failed to get reminders: ${errMsg}` }],
          isError: true,
        };
      }
    }
  );

  // ── Create Reminder ──────────────────────────────────────────────────────────
  server.tool(
    "create_reminder",
    "Create a new reminder in Apple Reminders.",
    {
      name: z.string().describe("Name/title of the reminder."),
      listName: z
        .string()
        .optional()
        .describe('Name of the list to add the reminder to. Defaults to "Reminders".'),
      dueDate: z
        .string()
        .optional()
        .describe('Due date/time in ISO 8601 format (e.g. "2025-01-20T09:00:00").'),
      notes: z.string().optional().describe("Additional notes for the reminder."),
    },
    async ({ name, listName, dueDate, notes }) => {
      const safeName = escapeAppleScriptString(name);
      const safeNotes = notes ? escapeAppleScriptString(notes) : "";

      const listSelector = listName
        ? `list "${escapeAppleScriptString(listName)}"`
        : `default list`;

      const dueDateScript = dueDate
        ? `set due date of newReminder to date "${formatDateForAppleScript(dueDate)}"`
        : "";

      const notesScript = safeNotes
        ? `set body of newReminder to "${safeNotes}"`
        : "";

      const script = `
tell application "Reminders"
  set targetList to ${listSelector}
  set newReminder to make new reminder in targetList with properties {name:"${safeName}"}
  ${dueDateScript}
  ${notesScript}
  return "Reminder created: " & name of newReminder
end tell`;

      try {
        const result = await runAppleScript(script);
        return {
          content: [{ type: "text", text: result }],
        };
      } catch (error) {
        const errMsg = error instanceof Error ? error.message : String(error);
        return {
          content: [{ type: "text", text: `Failed to create reminder: ${errMsg}` }],
          isError: true,
        };
      }
    }
  );

  // ── Complete Reminder ────────────────────────────────────────────────────────
  server.tool(
    "complete_reminder",
    "Mark a reminder as completed (check it off) in Apple Reminders.",
    {
      name: z.string().describe("Name of the reminder to complete."),
      listName: z
        .string()
        .optional()
        .describe("Name of the list containing the reminder. If omitted, searches all lists."),
    },
    async ({ name, listName }) => {
      const safeName = escapeAppleScriptString(name);

      const script = listName
        ? `
tell application "Reminders"
  set targetList to list "${escapeAppleScriptString(listName)}"
  set matchingReminders to reminders whose name is "${safeName}" of targetList
  if (count of matchingReminders) > 0 then
    set completed of (first item of matchingReminders) to true
    return "Reminder \\"${safeName}\\" marked as completed"
  else
    return "Error: Reminder \\"${safeName}\\" not found in list \\"${escapeAppleScriptString(listName)}\\""
  end if
end tell`
        : `
tell application "Reminders"
  set foundReminder to false
  repeat with l in lists
    set matchingReminders to reminders whose name is "${safeName}" and completed is false of l
    if (count of matchingReminders) > 0 then
      set completed of (first item of matchingReminders) to true
      set foundReminder to true
      return "Reminder \\"${safeName}\\" in list \\"" & (name of l) & "\\" marked as completed"
    end if
  end repeat
  if not foundReminder then
    return "Error: Incomplete reminder \\"${safeName}\\" not found in any list"
  end if
end tell`;

      try {
        const result = await runAppleScript(script);
        return {
          content: [{ type: "text", text: result }],
          isError: result.startsWith("Error:"),
        };
      } catch (error) {
        const errMsg = error instanceof Error ? error.message : String(error);
        return {
          content: [{ type: "text", text: `Failed to complete reminder: ${errMsg}` }],
          isError: true,
        };
      }
    }
  );

  // ── Edit Reminder ────────────────────────────────────────────────────────────
  server.tool(
    "edit_reminder",
    "Edit an existing reminder in Apple Reminders.",
    {
      name: z.string().describe("Current name of the reminder to find and edit."),
      listName: z
        .string()
        .optional()
        .describe("Name of the list containing the reminder. If omitted, searches all lists."),
      newName: z.string().optional().describe("New name for the reminder."),
      newDueDate: z
        .string()
        .optional()
        .describe('New due date/time in ISO 8601 format (e.g. "2025-01-20T09:00:00"). Set to "" to clear the due date.'),
      newNotes: z.string().optional().describe('New notes for the reminder. Set to "" to clear notes.'),
    },
    async ({ name, listName, newName, newDueDate, newNotes }) => {
      if (newName === undefined && newDueDate === undefined && newNotes === undefined) {
        return {
          content: [{ type: "text", text: "No updates provided. Please specify at least one field to change." }],
          isError: true,
        };
      }

      const safeName = escapeAppleScriptString(name);

      const updates: string[] = [];
      if (newName !== undefined) updates.push(`set name of targetReminder to "${escapeAppleScriptString(newName)}"`);
      if (newDueDate !== undefined) {
        if (newDueDate === "") {
          updates.push(`set due date of targetReminder to missing value`);
        } else {
          updates.push(`set due date of targetReminder to date "${formatDateForAppleScript(newDueDate)}"`);
        }
      }
      if (newNotes !== undefined) {
        if (newNotes === "") {
          updates.push(`set body of targetReminder to ""`);
        } else {
          updates.push(`set body of targetReminder to "${escapeAppleScriptString(newNotes)}"`);
        }
      }

      const updatesScript = updates.join("\n      ");

      const searchScript = listName
        ? `
tell application "Reminders"
  set targetList to list "${escapeAppleScriptString(listName)}"
  set matchingReminders to reminders whose name is "${safeName}" of targetList
  if (count of matchingReminders) > 0 then
    set targetReminder to first item of matchingReminders
    ${updatesScript}
    return "Reminder updated successfully"
  else
    return "Error: Reminder \\"${safeName}\\" not found in list \\"${escapeAppleScriptString(listName)}\\""
  end if
end tell`
        : `
tell application "Reminders"
  set foundReminder to false
  repeat with l in lists
    set matchingReminders to reminders whose name is "${safeName}" of l
    if (count of matchingReminders) > 0 then
      set targetReminder to first item of matchingReminders
      ${updatesScript}
      set foundReminder to true
      return "Reminder updated successfully"
    end if
  end repeat
  if not foundReminder then
    return "Error: Reminder \\"${safeName}\\" not found in any list"
  end if
end tell`;

      try {
        const result = await runAppleScript(searchScript);
        return {
          content: [{ type: "text", text: result }],
          isError: result.startsWith("Error:"),
        };
      } catch (error) {
        const errMsg = error instanceof Error ? error.message : String(error);
        return {
          content: [{ type: "text", text: `Failed to edit reminder: ${errMsg}` }],
          isError: true,
        };
      }
    }
  );
}

// ── Helpers ──────────────────────────────────────────────────────────────────

/** Convert ISO 8601 datetime string to the AppleScript date literal format. */
function formatDateForAppleScript(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleDateString("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
    hour12: true,
  });
}
