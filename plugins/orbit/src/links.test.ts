// src/links.ts is a copy of Switchboard's link rules for a chat on a plugin's
// page. These tests run both over the same inputs and fail when they
// disagree. They're skipped when Switchboard's source isn't beside this
// folder (an install of Orbit alone).
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import * as mine from "./links.ts";

const theirsUrl = new URL("../../switchboard/src/slideout.ts", import.meta.url);
const skip = existsSync(fileURLToPath(theirsUrl)) ? false : "Switchboard's source isn't beside this folder";

const ORIGIN = "http://127.0.0.1:38886";
const ROOT = "/Users/someone/My Drive/workspace";

const hrefs = [
  "/threads/thr_abc123",
  "/projects/proj_1/threads/thr_abc123",
  "/projects/proj_1/threads/thr_abc123/#msg=42",
  `${ORIGIN}/threads/thr_abc123?x=1`,
  "https://example.com/threads/thr_abc123",
  "/threads/thr_ABC",
  "/threads/",
  "/plugins/orbit/orbit",
  "notes/plan.md",
  "",
  "#top",
  "http://[bad",
];

const fileHrefs = [
  "notes/call-sheet.md",
  "./notes/a b.md",
  "notes/a%20b.md#L12",
  "notes/../plan.md?x=1",
  "../outside.md",
  `${ROOT}/notes/call-sheet.md`,
  `${ROOT}-two/a.md`,
  "file:///Users/someone/My%20Drive/workspace/notes/call-sheet.md",
  "file:///etc/hosts",
  "https://example.com/a.md",
  "mailto:someone@example.com",
  "#section",
  "//example.com/a.md",
  "notes/",
  "notes/%E0%A4%A.md",
  "",
];

const titles = ["Open “Launch readiness”", " Open “Two\nlines” ", "Open “”", "Show the whole message", "Open \"Plain quotes\"", ""];

const threads = [
  { id: "thr_a", displayTitle: "Launch readiness" },
  { id: "thr_b", displayTitle: "Weekly numbers " },
  { id: "thr_c", displayTitle: "Weekly numbers" },
  { id: "thr_d", displayTitle: "One of a kind" },
];

test("thread links read the same as Switchboard's", { skip }, async () => {
  const theirs = (await import(theirsUrl.href)) as typeof mine;
  for (const href of hrefs) {
    assert.equal(mine.threadIdFromHref(href, ORIGIN), theirs.threadIdFromHref(href, ORIGIN), href);
  }
});

test("workspace file links read the same as Switchboard's", { skip }, async () => {
  const theirs = (await import(theirsUrl.href)) as typeof mine;
  for (const href of fileHrefs) {
    for (const root of [ROOT, `${ROOT}/`, null]) {
      assert.equal(mine.workspaceFileFromHref(href, root), theirs.workspaceFileFromHref(href, root), `${href} under ${root}`);
    }
  }
});

test("Threads card rows read the same as Switchboard's", { skip }, async () => {
  const theirs = (await import(theirsUrl.href)) as typeof mine;
  for (const title of titles) assert.equal(mine.cardRowTitle(title), theirs.cardRowTitle(title), title);
  for (const title of ["Launch readiness", "Weekly numbers", "One of a kind ", "Nobody's"]) {
    assert.equal(mine.threadIdForTitle(title, threads), theirs.threadIdForTitle(title, threads), title);
  }
});

test("the trail of followed links grows the same as Switchboard's", { skip }, async () => {
  const theirs = (await import(theirsUrl.href)) as typeof mine;
  const cases: [string[], string | null, string][] = [
    [[], null, "thr_b"],
    [[], "thr_a", "thr_b"],
    [["thr_a"], "thr_b", "thr_b"],
    [["thr_a"], "thr_b", "thr_c"],
  ];
  for (const [trail, current, next] of cases) {
    assert.deepEqual(mine.followTrail(trail, current, next), theirs.followTrail(trail, current, next));
  }
});

// What Orbit relies on, pinned, so it's checked with or without Switchboard beside it.

test("a thread link is a path on this origin with a thread id in it", () => {
  assert.equal(mine.threadIdFromHref("/projects/proj_1/threads/thr_abc123", ORIGIN), "thr_abc123");
  assert.equal(mine.threadIdFromHref(`${ORIGIN}/threads/thr_abc123#msg=4`, ORIGIN), "thr_abc123");
  assert.equal(mine.threadIdFromHref("https://example.com/threads/thr_abc123", ORIGIN), null);
  assert.equal(mine.threadIdFromHref("notes/plan.md", ORIGIN), null);
});

test("a workspace file link is a path inside the chat's checkout", () => {
  assert.equal(mine.workspaceFileFromHref("notes/a%20b.md#L12", ROOT), "notes/a b.md");
  assert.equal(mine.workspaceFileFromHref(`${ROOT}/notes/plan.md`, ROOT), "notes/plan.md");
  assert.equal(mine.workspaceFileFromHref("../outside.md", ROOT), null);
  assert.equal(mine.workspaceFileFromHref("https://example.com/a.md", ROOT), null);
});

test("a Threads card row names its thread by title, when only one has it", () => {
  assert.equal(mine.cardRowTitle("Open “Launch readiness”"), "Launch readiness");
  assert.equal(mine.cardRowTitle("Show the whole message"), null);
  assert.equal(mine.threadIdForTitle("Launch readiness", threads), "thr_a");
  assert.equal(mine.threadIdForTitle("Weekly numbers", threads), null);
});
