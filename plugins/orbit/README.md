# Orbit

A live map of every thread across bb, drawn from bb's own state. It starts no agent turns. Click a
thread and bb's own chat for it opens beside the map, so you can read and reply without leaving.

- **The map:** today's front desk sits in the middle. Every section is a system round it, with the
  section's pinned thread as its hub and its other threads on rings round the hub. A child thread
  sits beside its parent, and circles it while it works. Threads in no section share one system.
- **What moves, and what it means:** a thread that's working glows, with two arcs turning round
  it. Each tool call sends a ripple out from the thread with the tool's name. A message from one
  thread to another flies across as a comet, and leaves a line that fades over 45 minutes. A
  thread asking you pings amber, and a failed one is red. Small moons are background agents,
  commands and workflows still running. With nothing working or asking, nothing moves.
- **The ring round a thread** is its context window filling up, clockwise from the top. It turns
  amber from 70% and red from 88%.
- **Dotted lines from the desk** go to each thread one of today's asks was routed to, from the
  front desk's ledger. A new ask flies out along its line.
- **Beside the map:** Now lists the threads at work, asking you or failed, each with its model, who
  the turn is for, how long it's run, its context and what it's doing this second. Feed is the tool
  calls and hand-offs as they happen. Under the map are tool calls a minute for the last hour.

Hover a thread for its card. Click it for its chat, Cmd-click to open it in a pane beside Orbit.
Clicking a row in Now or Feed does the same.

## The chat beside the map

A click on a thread opens bb's own chat for it inside Orbit, so the map stays where it is. It's
bb's chat with its message box, so you can read and reply there.

- **Where it sits:** in a wide window the chat takes the place of Now and Feed, and the map stays
  whole beside it. In a narrow window it covers the page.
- **On the map:** four corners mark the thread whose chat is open, and its name is drawn.
- **Links inside the chat stay in Orbit.** A thread link, or a row of a Threads card, opens that
  thread in the chat, and ← steps back the way you came. A link to a file in the thread's checkout
  opens in the page's side panel. The panel takes room from the page, so in all but a very wide
  window the chat then covers the map until you close the panel.
- **Closing it:** × or Escape. From the message box, the first Escape leaves the box and the
  second closes the chat. The button at the right of the chat's title moves the thread to a pane
  beside Orbit.
- **Read state:** opening a thread's chat marks it read, as going to the thread does. So does
  closing it, for a reply that landed while it was open.
- **With Switchboard:** a thread you open here counts as one opened from Switchboard's Waiting
  view. So an update you've read here and not answered moves to its Still with you, and stays
  until you reply in it or dismiss it. Orbit tells Switchboard with a `switchboard:thread-opened`
  event on the window, just before it marks the thread read. It needs Switchboard 0.2.12 or
  later, and without Switchboard nothing listens.
- **Only you move it.** Nothing a thread does opens, swaps or closes the chat. Turning
  `chatInOrbit` off closes it.

## Themes

The map draws itself from the theme. In [Mixtape](../../themes/mixtape/) it's a black LCD with
green ink and scan lines; in [Sandbar](../../themes/sandbar/), or any other theme, it's a card in
the theme's own colours, light or dark. A theme can set any of `--orbit-surface`, `--orbit-ink`,
`--orbit-dim`, `--orbit-text`, `--orbit-ask`, `--orbit-error`, `--orbit-accent` and `--orbit-font`
to restyle it, and `--orbit-lcd` (to any value) for the LCD look.

## Settings

```sh
bb plugin config orbit set frontDesk "Front desk"
bb plugin config orbit set ledgerFolder automation/front-desk/ledger
bb plugin config orbit set motion false
bb plugin config orbit set chatInOrbit false
```

- `frontDesk`: the section (name or id) whose pinned thread goes in the middle. With no pin, the
  section's newest thread. Empty: nothing in the middle.
- `ledgerFolder`: where the front desk keeps its daily ledger (`2026-11-03.jsonl`, one ask a
  line). A relative path is read from the desk thread's checkout. Empty: no dotted lines. A line
  closing an ask, or one the desk wrote twice, doesn't add to a line's weight.
- `motion`: off draws the map still. It still follows bb live. Your system's Reduce motion
  setting does the same.
- `chatInOrbit`: off sends a click to the thread itself, leaving Orbit, as before 0.2.0. Cmd-click
  still opens a pane.

## What it reads, and when

- The threads, their sections, parents and states come from bb's live thread list, which costs
  no extra requests.
- What a thread is doing comes from its event log. bb tells the plugin's server when a thread
  has new events, at most once a second for each thread. While an Orbit page is showing, the
  server reads only those new events, and only the kinds the map draws, then sends them to the
  page. It stops reading within a minute of the last page going, and catches up when one opens.
- The ledger file is read every 20 seconds while the page shows.
- The drawing loop runs only while something on the map is moving and the window is visible.

## Agrees with Switchboard

Orbit uses Switchboard's own rules for who started a turn (you, a child reporting back, another
thread, an automation, or upkeep such as a compact), for which threads count as working or
waiting on you, for finding today's front desk and for reading its ledger. bb won't build a plugin
that imports from outside its own folder, so they're copied into `src/rules.ts`, word for word.
`npm test` runs both copies over the same inputs and fails if they've drifted apart.

The chat follows Switchboard too. On a plugin's page bb's chat sends a thread link to the thread's
own view and can't open a workspace file link at all, which Switchboard solved for the chat in its
slide. Those rules are copied into `src/links.ts` and tested against Switchboard's the same way.

## Install

```sh
bb plugin install git:https://github.com/liamyb/bb-plugins.git@^0.2.0 --plugin orbit --tag-prefix orbit/
```

It needs bb 0.49 or later. The middle of the map is the pinned thread of a section called
Front desk, and the dotted lines come from that desk's ledger file. Both are settings (above). With
no such section the map still draws, with nothing in the middle and no dotted lines.
