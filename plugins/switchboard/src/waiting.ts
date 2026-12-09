/**
 * The Waiting view: every thread that's waiting on you, across all sections,
 * not just the ones open in panes. bb routes work to the thread that owns it,
 * so replies land all over the sidebar; this gathers them in one list, from
 * bb's own state, with no agent turns.
 *
 * The groups:
 * - Asking you: a pending question or approval, a failed queued message or a
 *   failed turn. A child thread shows here and nowhere else, and only while
 *   it's waiting for an answer, since its parent relays everything else. So
 *   does a top-level thread whose latest reply asks you something: a question,
 *   a form, a draft waiting for your "send", or something for you to do
 *   (src/asks.ts). It stays there, read or not, until you send something in
 *   it, since you can read an ask while it lands and still owe the answer.
 *   Its × (on everything here but bb's own pending question) puts it away
 *   until the thread finishes another turn, and that turn's reply has to ask
 *   something new: the same ask repeated word for word stays put away.
 * - Updates: a top-level thread with a finished turn you haven't read, where
 *   at least one of those turns was yours: you sent it, a child reported back
 *   (the thread passes that on to you), or another thread handed it on while
 *   working for you. A thread is working for you when it's in a relay section
 *   (the front desk), or when the turn it sent the hand-off from was itself
 *   yours, followed back up to three threads (the desk spawns a thread for
 *   your ask, and that thread hands part of it to another).
 * - FYI: the same, but every one of those turns came from an automation, or
 *   from a thread that wasn't working for you, like a hub's routine note.
 *   Shown, never hidden: a hand-off can still turn up something you need.
 *
 * A `/compact`, and the "Please continue." bb sends when it retries after a
 * usage limit, have nothing to read in them, so they don't count either way.
 * - Working: a top-level thread that's busy.
 * - Still with you: a thread you opened from Replies (or from Asking you for
 *   anything but a question) and haven't sent anything in since. Opening it
 *   marked it read, so without this it would drop out of sight the moment you
 *   opened something else. It goes when you send a message in it (from
 *   anywhere: the slide, a pane, your phone), when you dismiss it, or when
 *   it's archived. A question needs no holding: it stays in Asking you until
 *   it's answered.
 *
 * "Haven't read" is bb's unread state, plus a thread open in a pane that
 * finished a turn while you weren't looking at that pane, since bb marks any
 * thread in a pane read as soon as it finishes. Opening a thread from here
 * marks it read.
 *
 * Who started a turn comes from the thread's `client/turn/requested` events,
 * and which turns finished after you last read it from its `turn/completed`
 * events, both read with `threads.events.list`.
 *
 * Pure, so it can be tested without bb.
 */

import type { AskRead, ReplyAsk } from "./asks.ts";
import { isBusy, isTurnRunning, isWaitingOnUser, stepMemory, type MemoryMap, type ThreadFacts } from "./current.ts";

export type WaitingGroup = "asking" | "reply" | "held" | "fyi" | "working";

export const GROUP_ORDER: readonly WaitingGroup[] = ["asking", "reply", "held", "fyi", "working"];

export const GROUP_LABEL: Record<WaitingGroup, string> = {
  asking: "Asking you",
  reply: "Updates",
  held: "Still with you",
  fyi: "FYI",
  working: "Working",
};

/** The fields of bb's `PluginSidebarThread` the Waiting view reads. */
export interface WaitingFacts extends ThreadFacts {
  lastReadAt: number | null;
  sectionId: string | null;
}

/** Who started a turn. */
export type TurnOrigin =
  | { kind: "you" }
  | { kind: "child"; threadId: string | null }
  /** `at`: when the request reached this thread, to find the sender's turn that sent it. */
  | { kind: "thread"; threadId: string; at?: number }
  | { kind: "automation" }
  /** A `/compact`, or the "Please continue." of a retry after a usage limit. */
  | { kind: "maintenance" };

/** A turn request or a turn ending, from the thread's event log. */
export type TurnEvent =
  | { kind: "requested"; seq: number; createdAt: number; origin: TurnOrigin }
  | { kind: "completed"; seq: number; createdAt: number };

/** The event types to ask `threads.events.list` for. */
export const TURN_EVENT_TYPES = ["client/turn/requested", "turn/completed"] as const;

/** How many events to read per thread, newest first. */
export const TURN_EVENT_LIMIT = 24;

// An automation's prompt starts with this envelope, whoever bb says sent it.
const AUTOMATION_PREFIX = /^\s*\[bb automation\b/;
// A compact, typed or sent ahead of a message (`bb thread tell --compact-first`).
const COMPACT = /^\s*\/compact\s*$/;
// What bb sends, as a system message with no subject, when it retries a turn.
const CONTINUE = /^\s*Please continue\.?\s*$/i;

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : null;
}

function firstText(input: unknown): string | null {
  if (!Array.isArray(input)) return null;
  for (const part of input) {
    const text = record(part)?.text;
    if (typeof text === "string") return text;
  }
  return null;
}

/**
 * Who started a turn, from a `client/turn/requested` event's data. bb marks
 * a message from another thread `initiator: "agent"` with its
 * `senderThreadId`, a child's "completed" notice `initiator: "system"`, and
 * yours `initiator: "user"`. An automation's run also reads as yours, so its
 * prompt envelope is checked first.
 */
export function originOf(data: unknown): TurnOrigin {
  const fields = record(data) ?? {};
  const text = firstText(fields.input);
  if (text !== null && AUTOMATION_PREFIX.test(text)) return { kind: "automation" };
  if (text !== null && COMPACT.test(text)) return { kind: "maintenance" };
  if (fields.initiator === "agent" && typeof fields.senderThreadId === "string") {
    return { kind: "thread", threadId: fields.senderThreadId };
  }
  if (fields.initiator === "system") {
    const subject = record(fields.systemMessageSubject);
    const threadId = typeof subject?.threadId === "string" ? subject.threadId : null;
    if (threadId === null && text !== null && CONTINUE.test(text)) return { kind: "maintenance" };
    return { kind: "child", threadId };
  }
  return { kind: "you" };
}

