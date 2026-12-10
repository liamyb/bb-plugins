/**
 * Desk answers: what the front desk said back to each request sent with Ask
 * the desk.
 *
 * Asks go to the desk from the box and you move on, so its answers went
 * unseen: the desk's own row in Waiting only ever shows its latest reply, and
 * most replies point at another thread anyway. Each message the box sends now
 * carries `originPluginId: "switchboard"`, which bb records on the desk's
 * `client/turn/requested` event, so the desk's own events say which of its
 * turns answered one. From those:
 *
 * - `parseDeskLog` reads the desk's requests and turns;
 * - `deskAsks` lists the asks, newest first, each queued, working, done or
 *   stopped, joined with what the box saved as it sent them (`SentAsk`), so an
 *   ask shows the moment it's sent, before the desk's log has it;
 * - `collectReply` reads the finished turn's reply and the threads it handed
 *   the ask to (`bb thread tell`, `bb thread spawn`);
 * - `deskAnswer` makes that one line, or the thread it was routed to.
 *
 * Pure, so it can be tested without bb.
 */

/** What the box's messages carry, so the desk's events say which turns were asks. */
export const DESK_ASK_ORIGIN = "switchboard";

/** How long an ask is followed: older ones drop out of the box and of Waiting. */
export const DESK_ASK_WINDOW_MS = 48 * 60 * 60 * 1000;

/** How many sent asks are kept. */
export const SENT_ASK_LIMIT = 20;

/** How many asks the box lists. */
export const BOX_ASK_LIMIT = 5;

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : null;
}

function seqOf(row: Record<string, unknown>): number | null {
  const seq = typeof row.seq === "string" ? Number(row.seq) : row.seq;
  return typeof seq === "number" && Number.isFinite(seq) ? seq : null;
}

function timeOf(row: Record<string, unknown>): number {
  return typeof row.createdAt === "number" && Number.isFinite(row.createdAt) ? row.createdAt : 0;
}

/** An ask as the box saved it when it sent it. */
export interface SentAsk {
  deskId: string;
  at: number;
  /** The text as sent (trimmed); "" for files on their own. */
  text: string;
  /** Queued: the desk was busy, so bb holds it until the desk's free. */
  delivery: "sent" | "queued";
}

/** The saved asks, newest first, dropping anything malformed or older than the window. */
export function parseSentAsks(raw: string | null, now: number): SentAsk[] {
  let value: unknown;
  try {
    value = raw === null ? [] : JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(value)) return [];
  const out: SentAsk[] = [];
  for (const item of value) {
    const fields = record(item);
    if (fields === null) continue;
    const { deskId, at, text } = fields;
    if (typeof deskId !== "string" || typeof text !== "string") continue;
    if (typeof at !== "number" || !Number.isFinite(at) || now - at > DESK_ASK_WINDOW_MS) continue;
    out.push({ deskId, at, text, delivery: fields.delivery === "queued" ? "queued" : "sent" });
  }
  return out.sort((a, b) => b.at - a.at).slice(0, SENT_ASK_LIMIT);
}

/** The saved asks with one more, newest first. */
export function addSentAsk(list: readonly SentAsk[], ask: SentAsk, now: number): SentAsk[] {
  return [ask, ...list.filter((item) => now - item.at <= DESK_ASK_WINDOW_MS)]
    .sort((a, b) => b.at - a.at)
    .slice(0, SENT_ASK_LIMIT);
}

/** The desk's events that say what it was asked and when each turn ran. */
export const DESK_LOG_TYPES = ["client/turn/requested", "turn/input/accepted", "turn/completed"] as const;

/** Events read per page (bb's cap). */
export const DESK_LOG_LIMIT = 100;

/** Pages read at most, going back for an ask sent before the first page. */
export const DESK_LOG_PAGES = 4;

/** A message the desk was sent. */
export interface DeskRequest {
  requestId: string;
  seq: number;
  at: number;
  /** Each text part, as sent. */
  texts: string[];
  /** Sent with Ask the desk. */
  fromBox: boolean;
  /** A retry of an earlier request: bb sends it again after a failed turn. */
  retryOf: string | null;
}

