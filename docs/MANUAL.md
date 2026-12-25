# Coverdown manual

Coverdown is for writing marching band drill: where everyone stands, how they get there, and what they are told about it. This manual is arranged by job. You do not have to read it in order.

Shortcuts are written for a Mac. On Windows, use Ctrl for Cmd and Alt for Option. Press Cmd+/ at any time for a full list of shortcuts, which you can search.

## Start here

Choose **Take the tour** on the first screen. It opens a finished two-minute show called Beacon and asks you to do nine small things in it, from pressing play to handing out dots. It takes about three minutes. You can start it again from Help, then Learn the basics.

The sample opens as an unsaved copy, so you cannot damage it. Its notes say how each set was made.

## Find your way around

- **The chart** is the field from above, with the audience at the bottom. Side 1 is on your left.
- **The tools** are down the left edge. Point at one to see its name and key.
- **The side panel** on the right has six tabs: Set, People, Check, Music, Notes and Versions.
- **The count track** along the bottom shows every set as a block, as wide as its counts. Bars, rehearsal letters, tempo and the recording sit under it.
- **Chart, Both and Stands** at the top switch between the drawing and the view from the seats.

Scroll or pinch to move around the chart, and press Cmd+0 to see the whole field again. The eye button at the bottom right of the chart chooses what is drawn: labels, names, paths, the sets before and after, problems, grid and more. The button beside it chooses how dots snap to the grid. Hold Option while dragging to ignore the grid.

The moon button at the top changes to dark colors for a parking lot at night.

## Start a show

1. Choose **New show**.
2. Pick a band size and correct the numbers, or choose **Paste a roster** and paste names and instruments from a spreadsheet.
3. Pick how people stand in the first set. You can change all of it later.
4. Pick the field. "High school" puts the hashes on the 28th step, the way most bands count them.
5. Set the tempo and how many sets you expect, then choose **Create show**.

To bring in drill from Pyware, EnVision or OpenMarch, choose **Import drill from another program**. Give it the coordinate sheets as a PDF, a spreadsheet saved as CSV, or an OpenMarch .om file. Coverdown shows what it read before it changes anything. Compare a few dots with the paper, because every program lays its sheets out a little differently. Paths, props and music are not on coordinate sheets, so those you add yourself.

## Write a set

A set is a picture and the counts it takes to get there. "Counts to get here" is the move. "Then hold" is how long everyone stands still afterwards.

1. Press Cmd+Return, or choose the plus in the Set tab. The new set starts with everyone where they were.
2. Select people. Drag a box around them, hold Option and drag to loop around them, or click a section in the People tab. Hold Shift to add more. Double-click someone to take the whole shape they stand on.
3. Put them on a shape, or drag them where you want them.

### Shapes

With people selected, press L for a line, A for an arc, C for a curve, O for a circle or B for a block. The three dots under those tools have more shapes. A line of text at the top of the chart says what the tool wants next.

Shapes stay alive. Drag a handle and everyone on the shape moves with it, evenly spaced. When a shape is selected, the Set tab lets you:

- spread people over the whole shape, or stand them an exact number of steps apart
- change who stands where, for example "Easiest walk" or "Keep neighbors"
- change it to another kind of shape

To take someone off a shape, drag them away from it. To let a whole shape go, choose Arrange, then Release form.

### Exact spots

Click one person to see their dot in words, such as "2.5 steps inside the 40, 4 steps in front of the front hash". You can edit those words to move them.

The arrow keys move the selection one grid step at a time, or four with Shift. When nobody is selected, left and right step through counts instead, and up and down go through the sets.

### Tidy up

These are on the Arrange menu, and in the right-click menu of the chart when people are selected:

- **Cover and dress** (Cmd+D) straightens rows and files.
- **Spread evenly** (Cmd+E) makes the gaps equal.
- **Mirror across the 50** (Cmd+Shift+M) flips the selection to the other side.
- **Snap to grid** (Cmd+G) puts everyone on whole steps, or whatever grid you chose.

You can copy spots from one set with Cmd+C and paste them into another with Cmd+V.

## Decide how people move

By default everyone walks straight to their next dot and arrives on the last count. To change that, go to the set they are moving into, select them, and look at the "Into set" part of the Set tab.

- **Curve** bends the path.
- **Follow** is follow the leader. Press F, click the leader, click along the path, and double-click to finish. Everyone behind walks the same ground.
- **Gate** swings a line around a point. Press G, click the pivot, then drag around it.
- **Wait first** and **Arrive early** hold people at the start or the end of the move.
- **Ripple** makes each person leave a little after the one before. Use whole counts if people are going to count it.

If the step size is too big, the panel offers the number of counts that would make it a normal march.

To make someone pass through a certain spot on a certain count, click that count in the track, then drag them on the chart. That adds a stop to their path.

