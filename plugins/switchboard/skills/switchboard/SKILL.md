---
name: switchboard
description: What the Switchboard bb plugin is, its settings, its Waiting view (with Still with you) and rail badge, its Ask the desk button (a box that sends the front desk a request without leaving your chat, and shows what the desk did with it) and the Desk answers group, its usage gauge, the side panel sliding out of the narrow window and its Open in browser button, thread links in the slide, its Commit button, and how its "open in a pane" relay works. Use when the user asks about Switchboard, sending the desk a request from Switchboard, the compact chat list, the small second bb window, the Waiting view, the count on its rail icon, Ask the desk, where the desk's answer to something sent from Ask the desk went, Desk answers or "Your last asks", the usage rings in its title bar, the window widening when the side panel opens, opening the side panel's tab in the browser (the globe button), thread links opening in the slide, committing from the slide or where bb's Commit button went, why a thread you've already read is still in Waiting under Still with you, or why a thread does or doesn't appear in it.
---

# Switchboard

Switchboard is a bb plugin page (rail icon, or Cmd+Shift+S) that lists the threads open in the
split panes of any bb window, with a state word each, and slides bb's own chat open in place
when a row is clicked. Its Waiting view lists every thread waiting on the user across all
sections, and the rail icon carries a count. It's sized for a small second bb window
(Cmd+Shift+N, about 500px wide) and works in the main window too. There is no CLI command.

## What's listed

- Threads open in a split pane of any bb window, until the pane closes. A window showing one
  thread with no split counts. Threads started from Switchboard's own New chat button stay
  listed until that window closes.
- With `showChildren` on (the default), threads spawned by a listed thread nest under it.
- Hidden helper threads (`visibility: "hidden"`) and archived threads never show.
- The view switch at the top picks Panes (the above), Waiting (below) or All (every active
  thread). It's a per-browser choice, kept in localStorage (`bb-plugin-switchboard:view`).

