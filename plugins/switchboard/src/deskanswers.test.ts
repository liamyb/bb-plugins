// Run with `npm test` (Node's own test runner; Node 23.6+ strips the types).
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  DESK_ASK_ORIGIN,
  DESK_ASK_WINDOW_MS,
  addSentAsk,
  askLabel,
  answerParagraph,
  answerUnread,
  collectReply,
  readAfter,
  deskAnswer,
  deskAskStatus,
  deskAsks,
  firstSentence,
  handOffOf,
  latestTurnAnswersAsk,
  namedThreads,
  needsOlder,
  parseAnswerSeen,
  parseDeskLog,
  parseSentAsks,
  plainText,
  replyOf,
  startReply,
  unreadFrom,
  type DeskAsk,
  type DeskLog,
} from "./deskanswers.ts";

const T = 1_800_000_000_000;
const DESK = "thr_desk01";

function requested(seq: number, requestId: string, text: string, at: number, extra: Record<string, unknown> = {}) {
  return {
    seq,
    createdAt: at,
    type: "client/turn/requested",
    data: {
      requestId,
      initiator: "user",
      senderThreadId: null,
      input: [{ type: "text", text, mentions: [] }],
      ...extra,
    },
  };
}
const fromBox = { originPluginId: DESK_ASK_ORIGIN };
const accepted = (seq: number, id: string, at: number) => ({
  seq,
  createdAt: at,
  type: "turn/input/accepted",
  data: { clientRequestId: id },
});
const completed = (seq: number, at: number, status = "completed") => ({
  seq,
  createdAt: at,
  type: "turn/completed",
  data: { status },
});

// Newest first, the way bb's events API returns them with order=desc.
const LOG_ROWS = [
  accepted(32, "creq_c", T + 300_000),
  requested(31, "creq_c", "Can someone look at the landing page?", T + 299_000, fromBox),
  completed(30, T + 200_000),
  accepted(22, "creq_b", T + 120_000),
  requested(21, "creq_b", "Check the report", T + 119_000),
  completed(20, T + 60_000),
  accepted(11, "creq_a", T + 1_000),
  requested(10, "creq_a", "What's the link for the teaser deck?", T, fromBox),
];

test("the desk's log: its requests, which came from the box, and each turn", () => {
  const log = parseDeskLog(LOG_ROWS);
  assert.deepEqual(
    log.requests.map((request) => [request.requestId, request.fromBox]),
    [
      ["creq_a", true],
      ["creq_b", false],
      ["creq_c", true],
    ],
  );
  assert.deepEqual(log.turns, [
    { requestIds: ["creq_a"], startSeq: 11, endSeq: 20, endAt: T + 60_000, status: "completed" },
    { requestIds: ["creq_b"], startSeq: 22, endSeq: 30, endAt: T + 200_000, status: "completed" },
    { requestIds: ["creq_c"], startSeq: 32, endSeq: null, endAt: null, status: null },
  ]);
  assert.equal(log.since, T);
  assert.equal(log.complete, false);
});

test("a message steered into a running turn is part of it, and a turn begun before the log isn't counted", () => {
  const log = parseDeskLog([
    completed(5, T - 10),
    accepted(11, "creq_a", T + 1),
    accepted(12, "creq_x", T + 2),
    completed(20, T + 3),
  ]);
  assert.deepEqual(log.turns, [{ requestIds: ["creq_a", "creq_x"], startSeq: 11, endSeq: 20, endAt: T + 3, status: "completed" }]);
});

test("only the box's asks are listed, newest first, each with where it's got to", () => {
  const asks = deskAsks(new Map([[DESK, parseDeskLog(LOG_ROWS)]]), [], T + 400_000);
  assert.deepEqual(asks, [
    {
      key: "creq_c",
      deskId: DESK,
      at: T + 299_000,
      text: "Can someone look at the landing page?",
      seq: 31,
      state: "working",
      turn: null,
    },
    {
      key: "creq_a",
      deskId: DESK,
      at: T,
      text: "What's the link for the teaser deck?",
      seq: 10,
      state: "done",
      turn: { startSeq: 11, endSeq: 20, endAt: T + 60_000 },
    },
  ]);
});

