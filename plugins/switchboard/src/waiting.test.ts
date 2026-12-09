// Run with `npm test` (Node's own test runner; Node 23.6+ strips the types).
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  askStatus,
  badgeFor,
  buildWaiting,
  findDesk,
  formatAgo,
  chainCheck,
  chainWanted,
  asksWanted,
  hasUnread,
  OPENED_ELSEWHERE_EVENT,
  OPENED_INPUT_MS,
  holdThread,
  holdsOnOpen,
  openedElsewhere,
  opensAsYours,
  judge,
  judgedOrigins,
  ledgerFileName,
  ledgerFolder,
  markSeen,
  newestPerThread,
  originOf,
  parseLedger,
  parseSeen,
  parseTurnEvents,
  relayCheck,
  releasedHolds,
  repliedSince,
  sectionIdsFor,
  segmentTurns,
  stepPanes,
  tally,
  turnAt,
  turnsWanted,
  unreadTurns,
  unreadVerdict,
  withoutHolds,
  type DeskFacts,
  type RelayCheck,
  type TurnSegment,
  type WaitingFacts,
  type WaitingInput,
  type WaitingRow,
  canDismiss,
  countedRows,
  ledgerStatus,
  nextDismissal,
  parseDismissed,
  addPutAway,
  offeredPutAway,
  parsePutAway,
  withEntry,
  waitingAndHidden,
  sameTurnAs,
  PUT_AWAY_LIMIT,
  type PutAway,
} from "./waiting.ts";

function thread(id: string, extra: Partial<WaitingFacts> = {}): WaitingFacts {
  return {
    id,
    parentThreadId: null,
    status: "idle",
    runtimeStatus: "idle",
    hasPendingInteraction: false,
    indicator: "none",
    isUnread: false,
    isHidden: false,
    isArchived: false,
    latestAttentionAt: 1_000,
    updatedAt: 1_000,
    lastReadAt: 1_000,
    sectionId: null,
    ...extra,
  };
}

const noRelay: RelayCheck = () => false;

function input(threads: WaitingFacts[], extra: Partial<WaitingInput> = {}): WaitingInput {
  return {
    threads,
    finishedInPanes: new Set(),
    seen: {},
    turns: new Map(),
    isRelay: noRelay,
    keep: null,
    ...extra,
  };
}

function groups(rows: readonly WaitingRow[]): string[] {
  return rows.map((row) => `${row.group}:${row.id}`);
}

const you = { kind: "you" } as const;
const fromThread = (threadId: string) => ({ kind: "thread", threadId }) as const;
const done = (completedAt: number, ...origins: TurnSegment["origins"]): TurnSegment => ({
  completedAt,
  origins,
});
const running = (...origins: TurnSegment["origins"]): TurnSegment => ({ completedAt: null, origins });

test("bb's turn request fields say who started a turn", () => {
  assert.deepEqual(originOf({ initiator: "user", senderThreadId: null }), you);
  assert.deepEqual(
    originOf({ initiator: "agent", senderThreadId: "thr_desk" }),
    fromThread("thr_desk"),
  );
  assert.deepEqual(
    originOf({
      initiator: "system",
      systemMessageKind: "child-completed",
      systemMessageSubject: { kind: "thread", threadId: "thr_kid" },
    }),
    { kind: "child", threadId: "thr_kid" },
  );
  // An automation's run reads as the user's, so its envelope decides.
  assert.deepEqual(
    originOf({
      initiator: "user",
      source: "spawn",
      input: [{ type: "text", text: "[bb automation due:auto_x]\n\nYou are today's desk" }],
    }),
    { kind: "automation" },
  );
  assert.deepEqual(originOf(null), you);
});

test("turn events parse newest first and skip anything else", () => {
  const events = parseTurnEvents([
    { seq: 5, createdAt: 50, type: "client/turn/requested", data: { initiator: "user" } },
    { seq: 9, createdAt: 90, type: "turn/completed", data: {} },
    { seq: "7", createdAt: 70, type: "turn/completed" },
    { seq: 8, createdAt: 80, type: "item/completed" },
    { seq: 6, type: "turn/completed" },
    "junk",
  ]);
  assert.deepEqual(
    events.map((event) => `${event.kind}@${event.seq}`),
    ["completed@9", "completed@7", "requested@5"],
  );
  assert.deepEqual(parseTurnEvents({ rows: [] }), []);
});

test("events cut into turns, and a cut-off oldest turn is dropped", () => {
  const events = parseTurnEvents([
    { seq: 10, createdAt: 100, type: "client/turn/requested", data: { initiator: "user" } },
    { seq: 9, createdAt: 90, type: "turn/completed" },
    { seq: 8, createdAt: 80, type: "client/turn/requested", data: { initiator: "agent", senderThreadId: "thr_a" } },
    { seq: 7, createdAt: 70, type: "client/turn/requested", data: { initiator: "user" } },
    { seq: 6, createdAt: 60, type: "turn/completed" },
  ]);
  const all = segmentTurns(events, true);
  assert.deepEqual(all, [
    { ...running(you), startedAt: 100, youAt: 100 },
    // A hand-off's request carries when it arrived; a turn, when its first
    // request came, and when you last sent something in it.
    { ...done(90, { ...fromThread("thr_a"), at: 80 }, you), startedAt: 70, youAt: 70 },
    done(60),
  ]);
  // Read to the limit: the oldest turn may be missing its requests.
  assert.deepEqual(segmentTurns(events, false), all.slice(0, 2));
});

test("a turn is yours if you, a child or a relay thread started any part of it", () => {
  const desk: RelayCheck = (id) => id === "thr_desk";
  assert.deepEqual(judge([you], noRelay), { kind: "reply" });
  assert.deepEqual(judge([{ kind: "child", threadId: "thr_kid" }], noRelay), { kind: "reply" });
  assert.deepEqual(judge([fromThread("thr_desk")], desk), { kind: "reply" });
  assert.deepEqual(judge([fromThread("thr_hub"), you], noRelay), { kind: "reply" });
  assert.deepEqual(judge([fromThread("thr_hub"), { kind: "automation" }], noRelay), {
    kind: "fyi",
    from: fromThread("thr_hub"),
  });
  assert.deepEqual(judge([], noRelay), { kind: "unknown" });
  // A sender whose section isn't known yet can't be called FYI.
  assert.deepEqual(judge([fromThread("thr_old")], () => null), { kind: "unknown" });
});

test("only turns that finished after the last read decide, else the newest one", () => {
  const segments = [
    running(),
    done(300, fromThread("thr_hub")), // a "noted" reply to a hand-off, unread
    done(200, you), // your question, answered and read
  ];
  assert.deepEqual(unreadVerdict(segments, 250, noRelay), {
    kind: "fyi",
    from: fromThread("thr_hub"),
  });
  // Both unread: your answer is in there.
  assert.deepEqual(unreadVerdict(segments, 150, noRelay), { kind: "reply" });
  // bb marked it read as it finished (a pane): the newest turn decides.
  assert.deepEqual(unreadVerdict(segments, 400, noRelay), {
    kind: "fyi",
    from: fromThread("thr_hub"),
  });
  assert.deepEqual(unreadVerdict([running(you)], 100, noRelay), { kind: "unknown" });
});

