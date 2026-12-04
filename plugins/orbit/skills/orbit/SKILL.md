---
name: orbit
description: "What the Orbit bb plugin is: a page with a live map of every bb thread (front desk in the middle, each section a system round it with its pinned hub, children beside their parents), what its ripples, comets, rings and colours mean, the Now and Feed lists and the tool-calls chart beside it, the chat that opens beside the map when a thread is clicked, its settings, and what it reads. Use when the user asks about Orbit, the agent map or activity visualisation, what something on the map means, why a thread is or isn't on it, why the map isn't moving, what clicking a thread does or why it opens a chat in Orbit, or how much it costs to run."
---

# Orbit

A nav panel (rail icon, `/plugins/orbit/orbit`) that draws bb's own state. It starts no agent
turns and spends no tokens. The chat it opens is bb's own and sends only what the user types.

- **Layout:** today's front desk (the pinned thread of the `frontDesk` section, else its newest)
  is in the middle. Each other section is a system on a path round it: the section's newest
  pinned thread is the hub at its centre, its other top-level threads sit on rings, oldest first.
  A child sits beside its parent, in its parent's system whatever its own section, three
  generations deep. Unsectioned threads share "No section". Archived and hidden threads aren't
  drawn. The layout is worked out from the threads alone, so a thread only moves when the set
  of threads changes.
- **States** (Switchboard's rules): asking you (a question, an approval, a queued message that
  failed) is amber and pings; a failed turn is red; working (a running turn, or background
  agents, commands or workflows after it) glows with two turning arcs; an unread reply is
  half-lit; idle is hollow.
- **Movement:** a ripple with a word is a tool call on that thread (a smaller one is a
  sub-agent's). A comet is a turn one thread started on another: purple for a message or
  hand-off, which leaves a line fading over 45 minutes; green for a child reporting to its
  parent. "you" and "automation" ripples are turns you or an automation started; "done" is a
  turn ending. A family of children turns round its parent while any of them works. Moons are
  background agents, commands and workflows (up to five drawn).
- **Ring round a thread:** context window used, clockwise from the top; amber from 70%, red
  from 88%. Not drawn on children.
- **Dotted lines from the desk:** today's ledger asks (`ledgerFolder`, read from the desk
  thread's checkout), one line to each thread an ask went to, heavier with more asks. Since 0.2.2
  (Switchboard 0.2.13's `parseLedger`), a `closed` line closes its ask rather than counting as
  one, and a line the desk wrote twice counts once.
- **Beside the map:** six readouts (working, asking you, tool calls a minute over five minutes,
  context tokens held by working threads, hand-offs today, desk asks today); Now (threads
  working, asking or failed, with model, who the turn is for, elapsed time, context bar and the
  current tool); Feed (the last 60 tool calls, turn requests and turn ends); tool calls a minute
  for the last hour. A row does what a click on its thread does.
- **Clicking a thread** (on the map, in Now or in Feed) opens bb's own chat for it
  (`ThreadChat`, compact, with its composer) inside Orbit, so the page never leaves. In the wide
  layout (the page 860px or wider) the chat takes the side column's place, `clamp(24rem, 40cqw,
  36rem)` wide, and the map resizes beside it; under that it covers the page. Cmd- or Ctrl-click
  opens the thread in a pane beside Orbit (`toThread(id, { split: true })`), and so does the
  button at the right of the chat's title, which closes the chat. With `chatInOrbit` off a plain
  click goes to the thread (`toThread(id)`), leaving Orbit, as before 0.2.0.
- **The open chat:** four corners mark its thread on the map, and its name is drawn. A thread
  link or a Threads card row clicked inside the chat opens that thread in its place, and ← steps
  back along the links followed (`src/chat.ts`); picking a thread on the map starts afresh. A
  link to a file in the thread's checkout opens in the page's side panel
  (`experimental_openFilePreview`), which narrows the page; under 860px the chat then covers
  the map until the panel closes. × or Escape closes the chat; from the composer bb takes the first
  Escape (it leaves the box) and the second closes. Modified clicks on links are left to bb.
- **Read state:** opening a chat calls `threads.markRead` when the thread is unread, as going to
  the thread does; so does leaving it (Back, Escape, another thread).
- **Still with you (since 0.2.1, with Switchboard 0.2.12 or later):** just before each of those,
  Orbit fires `switchboard:thread-opened` on `window` with `{ threadId, source: "orbit" }`
  (`OPENED_EVENT` in `src/chat.ts`). Switchboard's overlay, in the same window, treats the thread
  as one opened from its Waiting view: an Update, or Asking you for anything but bb's own pending
  question, is held under Still with you until the user replies in it or dismisses it; FYI and
  Working aren't. Switchboard only acts within 1.5s of a click or key press in that window.
  Without Switchboard, or with an older one, nothing listens, and the thread just counts as read.
  `chat.test.ts` fails if the event's name or shape stops matching Switchboard's source.
- **Only the user moves the chat.** No event, hand-off or `bb thread open` opens, swaps or closes
  it; turning `chatInOrbit` off closes an open one. It survives bb rebuilding the page (the window crossing 768px): a new page takes the chat of
  a page still on screen, or one that went within 5 seconds.
- **Why the map is still:** nothing is working or asking, or `motion` is off, or the system's
  Reduce motion is on. It still updates.
- **Why the history is short after opening:** the server reads the event log only while a page
  shows. On opening it reads the recent turns of every active thread and the recent tool calls
  of those lately at work, so the hour chart fills in from then.
- **Cost:** the thread list is bb's live one. The server reads a thread's new events at most
  once a second, only while a page is visible and heartbeating (every 20s; it stops 50s after
  the last). The ledger is read every 20s. The canvas loop runs only while something moves.
- **Settings:** `bb plugin config orbit set frontDesk <section>`, `ledgerFolder <path>`,
  `motion true|false`, `chatInOrbit true|false`.
- **Themes:** colours come from `--orbit-*` variables, falling back to Mixtape's `--mx-lcd*`
  (a black LCD) and then bb's tokens. `--orbit-lcd` set to anything turns on the LCD look.
- **Code:** the event rules are in `src/model.ts`, the layout in `src/layout.ts`, the drawing in
  `src/scene.ts`. Switchboard's turn-origin, busy, front-desk and ledger rules are copied into
  `src/rules.ts` (bb won't build an import from outside the plugin's folder); `rules.test.ts`
  fails when the copy and Switchboard's source disagree. The chat's state is `src/chat.ts`; its
  link rules (`threadIdFromHref`, `workspaceFileFromHref`, the Threads card row lookup) are
  Switchboard's `src/slideout.ts` copied into `src/links.ts`, with `links.test.ts` as the drift
  test.
- **A thread link in the chat opens a pane instead:** Pane Keeper before 0.4.1 caught thread
  links in any chat; 0.4.1 leaves chats inside a plugin's page alone
  (`bb plugin update pane-keeper`).