test("a failed turn is stopped until bb retries it, and done once the retry finishes", () => {
  const base = [requested(10, "creq_a", "Ask", T, fromBox), accepted(11, "creq_a", T + 1), completed(12, T + 2, "failed")];
  const state = (rows: unknown[]) => deskAsks(new Map([[DESK, parseDeskLog(rows)]]), [], T + 10)[0].state;
  assert.equal(state(base), "stopped");
  // bb's retry has no plugin origin of its own, only the request it retries.
  const retry = requested(13, "creq_r", "Ask", T + 3, { retryOfRequestId: "creq_a" });
  assert.equal(state([...base, retry]), "queued");
  assert.equal(state([...base, retry, accepted(14, "creq_r", T + 4)]), "working");
  const done = deskAsks(
    new Map([[DESK, parseDeskLog([...base, retry, accepted(14, "creq_r", T + 4), completed(20, T + 5)])]]),
    [],
    T + 10,
  )[0];
  assert.equal(done.state, "done");
  assert.deepEqual(done.turn, { startSeq: 14, endSeq: 20, endAt: T + 5 });
});

test("an ask the box just sent shows before the desk's log has it, and once only after", () => {
  const sent = [
    { deskId: DESK, at: T - 500, text: "What's the link for the teaser deck?", delivery: "sent" as const },
    { deskId: DESK, at: T + 350_000, text: "And the board pack?", delivery: "queued" as const },
  ];
  const asks = deskAsks(new Map([[DESK, parseDeskLog(LOG_ROWS)]]), sent, T + 400_000);
  assert.deepEqual(
    asks.map((ask) => [ask.key, ask.state]),
    [
      [`sent:${T + 350_000}`, "queued"],
      ["creq_c", "working"],
      ["creq_a", "done"],
    ],
  );
  // With no log yet, a sent one is working and a queued one queued, with no
  // place in the desk's chat to open at.
  assert.deepEqual(
    deskAsks(new Map(), sent, T + 400_000).map((ask) => [ask.state, ask.seq]),
    [
      ["queued", null],
      ["working", null],
    ],
  );
  // Once the log has it, the ask opens at the event that logged it.
  assert.equal(asks.find((ask) => ask.key === "creq_a")?.seq, 10);
});

test("a sent ask whose text bb changed still matches its request by time", () => {
  const sent = [{ deskId: DESK, at: T + 298_000, text: "Can someone look at the landing page? ", delivery: "sent" as const }];
  const asks = deskAsks(new Map([[DESK, parseDeskLog(LOG_ROWS)]]), sent, T + 400_000);
  assert.deepEqual(asks.map((ask) => ask.key), ["creq_c", "creq_a"]);
});

test("a sent ask older than the log read so far is left out, not shown as queued", () => {
  const sent = [{ deskId: DESK, at: T - 3_600_000, text: "An old one", delivery: "queued" as const }];
  const log = parseDeskLog(LOG_ROWS);
  assert.deepEqual(deskAsks(new Map([[DESK, log]]), sent, T + 400_000).map((ask) => ask.key), ["creq_c", "creq_a"]);
  assert.equal(needsOlder(log, T - 3_600_000), true);
  assert.equal(needsOlder(log, T + 10), false);
  assert.equal(needsOlder({ ...log, complete: true }, T - 3_600_000), false);
});

test("asks older than the window drop out", () => {
  const asks = deskAsks(new Map([[DESK, parseDeskLog(LOG_ROWS)]]), [], T + DESK_ASK_WINDOW_MS + 100_000);
  assert.deepEqual(asks.map((ask) => ask.key), ["creq_c"]);
});

test("the desk's latest finished turn answered an ask, or didn't", () => {
  const log = parseDeskLog(LOG_ROWS);
  // The latest finished turn is the typed message.
  assert.equal(latestTurnAnswersAsk(log), false);
  assert.equal(latestTurnAnswersAsk(parseDeskLog([...LOG_ROWS, completed(40, T + 400_000)])), true);
  assert.equal(latestTurnAnswersAsk(undefined), false);
});