test("a compact and a retry's \"Please continue.\" are maintenance, not yours", () => {
  const maintenance = { kind: "maintenance" } as const;
  // `bb thread tell --compact-first` sends the compact as the user's.
  assert.deepEqual(
    originOf({ initiator: "user", source: "tell", input: [{ type: "text", text: "/compact" }] }),
    maintenance,
  );
  assert.deepEqual(
    originOf({ initiator: "system", systemMessageSubject: null, input: [{ type: "text", text: "Please continue." }] }),
    maintenance,
  );
  // A child's notice with those words is still the child's.
  assert.deepEqual(
    originOf({
      initiator: "system",
      systemMessageSubject: { kind: "thread", threadId: "thr_kid" },
      input: [{ type: "text", text: "Please continue." }],
    }),
    { kind: "child", threadId: "thr_kid" },
  );
  assert.deepEqual(judge([maintenance], noRelay), { kind: "unknown" });
  assert.deepEqual(judge([maintenance, fromThread("thr_hub")], noRelay), {
    kind: "fyi",
    from: fromThread("thr_hub"),
  });
  // A compact before a hand-off no longer makes it a reply.
  const segments = [running(), done(300, fromThread("thr_hub")), done(200, maintenance), done(100, you)];
  assert.deepEqual(unreadTurns(segments, 150), [segments[1]]);
  assert.deepEqual(unreadVerdict(segments, 150, noRelay), { kind: "fyi", from: fromThread("thr_hub") });
  // A retry's output, unread on its own, is judged by the turn it continued.
  const retried = [running(), done(300, maintenance), done(200, you)];
  assert.deepEqual(unreadVerdict(retried, 250, noRelay), { kind: "reply" });
});

test("the turn a hand-off came from is the sender's newest turn started by then", () => {
  const compact = { kind: "maintenance" } as const;
  const segments: TurnSegment[] = [
    { ...running(you), startedAt: 500 },
    { ...done(450, compact), startedAt: 400 },
    { ...done(390, fromThread("thr_desk")), startedAt: 300 },
    { ...done(250, you), startedAt: 200 },
  ];
  // Sent at 320 but queued behind a compact: still the turn that started at 300.
  assert.equal(turnAt(segments, 420), segments[2]);
  assert.equal(turnAt(segments, 320), segments[2]);
  assert.equal(turnAt(segments, 260), segments[3]);
  assert.equal(turnAt(segments, 520), segments[0]);
  assert.equal(turnAt(segments, 100), null);
});

test("a hand-off is yours when the thread that sent it was working for you", () => {
  // You → desk (relay) → a thread the desk started → a thread it handed work to.
  const desk = (id: string) => (id === "thr_desk" ? true : id === "thr_gone" ? null : false);
  const turns: Record<string, TurnSegment[]> = {
    // Spawned by the desk: bb records its first turn as yours.
    thr_spawned: [running(), { ...done(200, you), startedAt: 100 }],
    // Asked by the desk, which counts too.
    thr_routed: [running(), { ...done(200, { ...fromThread("thr_desk"), at: 90 }), startedAt: 90 }],
    // A hub writing up an automation's run: not for you.
    thr_hub: [running(), { ...done(200, { kind: "automation" }), startedAt: 100 }],
    // Handed on by the desk's thread, three threads from you.
    thr_second: [running(), { ...done(300, { ...fromThread("thr_spawned"), at: 150 }), startedAt: 160 }],
    thr_third: [running(), { ...done(400, { ...fromThread("thr_second"), at: 250 }), startedAt: 260 }],
    thr_fourth: [running(), { ...done(500, { ...fromThread("thr_third"), at: 350 }), startedAt: 360 }],
    thr_loop: [running(), { ...done(200, { ...fromThread("thr_loop"), at: 120 }), startedAt: 110 }],
  };
  const check = chainCheck(desk, (id) => turns[id]);
  assert.equal(check("thr_desk"), true);
  assert.equal(check("thr_spawned", 150), true);
  assert.equal(check("thr_routed", 150), true);
  assert.equal(check("thr_hub", 150), false);
  // Up to three threads back, and no further.
  assert.equal(check("thr_second", 250), true);
  assert.equal(check("thr_third", 350), true);
  assert.equal(check("thr_fourth", 450), false);
  // Not read yet, gone, or sent before its turns reach back: unknown.
  assert.equal(check("thr_unread", 150), null);
  assert.equal(check("thr_gone", 150), null);
  assert.equal(check("thr_spawned", 50), null);
  // No time to match it on (an old test fixture): its section decides.
  assert.equal(check("thr_spawned"), false);
  assert.equal(check("thr_loop", 150), false);
  // In a row: an unread hand-off from the desk's thread is a reply.
  assert.deepEqual(unreadVerdict([running(), done(300, { ...fromThread("thr_spawned"), at: 150 })], 200, check), {
    kind: "reply",
  });
});

test("the chain asks for each sender's turns, then the next sender's", () => {
  const desk = (id: string) => id === "thr_desk";
  const handOff = { ...fromThread("thr_spawned"), at: 150 };
  assert.deepEqual([...chainWanted([handOff, you], desk, () => undefined)], [["thr_spawned", 150]]);
  // Once read, its own sender is next, at the time it reached the desk's thread.
  const turns: Record<string, TurnSegment[]> = {
    thr_spawned: [running(), { ...done(200, { ...fromThread("thr_hub"), at: 120 }), startedAt: 120 }],
  };
  assert.deepEqual([...chainWanted([handOff], desk, (id) => turns[id])], [["thr_hub", 120]]);
  // The desk itself needs nothing read.
  assert.deepEqual([...chainWanted([{ ...fromThread("thr_desk"), at: 10 }], desk, () => undefined)], []);
  // What a row is judged on: the running turn while busy, else what's unread.
  const segments = [running(handOff), done(300, you), done(100, fromThread("thr_hub"))];
  assert.deepEqual(judgedOrigins(thread("a", { status: "active" }), segments), [handOff]);
  assert.deepEqual(judgedOrigins(thread("a", { lastReadAt: 200 }), segments), [you]);
});

test("relay sections match by name or id, and an unknown sender stays unknown", () => {
  const sections = [
    { id: "sec_desk", name: "Front desk" },
    { id: "sec_vend", name: "Vendors" },
  ];
  const where: Record<string, string | null> = { thr_desk: "sec_desk", thr_hub: "sec_vend", thr_loose: null };
  const check = relayCheck(" front DESK ", sections, (id) => where[id]);
  assert.equal(check("thr_desk"), true);
  assert.equal(check("thr_hub"), false);
  assert.equal(check("thr_loose"), false);
  assert.equal(check("thr_archived"), null);
  assert.equal(relayCheck("sec_vend", sections, (id) => where[id])("thr_hub"), true);
  assert.equal(relayCheck("", sections, () => undefined)("thr_desk"), false);
});

test("unread is bb's flag, attention after the last read, or a pane that finished unwatched", () => {
  assert.equal(hasUnread(thread("a"), new Set(), {}), false);
  assert.equal(hasUnread(thread("a", { isUnread: true }), new Set(), {}), true);
  assert.equal(hasUnread(thread("a", { latestAttentionAt: 2_000 }), new Set(), {}), true);
  assert.equal(hasUnread(thread("a", { lastReadAt: null }), new Set(), {}), true);
  assert.equal(hasUnread(thread("a"), new Set(["a"]), {}), true);
  // Opened here since it last finished.
  assert.equal(hasUnread(thread("a", { latestAttentionAt: 2_000 }), new Set(["a"]), { a: 2_000 }), false);
  // And finished again after that.
  assert.equal(hasUnread(thread("a", { latestAttentionAt: 3_000 }), new Set(), { a: 2_000 }), true);
});