/** The turn events in a `threads.events.list` response, newest first, dropping anything else. */
export function parseTurnEvents(rows: unknown): TurnEvent[] {
  if (!Array.isArray(rows)) return [];
  const events: TurnEvent[] = [];
  for (const item of rows) {
    const row = record(item);
    if (row === null) continue;
    const { seq, createdAt, type } = row;
    const at = typeof seq === "string" ? Number(seq) : seq;
    if (typeof at !== "number" || !Number.isFinite(at)) continue;
    if (typeof createdAt !== "number" || !Number.isFinite(createdAt)) continue;
    if (type === "turn/completed") {
      events.push({ kind: "completed", seq: at, createdAt });
    } else if (type === "client/turn/requested") {
      const origin = originOf(row.data);
      events.push({
        kind: "requested",
        seq: at,
        createdAt,
        origin: origin.kind === "thread" ? { ...origin, at: createdAt } : origin,
      });
    }
  }
  return events.sort((a, b) => b.seq - a.seq);
}

/**
 * One turn: who asked for it (a turn can take several messages, a steer or a
 * queued one), and when it finished, or null for the turn still running.
 */
export interface TurnSegment {
  completedAt: number | null;
  origins: TurnOrigin[];
  /** When its first request came in, where known. */
  startedAt?: number;
  /** When the newest message you sent in it came in, if you sent one. */
  youAt?: number;
}

/**
 * The events cut into turns, newest first. The first segment is the turn in
 * progress (often empty). When the read stopped at the limit, the oldest
 * segment may be missing its requests, so it's dropped.
 */
export function segmentTurns(events: readonly TurnEvent[], exhausted: boolean): TurnSegment[] {
  const segments: TurnSegment[] = [{ completedAt: null, origins: [] }];
  for (const event of events) {
    if (event.kind === "completed") {
      segments.push({ completedAt: event.createdAt, origins: [] });
    } else {
      const segment = segments[segments.length - 1]!;
      segment.origins.push(event.origin);
      // Newest first, so the last request seen is the turn's first, and the
      // first of yours seen is your newest.
      segment.startedAt = event.createdAt;
      if (event.origin.kind === "you") segment.youAt ??= event.createdAt;
    }
  }
  if (!exhausted && segments.length > 1) segments.pop();
  return segments;
}

/** A turn that's only a `/compact` or a retry's "Please continue.". */
export function isMaintenance(segment: TurnSegment): boolean {
  return segment.origins.length > 0 && segment.origins.every((origin) => origin.kind === "maintenance");
}

/**
 * Whether a turn another thread started counts as yours: true, false, or
 * null while unknown. `at` is when its request reached the thread.
 */
export type RelayCheck = (threadId: string, at?: number) => boolean | null;

export type Verdict =
  | { kind: "reply" }
  | { kind: "fyi"; from: TurnOrigin }
  /** Nothing to go on yet; shown as a reply until it's known. */
  | { kind: "unknown" };

/**
 * Yours if any of the turns was: you sent it, a child reported back, or a
 * thread working for you handed it on. Otherwise FYI, from whoever started
 * the newest one. Maintenance turns don't count either way.
 */
export function judge(origins: readonly TurnOrigin[], isRelay: RelayCheck): Verdict {
  const counted = origins.filter((origin) => origin.kind !== "maintenance");
  if (counted.length === 0) return { kind: "unknown" };
  let unknown = false;
  for (const origin of counted) {
    if (origin.kind === "you" || origin.kind === "child") return { kind: "reply" };
    if (origin.kind === "thread") {
      const relay = isRelay(origin.threadId, origin.at);
      if (relay === true) return { kind: "reply" };
      if (relay === null) unknown = true;
    }
  }
  if (unknown) return { kind: "unknown" };
  return { kind: "fyi", from: counted[0]! };
}

/**
 * The turns that decide what you haven't read: the ones that finished after
 * you last read the thread. With none (bb marked a thread in a pane read as
 * it finished), the newest finished turn. Maintenance turns are skipped, so a
 * retry's output is judged by the turn it continued.
 */
export function unreadTurns(segments: readonly TurnSegment[], lastReadAt: number | null): TurnSegment[] {
  const finished = segments.filter((segment) => segment.completedAt !== null && !isMaintenance(segment));
  const unread = finished.filter(
    (segment) => lastReadAt === null || segment.completedAt! > lastReadAt,
  );
  return unread.length > 0 ? unread : finished.slice(0, 1);
}

/** The verdict on what you haven't read. */
export function unreadVerdict(
  segments: readonly TurnSegment[],
  lastReadAt: number | null,
  isRelay: RelayCheck,
): Verdict {
  return judge(
    unreadTurns(segments, lastReadAt).flatMap((segment) => segment.origins),
    isRelay,
  );
}

/** How many threads back a hand-off is followed to find out whether it was for you. */
export const CHAIN_DEPTH = 3;

/**
 * The turn a thread was in when it sent something that reached another
 * thread at `at`: its newest turn that started by then. A message can wait
 * (a compact first, or a busy recipient), so it's matched on when the
 * sender's turn started, not when it ended. A compact or retry that started
 * meanwhile is passed over. Null when its turns don't reach back that far.
 */
export function turnAt(segments: readonly TurnSegment[], at: number): TurnSegment | null {
  let best: TurnSegment | null = null;
  for (const segment of segments) {
    if (segment.startedAt === undefined || segment.startedAt > at || isMaintenance(segment)) continue;
    if (best === null || segment.startedAt > best.startedAt!) best = segment;
  }
  return best;
}

/** A thread's turns, newest first, or undefined while they haven't been read. */
export type TurnsOf = (threadId: string) => readonly TurnSegment[] | undefined;

/**
 * A relay check that follows the chain: a sender counts as working for you
 * when it's in a relay section (`section`), or when the turn it sent from was
 * yours by the same rule, up to `depth` threads back. Null while a sender's
 * section or turns are still being read, or when its turns don't reach back.
 */
