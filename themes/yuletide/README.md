# Yuletide theme

A winter night in the pines for bb. The bars are deep evergreen with a light dusting of snow, and a
ribbon of holly red, gold and green runs along their foot. Pane titles are set in a warm book serif,
lit like a candle in a window, and they go out in a pane you're not in. At the foot of the rail
there's a snowy fir with a gold star. The open thread is a length of cranberry ribbon with a gold
edge, and your own messages have a candy-cane stripe down their left edge.

In light mode the panels you read are warm cream with dark type; in dark mode they're dark pine. The
bars, the rail and the titles are the same in both. Times and things that are working are evergreen,
cranberry is the accent, and the page or tab you're on glows gold. Code uses bb's bundled
`everforest-light` and `everforest-dark` colours, set in `theme.json`.

Behind the threads, and filling New thread, is a still snowy night: snow hanging in the air, a stand
of firs at each side (the left one dressed with baubles and a star), and a cabin with a lit window on
the hills. Nothing in the wallpaper moves, so it never costs a repaint. With the
[Status Strip](../../plugins/status-strip/) plugin installed, the tree at the foot of the rail
twinkles while anything is working (the star glints and the baubles blink, in steps rather than a
smooth animation). It's still when nothing runs, and whenever macOS has Reduce motion on.

[Switchboard](../../plugins/switchboard/)'s rows take the thread list's look, and its slide has the
wallpaper too. In [Orbit](../../plugins/orbit/) a working thread glows evergreen, so it doesn't read
as the red of a failed one. If you use [Aura](https://github.com/MateoCerquetella/bb-plugins), its
wallpaper is hidden while Yuletide is on, and it returns when you switch back to Sandbar.

It carries all of the [Sandbar](../sandbar/) theme's layout (the taller top bar, sliding panes, the
attention and family colours, the blade slide, the Mac frame fixes), like Mixtape and Palm Noir. Only
the look changes.

## Install

```sh
mkdir -p "$(bb theme dir)/yuletide"
cp theme.css theme.json "$(bb theme dir)/yuletide/"
bb theme set yuletide
```

Switch back with `bb theme set palm-noir` (or `sandbar`, `mixtape`), or pick another theme in
Settings > Appearance.

## Rebuild

`theme.css` is generated. Edit `palette.css`, `skin.css`, `scene.mjs` or `wallpaper.mjs`, then:

```sh
node build.mjs
```

After any change to Sandbar's layout, rebuild Yuletide along with Mixtape and Palm Noir, and re-apply
whichever theme is active.