test("the 3 Nov case: replies, FYI hand-offs shown, children left out", () => {
  const unread = { latestAttentionAt: 2_000 };
  const threads = [
    thread("thr_answered", unread),
    thread("thr_finding", { ...unread, latestAttentionAt: 2_100 }),
    thread("thr_noted", unread),
    thread("thr_parent"),
    thread("thr_stale_child", { ...unread, parentThreadId: "thr_parent" }),
    thread("thr_asking_child", { parentThreadId: "thr_parent", hasPendingInteraction: true }),
    thread("thr_read"),
  ];
  const turns = new Map<string, TurnSegment[]>([
    ["thr_answered", [running(), done(1_900, you)]],
    ["thr_finding", [running(), done(2_050, fromThread("thr_review"))]],
    ["thr_noted", [running(), done(1_950, fromThread("thr_review"))]],
  ]);
  const rows = buildWaiting(input(threads, { turns }));
  assert.deepEqual(groups(rows), [
    "asking:thr_asking_child",
    "reply:thr_answered",
    "fyi:thr_finding",
    "fyi:thr_noted",
  ]);
  assert.equal(rows[0]!.parentId, "thr_parent");
  assert.equal(rows[0]!.asking, "question");
});

test("asking covers questions, failed queued messages and failed turns; working is busy", () => {
  const rows = buildWaiting(
    input([
      thread("q", { hasPendingInteraction: true, status: "active" }),
      thread("queued", { indicator: "queued-failed", latestAttentionAt: 900 }),
      thread("failed", { status: "error", latestAttentionAt: 800 }),
      thread("busy", { status: "active" }),
      thread("bg", { activity: { workflows: 1, backgroundAgents: 0, backgroundCommands: 0 } }),
      thread("child-failed", { parentThreadId: "busy", status: "error" }),
    ]),
  );
  assert.deepEqual(groups(rows), [
    "asking:q",
    "asking:queued",
    "asking:failed",
    "working:busy",
    "working:bg",
  ]);
  assert.deepEqual(
    rows.slice(0, 3).map((row) => row.asking),
    ["question", "queued-failed", "failed"],
  );
});

test("a reply whose turns aren't read yet shows as a reply, and hidden or archived never show", () => {
  const rows = buildWaiting(
    input([
      thread("new", { latestAttentionAt: 2_000 }),
      thread("hidden", { latestAttentionAt: 2_000, isHidden: true }),
      thread("gone", { latestAttentionAt: 2_000, isArchived: true }),
    ]),
  );
  assert.deepEqual(groups(rows), ["reply:new"]);
  assert.deepEqual(rows[0]!.verdict, { kind: "unknown" });
});

test("the thread open in the slide keeps its row after it's read", () => {
  const turns = new Map([["a", [running(), done(900, fromThread("thr_hub"))]]]);
  const rows = buildWaiting(input([thread("a")], { turns, keep: { id: "a", group: "fyi" } }));
  assert.deepEqual(groups(rows), ["fyi:a"]);
  assert.deepEqual(groups(buildWaiting(input([thread("a")], { turns }))), []);
});

test("18 Nov: an Update or FYI dismissed with × is gone until its next turn", () => {
  const unread = { latestAttentionAt: 2_000 };
  const threads = [thread("a", unread), thread("b", unread)];
  const turns = new Map<string, TurnSegment[]>([
    ["a", [running(), done(1_900, you)]],
    ["b", [running(), done(1_950, fromThread("thr_hub"))]],
  ]);
  assert.deepEqual(groups(buildWaiting(input(threads, { turns }))), ["reply:a", "fyi:b"]);
  // The × marks each seen at its attention, without a hold.
  const seen = markSeen(markSeen({}, "a", 2_000, new Set(["a", "b"])), "b", 2_000, new Set(["a", "b"]));
  assert.deepEqual(groups(buildWaiting(input(threads, { turns, seen }))), []);
  // The open chat keeps its row after it's read, so the × drops that kept place too.
  const open = { id: "a", group: "reply" } as const;
  assert.deepEqual(groups(buildWaiting(input(threads, { turns, seen, keep: open }))), ["reply:a"]);
  // The next turn brings it back.
  const later = [thread("a", { latestAttentionAt: 3_000 }), thread("b", unread)];
  const next = new Map(turns).set("a", [running(), done(2_900, you)]);
  assert.deepEqual(groups(buildWaiting(input(later, { turns: next, seen }))), ["reply:a"]);
});

test("a working thread says who it's working for", () => {
  const turns = new Map([["a", [running(fromThread("thr_hub")), done(900, you)]]]);
  const rows = buildWaiting(input([thread("a", { status: "active" })], { turns }));
  assert.deepEqual(rows[0]!.verdict, { kind: "fyi", from: fromThread("thr_hub") });
});

test("turns are wanted for unread and busy top-level threads, keyed by attention", () => {
  const wanted = turnsWanted(
    [
      thread("read"),
      thread("unread", { latestAttentionAt: 2_000 }),
      thread("busy", { status: "active" }),
      thread("child", { parentThreadId: "busy", latestAttentionAt: 2_000 }),
    ],
    new Set(),
    {},
  );
  assert.deepEqual(wanted, [
    { id: "unread", key: "2000:idle" },
    { id: "busy", key: "1000:busy" },
  ]);
});

test("the tally and the rail badge count Asking you and Replies", () => {
  const rows = buildWaiting(
    input([
      thread("q", { hasPendingInteraction: true }),
      thread("r", { latestAttentionAt: 2_000 }),
      thread("f", { latestAttentionAt: 2_000 }),
      thread("w", { status: "active" }),
    ], {
      turns: new Map([["f", [running(), done(1_500, { kind: "automation" })]]]),
    }),
  );
  const counts = tally(rows);
  assert.deepEqual(counts, { asking: 1, replies: 1, held: 0, fyi: 1, working: 1 });
  assert.deepEqual(badgeFor(counts), {
    count: 2,
    tone: "warning",
    label: "Switchboard: 1 thread asking you, 1 update",
  });
  // The desk's answers to Ask the desk count too.
  assert.deepEqual(badgeFor(counts, 2), {
    count: 4,
    tone: "warning",
    label: "Switchboard: 1 thread asking you, 2 desk answers, 1 update",
  });
  assert.deepEqual(badgeFor({ asking: 0, replies: 0, held: 0, fyi: 0, working: 0 }, 1)?.label, "Switchboard: 1 desk answer");
  assert.deepEqual(badgeFor({ asking: 0, replies: 3, held: 0, fyi: 2, working: 1 }), {
    count: 3,
    tone: "neutral",
    label: "Switchboard: 3 updates",
  });
  assert.equal(badgeFor({ asking: 0, replies: 0, held: 0, fyi: 4, working: 2 }), null);
  // Still with you isn't counted: you've seen those.
  assert.equal(badgeFor({ asking: 0, replies: 0, held: 5, fyi: 0, working: 0 }), null);
});

test("panes that finish while unwatched are flagged, and a window you've left watches nothing", () => {
  const busy = new Map([
    ["a", thread("a", { status: "active" })],
    ["b", thread("b", { status: "active" })],
  ]);
  const idle = new Map([
    ["a", thread("a")],
    ["b", thread("b")],
  ]);
  const panes = [
    { threadId: "a", isFocused: true },
    { threadId: "b", isFocused: false },
    { threadId: null, isFocused: false },
  ];
  let step = stepPanes({}, panes, busy, true);
  assert.deepEqual(step.finished, []);
  step = stepPanes(step.memory, panes, idle, true);
  assert.deepEqual(step.finished, ["b"]);
  // The same, with the window not focused: the focused pane counts too.
  step = stepPanes(stepPanes({}, panes, busy, false).memory, panes, idle, false);
  assert.deepEqual(step.finished, ["a", "b"]);
  // Coming back to the window clears the pane you're looking at.
  step = stepPanes(step.memory, panes, idle, true);
  assert.deepEqual(step.finished, ["b"]);
});