export function chainCheck(
  section: (threadId: string) => boolean | null,
  turnsOf: TurnsOf,
  depth: number = CHAIN_DEPTH,
): RelayCheck {
  const check = (threadId: string, at: number | undefined, level: number, visited: ReadonlySet<string>) => {
    const relay = section(threadId);
    if (relay === true) return true;
    if (at === undefined || level >= depth || visited.has(threadId)) return relay;
    const segments = turnsOf(threadId);
    if (segments === undefined) return null;
    const turn = turnAt(segments, at);
    if (turn === null) return null;
    const next = new Set(visited).add(threadId);
    const verdict = judge(turn.origins, (sender, sentAt) => check(sender, sentAt, level + 1, next));
    if (verdict.kind === "reply") return true;
    // Unknown: a sender further back is still being read.
    if (verdict.kind === "unknown") return null;
    return relay;
  };
  return (threadId, at) => check(threadId, at, 0, new Set());
}

/**
 * The senders whose turns the chain still needs, each with the latest time
 * its turns must reach: the threads in `origins`, and theirs in turn, as far
 * as `chainCheck` would follow them.
 */
export function chainWanted(
  origins: readonly TurnOrigin[],
  section: (threadId: string) => boolean | null,
  turnsOf: TurnsOf,
  depth: number = CHAIN_DEPTH,
): Map<string, number> {
  const wanted = new Map<string, number>();
  const walk = (list: readonly TurnOrigin[], level: number, visited: ReadonlySet<string>) => {
    for (const origin of list) {
      if (origin.kind !== "thread" || origin.at === undefined) continue;
      if (section(origin.threadId) === true || level >= depth || visited.has(origin.threadId)) continue;
      const segments = turnsOf(origin.threadId);
      if (segments === undefined) {
        wanted.set(origin.threadId, Math.max(wanted.get(origin.threadId) ?? 0, origin.at));
        continue;
      }
      const turn = turnAt(segments, origin.at);
      if (turn !== null) walk(turn.origins, level + 1, new Set(visited).add(origin.threadId));
    }
  };
  walk(origins, 0, new Set());
  return wanted;
}

/** The origins a thread's row is judged on: the running turn's while it's busy, else what's unread. */
export function judgedOrigins(thread: WaitingFacts, segments: readonly TurnSegment[]): TurnOrigin[] {
  if (isBusy(thread)) return segments[0]?.origins ?? [];
  return unreadTurns(segments, thread.lastReadAt).flatMap((segment) => segment.origins);
}

/** The verdict on the turn running now. */
export function runningVerdict(segments: readonly TurnSegment[], isRelay: RelayCheck): Verdict {
  return judge(segments[0]?.origins ?? [], isRelay);
}

/**
 * A relay check from section names or ids (the setting, comma-separated,
 * matched without case) and a way to find a thread's section, which may not be
 * known yet (undefined) for an archived sender.
 */
export function relayCheck(
  setting: string,
  sections: readonly { id: string; name: string }[],
  sectionOf: (threadId: string) => string | null | undefined,
): RelayCheck {
  const relayIds = sectionIdsFor(setting, sections);
  return (threadId) => {
    if (relayIds.size === 0) return false;
    const sectionId = sectionOf(threadId);
    if (sectionId === undefined) return null;
    return sectionId !== null && relayIds.has(sectionId);
  };
}

/**
 * The section ids a setting picks out: section names or ids, comma-separated,
 * case-insensitive. An id that isn't among `sections` still counts.
 */
export function sectionIdsFor(
  setting: string,
  sections: readonly { id: string; name: string }[],
): Set<string> {
  const wanted = setting
    .split(",")
    .map((part) => part.trim().toLowerCase())
    .filter((part) => part.length > 0);
  const ids = new Set(
    sections
      .filter(
        (section) =>
          wanted.includes(section.id.toLowerCase()) ||
          wanted.includes(section.name.trim().toLowerCase()),
      )
      .map((section) => section.id),
  );
  for (const part of wanted) if (part.startsWith("sec_")) ids.add(part);
  return ids;
}

/** The fields of bb's `PluginSidebarThread` that finding the front desk reads. */
export interface DeskFacts {
  id: string;
  parentThreadId: string | null;
  sectionId: string | null;
  isHidden: boolean;
  isArchived: boolean;
  isPinned: boolean;
  pinnedAt: number | null;
  createdAt: number;
}

/**
 * Today's front desk: the pinned top-level thread in the desk section, the
 * newest pin if there's more than one, or with none pinned the section's
 * newest thread. Null when the setting names no section or the section has no
 * active thread. The morning run pins each day's desk and archives the old
 * one, so this follows it without a fixed id.
 */
export function findDesk(
  threads: readonly DeskFacts[],
  sections: readonly { id: string; name: string }[],
  setting: string,
): string | null {
  const ids = sectionIdsFor(setting, sections);
  if (ids.size === 0) return null;
  const candidates = threads.filter(
    (thread) =>
      thread.parentThreadId === null &&
      !thread.isHidden &&
      !thread.isArchived &&
      thread.sectionId !== null &&
      ids.has(thread.sectionId),
  );
  const pinned = candidates.filter((thread) => thread.isPinned);
  const pool = pinned.length > 0 ? pinned : candidates;
  const when = (thread: DeskFacts) =>
    pinned.length > 0 ? (thread.pinnedAt ?? 0) : thread.createdAt;
  let best: DeskFacts | null = null;
  for (const thread of pool) {
    if (best === null || when(thread) > when(best) || (when(thread) === when(best) && thread.id > best.id)) {
      best = thread;
    }
  }
  return best?.id ?? null;
}

export interface WaitingRow {
  id: string;
  group: WaitingGroup;
  /** Replies and FYI: on the unread turns. Working: on the running turn. Asking: unknown. */
  verdict: Verdict;
  /** A child asking you: the thread it sits under. */
  parentId: string | null;
  /**
   * Why it's asking, for the Asking you group: bb's own pending question, a
   * message that didn't send, a failed turn, or a reply that asks you a
   * question, waits for your go-ahead or needs you to do something.
   */
  asking: "question" | "queued-failed" | "failed" | "reply-question" | "reply-go-ahead" | "reply-action" | null;
  attentionAt: number;
}

