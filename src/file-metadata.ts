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

/** Attributes the macOS kernel owns. A user process cannot copy them: a write
 * exits 0 but the kernel stores its own value (com.apple.provenance tags the
 * writing process, #194), or the write is denied (macl, rootless). The kernel
 * sets them on the replacement itself, so they are left to it. */
const KERNEL_MANAGED = new Set(["com.apple.provenance", "com.apple.macl", "com.apple.rootless"]);

/** Copy and verify macOS file attributes before replacing an existing file.
 * Any read, write or verification failure refuses the replacement. Kernel-
 * managed attributes are skipped. Other platforms and new files do not invoke
 * a platform-specific command. */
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
      if (KERNEL_MANAGED.has(name)) continue;
      const value = hex(command(["-px", name, from]));
      command(["-wx", name, value, to]);
      if (hex(command(["-px", name, to])) !== value) throw new Error("Attribute verification failed");
    }
  } catch {
    throw new Error("refused [file-metadata]: Could not preserve macOS extended attributes; original file retained.");
  }
}