test("the ledger reads one ask per line and skips the rest", () => {
  const asks = parseLedger(
    [
      '{"time":"09:15","ask":"ABC-123 needs an update","thread":"thr_ledger0001","via":"","how":"hub"}',
      "",
      "not json",
      '{"time":"09:47","ask":"Catch-up","thread":"answered here"}',
      '{"ask":"  "}',
    ].join("\n"),
  );
  assert.deepEqual(asks, [
    { time: "09:15", ask: "ABC-123 needs an update", threadId: "thr_ledger0001", waiting: null, closed: null },
    { time: "09:47", ask: "Catch-up", threadId: null, waiting: null, closed: null },
  ]);
});

test("4 Dec: a closed line closes its ask instead of showing as one, and a line logged twice shows once", () => {
  const asks = parseLedger(
    [
      '{"time":"09:12","ask":"Why only 1 sign-up on 3 Dec","thread":"thr_desk0001","via":"","how":"answered here","waiting":"queue the refresh check"}',
      '{"time":"09:15","ask":"why only 1 sign-up  on 3 Dec","closed":"Cleared; routed to the reporting thread"}',
      '{"time":"09:15","ask":"Dashboard not refreshed","thread":"thr_report001","via":"","how":"owner"}',
      '{"time":"09:40","ask":"Plugin bug","thread":"thr_hub00001","via":"","how":"owner"}',
      '{"time":"09:40","ask":"Plugin bug","thread":"thr_hub00001","via":"","how":"owner"}',
      '{"time":"09:41","ask":"Plugin bug","thread":"thr_owner001","via":"","how":"owner"}',
      '{"time":"09:45","ask":"Owed: the draft","thread":"thr_desk0001","via":"","how":"answered here","waiting":"say send"}',
      '{"time":"09:50","ask":"Waiting on you: old thread","thread":"thr_old00001","via":"waiting-guard","how":"owner","waiting":"its last reply says waiting on you"}',
      '{"time":"10:00","ask":"Nothing matches this","closed":"dropped"}',
    ].join("\n"),
  );
  assert.deepEqual(
    asks.map((ask) => [ask.time, ask.ask, ask.threadId, ask.waiting, ask.closed]),
    [
      ["09:12", "Why only 1 sign-up on 3 Dec", "thr_desk0001", "queue the refresh check", "Cleared; routed to the reporting thread"],
      ["09:15", "Dashboard not refreshed", "thr_report001", null, null],
      ["09:40", "Plugin bug", "thr_hub00001", null, null],
      // Moved on to another thread: a line of its own.
      ["09:41", "Plugin bug", "thr_owner001", null, null],
      ["09:45", "Owed: the draft", "thr_desk0001", "say send", null],
      // Not the desk's own line: its thread's state says more.
      ["09:50", "Waiting on you: old thread", "thr_old00001", null, null],
    ],
  );
  const rows = new Map<string, WaitingRow>();
  const active = new Set(["thr_desk0001", "thr_report001", "thr_old00001"]);
  assert.equal(ledgerStatus(asks[0]!, rows, active), "closed");
  assert.equal(ledgerStatus(asks[4]!, rows, active), "asking");
  assert.equal(ledgerStatus(asks[1]!, rows, active), "read");
  assert.equal(ledgerStatus(asks[5]!, rows, new Set()), "archived");
});

test("the ledger path is today's file under the folder, relative to the checkout", () => {
  assert.equal(ledgerFileName(new Date(2026, 10, 3, 23, 59)), "2026-11-03.jsonl");
  assert.equal(
    ledgerFolder("automation/front-desk/ledger/", "/Users/l/My Drive/ws"),
    "/Users/l/My Drive/ws/automation/front-desk/ledger",
  );
  assert.equal(ledgerFolder("/abs/ledger", null), "/abs/ledger");
  assert.equal(ledgerFolder("rel", null), null);
  assert.equal(ledgerFolder("  ", "/x"), null);
});

test("an ask's status is its thread's group, else read or archived", () => {
  const rows = new Map<string, WaitingRow>([
    ["thr_a", { id: "thr_a", group: "reply", verdict: { kind: "reply" }, parentId: null, asking: null, attentionAt: 1 }],
  ]);
  const active = new Set(["thr_a", "thr_b"]);
  assert.equal(askStatus("thr_a", rows, active), "reply");
  assert.equal(askStatus("thr_b", rows, active), "read");
  assert.equal(askStatus("thr_c", rows, active), "archived");
  assert.equal(askStatus(null, rows, active), "none");
});

test("the seen map round-trips and forgets threads no longer active", () => {
  assert.deepEqual(parseSeen('{"thr_a":5,"bad":1,"thr_b":"x"}'), { thr_a: 5 });
  assert.deepEqual(parseSeen("[1]"), {});
  assert.deepEqual(parseSeen(null), {});
  assert.deepEqual(markSeen({ thr_a: 5, thr_gone: 3 }, "thr_b", 9, new Set(["thr_a", "thr_b"])), {
    thr_a: 5,
    thr_b: 9,
  });
});

test("times since read short", () => {
  assert.equal(formatAgo(30_000), "now");
  assert.equal(formatAgo(5 * 60_000), "5m");
  assert.equal(formatAgo(125 * 60_000), "2h");
  assert.equal(formatAgo(50 * 3_600_000), "2d");
});

const SECTIONS = [
  { id: "sec_desk", name: "Front desk" },
  { id: "sec_tools", name: "bb tooling" },
];

function desk(id: string, facts: Partial<DeskFacts> = {}): DeskFacts {
  return {
    id,
    parentThreadId: null,
    sectionId: "sec_desk",
    isHidden: false,
    isArchived: false,
    isPinned: false,
    pinnedAt: null,
    createdAt: 1,
    ...facts,
  };
}

test("a section setting matches names or ids, and keeps an unknown id", () => {
  assert.deepEqual([...sectionIdsFor("front desk", SECTIONS)], ["sec_desk"]);
  assert.deepEqual([...sectionIdsFor(" SEC_TOOLS , Front desk", SECTIONS)].sort(), ["sec_desk", "sec_tools"]);
  assert.deepEqual([...sectionIdsFor("sec_gone", SECTIONS)], ["sec_gone"]);
  assert.equal(sectionIdsFor("", SECTIONS).size, 0);
});

test("today's desk is the pinned thread in the desk section", () => {
  const threads = [
    desk("thr_old", { createdAt: 50 }),
    desk("thr_today", { isPinned: true, pinnedAt: 10, createdAt: 10 }),
    desk("thr_tool", { sectionId: "sec_tools", isPinned: true, pinnedAt: 99 }),
  ];
  assert.equal(findDesk(threads, SECTIONS, "Front desk"), "thr_today");
});

test("with two pins the newest pin wins, and with none the newest thread", () => {
  assert.equal(
    findDesk(
      [desk("thr_a", { isPinned: true, pinnedAt: 5 }), desk("thr_b", { isPinned: true, pinnedAt: 9 })],
      SECTIONS,
      "Front desk",
    ),
    "thr_b",
  );
  assert.equal(
    findDesk([desk("thr_a", { createdAt: 5 }), desk("thr_b", { createdAt: 3 })], SECTIONS, "Front desk"),
    "thr_a",
  );
});

test("children, hidden and archived threads are never the desk", () => {
  const threads = [
    desk("thr_child", { parentThreadId: "thr_x", isPinned: true, pinnedAt: 9 }),
    desk("thr_hidden", { isHidden: true, isPinned: true, pinnedAt: 8 }),
    desk("thr_archived", { isArchived: true, isPinned: true, pinnedAt: 7 }),
  ];
  assert.equal(findDesk(threads, SECTIONS, "Front desk"), null);
  assert.equal(findDesk([...threads, desk("thr_ok")], SECTIONS, "Front desk"), "thr_ok");
});