export interface WaitingInput {
  threads: readonly WaitingFacts[];
  /** Threads open in a pane that finished a turn while you weren't looking at the pane. */
  finishedInPanes: ReadonlySet<string>;
  /** The attention time each thread had when you last opened it here. */
  seen: Readonly<Record<string, number>>;
  /** Each thread's turns, newest first, where they've been read. */
  turns: ReadonlyMap<string, readonly TurnSegment[]>;
  isRelay: RelayCheck;
  /** The thread open in the slide keeps its row, in the group it was in, while it's open. */
  keep: { id: string; group: WaitingGroup } | null;
  /** Still with you: the threads you opened and haven't replied in, with when you opened each. */
  held?: Readonly<Record<string, number>>;
  /** What each idle thread's latest reply asks of you, where it's been read (src/asks.ts). */
  replyAsks?: ReadonlyMap<string, ReplyAsk | AskRead | null>;
  /** Asking you rows you've dismissed with ×. */
  dismissed?: Readonly<Record<string, Dismissal>>;
}

/**
 * An Asking you row put away with ×: the thread's attention time then, and
 * the key of the ask it was showing ("" for bb's own reasons, a failed turn
 * or a message that didn't send).
 */
export interface Dismissal {
  at: number;
  key: string;
  /**
   * A line saying something's still owed (`AskRead.repeat`): put away until
   * you send something in the thread, as agents repeat these reworded.
   */
  untilReply?: boolean;
}

/** The dismissed map as saved, dropping anything malformed. */
export function parseDismissed(raw: string | null): Record<string, Dismissal> {
  if (raw === null) return {};
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return {};
  }
  const out: Record<string, Dismissal> = {};
  const entries = record(value);
  if (entries === null || Array.isArray(value)) return out;
  for (const [id, entry] of Object.entries(entries)) {
    const fields = record(entry);
    if (!/^thr_[a-z0-9]+$/.test(id) || fields === null) continue;
    if (typeof fields.at !== "number" || !Number.isFinite(fields.at)) continue;
    out[id] = {
      at: fields.at,
      key: typeof fields.key === "string" ? fields.key : "",
      ...(fields.untilReply === true ? { untilReply: true } : {}),
    };
  }
  return out;
}

/** The dismissed map with one more, dropping threads no longer active. */
export function dismissAsk(
  dismissed: Readonly<Record<string, Dismissal>>,
  threadId: string,
  dismissal: Dismissal,
  activeIds: ReadonlySet<string>,
): Record<string, Dismissal> {
  const out: Record<string, Dismissal> = {};
  for (const [id, entry] of Object.entries(dismissed)) if (activeIds.has(id)) out[id] = entry;
  out[threadId] = dismissal;
  return out;
}

/**
 * Whether a dismissed ask is still put away. Until the thread's attention
 * time moves on and its reply asks something new (a different key). After a
 * still-owed line was put away, the same goes for a new ask, but a still-owed
 * line, however it's reworded, stays put away until you've sent something in
 * the thread since. (Before 8 Dec that held back every later ask in the
 * thread too, so a new draft waiting for "send" never showed.)
 */
export function stillDismissed(
  dismissal: Dismissal | undefined,
  attentionAt: number,
  key: string,
  repliedSinceDismissal = false,
  repeat = false,
): boolean {
  if (dismissal === undefined) return false;
  if (dismissal.untilReply === true) {
    if (repliedSinceDismissal) return false;
    if (repeat) return true;
  }
  if (attentionAt <= dismissal.at) return true;
  return dismissal.key !== "" && dismissal.key === key;
}

/**
 * What × on an Asking you row saves. A still-owed line is put away until you
 * reply, and so is one put away earlier that you haven't replied to since:
 * dismissing the thread's next ask doesn't bring the owed line back.
 */
export function nextDismissal(
  previous: Dismissal | undefined,
  at: number,
  ask: AskRead | null,
  repliedSincePrevious: boolean,
): Dismissal {
  const untilReply = ask?.repeat === true || (previous?.untilReply === true && !repliedSincePrevious);
  return { at, key: ask?.key ?? "", ...(untilReply ? { untilReply: true } : {}) };
}

/**
 * A Waiting row put away with ×, and what × changed, so Put away can bring it
 * back: the dismissal, seen time and hold the thread had before, and whether
 * × marked it read in bb.
 */
export interface PutAway {
  id: string;
  /** The group it was in. */
  group: WaitingGroup;
  /** When × was pressed. */
  at: number;
  /** The thread's attention time then: a new turn since ends the offer. */
  attentionAt: number;
  before: {
    dismissal: Dismissal | null;
    seen: number | null;
    held: number | null;
    markedRead: boolean;
  };
}

/** How many put-away rows are kept, newest first. */
export const PUT_AWAY_LIMIT = 20;

const GROUPS = new Set<string>(GROUP_ORDER);

function finite(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/** The put-away list as saved, newest first, dropping anything malformed. */
export function parsePutAway(raw: string | null): PutAway[] {
  if (raw === null) return [];
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(value)) return [];
  const out: PutAway[] = [];
  for (const item of value) {
    const entry = record(item);
    const before = record(entry?.before);
    if (entry === null || before === null) continue;
    const { id, group } = entry;
    const at = finite(entry.at);
    const attentionAt = finite(entry.attentionAt);
    if (typeof id !== "string" || !/^thr_[a-z0-9]+$/.test(id)) continue;
    if (typeof group !== "string" || !GROUPS.has(group) || at === null || attentionAt === null) continue;
    const dismissal = record(before.dismissal);
    const dismissalAt = finite(dismissal?.at);
    out.push({
      id,
      group: group as WaitingGroup,
      at,
      attentionAt,
      before: {
        dismissal:
          dismissal === null || dismissalAt === null
            ? null
            : {
                at: dismissalAt,
                key: typeof dismissal.key === "string" ? dismissal.key : "",
                ...(dismissal.untilReply === true ? { untilReply: true } : {}),
              },
        seen: finite(before.seen),
        held: finite(before.held),
        markedRead: before.markedRead === true,
      },
    });
  }
  return out.sort((a, b) => b.at - a.at);
}

