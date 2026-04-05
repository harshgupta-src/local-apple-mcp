import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { execFile } from "child_process";
import { promisify } from "util";
import { fileURLToPath } from "url";
import { dirname, join } from "path";

const execFileAsync = promisify(execFile);
const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const REMINDERS_HELPER = join(__dirname, "..", "reminders-helper");

export function registerRemindersTools(server: McpServer): void {
  // ── List Reminder Lists ──────────────────────────────────────────────────────
  server.tool(
    "get_reminder_lists",
    "List all reminder lists in Apple Reminders.",
    {},
    async () => {
      try {
        const { stdout, stderr } = await execFileAsync(REMINDERS_HELPER, ["lists"]);
        if (stderr && stderr.trim()) throw new Error(stderr.trim());
        const lists = stdout.trim().split("\n").filter((l) => l.trim());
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
      const args = ["create_list", `name:${name}`];

      try {
        const { stdout, stderr } = await execFileAsync(REMINDERS_HELPER, args);
        const result = (stdout || stderr).trim();
        return {
          content: [{ type: "text", text: result }],
          isError: result.startsWith("ERROR:"),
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
    "Get reminders from Apple Reminders, optionally filtered by list and completion status. Uses the Swift `reminders-helper` (EventKit) backend for fast queries even on large reminder databases.",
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
      const args: string[] = [];
      if (listName) args.push(`list:${listName}`);
      if (completed === true) args.push("completed:true");
      else if (completed === false) args.push("completed:false");
      args.push(`limit:${limit}`);

      try {
        const { stdout, stderr } = await execFileAsync(REMINDERS_HELPER, args);
        if (stderr && stderr.trim()) {
          throw new Error(stderr.trim());
        }
        const result = stdout.trim();
        if (!result) {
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
          // Split on the first 4 pipes only so that pipe characters inside the
          // note body are preserved rather than silently truncating the content.
          const parts = line.split("|");
          const [list, name, isCompleted, dueDate, ...bodyParts] = parts;
          const body = bodyParts.join("|");
          const status = isCompleted === "true" ? "\u2705" : "\u2B1C";
          let entry = `${i + 1}. ${status} [${list}] ${name}`;
          if (dueDate && dueDate.trim()) entry += `\n   Due: ${dueDate.trim()}`;
          if (body && body.trim()) entry += `\n   Notes: ${body.trim()}`;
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
        .describe('Name of the list to add the reminder to. Defaults to the default list.'),
      dueDate: z
        .string()
        .optional()
        .describe('Due date/time in ISO 8601 format (e.g. "2025-01-20T09:00:00").'),
      notes: z.string().optional().describe("Additional notes for the reminder."),
    },
    async ({ name, listName, dueDate, notes }) => {
      const args = ["create", `name:${name}`];
      if (listName) args.push(`list:${listName}`);
      if (dueDate) args.push(`newDueDate:${dueDate}`);
      if (notes) args.push(`newNotes:${notes}`);

      try {
        const { stdout, stderr } = await execFileAsync(REMINDERS_HELPER, args);
        const result = (stdout || stderr).trim();
        return {
          content: [{ type: "text", text: result }],
          isError: result.startsWith("ERROR:"),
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
      const args = ["complete", `name:${name}`];
      if (listName) args.push(`list:${listName}`);

      try {
        const { stdout, stderr } = await execFileAsync(REMINDERS_HELPER, args);
        const result = (stdout || stderr).trim();
        return {
          content: [{ type: "text", text: result }],
          isError: result.startsWith("ERROR:"),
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

      const args = ["edit", `name:${name}`];
      if (listName) args.push(`list:${listName}`);
      if (newName !== undefined) args.push(`newName:${newName}`);
      if (newDueDate !== undefined) args.push(`newDueDate:${newDueDate}`);
      if (newNotes !== undefined) args.push(`newNotes:${newNotes}`);

      try {
        const { stdout, stderr } = await execFileAsync(REMINDERS_HELPER, args);
        const result = (stdout || stderr).trim();
        return {
          content: [{ type: "text", text: result }],
          isError: result.startsWith("ERROR:"),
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

  // ── Delete Reminder ──────────────────────────────────────────────────────────
  server.tool(
    "delete_reminder",
    "Delete a reminder from Apple Reminders.",
    {
      name: z.string().describe("Name of the reminder to delete."),
      listName: z
        .string()
        .optional()
        .describe("Name of the list containing the reminder. If omitted, searches all lists."),
    },
    async ({ name, listName }) => {
      const args = ["delete", `name:${name}`];
      if (listName) args.push(`list:${listName}`);

      try {
        const { stdout, stderr } = await execFileAsync(REMINDERS_HELPER, args);
        const result = (stdout || stderr).trim();
        return {
          content: [{ type: "text", text: result }],
          isError: result.startsWith("ERROR:"),
        };
      } catch (error) {
        const errMsg = error instanceof Error ? error.message : String(error);
        return {
          content: [{ type: "text", text: `Failed to delete reminder: ${errMsg}` }],
          isError: true,
        };
      }
    }
  );
}
