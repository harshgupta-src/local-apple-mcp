import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { runAppleScript, escapeAppleScriptString, escapeSQLString } from "../utils/applescript.js";
import { execFile } from "child_process";
import { promisify } from "util";
import { fileURLToPath } from "url";
import { dirname, join } from "path";

const execFileAsync = promisify(execFile);
const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const CONTACTS_HELPER = join(__dirname, "..", "contacts-helper");

/** Resolve a contact name to a phone number using the contacts-helper binary. */
async function resolveContact(nameOrNumber: string): Promise<{ resolved: string; displayName?: string }> {
  // If it's already a phone number, email, or chat ID, return as-is
  if (/^[+\d]/.test(nameOrNumber) || nameOrNumber.includes("@") || /^chat\d+/.test(nameOrNumber)) {
    return { resolved: nameOrNumber };
  }
  // Try to resolve as a contact name
  let stdout: string;
  try {
    const result = await execFileAsync(CONTACTS_HELPER, ["search", nameOrNumber]);
    stdout = result.stdout;
  } catch (err: any) {
    const helperStdout = typeof err?.stdout === "string" ? err.stdout : err?.stdout?.toString?.() ?? "";
    const helperStderr = typeof err?.stderr === "string" ? err.stderr : err?.stderr?.toString?.() ?? "";
    const helperOutput = `${helperStdout}\n${helperStderr}`.trim();
    if (helperOutput) {
      throw new Error(
        `Failed to resolve contact "${nameOrNumber}" via contacts-helper:\n${helperOutput}`
      );
    }
    throw err;
  }
  const lines = stdout.trim().split("\n").filter(l => l.includes("|"));
  if (lines.length === 0) {
    throw new Error(`No contact found matching "${nameOrNumber}". Please use a phone number or email instead.`);
  }
  // Take the first match, extract the first phone number
  const [fullName, phones] = lines[0].split("|");
  const phoneMatch = phones?.match(/:\s*([+\d][\d\s()-]+)/);
  if (phoneMatch) {
    return { resolved: phoneMatch[1].replace(/[\s()-]/g, ""), displayName: fullName };
  }
  throw new Error(`Contact "${fullName}" has no phone number. Found: ${phones}`);
}