/** The list with one more put away: one entry a thread, active threads only, newest first. */
export function addPutAway(
  list: readonly PutAway[],
  entry: PutAway,
  activeIds: ReadonlySet<string>,
): PutAway[] {
  const rest = list.filter((item) => item.id !== entry.id && activeIds.has(item.id));
  return [entry, ...rest].sort((a, b) => b.at - a.at).slice(0, PUT_AWAY_LIMIT);
}

/**
 * The put-away rows to offer back: active threads that aren't already back in
 * Waiting, and either haven't finished a turn since (after one, Waiting judges
 * the thread afresh) or are still kept out by a dismissal (`hidden`, from
 * `waitingAndHidden`: the same ask again, or a reworded still-owed line). An
 * ask hidden by a dismissal with no entry (put away before 0.2.14) is offered
 * too, from its dismissal.
 */
export function offeredPutAway(
  list: readonly PutAway[],
  threads: readonly WaitingFacts[],
  rows: readonly WaitingRow[],
  hidden: ReadonlySet<string> = new Set(),
  dismissed: Readonly<Record<string, Dismissal>> = {},
): PutAway[] {
  const byId = new Map(threads.map((thread) => [thread.id, thread]));
  const listed = new Set(rows.map((row) => row.id));
  const out = list.filter((entry) => {
    const thread = byId.get(entry.id);
    if (thread === undefined || thread.isHidden || thread.isArchived || listed.has(entry.id)) return false;
    return attentionOf(thread) <= entry.attentionAt || hidden.has(entry.id);
  });
  const have = new Set(list.map((entry) => entry.id));
  for (const id of hidden) {
    const dismissal = dismissed[id];
    if (have.has(id) || listed.has(id) || dismissal === undefined) continue;
    out.push({
      id,
      group: "asking",
      at: dismissal.at,
      attentionAt: dismissal.at,
      before: { dismissal: null, seen: null, held: null, markedRead: false },
    });
  }
  return out.sort((a, b) => b.at - a.at);
}

/**
 * Whether the thread has finished no turn since a row was put away. Bringing
 * back a row whose thread has moved on only clears its dismissal: its seen
 * time, hold and read state belong to the turn it was put away on.
 */
export function sameTurnAs(entry: PutAway, thread: WaitingFacts): boolean {
  return attentionOf(thread) <= entry.attentionAt;
}

/** One thread's entry in a per-thread map set to a value, or cleared. */
export function withEntry<T>(map: Readonly<Record<string, T>>, id: string, value: T | null): Record<string, T> {
  const { [id]: _gone, ...rest } = map;
  return value === null ? rest : { ...rest, [id]: value };
}

function asAskRead(value: ReplyAsk | AskRead | null | undefined): AskRead | null {
  if (value === null || value === undefined) return null;
  return typeof value === "string" ? { kind: value, key: "", repeat: false } : value;
}

/** The threads a Waiting rule treats as top-level parents: visible and active. */
function listedIds(threads: readonly WaitingFacts[]): Set<string> {
  return new Set(threads.filter((thread) => !thread.isHidden && !thread.isArchived).map((thread) => thread.id));
}

/**
 * Whether a row has a ×. Updates, FYI and Still with you, and Asking you
 * for anything but bb's own pending question: that one stops the thread
 * until it's answered, so putting it away would leave the thread stuck
 * where you can't see it.
 */
export function canDismiss(row: Pick<WaitingRow, "group" | "asking">): boolean {
  if (row.group === "reply" || row.group === "fyi" || row.group === "held") return true;
  return row.group === "asking" && row.asking !== null && row.asking !== "question";
}

/**
 * The rows the counts are made from: the open chat's row is left out once
 * it's read, when it's only listed because it's open (an Update or FYI kept
 * in place). An ask stays counted, read or not, as it stays listed.
 */
export function countedRows(rows: readonly WaitingRow[], readNowId: string | null): WaitingRow[] {
  return rows.filter((row) => row.id !== readNowId || (row.group !== "reply" && row.group !== "fyi"));
}

function attentionOf(thread: WaitingFacts): number {
  return thread.latestAttentionAt ?? thread.updatedAt;
}

/** Whether there's a finished turn you haven't read. */
export function hasUnread(
  thread: WaitingFacts,
  finishedInPanes: ReadonlySet<string>,
  seen: Readonly<Record<string, number>>,
): boolean {
  const attention = attentionOf(thread);
  const seenAt = seen[thread.id];
  if (seenAt !== undefined && seenAt >= attention) return false;
  if (thread.isUnread) return true;
  if (thread.lastReadAt === null || attention > thread.lastReadAt) return true;
  return finishedInPanes.has(thread.id);
}

function askingReason(thread: WaitingFacts, child: boolean): WaitingRow["asking"] {
  if (isWaitingOnUser(thread)) {
    return thread.indicator === "queued-failed" && !thread.hasPendingInteraction ? "queued-failed" : "question";
  }
  if (child) return null;
  if (thread.status === "error" || thread.indicator === "unread-error") return "failed";
  return null;
}

/** The threads needing a look, each in its group, newest first within a group. */
export function buildWaiting(input: WaitingInput): WaitingRow[] {
  return waitingAndHidden(input).rows;
}

/**
 * `buildWaiting`'s rows, and the threads a dismissal is keeping out of them:
 * an ask put away with × that it would otherwise list. Put away offers those
 * back for as long as that lasts, a new turn or not.
 */
