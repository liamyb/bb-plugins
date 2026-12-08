/**
 * Whether a thread's latest reply asks you something, or only tells you
 * something.
 *
 * Waiting used to call every unread reply to your ask a Reply, so a busy
 * thread that wrote anything made every one of its rows in Today's asks say
 * "Reply", whether or not it needed you. This reads the reply itself, the last
 * agent message before the turn finished, and looks for the ways the
 * workspace's agents ask, anywhere in the reply, since an ask often sits in
 * the middle with a status paragraph or two after it:
 *
 * - a question: a Form, a Plan or a Decision, buttons with no action (the
 *   label is the answer), a closing paragraph with a question in it, or a
 *   question put to you anywhere ("Shall I…?", "Do you want…?"), or "let me
 *   know which…";
 * - a go-ahead: a Send (or Push, Post, Approve) button, or "say "…""
 *   ("say "send"", "say "OK" and I'll write it in");
 * - something for you to do: a sentence that starts by telling you to do
 *   it ("Run this in Terminal", "Sign in as…", "Approve the…"), or hands back
 *   to the agent once you have ("then tell me", "let me know when", "once
 *   you've…, I'll…", "I need you to");
 * - the "Still waiting on you from my last reply" line threads open with when
 *   something earlier is still owed, or a closing line that hands things to
 *   you ("Three things are still with you:", "It's your call.").
 *
 * A draft (a blockquote) is left out, since its questions and instructions
 * are for whoever it's going to, and so is anything in quotes, code or a
 * link. So is anything that only might need you ("If it still fails, reload
 * the window", "To undo it, run…", "Let me know if you'd like the PDF"), and
 * a report of what was done ("I ran…", "Sent on your "send""). Anything else
 * is an update.
 *
 * Pure, so it can be tested without bb.
 */

export type ReplyAsk = "question" | "go-ahead" | "action";

/**
 * An ask, with a key made from the words that made it one (the buttons, the
 * line or the sentence). Dismissing an ask remembers its key, so an agent that
 * repeats the same ask word for word in its next reply ("Still waiting on you:
 * the same thing") doesn't bring it back; a new ask does.
 */
export interface AskRead {
  kind: ReplyAsk;
  key: string;
  /**
   * Found only by a line saying something's still owed ("Still waiting on you
   * from my last reply: …", "Three things are still with you:"). Agents repeat
   * these turn after turn, reworded, so a dismissed one stays dismissed until
   * you send something in the thread, not just until its next turn.
   */
  repeat: boolean;
}

