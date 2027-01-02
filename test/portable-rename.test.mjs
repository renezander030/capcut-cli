import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { renameWhenReleased } from "./helpers/rename-when-released.mjs";

describe("portable folder rename retry", () => {
  for (const code of ["EPERM", "EBUSY", "EACCES"]) {
    it(`waits beyond two seconds for a Windows ${code} lock`, () => {
      let clock = 0;
      const pauses = [];
      const calls = [];
      renameWhenReleased("from", "to", {
        platform: "win32",
        now: () => clock,
        wait: (ms) => {
          pauses.push(ms);
          clock += ms;
        },
        rename: (...args) => {
          calls.push(args);
          if (clock < 5_000) throw Object.assign(new Error("locked"), { code });
        },
      });
      assert.ok(clock >= 5_000 && clock < 30_000);
      assert.deepEqual(pauses.slice(0, 5), [100, 200, 400, 800, 1_000]);
      assert.ok(calls.every((args) => args[0] === "from" && args[1] === "to"));
    });
  }

  it("fails with the original error after 30 seconds", () => {
    let clock = 0;
    const error = Object.assign(new Error("still locked"), { code: "EPERM" });
    assert.throws(
      () =>
        renameWhenReleased("from", "to", {
          platform: "win32",
          now: () => clock,
          wait: (ms) => {
            clock += ms;
          },
          rename: () => {
            throw error;
          },
        }),
      (caught) => caught === error,
    );
    assert.equal(clock, 30_000);
  });

  for (const [platform, code] of [
    ["linux", "EPERM"],
    ["darwin", "EBUSY"],
    ["win32", "ENOENT"],
  ]) {
    it(`fails immediately for ${platform} ${code}`, () => {
      const error = Object.assign(new Error("rename failed"), { code });
      assert.throws(
        () =>
          renameWhenReleased("from", "to", {
            platform,
            wait: () => assert.fail("must not wait"),
            rename: () => {
              throw error;
            },
          }),
        (caught) => caught === error,
      );
    });
  }
});
