# Horns Up: the plan

"Horns up" is the command that brings a whole band to playing position at once. (Until December 25, 2026 the app was called Coverdown.) The heart of it is the part nobody writing drill software today does well: what a drill has to do when someone leaves in October.

It rests on a survey of the drill programs on sale, what directors, writers and students say about them in public, and what the file formats and the math allow.

## Who it is for

1. A director of a 30 to 150 person high school band who writes or edits their own drill, on whatever Mac or PC the school has.
2. A freelance writer doing several shows a season, fast, who sends finished work to directors.
3. A student learning to write drill.

Performers never install it. They get a page that opens in any phone browser, or a paper card.

## What we promise

| Promise | Because people said | How |
|---|---|---|
| Rewrites take minutes | Closing holes by hand is slow; one opener took an expert 35 minutes | Someone left, joined, switched instrument or trades spots. See every set before and after, choose hole or close up, get the list of whose dots changed, print only those cards |
| You never lose a show | Crashes, files that will not open, updates that break files | Safety copy every few seconds from the first dot, the last 10 saves kept and one a day for 30 days, writes that cannot half-finish, unlimited undo with names, works offline with no account |
| Moves are drawn, not configured | Follow-the-leader is the most requested feature anywhere; "I use four or five tools" | Draw the leader's path. Swing a gate. Pull someone mid-move and they pass through that spot on that count |
| The music is a ruler, not a sticker | Drift, lost ritardandos, inserted counts that wreck later sets | The count map comes from the recording itself, fixed by tapping. Bars and rehearsal letters come from MusicXML. Insert counts and everything after slides |
| It tells you what cannot be marched | Beginners find collisions and huge steps at the first rehearsal | Live flags for steps, collisions, spacing, drumline gaps, spread. Adjustable. Never blocks: professionals break rules on purpose |
| Handing it out is one step | "Formatting is half the job" | Quarter-page cards, charts and a phone dot book from the same source, always matching the screen. No accounts, no fees for students |
| Everything, free, one edition | Price is the loudest complaint | Open source. No tiers, no watermark |

## What it does not do

- No AI that writes drill. The evidence is thin and the audience is wary. The app does chores (who goes where, spacing, checks) and shows its reasons.
- No reading of Pyware `.3dz` files. The format is closed. Coordinate-sheet PDFs come in instead.
- No live co-editing in version 1. One person asked. Files, change lists and cards cover the real need.

## How a show gets made

1. **Start.** Pick a band size (or type numbers per section), a field, a name. You are looking at people standing on a field in under a minute. Or open the sample show and take it apart.
2. **Music.** Drop in the recording; the app finds the beats; tap along to fix it. Or import MusicXML for bars and letters, or just set a tempo.
3. **Storyboard.** Add sets, name them, sketch with the pencil. The count track shows how long each picture has.
4. **Chart.** Select people, draw a form, they walk onto it by the fairest path. Handles stay live: pull one and everybody re-spaces.
5. **Moves.** Straight by default. Follow, gate, curve, ripple, or drag through a spot.
6. **Check.** Flags on the chart, a list in the side panel, one click to the count where it happens. Then the Stands view from the press box.
7. **Hand out.** Cards, charts, phone dot book, video, CSV.
8. **Rewrite.** All season.

## Screen

The field is the window. The music runs underneath it. Everything else stays at the edges.

```
┌ title, saved state, undo ───── Chart | Both | Stands ───── send, print ┐
├──┬─────────────────────────────────────────────────────┬──────────────┤
│to│                                                     │ Set  People  │
│ol│                     the field                       │ Check  Music │
│s │                                                     │ Notes  ...   │
├──┴─────────────────────────────────────────────────────┴──────────────┤
│ 12      │ sets as frames, as wide as their counts, picture inside each │
│ 5 of 16 │ bars, rehearsal letters, counts                              │
│ ▶  ♩144 │ waveform                                                     │
└─────────┴──────────────────────────────────────────────────────────────┘
```

**The count track is the signature.** Each set is a frame whose width is its counts and whose content is a tiny picture of that set, sitting exactly above its music. It is a storyboard, a timeline and a count sheet at once. Pull a frame's edge to change its counts. The set number is the biggest thing on screen, because "set twelve!" is how everyone on a field talks.

**Colour means something.** Section colours belong to people and nothing else uses them. Turf green: press this, or this is on. Pylon orange: now (the playhead, the current set). Penalty-flag yellow: a problem. Red: cannot be marched. The rest is quiet, cool grey-green. Two grounds: *day*, a painted chart, and *lot*, the rehearsal parking lot after dark.

**Type.** Atkinson Hyperlegible Next, made so B and 8, I and 1, S and 5 cannot be confused. That is exactly what a dot label needs, on screen at arm's length or on a card in the sun.

**Words.** The words on the field: set, count, hold, dot, front hash, follow the leader, gate. "Send to performers", not "export viewer bundle".

## Features

**Document.** High school (28-step hashes, or exact inches), college, pro, Canadian, indoor floor, custom. Sections with code, colour and symbol. People with names, vacant spots, personal step limits. Sets with counts, hold, subsets, notes per caption, pencil layer. Props with size, height, image, rotation.

**Forms** (stay live): line, arc, curve, circle, oval, block, polygon, star, spiral, freehand. Spacing by fit or exact interval. Who stands where: fairest walk, shortest walks, keep neighbours, by section.

**Moves**: straight, curved, follow the leader, gate, stops on counts, delay, arrive early, ripple, per group within one set.

**Editing**: multi-select, lasso, resize and turn handles, snap, nudge, typed coordinates, mirror, spread, align, swap (here or from here on), carry a spot to later sets, split a move, insert or remove counts anywhere.

**Checks**: step size by direction and by person, too fast, collisions along the path, two on one dot, off the field, inside a prop, uneven spacing, drumline gaps, battery far from winds, ensemble too spread, long stretches with no hold.

**Music**: audio in (mp3, wav, m4a, aac, flac, ogg), beat finding, tap mapping, tempo ramps, metre changes, rehearsal letters, MusicXML, MIDI, metronome with count-off, slow-down that keeps pitch, loop.

**Stands**: 3D from the press box, director, front row, sideline, overhead, or any performer's eyes. Uniform colours, instruments, flags, props. Night game or afternoon.

**Hand out**: dot cards (quarter, half or full page), drill charts, count sheet, coordinate CSV, phone dot book (one offline web page, no account), video, pictures. "Only what changed since ..." on all of them.

**Come in**: coordinate-sheet PDFs, CSV or pasted tables, OpenMarch `.om`, rosters.

**Rehearsal mode**: huge set number, count, metronome, forward and back from the back of a lot.

**Learning**: a five-minute tour on a real show; every tool says what it wants next; a sample show worth studying.

## Building it

Electron with one codebase for Mac and Windows. TypeScript, React, Canvas 2D for the chart, three.js for the stands. The engine (`src/core`) has no user interface in it and is tested on its own. No native modules, so both platforms build from one Mac.

Team: lead (engine, chart, design system, integration), music, 3D, count track, side panels, people and rewrites, print and share, sample show and learning, import. Then reviewers who did not write the code: a director, a freelance writer, a student, a Windows user, an accessibility tester and a code reviewer.

**Done means**: every feature above works in the packaged app; engine tests pass; a 300-person show stays smooth; nothing in the test sweep loses data; the reviewers' serious findings are fixed.