test("no desk when the setting is empty or the section is empty", () => {
  assert.equal(findDesk([desk("thr_a")], SECTIONS, ""), null);
  assert.equal(findDesk([desk("thr_a")], SECTIONS, "bb tooling"), null);
});

test("opening a reply holds it, and so does a failed turn, but not a question, FYI or Working", () => {
  assert.equal(holdsOnOpen("reply", null), true);
  assert.equal(holdsOnOpen("asking", "failed"), true);
  assert.equal(holdsOnOpen("asking", "queued-failed"), true);
  assert.equal(holdsOnOpen("asking", "question"), false);
  assert.equal(holdsOnOpen("fyi", null), false);
  assert.equal(holdsOnOpen("working", null), false);
  assert.equal(holdsOnOpen("held", null), false);
  assert.equal(holdsOnOpen(null, null), false);
});

test("a chat opened on another plugin's page names its thread, and nothing else is taken", () => {
  assert.equal(OPENED_ELSEWHERE_EVENT, "switchboard:thread-opened");
  assert.equal(openedElsewhere({ threadId: "thr_abc123" }), "thr_abc123");
  assert.equal(openedElsewhere({ threadId: "thr_abc123", source: "orbit" }), "thr_abc123");
  assert.equal(openedElsewhere({ threadId: "abc" }), null);
  assert.equal(openedElsewhere({ threadId: 7 }), null);
  assert.equal(openedElsewhere({}), null);
  assert.equal(openedElsewhere("thr_abc123"), null);
  assert.equal(openedElsewhere(null), null);
  assert.equal(openedElsewhere(undefined), null);
});

test("an opened-elsewhere event only counts just after your own click or key press", () => {
  assert.equal(opensAsYours(0), true);
  assert.equal(opensAsYours(40), true);
  assert.equal(opensAsYours(OPENED_INPUT_MS), true);
  assert.equal(opensAsYours(OPENED_INPUT_MS + 1), false);
  assert.equal(opensAsYours(60_000), false);
  assert.equal(opensAsYours(-5), false);
});

test("a hold keeps when you first opened it", () => {
  const held = holdThread({}, "thr_a", 5_000);
  assert.deepEqual(held, { thr_a: 5_000 });
  assert.deepEqual(holdThread(held, "thr_a", 9_000), { thr_a: 5_000 });
  assert.deepEqual(holdThread(held, "thr_b", 9_000), { thr_a: 5_000, thr_b: 9_000 });
  assert.deepEqual(withoutHolds({ thr_a: 1, thr_b: 2 }, ["thr_a", "thr_c"]), { thr_b: 2 });
});

test("the 11 Nov case: the first thread stays in Still with you once you've opened another", () => {
  const held = { a: 1_500 };
  // You opened a from Replies, so it's read now; then you opened b.
  const threads = [thread("a", { lastReadAt: 1_500 }), thread("b", { latestAttentionAt: 2_000 })];
  const turns = new Map([["a", [running(), done(1_000, you)]]]);
  const rows = buildWaiting(input(threads, { turns, held, keep: { id: "b", group: "reply" } }));
  assert.deepEqual(groups(rows), ["reply:b", "held:a"]);
  // Without the hold, a is gone: what happened before.
  assert.deepEqual(groups(buildWaiting(input(threads, { turns, keep: { id: "b", group: "reply" } }))), ["reply:b"]);
});

test("a held thread shows in Replies while it's open, and wherever it is when there's more", () => {
  const held = { a: 1_500 };
  const read = thread("a", { lastReadAt: 1_500 });
  // Still open: it stays in Replies until it's closed.
  assert.deepEqual(groups(buildWaiting(input([read], { held, keep: { id: "a", group: "reply" } }))), ["reply:a"]);
  // Opened again from Still with you: it stays there.
  assert.deepEqual(groups(buildWaiting(input([read], { held, keep: { id: "a", group: "held" } }))), ["held:a"]);
  // Dismissed with × while it's open: gone at once (11 Nov, the × did nothing).
  assert.deepEqual(groups(buildWaiting(input([read], { held: {}, keep: { id: "a", group: "held" } }))), []);
  // A new turn finished: a reply again.
  const unread = thread("a", { lastReadAt: 1_500, latestAttentionAt: 3_000 });
  assert.deepEqual(groups(buildWaiting(input([unread], { held }))), ["reply:a"]);
  // Busy, or asking: those groups first.
  assert.deepEqual(groups(buildWaiting(input([thread("a", { status: "active" })], { held }))), ["working:a"]);
  assert.deepEqual(
    groups(buildWaiting(input([thread("a", { hasPendingInteraction: true })], { held }))),
    ["asking:a"],
  );
  // Hidden or archived never show.
  assert.deepEqual(groups(buildWaiting(input([thread("a", { isArchived: true })], { held }))), []);
});

test("a hold goes when you send something after opening it, or the thread goes", () => {
  const held = { a: 1_500, b: 1_500, c: 1_500, gone: 1_500 };
  const threads = [thread("a"), thread("b"), thread("c", { isArchived: true }), thread("d")];
  const turns = new Map<string, TurnSegment[]>([
    // You replied after opening it, in a turn of its own.
    ["a", [running(), { ...done(2_000, you), startedAt: 1_600, youAt: 1_600 }]],
    // Your last message was before you opened it.
    ["b", [running(), { ...done(1_200, you), startedAt: 1_100, youAt: 1_100 }]],
  ]);
  assert.deepEqual(releasedHolds(held, threads, turns, true), ["a", "c", "gone"]);
  // While bb's list is loading, a missing thread is kept.
  assert.deepEqual(releasedHolds(held, threads, turns, false), ["a", "c"]);
  // Turns not read yet: kept.
  assert.deepEqual(releasedHolds({ d: 1_500 }, threads, new Map(), true), []);
});

test("a message you steered into a running turn counts as replying", () => {
  // The turn started before you opened the thread; you added to it after.
  const events = parseTurnEvents([
    { seq: 4, createdAt: 400, type: "turn/completed" },
    { seq: 3, createdAt: 300, type: "client/turn/requested", data: { initiator: "user" } },
    { seq: 2, createdAt: 100, type: "client/turn/requested", data: { initiator: "agent", senderThreadId: "thr_desk" } },
  ]);
  const segments = segmentTurns(events, true);
  assert.equal(repliedSince(segments, 200), true);
  assert.equal(repliedSince(segments, 350), false);
  // A /compact you typed isn't a reply.
  const compact = segmentTurns(
    parseTurnEvents([
      { seq: 2, createdAt: 500, type: "client/turn/requested", data: { initiator: "user", input: [{ type: "text", text: "/compact" }] } },
    ]),
    true,
  );
  assert.equal(repliedSince(compact, 200), false);
});

test("a held thread's turns are wanted, even read and idle", () => {
  const wanted = turnsWanted([thread("read"), thread("held")], new Set(), {}, { held: 1_500 });
  assert.deepEqual(wanted, [{ id: "held", key: "1000:idle" }]);
});

test("an ask whose thread is still with you says so", () => {
  const rows = new Map([["thr_a", { group: "held" } as WaitingRow]]);
  assert.equal(askStatus("thr_a", rows, new Set(["thr_a"])), "held");
});