/** A short, stable key for some words: case, spacing and formatting don't count. */
export function askKey(words: string): string {
  const plain = words.toLowerCase().replace(/[*_`>#]/g, "").replace(/\s+/g, " ").trim();
  let hash = 5381;
  for (let index = 0; index < plain.length; index += 1) {
    hash = ((hash * 33) ^ plain.charCodeAt(index)) >>> 0;
  }
  return hash.toString(36);
}

/** The event types to read for a thread's latest reply. */
export const FINAL_EVENT_TYPES = ["item/completed", "turn/completed"] as const;

/** How many of those events to read, newest first. */
export const FINAL_EVENT_LIMIT = 40;

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : null;
}

/** Items a turn can have and still be upkeep, not a reply: a `/compact` has only these. */
const UPKEEP_ITEMS = new Set(["contextCompaction", "userMessage"]);

/**
 * The agent messages of the newest finished turn, oldest first, from a
 * `threads.events.list` response read newest first. A turn that's only upkeep
 * (a `/compact`, including the one `bb thread tell --compact-first` sends) is
 * passed over for the turn before it, since compacting a thread doesn't
 * answer what it asked. Null when the newest event isn't a finished turn (it's
 * still running) or no message is among the events read.
 */
export function turnMessages(rows: unknown): string[] | null {
  if (!Array.isArray(rows)) return null;
  const events = rows
    .map(record)
    .filter((row): row is Record<string, unknown> => row !== null)
    .map((row) => ({ row, seq: typeof row.seq === "string" ? Number(row.seq) : row.seq }))
    .filter((entry): entry is { row: Record<string, unknown>; seq: number } =>
      typeof entry.seq === "number" && Number.isFinite(entry.seq),
    )
    .sort((a, b) => b.seq - a.seq)
    .map((entry) => entry.row);
  let finished = false;
  let messages: string[] = [];
  let upkeepOnly = true;
  for (const row of events) {
    if (row.type === "turn/completed") {
      if (finished) {
        if (messages.length > 0) return messages.reverse();
        if (!upkeepOnly) return null;
      }
      finished = true;
      messages = [];
      upkeepOnly = true;
      continue;
    }
    if (!finished) return null;
    const item = record(record(row.data)?.item);
    if (row.type !== "item/completed" || item === null) continue;
    if (item.type === "agentMessage" && typeof item.text === "string") messages.push(item.text);
    else if (typeof item.type !== "string" || !UPKEEP_ITEMS.has(item.type)) upkeepOnly = false;
  }
  return messages.length > 0 ? messages.reverse() : null;
}

/** The last agent message of the newest finished turn (`turnMessages`), or null. */
export function finalMessage(rows: unknown): string | null {
  return turnMessages(rows)?.at(-1) ?? null;
}

const FENCE = /```([^\n`]*)\n([\s\S]*?)(?:```|$)/g;
const GO_LABEL = /^\s*(send|push|post|approve|go ahead)\b/i;
// "Say "send"", "When you're happy, say "OK" and I'll…", "until you say "send"": you're the
// one to say it. It has to start a sentence or a clause, or follow "you", so a report of
// what something else says ("the notes say "Finance"", "part weeks say "part"") doesn't count.
const SAY_GO =
  /(?:^\s*(?:[-*+]|\d+[.)])?\s*|[.!?,;:]\s+|:\*\*\s*|\byou(?:'ll|’ll| can| could)?\s+|\b(?:please|just|then|and|or|so)\s+)say\s+["“][^"”\n]{1,60}["”]/im;
// "Still waiting on you from my last reply: …". The front desk's own "Still
// waiting on you here:" isn't counted: its items show in Today's asks, and the
// desk opens nearly every reply with it while anything's open.
const STILL_WAITING = /still waiting on you from my last reply\b/i;
// A closing line handing things to you: "Three things are still with you:",
// "This one's waiting on you.", "It's your call." A colon or full stop has to
// follow, so a relay ("that thread is waiting on you for the draft") doesn't
// count, and "still with you" needs the colon of a list or an "is" ("The
// draft is still with you."), since it's also the name of Switchboard's group
// ("it moves to Still with you.").
const WITH_YOU =
  /\b(?:still with you\s*:|(?:is|are|['’]s)\s+still with you\s*[:.]|(?:waiting on you|over to you|your call|for you to (?:decide|choose|pick|approve|confirm))\s*[:.])/i;
// "Nothing there is waiting on you.", "That one's no longer waiting on you."
const NOT_WITH_YOU = /\b(?:nothing|no longer|not|isn't|isn’t|aren't|aren’t|no one|none|never)\b[^.!?:]*$/i;

/** Whether a paragraph hands something to you, not just says nothing's waiting. */
function handsToYou(paragraph: string): boolean {
  const match = WITH_YOU.exec(paragraph);
  if (match === null) return false;
  const before = paragraph.slice(0, match.index).split(/[.!?]\s/).at(-1) ?? "";
  return !NOT_WITH_YOU.test(before);
}

/** The first string literal at the start of `text`, and what follows it. */
function leadingString(text: string): { value: string; rest: string } | null {
  const match = /^\s*("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')/.exec(text);
  if (match === null) return null;
  return { value: match[1]!.slice(1, -1), rest: text.slice(match[0].length) };
}

/** The labels of the buttons in a ui block that have no action: each one is an answer. */
export function answerButtons(block: string): string[] {
  const labels: string[] = [];
  const pattern = /\bButton\s*\(/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(block)) !== null) {
    const label = leadingString(block.slice(match.index + match[0].length));
    if (label === null) continue;
    // `)` straight after the label, or only named arguments (variant:, icon:).
    if (/^\s*(\)|,\s*[A-Za-z_]\w*\s*:)/.test(label.rest)) labels.push(label.value);
  }
  return labels;
}

/** Prose with code, links, quoted words and drafts taken out, in paragraphs. */
export function proseParagraphs(text: string): string[] {
  const prose = text
    .replace(FENCE, "\n\n")
    .split("\n")
    .filter((line) => !/^\s*>/.test(line))
    .join("\n")
    .replace(/`[^`\n]*`/g, "`…`")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/https?:\/\/\S+/g, "");
  return prose
    .split(/\n\s*\n/)
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
}

function withoutQuotes(text: string): string {
  return text.replace(/"[^"\n]*"/g, "").replace(/“[^”\n]*”/g, "");
}

// A sentence that starts by telling you to do something only you can do. It
// has to start with a capital, so a fragment in a list ("They'll: - send the
// link") doesn't count, and the verb needs an object after it, so a label
// ("Install log:") doesn't either.
const YOUR_MOVE =
  /^(?:(?:please|then|now|just|so|first|next|and)[,\s]+)*(?:re-?run|run|paste|type|sign (?:in|back in|into)|log (?:in|back in|into)|restart|reload|reinstall|install|approve|forward|grant|authori[sz]e|accept|click|upload|pick|choose|decide|confirm|send)\s+(?:it|this|that|these|those|them|the|a|an|your|one|both|either|me|`|["“]|in\b|as\b|to\b)/i;
// A tip on how to look at something ("Click X to open it", "Reload the tab to
// see it"): it's there if you want it, nothing's waiting on it.
const JUST_A_TIP = /\bto (?:see|open|view|read|show|find|get to)\b/i;
// What only might need you: a condition, a purpose or a time first.
const CONTINGENT = /^(?:if|when|whenever|unless|should|in case|to|for|once|after|before|until|otherwise|or)\b/i;
// Handing back to the agent once you've done something.
const HAND_BACK =
  /\b(?:(?:then|and)\s+(?:tell me|let me know)\b|(?:tell me|let me know)\s+(?:when|once|after)\b|once you(?:'ve|’ve| have|'re|’re| are)\b[^.!?]*\b(?:I'll|I’ll|I will|I can|we can)\b|I(?:'ll|’ll| will)? need you to\b)/i;
// "Let me know which…": a question without a question mark.
const TELL_ME_WHICH = /\b(?:tell me|let me know)\s+(?:which|whether|what|how|who|where)\b/i;
// A question put to you, anywhere in the reply.
const TO_YOU =
  /\b(?:shall I|should I|do you|would you|could you|can you|will you|are you|have you|did you|want me to|you'd (?:like|prefer|rather)|you’d (?:like|prefer|rather)|OK to|okay to|happy for me to|is (?:that|it) OK)\b/i;

/** A sentence, and whether it's in a list. */
export interface Sentence {
  text: string;
  /** In a list: often the agent's own steps, under "I'll:" or "My side:". */
  listed: boolean;
}

/**
 * Sentences, with list markers, headings and bold labels taken off the front.
 * What follows a bold label starts with a capital.
 */
export function sentences(paragraphs: readonly string[]): Sentence[] {
  const out: Sentence[] = [];
  for (const paragraph of paragraphs) {
    for (const line of paragraph.split("\n")) {
      const marker = /^\s*(?:[-*+]|\d+[.)])\s+/.exec(line);
      const bare = line
        .slice(marker?.[0].length ?? 0)
        .replace(/^\s*#+\s*/, "")
        .trim();
      for (const part of bare.split(/(?<=[.!?])\s+/)) {
        const label = /^\*\*[^*]{1,80}\*\*\s*[:.\-–]?\s*/.exec(part);
        let text = part
          .slice(label?.[0].length ?? 0)
          .replace(/^[*_]+|[*_]+$/g, "")
          .trim();
        // After a label ("**To get it back:** run this"), it's a sentence of its own.
        if (label !== null) text = text.charAt(0).toUpperCase() + text.slice(1);
        if (text.length > 0) out.push({ text, listed: marker !== null });
      }
    }
  }
  return out;
}

/** What a reply asks of you, with its key, or null when it only tells you something. */
export function readAsk(text: string | null): AskRead | null {
  if (text === null || text.trim().length === 0) return null;
  const ask = (kind: ReplyAsk, words: string, repeat = false): AskRead => ({
    kind,
    key: askKey(`${kind}:${words}`),
    repeat,
  });
  const blocks: string[] = [];
  for (const match of text.matchAll(FENCE)) {
    if (/^\s*ui\b/.test(match[1] ?? "")) blocks.push(match[2] ?? "");
  }
  const buttons = blocks.flatMap(answerButtons);
  const paragraphs = proseParagraphs(text);
  const prose = paragraphs.join("\n\n");
  if (buttons.some((label) => GO_LABEL.test(label))) return ask("go-ahead", buttons.join("|"));
  // Keyed on its paragraph, not just "say "send"", which every draft has.
  const say = paragraphs.find((paragraph) => SAY_GO.test(paragraph));
  if (say !== undefined) return ask("go-ahead", say);
  if (buttons.length > 0) return ask("question", buttons.join("|"));
  const form = blocks.find((block) => /\b(Form|Plan|Decision)\s*\(/.test(block));
  if (form !== undefined) return ask("question", form);
  const waiting = paragraphs.find((paragraph) => STILL_WAITING.test(paragraph));
  if (waiting !== undefined) return ask("question", waiting, true);
  const handed = paragraphs.slice(-2).find(handsToYou);
  if (handed !== undefined) return ask("question", handed, true);
  const last = paragraphs.at(-1);
  if (last !== undefined && /\?(?=[\s)*_]|$)/.test(withoutQuotes(last))) return ask("question", last);
  const all = sentences(paragraphs).map((sentence) => ({ ...sentence, text: withoutQuotes(sentence.text) }));
  const put = all.find(({ text: t }) => /\?\s*$/.test(t) && TO_YOU.test(t));
  if (put !== undefined) return ask("question", put.text);
  const which = all.find(({ text: t }) => !CONTINGENT.test(t) && TELL_ME_WHICH.test(t));
  if (which !== undefined) return ask("question", which.text);
  // An instruction in a list is left out: a list of steps is usually the
  // agent's own ("Once that's in, I'll: 1. Re-run the step").
  const yourMove = ({ text: t, listed }: Sentence) =>
    !listed && /^[A-Z]/.test(t) && YOUR_MOVE.test(t) && !JUST_A_TIP.test(t);
  const todo = all.find((sentence) => !CONTINGENT.test(sentence.text) && (yourMove(sentence) || HAND_BACK.test(sentence.text)));
  if (todo !== undefined) return ask("action", todo.text);
  return null;
}

/** What a reply asks of you, or null when it only tells you something. */
export function replyAsk(text: string | null): ReplyAsk | null {
  return readAsk(text)?.kind ?? null;
}

/**
 * What a finished turn asks of you, from all its agent messages, oldest
 * first: the last one read as `readAsk` does, and failing that a "Still
 * waiting on you from my last reply" line in an earlier one, since agents open
 * a turn with it and then go on working before their final message.
 */
export function readTurnAsk(messages: readonly string[] | null): AskRead | null {
  if (messages === null || messages.length === 0) return null;
  const last = readAsk(messages.at(-1) ?? null);
  if (last !== null) return last;
  for (const message of messages.slice(0, -1)) {
    const waiting = proseParagraphs(message).find((paragraph) => STILL_WAITING.test(paragraph));
    if (waiting !== undefined) return { kind: "question", key: askKey(`question:${waiting}`), repeat: true };
  }
  return null;
}