const tell = (seq: number, target: string, exitCode = 0) => ({
  seq,
  type: "item/completed",
  data: {
    item: {
      type: "commandExecution",
      command: `bb thread tell ${target} --mode auto --json --message-file - <<'EOF' | head -c 120\nRouted from the desk\nEOF`,
      status: exitCode === 0 ? "completed" : "failed",
      exitCode,
      aggregatedOutput: `{ "threadId": "${target}", "ok": true }`,
    },
  },
});
const message = (seq: number, text: string) => ({ seq, type: "item/completed", data: { item: { type: "agentMessage", text } } });

test("a reply is read over pages up to the turn's end, with the threads it handed the ask to", () => {
  let progress = startReply(11);
  progress = collectReply(progress, [message(12, "Looking."), tell(13, "thr_owner01")], 20, 2);
  assert.equal(progress.done, false);
  assert.equal(progress.after, 13);
  progress = collectReply(progress, [tell(14, "thr_other01", 1), message(15, "Sent it on."), completed(20, T)], 20, 100);
  assert.equal(progress.done, true);
  assert.deepEqual(replyOf(progress), { text: "Sent it on.", handedTo: ["thr_owner01"] });
});

test("a spawn hands the ask to the thread it made; help and other commands don't", () => {
  const spawn = (output: string, command = "bb thread spawn --project proj_x --title \"Look at it\" --json --prompt-file - <<'EOF'") => ({
    type: "commandExecution",
    command,
    status: "completed",
    exitCode: 0,
    aggregatedOutput: output,
  });
  assert.equal(handOffOf(spawn('{ "id": "thr_new0001", "projectId": "proj_x" }')), "thr_new0001");
  assert.equal(handOffOf(spawn("thr_new0002")), "thr_new0002");
  assert.equal(handOffOf(spawn("Usage: bb thread spawn", "bb thread spawn --help 2>&1 | head")), null);
  assert.equal(handOffOf(spawn("")), null);
  assert.equal(handOffOf({ type: "commandExecution", command: "bb thread show thr_abc123 --json", exitCode: 0 }), null);
  assert.equal(handOffOf({ type: "agentMessage", text: "bb thread tell thr_abc123" }), null);
});

test("the answer is the first sentence after the desk's preamble, in plain words", () => {
  const text = [
    "Still waiting on you here:",
    "- **The draft:** it needs your send.",
    "- **The check:** confirm the page.",
    "",
    "Here's the teaser deck: [Teaser: ten draft pages](https://example.com/deck). The live version is the one published this afternoon.",
    "",
    "```ui",
    'Threads(["thr_owner01"])',
    "```",
  ].join("\n");
  const answer = deskAnswer({ text, handedTo: [] }, () => null);
  assert.equal(answer.line, "Here's the teaser deck: Teaser: ten draft pages.");
  // A Threads card alone isn't a hand-off: the desk often points at a thread it hasn't sent anything.
  assert.equal(answer.routedTo, null);
});

test("a routed answer names the thread it was sent to, by its title", () => {
  const text =
    "**Not done: the weekly report, due 12:00.** It still needs your approval.\n\nI've sent this to @thread:thr_owner01, which owns the deck. It'll reply there.\n\n```ui\nThreads([\"thr_owner01\"])\n```";
  const answer = deskAnswer({ text, handedTo: ["thr_check01", "thr_owner01"] }, (id) =>
    id === "thr_owner01" ? "Teaser deck" : null,
  );
  assert.equal(answer.routedTo, "thr_owner01");
  assert.equal(answer.line, "I've sent this to Teaser deck, which owns the deck.");
  // Handed on but named nowhere: the first thread it went to.
  assert.equal(deskAnswer({ text: "Done.", handedTo: ["thr_check01"] }, () => null).routedTo, "thr_check01");
});

test("named threads: mentions first, then the Threads card", () => {
  assert.deepEqual(namedThreads('See @thread:thr_b2 and @thread:thr_a1#msg=4.\n```ui\nThreads(["thr_c3", "thr_a1"])\n```'), [
    "thr_b2",
    "thr_a1",
    "thr_c3",
  ]);
});

