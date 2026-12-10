/**
 * Opening a desk answer shows the ask and the desk's reply in the slide,
 * rather than wherever the chat happens to be scrolled.
 *
 * bb's chat scrolls to a message when the page's location state names one,
 * in `searchMessageSeq` and `searchThreadId`, which bb's timeline reads (the
 * names suggest its search sets them). `navigate.toThread(id, { messageSeq })`,
 * in SDK 0.6.252 but not the 0.6.104 this builds against, scrolls in place
 * only when the route or the caller's thread pane already shows the thread.
 * From this page it goes to the thread's own page, out of Switchboard. So the
 * page's history entry gets those two fields, under a new key so a second
 * click counts as new, and a popstate tells bb's router to read them. The
 * address doesn't change.
 *
 * These are the pure parts; the app does the replaceState and the popstate.
 */

/** A message to show: the thread's chat, and the event that logged it. */
export interface RevealTarget {
  threadId: string;
  seq: number;
}

type HistoryRecord = Record<string, unknown>;

function isRecord(value: unknown): value is HistoryRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The history state with `target` added for bb's chat to scroll to. */
export function withReveal(state: unknown, target: RevealTarget, key: string): HistoryRecord {
  const base = isRecord(state) ? state : {};
  const usr = isRecord(base.usr) ? base.usr : {};
  return { ...base, key, usr: { ...usr, searchMessageSeq: target.seq, searchThreadId: target.threadId } };
}

/** The history state without a reveal, or null when it doesn't carry one. */
export function withoutReveal(state: unknown, key: string): HistoryRecord | null {
  if (revealOf(state) === null || !isRecord(state) || !isRecord(state.usr)) return null;
  const { searchMessageSeq: _seq, searchThreadId: _thread, ...usr } = state.usr;
  return { ...state, key, usr };
}

/** The message the history state asks bb's chat to show, if any. */
export function revealOf(state: unknown): RevealTarget | null {
  if (!isRecord(state) || !isRecord(state.usr)) return null;
  const { searchMessageSeq: seq, searchThreadId: threadId } = state.usr;
  if (typeof seq !== "number" || typeof threadId !== "string") return null;
  return { threadId, seq };
}

/** Whether two reveals name the same message. */
export function sameReveal(a: RevealTarget | null, b: RevealTarget | null): boolean {
  return a !== null && b !== null && a.threadId === b.threadId && a.seq === b.seq;
}
