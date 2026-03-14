#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { registerIMessageTools } from "./tools/imessage.js";
import { registerCalendarTools } from "./tools/calendar.js";
import { registerRemindersTools } from "./tools/reminders.js";
import { registerContactsTools } from "./tools/contacts.js";

const server = new McpServer({
  name: "local-apple-mcp",
  version: "1.0.0",
});

// Register all tool groups
registerIMessageTools(server);
registerCalendarTools(server);
registerRemindersTools(server);
registerContactsTools(server);

// Connect via stdio transport (used by MCP clients like GitHub Copilot)
const transport = new StdioServerTransport();
await server.connect(transport);
