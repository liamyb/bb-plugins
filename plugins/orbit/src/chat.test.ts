import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { OPENED_EVENT, RESTORE_MS, back, clickTarget, follow, openedDetail, pick, recall } from "./chat.ts";

// The event that tells Switchboard a chat was opened here is Switchboard's to
// define. Checked against its source when that's beside this folder.
const switchboardUrl = new URL("../../switchboard/src/waiting.ts", import.meta.url);
const skip = existsSync(fileURLToPath(switchboardUrl)) ? false : "Switchboard's source isn't beside this folder";

test("the opened-here event is the one Switchboard listens for, and it reads the thread from it", { skip }, async () => {
  const theirs = (await import(switchboardUrl.href)) as {
    OPENED_ELSEWHERE_EVENT: string;
    openedElsewhere(detail: unknown): string | null;
  };
  assert.equal(OPENED_EVENT, theirs.OPENED_ELSEWHERE_EVENT);
  assert.equal(theirs.openedElsewhere(openedDetail("thr_abc123")), "thr_abc123");
});

test("the opened-here event names the thread and says it came from Orbit", () => {
  assert.equal(OPENED_EVENT, "switchboard:thread-opened");
  assert.deepEqual(openedDetail("thr_abc123"), { threadId: "thr_abc123", source: "orbit" });
});

test("a thread picked on the map opens alone, with nothing to go back to", () => {
  assert.deepEqual(pick("thr_a"), { id: "thr_a", trail: [] });
  assert.equal(back(pick("thr_a")), null);
});

test("picking another thread on the map drops the trail", () => {
  const followed = follow(pick("thr_a"), "thr_b");
  assert.deepEqual(followed.trail, ["thr_a"]);
  assert.deepEqual(pick("thr_c"), { id: "thr_c", trail: [] });
});

test("a link followed in the chat remembers where you came from, a step at a time", () => {
  const first = follow(pick("thr_a"), "thr_b");
  const second = follow(first, "thr_c");
  assert.deepEqual(second, { id: "thr_c", trail: ["thr_a", "thr_b"] });
  const stepBack = back(second);
  assert.deepEqual(stepBack, { id: "thr_b", trail: ["thr_a"] });
  assert.deepEqual(back(stepBack!), { id: "thr_a", trail: [] });
  assert.equal(back(back(stepBack!)!), null);
});

test("a link to the thread that's already open changes nothing", () => {
  const chat = follow(pick("thr_a"), "thr_b");
  assert.equal(follow(chat, "thr_b"), chat);
});

test("a link followed with no chat open just opens it", () => {
  assert.deepEqual(follow(null, "thr_a"), { id: "thr_a", trail: [] });
});

test("a chat comes back when its page went a moment ago, and not later", () => {
  const chat = follow(pick("thr_a"), "thr_b");
  const at = 1_000_000;
  assert.equal(recall({ chat, at, pages: 0 }, at + 300), chat);
  assert.equal(recall({ chat, at, pages: 0 }, at + RESTORE_MS), chat);
  assert.equal(recall({ chat, at, pages: 0 }, at + RESTORE_MS + 1), null);
  assert.equal(recall({ chat, at, pages: 0 }, at - 10), null);
});

test("a page built while the old one is still on screen takes its chat, however long it's been open", () => {
  const chat = pick("thr_a");
  assert.equal(recall({ chat, at: 0, pages: 1 }, 9_000_000), chat);
});

test("with no chat left open, a new page starts with the map alone", () => {
  assert.equal(recall({ chat: null, at: 1_000, pages: 1 }, 1_100), null);
  assert.equal(recall({ chat: null, at: 1_000, pages: 0 }, 1_100), null);
});

test("a plain click opens the chat, Cmd-click a pane, and the setting hands plain clicks back to bb", () => {
  assert.equal(clickTarget({ modifier: false, chatInOrbit: true }), "chat");
  assert.equal(clickTarget({ modifier: true, chatInOrbit: true }), "pane");
  assert.equal(clickTarget({ modifier: false, chatInOrbit: false }), "thread");
  assert.equal(clickTarget({ modifier: true, chatInOrbit: false }), "pane");
});
