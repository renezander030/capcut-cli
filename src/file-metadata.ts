import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { resolve } from "node:path";

// Apple's xattr command represents binary values as hex with -px / -wx.
// Keep values in memory and suppress command errors, which can include arguments.
type AttributeCommand = (args: string[]) => string;
const xattr: AttributeCommand = (args) =>
  execFileSync("/usr/bin/xattr", args, {
    encoding: "utf8",
    timeout: 5000,
    maxBuffer: 1024 * 1024,
    stdio: ["ignore", "pipe", "pipe"],
  });

/** Copy and verify macOS file attributes before replacing an existing file.
 * Any read, write or verification failure refuses the replacement. Other
 * platforms and new files do not invoke a platform-specific command. */
export function preserveMacAttributes(
  source: string,
  replacement: string,
  platform: NodeJS.Platform = process.platform,
  command: AttributeCommand = xattr,
): void {
  if (platform !== "darwin" || !existsSync(source)) return;
  const from = resolve(source);
  const to = resolve(replacement);
  const hex = (value: string): string => {
    const result = value.replace(/\s/g, "");
    if (!/^(?:[\da-fA-F]{2})*$/.test(result)) throw new Error("Invalid attribute encoding");
    return result.toLowerCase();
  };
  try {
    const listed = command([from]);
    const names = listed === "" ? [] : listed.replace(/\n$/, "").split("\n");
    for (const name of names) {
      if (!name || name.includes("\r") || name.includes("\0")) throw new Error("Invalid attribute name");
      const value = hex(command(["-px", name, from]));
      command(["-wx", name, value, to]);
      if (hex(command(["-px", name, to])) !== value) throw new Error("Attribute verification failed");
    }
  } catch {
    throw new Error("refused [file-metadata]: Could not preserve macOS extended attributes; original file retained.");
  }
}