test("17 Nov: a reply that asks you something is in Asking you; one that only tells you is an Update", () => {
  const threads = [
    thread("q", { latestAttentionAt: 2_000 }),
    thread("go", { latestAttentionAt: 2_000 }),
    thread("news", { latestAttentionAt: 2_000 }),
    thread("unknown", { latestAttentionAt: 2_000 }),
  ];
  const replyAsks = new Map([
    ["q", "question" as const],
    ["go", "go-ahead" as const],
    ["news", null],
  ]);
  const rows = buildWaiting(input(threads, { replyAsks }));
  assert.deepEqual(groups(rows), ["asking:q", "asking:go", "reply:news", "reply:unknown"]);
  assert.equal(rows.find((row) => row.id === "q")!.asking, "reply-question");
  assert.equal(rows.find((row) => row.id === "go")!.asking, "reply-go-ahead");
  // The rail counts both, amber for the asks.
  assert.deepEqual(badgeFor(tally(rows)), {
    count: 4,
    tone: "warning",
    label: "Switchboard: 2 threads asking you, 2 updates",
  });
});

test("an asking reply stays in Asking you once it's read, until you send something in it", () => {
  const read = thread("q", { lastReadAt: 2_000, latestAttentionAt: 2_000 });
  const replyAsks = new Map([["q", "question" as const]]);
  assert.deepEqual(groups(buildWaiting(input([read], { replyAsks, keep: { id: "q", group: "asking" } }))), ["asking:q"]);
  // Read and closed: still asking. Reading it isn't answering it.
  assert.deepEqual(groups(buildWaiting(input([read], { replyAsks }))), ["asking:q"]);
  // Held as well (opened from Asking you): Asking you comes first.
  assert.deepEqual(groups(buildWaiting(input([read], { replyAsks, held: { q: 2_000 } }))), ["asking:q"]);
  assert.equal(holdsOnOpen("asking", "reply-question"), true);
  assert.equal(holdsOnOpen("asking", "reply-go-ahead"), true);
  assert.equal(holdsOnOpen("asking", "reply-action"), true);
  // You answered: the thread's busy, then its next reply is judged afresh.
  assert.deepEqual(groups(buildWaiting(input([thread("q", { status: "active" })], { replyAsks }))), ["working:q"]);
  assert.deepEqual(
    groups(buildWaiting(input([thread("q", { lastReadAt: 3_000, latestAttentionAt: 3_000 })], { replyAsks: new Map([["q", null]]) }))),
    [],
  );
});

test("4 Dec: a reply that asks, read while you watched it land, is still Asking you", () => {
  // It finished at 1_000 and bb marked it read 132ms later, because it was the
  // open chat. It was never unread, so before 0.2.13 it was never anywhere.
  const watched = thread("draft", { latestAttentionAt: 1_000, lastReadAt: 1_132 });
  const todo = thread("login", { latestAttentionAt: 1_000, lastReadAt: 1_500 });
  const replyAsks = new Map([
    ["draft", "go-ahead" as const],
    ["login", "action" as const],
  ]);
  const rows = buildWaiting(input([watched, todo], { replyAsks }));
  assert.deepEqual(groups(rows).sort(), ["asking:draft", "asking:login"]);
  assert.equal(rows.find((row) => row.id === "draft")!.asking, "reply-go-ahead");
  assert.equal(rows.find((row) => row.id === "login")!.asking, "reply-action");
  assert.deepEqual(badgeFor(tally(rows)), {
    count: 2,
    tone: "warning",
    label: "Switchboard: 2 threads asking you",
  });
});

test("the replies read are idle, top-level and not already asking, read or not", () => {
  const wanted = asksWanted([
    thread("read"),
    thread("unread", { latestAttentionAt: 2_000 }),
    thread("busy", { status: "active", latestAttentionAt: 2_000 }),
    thread("pending", { hasPendingInteraction: true, latestAttentionAt: 2_000 }),
    thread("child", { parentThreadId: "unread", latestAttentionAt: 2_000 }),
    thread("archived", { isArchived: true, latestAttentionAt: 2_000 }),
  ]);
  assert.deepEqual(wanted, [
    { id: "read", key: "1000" },
    { id: "unread", key: "2000" },
  ]);
});

test("× on Asking you: put away until a new turn, and a repeated ask stays put away", () => {
  const replyAsks = new Map([["q", { kind: "question" as const, key: "k1", repeat: false }]]);
  const asked = thread("q", { lastReadAt: 2_000, latestAttentionAt: 2_000 });
  // Dismissed at its attention time: gone.
  assert.deepEqual(groups(buildWaiting(input([asked], { replyAsks, dismissed: { q: { at: 2_000, key: "k1" } } }))), []);
  // A new turn that asks the same thing word for word: still gone.
  const again = thread("q", { lastReadAt: 3_000, latestAttentionAt: 3_000 });
  assert.deepEqual(groups(buildWaiting(input([again], { replyAsks, dismissed: { q: { at: 2_000, key: "k1" } } }))), []);
  // A new turn that asks something new: back.
  const fresh = new Map([["q", { kind: "action" as const, key: "k2", repeat: false }]]);
  assert.deepEqual(groups(buildWaiting(input([again], { replyAsks: fresh, dismissed: { q: { at: 2_000, key: "k1" } } }))), ["asking:q"]);
  // Unread when dismissed is impossible from the page (× marks it read), but a
  // dismissed ask that's somehow unread falls through to Updates, not nowhere.
  const unread = thread("q", { lastReadAt: 1_000, latestAttentionAt: 2_000 });
  assert.deepEqual(groups(buildWaiting(input([unread], { replyAsks, dismissed: { q: { at: 2_000, key: "k1" } } }))), ["reply:q"]);
  // bb's reasons: a failed turn can be put away until the next turn; bb's own pending question can't.
  const failed = thread("f", { status: "error", latestAttentionAt: 2_000, lastReadAt: 2_000 });
  assert.deepEqual(groups(buildWaiting(input([failed], { dismissed: { f: { at: 2_000, key: "" } } }))), []);
  assert.deepEqual(groups(buildWaiting(input([thread("f", { status: "error", latestAttentionAt: 2_500, lastReadAt: 2_500 })], { dismissed: { f: { at: 2_000, key: "" } } }))), ["asking:f"]);
  const pending = thread("p", { hasPendingInteraction: true, latestAttentionAt: 2_000 });
  assert.deepEqual(groups(buildWaiting(input([pending], { dismissed: { p: { at: 2_000, key: "" } } }))), ["asking:p"]);
});

test("review 4 Dec: a dismissed still-owed line stays away, reworded, until you send something", () => {
  const owed = (key: string) => new Map([["q", { kind: "question" as const, key, repeat: true }]]);
  const dismissed = { q: { at: 2_000, key: "k1", untilReply: true } };
  // Three more turns from the desk and an automation, each rewording it: still away.
  const later = thread("q", { lastReadAt: 5_000, latestAttentionAt: 5_000 });
  const others = new Map<string, TurnSegment[]>([["q", [{ ...done(5_000, { kind: "automation" } as const), startedAt: 4_000 }]]]);
  assert.deepEqual(groups(buildWaiting(input([later], { replyAsks: owed("k9"), dismissed, turns: others }))), []);
  // You sent something after dismissing it, and the reply still says it's owed: back.
  const yours = new Map<string, TurnSegment[]>([["q", [{ ...done(5_000, you), startedAt: 4_000, youAt: 4_000 }]]]);
  assert.deepEqual(groups(buildWaiting(input([later], { replyAsks: owed("k9"), dismissed, turns: yours }))), ["asking:q"]);
  // Its turns are read while it's put away, to see when you reply.
  assert.deepEqual(turnsWanted([thread("q")], new Set(), {}, {}, dismissed), [{ id: "q", key: "1000:idle" }]);
  assert.deepEqual(parseDismissed(JSON.stringify({ thr_a: { at: 5, key: "x", untilReply: true }, thr_b: { at: 6 }, bad: { at: 1 } })), {
    thr_a: { at: 5, key: "x", untilReply: true },
    thr_b: { at: 6, key: "" },
  });
});

