import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, it } from "node:test";
import { replaceAtomic } from "../dist/atomic-write.js";
import { preserveMacAttributes } from "../dist/file-metadata.js";

function files(t) {
  const dir = mkdtempSync(join(tmpdir(), "capcut-metadata-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const source = join(dir, "-original file.json");
  const replacement = join(dir, "replacement.json");
  writeFileSync(source, "before");
  writeFileSync(replacement, "after");
  return { dir, source, replacement };
}

// Synthetic filesystem attributes exercise Apple's documented command protocol;
// they do not represent an app-authored draft or a protected system attribute.
describe("atomic file metadata", () => {
  it("copies binary, spaced-name and empty attributes and verifies every value", (t) => {
    const { source, replacement } = files(t);
    const attrs = new Map([
      ["user.caption", "00ff\n ab"],
      ["user.empty value", ""],
    ]);
    const written = new Map();
    const calls = [];
    preserveMacAttributes(source, replacement, "darwin", (args) => {
      calls.push(args);
      if (args.length === 1) return `${[...attrs.keys()].join("\n")}\n`;
      if (args[0] === "-wx") {
        written.set(args[1], args[2]);
        return "";
      }
      return args[2] === resolve(source) ? attrs.get(args[1]) : written.get(args[1]);
    });
    assert.deepEqual(
      [...written],
      [
        ["user.caption", "00ffab"],
        ["user.empty value", ""],
      ],
    );
    assert.equal(calls.length, 7);
    assert.equal(readFileSync(source, "utf8"), "before");
    assert.equal(readFileSync(replacement, "utf8"), "after");
  });
  it("leaves kernel-managed attributes such as com.apple.provenance to macOS (#194)", (t) => {
    const { source, replacement } = files(t);
    const names = ["com.apple.provenance", "com.apple.macl", "com.apple.rootless", "user.caption"];
    const touched = [];
    preserveMacAttributes(source, replacement, "darwin", (args) => {
      if (args.length === 1) return `${names.join("\n")}\n`;
      touched.push(args[1]);
      if (args[0] === "-wx") return "";
      // The kernel rewrites provenance on the replacement, so a copy would never verify.
      return args[1] === "user.caption" ? "ff" : args[2] === resolve(source) ? "0102" : "0103";
    });
    assert.deepEqual([...new Set(touched)], ["user.caption"]);
  });
  for (const platform of ["linux", "win32"]) {
    it(`does not invoke a macOS command on ${platform}`, (t) => {
      const { source, replacement } = files(t);
      preserveMacAttributes(source, replacement, platform, () => {
        assert.fail("unexpected command");
      });
    });
  }
  it("accepts a source with no attributes", (t) => {
    const { source, replacement } = files(t);
    let calls = 0;
    preserveMacAttributes(source, replacement, "darwin", () => {
      calls++;
      return "";
    });
    assert.equal(calls, 1);
  });
  it("does not inspect a new target", (t) => {
    const { replacement, dir } = files(t);
    preserveMacAttributes(join(dir, "new.json"), replacement, "darwin", () => {
      assert.fail("unexpected command");
    });
  });
  for (const failure of ["list", "read", "write", "verify", "encoding"]) {
    it(`refuses ${failure} failure without exposing attribute values`, (t) => {
      const { source, replacement } = files(t);
      const run = (args) => {
        if (
          (failure === "list" && args.length === 1) ||
          (failure === "read" && args[0] === "-px") ||
          (failure === "write" && args[0] === "-wx")
        )
          throw new Error("PRIVATE ATTRIBUTE DATA");
        if (args.length === 1) return "user.caption\n";
        if (args[0] === "-wx") return "";
        if (failure === "encoding") return "not hex";
        return failure === "verify" && args[2] === resolve(replacement) ? "fe" : "ff";
      };
      assert.throws(
        () => preserveMacAttributes(source, replacement, "darwin", run),
        (error) => {
          assert.match(error.message, /refused \[file-metadata\]/);
          assert.doesNotMatch(error.message, /PRIVATE ATTRIBUTE DATA/);
          return true;
        },
      );
      assert.equal(readFileSync(source, "utf8"), "before");
    });
  }
  it("retains the original and removes its staging file when the platform metadata command fails", {
    skip: process.platform !== "linux",
  }, (t) => {
    const { source, dir } = files(t);
    const platform = Object.getOwnPropertyDescriptor(process, "platform");
    Object.defineProperty(process, "platform", { value: "darwin" });
    try {
      assert.throws(() => replaceAtomic(source, "changed"), /refused \[file-metadata\]/);
    } finally {
      Object.defineProperty(process, "platform", platform);
    }
    assert.equal(readFileSync(source, "utf8"), "before");
    assert.deepEqual(readdirSync(dir).sort(), ["-original file.json", "replacement.json"]);
  });
  it("preserves real binary and empty extended attributes across an atomic replacement", {
    skip: process.platform !== "darwin",
  }, (t) => {
    const { dir, source } = files(t);
    execFileSync("/usr/bin/xattr", ["-wx", "org.capcutcli.test.binary", "00ffab", source]);
    execFileSync("/usr/bin/xattr", ["-wx", "org.capcutcli.test.empty", "", source]);
    replaceAtomic(source, "changed");
    assert.equal(readFileSync(source, "utf8"), "changed");
    assert.equal(
      execFileSync("/usr/bin/xattr", ["-px", "org.capcutcli.test.binary", source], { encoding: "utf8" })
        .replace(/\s/g, "")
        .toLowerCase(),
      "00ffab",
    );
    assert.equal(
      execFileSync("/usr/bin/xattr", ["-px", "org.capcutcli.test.empty", source], { encoding: "utf8" }).trim(),
      "",
    );
    assert.deepEqual(readdirSync(dir).sort(), ["-original file.json", "replacement.json"]);
  });
});