export function waitingAndHidden(input: WaitingInput): { rows: WaitingRow[]; hidden: Set<string> } {
  const { threads, finishedInPanes, seen, turns, isRelay, keep } = input;
  const held = input.held ?? {};
  const replyAsks = input.replyAsks ?? new Map<string, ReplyAsk | AskRead | null>();
  const dismissed = input.dismissed ?? {};
  const visible = threads.filter((thread) => !thread.isHidden && !thread.isArchived);
  const ids = listedIds(threads);
  const rows: WaitingRow[] = [];
  const hidden = new Set<string>();
  for (const thread of visible) {
    const child = thread.parentThreadId !== null && ids.has(thread.parentThreadId);
    const base = { id: thread.id, attentionAt: attentionOf(thread) };
    const asking = askingReason(thread, child);
    const dismissal = dismissed[thread.id];
    const listedBefore = rows.length;
    let blocked = false;
    const putAway = (key: string, repeat = false) => {
      const away = stillDismissed(
        dismissal,
        base.attentionAt,
        key,
        dismissal !== undefined && repliedSince(turns.get(thread.id) ?? [], dismissal.at),
        repeat,
      );
      if (away) blocked = true;
      return away;
    };
    if (asking !== null && !(asking !== "question" && putAway(""))) {
      rows.push({
        ...base,
        group: "asking",
        verdict: { kind: "unknown" },
        parentId: child ? thread.parentThreadId : null,
        asking,
      });
      continue;
    }
    if (child) continue;
    const segments = turns.get(thread.id) ?? [];
    const ask = asAskRead(replyAsks.get(thread.id));
    // Busy, but only with background work after the turn finished: a reply
    // that asks you something still comes first.
    const asksFirst = ask !== null && !isTurnRunning(thread) && !putAway(ask.key, ask.repeat);
    if (isBusy(thread) && !asksFirst) {
      rows.push({
        ...base,
        group: "working",
        verdict: runningVerdict(segments, isRelay),
        parentId: null,
        asking: null,
      });
      continue;
    }
    const unread = hasUnread(thread, finishedInPanes, seen);
    const kept = keep !== null && keep.id === thread.id ? keep.group : null;
    if (ask !== null && !putAway(ask.key, ask.repeat)) {
      // The reply asks you something: Asking you, read or not, until you
      // send something in it. Reading it isn't answering it, and a thread you
      // were watching when it finished was never unread at all.
      rows.push({
        ...base,
        group: "asking",
        verdict: { kind: "unknown" },
        parentId: null,
        asking: ask.kind === "go-ahead" ? "reply-go-ahead" : ask.kind === "action" ? "reply-action" : "reply-question",
      });
    } else if (unread || (kept !== null && kept !== "held")) {
      const verdict = unreadVerdict(segments, thread.lastReadAt, isRelay);
      let group: WaitingGroup = verdict.kind === "fyi" ? "fyi" : "reply";
      // Read now, because it's open: it stays where it was until it's closed.
      if (!unread && (kept === "reply" || kept === "fyi")) group = kept;
      rows.push({ ...base, group, verdict, parentId: null, asking: null });
    } else if (held[thread.id] !== undefined) {
      // Only while it's held, open or not: × takes it off at once, even when
      // it's the chat in the slide.
      rows.push({ ...base, group: "held", verdict: { kind: "unknown" }, parentId: null, asking: null });
    }
    if (blocked && rows.length === listedBefore) hidden.add(thread.id);
  }
  const rank = new Map(GROUP_ORDER.map((group, index) => [group, index]));
  rows.sort((a, b) => rank.get(a.group)! - rank.get(b.group)! || b.attentionAt - a.attentionAt);
  return { rows, hidden };
}

/**
 * The threads whose turns the view needs: unread ones to tell a reply from
 * FYI, and busy ones to say who they're working for. The key changes when
 * there's something new to read.
 */
export function turnsWanted(
  threads: readonly WaitingFacts[],
  finishedInPanes: ReadonlySet<string>,
  seen: Readonly<Record<string, number>>,
  held: Readonly<Record<string, number>> = {},
  dismissed: Readonly<Record<string, Dismissal>> = {},
): { id: string; key: string }[] {
  const ids = listedIds(threads);
  const out: { id: string; key: string }[] = [];
  for (const thread of threads) {
    if (thread.isHidden || thread.isArchived) continue;
    if (thread.parentThreadId !== null && ids.has(thread.parentThreadId)) continue;
    const busy = isBusy(thread);
    // Still with you, or an ask put away until you reply: its turns say
    // whether you've replied since.
    const wanted =
      busy ||
      hasUnread(thread, finishedInPanes, seen) ||
      held[thread.id] !== undefined ||
      dismissed[thread.id]?.untilReply === true;
    if (!wanted) continue;
    out.push({ id: thread.id, key: `${attentionOf(thread)}:${busy ? "busy" : "idle"}` });
  }
  return out;
}

/**
 * The threads whose latest reply the view reads, to tell one that asks you
 * something from an update: idle, top-level threads that aren't already
 * asking, read or not, since a read ask is still owed until you answer it.
 * The key changes when there's something new to read.
 */
export function asksWanted(threads: readonly WaitingFacts[]): { id: string; key: string }[] {
  const ids = listedIds(threads);
  const out: { id: string; key: string }[] = [];
  for (const thread of threads) {
    if (thread.isHidden || thread.isArchived) continue;
    if (thread.parentThreadId !== null && ids.has(thread.parentThreadId)) continue;
    // A running turn has nothing to read yet; background work after a
    // finished turn doesn't stop its reply asking you something.
    if (isTurnRunning(thread) || askingReason(thread, false) !== null) continue;
    out.push({ id: thread.id, key: String(attentionOf(thread)) });
  }
  return out;
}

/** What the rail badge says: a count of Asking you plus Updates, or nothing. */
export interface WaitingTally {
  asking: number;
  replies: number;
  held: number;
  fyi: number;
  working: number;
}