test("a table or a list gives a line of words, and a heading loses its marks", () => {
  assert.equal(answerParagraph("| | Today |\n|---|---|\n| Visits | 9 |\n\nToday is behind yesterday."), "Today is behind yesterday.");
  assert.equal(answerParagraph("Today is a bit behind yesterday so far.\n\n| a | b |"), "Today is a bit behind yesterday so far.");
  assert.equal(answerParagraph("- First thing\n- Second thing"), "First thing");
  assert.equal(
    answerParagraph("I didn't start another run, because the hub had already done it:\n- **Refresh:** it passed.\n- **Publish:** it ran."),
    "I didn't start another run, because the hub had already done it:",
  );
  assert.equal(answerParagraph("I've sent it on as the two changes:\n1. **The view:** answers show."), "I've sent it on as the two changes:");
  assert.equal(answerParagraph("## Summary"), "Summary");
  // Nothing but preamble: the preamble rather than nothing.
  assert.equal(answerParagraph("Still waiting on you here: the draft."), "Still waiting on you here: the draft.");
});

test("plain text drops formatting and keeps the words", () => {
  assert.equal(
    plainText("**Play Store:** I've set a `reminder` for *Thursday* and [linked it](https://x.test).", () => null),
    "Play Store: I've set a reminder for Thursday and linked it.",
  );
  assert.equal(plainText("Sent to @thread:thr_gone01.", () => null), "Sent to another thread.");
  assert.equal(plainText("the dk_sem view", () => null), "the dk_sem view");
});

test("the first sentence stops at a full stop before a new sentence, and long ones are cut", () => {
  assert.equal(firstSentence("Yes, it's already gone. The check was a false alarm."), "Yes, it's already gone.");
  assert.equal(firstSentence("It replied at 17:27: the check came back clean. On each day…"), "It replied at 17:27: the check came back clean.");
  assert.equal(firstSentence("Version 0.2.14 is live"), "Version 0.2.14 is live");
  const long = firstSentence("word ".repeat(100));
  assert.equal(long.length, 220);
  assert.ok(long.endsWith("…"));
});

const doneAsk: DeskAsk = {
  key: "creq_a",
  deskId: DESK,
  at: T,
  text: "Ask",
  state: "done",
  turn: { startSeq: 11, endSeq: 20, endAt: T + 60_000 },
  seq: 10,
};

test("an answer needs a look until it's opened, put away, or the desk or its thread is read since", () => {
  const never = () => false;
  assert.equal(answerUnread(doneAsk, null, {}, never), true);
  assert.equal(answerUnread(doneAsk, null, { creq_a: T + 70_000 }, never), false);
  assert.equal(answerUnread(doneAsk, null, {}, (id, at) => id === DESK && at === T + 60_000), false);
  assert.equal(answerUnread(doneAsk, "thr_owner01", {}, (id) => id === "thr_owner01"), false);
  assert.equal(answerUnread(doneAsk, null, {}, (id) => id === "thr_owner01"), true);
  assert.equal(answerUnread({ ...doneAsk, state: "working", turn: null }, null, {}, never), false);
});

test("a read after the answer counts, even once a later turn is unread", () => {
  const at = T + 60_000;
  const facts = { seenAt: undefined, lastReadAt: null, isUnread: true, finishedInPane: false };
  assert.equal(readAfter(undefined, at), false);
  assert.equal(readAfter(facts, at), false);
  // Read after it landed, then a newer turn came in: still read.
  assert.equal(readAfter({ ...facts, lastReadAt: at + 30_000, isUnread: true }, at), true);
  // Read as it landed, a second before the turn's end: counts while nothing newer is unread.
  assert.equal(readAfter({ ...facts, lastReadAt: at - 1_000, isUnread: false }, at), true);
  assert.equal(readAfter({ ...facts, lastReadAt: at - 1_000, isUnread: true }, at), false);
  // Read well before it landed.
  assert.equal(readAfter({ ...facts, lastReadAt: at - 60_000, isUnread: false }, at), false);
  // bb's mark on a pane you weren't looking at isn't a read.
  assert.equal(readAfter({ ...facts, lastReadAt: at + 30_000, isUnread: false, finishedInPane: true }, at), false);
  // Opened from Switchboard with this answer in, whatever bb says.
  assert.equal(readAfter({ ...facts, seenAt: at, finishedInPane: true }, at), true);
  assert.equal(readAfter({ ...facts, seenAt: at - 60_000 }, at), false);
});