export function registerIMessageTools(server: McpServer): void {
  // ── Send iMessage ────────────────────────────────────────────────────────────
  server.tool(
    "send_imessage",
    "Send an iMessage (or SMS) to a contact name, phone number, email address, or group chat ID. Contact names are automatically resolved to phone numbers.",
    {
      recipient: z
        .string()
        .describe(
          "Contact name (e.g. 'Ambuja'), phone number (e.g. +15555550100), email address, or group chat ID to send the message to."
        ),
      message: z.string().describe("The text content of the message to send."),
    },
    async ({ recipient, message }) => {
      try {
        const { resolved, displayName } = await resolveContact(recipient);
        const safeRecipient = escapeAppleScriptString(resolved);
        const safeMessage = escapeAppleScriptString(message);

        const script = `
tell application "Messages"
  set targetService to 1st service whose service type = iMessage
  set targetBuddy to buddy "${safeRecipient}" of targetService
  send "${safeMessage}" to targetBuddy
end tell
return "Message sent successfully"`;

        const result = await runAppleScript(script);
        return {
          content: [
            {
              type: "text",
              text: result || `Message sent to ${displayName ? `${displayName} (${resolved})` : recipient}`,
            },
          ],
        };
      } catch (error) {
        const errMsg = error instanceof Error ? error.message : String(error);
        return {
          content: [
            {
              type: "text",
              text: `Failed to send message: ${errMsg}`,
            },
          ],
          isError: true,
        };
      }
    }
  );

  // ── Get Recent Messages ──────────────────────────────────────────────────────
  server.tool(
    "get_imessages",
    "Read recent messages from a specific iMessage chat. Supports phone numbers, email addresses, group chat names (display names), and chat identifiers.",
    {
      recipient: z
        .string()
        .describe("Phone number, email address, group chat display name, or chat identifier (e.g. 'chat123456789') of the conversation."),
      limit: z
        .number()
        .int()
        .min(1)
        .max(100)
        .default(10)
        .describe("Maximum number of recent messages to retrieve (1–100, default 10)."),
    },
    async ({ recipient, limit }) => {
      const sqlRecipient = escapeSQLString(recipient);

      // Determine lookup strategy: group chat name, chat identifier, or handle (phone/email)
      const isGroupChatId = /^chat\d+/.test(recipient);
      const isPhoneOrEmail = /^[+\d@]/.test(recipient) || recipient.includes("@");

      let whereClause: string;
      if (isGroupChatId) {
        // Lookup by chat_identifier directly
        whereClause = `c.chat_identifier = '${sqlRecipient}'`;
      } else if (isPhoneOrEmail) {
        // Original behavior: lookup by handle
        whereClause = `c.ROWID IN (SELECT chj2.chat_id FROM chat_handle_join chj2 JOIN handle h2 ON chj2.handle_id = h2.ROWID WHERE h2.id = '${sqlRecipient}')`;
      } else {
        // Lookup by group chat display name (case-insensitive)
        whereClause = `LOWER(c.display_name) = LOWER('${sqlRecipient}')`;
      }

      const appleScriptWhereClause = escapeAppleScriptString(whereClause);

      // Query the iMessage SQLite database for recent messages from the chat
      const script = `
set dbPath to (POSIX path of (path to home folder)) & "Library/Messages/chat.db"
set query to "SELECT datetime(m.date/1000000000 + 978307200, 'unixepoch', 'localtime') as sent_at, CASE WHEN m.is_from_me = 1 THEN 'Me' ELSE COALESCE(h.id, 'Unknown') END as sender, COALESCE(m.text, '') as body FROM message m LEFT JOIN handle h ON m.handle_id = h.ROWID LEFT JOIN chat_message_join cmj ON m.ROWID = cmj.message_id LEFT JOIN chat c ON cmj.chat_id = c.ROWID WHERE ${appleScriptWhereClause} AND m.text IS NOT NULL ORDER BY m.date DESC LIMIT ${limit}"
set sqlResult to do shell script "sqlite3 " & quoted form of dbPath & " " & quoted form of query
return sqlResult`;

      try {
        const result = await runAppleScript(script);
        if (!result || result.trim() === "") {
          return {
            content: [
              {
                type: "text",
                text: `No messages found for ${recipient}. Make sure you have an active conversation with this contact.`,
              },
            ],
          };
        }

        // Format the output nicely
        const lines = result.split("\n").filter((l) => l.trim());
        const formatted = lines
          .map((line) => {
            const parts = line.split("|");
            if (parts.length >= 3) {
              const [timestamp, sender, ...bodyParts] = parts;
              return `[${timestamp?.trim()}] ${sender?.trim()}: ${bodyParts.join("|").trim()}`;
            }
            return line;
          })
          .join("\n");

        return {
          content: [
            {
              type: "text",
              text: `Recent messages with ${recipient}:\n\n${formatted}`,
            },
          ],
        };
      } catch (error) {
        const errMsg = error instanceof Error ? error.message : String(error);
        return {
          content: [
            {
              type: "text",
              text: `Failed to read messages: ${errMsg}\n\nNote: Full Disk Access must be granted to the app running this MCP server (e.g. Terminal or your editor) in System Settings > Privacy & Security > Full Disk Access.`,
            },
          ],
          isError: true,
        };
      }
    }
  );

  // ── Get Messages by Date ────────────────────────────────────────────────────
  server.tool(
    "get_messages_by_date",
    "Retrieve all iMessage conversations and messages for a specific date, grouped by chat. Useful for summarizing a day's texts.",
    {
      date: z
        .string()
        .describe("The date to retrieve messages for, in YYYY-MM-DD format (e.g. '2026-03-13')."),
      limit: z
        .number()
        .int()
        .min(1)
        .max(500)
        .default(100)
        .describe("Maximum total messages to retrieve across all chats (1–500, default 100)."),
    },
    async ({ date, limit }) => {
      const safeDate = escapeAppleScriptString(escapeSQLString(date));

      const script = `
set dbPath to (POSIX path of (path to home folder)) & "Library/Messages/chat.db"
set query to "SELECT COALESCE(NULLIF(c.display_name, ''), c.chat_identifier) as chat_name, datetime(m.date/1000000000 + 978307200, 'unixepoch', 'localtime') as sent_at, CASE WHEN m.is_from_me = 1 THEN 'Me' ELSE COALESCE(h.id, 'Unknown') END as sender, COALESCE(m.text, '[attachment]') as body FROM message m LEFT JOIN handle h ON m.handle_id = h.ROWID LEFT JOIN chat_message_join cmj ON m.ROWID = cmj.message_id LEFT JOIN chat c ON cmj.chat_id = c.ROWID WHERE date(m.date/1000000000 + 978307200, 'unixepoch', 'localtime') = '${safeDate}' AND m.text IS NOT NULL ORDER BY chat_name, m.date ASC LIMIT ${limit}"
set sqlResult to do shell script "sqlite3 " & quoted form of dbPath & " " & quoted form of query
return sqlResult`;

      try {
        const result = await runAppleScript(script);
        if (!result || result.trim() === "") {
          return {
            content: [
              {
                type: "text",
                text: `No messages found for ${date}.`,
              },
            ],
          };
        }

        // Group messages by chat
        const lines = result.split("\n").filter((l) => l.trim());
        const chatGroups = new Map<string, string[]>();

        for (const line of lines) {
          const parts = line.split("|");
          if (parts.length >= 4) {
            const [chatName, timestamp, sender, ...bodyParts] = parts;
            const name = chatName?.trim() || "Unknown";
            if (!chatGroups.has(name)) {
              chatGroups.set(name, []);
            }
            chatGroups.get(name)!.push(
              `  [${timestamp?.trim()}] ${sender?.trim()}: ${bodyParts.join("|").trim()}`
            );
          }
        }

        let formatted = `Messages for ${date}:\n`;
        for (const [chatName, messages] of chatGroups) {
          formatted += `\n── ${chatName} (${messages.length} message${messages.length === 1 ? "" : "s"}) ──\n`;
          formatted += messages.join("\n") + "\n";
        }

        return {
          content: [
            {
              type: "text",
              text: formatted,
            },
          ],
        };
      } catch (error) {
        const errMsg = error instanceof Error ? error.message : String(error);
        return {
          content: [
            {
              type: "text",
              text: `Failed to read messages: ${errMsg}\n\nNote: Full Disk Access must be granted to the app running this MCP server in System Settings > Privacy & Security > Full Disk Access.`,
            },
          ],
          isError: true,
        };
      }
    }
  );

  // ── List Recent Chats ────────────────────────────────────────────────────────
  server.tool(
    "get_chat_list",
    "List your most recent iMessage conversations with their last message preview.",
    {
      limit: z
        .number()
        .int()
        .min(1)
        .max(50)
        .default(10)
        .describe("Maximum number of recent chats to list (1–50, default 10)."),
    },
    async ({ limit }) => {
      const script = `
set dbPath to (POSIX path of (path to home folder)) & "Library/Messages/chat.db"
set query to "SELECT c.chat_identifier, c.display_name, datetime(m.date/1000000000 + 978307200, 'unixepoch', 'localtime') as last_msg_time, COALESCE(m.text, '[attachment]') as last_msg FROM chat c LEFT JOIN chat_message_join cmj ON c.ROWID = cmj.chat_id LEFT JOIN message m ON cmj.message_id = m.ROWID WHERE m.ROWID = (SELECT MAX(m2.ROWID) FROM message m2 JOIN chat_message_join cmj2 ON m2.ROWID = cmj2.message_id WHERE cmj2.chat_id = c.ROWID) ORDER BY m.date DESC LIMIT ${limit}"
set sqlResult to do shell script "sqlite3 " & quoted form of dbPath & " " & quoted form of query
return sqlResult`;

      try {
        const result = await runAppleScript(script);
        if (!result || result.trim() === "") {
          return {
            content: [{ type: "text", text: "No chats found." }],
          };
        }

        const lines = result.split("\n").filter((l) => l.trim());
        const formatted = lines
          .map((line, i) => {
            const parts = line.split("|");
            if (parts.length >= 4) {
              const [identifier, displayName, lastTime, ...msgParts] = parts;
              const name =
                displayName?.trim() && displayName.trim() !== ""
                  ? displayName.trim()
                  : identifier?.trim();
              const preview = msgParts
                .join("|")
                .trim()
                .slice(0, 60)
                .replace(/\n/g, " ");
              return `${i + 1}. ${name} — ${lastTime?.trim()}\n   "${preview}${preview.length >= 60 ? "…" : ""}"`;
            }
            return `${i + 1}. ${line}`;
          })
          .join("\n\n");

        return {
          content: [
            {
              type: "text",
              text: `Recent chats:\n\n${formatted}`,
            },
          ],
        };
      } catch (error) {
        const errMsg = error instanceof Error ? error.message : String(error);
        return {
          content: [
            {
              type: "text",
              text: `Failed to list chats: ${errMsg}\n\nNote: Full Disk Access must be granted to the app running this MCP server in System Settings > Privacy & Security > Full Disk Access.`,
            },
          ],
          isError: true,
        };
      }
    }
  );

  // ── Search Messages ──────────────────────────────────────────────────────────
  server.tool(
    "search_messages",
    "Search iMessage history for messages containing specific text. Searches across all conversations.",
    {
      query: z
        .string()
        .describe("Text to search for in message content (case-insensitive)."),
      limit: z
        .number()
        .int()
        .min(1)
        .max(100)
        .default(20)
        .describe("Maximum number of matching messages to return (1–100, default 20)."),
    },
    async ({ query, limit }) => {
      const sqlSafeQuery = escapeSQLString(query);
      const appleScriptSafeQuery = escapeAppleScriptString(sqlSafeQuery);

      const script = `
set dbPath to (POSIX path of (path to home folder)) & "Library/Messages/chat.db"
set query to "SELECT COALESCE(NULLIF(c.display_name, ''), c.chat_identifier) as chat_name, datetime(m.date/1000000000 + 978307200, 'unixepoch', 'localtime') as sent_at, CASE WHEN m.is_from_me = 1 THEN 'Me' ELSE COALESCE(h.id, 'Unknown') END as sender, m.text as body FROM message m LEFT JOIN handle h ON m.handle_id = h.ROWID LEFT JOIN chat_message_join cmj ON m.ROWID = cmj.message_id LEFT JOIN chat c ON cmj.chat_id = c.ROWID WHERE m.text LIKE '%${appleScriptSafeQuery}%' COLLATE NOCASE ORDER BY m.date DESC LIMIT ${limit}"
set sqlResult to do shell script "sqlite3 " & quoted form of dbPath & " " & quoted form of query
return sqlResult`;

      try {
        const result = await runAppleScript(script);
        if (!result || result.trim() === "") {
          return {
            content: [
              {
                type: "text",
                text: `No messages found matching "${query}".`,
              },
            ],
          };
        }

        const lines = result.split("\n").filter((l) => l.trim());
        const formatted = lines
          .map((line, i) => {
            const parts = line.split("|");
            if (parts.length >= 4) {
              const [chatName, timestamp, sender, ...bodyParts] = parts;
              return `${i + 1}. [${chatName?.trim()}] ${timestamp?.trim()}\n   ${sender?.trim()}: ${bodyParts.join("|").trim()}`;
            }
            return `${i + 1}. ${line}`;
          })
          .join("\n\n");

        return {
          content: [
            {
              type: "text",
              text: `Messages matching "${query}" (${lines.length} result${lines.length === 1 ? "" : "s"}):\n\n${formatted}`,
            },
          ],
        };
      } catch (error) {
        const errMsg = error instanceof Error ? error.message : String(error);
        return {
          content: [
            {
              type: "text",
              text: `Failed to search messages: ${errMsg}\n\nNote: Full Disk Access must be granted to the app running this MCP server in System Settings > Privacy & Security > Full Disk Access.`,
            },
          ],
          isError: true,
        };
      }
    }
  );
}