export function tally(rows: readonly WaitingRow[]): WaitingTally {
  const out: WaitingTally = { asking: 0, replies: 0, held: 0, fyi: 0, working: 0 };
  for (const row of rows) {
    if (row.group === "asking") out.asking += 1;
    else if (row.group === "reply") out.replies += 1;
    else if (row.group === "held") out.held += 1;
    else if (row.group === "fyi") out.fyi += 1;
    else out.working += 1;
  }
  return out;
}

function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

/**
 * The rail badge: Asking you plus Updates, plus the desk's answers to what
 * you sent with Ask the desk (src/deskanswers.ts); amber while anything's
 * asking. Still with you isn't counted: you've seen those, and a count that
 * won't go down until you reply would stop meaning anything.
 */
export function badgeFor(
  counts: WaitingTally,
  answers = 0,
): { count: number; tone: "warning" | "neutral"; label: string } | null {
  const count = counts.asking + counts.replies + answers;
  if (count === 0) return null;
  const parts: string[] = [];
  if (counts.asking > 0) parts.push(plural(counts.asking, "thread asking you", "threads asking you"));
  if (answers > 0) parts.push(plural(answers, "desk answer", "desk answers"));
  if (counts.replies > 0) parts.push(plural(counts.replies, "update", "updates"));
  return {
    count,
    tone: counts.asking > 0 ? "warning" : "neutral",
    label: `Switchboard: ${parts.join(", ")}`,
  };
}

/** "now", "5m", "2h", "3d". */
export function formatAgo(ms: number): string {
  const minutes = Math.floor(Math.max(0, ms) / 60_000);
  if (minutes < 1) return "now";
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h`;
  return `${Math.floor(hours / 24)}d`;
}

/**
 * The threads in panes that finished a turn while you weren't looking at
 * them, for one window. Pane Attention's rule with one change: when the
 * window itself isn't focused, no pane is in view, so a thread finishing in
 * the focused pane of a window you've left counts too.
 */
export function stepPanes(
  memory: MemoryMap,
  panes: readonly { threadId: string | null; isFocused: boolean }[],
  threads: ReadonlyMap<string, ThreadFacts>,
  windowFocused: boolean,
): { memory: MemoryMap; finished: string[] } {
  const shown: ThreadFacts[] = [];
  const inView = new Set<string>();
  for (const pane of panes) {
    if (pane.threadId === null) continue;
    const thread = threads.get(pane.threadId);
    if (thread === undefined) continue;
    if (!shown.includes(thread)) shown.push(thread);
    if (pane.isFocused && windowFocused) inView.add(pane.threadId);
  }
  const next = stepMemory(memory, shown, inView);
  const finished = Object.entries(next)
    .filter(([, entry]) => entry.flag === "done")
    .map(([id]) => id)
    .sort();
  return { memory: next, finished };
}

/**
 * One ask in the front desk's ledger. The desk writes a line when it routes,
 * spawns or answers an ask, and later a `closed` line with the same words
 * when it's done, sent, dropped or handed on. An `answered here` line with
 * `waiting` says the desk is waiting on you for it, until it's closed
 * (automation/front-desk/PROMPT.md, "Ledger").
 */
export interface LedgerAsk {
  time: string;
  ask: string;
  threadId: string | null;
  /** What the desk is waiting on you for, while it's open. */
  waiting: string | null;
  /** What happened, once a `closed` line with the same words has come. */
  closed: string | null;
}

/** An ask's words for matching a `closed` line: case and spacing don't count. */
function sameAsk(text: string): string {
  return text.toLowerCase().replace(/\s+/g, " ").trim();
}

/**
 * The ledger's asks, oldest first, dropping malformed lines. A `closed` line
 * isn't an ask of its own: it closes every earlier open ask with the same
 * words. A line repeating an open ask word for word, to the same thread, is
 * the same ask logged twice, and is dropped.
 */
export function parseLedger(text: string): LedgerAsk[] {
  const asks: LedgerAsk[] = [];
  for (const line of text.split("\n")) {
    if (line.trim().length === 0) continue;
    let value: unknown;
    try {
      value = JSON.parse(line);
    } catch {
      continue;
    }
    const entry = record(value);
    if (entry === null || typeof entry.ask !== "string" || entry.ask.trim().length === 0) continue;
    const words = sameAsk(entry.ask);
    if (typeof entry.closed === "string") {
      const what = entry.closed.trim() || "Closed";
      for (const ask of asks) if (ask.closed === null && sameAsk(ask.ask) === words) ask.closed = what;
      continue;
    }
    const thread = typeof entry.thread === "string" && /^thr_[a-z0-9]+$/.test(entry.thread) ? entry.thread : null;
    // Only the desk's own "answered here" lines: other lines can carry a note
    // of their own (the waiting guard's), and their thread's state says more.
    const waiting =
      entry.how === "answered here" && typeof entry.waiting === "string" && entry.waiting.trim().length > 0
        ? entry.waiting.trim()
        : null;
    const twice = asks.find((ask) => ask.closed === null && ask.threadId === thread && sameAsk(ask.ask) === words);
    if (twice !== undefined) {
      twice.waiting ??= waiting;
      continue;
    }
    asks.push({
      time: typeof entry.time === "string" ? entry.time.trim() : "",
      ask: entry.ask.trim(),
      threadId: thread,
      waiting,
      closed: null,
    });
  }
  return asks;
}

/** Today's ledger file name in local time: `2026-11-03.jsonl`. */
export function ledgerFileName(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}.jsonl`;
}

/** The ledger folder as an absolute path, or null when there isn't one to read. */
export function ledgerFolder(setting: string, checkoutPath: string | null): string | null {
  const folder = setting.trim().replace(/\/+$/, "");
  if (folder.length === 0) return null;
  if (folder.startsWith("/")) return folder;
  if (checkoutPath === null) return null;
  return `${checkoutPath.replace(/\/+$/, "")}/${folder.replace(/^\.\//, "")}`;
}

export type AskStatus = WaitingGroup | "read" | "archived" | "closed" | "none";

export const ASK_STATUS_LABEL: Record<AskStatus, string> = {
  asking: "Asking you",
  reply: "Update",
  held: "Still with you",
  fyi: "FYI",
  working: "Working",
  read: "Read",
  archived: "Archived",
  closed: "Closed",
  none: "",
};

