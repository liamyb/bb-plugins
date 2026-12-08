# bb plugins and three themes

Seven small [bb](https://getbb.app) plugins and three themes, built for working in lots of split panes,
mostly on a laptop screen. I'm not an engineer: all of it was written by Claude in bb threads, from
plain-English asks, and it's what I run every day.

| | What it does |
|---|---|
| [Pane Keeper](plugins/pane-keeper/) | Cmd+N, a plain click on New thread and notification clicks open a new pane to the right of the one you're in, instead of replacing it. At bb's limit of 8 panes it swaps out the one you used least recently. `bb pane-keeper draft` opens New thread beside you with a prompt typed in and not sent |
| [Pane Attention](plugins/pane-attention/) | Marks an unfocused pane when its thread has finished (teal) or is waiting on you (amber), and plays the "blade" slide between folded panes, like the Xbox 360 dashboard |
| [Message Times](plugins/message-times/) | Shows the time you sent each of your messages beside its bubble, with the full date on hover |
| [Switchboard](plugins/switchboard/) | A compact page listing the chats open in your panes, in any bb window, with a state word each. Click one and bb's chat slides open in place. Made for a small second window (Cmd+Shift+N); Cmd+Shift+S opens it |
| [Theme Toggle](plugins/theme-toggle/) | One button in the sidebar footer, or Cmd+Option+T, switches bb between two themes (Sandbar and Mixtape unless you pick others), or goes round three or four when you set a third and fourth |
| [Status Strip](plugins/status-strip/) | A one-line readout above each thread's composer, like a player's display: how many threads are working, how much of this thread's context window is used (on an LED bar) and its branch. Click it for the working threads |
| [Orbit](plugins/orbit/) | A live map of every thread across bb. Today's front desk sits in the middle, each section is a system round its pinned hub, and child threads sit beside their parents. A working thread glows, each tool call sends out a ripple with the tool's name, and a hand-off between threads flies across as a comet. Click a thread and its chat opens beside the map. It draws bb's own state and starts no agent turns |
| [Sandbar theme](themes/sandbar/) | A sand-and-sea palette, plus the layout that makes the above work: a taller top bar, sliding panes, the attention colours and the blade slide |
| [Mixtape theme](themes/mixtape/) | The same layout dressed as a late-90s media player: brushed-silver chrome and keys, green LCD readouts and a level meter, with light reading panels in light mode and dark ones in dark mode |
| [Palm Noir theme](themes/palm-noir/) | The same layout at dusk on the coast: night-sky bars with a neon horizon, pane titles lit like neon signs, a sunset down the rail, and the coast itself, with the sun, the sea and palms, as a wallpaper behind the threads |
| [Yuletide theme](themes/yuletide/) | The same layout for Christmas: evergreen bars with a dusting of snow and a red, gold and green ribbon, pane titles lit like candlelight, a snowy fir with a gold star on the rail, and a still snowy night with a lit cabin behind the threads |

Built on bb 0.44 and running on 0.46, on a Mac.

## Install

bb builds each plugin itself, and installs any dependencies, so there's no `npm install`:

```sh
bb plugin install git:https://github.com/liamyb/bb-plugins.git@^0.1.0 --plugin message-times --tag-prefix message-times/
bb plugin install git:https://github.com/liamyb/bb-plugins.git@^0.2.0 --plugin pane-attention --tag-prefix pane-attention/
bb plugin install git:https://github.com/liamyb/bb-plugins.git@^0.3.0 --plugin pane-keeper --tag-prefix pane-keeper/
bb plugin install git:https://github.com/liamyb/bb-plugins.git@^0.1.0 --plugin switchboard --tag-prefix switchboard/
bb plugin install git:https://github.com/liamyb/bb-plugins.git@^0.3.0 --plugin theme-toggle --tag-prefix theme-toggle/
bb plugin install git:https://github.com/liamyb/bb-plugins.git@^0.1.0 --plugin status-strip --tag-prefix status-strip/
bb plugin install git:https://github.com/liamyb/bb-plugins.git@^0.2.0 --plugin orbit --tag-prefix orbit/
```

**Message Times** works on its own, with any theme.

**Switchboard** works on its own too. Its rail icon only shows once `switchboard/switchboard` is
in bb's `sidebar.visiblePluginPanels` setting (or that setting is reset), and its New chat
defaults to my project and checkout ids, so set `newChatProjectId` and `newChatEnvironmentId`
to yours. The [Switchboard README](plugins/switchboard/) has the details.

**Theme Toggle** needs its themes installed first (see below). The theme ids are settings, so it
can flip between any pair, or go round three or four.

**Status Strip** only shows in themes that ask for it, which Mixtape does. A setting shows it in
every theme. While anything is working it also marks the page, which is what makes Mixtape's
level meter and Palm Noir's sunset move.

**Orbit** works on its own, with any theme, and needs bb 0.49 or later. The middle of its map is
the pinned thread of a section called Front desk, and its dotted lines come from the ledger file
my front desk keeps. Both are settings, and without them the map still draws, with nothing in the
middle. The [Orbit README](plugins/orbit/) says what everything on it means.

**Pane Attention draws nothing by itself.** It only sets attributes on the panes, and the theme
does the drawing. Use the Sandbar theme below, or copy its "Pane attention" and "Sliding panes"
blocks into your own.

**Pane Keeper needs one setting** before Cmd+N is its own:

```sh
bb settings keyboard set thread.new disabled
```

It frees Cmd+N and Cmd+Shift+O from bb's own New thread so Pane Keeper can pick them up. The
[Pane Keeper README](plugins/pane-keeper/) explains it, and how to undo it. Pane Keeper 0.1.2 and
later need bb 0.46 or later. 0.1.0 used a sidebar header that bb 0.46 removed, so on 0.46 it
doesn't load at all. If you installed it with `^0.1.0` or `^0.2.0`, `bb plugin update` won't move
it to 0.3, because a caret range on 0.x stops at the next minor version, and bb won't install over
a plugin that's already there. Run `bb plugin remove pane-keeper` and then the install line above.
Removing it resets its settings to their defaults.

For notification clicks to open beside you as well, Notifications Pro needs a small hook. See
[Patches](#patches) below.

## The Sandbar theme

```sh
mkdir -p "$(bb theme dir)/sandbar"
curl -fsSL https://raw.githubusercontent.com/liamyb/bb-plugins/main/themes/sandbar/theme.css \
  -o "$(bb theme dir)/sandbar/theme.css"
bb theme set sandbar
```

The file has two halves. The palette at the top is sampled from my desktop wallpaper. Everything
below it is layout, in blocks that each start with a comment saying what they do and how to undo
them:

- **Taller top bar.** Double bb's height, so pane titles wrap onto two lines instead of cutting
  off.
- **No frame.** bb 0.46 put the Mac app in a frame, with a bar across the top and the sidebar and
  panes in rounded cards. This puts back the 0.45 layout, with the sidebar and panes running to the
  top of the window, and keeps the new icon rail down the left. It only changes the desktop app.
- **The rail darker.** The icon rail is a shade darker than the sidebar, so it stands apart from
  the thread list.
- **Pane attention.** The teal and amber bars, tints and dots for Pane Attention.
- **Usage in the rail.** With the rail-rings patch below,
  [Usage Meter](https://github.com/xMinor-1/bb-plugins) draws its rings on the rail's Usage icon,
  which stays on screen when the sidebar is hidden, and this hides the footer's own Usage button.
  Without the patch it does nothing.
- **Sliding panes.** Below 1900px wide, with three or more panes in a row, every pane but the
  focused one folds into a narrow strip with its title running down it. The blade slide between
  them is in the same block, with its speed in `--bb-blade-duration` (360ms, `0ms` turns it off).

If you'd rather keep your own colours, copy everything from the "Taller top bar" comment down into
your own theme's `theme.css`.

## The Mixtape theme

```sh
mkdir -p "$(bb theme dir)/mixtape"
for f in theme.css theme.json; do
  curl -fsSL "https://raw.githubusercontent.com/liamyb/bb-plugins/main/themes/mixtape/$f" \
    -o "$(bb theme dir)/mixtape/$f"
done
bb theme set mixtape
```

Mixtape is Sandbar's layout in an old media player's skin: brushed-silver bars and rail, raised
silver keys in each pane's header, the thread list and chat in panels set into the metal, pane
titles as green LCD readouts, a purple bar for the open thread and a small level meter low on the
rail. In light mode the panels are a soft off-white with dark text, which I find much easier to
read; in dark mode they're dark navy. It's built from Sandbar's file, so a layout fix there reaches it
with `node build.mjs`; the [Mixtape README](themes/mixtape/) explains how.

## The Palm Noir theme

```sh
mkdir -p "$(bb theme dir)/palm-noir"
for f in theme.css theme.json; do
  curl -fsSL "https://raw.githubusercontent.com/liamyb/bb-plugins/main/themes/palm-noir/$f" \
    -o "$(bb theme dir)/palm-noir/$f"
done
bb theme set palm-noir
```

Palm Noir is Sandbar's layout at dusk on the coast: night-sky bars with the sunset glowing along
their foot and a neon horizon under them, pane titles lit like neon signs, and a sunset down the
rail to a striped sun going into the sea, with towers on the shore and two palms in front. The
same coast, full size, is the wallpaper behind the threads. The open thread is a slice of the
sunset. In light mode the panels are a warm shell-white; in dark mode
they're deep violet. It's an original look with its own name, and it's built from Sandbar's file
in the same way as Mixtape; the [Palm Noir README](themes/palm-noir/) explains how.

## The Yuletide theme

```sh
mkdir -p "$(bb theme dir)/yuletide"
for f in theme.css theme.json; do
  curl -fsSL "https://raw.githubusercontent.com/liamyb/bb-plugins/main/themes/yuletide/$f" \
    -o "$(bb theme dir)/yuletide/$f"
done
bb theme set yuletide
```

Yuletide is Sandbar's layout for Christmas: evergreen bars with a light dusting of snow and a
ribbon of red, gold and green along their foot, pane titles in a warm serif lit like a candle, and
a snowy fir with a gold star at the foot of the rail that twinkles while agents work. Behind the
threads is a still snowy night with firs and a cabin with a lit window. The open thread is a strip
of cranberry ribbon, and your own messages have a candy-cane edge. In light mode the panels are
warm cream; in dark mode they're dark pine. It's built from Sandbar's file in the same way as
Mixtape and Palm Noir; the [Yuletide README](themes/yuletide/) explains how.

## Patches

[`patches/notifications-pro-pane-keeper.patch`](patches/notifications-pro-pane-keeper.patch) adds
the hook to [Notifications Pro](https://github.com/kr3t3n/bb-plugin-notifications-pro). A click on
a thread notification fires a cancelable `pane-keeper:open-thread` event first, and only navigates
if nothing claims it, so without Pane Keeper nothing changes. It's made against Notifications Pro's
main at `7189cee` (30 Sep 2026), and its 57 tests pass with it.

[`patches/usage-meter-rail-rings.patch`](patches/usage-meter-rail-rings.patch) moves
[Usage Meter](https://github.com/xMinor-1/bb-plugins)'s rings onto its Usage icon in bb 0.46's rail
whenever that icon is on the rail, and back to the sidebar footer button when it isn't. Hovering
the rail icon opens the popup, and clicking it opens the Usage page, as the other rail icons do.
It's made against Usage Meter's `usage-meter/v0.2.5` tag, so apply it to a clone of that tag with
`git apply` and install your copy as a local path.

## The rest of my setup

These are other people's, and they're what the plugins above were built alongside:

- Georgi's [Sidebar Pro](https://github.com/kr3t3n/bb-plugin-sidebar-pro),
  [Labels Pro](https://github.com/kr3t3n/bb-plugin-labels-pro),
  [Notifications Pro](https://github.com/kr3t3n/bb-plugin-notifications-pro) and
  [File Explorer](https://github.com/kr3t3n/bb-plugin-file-explorer)
- [Thread Namer](https://github.com/suiramdev/bb-plugin-thread-namer), which titles threads
  automatically (I run it on Claude Haiku)
- [Usage Meter](https://github.com/xMinor-1/bb-plugins), the Claude usage rings, with the
  rail-rings patch above
- [Aura](https://github.com/MateoCerquetella/bb-plugins), for a wallpaper behind the threads

## Licence

MIT. See [LICENSE](LICENSE).
