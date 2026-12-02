/**
 * The chat Orbit opens beside the map: which thread it shows, and the way
 * back from a thread link followed inside it.
 *
 * A click on the map, in Now or in Feed opens that thread's chat on its own.
 * A thread link clicked inside the chat opens that thread in its place and
 * remembers where you came from, so Back returns there one step at a time.
 * Only you change it: nothing an agent does opens, swaps or closes the chat.
 *
 * Pure, so it can be tested without bb.
 */
import { followTrail } from "./links.ts";

/** The chat that's open: its thread, and the threads you followed links from, oldest first. */
export interface OpenChat {
  id: string;
  trail: readonly string[];
}

/** A thread picked on the map or in a list: its chat, with no way back but closing. */
export function pick(id: string): OpenChat {
  return { id, trail: [] };
}

/** A thread link followed inside the open chat. Following a link to the open thread changes nothing. */
export function follow(chat: OpenChat | null, id: string): OpenChat {
  if (chat === null) return pick(id);
  if (chat.id === id) return chat;
  return { id, trail: followTrail(chat.trail, chat.id, id) };
}

/** One step back: the chat you followed a link from, or null (closed) when there's none. */
export function back(chat: OpenChat): OpenChat | null {
  const before = chat.trail.at(-1);
  if (before === undefined) return null;
  return { id: before, trail: chat.trail.slice(0, -1) };
}

/** A chat whose page went away this recently is put back when the page returns. */
export const RESTORE_MS = 5_000;

/**
 * What Orbit's pages leave for the next one: the chat last showing, when the
 * last page to go went, and how many pages are on screen now.
 */
export interface ChatMemory {
  chat: OpenChat | null;
  at: number;
  pages: number;
}

/**
 * The chat a new page opens with. bb rebuilds a plugin's page when its window
 * crosses bb's compact width, and the chat shouldn't close for that: the new
 * page takes the chat of a page that's still on screen (bb builds the new one
 * before it drops the old) or that went a moment ago. A page opened later
 * starts with the map alone.
 */
export function recall(memory: ChatMemory, now: number): OpenChat | null {
  if (memory.chat === null) return null;
  if (memory.pages > 0) return memory.chat;
  const age = now - memory.at;
  return age >= 0 && age <= RESTORE_MS ? memory.chat : null;
}

/**
 * Switchboard's event for a thread's chat opened outside it, fired on
 * `window` just before the thread is marked read, while it still has its
 * place in Switchboard's Waiting view. Switchboard then treats the thread as
 * one opened from Waiting, so an update you've read here and not answered is
 * held under its Still with you. The name and the detail's shape are
 * Switchboard's (`OPENED_ELSEWHERE_EVENT` and `openedElsewhere` in its
 * `src/waiting.ts`); `chat.test.ts` fails if they stop matching. Without
 * Switchboard nothing listens.
 */
export const OPENED_EVENT = "switchboard:thread-opened";

/** The event's detail for a thread. */
export function openedDetail(threadId: string): { threadId: string; source: "orbit" } {
  return { threadId, source: "orbit" };
}

/**
 * What a plain click on a thread does: its chat beside the map, or (with the
 * setting off, or Cmd or Ctrl held) what bb does with a thread.
 */
export type ClickTarget = "chat" | "pane" | "thread";

export function clickTarget(input: { modifier: boolean; chatInOrbit: boolean }): ClickTarget {
  if (input.modifier) return "pane";
  return input.chatInOrbit ? "chat" : "thread";
}
