import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { runAppleScript, escapeAppleScriptString } from "../utils/applescript.js";

export function registerIMessageTools(server: McpServer): void {
  // ── Send iMessage ────────────────────────────────────────────────────────────
  server.tool(
    "send_imessage",
    "Send an iMessage (or SMS) to a phone number, email address, or group chat ID.",
    {
      recipient: z
        .string()
        .describe(
          "Phone number (e.g. +15555550100), email address, or group chat ID to send the message to."
        ),
      message: z.string().describe("The text content of the message to send."),
    },
    async ({ recipient, message }) => {
      const safeRecipient = escapeAppleScriptString(recipient);
      const safeMessage = escapeAppleScriptString(message);

      const script = `
tell application "Messages"
  set targetService to 1st service whose service type = iMessage
  set targetBuddy to buddy "${safeRecipient}" of targetService
  send "${safeMessage}" to targetBuddy
end tell
return "Message sent successfully"`;

      try {
        const result = await runAppleScript(script);
        return {
          content: [
            {
              type: "text",
              text: result || `Message sent to ${recipient}`,
            },
          ],
        };
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        return {
          content: [
            {
              type: "text",
              text: `Failed to send message: ${message}`,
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
    "Read recent messages from a specific iMessage chat (by phone number or email address).",
    {
      recipient: z
        .string()
        .describe("Phone number or email address of the chat participant."),
      limit: z
        .number()
        .int()
        .min(1)
        .max(100)
        .default(10)
        .describe("Maximum number of recent messages to retrieve (1–100, default 10)."),
    },
    async ({ recipient, limit }) => {
      const safeRecipient = escapeAppleScriptString(recipient);

      // Query the iMessage SQLite database for recent messages from the chat
      const script = `
set dbPath to (POSIX path of (path to home folder)) & "Library/Messages/chat.db"
set query to "SELECT datetime(m.date/1000000000 + 978307200, 'unixepoch', 'localtime') as sent_at, CASE WHEN m.is_from_me = 1 THEN 'Me' ELSE COALESCE(h.id, 'Unknown') END as sender, COALESCE(m.text, '') as body FROM message m LEFT JOIN handle h ON m.handle_id = h.ROWID LEFT JOIN chat_message_join cmj ON m.ROWID = cmj.message_id LEFT JOIN chat c ON cmj.chat_id = c.ROWID LEFT JOIN chat_handle_join chj ON c.ROWID = chj.chat_id LEFT JOIN handle h2 ON chj.handle_id = h2.ROWID WHERE h2.id = '${safeRecipient}' AND m.text IS NOT NULL ORDER BY m.date DESC LIMIT ${limit}"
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
}