The state words are Needs you (pending interaction, `waiting-for-input` or `queued-failed`
indicator, or `error` status), Working (`active`, `starting`, `stopping`, a runtime status
of `provisioning` or `host-reconnecting`, or any running workflow, background agent or
background command in the thread's `activity` counts), Done (bb's unread flag, or it went from
working to idle while it wasn't the chat open in the slide) and Idle. Order is Needs you,
Working, Done, then the rest by most recent attention.

## The Waiting view

Rules are pure in `src/waiting.ts` (`buildWaiting`). Over every top-level, visible, active
thread:

- **Asking you:** `hasPendingInteraction`, a `waiting-for-input` or `queued-failed` indicator,
  `error` status or an `unread-error` indicator. Children appear only here, and only while
  waiting on the user (pending interaction, `waiting-for-input` or `queued-failed`), labelled
  "Under <parent>". Also an idle, top-level thread whose latest reply asks the user something,
  read or not (`src/asks.ts`, asking reason `reply-question`, `reply-go-ahead` or, since 0.2.13,
  `reply-action`, "Needs you to do something"): the last `agentMessage` item before the newest
  `turn/completed` (`threads.events.list`, types `item/completed` and `turn/completed`, 16
  events, read once per attention time by `askStore`; `asksWanted` says which threads). It
  stays in Asking you until the user sends something in the thread, which starts a new turn
  whose reply is judged afresh: reading it isn't answering it. Before 0.2.13 only unread
  replies were read, so a thread that finished with an ask while it was the open chat (bb
  marks it read at once, 132ms later on 4 Dec) was never unread and dropped out of Waiting.
  The whole reply is read, not just the end, because asks often sit mid-reply with status
  paragraphs after them. It asks when:
  - a ui block has a Form, Plan or Decision, or a Button with no action (a
    Send/Push/Post/Approve label makes it a go-ahead);
  - the prose says `say "…"` (go-ahead) where it's addressed to the user: starting a sentence
    or clause, after a bold label, or after "you", "or", "and", "then", "please" ("until you
    say "send"", "or say "send" and I'll post it"), not a report of what something else says
    ("the notes say "…"", "It'll say "…""); "Still waiting on you from my last reply"; or the
    closing two paragraphs hand things over ("still with you:", "your call.");
  - the last paragraph has a question, or any sentence is a question put to the user ("Shall
    I…?", "Do you want…?", "Could you…?"), or "tell me/let me know which/whether/what…";
  - something for the user to do (`reply-action`): a prose sentence that starts with an
    instruction verb and an object ("Run this in Terminal", "Please sign in", "Paste the…"; a
    bold label in front is skipped, so "**To get it back:** run this" counts), or a hand-back
    anywhere ("then tell me", "let me know when/once", "once you've…, I'll…", "I need you
    to").
  Left out: drafts (blockquotes), quoted text, code and links; sentences that only might need
  the user (starting If, When, To, Once, After, Before and so on: "If it still fails, reload
  the window", "To undo it, run…"); "let me know if you'd like…"; tips ("Click X to open
  it"); and instruction verbs in list items, which are usually the agent's own steps ("I'll:
  1. Re-run the step"). Checked against 1,467 real replies on 4 Dec: 32 asks 0.2.12 missed,
  each a real ask on reading, and nine of its false asks gone (reports of what something says,
  "nothing is waiting on you"). No message within reach: an Update.
  From the 4 Dec review (an independent read of the whole Waiting process):
  - The reply read is `turnMessages` (40 events): every agent message of the newest finished
    turn, passing over a turn that's only upkeep (a `/compact`, including `bb thread tell
    --compact-first`'s, has just a `contextCompaction` item), so compacting a thread doesn't
    wipe its ask. `readTurnAsk` reads the last message, and failing that a "Still waiting on
    you from my last reply" line in an earlier one, since agents open a turn with it and then
    work before their final message.
  - Hand-overs ("waiting on you.", "still with you:") don't count after a negation ("Nothing
    there is waiting on you", "no longer"), and "still with you" needs a colon or an "is"
    ("The draft is still with you."), since "it moves to Still with you." names the group.
  - The front desk's own "Still waiting on you here:" doesn't count: its items show in Today's
    asks, and it opens nearly every desk reply.
  - An idle thread that's busy only with background work (a workflow, agent or command after
    the turn finished, `isTurnRunning` false) still shows its ask in Asking you, not Working.
  - `askStore` keeps the attention time each reply was read at, and `useWaiting` only uses a
    reading that matches the thread's current one, so a new turn's stale ask doesn't flash
    amber while it's re-read; a failed read is retried after 10s.
- **Working:** busy, by the same rule as the Panes view.
- **Desk answers (0.2.15; opening at the exchange 0.2.16):** not from `buildWaiting`. Each ask sent from the Ask the desk box
  that the desk has finished and the user hasn't seen, from `useDeskAnswers` (see "Desk
  answers" below). Rendered after Asking you, `data-group="answer"`, ↩ for answered and → for
  routed.
- **Updates (group `reply`, formerly Replies) / FYI:** not busy, unread, and asking nothing. Unread is bb's `isUnread`, `latestAttentionAt` after
  `lastReadAt`, or the thread being in the server's `finishedThreadIds` (it finished in a pane
  while that pane, or its window, wasn't focused; each window's overlay works this out with
  `stepPanes` and adds it to its `reportPanes` call). A thread opened from Switchboard is marked
  read (`threads.markRead`) and its attention time saved in localStorage
  (`bb-plugin-switchboard:seen`), which overrides the pane flag until it finishes again.
- **Reply or FYI** is decided from `threads.events.list` (types `client/turn/requested` and
  `turn/completed`, newest first, 24 events), cut into turns. The turns that completed after
  `lastReadAt` (or, with none, the newest completed turn) are checked: any request with
  `initiator: "user"`, `initiator: "system"` (a child's completed notice) or from a thread
  working for the user makes it a Reply. Only automations (input starting `[bb automation`) and
  threads not working for the user make it FYI. A sender that isn't an active thread is looked
  up with `threads.get` for its section; until then the row counts as a Reply.
- **Working for the user (`chainCheck`):** the sender is in a `relaySections` section, or the
  sender's turn that sent the hand-off was the user's by the same rule, followed back up to
  `CHAIN_DEPTH` (3) threads. The sender's turn is its newest turn that started by the time the
  request reached the recipient (`turnAt`, matched on start because a message can wait behind a
  compact or a busy recipient). Senders' turns are read into `chainStore` (`chainWanted` says
  which, and how recent a read each needs). A thread the desk spawns has its first turn recorded
  as `initiator: "user"`, which is what makes its hand-offs count. Until a sender's turns are
  read, or when they don't reach back that far, the row counts as a Reply.
- **Maintenance turns** don't count either way: input `/compact` (also how
  `bb thread tell --compact-first` arrives, as the user's) and `initiator: "system"` with no
  `systemMessageSubject` and input "Please continue." (bb's retry after a usage limit). A
  retry's output, unread on its own, is judged by the turn before it.

- **Still with you (`held`):** a thread opened from Switchboard while it was a Reply, or in
  Asking you for a failed turn or a queued message that didn't send (`holdsOnOpen`; a question
  isn't held, since it stays in Asking you until answered, and FYI and Working aren't). The hold
  is when it was opened, kept in localStorage (`bb-plugin-switchboard:still-with-you`, thread id
  to time), so every window shares it. It shows only when the thread isn't asking, busy or
  unread (those groups win), and not while it's the open chat that was opened from Replies (it
  keeps that place until the slide closes). `releasedHolds` lets it go when a turn has a request
  from the user at or after the hold (`youAt` on the turn segment, so a message steered into a
  running turn counts; a `/compact` doesn't), or the thread is archived, or missing once bb's
  list has loaded. Held threads' turns are read even when idle and read (`turnsWanted`), so a
  reply sent from another window or the phone still clears it. The row's × removes the hold.
  Not in the rail badge. Off with `stillWithYou`.
- **Opened elsewhere (0.2.12):** another plugin's page can show a thread's chat too (Orbit 0.2.1
  opens one beside its map), and a thread opened there is treated as one opened from Waiting.
  That plugin fires `switchboard:thread-opened` on `window` (`OPENED_ELSEWHERE_EVENT`, detail
  `{ threadId }`, read by `openedElsewhere`) just before it marks the thread read, while the row
  still has its group. `useOpenedElsewhere`, run under the overlay so it works in every window
  whether or not the page is showing, holds the thread by `holdsOnOpen` on its current group
  (when `stillWithYou` is on) and marks it seen, as `readThread` does; it doesn't call
  `markRead`, which is the other plugin's job. It acts only when `opensAsYours` passes: a
  pointerdown, keydown or focus in that window within 1.5s (`inputState.lastAt`), so nothing an
  agent does can hold a thread or take one out of Updates. With the debug log on, each one logs
  `opened elsewhere` with the thread, its group and whether it was held.
- **The × on Updates and FYI rows** (18 Nov) marks the thread read without opening it: the seen
  map at its attention time, and bb's read state when it's unread there. It doesn't hold it, and
  it drops the open chat's kept place, so the row goes until the thread next finishes a turn.
- **The × on Asking you rows** (0.2.13, Liam's ask on 4 Dec after a 7-day-old ask he'd dealt
  with elsewhere wouldn't go): every Asking you row but bb's own pending question (`canDismiss`
  in `src/waiting.ts`; that one stops the thread, so hiding it would leave the thread stuck out
  of sight). It does what the Updates × does, and also saves a `Dismissal` in localStorage
  `bb-plugin-switchboard:dismissed-asks`: the row's attention time and, for a reply ask, the
  ask's key (`readAsk` in `src/asks.ts`, a hash of the words that made it an ask: the buttons,
  the line or the sentence). `stillDismissed` keeps it away until the attention time moves on
  and the new reply asks something with a different key, so a stale "Still waiting on you…"
  line repeated turn after turn stays away. A failed turn or a message that didn't send has no
  key and comes back on the next turn. Entries for threads no longer active are dropped on the
  next dismiss. Working rows have no ×. A still-owed line (`AskRead.repeat`: found by "Still
  waiting on you from my last reply" or a closing hand-over) is dismissed `untilReply`: away
  until you send something in the thread (`repliedSince` on its turns, which `turnsWanted`
  keeps reading), because agents reword these each turn and a key wouldn't match (the review
  found one thread repeating an ask over four turns in three wordings). That holds back only
  still-owed lines: a later turn's new ask (not `repeat`, a different key) still shows (0.2.14;
  before, an owed line put away at 10:14 on 8 Dec hid a new email draft waiting for "send"
  until Liam typed in the thread). × on that new ask carries `untilReply` forward
  (`nextDismissal`) while you haven't replied since, so the owed line stays away too. A
  `say "…"` ask is keyed on its paragraph, not the bare phrase, which every draft shares.
- **Put away** (0.2.14, Liam's ask on 8 Dec for an undismiss): every × saves a `PutAway`
  (localStorage `bb-plugin-switchboard:put-away`, newest first, one a thread, at most 20): the
  group, when, the row's attention time, and what × changed (the thread's `Dismissal`, seen time
  and hold before it, and whether it marked the thread read). The folded Put away list under the
  groups (`PutAwayList`, open state in `put-away-open`) shows `offeredPutAway`: active threads
  not back in Waiting whose attention hasn't moved since, or that a dismissal still hides
  (`waitingAndHidden` returns `hidden` beside the rows: an ask kept out by `stillDismissed`,
  so an ask repeated word for word or a reworded still-owed line stays offered after a new
  turn). A hidden ask with no entry (dismissed before Put away) is offered from its dismissal.
  ↩ on the same turn (`sameTurnAs`) puts each store back as it was (`withEntry`) and calls
  `threads.markUnread` if × marked it read; after a new turn, or for an entry made from a
  dismissal, it only clears the dismissal, since putting an earlier one back could hide the
  ask again. Rows from an earlier day show the day, not the time.
- **Kept place:** the group each chat on the slide's trail was opened from is kept per thread
  (`opened`, saved in `pageState.opened`), so ← back to a chat, or a remount when the side
  panel slides out, gives it its place again; cleared when the slide closes. Before 0.2.13 one
  `opened` value was lost on ← and on remount, and the chat dropped to Still with you or out of
  the list while still open. Not yet seen live (the headless test couldn't follow a chip).
- **The slide as a pane:** the page sets `slideStore` to the slide's thread, and the overlay in
  the same window steps it like a pane (`stepPanes`, sessionStorage
  `bb-plugin-switchboard:slide-memory`), in view whenever the window has focus, and adds any
  that finished unwatched to `finishedThreadIds`. Untested live: it needs a thread to finish in
  the slide of an unfocused window.
- **Counts:** the count beside Waiting leaves out the open chat's row once it's read only when
  it's an Update or FYI kept in place for being open (`countedRows`). Before 0.2.13 it left out
  any read open chat, so with a read ask open it showed one fewer than Asking you listed.
  Since 0.2.15 it adds the unread desk answers, and leaves out the desk's own Updates or FYI
  row while the desk's latest finished turn answered a box ask (`latestTurnAnswersAsk`,
  `withoutRepeatedDesk`), since Desk answers already lists it.

Today's asks: headed by today's front desk thread (below) with its status, then
`<askLedgerFolder>/<YYYY-MM-DD>.jsonl` (local date), read with `files.read` every 60 seconds
while the Waiting view shows. Relative folders resolve against the path of the
`newChatEnvironmentId` environment. `parseLedger` follows the desk's ledger rules
(`automation/front-desk/PROMPT.md`, "Ledger"): a `{"ask","closed"}` line closes every earlier
open ask with the same words (case and spacing ignored) and isn't a row of its own; a line
repeating an open ask to the same thread is dropped (the desk sometimes logs one twice); `waiting`
is kept only on `"how":"answered here"` lines (the waiting guard writes its own note on owner
lines). `ledgerStatus`: Closed for a closed ask (faded, `data-closed`), Asking you for an open
`waiting` one, else the thread's Waiting group, Asking you when one of its children is (a
hub's helper with a pending question), else Read (active) or Archived. Before 0.2.13 a
closed line showed as a second row with no status. `newestPerThread` marks each thread's newest
open ask; older asks to the same thread show its state faded (`data-repeat`). The times are the
desk's own; on 4 Dec they ran up to an hour ahead of the clock (passed to the bb tooling hub).

## Ask the desk and the usage gauge

Today's desk is `findDesk` in `src/waiting.ts`: the pinned, visible, top-level, active thread in
the `frontDesk` section with the latest `pinnedAt`, or with none pinned the newest by
`createdAt`. Ask the desk opens `AskDeskPopup` (pure parts in `src/ask.ts`): a compose card
under the button. Enter sends the text and any attachments to the desk with
`sdk.threads.send({ threadId, input, mode: "queue-if-active", originPluginId: "switchboard" })`
(`POST /api/v1/threads/<id>/send`), so an idle desk starts a turn and a busy one queues it.
The desk is resolved when you send. Since 0.2.15 there's no toast: the card stays open with
the draft cleared and focused, and the send is saved to `sentAskStore` for "Your last asks"
(below). Pasted, dropped or picked files go up
first with `sdk.projects.attachments.upload` to the desk's project
(`POST /api/v1/projects/<id>/attachments`) and are sent as `localImage` or `localFile` parts;
Send waits until every upload has finished, and a failed one has to be removed. Escape or a
click outside closes the card and keeps the draft in page state (not across a reload). "Open
the desk" in the card opens the desk thread in the slide (marking it read), the button's old
behaviour. The + beside the button is New chat. With no desk, the main button is New chat.

## Desk answers (0.2.15)

Liam's ask on 8 Dec, via the front desk: he uses Ask the desk a lot, moves on, and never sees
the answer. A thread per ask was turned down; he agreed to these two instead. Pure rules in
`src/deskanswers.ts`, wiring in `useDeskAnswers`.

- **The marker.** The box sends with `originPluginId: DESK_ASK_ORIGIN` (`"switchboard"`), which
  bb records on the desk's `client/turn/requested` event (`data.originPluginId`). A queued
  message keeps it once drained. A retry (`retryOfRequestId`) has none, so it inherits its
  original's.
- **Sent asks.** `sentAskStore` keeps `{deskId, at, text, delivery}` in localStorage
  (`bb-plugin-switchboard:desk-asks`, 48 hours, at most 20), shared by every window, so a send
  shows as Queued or Working before the desk's events have it.
- **The desk's log.** `deskLogStore` reads `threads.events.list` for `client/turn/requested`,
  `turn/input/accepted` and `turn/completed` (100 a page, newest first, up to 4 pages back to
  the oldest sent ask) for today's desk (`findDesk`) and any desk a sent ask went to, keyed on
  the thread's status, attention and update times, plus a 20-second tick while an ask is
  queued or working. `parseDeskLog` pairs requests with turns (steered input joins the open
  turn via `turn/input/accepted`'s `clientRequestId`). `deskAsks` matches sent asks to marked
  requests by text (one drained request can absorb several sent asks), else by time within 10
  minutes, and gives each ask `queued`, `working`, `done` or `stopped`.
- **The answer.** `deskReplyStore` reads `item/completed` from the turn's start to its end
  (oldest first) for the box's five asks and any unread one. `collectReply` keeps the
  `agentMessage` text and the hand-offs from `commandExecution` items: `bb thread tell
  <thr_…>`, or `bb thread spawn` with the new id in its output (`--help` and failed commands
  don't count). `deskAnswer` gives the one line: code blocks, preamble paragraphs ("Still
  waiting on you…", "Done:"), tables and lists skipped, a lead-in cut at its list, markdown
  turned to plain text, the first sentence, 220 characters at most. `routedTo` is the first
  thread the reply names (an `@thread:` link or a `Threads([...])` card) that's also a
  hand-off, else the first hand-off. A Threads card on its own isn't a route.
- **Status.** `deskAskStatus`: Queued, Working, Answered, Routed or Stopped (a cancelled or
  failed turn).
- **Unread.** `answerUnread`: an answered or routed ask stays in Waiting until it's in the
  seen map (`bb-plugin-switchboard:desk-answers-seen`, set by opening it from Switchboard or
  ×), or the desk or the thread it was routed to has been read since the turn ended
  (`readAfter`): the seen-store time at or after the turn's end (less 5s), or bb's `lastReadAt`
  after it (or up to 5s before it while nothing newer is unread), unless the thread finished in
  an unfocused pane. A later desk turn doesn't bring a read answer back. Seeing it in the box
  doesn't count, on purpose. A desk or routed thread the sidebar doesn't list (yesterday's
  desk, archived by the 06:00 run) is read once through `threads.get` into `senderStore`, its
  `isUnread` from `unreadFrom` (`latestAttentionAt` after `lastReadAt`). Before 0.2.16 such a
  thread counted as never read, so yesterday's read answers came back after the archive.
- **Opening (0.2.16).** A Desk answers row or a box ask opens the desk (`answerTarget`), routed
  or not, through `openFromWaiting`, marks the answer seen, and scrolls the desk's chat to the
  ask. Liam's ask on 10 Dec: the click should land on the exchange, not the end of the chat.
  `DeskAsk.seq` is the ask's `client/turn/requested` seq (null for a sent ask the log doesn't
  have yet, which opens the desk as before). `src/reveal.ts` puts `usr.searchMessageSeq` and
  `usr.searchThreadId` on the page's history entry under a new `key` and the app dispatches a
  popstate, so bb's timeline reads them (the names suggest bb's search sets them); the address
  doesn't change. `navigate.toThread(id, { messageSeq })`, in SDK 0.6.252 but not 0.6.104,
  scrolls in place only when the route or the caller's thread pane already shows the thread,
  so from Switchboard's page it would navigate away. The reveal waits
  until the slide shows the desk and its chat is drawn (`chatHeld` false), and is taken off
  (`clearReveal`) once the slide closes or moves to another chat, so opening the desk later
  doesn't jump back. History state survives a reload, so one left on the entry is picked up on
  mount and cleared the same way. Before 0.2.16 a routed ask opened the routed thread. The row
  keeps its place while the desk is the slide's chat (`keptAnswer`).
- **The slide's title.** bb's `ThreadTitle` is blank for a thread the sidebar doesn't list, so
  `UnlistedThreadTitle` shows `senderStore`'s title instead ("Front desk, 9 Dec").
- **The box.** "Your last asks" (`.sb-deskpop-asks`) lists the newest five, each a button
  with the time, `askLabel` (the first line, a quote mark dropped, a lone URL shown as "<host>
  link"), the status and the answer or route underneath; unread ones are bold.
- **The badge.** `badgeFor(tally(rows), answers)` adds unread answers to the count and "N desk
  answers" to the label.

The gauge is the nav panel's `headerContent` (right of the title bar), from
`sdk.system.usageLimits()` (`GET /api/v1/system/usage-limits`): the `five-hour` and `weekly`
windows without a `model`, for `claude-code` if its status is `ok`, else the first provider
that is. Rules in `src/usage.ts`; read every 60 seconds while visible. Hovering shows a card
(`.sb-usage-card`, appended to `document.body` so the title row doesn't clip it) with
`resetLine` for each window: "Session 62% used" over "Resets at 17:00 (in 2h 10m)", local time.
It replaced a native `title` tooltip, which waits about a second and on macOS doesn't show
while the window isn't the active one (Liam couldn't find the reset times, 10 Nov). The gauge
is also `app-region: no-drag`, a safeguard: replaying bb's drag areas over a faked Mac window
found the gauge already cut out of the title bar's drag strip.

The rail badge (`experimental_useBadge` on the nav panel) is Asking you plus unread desk
answers plus Updates, tone
`warning` while anything is asking, computed in every window. Setting `railBadge` turns it off.

## Thread links and the slide-out panel

Rules pure in `src/slideout.ts`; the glue is `useSlideOut`, `useStayedFile` and the slide's
click listener in `app.tsx`.

- **Thread links:** a capture-phase click listener on `.sb-slide-body` catches a plain left
  click on an `a[href]` whose path has `/threads/thr_…` (`threadIdFromHref`), prevents bb's
  navigation and opens that thread in the slide, read like one opened from Waiting. The chat it
  came from goes on a trail (`followTrail`); ← steps back along it ("Back to <title>"), then
  closes the slide. Escape and opening a row clear the trail. Modifier clicks are left to bb.
  Setting `threadLinksInSlide`.
- **Workspace file links:** bb's plugin ThreadChat (`PluginThreadChat` in bb's web bundle) only
  passes the timeline an `onOpenLocalFileLink` when it's rendered inside a thread view's
  navigation context, for a chat on the same environment, and the SDK's `ThreadChat` takes no
  file-opener prop. So on Switchboard's page bb's markdown link (`linkRouting.localFile`) had no
  opener and the browser followed the raw href against `/plugins/switchboard/...` ("This plugin
  panel is not available"). The same capture listener now catches a plain left click on a link
  that `workspaceFileFromHref` places in the chat thread's workspace (relative, absolute under
  `environment.path`, or `file://` under it) and opens it with `experimental_openFilePreview`
  (`openLinkedFile`), selecting the tab in the compact layout so the panel slides out. Not behind
  `threadLinksInSlide`. Thread-storage paths aren't handled and are left to bb.
- **Threads card rows:** bb's Threads card (`section[aria-label="Threads"]`, the `Threads()`
  status card in agents' replies) draws each row as a `<button>` titled `Open “<thread title>”`,
  with no link and no thread id in the DOM, so the same listener also catches that button
  (`CARD_ROW_SELECTOR`). `cardRowTitle` reads the title and `threadIdForTitle` finds the one
  thread with it; when two threads share a title, `cardRowThread` falls back to the row's React
  props (a `thread` prop a level or two up, not bb's API), and with neither the click is left to
  bb. The row's "Show the whole message" button isn't matched, so it still expands the preview.
- **Open in browser** (0.2.11, Liam's ask on 26 Nov): a globe button at the front of the group of
  buttons on the right of the side panel's tab row (`aside
  [data-testid="thread-secondary-panel-top-chrome"]`, its last child; the first is the
  `role="toolbar"` of tabs). `OpenInBrowserButton` reads the open tab from `usePanelTabs()`;
  `browserTarget` in `src/browser.ts` turns it into an address: a `browser` tab's http(s) URL, or
  for a file tab (and a viewer plugin's tab with `params.path`/`source`, such as the PDF
  viewer's) bb's own file route, `/api/v1/environments/<env>/files/<path>` or
  `/api/v1/threads/<thread>/thread-storage/files/<path>`, made absolute against the page's
  address. A terminal, new tab, info tab or host file gets no button. The button is portalled
  (`react-dom`'s `createPortal`, which bb's build shims to the host's React) into a `span` with
  `data-sb-open-in-browser`, placed again every 700ms if bb redraws the row, and only in the
  panel whose pressed tab pill's title matches the SDK's open tab, so another pane's panel never
  gets it. It copies the class of bb's own button beside it, so it takes bb's and the theme's
  look, and has `-webkit-app-region: no-drag` (`.sb-open-browser`), since that row drags the
  window in the Mac app. A click calls `window.open(url, "_blank", "noopener,noreferrer")`:
  bb's Mac app's `setWindowOpenHandler` sends http(s) to `openExternalUrl` (the default
  browser) and denies the window; a browser opens a tab. The SDK's `openUrl` wasn't used, as it
  follows bb's in-app browser setting (`bb.openLinksInAppBrowser`, on by default) and would open
  the page inside bb. bb's file route serves Markdown as `text/markdown` with `nosniff`, which
  Chrome shows as plain text; hovering the button says so ("PLAN.md, as plain text"), in
  Switchboard's own hover card, as native tooltips don't show in the Mac app.
- **Commit:** bb 0.48.0 hid its own Commit button by default (the Git plugin's
  `showCommitButton`, `bb plugin config bb--git set showCommitButton true`) and made it a
  `placement: "header"` thread action, which bb shows only in the open thread's header (folded
  into the header's thread menu at compact width) and never in other menus, so it's in neither
  the slide (bb's chat without the header) nor Switchboard's row menus. `CommitButton` in
  `app.tsx` puts one in `.sb-slide-header`: the server's `checkoutChanges` RPC reads
  `git --no-optional-locks status --porcelain=v1 -z --branch --untracked-files=all` in the
  environment's path (`bb.sdk.environments.get`), parsed by `parseStatus` in `src/commit.ts`,
  shared for 2s across windows; the button shows while the count is above 0, a click opens a
  confirm listing up to 8 paths, and Commit calls `sdk.environments.commit({ environmentId })`
  (POST `/api/v1/environments/<id>/actions` `{action: "commit"}`), the same call as bb's button:
  `git add -A`, "No changes to commit" when there's nothing, then `git commit --no-verify` with
  bb's message. Not tied to bb's `showCommitButton`. Setting `commitButton`.
- **Slide-out:** when the page's panel opens (`experimental_usePanelTabs().open`) in bb's compact
  layout (under 768px), `growForPanel` adds `CHROME_CSS` (above 768px, while a `.sb-page` is on
  screen: hides `[data-sidebar=gap]`, `[data-sidebar=panel]`, the sidebar trigger overlay and any
  sidebar button (the Mac app draws one in the title row, over Switchboard's title), and
  every child of a non-panel-group `[data-split-resize-grid-root]` that doesn't hold `.sb-page`,
  with the one that does set to `flex: 1`), calls `window.resizeTo` (Electron honours it; bb's
  main process has no `content-bounds-updated` handler) to twice the column (`firstGrowWidth`),
  reopens the panel docked (the compact panel doesn't carry over: `selectTab(key)`, else bb's
  visible "Show right panel" button once bb's open flag has dropped), then corrects the width so
  the column is what it was (`correctedWidth`). bb's "Maximize pane" isn't used: it hides the
  side panel too. Once widened, `closeOtherPanes` closes every other split pane in the window
  with its own Close button (Liam's call, 4 Nov): bb mounts all of a window's panes above 768px,
  and four long chats hidden there made the widen take 3.4s in the Mac app. If the panel won't dock, the window goes back. Phase is in
  `slideOut` (idle, growing, out, shrinking) and sessionStorage `bb-plugin-switchboard:slide-out`.
  Closing the panel while out shrinks the window back (`shrinkForPanel`) unless its width moved
  more than 8px (resized by hand); the CSS goes when the phase is idle again. Crossing 768px makes bb rebuild the page, so the slide-out
  works through module-level `slideLive` refs, and a page mounted within 4s of a change restores
  the slide's chat and trail. Setting `slideOutPanel`.
- **The panel shows the chat's documents** (`src/panelfiles.ts`, `usePanelFollowsSlide`,
  `syncPanelContents`): document tabs are file previews and file openers' plugin tabs whose
  params carry `{path, source}` (`documentTab`; bb opens PDFs in the `pdf-preview` plugin's tab).
  A chat's documents are its thread's own in bb (`threadPanelFiles` over localStorage
  `bb.thread.fixedPanelTabsState-<thread>-1`, secondary.tabs `workspace-file-preview`,
  `thread-storage-file-preview` and `plugin-panel` with `paramsJson`) plus the ones filed under it
  here: a tab is filed under the chat in the slide when it appeared, or the agent's thread for an
  agent's file shown from the bar (`panelState.agent`); tabs seen within 1.5s of Switchboard first looking belong to
  no chat. Memory is in sessionStorage `bb-plugin-switchboard:panel-files`. Open or closed is
  yours: with the panel open, a move to another chat closes other chats' documents and opens
  this chat's, closing the panel when nothing's left; with it
  closed, nothing happens; `growForPanel` syncs first, so opening the panel shows the chat's
  documents. The list moves nothing. Nothing an agent does moves it either (Liam, 10 Nov).
- **Agent files:** after a stay (below), `useStayedFile` reads localStorage
  `bb.thread.recentItems-<thread>-1` for a file opened in the last 10s, only so the bar can name
  it: nothing an agent does changes what's on screen (Liam's rule, 10 Nov 2026, after another
  thread's `bb thread open` slid the panel out over the chat he was reading). The bar's Show (`showStayed`) opens the thread in the slide, waits until it's the
  panel's view, then `openAgentFile` opens the file with `navigate.experimental_openFilePreview`
  (workspace target from the thread's environment, or thread-storage), selects its tab (bb adds
  it without showing the panel), and once any widening has settled selects it again, since
  `growForPanel` puts the chat's last document in front when bb showed the panel itself.
  Until 0.2.5 the file opened by itself and, with no chat in the slide, its thread did too. While widened, the stay rule also
  applies (`widened` in `shouldStayOnSwitchboard`): bb adds the thread as a split, which is closed
  with that pane's own Close button (`[data-split-pane-id=<paneId>]`).
- **No in-between layouts:** in the narrow window a capture-phase click on bb's "Show right
  panel" button and a trusted Cmd+J keydown are taken by Switchboard (`growForPanel`), so bb
  never opens its full-window panel first; a panel bb did open full-window is closed before the
  window widens. While the phase isn't idle, `.sb-page` is pinned to `--sb-slide-column` (CSS),
  so its own wide layout never shows, with the panel colour beside it. `panelBeside` reads bb's
  panel box (`[data-panel-id^="thread-detail-secondary-panel"]` wider than 100px), and the width
  correction measures `split-workspace-main-panel`.
- **Title row:** before widening, `noteNarrowTitle` records where the "Switchboard" title sits in
  the narrow header; once out, `keepTitleInPlace` sets `--sb-title-dx`/`--sb-title-dy` so the wide
  header row (`app-page-header-content-row` outside any aside: padding-left and `translate`) puts
  the title back there. In the Mac app the wide row otherwise sits about 20pt lower, under the
  traffic lights. With one pane, bb's page area is `plugin-panel-main-<pane>`, not
  `split-workspace-main-panel`. The move is kept in localStorage
  (`bb-plugin-switchboard:title-shift`) and applied before the window widens, so the title never
  leaves its place after the first time; the row's `transition` is off, and the `header` holding
  it is pinned to `--sb-slide-column` like the page. `--sb-title-dr` is right padding that keeps
  the usage rings in place once the row's own "Show right panel" button goes (bb drops it about
  100ms after the window widens, when the panel docks), so it only applies while that button is
  gone (`:not(:has(…))`); applied earlier, the rings jumped left and back.
- **Timings:** every slide-out and shrink logs its steps to the plugin log through the `note`
  RPC (`bb plugin logs switchboard`, lines like `win_…: slide-out to 1000px: widened 208ms,
  docked 968ms`). The slow part was bb rebuilding the page at 768px with the slide's chat in
  it (3.5s in the Mac app with a long thread), so the page renders `.sb-chat-held` instead of
  ThreadChat while the phase is growing or shrinking (`chatHeld`) and draws the chat after.
  Meanwhile a DOM copy of the chat taken just before (`captureChatSnapshot`, with its scroll
  offsets) sits over the slide (`.sb-chat-snapshot`, inert) until the live chat's text is at
  least 60% of the copy's, or four seconds. After each slide-out, the first one per page load
  also logs what's in the window's top-left corner (`title row: …`), to see the Mac app's title
  row. bb's back and forward buttons outside the panel are hidden while out, and Switchboard's
  header row gets 12px of left padding. An empty panel is reopened with bb's ⌘J shortcut, sent as a window-level keydown, but
  only while bb's panel button label shows ⌘J. A file Switchboard adds widens first and opens
  docked (`showPanelTab`), so the chat redraws once.
- **Debugging:** localStorage `bb-plugin-switchboard:debug` = `1` logs each step to the console
  and `window.__switchboardLog`; the page carries `data-panel` and `data-slide-phase`.

## Workflow lines

Each running workflow of a listed thread shows as an indented line under it, before its
children: the workflow name, then where it is, any failures, and the time since it started.
"Where it is" is the phase when the workflow declares phases (`workflow.phases`) and its agents
carry a `phaseIndex` among them: the earliest declared phase with an agent `queued` or
`running`, or between phases the latest one any agent reached, shown as "Refute · 3 of 5" (the
position among the declared phases in index order; "phase 3 of 5" when the phase has no title).
Otherwise it's "settled/spawned agents" (done, failed or skipped, out of the agents spawned so
far, so the total grows as it fans out). Clicking the line opens the thread, and its tooltip
is the whole line. The sidebar feed only has the count
(`activity.workflows`), so while that's above zero the page calls `threads.timeline` with
`summaryOnly: "true"` for that thread, at once and every 10 seconds, and reads
`activeWorkflows`. A line shows only while the live count is above zero. Background agents and
background commands get no lines.

## Settings

`bb plugin config switchboard set <key> <value>`:

- `showChildren` (boolean, default `true`).
- `newChatProjectId` (string, default `proj_m7g3w6c5r8`): the project the New chat composer
  starts on. Empty means the composer's own choice.
- `newChatEnvironmentId` (string, default `env_82jgfihfwx`): the environment it starts on,
  normally the project checkout so a new chat doesn't land in a fresh worktree. Empty means the
  composer's own choice.
- `paneReportTtlSeconds` (number, default `120`, 10 to 600): how long a window's pane report
  counts after its last heartbeat. Windows re-report every quarter of this.
- `frontDesk` (string, default `Front desk`): the section name or id whose pinned thread is
  today's desk. Empty: no Ask the desk and no desk line.
- `relaySections` (string, default `Front desk`): section names or ids, comma-separated, whose
  threads pass on the user's asks, so a reply to their hand-off counts as a Reply, not FYI.
- `askLedgerFolder` (string, default `automation/front-desk/ledger`): the front desk ledger
  folder for Today's asks. Empty turns the list off.
- `railBadge` (boolean, default `true`): the count on the rail icon.
- `stillWithYou` (boolean, default `true`): Waiting's Still with you group. Off: a thread you've
  opened leaves Waiting as soon as it's read and closed, as before 0.2.7.
- `usageGauge` (boolean, default `true`): the session and week rings in the title bar.
- `stayOnSwitchboard` (boolean, default `true`): a narrow window showing Switchboard goes
  straight back to it when something other than the user opens a thread there.
- `slideOutPanel` (boolean, default `true`): the side panel slides out of a window under 768px
  (the window widens) instead of covering it, and the bar's Show opens an agent's file in it.
- `threadLinksInSlide` (boolean, default `true`): thread links in the slide's chat open in the
  slide, with ← stepping back.
- `commitButton` (boolean, default `true`): the Commit button at the top of the slide.

## How panes cross windows

An overlay in every bb window reports that window's panes to the plugin server over RPC
(`reportPanes`), keyed by a per-window id kept in `window.name`. The server keeps the union in
kv (`window:<id>`), publishes it on the realtime channel `panes` when it changes, and drops a
window on `forgetWindow` or when its report expires. A plugin page takes the focused pane's
place, so the thread it displaced stays reported until that pane shows a thread again or
closes; a single-pane window keeps reporting the thread it showed before the page.

"Open in a pane" in a row's menu calls `openInPane`; the server picks the window that owns the
panes (not compact, with a split if any window has one, then the window used most recently) and
publishes `open-thread` with that window's id, and the overlay there calls
`toThread(id, { split: true })`. With no such window the page opens the thread in its own
window.

## Troubleshooting

- A thread that asks something isn't in Asking you: read its latest reply with
  `curl "http://127.0.0.1:38886/api/v1/threads/<id>/events?types=item/completed,turn/completed&order=desc&limit=16"`
  and run the `agentMessage` text through `replyAsk` in `src/asks.ts`. A miss is a phrasing the
  rules don't know yet; add it to `src/asks.test.ts` with neutral names and widen the rule.
  On 0.2.12 or earlier, a reply read while it landed never showed at all (fixed in 0.2.13).
  If the reply does read as an ask, check the thread's entry in localStorage
  `bb-plugin-switchboard:dismissed-asks` (in the app, `~/Library/Application Support/bb/Local
  Storage/leveldb`, snappy-compressed): on 0.2.13 an `untilReply` entry hid every later ask
  until you typed in the thread (fixed in 0.2.14).
- A thread isn't listed: check it's open in a pane of a bb window whose overlay is running
  (`bb plugin list` shows switchboard running), or pick All.
- A thread is in FYI but should be a Reply: its unread turns all came from another thread
  outside `relaySections` whose sending turn wasn't the user's either, three threads back. Check
  each with
  `curl "http://127.0.0.1:38886/api/v1/threads/<id>/events?types=client/turn/requested,turn/completed&order=desc&limit=24"`.
- The pane summary, finished threads included:
  `curl -X POST -H 'content-type: application/json' -d null http://127.0.0.1:38886/api/v1/plugins/switchboard/rpc/getPanes`.
- The rail has no Switchboard icon: `bb settings ui get sidebar.visiblePluginPanels` must
  include `switchboard/switchboard`, or be null.
- `bb plugin logs switchboard` shows window goodbyes and open-in-pane relays.
- A bar says "An agent opened this in bb, so Switchboard stayed put": an agent ran
  `bb thread open <thread> <file> --split right`, which bb broadcasts to every client
  (`notifyThreadOpen`, `broadcastToAllClients`), and each window goes to the thread. The
  overlay sends a compact window (under 768px) back to Switchboard when it was showing the
  page within the last second and there was no pointerdown, keydown or focus in that window in
  the 1.5s before (`shouldStayOnSwitchboard` in `src/panes.ts`); the page reopens the slide's
  chat if it comes back within 5s, at the reading place: a capture-phase scroll listener on
  `.sb-slide-body` keeps `pageState.scroll` (distance from the end), and on a restore the page
  puts it back once the chat has drawn that far, holding it for 0.8s against bb's own
  scroll-to-end and letting go on any wheel, touch, pointer or key. Show opens the thread in the
  slide and its file beside it, or goes to the thread when there's no file. If the window stays on the thread
  instead, something counted as input; `stayOnSwitchboard` false turns this off.
- The window didn't widen when the panel opened: only in bb's Mac app, only under 768px, and
  only on the Switchboard page. Turn on the debug log (above) and open the panel again; a window
  that couldn't resize at all is marked unsupported until the page reloads.
- The window stayed wide: it only shrinks back if its width hasn't changed by hand since it
  widened, and not after bb restarts. Drag it narrow by hand.
- No globe button on the side panel: the open tab has nothing to open (a terminal, a new tab, a
  host file), or bb renamed `thread-secondary-panel-top-chrome`. With the debug log on, a click
  logs `open in browser` and the address. A file that opens as text in the browser is Markdown or
  another text file, which bb serves as plain text; HTML, PDFs and pictures show as themselves.
- The side panel's tab row doesn't match the theme: that's the theme's, not Switchboard's.
  Palm Noir and Mixtape style it (`thread-secondary-panel-top-chrome` in their `skin.css`);
  Sandbar leaves it as bb draws it, which already matches its bars.
- Ask the desk opens New chat instead: no active top-level thread in the `frontDesk` section
  (`bb thread list --section <id> --json`).
- Ask the desk's box says "It didn't send": the send was refused (the message is in the error);
  the text and files stay in the box. A file with a red border didn't upload: hover it for why,
  then remove it to send.
- An ask in "Your last asks" stays Queued: the desk is still on an earlier turn. It moves to
  Working when the desk takes it. One that vanishes was older than the desk's last 400 events
  or 48 hours.
- A Desk answers row reads "Reading the answer…": the reply's events haven't loaded yet, or
  the read failed (tried again 10s later, when the list next changes). The row still opens the
  desk.
- A Desk answers row won't clear after reading the answer: it clears on reading the desk, or
  the routed thread, in bb after the answer landed. Read in a pane you weren't looking at
  doesn't count (the `finishedThreadIds` rule). × clears it either way.
- An answer says Routed to the wrong thread: the desk ran `bb thread tell` or `spawn` on more
  than one thread; the one its reply names first wins. Check the desk's commands in its turn.
- A thread link in the slide opens in a new pane instead, in a window 768px or wider: Pane
  Keeper 0.4.0 catches plain clicks on thread links in any chat on `window`, before the slide's
  listener, then re-clicks the link with Cmd held, which Switchboard leaves to bb. Pane Keeper
  0.4.1 leaves a chat inside a plugin's page (`[data-bb-plugin-root]`) alone
  (`bb plugin update pane-keeper`). Threads card rows are buttons, which Pane Keeper never
  touched. To test it, click with real mouse events (CDP `Input.dispatchMouseEvent`): a
  synthetic `.click()` isn't trusted, and Pane Keeper ignores those.
