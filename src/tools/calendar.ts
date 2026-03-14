import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { runAppleScript, escapeAppleScriptString } from "../utils/applescript.js";

export function registerCalendarTools(server: McpServer): void {
  // ── List Calendars ───────────────────────────────────────────────────────────
  server.tool(
    "get_calendars",
    "List all calendars available in Apple Calendar.",
    {},
    async () => {
      const script = `
tell application "Calendar"
  set calList to {}
  repeat with c in calendars
    set end of calList to (name of c)
  end repeat
  set AppleScript's text item delimiters to linefeed
  set output to calList as text
  set AppleScript's text item delimiters to ""
  return output
end tell`;

      try {
        const result = await runAppleScript(script);
        const calendars = result.split("\n").filter((l) => l.trim());
        return {
          content: [
            {
              type: "text",
              text:
                calendars.length > 0
                  ? `Available calendars:\n${calendars.map((c, i) => `${i + 1}. ${c}`).join("\n")}`
                  : "No calendars found.",
            },
          ],
        };
      } catch (error) {
        const errMsg = error instanceof Error ? error.message : String(error);
        return {
          content: [{ type: "text", text: `Failed to list calendars: ${errMsg}` }],
          isError: true,
        };
      }
    }
  );

  // ── Get Events ───────────────────────────────────────────────────────────────
  server.tool(
    "get_calendar_events",
    "Read events from Apple Calendar within a date range.",
    {
      startDate: z
        .string()
        .describe(
          'Start of the date range in ISO 8601 format (e.g. "2025-01-15T09:00:00").'
        ),
      endDate: z
        .string()
        .describe(
          'End of the date range in ISO 8601 format (e.g. "2025-01-15T18:00:00").'
        ),
      calendarName: z
        .string()
        .optional()
        .describe(
          'Name of the calendar to search (e.g. "Work"). If omitted, searches all calendars.'
        ),
    },
    async ({ startDate, endDate, calendarName }) => {
      const startParts = parseDateString(startDate);
      const endParts = parseDateString(endDate);

      const calFilter = calendarName
        ? `whose name is "${escapeAppleScriptString(calendarName)}"`
        : "";

      const script = `
set startDate to date "${startParts}"
set endDate to date "${endParts}"
set eventList to {}

tell application "Calendar"
  set calList to every calendar ${calFilter}
  repeat with c in calList
    set calName to name of c
    set theEvents to every event of c whose start date ≥ startDate and start date ≤ endDate
    repeat with e in theEvents
      set evStart to (start date of e) as string
      set evEnd to (end date of e) as string
      set evSummary to summary of e
      set evLocation to ""
      try
        set evLocation to location of e
        if evLocation is missing value then set evLocation to ""
      end try
      set evNotes to ""
      try
        set evNotes to description of e
        if evNotes is missing value then set evNotes to ""
      end try
      set end of eventList to (calName & "|" & evSummary & "|" & evStart & "|" & evEnd & "|" & evLocation & "|" & evNotes)
    end repeat
  end repeat
end tell

set AppleScript's text item delimiters to linefeed
set output to eventList as text
set AppleScript's text item delimiters to ""
return output`;

      try {
        const result = await runAppleScript(script);
        if (!result || result.trim() === "") {
          return {
            content: [
              {
                type: "text",
                text: `No events found between ${startDate} and ${endDate}${calendarName ? ` in calendar "${calendarName}"` : ""}.`,
              },
            ],
          };
        }

        const lines = result.split("\n").filter((l) => l.trim());
        const events = lines.map((line, i) => {
          const [calName, summary, start, end, location, notes] = line.split("|");
          let entry = `${i + 1}. [${calName}] ${summary}\n   Start: ${start}\n   End:   ${end}`;
          if (location && location.trim()) entry += `\n   Location: ${location}`;
          if (notes && notes.trim()) entry += `\n   Notes: ${notes.trim().slice(0, 120)}`;
          return entry;
        });

        return {
          content: [
            {
              type: "text",
              text: `Found ${events.length} event(s):\n\n${events.join("\n\n")}`,
            },
          ],
        };
      } catch (error) {
        const errMsg = error instanceof Error ? error.message : String(error);
        return {
          content: [{ type: "text", text: `Failed to get calendar events: ${errMsg}` }],
          isError: true,
        };
      }
    }
  );

  // ── Create Event ─────────────────────────────────────────────────────────────
  server.tool(
    "create_calendar_event",
    "Create a new event in Apple Calendar.",
    {
      title: z.string().describe("Title/summary of the event."),
      startDate: z
        .string()
        .describe('Start date/time in ISO 8601 format (e.g. "2025-01-20T14:00:00").'),
      endDate: z
        .string()
        .describe('End date/time in ISO 8601 format (e.g. "2025-01-20T15:00:00").'),
      calendarName: z
        .string()
        .optional()
        .describe('Name of the calendar to add the event to. Defaults to the default calendar.'),
      location: z.string().optional().describe("Location of the event."),
      notes: z.string().optional().describe("Notes or description for the event."),
      allDay: z.boolean().optional().describe("Set to true to create an all-day event."),
    },
    async ({ title, startDate, endDate, calendarName, location, notes, allDay }) => {
      const safeTitle = escapeAppleScriptString(title);
      const startParts = parseDateString(startDate);
      const endParts = parseDateString(endDate);
      const safeLocation = location ? escapeAppleScriptString(location) : "";
      const safeNotes = notes ? escapeAppleScriptString(notes) : "";

      const calSelector = calendarName
        ? `first calendar whose name is "${escapeAppleScriptString(calendarName)}"`
        : `first calendar`;

      const optionalProps = [
        safeLocation ? `set location of newEvent to "${safeLocation}"` : "",
        safeNotes ? `set description of newEvent to "${safeNotes}"` : "",
        allDay ? `set allday event of newEvent to true` : "",
      ]
        .filter(Boolean)
        .join("\n      ");

      const script = `
set startDate to date "${startParts}"
set endDate to date "${endParts}"

tell application "Calendar"
  set targetCal to ${calSelector}
  tell targetCal
    set newEvent to make new event with properties {summary:"${safeTitle}", start date:startDate, end date:endDate}
  end tell
  ${optionalProps}
  reload calendars
end tell

return "Event created: ${safeTitle}"`;

      try {
        const result = await runAppleScript(script);
        return {
          content: [
            {
              type: "text",
              text: result || `Event "${title}" created successfully.`,
            },
          ],
        };
      } catch (error) {
        const errMsg = error instanceof Error ? error.message : String(error);
        return {
          content: [{ type: "text", text: `Failed to create event: ${errMsg}` }],
          isError: true,
        };
      }
    }
  );

  // ── Edit Event ───────────────────────────────────────────────────────────────
  server.tool(
    "edit_calendar_event",
    "Edit an existing event in Apple Calendar. Finds the first event matching the title within the search window and updates it.",
    {
      title: z.string().describe("Current title of the event to find and edit."),
      searchStartDate: z
        .string()
        .describe('Start of the search window in ISO 8601 format (e.g. "2025-01-01T00:00:00").'),
      searchEndDate: z
        .string()
        .describe('End of the search window in ISO 8601 format (e.g. "2025-12-31T23:59:59").'),
      calendarName: z
        .string()
        .optional()
        .describe("Name of the calendar to search. If omitted, searches all calendars."),
      newTitle: z.string().optional().describe("New title for the event."),
      newStartDate: z
        .string()
        .optional()
        .describe('New start date/time in ISO 8601 format.'),
      newEndDate: z.string().optional().describe("New end date/time in ISO 8601 format."),
      newLocation: z.string().optional().describe("New location for the event."),
      newNotes: z.string().optional().describe("New notes/description for the event."),
    },
    async ({
      title,
      searchStartDate,
      searchEndDate,
      calendarName,
      newTitle,
      newStartDate,
      newEndDate,
      newLocation,
      newNotes,
    }) => {
      const safeTitle = escapeAppleScriptString(title);
      const startParts = parseDateString(searchStartDate);
      const endParts = parseDateString(searchEndDate);
      const calFilter = calendarName
        ? `whose name is "${escapeAppleScriptString(calendarName)}"`
        : "";

      const updates: string[] = [];
      if (newTitle) updates.push(`set summary of targetEvent to "${escapeAppleScriptString(newTitle)}"`);
      if (newStartDate) updates.push(`set start date of targetEvent to date "${parseDateString(newStartDate)}"`);
      if (newEndDate) updates.push(`set end date of targetEvent to date "${parseDateString(newEndDate)}"`);
      if (newLocation !== undefined) updates.push(`set location of targetEvent to "${escapeAppleScriptString(newLocation)}"`);
      if (newNotes !== undefined) updates.push(`set description of targetEvent to "${escapeAppleScriptString(newNotes)}"`);

      if (updates.length === 0) {
        return {
          content: [{ type: "text", text: "No updates provided. Please specify at least one field to change." }],
          isError: true,
        };
      }

      const updatesScript = updates.join("\n      ");

      const script = `
set searchStart to date "${startParts}"
set searchEnd to date "${endParts}"
set foundEvent to false

tell application "Calendar"
  set calList to every calendar ${calFilter}
  repeat with c in calList
    set matchingEvents to every event of c whose summary is "${safeTitle}" and start date ≥ searchStart and start date ≤ searchEnd
    if (count of matchingEvents) > 0 then
      set targetEvent to first item of matchingEvents
      ${updatesScript}
      set foundEvent to true
      exit repeat
    end if
  end repeat
  reload calendars
end tell

if foundEvent then
  return "Event updated successfully"
else
  return "Error: No event named \\"${safeTitle}\\" found in the specified date range"
end if`;

      try {
        const result = await runAppleScript(script);
        return {
          content: [{ type: "text", text: result }],
          isError: result.startsWith("Error:"),
        };
      } catch (error) {
        const errMsg = error instanceof Error ? error.message : String(error);
        return {
          content: [{ type: "text", text: `Failed to edit event: ${errMsg}` }],
          isError: true,
        };
      }
    }
  );

  // ── Delete Event ─────────────────────────────────────────────────────────────
  server.tool(
    "delete_calendar_event",
    "Delete an event from Apple Calendar. Finds the first event matching the title within the search window and deletes it.",
    {
      title: z.string().describe("Title of the event to delete."),
      searchStartDate: z
        .string()
        .describe('Start of the search window in ISO 8601 format (e.g. "2025-01-01T00:00:00").'),
      searchEndDate: z
        .string()
        .describe('End of the search window in ISO 8601 format (e.g. "2025-12-31T23:59:59").'),
      calendarName: z
        .string()
        .optional()
        .describe("Name of the calendar to search. If omitted, searches all calendars."),
    },
    async ({ title, searchStartDate, searchEndDate, calendarName }) => {
      const safeTitle = escapeAppleScriptString(title);
      const startParts = parseDateString(searchStartDate);
      const endParts = parseDateString(searchEndDate);
      const calFilter = calendarName
        ? `whose name is "${escapeAppleScriptString(calendarName)}"`
        : "";

      const script = `
set searchStart to date "${startParts}"
set searchEnd to date "${endParts}"
set foundEvent to false

tell application "Calendar"
  set calList to every calendar ${calFilter}
  repeat with c in calList
    set matchingEvents to every event of c whose summary is "${safeTitle}" and start date ≥ searchStart and start date ≤ searchEnd
    if (count of matchingEvents) > 0 then
      delete (first item of matchingEvents)
      set foundEvent to true
      exit repeat
    end if
  end repeat
  reload calendars
end tell

if foundEvent then
  return "Event \\"${safeTitle}\\" deleted successfully"
else
  return "Error: No event named \\"${safeTitle}\\" found in the specified date range"
end if`;

      try {
        const result = await runAppleScript(script);
        return {
          content: [{ type: "text", text: result }],
          isError: result.startsWith("Error:"),
        };
      } catch (error) {
        const errMsg = error instanceof Error ? error.message : String(error);
        return {
          content: [{ type: "text", text: `Failed to delete event: ${errMsg}` }],
          isError: true,
        };
      }
    }
  );

  // ── Find Free Time ────────────────────────────────────────────────────────────
  server.tool(
    "find_free_time",
    "Find available (free) time slots on a given day in Apple Calendar.",
    {
      date: z
        .string()
        .describe('The date to check for free slots (e.g. "2025-01-20").'),
      durationMinutes: z
        .number()
        .int()
        .min(15)
        .default(60)
        .describe("Minimum duration in minutes for a free slot (default 60)."),
      workdayStart: z
        .string()
        .default("09:00")
        .describe('Start of the workday in HH:MM format (default "09:00").'),
      workdayEnd: z
        .string()
        .default("17:00")
        .describe('End of the workday in HH:MM format (default "17:00").'),
      calendarName: z
        .string()
        .optional()
        .describe("Name of the calendar to check. If omitted, checks all calendars."),
    },
    async ({ date, durationMinutes, workdayStart, workdayEnd, calendarName }) => {
      const [startHour, startMin] = workdayStart.split(":").map(Number);
      const [endHour, endMin] = workdayEnd.split(":").map(Number);
      const dateParts = parseDate(date);

      const calFilter = calendarName
        ? `whose name is "${escapeAppleScriptString(calendarName)}"`
        : "";

      const script = `
set targetDate to date "${dateParts}"
set dayStart to targetDate
set hours of dayStart to ${startHour}
set minutes of dayStart to ${startMin}
set seconds of dayStart to 0
set dayEnd to targetDate
set hours of dayEnd to ${endHour}
set minutes of dayEnd to ${endMin}
set seconds of dayEnd to 0

set busyList to {}

tell application "Calendar"
  set calList to every calendar ${calFilter}
  repeat with c in calList
    set theEvents to every event of c whose start date ≥ dayStart and start date < dayEnd
    repeat with e in theEvents
      set evStart to (start date of e) as integer
      set evEnd to (end date of e) as integer
      set end of busyList to {evStart, evEnd}
    end repeat
  end repeat
end tell

-- Sort busy slots and merge overlapping intervals (simple approach)
set slotCount to count of busyList
set sortedStarts to {}
set sortedEnds to {}

repeat with slot in busyList
  set end of sortedStarts to item 1 of slot
  set end of sortedEnds to item 2 of slot
end repeat

-- Build output of busy times
set busyOutput to ""
repeat with slot in busyList
  set startSecs to item 1 of slot
  set endSecs to item 2 of slot
  set startDate to date ("January 1, 2001" as string)
  set startDate to startDate + (startSecs - 978307200)
  set endDate to date ("January 1, 2001" as string)
  set endDate to endDate + (endSecs - 978307200)
  set busyOutput to busyOutput & (startDate as string) & " to " & (endDate as string) & linefeed
end repeat

return busyOutput`;

      try {
        const rawBusy = await runAppleScript(script);

        // Parse the busy slots from AppleScript output and compute free slots in Node.js
        const [y, mo, d] = date.split("-").map(Number);
        const [sh, sm] = workdayStart.split(":").map(Number);
        const [eh, em] = workdayEnd.split(":").map(Number);

        const dayStartMs = new Date(y, mo - 1, d, sh, sm, 0).getTime();
        const dayEndMs = new Date(y, mo - 1, d, eh, em, 0).getTime();

        // Parse busy slots
        const busySlots: Array<[number, number]> = [];
        if (rawBusy && rawBusy.trim()) {
          for (const line of rawBusy.split("\n").filter((l) => l.trim())) {
            // Each line: "Mon Jan 20 2025 09:00:00 to Mon Jan 20 2025 10:00:00"
            const match = line.match(/(.+) to (.+)/);
            if (match) {
              const startMs = new Date(match[1].trim()).getTime();
              const endMs = new Date(match[2].trim()).getTime();
              if (!isNaN(startMs) && !isNaN(endMs)) {
                busySlots.push([startMs, endMs]);
              }
            }
          }
        }

        // Sort and merge
        busySlots.sort((a, b) => a[0] - b[0]);
        const merged: Array<[number, number]> = [];
        for (const [s, e] of busySlots) {
          if (merged.length > 0 && s <= merged[merged.length - 1][1]) {
            merged[merged.length - 1][1] = Math.max(merged[merged.length - 1][1], e);
          } else {
            merged.push([s, e]);
          }
        }

        // Find free slots
        const freeSlots: string[] = [];
        let cursor = dayStartMs;
        const durationMs = durationMinutes * 60 * 1000;

        for (const [busyStart, busyEnd] of merged) {
          if (busyStart > cursor && busyStart - cursor >= durationMs) {
            freeSlots.push(
              `${formatTime(cursor)} – ${formatTime(busyStart)}`
            );
          }
          cursor = Math.max(cursor, busyEnd);
        }

        if (dayEndMs > cursor && dayEndMs - cursor >= durationMs) {
          freeSlots.push(`${formatTime(cursor)} – ${formatTime(dayEndMs)}`);
        }

        if (freeSlots.length === 0) {
          return {
            content: [
              {
                type: "text",
                text: `No free slots of at least ${durationMinutes} minutes found on ${date} between ${workdayStart} and ${workdayEnd}.`,
              },
            ],
          };
        }

        return {
          content: [
            {
              type: "text",
              text:
                `Free time slots on ${date} (${workdayStart}–${workdayEnd}, ≥${durationMinutes} min):\n\n` +
                freeSlots.map((s, i) => `${i + 1}. ${s}`).join("\n"),
            },
          ],
        };
      } catch (error) {
        const errMsg = error instanceof Error ? error.message : String(error);
        return {
          content: [{ type: "text", text: `Failed to find free time: ${errMsg}` }],
          isError: true,
        };
      }
    }
  );
}

// ── Helpers ──────────────────────────────────────────────────────────────────

/** Convert ISO 8601 datetime string to the AppleScript date literal format. */
function parseDateString(iso: string): string {
  const d = new Date(iso);
  // AppleScript accepts: "January 20, 2025 at 2:00:00 PM"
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

/** Convert a date-only string like "2025-01-20" to an AppleScript date literal. */
function parseDate(dateStr: string): string {
  const [y, mo, d] = dateStr.split("-").map(Number);
  const date = new Date(y, mo - 1, d, 12, 0, 0);
  return date.toLocaleDateString("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
  });
}

/** Format a timestamp (ms) as HH:MM. */
function formatTime(ms: number): string {
  const d = new Date(ms);
  return d.toLocaleTimeString("en-US", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}