When two groups cross badly, select them and choose **Find the easiest paths**. It tries different people on the same spots until the walks are short and nobody collides. The picture stays the same.

## Change counts

Drag the line between two blocks on the count track to take counts from one set and give them to the other. Hold Shift to push the later sets along instead. Right-click a block to split it, insert or remove counts, rename it, or make it a subset such as 15A.

If you think in tables, open the **count sheet** (Cmd+Shift+C). Every set is a row with its counts, hold, letter and who moves. You can type in it and paste from a spreadsheet.

## Add the music

Open the Music tab and drop your recording on it, or choose **Choose a recording**. It reads mp3, wav, m4a, aac, flac and ogg.

Press **Find the beats**, then play with the metronome on. If the clicks are twice too fast or too slow, press Half or Double. If count 1 is a beat off, use One earlier or One later. If the recording speeds up and slows down too freely for that to work, choose **Tap along** and tap the beat yourself.

If your arranger can send MusicXML or MIDI, import it for the bars, rehearsal letters and tempo.

With no recording, set a tempo and add tempo changes where you need them. A change can happen at once or slide to the next one.

## Check it can be marched

The Check tab lists steps that are too big, people who come too close, and anyone off the field. It keeps up as you write, and the tab shows how many problems there are.

Click a problem to go to the people and the count where it is worst. Under it are repairs you can try, such as more counts or easier paths. If you did it on purpose, choose **I meant this**.

"Worth a look" is gentler advice, such as an uneven gap in a line. It never means the drill is wrong.

Limits for the whole band are at the bottom of the tab. A person who needs smaller steps can have their own limit in the People tab.

## See it from the stands

Choose **Stands** at the top. Drag to look around and scroll to move closer. The buttons along the bottom move you to the press box, the director's spot, the front row, the sideline, straight overhead, or behind one performer's eyes. **Both** shows the chart and the stands together.

Uniform and flag colors are in File, Show settings, Uniform.

## Tell people things

In the Notes tab, write a note for the set you are on and choose who it is for: everyone, the winds, the percussion, the guard or one section. Each person's dot sheet has only the notes meant for them.

Press P to sketch on the field with the pencil. Pencil marks do not print unless you ask for them.

## Hand it out

**Print** has everything on paper, along with video, pictures and data:

- **Dot cards**, up to four on a page, in an order that stays right after you cut the pile
- **Drill charts**, a page for each set
- **Storyboard**, the whole show on a few pages
- **Count sheet**
- **Video** of the chart or the stands, with the music
- **Pictures** for slides and messages
- **Data** as a spreadsheet or an OpenMarch file

**Send to performers** makes one file that opens in any phone's browser. Each person picks their name once and sees their own dots, their notes and an animation. It works with no signal, so it is safe to rely on at practice.

## Change the show in the middle of the season

First, open the Versions tab and mark a version each time you hand out dots. Then you can see whose dots have changed since, and print only the cards that did.

When people come and go, open the People tab:

- **Someone left** shows what each fix would do to every set, such as closing the gap or leaving it for someone new.
- **Someone joined** finds them a place.
- **Trade spots** swaps two people from the set you are on.
- **Switched instrument** moves someone to another section.

Nothing changes until you choose **Apply to the show**.

## Run rehearsal

Choose View, then **Rehearsal mode** (Cmd+Shift+R). The window fills with the set number, the counts, the notes and a large field that can be read from a distance.

- Press Space to run the move. It counts off, plays, and stops at the end of the set.
- Press 1, 2, 4 or 8 to choose how many times it repeats. "To walk back" leaves time between repeats.
- Left and right change the set. So do Page Up and Page Down, which most clicker remotes send.
- Up and down change the speed.
- "Show me" makes one section stand out, with their labels.
- Sunlight and Dark change the colors for the light you are in.
- Escape leaves, and puts your metronome and speed back as they were.

## Save, and get things back

Cmd+S saves the show as one .coverdown file with its music inside. Copy it or email it like any other file.

- Undo goes back 500 steps, until you close the show. The undo list in the Versions tab jumps straight to any of them.
- The last 20 saves of each file are kept on your computer, under "Earlier saves of this file" in the Versions tab.
- If the app or the computer stops suddenly, Coverdown offers your unsaved work the next time you open it.

## When something is not what you expect

- **People will not move the way I drew.** Look at which set you are on. A move belongs to the set it arrives in, so you cannot give the first set one.
- **Dragging someone changed their path, not their dot.** The playhead was between sets. Undo, click the set's block, and drag again.
- **The arrow keys move people instead of the playhead.** Someone is selected. Press Escape, or hold Option with the arrows.
- **One person will not stay where I put them.** They may still be on a shape. Drag them off it, or release the form.
- **The clicks drift away from the recording.** Find the beats again, or tap along through the part that drifts.