/** A turn of the desk's: the requests it took in, and how it ended. */
export interface DeskTurn {
  requestIds: string[];
  startSeq: number;
  endSeq: number | null;
  endAt: number | null;
  status: string | null;
}

export interface DeskLog {
  /** Oldest first. */
  requests: DeskRequest[];
  /** Oldest first. */
  turns: DeskTurn[];
  /** When the oldest event read happened: an ask sent before it may be missing. Null with no events. */
  since: number | null;
  /** The log goes back to the desk's first event. */
  complete: boolean;
}

function textsOf(data: Record<string, unknown>): string[] {
  const parts: unknown[] = [];
  if (Array.isArray(data.input)) parts.push(...data.input);
  if (Array.isArray(data.inputGroups)) {
    for (const group of data.inputGroups) if (Array.isArray(group)) parts.push(...group);
  }
  const out: string[] = [];
  for (const part of parts) {
    const fields = record(part);
    if (fields?.type === "text" && typeof fields.text === "string" && !out.includes(fields.text)) out.push(fields.text);
  }
  return out;
}

/**
 * The desk's requests and turns from `DESK_LOG_TYPES` events, in any order.
 * `complete` says whether they go back to the desk's start.
 */
export function parseDeskLog(rows: unknown, complete = false): DeskLog {
  const events = (Array.isArray(rows) ? rows : [])
    .map(record)
    .filter((row): row is Record<string, unknown> => row !== null)
    .map((row) => ({ row, seq: seqOf(row) }))
    .filter((entry): entry is { row: Record<string, unknown>; seq: number } => entry.seq !== null)
    .sort((a, b) => a.seq - b.seq);
  const requests: DeskRequest[] = [];
  const turns: DeskTurn[] = [];
  let open: DeskTurn | null = null;
  const seqs = new Set<number>();
  for (const { row, seq } of events) {
    if (seqs.has(seq)) continue;
    seqs.add(seq);
    const data = record(row.data) ?? {};
    if (row.type === "client/turn/requested") {
      if (typeof data.requestId !== "string") continue;
      requests.push({
        requestId: data.requestId,
        seq,
        at: timeOf(row),
        texts: textsOf(data),
        fromBox: data.originPluginId === DESK_ASK_ORIGIN,
        retryOf: typeof data.retryOfRequestId === "string" ? data.retryOfRequestId : null,
      });
    } else if (row.type === "turn/input/accepted") {
      if (typeof data.clientRequestId !== "string") continue;
      // Taken in while a turn runs (a steer): part of that turn.
      if (open !== null) open.requestIds.push(data.clientRequestId);
      else {
        open = { requestIds: [data.clientRequestId], startSeq: seq, endSeq: null, endAt: null, status: null };
        turns.push(open);
      }
    } else if (row.type === "turn/completed") {
      // A turn whose start is before the first event read is left out.
      if (open === null) continue;
      open.endSeq = seq;
      open.endAt = timeOf(row);
      open.status = typeof data.status === "string" ? data.status : null;
      open = null;
    }
  }
  const times = events.map(({ row }) => timeOf(row)).filter((at) => at > 0);
  return { requests, turns, since: times.length > 0 ? Math.min(...times) : null, complete };
}

/** Whether the desk's log needs another page, older, to cover an ask sent at `oldest`. */
export function needsOlder(log: DeskLog, oldest: number | null): boolean {
  if (log.complete || oldest === null || log.since === null) return false;
  return log.since > oldest;
}

export type DeskAskState = "queued" | "working" | "done" | "stopped";

/** An ask to the desk and where it's got to. */
export interface DeskAsk {
  /** The request's id, or "sent:<time>" before the desk's log has it. */
  key: string;
  deskId: string;
  at: number;
  text: string;
  state: DeskAskState;
  /** The finished turn that answered it, while it's done. */
  turn: { startSeq: number; endSeq: number; endAt: number } | null;
  /**
   * The desk's event that logged the ask, where it sits in the desk's chat,
   * so opening it can show the ask and its answer. Null before the log has it.
   */
  seq: number | null;
}

