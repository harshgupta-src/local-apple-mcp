import { execFile } from "child_process";
import { promisify } from "util";

const execFileAsync = promisify(execFile);

/**
 * Executes an AppleScript string via osascript and returns the trimmed stdout.
 * Throws an error with the stderr message on failure.
 */
export async function runAppleScript(script: string): Promise<string> {
  const lines = script.trim().split("\n");
  const args = lines.flatMap((line) => ["-e", line]);
  const { stdout, stderr } = await execFileAsync("osascript", args);
  if (stderr && stderr.trim()) {
    throw new Error(stderr.trim());
  }
  return stdout.trim();
}

/**
 * Executes a JXA (JavaScript for Automation) script via osascript -l JavaScript.
 * Much faster than AppleScript for Reminders queries on large databases.
 */
export async function runJXA(script: string): Promise<string> {
  const { stdout, stderr } = await execFileAsync("osascript", ["-l", "JavaScript", "-e", script]);
  if (stderr && stderr.trim()) {
    throw new Error(stderr.trim());
  }
  return stdout.trim();
}

/**
 * Escapes a string so it can be safely embedded inside an AppleScript string literal.
 * AppleScript strings use double-quotes; backslashes and double-quotes must be escaped.
 */
export function escapeAppleScriptString(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

/**
 * Escapes a string for safe embedding inside a SQL string literal (single-quoted).
 * Prevents SQL injection by doubling single quotes.
 */
export function escapeSQLString(value: string): string {
  return value.replace(/'/g, "''");
}