test("an archived desk's unread flag comes from when it was read and when it last had news", () => {
  const at = T + 60_000;
  assert.equal(unreadFrom(at + 30_000, at), false);
  assert.equal(unreadFrom(at, at + 30_000), true);
  assert.equal(unreadFrom(null, at), true);
  assert.equal(unreadFrom(null, null), false);
  assert.equal(unreadFrom(at, null), false);
  // Yesterday's desk, read at four after its last answer at eleven, then
  // archived: its answers stay read.
  const read = { seenAt: undefined, lastReadAt: at + 5 * 3_600_000, finishedInPane: false };
  assert.equal(readAfter({ ...read, isUnread: unreadFrom(read.lastReadAt, at + 17_000) }, at), true);
});

test("status words: answered or routed once done", () => {
  assert.equal(deskAskStatus(doneAsk, null), "answered");
  assert.equal(deskAskStatus(doneAsk, "thr_owner01"), "routed");
  assert.equal(deskAskStatus({ state: "queued" }, null), "queued");
  assert.equal(deskAskStatus({ state: "stopped" }, null), "stopped");
});

test("saved asks: newest first, malformed and old ones dropped, capped", () => {
  const raw = JSON.stringify([
    { deskId: DESK, at: T, text: "One", delivery: "sent" },
    { deskId: DESK, at: T + 10, text: "Two", delivery: "queued" },
    { deskId: DESK, at: "soon", text: "Bad" },
    { deskId: DESK, at: T - DESK_ASK_WINDOW_MS - 1, text: "Old" },
  ]);
  assert.deepEqual(
    parseSentAsks(raw, T + 20).map((ask) => [ask.text, ask.delivery]),
    [
      ["Two", "queued"],
      ["One", "sent"],
    ],
  );
  assert.deepEqual(parseSentAsks("not json", T), []);
  let list = parseSentAsks(null, T);
  for (let index = 0; index < 25; index += 1) {
    list = addSentAsk(list, { deskId: DESK, at: T + index, text: `Ask ${index}`, delivery: "sent" }, T + index);
  }
  assert.equal(list.length, 20);
  assert.equal(list[0].text, "Ask 24");
});

test("seen answers: old and malformed entries dropped", () => {
  assert.deepEqual(
    parseAnswerSeen(JSON.stringify({ creq_a: T, creq_b: "x", creq_c: T - DESK_ASK_WINDOW_MS - 5 }), T + 1),
    { creq_a: T },
  );
  assert.deepEqual(parseAnswerSeen("[]", T), {});
  assert.deepEqual(parseAnswerSeen(null, T), {});
});

test("a drained batch's request is matched on any of its texts", () => {
  const rows = [
    requested(10, "creq_a", "First", T, { ...fromBox, inputGroups: [[{ type: "text", text: "First" }], [{ type: "text", text: "Second" }]] }),
  ];
  const log: DeskLog = parseDeskLog(rows);
  assert.deepEqual(log.requests[0].texts, ["First", "Second"]);
  const sent = [
    { deskId: DESK, at: T - 100, text: "First", delivery: "sent" as const },
    { deskId: DESK, at: T - 50, text: "Second", delivery: "queued" as const },
  ];
  // Both went as one request: one ask, not a second left queued.
  assert.deepEqual(
    deskAsks(new Map([[DESK, log]]), sent, T + 10).map((ask) => ask.key),
    ["creq_a"],
  );
});

test("an ask's label: its first line, without a quote mark, and a bare link as its site", () => {
  assert.equal(askLabel("Why is the count low?\nIt was higher yesterday."), "Why is the count low?");
  assert.equal(askLabel("> The figure was low.\n\nWhy?"), "The figure was low.");
  assert.equal(askLabel("https://app.example.com/t/abc?comment=1"), "example.com link");
  assert.equal(askLabel("https://www.example.org/x"), "example.org link");
  assert.equal(askLabel("See https://example.com/x for it"), "See https://example.com/x for it");
  assert.equal(askLabel("   "), "A file");
});