test("8 Dec: a put-away still-owed line doesn't hide the thread's next new ask", () => {
  // You put away "Still with you: ask the supplier for their date" at 2_000.
  // The desk then passed in a reply, and the thread drafted an email and asked
  // you to say "send". Before the fix it stayed hidden until you typed in it.
  const dismissed = { q: { at: 2_000, key: "owed", untilReply: true } };
  const later = thread("q", { lastReadAt: 5_500, latestAttentionAt: 5_000 });
  const fromDesk = new Map<string, TurnSegment[]>([["q", [{ ...done(5_000, fromThread("thr_desk0001")), startedAt: 4_000 }]]]);
  const draft = new Map([["q", { kind: "go-ahead" as const, key: "draft", repeat: false }]]);
  const rows = buildWaiting(input([later], { replyAsks: draft, dismissed, turns: fromDesk }));
  assert.deepEqual(groups(rows), ["asking:q"]);
  assert.equal(rows[0]!.asking, "reply-go-ahead");
  assert.deepEqual(badgeFor(tally(rows))?.count, 1);
  // The owed line again, reworded: still put away until you reply.
  const owed = new Map([["q", { kind: "question" as const, key: "owed2", repeat: true }]]);
  assert.deepEqual(groups(buildWaiting(input([later], { replyAsks: owed, dismissed, turns: fromDesk }))), []);
  // The turn you dismissed it on: still put away, whatever it asks.
  const same = thread("q", { lastReadAt: 2_500, latestAttentionAt: 2_000 });
  assert.deepEqual(groups(buildWaiting(input([same], { replyAsks: draft, dismissed }))), []);
});

test("8 Dec: × on that new ask keeps the owed line put away until you reply", () => {
  const owedAway = { at: 2_000, key: "owed", untilReply: true };
  const draft = { kind: "go-ahead" as const, key: "draft", repeat: false };
  // Not replied since: the new dismissal still holds owed lines back.
  const kept = nextDismissal(owedAway, 5_000, draft, false);
  assert.deepEqual(kept, { at: 5_000, key: "draft", untilReply: true });
  const later = thread("q", { lastReadAt: 7_500, latestAttentionAt: 7_000 });
  const owed = new Map([["q", { kind: "question" as const, key: "owed3", repeat: true }]]);
  assert.deepEqual(groups(buildWaiting(input([later], { replyAsks: owed, dismissed: { q: kept } }))), []);
  // The same draft asked again on its next turn: still put away.
  assert.deepEqual(groups(buildWaiting(input([later], { replyAsks: new Map([["q", draft]]), dismissed: { q: kept } }))), []);
  // Something new: back.
  const fresh = new Map([["q", { kind: "question" as const, key: "new", repeat: false }]]);
  assert.deepEqual(groups(buildWaiting(input([later], { replyAsks: fresh, dismissed: { q: kept } }))), ["asking:q"]);
  // You'd replied since the owed line went: only the new ask is put away.
  assert.deepEqual(nextDismissal(owedAway, 5_000, draft, true), { at: 5_000, key: "draft" });
  // No earlier dismissal, or bb's own reason (no ask read): as before.
  assert.deepEqual(nextDismissal(undefined, 5_000, draft, false), { at: 5_000, key: "draft" });
  assert.deepEqual(nextDismissal(undefined, 5_000, { ...draft, repeat: true }, false), { at: 5_000, key: "draft", untilReply: true });
  assert.deepEqual(nextDismissal(undefined, 5_000, null, false), { at: 5_000, key: "" });
});

test("review 4 Dec: an ask beats Working when only background work is left", () => {
  const replyAsks = new Map([["q", "go-ahead" as const]]);
  const background = thread("q", { activity: { workflows: 0, backgroundAgents: 0, backgroundCommands: 1 } });
  assert.deepEqual(groups(buildWaiting(input([background], { replyAsks }))), ["asking:q"]);
  assert.deepEqual(asksWanted([background]), [{ id: "q", key: "1000" }]);
  // A turn running: Working, and nothing read yet.
  const running = thread("q", { status: "active" });
  assert.deepEqual(groups(buildWaiting(input([running], { replyAsks }))), ["working:q"]);
  assert.deepEqual(asksWanted([running]), []);
  // No ask: background work is Working, as before.
  assert.deepEqual(groups(buildWaiting(input([background]))), ["working:q"]);
});

test("review 4 Dec: a child of a hidden parent is top-level in every rule", () => {
  const threads = [thread("p", { isHidden: true }), thread("kid", { parentThreadId: "p", latestAttentionAt: 2_000 })];
  assert.deepEqual(asksWanted(threads), [{ id: "kid", key: "2000" }]);
  assert.deepEqual(turnsWanted(threads, new Set(), {}).map((entry) => entry.id), ["kid"]);
  assert.deepEqual(groups(buildWaiting(input(threads))), ["reply:kid"]);
});

test("review 4 Dec: Today's asks shows a hub as asking while its child asks you", () => {
  const rows = new Map<string, WaitingRow>([
    ["thr_kid", { id: "thr_kid", group: "asking", verdict: { kind: "unknown" }, parentId: "thr_hub", asking: "question", attentionAt: 1 }],
  ]);
  assert.equal(askStatus("thr_hub", rows, new Set(["thr_hub", "thr_kid"])), "asking");
  assert.equal(askStatus("thr_other", rows, new Set(["thr_other"])), "read");
});

test("which rows have a ×", () => {
  assert.equal(canDismiss({ group: "asking", asking: "reply-question" }), true);
  assert.equal(canDismiss({ group: "asking", asking: "reply-go-ahead" }), true);
  assert.equal(canDismiss({ group: "asking", asking: "reply-action" }), true);
  assert.equal(canDismiss({ group: "asking", asking: "failed" }), true);
  assert.equal(canDismiss({ group: "asking", asking: "queued-failed" }), true);
  assert.equal(canDismiss({ group: "asking", asking: "question" }), false);
  assert.equal(canDismiss({ group: "reply", asking: null }), true);
  assert.equal(canDismiss({ group: "fyi", asking: null }), true);
  assert.equal(canDismiss({ group: "held", asking: null }), true);
  assert.equal(canDismiss({ group: "working", asking: null }), false);
});

test("4 Dec: the count keeps a read ask that's the open chat, and drops a read Update kept open", () => {
  const ask: WaitingRow = { id: "a", group: "asking", verdict: { kind: "unknown" }, parentId: null, asking: "reply-question", attentionAt: 1 };
  const other: WaitingRow = { ...ask, id: "b" };
  const update: WaitingRow = { id: "u", group: "reply", verdict: { kind: "reply" }, parentId: null, asking: null, attentionAt: 1 };
  assert.equal(tally(countedRows([ask, other], "a")).asking, 2);
  assert.equal(tally(countedRows([ask, update], "u")).replies, 0);
  assert.equal(tally(countedRows([ask, update], null)).replies, 1);
});

test("Today's asks shows a thread's state once, on its newest ask", () => {
  // Newest first; thr_hub took three asks, the desk one.
  assert.deepEqual(
    newestPerThread(["thr_hub", "thr_dk", "thr_hub", null, "thr_desk", "thr_hub"], ["thr_desk"]),
    [true, true, false, true, false, false],
  );
  assert.deepEqual(newestPerThread([]), []);
});

