# Horns Up

Free drill writing software for marching bands, on Mac and Windows. No account, no subscription, and it works with no internet. Download it at [hornsup.freemanmiller.net](https://hornsup.freemanmiller.net).

You draw a set, say how many counts it takes to get there, and Horns Up works out who walks where. It shows the move on the chart and from the stands, tells you when a step is too big or two people will bump, and prints dot cards that match.

## What it does

- **Shapes that stay alive.** Lines, arcs, curves, circles, blocks and more. Drag a handle and everyone on it moves, evenly spaced.
- **Ways to move.** Straight, curved, follow the leader, gates, ripples, waits, and stops along the way.
- **Easiest paths.** Trades people between spots until the walks are short and nobody collides. The picture stays the same.
- **Check.** Lists steps that are too big, collisions, and anyone off the field, with repairs that were tried before they were offered.
- **Changes in the middle of the season.** When someone leaves, joins or switches instruments, it shows what each fix would do to every set. Then it prints only the cards that changed.
- **Music.** Finds the beats in a recording, or reads tempo and rehearsal letters from MusicXML and MIDI.
- **Paper, phones and video.** Dot cards, charts, count sheets, a video of the drill, and one file that opens in any phone's browser with each person's dots.
- **Rehearsal mode.** A big screen for the field, run from the keyboard or a clicker.
- **Import.** Reads coordinate sheets as PDF or CSV, and OpenMarch files.

The [manual](docs/MANUAL.md) covers all of it. It is also in the app, under Help.

## Install

| Computer | Download |
|---|---|
| Mac with Apple silicon (M1 or later) | [Horns-Up-1.0.0-mac-arm64.dmg](https://github.com/asubjecthumanity/horns-up/releases/latest/download/Horns-Up-1.0.0-mac-arm64.dmg) |
| Mac with an Intel processor | [Horns-Up-1.0.0-mac-x64.dmg](https://github.com/asubjecthumanity/horns-up/releases/latest/download/Horns-Up-1.0.0-mac-x64.dmg) |
| Windows 10 or 11 | [Horns-Up-1.0.0-windows-x64.exe](https://github.com/asubjecthumanity/horns-up/releases/latest/download/Horns-Up-1.0.0-windows-x64.exe) |
| Windows on ARM | [Horns-Up-1.0.0-windows-arm64.exe](https://github.com/asubjecthumanity/horns-up/releases/latest/download/Horns-Up-1.0.0-windows-arm64.exe) |

**Mac** (macOS 13 or later): open the `.dmg` and drag Horns Up to Applications. The app is not signed with an Apple certificate yet, so the first time you open it, macOS will refuse. Go to System Settings, Privacy & Security, and choose Open Anyway.

**Windows:** run the `.exe`. It is not signed yet either, so Windows may show a blue "Windows protected your PC" box. Choose More info, then Run anyway.

## Work on it

You need Node 22 or later.

```bash
npm install
npm run dev
```

| Command | What it does |
|---|---|
| `npm run typecheck` | Checks types |
| `npm test` | Tests the engine, imports and printed files |
| `npm run build && npm run test:app` | Tests the real app, with its windows hidden |
| `npm run package` | Builds the Mac and Windows installers into `dist/` |
| `npm run site` | Rebuilds the web page in `site/public/` |

`CLAUDE.md` has a short map of the code and its rules. `docs/PLAN.md` says why the app is the way it is.

## License

MIT. The work it is built on is listed in `THIRD-PARTY.txt`.
