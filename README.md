# local-apple-mcp

A local MCP (Model Context Protocol) server that lets AI assistants (like **GitHub Copilot**) interact with native Apple apps on macOS:

- **iMessage** — send messages, read conversation history, list recent chats
- **Apple Calendar** — list calendars, read events, create events, edit events, find free time slots
- **Apple Reminders** — list reminder lists, create lists, get reminders, create reminders, edit reminders, mark reminders as complete

Everything runs **locally on your Mac** via AppleScript (`osascript`). No data leaves your machine.

---

## Requirements

- **macOS** 12 (Monterey) or later
- **Node.js** 18 or later — install from [nodejs.org](https://nodejs.org) or via `brew install node`
- An active Apple ID signed in to iMessage (for the iMessage tools)

---

## Installation

```bash
# 1. Clone the repository
git clone https://github.com/harshgupta-src/local-apple-mcp-.git
cd local-apple-mcp-

# 2. Install dependencies
npm install

# 3. Build
npm run build
```

The compiled server is now at `dist/index.js`.

---

## macOS Permissions (Required Manual Steps)

The server uses AppleScript to control Apple apps and reads the iMessage database. You must grant the following permissions to the **terminal application** (or the editor) you will use to run the server.

### 1. Automation Access

Open **System Settings → Privacy & Security → Automation** and make sure your terminal app (e.g., *Terminal*, *iTerm2*, or *Visual Studio Code*) has permission to control:
- Messages
- Calendar
- Reminders

If the app is not listed, run the server once (`npm start`) and macOS will prompt you to grant access.

### 2. Full Disk Access (for reading iMessage history)

Reading message history requires access to the iMessage SQLite database at `~/Library/Messages/chat.db`.

Open **System Settings → Privacy & Security → Full Disk Access** and enable the toggle for your terminal app (or the app that runs the MCP server).

> **Without Full Disk Access** the `get_imessages` and `get_chat_list` tools will fail. The `send_imessage` tool does **not** require Full Disk Access.

---

## Running the Server

```bash
npm start
```

Or during development with hot-reload:

```bash
npm run dev
```

The server communicates over **stdio** — it will sit silently waiting for an MCP client to connect. You do not need to interact with it directly.

---

## Adding to GitHub Copilot

### VS Code (Copilot Chat)

Add the server to your VS Code MCP configuration. Open (or create) **`.vscode/mcp.json`** inside your project, or the global file at **`~/Library/Application Support/Code/User/mcp.json`**:

```json
{
  "servers": {
    "local-apple-mcp": {
      "type": "stdio",
      "command": "node",
      "args": ["/absolute/path/to/local-apple-mcp-/dist/index.js"]
    }
  }
}
```

> Replace `/absolute/path/to/local-apple-mcp-` with the actual path where you cloned the repo (e.g. `/Users/yourname/local-apple-mcp-`).

Then reload VS Code. The tools will appear under **Copilot Chat → Tools** (🔧 icon).

### GitHub Copilot CLI

Add the server to `~/.copilot/mcp-config.json` (create the file if it doesn't exist):

```json
{
  "mcpServers": {
    "local-apple-mcp": {
      "command": "node",
      "args": ["/absolute/path/to/local-apple-mcp-/dist/index.js"]
    }
  }
}
```

### Using `npx` without a global install

If you prefer not to use a fixed path, you can use `npx tsx` for development:

```json
{
  "servers": {
    "local-apple-mcp": {
      "type": "stdio",
      "command": "npx",
      "args": ["tsx", "/absolute/path/to/local-apple-mcp-/src/index.ts"]
    }
  }
}
```

---

## Available Tools

### iMessage

| Tool | Description |
|------|-------------|
| `send_imessage` | Send an iMessage to a phone number, email, or group chat ID |
| `get_imessages` | Read recent messages from a specific conversation |
| `get_chat_list` | List your most recent iMessage conversations with previews |

### Apple Calendar

| Tool | Description |
|------|-------------|
| `get_calendars` | List all available calendars |
| `get_calendar_events` | Read events within a date range (optionally filter by calendar) |
| `create_calendar_event` | Create a new calendar event |
| `edit_calendar_event` | Edit an existing event (title, times, location, notes) |
| `find_free_time` | Find available time slots on a given day |

### Apple Reminders

| Tool | Description |
|------|-------------|
| `get_reminder_lists` | List all reminder lists |
| `create_reminder_list` | Create a new reminder list |
| `get_reminders` | Get reminders (filterable by list and completion status) |
| `create_reminder` | Create a new reminder with optional due date and notes |
| `complete_reminder` | Mark a reminder as completed |
| `edit_reminder` | Edit a reminder's name, due date, or notes |

---

## Example Usage in Copilot Chat

Once the server is connected you can ask Copilot things like:

```
Send an iMessage to +15555550100 saying "On my way!"

Show me my calendar events for next Monday

Create a calendar event "Team Standup" on 2025-02-03 from 9:00 to 9:30 in my Work calendar

Find a free 30-minute slot on 2025-02-03

Create a reminder "Buy groceries" in my Shopping list due tomorrow at 6pm

Mark the reminder "Buy groceries" as done

Show me all incomplete reminders in my Work list
```

---

## Architecture

```
src/
├── index.ts              # MCP server entry point (stdio transport)
├── utils/
│   └── applescript.ts    # Utility to run AppleScript via osascript
└── tools/
    ├── imessage.ts        # iMessage tools
    ├── calendar.ts        # Apple Calendar tools
    └── reminders.ts       # Apple Reminders tools
```

All Apple integrations use AppleScript executed via `osascript`. iMessage history is read directly from the local SQLite database at `~/Library/Messages/chat.db`.

---

## Troubleshooting

**"Not authorized to send Apple events"**
→ Grant Automation access for your terminal in System Settings → Privacy & Security → Automation.

**`get_imessages` / `get_chat_list` return "Failed to read messages"**
→ Grant Full Disk Access to your terminal in System Settings → Privacy & Security → Full Disk Access.

**Messages app not responding / "Messages got an error"**
→ Make sure Messages is open and you are signed in to iMessage.

**Calendar events not showing**
→ Make sure Calendar.app is open, and that your calendar data is synced (iCloud sync may introduce a short delay).

**"No event named X found"**
→ Event names are matched exactly (case-sensitive). Double-check the title.