/** An ask's state from the desk's turns, following bb's retries of a failed turn. */
function stateOf(log: DeskLog, request: DeskRequest): Pick<DeskAsk, "state" | "turn"> {
  const attempts = [request, ...log.requests.filter((item) => item.retryOf === request.requestId)];
  let state: DeskAskState = "queued";
  let turn: DeskAsk["turn"] = null;
  for (const attempt of attempts) {
    const found = log.turns.find((item) => item.requestIds.includes(attempt.requestId));
    turn = null;
    if (found === undefined) state = "queued";
    else if (found.endSeq === null || found.endAt === null) state = "working";
    else if (found.status === "completed") {
      state = "done";
      turn = { startSeq: found.startSeq, endSeq: found.endSeq, endAt: found.endAt };
    } else state = "stopped";
  }
  return { state, turn };
}

/** How far before its log entry a sent ask may be stamped and still be the same one. */
const CLOCK_SLACK_MS = 5_000;
/** How long after sending an ask with changed text can still be matched on time alone. */
const TIME_MATCH_MS = 10 * 60 * 1000;

/**
 * The asks to each desk, newest first: every request the box sent, from the
 * desks' logs, with what was saved at sending for those the logs don't have
 * yet (bb only logs a queued one once the desk takes it).
 */
export function deskAsks(
  logs: ReadonlyMap<string, DeskLog>,
  sent: readonly SentAsk[],
  now: number,
): DeskAsk[] {
  // `claimed`: the texts sent asks have matched, since bb can run two queued
  // asks as one request.
  const fromLogs: (DeskAsk & { texts: string[]; claimed: Set<string>; matched: boolean })[] = [];
  for (const [deskId, log] of logs) {
    for (const request of log.requests) {
      if (!request.fromBox || request.retryOf !== null) continue;
      if (now - request.at > DESK_ASK_WINDOW_MS) continue;
      fromLogs.push({
        key: request.requestId,
        deskId,
        at: request.at,
        text: request.texts[0] ?? "",
        texts: request.texts,
        seq: request.seq,
        ...stateOf(log, request),
        claimed: new Set(),
        matched: false,
      });
    }
  }
  fromLogs.sort((a, b) => a.at - b.at);
  const out: DeskAsk[] = [];
  for (const ask of [...sent].sort((a, b) => a.at - b.at)) {
    if (now - ask.at > DESK_ASK_WINDOW_MS) continue;
    const candidates = fromLogs.filter((item) => item.deskId === ask.deskId && item.at >= ask.at - CLOCK_SLACK_MS);
    const match =
      candidates.find((item) =>
        ask.text === "" ? !item.matched && item.texts.length === 0 : item.texts.includes(ask.text) && !item.claimed.has(ask.text),
      ) ?? candidates.find((item) => !item.matched && item.at <= ask.at + TIME_MATCH_MS);
    if (match !== undefined) {
      match.matched = true;
      match.claimed.add(ask.text);
      continue;
    }
    const log = logs.get(ask.deskId);
    // The log reaches back past it and doesn't have it: gone from bb's queue.
    // Too old for the log read so far: nothing to say about it.
    if (log !== undefined && log.since !== null && !log.complete && ask.at < log.since) continue;
    out.push({
      key: `sent:${ask.at}`,
      deskId: ask.deskId,
      at: ask.at,
      text: ask.text,
      state: ask.delivery === "queued" ? "queued" : "working",
      turn: null,
      seq: null,
    });
  }
  for (const { texts: _texts, claimed: _claimed, matched: _matched, ...ask } of fromLogs) out.push(ask);
  return out.sort((a, b) => b.at - a.at);
}

