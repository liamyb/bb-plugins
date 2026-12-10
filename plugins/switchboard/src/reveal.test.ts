import { strict as assert } from "node:assert";
import { test } from "node:test";
import { revealOf, sameReveal, withReveal, withoutReveal } from "./reveal.ts";

const target = { threadId: "thr_desk", seq: 399 };

test("a reveal goes into the router's state under a new key, keeping what was there", () => {
  const state = { usr: { from: "list" }, key: "abc", idx: 4 };
  assert.deepEqual(withReveal(state, target, "sb1"), {
    usr: { from: "list", searchMessageSeq: 399, searchThreadId: "thr_desk" },
    key: "sb1",
    idx: 4,
  });
  assert.deepEqual(state, { usr: { from: "list" }, key: "abc", idx: 4 }, "the state passed in isn't changed");
});

test("a reveal works from an empty history state", () => {
  assert.deepEqual(withReveal(null, target, "sb1"), {
    key: "sb1",
    usr: { searchMessageSeq: 399, searchThreadId: "thr_desk" },
  });
  assert.deepEqual(withReveal({ usr: null, idx: 0 }, target, "sb1"), {
    usr: { searchMessageSeq: 399, searchThreadId: "thr_desk" },
    idx: 0,
    key: "sb1",
  });
});

test("the reveal in a state reads back, and nothing reads from a state without one", () => {
  assert.deepEqual(revealOf(withReveal({ idx: 2 }, target, "sb1")), target);
  assert.equal(revealOf(null), null);
  assert.equal(revealOf({ usr: { searchMessageSeq: "399", searchThreadId: "thr_desk" } }), null);
  assert.equal(revealOf({ usr: { searchMessageSeq: 399 } }), null);
});

test("clearing a reveal leaves the rest of the state, under a new key", () => {
  const revealed = withReveal({ usr: { from: "list" }, idx: 4, key: "abc" }, target, "sb1");
  assert.deepEqual(withoutReveal(revealed, "sb2"), { usr: { from: "list" }, idx: 4, key: "sb2" });
});

test("there's nothing to clear from a state without a reveal", () => {
  assert.equal(withoutReveal({ usr: { from: "list" }, idx: 4, key: "abc" }, "sb2"), null);
  assert.equal(withoutReveal(null, "sb2"), null);
});

test("two reveals match only on the same thread and message", () => {
  assert.equal(sameReveal(target, { threadId: "thr_desk", seq: 399 }), true);
  assert.equal(sameReveal(target, { threadId: "thr_desk", seq: 400 }), false);
  assert.equal(sameReveal(target, { threadId: "thr_other", seq: 399 }), false);
  assert.equal(sameReveal(target, null), false);
});
