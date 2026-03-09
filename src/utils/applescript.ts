import { exec } from "child_process";
import { promisify } from "util";

const execAsync = promisify(exec);

/**
 * Executes an AppleScript string via osascript and returns the trimmed stdout.
 * Throws an error with the stderr message on failure.
 */
export async function runAppleScript(script: string): Promise<string> {
  const { stdout, stderr } = await execAsync(`osascript -e ${JSON.stringify(script)}`);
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