/** Whether the desk's latest finished turn answered an ask, so its own Updates row would repeat it. */
export function latestTurnAnswersAsk(log: DeskLog | undefined): boolean {
  if (log === undefined) return false;
  const last = [...log.turns].reverse().find((turn) => turn.endSeq !== null);
  if (last === undefined) return false;
  const asks = new Set(log.requests.filter((request) => request.fromBox).map((request) => request.requestId));
  for (const request of log.requests) if (request.retryOf !== null && asks.has(request.retryOf)) asks.add(request.requestId);
  return last.requestIds.some((id) => asks.has(id));
}

/** The events a finished turn's reply is read from. */
export const REPLY_EVENT_TYPES = ["item/completed"] as const;

/** A finished turn's reply, read so far. */
export interface ReplyProgress {
  messages: string[];
  /** Threads the turn handed the ask to, in order. */
  handedTo: string[];
  /** Read up to here: the next page starts after it. */
  after: number;
  done: boolean;
}

export function startReply(startSeq: number): ReplyProgress {
  return { messages: [], handedTo: [], after: startSeq, done: false };
}

const TELL = /\bthread\s+tell\b[^\n]*?\b(thr_[a-z0-9]{6,})\b/;
const SPAWN = /\bthread\s+(?:spawn|create)\b(?![^\n]*--help)/;
const THREAD_ID = /\bthr_[a-z0-9]{6,}\b/;

/** The thread a command handed work to: `bb thread tell <id>`, or the thread `bb thread spawn` made. */
export function handOffOf(item: Record<string, unknown>): string | null {
  if (item.type !== "commandExecution" || typeof item.command !== "string") return null;
  if (typeof item.exitCode === "number" && item.exitCode !== 0) return null;
  if (item.status === "failed" || item.status === "declined") return null;
  const tell = TELL.exec(item.command);
  if (tell !== null) return tell[1];
  if (SPAWN.test(item.command) && typeof item.aggregatedOutput === "string") {
    return THREAD_ID.exec(item.aggregatedOutput)?.[0] ?? null;
  }
  return null;
}

/**
 * The reply read on with one more page of `REPLY_EVENT_TYPES` events, read
 * oldest first after `progress.after`. Done at the turn's end, or when bb has
 * nothing more.
 */
export function collectReply(
  progress: ReplyProgress,
  rows: unknown,
  endSeq: number,
  limit: number,
): ReplyProgress {
  const list = Array.isArray(rows) ? rows : [];
  const events = list
    .map(record)
    .filter((row): row is Record<string, unknown> => row !== null)
    .map((row) => ({ row, seq: seqOf(row) }))
    .filter((entry): entry is { row: Record<string, unknown>; seq: number } => entry.seq !== null)
    .sort((a, b) => a.seq - b.seq);
  const messages = [...progress.messages];
  const handedTo = [...progress.handedTo];
  let after = progress.after;
  let done = list.length < limit;
  for (const { row, seq } of events) {
    if (seq <= progress.after) continue;
    after = Math.max(after, seq);
    if (seq >= endSeq) {
      done = true;
      continue;
    }
    if (row.type !== "item/completed") continue;
    const item = record(record(row.data)?.item);
    if (item === null) continue;
    if (item.type === "agentMessage" && typeof item.text === "string") messages.push(item.text);
    const handed = handOffOf(item);
    if (handed !== null && !handedTo.includes(handed)) handedTo.push(handed);
  }
  return { messages, handedTo, after, done };
}

/** A finished turn's reply: its last message, and where it handed the ask on. */
export interface DeskReply {
  text: string | null;
  handedTo: string[];
}

export function replyOf(progress: ReplyProgress): DeskReply {
  return { text: progress.messages.at(-1) ?? null, handedTo: progress.handedTo };
}