/** Where a ledger ask's thread is now. */
export function askStatus(
  threadId: string | null,
  rows: ReadonlyMap<string, WaitingRow>,
  activeIds: ReadonlySet<string>,
): AskStatus {
  if (threadId === null) return "none";
  const row = rows.get(threadId);
  if (row !== undefined) return row.group;
  // A hub whose child is asking you: the child shows under it in Asking you.
  for (const other of rows.values()) if (other.parentId === threadId) return "asking";
  return activeIds.has(threadId) ? "read" : "archived";
}

/**
 * Where a ledger ask is now: closed once the desk has closed it; Asking you
 * while the desk is waiting on you for it; otherwise wherever its thread is.
 */
export function ledgerStatus(
  ask: Pick<LedgerAsk, "threadId" | "waiting" | "closed">,
  rows: ReadonlyMap<string, WaitingRow>,
  activeIds: ReadonlySet<string>,
): AskStatus {
  if (ask.closed !== null) return "closed";
  if (ask.waiting !== null) return "asking";
  return askStatus(ask.threadId, rows, activeIds);
}

/** The seen map as saved, dropping anything malformed. */
export function parseSeen(raw: string | null): Record<string, number> {
  if (raw === null) return {};
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return {};
  }
  const out: Record<string, number> = {};
  const entries = record(value);
  if (entries === null || Array.isArray(value)) return out;
  for (const [id, at] of Object.entries(entries)) {
    if (/^thr_[a-z0-9]+$/.test(id) && typeof at === "number" && Number.isFinite(at)) out[id] = at;
  }
  return out;
}

/** The seen map with one thread marked, dropping threads no longer active. */
export function markSeen(
  seen: Readonly<Record<string, number>>,
  threadId: string,
  attentionAt: number,
  activeIds: ReadonlySet<string>,
): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [id, at] of Object.entries(seen)) if (activeIds.has(id)) out[id] = at;
  out[threadId] = attentionAt;
  return out;
}

/**
 * Still with you: whether opening a thread from this group holds it.
 * Replies, and Asking you for anything but a question (a failed turn, a
 * message that didn't send). A question stays in Asking you until it's
 * answered anyway, and FYI and Working aren't waiting on you.
 */
export function holdsOnOpen(group: WaitingGroup | null, asking: WaitingRow["asking"]): boolean {
  if (group === "reply") return true;
  return group === "asking" && asking !== null && asking !== "question";
}

/**
 * A thread's chat opened somewhere other than Switchboard. Another plugin's
 * page can show bb's chat too (Orbit opens one beside its map), and a thread
 * you open there should be held under Still with you just as one opened from
 * Waiting is. That plugin says so with this event on `window`, detail
 * `{ threadId }`, fired just before it marks the thread read, while the
 * thread still has its place in Waiting. Without Switchboard nothing listens.
 */
export const OPENED_ELSEWHERE_EVENT = "switchboard:thread-opened";

/** The thread an opened-elsewhere event names, or null for anything else. */
export function openedElsewhere(detail: unknown): string | null {
  if (typeof detail !== "object" || detail === null) return null;
  const id = (detail as { threadId?: unknown }).threadId;
  return typeof id === "string" && /^thr_[a-z0-9]+$/.test(id) ? id : null;
}

/** How long after your own click or key press an opened-elsewhere event counts as yours. */
export const OPENED_INPUT_MS = 1500;

/**
 * Whether an opened-elsewhere event is your own doing. Only your clicks and
 * key presses open a chat, so an event with no input in this window just
 * before it came from something else, and is ignored: nothing an agent does
 * puts a thread in Still with you, or takes one out of Updates.
 */
export function opensAsYours(msSinceInput: number): boolean {
  return msSinceInput >= 0 && msSinceInput <= OPENED_INPUT_MS;
}

/** The held map with a thread held, keeping when you first opened it. */
export function holdThread(
  held: Readonly<Record<string, number>>,
  threadId: string,
  at: number,
): Record<string, number> {
  return held[threadId] !== undefined ? { ...held } : { ...held, [threadId]: at };
}

/** Whether you sent a message in a thread at or after `since`, from its turns. */
export function repliedSince(segments: readonly TurnSegment[], since: number): boolean {
  return segments.some((segment) => segment.youAt !== undefined && segment.youAt >= since);
}

/**
 * The held threads to let go: you've sent something in it since you opened
 * it, or it's been archived or deleted. Kept while bb's thread list is
 * loading, or its turns haven't been read yet.
 */
export function releasedHolds(
  held: Readonly<Record<string, number>>,
  threads: readonly WaitingFacts[],
  turns: ReadonlyMap<string, readonly TurnSegment[]>,
  listReady: boolean,
): string[] {
  const byId = new Map(threads.map((thread) => [thread.id, thread]));
  const out: string[] = [];
  for (const [id, at] of Object.entries(held)) {
    const thread = byId.get(id);
    if (thread === undefined) {
      if (listReady) out.push(id);
      continue;
    }
    if (thread.isArchived) {
      out.push(id);
      continue;
    }
    const segments = turns.get(id);
    if (segments !== undefined && repliedSince(segments, at)) out.push(id);
  }
  return out.sort();
}

/** The held map without some threads. */
export function withoutHolds(
  held: Readonly<Record<string, number>>,
  ids: readonly string[],
): Record<string, number> {
  const drop = new Set(ids);
  return Object.fromEntries(Object.entries(held).filter(([id]) => !drop.has(id)));
}

/**
 * Today's asks, newest first: whether each row is its thread's newest. A
 * thread has one state however many asks went to it, so its older rows show
 * that state faded. `shown`: threads whose state is already on the list
 * (today's desk, at the top).
 */
export function newestPerThread(
  threadIds: readonly (string | null)[],
  shown: readonly string[] = [],
): boolean[] {
  const seen = new Set(shown);
  return threadIds.map((id) => {
    if (id === null) return true;
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
}