test("8 Dec: Put away brings a row back to the group it was in", () => {
  const before = { dismissal: null, seen: null, held: null, markedRead: false };
  // Asking you: × saves a dismissal; bringing it back clears it again.
  const asked = thread("thr_ask0001", { lastReadAt: 2_500, latestAttentionAt: 2_000 });
  const replyAsks = new Map([["thr_ask0001", { kind: "go-ahead" as const, key: "draft", repeat: false }]]);
  const dismissed = { thr_ask0001: { at: 2_000, key: "draft" } };
  assert.deepEqual(groups(buildWaiting(input([asked], { replyAsks, dismissed }))), []);
  const asking: PutAway = { id: "thr_ask0001", group: "asking", at: 3_000, attentionAt: 2_000, before };
  const restored = withEntry(dismissed, asking.id, asking.before.dismissal);
  assert.deepEqual(restored, {});
  assert.deepEqual(groups(buildWaiting(input([asked], { replyAsks, dismissed: restored }))), ["asking:thr_ask0001"]);
  // An owed line put away before it: brought back as it was, not cleared.
  const owed = { at: 1_000, key: "owed", untilReply: true };
  assert.deepEqual(withEntry({ thr_ask0001: { at: 2_000, key: "draft", untilReply: true } }, "thr_ask0001", owed), { thr_ask0001: owed });
  // Updates: × marks it seen (and read in bb); back, it's unseen and unread again.
  const update = thread("thr_upd0001", { lastReadAt: 1_000, latestAttentionAt: 2_000 });
  assert.deepEqual(groups(buildWaiting(input([update], { seen: { thr_upd0001: 2_000 } }))), []);
  const seen = withEntry({ thr_upd0001: 2_000 }, "thr_upd0001", null);
  assert.deepEqual(groups(buildWaiting(input([update], { seen }))), ["reply:thr_upd0001"]);
  // Still with you: × lets go of the hold; back, it's held from when it was.
  const held = thread("thr_hld0001", { lastReadAt: 2_500, latestAttentionAt: 2_000 });
  assert.deepEqual(groups(buildWaiting(input([held]))), []);
  const holds = withEntry({}, "thr_hld0001", 1_500);
  assert.deepEqual(groups(buildWaiting(input([held], { held: holds }))), ["held:thr_hld0001"]);
});

test("8 Dec: Put away offers a row until its thread finishes a new turn", () => {
  const before = { dismissal: null, seen: null, held: null, markedRead: true };
  const entry = (id: string, at: number, attentionAt = 2_000): PutAway => ({ id, group: "reply", at, attentionAt, before });
  const list = [entry("thr_a000001", 5_000), entry("thr_b000001", 4_000), entry("thr_c000001", 3_000), entry("thr_d000001", 2_500)];
  const threads = [
    thread("thr_a000001", { latestAttentionAt: 2_000 }),
    thread("thr_b000001", { latestAttentionAt: 6_000 }), // a new turn since: judged afresh
    thread("thr_c000001", { latestAttentionAt: 2_000, isArchived: true }),
    thread("thr_d000001", { latestAttentionAt: 2_000 }),
  ];
  const back: WaitingRow = { id: "thr_d000001", attentionAt: 2_000, group: "reply", verdict: { kind: "unknown" }, parentId: null, asking: null };
  assert.deepEqual(offeredPutAway(list, threads, [back]).map((item) => item.id), ["thr_a000001"]);
  // One entry a thread, the newest; inactive threads dropped; capped.
  const active = new Set(["thr_a000001", "thr_b000001"]);
  const added = addPutAway(list, entry("thr_b000001", 9_000), active);
  assert.deepEqual(added.map((item) => [item.id, item.at]), [["thr_b000001", 9_000], ["thr_a000001", 5_000]]);
  const many = Array.from({ length: PUT_AWAY_LIMIT + 5 }, (_, n) => entry(`thr_m${String(n).padStart(6, "0")}`, n));
  assert.equal(addPutAway(many, entry("thr_new0001", 99), new Set([...many.map((item) => item.id), "thr_new0001"])).length, PUT_AWAY_LIMIT);
  // Saved and read back, newest first; malformed entries dropped.
  const saved = JSON.stringify([...added, { id: "bad" }, { ...entry("thr_e000001", 1), group: "nowhere" }]);
  assert.deepEqual(parsePutAway(saved), added);
  assert.deepEqual(parsePutAway("not json"), []);
  const withDismissal = { ...entry("thr_f000001", 1), before: { ...before, dismissal: { at: 5, key: "k", untilReply: true } } };
  assert.deepEqual(parsePutAway(JSON.stringify([withDismissal])), [withDismissal]);
});

test("8 Dec: a row a dismissal still hides stays in Put away after a new turn", () => {
  const before = { dismissal: null, seen: null, held: null, markedRead: false };
  const dismissed = { thr_ask0001: { at: 2_000, key: "draft" } };
  const entry: PutAway = { id: "thr_ask0001", group: "asking", at: 2_100, attentionAt: 2_000, before };
  // A new turn asks the same thing word for word: still put away by the
  // dismissal, so it's in neither Waiting nor (before the fix) Put away.
  const again = thread("thr_ask0001", { lastReadAt: 3_500, latestAttentionAt: 3_000 });
  const replyAsks = new Map([["thr_ask0001", { kind: "go-ahead" as const, key: "draft", repeat: false }]]);
  const { rows, hidden } = waitingAndHidden(input([again], { replyAsks, dismissed }));
  assert.deepEqual(groups(rows), []);
  assert.deepEqual([...hidden], ["thr_ask0001"]);
  assert.equal(sameTurnAs(entry, again), false);
  assert.deepEqual(offeredPutAway([entry], [again], rows, hidden, dismissed), [entry]);
  // Brought back after the new turn: the dismissal's cleared, and it's asking again.
  assert.deepEqual(groups(buildWaiting(input([again], { replyAsks, dismissed: withEntry(dismissed, entry.id, null) }))), ["asking:thr_ask0001"]);
  // A reworded still-owed line held back until you reply: the same.
  const owedAway = { thr_ask0001: { at: 2_000, key: "owed", untilReply: true } };
  const owed = new Map([["thr_ask0001", { kind: "question" as const, key: "owed2", repeat: true }]]);
  assert.deepEqual([...waitingAndHidden(input([again], { replyAsks: owed, dismissed: owedAway })).hidden], ["thr_ask0001"]);
  // Something new, so Waiting lists it: not hidden, not offered.
  const fresh = new Map([["thr_ask0001", { kind: "question" as const, key: "new", repeat: false }]]);
  const shown = waitingAndHidden(input([again], { replyAsks: fresh, dismissed }));
  assert.deepEqual(groups(shown.rows), ["asking:thr_ask0001"]);
  assert.equal(shown.hidden.size, 0);
  assert.deepEqual(offeredPutAway([entry], [again], shown.rows, shown.hidden, dismissed), []);
  // Nothing asked any more: not hidden, and the offer ends with the turn.
  const quiet = waitingAndHidden(input([again], { replyAsks: new Map([["thr_ask0001", null]]), dismissed }));
  assert.equal(quiet.hidden.size, 0);
  assert.deepEqual(offeredPutAway([entry], [again], quiet.rows, quiet.hidden, dismissed), []);
  // Hidden by a dismissal from before Put away: offered from the dismissal.
  const offered = offeredPutAway([], [again], rows, hidden, dismissed);
  assert.deepEqual(offered, [{ id: "thr_ask0001", group: "asking", at: 2_000, attentionAt: 2_000, before }]);
  // Busy with background work and still put away: Working, not hidden.
  const busy = thread("thr_ask0001", { lastReadAt: 3_500, latestAttentionAt: 3_000, activity: { workflows: 0, backgroundAgents: 0, backgroundCommands: 1 } });
  assert.equal(waitingAndHidden(input([busy], { replyAsks, dismissed })).hidden.size, 0);
});