const FENCE = /```[^\n]*\n[\s\S]*?(?:```|$)/g;
const MENTION = /@thread:(thr_[a-z0-9]+)(?:#msg=\d+)?/g;
const CHIP = /Threads\(\s*\[([^\]]*)\]/g;
const LIST_ITEM = /^\s*(?:[-*+]|\d+[.)])\s/;
// The desk opens most replies with what's still owed ("Still waiting on you
// here: …") or a deadline check's warning ("**Not done: …**"), neither of
// which answers the ask.
const PREAMBLE = /^(?:\*\*)?\s*(?:(?:also\s+)?still waiting on you\b|not done:|done:)/i;

/** The threads a reply names, in order: its mentions, then its Threads card. */
export function namedThreads(text: string): string[] {
  const out: string[] = [];
  for (const match of text.matchAll(MENTION)) if (!out.includes(match[1])) out.push(match[1]);
  for (const chip of text.matchAll(CHIP)) {
    for (const id of chip[1].match(/thr_[a-z0-9]+/g) ?? []) if (!out.includes(id)) out.push(id);
  }
  return out;
}

/** The paragraph of a reply that answers the ask: the first after the desk's preamble. */
export function answerParagraph(text: string): string {
  const paragraphs = text
    .replace(FENCE, "\n\n")
    .split(/\n\s*\n/)
    .map((paragraph) => paragraph.trim())
    .filter((paragraph) => paragraph.length > 0);
  let index = 0;
  while (index < paragraphs.length && PREAMBLE.test(paragraphs[index])) {
    index += 1;
    // The preamble's own list.
    while (index < paragraphs.length && LIST_ITEM.test(paragraphs[index])) index += 1;
  }
  // A table says nothing in one line: the next paragraph that isn't one.
  const words = paragraphs.slice(index).find((paragraph) => !paragraph.startsWith("|"));
  const paragraph = words ?? paragraphs[index] ?? paragraphs[0] ?? "";
  const lines = paragraph.split("\n");
  // A list on its own: its first item.
  if (LIST_ITEM.test(lines[0])) return lines[0].replace(LIST_ITEM, "");
  // Words leading into a list: the words.
  const list = lines.findIndex((line) => LIST_ITEM.test(line));
  return (list === -1 ? paragraph : lines.slice(0, list).join("\n")).replace(/^#+\s*/, "");
}

/** Markdown as plain words, with each thread mention as the thread's title. */
export function plainText(markdown: string, titleOf: (threadId: string) => string | null): string {
  return markdown
    .replace(MENTION, (_whole, id: string) => titleOf(id) ?? "another thread")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\*\*|__|`/g, "")
    .replace(/(^|[\s(])[*_]([^*_\n]+)[*_](?=[\s).,;:!?]|$)/g, "$1$2")
    .replace(/\s+/g, " ")
    .trim();
}

const LINE_MAX = 220;

/** The first sentence of some plain text, cut at `LINE_MAX` characters. */
export function firstSentence(text: string): string {
  const end = /[.!?](?=\s+["“‘(]?[A-Z0-9@£€$])/.exec(text);
  const sentence = end === null ? text : text.slice(0, end.index + 1);
  return sentence.length > LINE_MAX ? `${sentence.slice(0, LINE_MAX - 1).trimEnd()}…` : sentence;
}

/** What the desk said back: one line, the paragraph it's from, and the thread it handed the ask to. */
export interface DeskAnswer {
  line: string;
  paragraph: string;
  routedTo: string | null;
}

export function deskAnswer(reply: DeskReply, titleOf: (threadId: string) => string | null): DeskAnswer {
  const text = reply.text ?? "";
  const named = namedThreads(text);
  const routedTo =
    reply.handedTo.length === 0 ? null : (named.find((id) => reply.handedTo.includes(id)) ?? reply.handedTo[0]);
  const paragraph = plainText(answerParagraph(text), titleOf);
  return { line: firstSentence(paragraph), paragraph, routedTo };
}

/** What the box and Waiting say an ask's state is. */
export type DeskAskStatus = "queued" | "working" | "answered" | "routed" | "stopped";

export const DESK_ASK_STATUS_LABEL: Record<DeskAskStatus, string> = {
  queued: "Queued",
  working: "Working",
  answered: "Answered",
  routed: "Routed",
  stopped: "Stopped",
};

export function deskAskStatus(ask: Pick<DeskAsk, "state">, routedTo: string | null): DeskAskStatus {
  if (ask.state === "done") return routedTo === null ? "answered" : "routed";
  return ask.state;
}

/**
 * Whether an answer still needs a look: done, not opened from Switchboard or
 * put away (`seen`), and neither the desk nor the thread it went to read since
 * it landed (`readSince`, which leaves out a pane you weren't looking at).
 */
export function answerUnread(
  ask: DeskAsk,
  routedTo: string | null,
  seen: Readonly<Record<string, number>>,
  readSince: (threadId: string, at: number) => boolean,
): boolean {
  if (ask.state !== "done" || ask.turn === null) return false;
  if (seen[ask.key] !== undefined) return false;
  if (readSince(ask.deskId, ask.turn.endAt)) return false;
  return routedTo === null || !readSince(routedTo, ask.turn.endAt);
}

/** The answers seen, by ask key, with when: dropping malformed ones and any older than the window. */
export function parseAnswerSeen(raw: string | null, now: number): Record<string, number> {
  let value: unknown;
  try {
    value = raw === null ? {} : JSON.parse(raw);
  } catch {
    return {};
  }
  const fields = record(value);
  if (fields === null || Array.isArray(value)) return {};
  const out: Record<string, number> = {};
  for (const [key, at] of Object.entries(fields)) {
    if (typeof at === "number" && Number.isFinite(at) && now - at <= DESK_ASK_WINDOW_MS) out[key] = at;
  }
  return out;
}

/**
 * How an ask reads in a row: its first line, a quoted reply without its `>`,
 * and a bare link as the site it's on ("example.com link"), since most asks
 * are a pasted link and the answer says what it was.
 */
export function askLabel(text: string): string {
  const line = text
    .split("\n")
    .map((part) => part.replace(/^\s*>\s?/, "").trim())
    .find((part) => part.length > 0);
  if (line === undefined) return "A file";
  const link = /^https?:\/\/([^/\s?#]+)\S*$/i.exec(line);
  if (link === null) return line;
  return `${link[1].replace(/^(?:www|app)\./i, "")} link`;
}

/** How far a read or open may be stamped before an answer's turn ended and still count. */
export const READ_SLACK_MS = 5_000;

/** What the read rule needs to know about a thread. */
export interface ReadFacts {
  /** The attention time saved when it was last opened from Switchboard (the seen map). */
  seenAt: number | undefined;
  /** bb's own read time and unread flag. */
  lastReadAt: number | null;
  isUnread: boolean;
  /** It finished in a pane you weren't looking at, so bb's read mark wasn't you. */
  finishedInPane: boolean;
}

/**
 * Whether a thread was read after an answer in it landed at `at`: opened from
 * Switchboard with that answer in, or read in bb since. A read a few seconds
 * before `at` counts only while the thread has nothing newer unread, since
 * that's a read of this answer as it landed; a later turn coming in doesn't
 * undo a read that was after this answer. bb's mark on a thread that finished
 * in a pane you weren't looking at isn't a read.
 */
export function readAfter(facts: ReadFacts | undefined, at: number): boolean {
  if (facts === undefined) return false;
  const since = at - READ_SLACK_MS;
  if (facts.seenAt !== undefined && facts.seenAt >= since) return true;
  if (facts.finishedInPane || facts.lastReadAt === null) return false;
  return facts.lastReadAt >= at || (facts.lastReadAt >= since && !facts.isUnread);
}

/**
 * bb's unread flag for a thread that isn't in the sidebar's list (an archived
 * desk, say), which `threads.get` returns without one: something's happened
 * since it was last read.
 */
export function unreadFrom(lastReadAt: number | null, latestAttentionAt: number | null): boolean {
  return latestAttentionAt !== null && (lastReadAt === null || latestAttentionAt > lastReadAt);
}
