# Träumerei, hummed

Alfred Grünfeld's 1905 Welte-Mignon recording of Schumann's _Träumerei_ (WM 225), played from the
roll's reconstruction (`/mpm/`), with the inner voice of a pianist humming along: rendered by
VocalTractLab, ahead for every setting of the fader and in the browser for any other, at any degree
of elaboration: from a quick sketch, the humming alone,
then the harmonies in half notes and in quarter notes, gone through in a hurry, the humming loud over
them, to the piece itself as the reconstruction sets it down, the humming under it.

<https://welte225.org/>: the site's front page. The page is the repository's root `index.html`;
it loads everything else from here (`<base href="/hummed/">`), and `/hummed/` itself sends
visitors on to it.

The page shows the hum's spectrogram filling the window, in red, scrolling under a playhead, and
under it the piano's in a blue grey (below). Over it, on
the left, one fader, elaboration, which sets what is heard and how refined it is (below); on the
right, the transport. Moving it takes the setting under it over at once, crossfading into it at the
same place in the score, the sound and the picture alike (_The crossfade_, below). The page is titled as the reconstruction is: the comment in the MPM's metadata, read
from `/mpm/performance.mpm` (`src/shared/mpm.ts`; the HTML carries the same text for readers
without scripts and for link previews, and a test keeps the two equal). A small info button opens
a card with that title, the author, the year and the DOI (a placeholder until one is minted), links
to the overview of the site's projects (`/overview/`) and to the source, and the credits; small
info button beside Elaboration explains it, and a chevron beside that opens what the fader sets,
each on its own (_The details_, below). A gear beside the info button opens the settings: which
piano plays (below). The cards are native popovers: closed until asked for, and closed again by
Escape or a click anywhere else.

The strip is drawn at most once in an animation frame, and in every frame while the playhead moves
or settings blend (`src/page/redraws.ts`); never while the page is hidden. A frame is drawn only if
it would look different (`frame.ts`): the strip has scrolled, columns have come within the stretch
in view, the piano is shown otherwise, or the settings that sound weigh otherwise. The transport reads its position from the audio clock, which the page
sees advance a buffer of the sound card at a time (9 to 20 ms from frame to frame where a frame
takes 16.7); the playhead is drawn carried on by the frames' own times and only gently towards the
clock (`glide.ts`), and exactly where the transport is when it rests. Drawing may take half of the
main thread's time: with a graphics card that is every frame (half a millisecond each); where the
browser rasterizes the canvas itself (headless Chromium: 5 ms a frame at 1280 × 720), frames are
left out evenly, down to 20 a second. A worker's message is written into the spectrogram's tiles in
one piece (`strip.ts`), and the readout only where it changes (`readout.ts`): the slider, while it
plays, when its thumb would move by a pixel. (Drawn anew for every message and every tick of the
transport, the same picture was drawn up to 39 times in a frame while the voice streamed in, and
moved 20 times a second while it played.)

The spectrogram comes in two styles (`src/shared/spectrogram.ts`): the full one (70 Hz to 4.5 kHz,
in decibels), and the melodic range after Sonic Visualiser's "Melodic Range Spectrogram" (40 Hz to
1.5 kHz, an 8192-sample window, in linear amplitude, so the sung line and its octave stand out
and the rest falls away). The page shows the melodic range; `?spectrogram=full` shows the full one.

A column costs little: the worker transforms only what the rows read (`src/worker/fft.ts`). The
8192 samples under the window go in pairs through a complex FFT of half the size, which stops at
blocks of 512 bins (the melodic range reads the lowest 280 of 4097), and each bin wanted is summed
from the eight blocks directly. A magnitude is taken once for every bin, and the greys of the
decibel scale and of the piano's come from a table that leaves the levels at which a grey changes
to the formula (`src/worker/greys.ts`). The pixels are those of a plain FFT over all bins with the
formulas applied to every row: over the whole piece in both styles and a recording of the piano at
48 kHz, not one of 17.9 million differs. A column takes 0.06 ms where it took 0.42 ms.

Under the humming the page draws the piano, the part the elaboration lets be heard, as present as
it is heard: the reduction or the version of the piece the fader has there, from the half notes at
the bare end to the piece at the top. It is the spectrogram of the sound that plays: the Pianoteq recording of the
setting, or the sampled grand, which plays the part ahead of time for it (an `OfflineAudioContext`;
an instrument over MIDI has no sound in the page, so the page's own piano stands for it). A worker
of its own draws it (`src/page/piano-picture.ts`, `src/worker/picture.ts`), from a little before the
playhead on, in the same rows as the voice, in the melodic range as the amplitude to the power of
0.7, so that a key is seen while it sounds and not at its strike alone. The humming is drawn over
it, so where both sound the humming is what is seen. The settings switch the piano's picture off.
The same worker draws the voice of a setting rendered ahead from its decoded sound, in the voice's
own rows and scale: the very columns a voice worker draws from the sound it renders, chunk by chunk
(a chunk is cut where the voice is silent, and rendered on past its end for the columns that reach
beyond it; `test/pictures.test.ts` holds the two to the pixel). Coded as MP3, the humming at 0 draws
in the melodic range within 8 greys of 255 of its rendering (0.06 on average); in decibels, the full
style shows the coding's noise in the quietest stretches. A picture is kept for every setting that
sounds, and drawn ahead for the three settings nearest the fader that are ready, from where the
playhead is in each, so that one crossfaded into has its picture already; those in view are drawn
first, a voice before a piano. (The sampled grand plays a part ahead in seconds, in a headless
browser in tens of them; one setting's at a time is asked for ahead.)

The settings also show the reconstruction's instructions (`src/shared/instructions.ts`,
`src/page/instructions-view.ts`): a panel at the top left that lists, for the moment at the
playhead, the calls of `/mpm/work.json` that hold there, by dimension: tempo, rubato, dynamics,
accents, articulation, arpeggio, pedal. Each is named by what it wrote into the MPM (a tempo's
course in beats a minute, a dynamics curve from where it begins to where it arrives, a pattern
with its scale) and is a link that opens MPM Desk's viewer at that call
(`https://mpmdesk.welte225.org/#<id>`, where `https://welte225.org/mpm/<id>` sends on to), pausing
the page. A call holds over the range the work file gives it, and is listed for 1.2 s at least,
so that an arpeggio, which is one moment of the score, can be read and clicked. A pedal's press
holds for as long as the pedal stays down, up to the call that lifts it. Of the tempo, the
dynamics curves, the rubatos and the accentuation patterns one holds at a time, as in the MPM's
maps: a call holds up to where the next of its name begins, and is listed no further, its 1.2 s
included (gone through fast, a tempo of a beat was listed with the next). A call fitted again
later, whose elements a later call of its name wrote anew, is not listed: the MPM has what the
later one wrote (three tempos and fifteen dynamics curves). The calls
without a range (the choice of the take, the velocity mapping, the stylization of the ornaments,
the dynamics gradients, the merged patterns, the grace notes, the metadata) are of no moment in
particular and are not listed.

Under a rule, apart from the instructions, the panel lists the corrections of the source: the
calls that changed what the roll was read as before anything was fitted to it (`Modify`, a note's
velocity, "Velocity −6"), each a moment, held as long as an arpeggio.

The panel lists what is heard (`performedOf`, `src/page/mix.ts`): over the harmonic reductions,
which take of the MPM its tempo, dynamics and arpeggios alone (below), only those three rows and
the corrections; the piece's where the piano plays it or the voice follows it. Over the
reductions an arpeggio is listed where they roll a chord as it (`overReductions`), not where the
piece does: at every strike that takes it, the quarters rolling a chord again on each. The worker
sends where (`rolls` in the plan, from `reductionMpm`: each strike's date and the xml:id of the
piece's ornament it is rolled as); a few of those ornaments are no arpeggio but a dynamics
gradient, which shapes the chord's loudness alone and is listed nowhere. Both choices are
remembered between visits; the instructions are off until asked for.

## What is hummed: a reduction for a pianist's voice

A pianist humming along is no singer: about an octave, low, and a breath wherever the line changes
hands. `reduction/reduction.mei` is what is hummed, written as its own MEI: one bass staff,
122 notes from E2 to A3 (mostly F2 to G3), each pointing with `@corresp` to the note of
`/mpm/transcription.mei` it comes from (the repeat's notes as `…-rend2`). That is how the
performance reaches it: a sung note takes its onset and dynamics from that piano note and, where
it is the whole written note, the piano's release too. The page reads the MEI itself; edit it and
reload.

![the reduction](reduction/reduction.png)

The draft (`reduction/draft.py`) is a list of choices read from the score and from Grünfeld's
playing: which voice to follow from where, an octave shift where the range needs it, sung pedal
notes where the harmony holds still, rests to breathe, and air in two places. It has since been
edited by hand (in MuseScore), with fewer rests and no air.

- **A (1–8):** the opening motif, its F an octave down and E F A two octaves down; the melody's
  C5 F5 F5 two octaves down, then the tenor's answer from C3 (2–3); the tenor's A2 G2, then the
  end of the bass walk Grünfeld leans on (4); F2 held under the restarting melody (5); the
  melody's A5 G5 F5 E5, two octaves down (6); the tenor's rise D3 F3 G3 A3 (7); the bass (8).
- **A repeated (1′–8′):** the melody itself, two octaves down, to its G4 at the end of 3′
  (1′–3′); the tenor's A2 G2, then the bass walk from D3 (4′); F2; in 6′, under the climb to A5,
  C♯3, the third of the A7 that the piano leaves out (it follows the bass's A3); then as in 7–8.
- **B (9–16):** F2, then the melody at mf, two octaves down; the tenor C3 D3 F♯3 G3 … (10–12),
  its D3 held through the quiet turn in 12; B♭2 over Grünfeld's low B♭1 (13); G2, A2 under the
  climax, C♯3 (14); D3 C♯3 D3 B♭2 (15); the ritardando A2 B♭2 C3 (16).
- **A and the close (17–24):** as before, with F2 pedal notes, the one in 17 held into 18 and
  followed by the bass's B♭2 (its grace note before the beat, sung on the beat with the F3 it leads
  to); the tenor's A2 G2 (20); the melody's A5 two octaves down, then D3, under the fermata (22);
  the last F2 held to the end.

What the MEI says, and how the voice reads it:

- **Rests** are where the voice stops, and it breathes in each of them: 8 (a rest after a rest
  is one). Because a rest is a score position, the tempo times it: a breath in a slower passage
  lasts longer. The dynamics set a breath's depth: a deeper, audible intake before a louder
  stretch. The MEI marks no breaths.
- **Breaths in the line** are found as the voice is rendered (`findBreaths`,
  `src/hummer/melody.ts`), from how the performance goes at that elaboration. The voice breathes
  no sooner than 2.5 s after the last breath (set by ear in the tuner) and, where it can, no later than 10 s. A breath costs
  0.5, and up to 0.8 more the sooner it comes after the last; what speaks for one there weighs
  against that:
  - the MPM turning back up within a quarter before the note (`turningPoints`,
    `src/hummer/performance.ts`): a dynamics instruction that rises, or starts higher, after one
    that fell (0.6), or a tempo instruction that does so (0.4). Only these valleys count, since a
    breath at the top of a swell would cut the line at its height. The tempo turns about every
    half bar, the dynamics less often, so a turn of the dynamics counts for more;
  - the voice inward there anyway (up to 0.6, as far as its presence is low before these
    breaths are taken);
  - room in the performance (0.4): a gap of 140 ms or more before the next key, or the pedal
    lifted at the end of a note of a second or more.

  The choice that gains most is found by dynamic programming. Most breaths lie where both maps
  turn or where a pedal note begins (3:2, 8:3, 12:4, 15:4.5, 17:1, 18:2); a few, where 10 s would
  otherwise pass, at a weaker place, where neither map turns. Where the last edits by hand took rests out, it
  still breathes at two of those places (1′, 23) and near a third (4). The note before such a
  breath ends a quarter of its length early (0.15 to 0.35 s), and before a rest 0.12 s early, never
  in less than half the time it has before the next. The weights were chosen by looking at where
  the breaths fall in this piece, not measured; a flat cost had the voice breathe every 2.5 s where
  it could, and a cost that fell to nothing at 8 s had it wait for the limit.

- **Pedal notes** (`@type="pedal"`) are held to their written end, not to the piano key's release.
- **Air**, which the reduction no longer has, is written as x noteheads, `@type` `air-teeth` or
  `air-lips`. It is breathed out as a
  sigh through the nose (`AIR_OUT`, `src/hummer/gestures.ts`): the lips stay closed and the velum
  low, as in the hum; the glottis opens early by its lag, so that the sigh starts voiceless; the
  lungs push for 60 ms and let go within 0.45 s, however long the air is written. Above 200 Hz,
  where breath is heard, it lies 20 to 35 dB under the hum around it. Written as a hiss at the
  teeth or the lips (an s, an f), with the lips bursting open from the hum, it sounded comical;
  as a longer, stronger sigh it still sounded like a bus's hydraulics; long passages of air (3–4 s,
  in 6′ and over the fermata) were taken out.
- Ties join notes; a rest after another rest extends it; `<beam>` is looked through. A chord
  or a tuplet is refused: the voice sings one note at a time.

After changing the reduction, run `npm run calibrate` (below) so the new notes are as loud as the
dynamics ask; until then they sound uncorrected, which is close.

## Elaboration: the humming, the harmonies, the piece

The fader goes from a sketch of the piece to the piece itself. What it does is a table of points
(`ELABORATION`, `src/shared/shape.ts`; `figures/elaboration.tex` draws it), set by ear in a tuner: a
page that renders with this code, its values set directly, point by point. At each point the table
says what the piano plays and how loud, how exaggerated, how fast and how inexactly; what the voice
follows and how loud, how exaggerated its own gestures, how loosely on pitch and how readily heard.
Between two points a number follows a monotone cubic through them (`monotoneCubic`,
`src/shared/math.ts`: smooth, and never beyond two neighbouring points between them); what the piano
plays and what the voice follows hold from their point to the next. A point that is a **step** holds
all its values up to the next point: that stretch of the fader is one setting, and the fader goes
back to the step's point when it is let go within it. Along the fader, in seven equal stretches:

- **Halbe**, from 0: the harmonic reduction in half notes (`reduction/halves.mei`), running evenly,
  a chord on every half note or held over two, as it was first drafted, without its appoggiaturas,
  gone through in a hurry (×2.4), the humming loud and loose over it;
- **Begleitung**, from 0.14: the accompaniment, every chord where the piece has it
  (`reduction/harmonies.mei`), ×1.5, the voice singing the melody itself (below);
- **Viertel**, from 0.29: the reduction in quarter notes (`reduction/quarters.mei`, made by hand from
  the accompaniment), exaggerated most (×1.7), the voice humming over the piece; from 0.43 the same
  at Grünfeld's tempo, the voice humming over the quarters;
- **Stück/8**, from 0.57: the piece with every note of every voice struck again on every eighth while
  it sounds, slower than Grünfeld (×0.8);
- **Stück/16**, from 0.71: the piece with its melody alone struck again on every sixteenth, slower
  still (×0.7), the humming all but gone;
- **Stück**, from 0.86: the piece as Grünfeld plays it, at his tempo, a little exaggerated (×1.098).

No point is a step at present. The half notes are also there struck again on every quarter
(`halves on quarters`), and the quarters on every eighth (`quarters on eighths`), for the tuner;
the table does not use them now.

The reductions are the harmonic reduction. The MPM's tempo and dynamics apply to them as they are; its
rubato, accents, articulation and pedalling do not (`reductionMpm`, `src/worker/reductions.ts`).
One of them can keep the pedalling: the accompaniment, whose chords stand where the piece has
them, is played with the MPM's sustaining and soft pedal, moved as in the piece (they keep to the
tempo, as a reduction does), wherever instructions of the MPM are brought out, which is how the
described page plays it (`PEDALLED`, `src/worker/materials.ts`). As the table has the setting by
itself, which is what this page plays from the plans and recordings rendered ahead, it is not
pedalled; `asItIs` there would make it so, and the plans of 0.15 to 0.25 and the piano's
recordings would have to be made again.
Each chord is rolled as Grünfeld rolls it where it stands in the piece: `reduction/harmonies.mei`
has every chord where the piece sounds it (below), and each chord of the half notes, and of the
quarters, is found there by its notes (`placesInPiece`: the most alike near its place, an appoggiatura written out there,
never before the chord before), the arpeggio there moved to it (in ascending pitch where the piece
names its notes). A reduction struck again strikes a chord first where it is written, by the same
note ids, and rolls it again at every strike (`strikesInPiece`). The MPM gives its arpeggios in ticks (the
grace notes alone in milliseconds), so a roll lasts as long as its stretch of the score takes at
the tempo where it is struck: the same chord rolled on four quarters of bar 5 takes 203, 252, 278
and 160 ms at the MPM's tempo, slowing into the third beat and moving on. Each reduction has an MPM of
its own, with arpeggios only where it strikes: one dated where a score strikes nothing espressivo
gives to the next chord it does strike.

What the voice sings over them is chosen from the melodic reduction (`harmonicLine`): for each chord
of a reduction as written, the note `reduction/reduction.mei` sings where that chord stands in the
piece (in a rest, the next to come before the next chord, else the last), held until the next chord,
and held on where it is the same; each follows the lowest note of its chord, which a roll strikes
first. Over a reduction struck again it sings the same, held, not again on every strike, and follows
its strikes, so that it is rolled as the piano rolls them (a strike takes held notes with the chord,
which roll with it). Over the piece it hums the melodic reduction, as below. Or it sings the melody
itself (`melodyLine`, `src/worker/repeats.ts`): the piece's top voice, the transcription's upper
layer of the right hand (its ids in `data/melody.json`, `npm run melody`), the highest note where it
strikes a chord, each held to the next, two octaves down, following the piece's performance.

The piece struck again (`gridRepeat`, `src/worker/repeats.ts`): a note strikes at its own date,
then at every multiple of the grid's unit while it sounds; a grace note, or a note no longer than
the unit, as it is. On the eighth every voice is struck again, on the sixteenth the melody alone.
It is played with the piece's whole MPM, rubato, pedal and all (`repeatedMpm`). Where two notes or
more are struck again together and the MPM rolls nothing there, the chord is rolled between the
chord rolled before and the one rolled after: as far from each as it stands from it, its spread
(offset, length, intensity) and the velocities across it morph from the one into the other (halfway
from the roll at 720 to the one at 1440, the strike at 1080 spreads over 146 ticks, halfway between
179 and 113); after the last chord rolled, its roll. A key is struck at velocity 1 at the least: a
morphed gradient, exaggerated, can take a quiet note below nothing.

`reduction/harmonies.mei` is the harmonic reduction with every chord where the piece sounds it.
Drafted to a steady pulse of half notes (now `halves.mei`), it had moved many of them off their
beats; they are back (the repeat as the first time):

- on the second beat where the harmony changes there: the B♭ of bars 2 and 18, the C7 of 3, 19,
  23 and 24, the C of 4 and 20, the A7 of 6, the D7 of 10, the A7 of 14, the G of 22, the chord
  before sounding until then, tied over the bar line where it has to be;
- the C minor of 10 and the G minor of 14 on the second eighth of those bars, no longer in the
  second half of 9 and 13;
- a chord that moves on within its harmony where the piece moves: mostly on the last eighth, in 6
  an eighth after the third beat, in 16 on the fourth;
- the appoggiaturas of 10, 14 and 22, once grace notes, written out: the top of the chord on the
  second beat, resolving where Grünfeld resolves them.

It is played as the accompaniment, and it tells where each chord stands. espressivo converts the MEI to scores
(MSM) as it converted the piece's; grace notes, which the converter leaves out and reports beside
the score, are put back, a thirty-second each, the last just before the note they lead to
(`src/worker/harmonies.ts`; the half notes have none: their appoggiaturas are not played).

The fader (`src/page/mix.ts`) sets the gains as the table has them: the piano −3 dB at the bare
end, 0 dB over the accompaniment, −1 dB over the quarters, 0 dB at 0.43, −1 dB where the piece comes
in struck again and 0 dB from 0.71; the humming −6 dB at the bare end, −4 dB singing the melody,
−8 dB over the piece at 0.29, −20 dB over the quarters, −24 dB at 0.57 and −52 dB from 0.71. The page plays both of the piano's parts all the time, each into its own gain, so passing
from a reduction to the piece crossfades between them, even in the middle of a chord. The fader has a gap wherever what the
piano plays changes (`BORDERS`, drawn by `main.ts`).

The table also sets how exaggerated the performance is (espressivo's `exaggerateMpm`), the piano's
and the voice's apart:

- the piano (`pianoLevel`): ×1.4 at the bare end, ×1.5 over the accompaniment, ×1.7 over the
  quarters, as raw as it gets, ×1.4 at 0.43, ×1.3 over the piece struck again on the eighth, ×1.1 on
  the sixteenth and ×1.098 at the piece itself;
- the voice (`voiceLevel`), its own gestures, the dynamics, the articulation and the rest: ×1.5 at
  the bare end, ×1.1 singing the melody, ×1.3 at 0.29, ×1.15 over the quarters, ×1.2 at 0.57, ×1.1
  from 0.71; in timing it is the piano's, so that the two strike together.

(At Grünfeld's tempo ×2 sounded extremely unnatural, ×1.6 still too much; gone through twice as
fast, ×2, twice as fast and 100 ms were chosen by ear for the humming at the bare end, with the speed,
the exaggeration and the imprecision on faders of their own. The fader then went by formulas: the
piano's exaggeration a bell from none in the half notes to ×2 where the piece came in, everything else
falling from the bare end, the hurry from ×2.5. In the tuner, point by point, the voice was for a
while alone at the bare end, humming the piece's line, and the two harmonic reductions were one
setting each; then the half notes came back to the bare end, and the steps went. Then the
accompaniment, the quarters made by hand and the piece struck again came in, the melody sung, and the
seven settings were spread evenly over the fader.)

Every tempo of the MPM, exaggerated, is multiplied (`tempoFactor`, `atTempo`): what it starts at and
what it moves to, ×2.4 at the bare end, ×1.5 over the accompaniment, ×1.1 at 0.29, ×1 at 0.43, ×0.8
over the piece struck again on the eighth, ×0.7 on the sixteenth and ×1 at the top, for the piano
and the voice alike, so they
keep the same onsets. What is counted in ticks (the rubato, a ritardando's course, how far a chord is
rolled) is as it was, only sooner over; what the MPM gives in milliseconds (its grace notes) stays as
long as it is. A roll is exaggerated with the rest, and can strike the note the voice takes from it
hardly after the note before. The voice keeps its line in order (`SUNG_AT_LEAST`,
`src/hummer/melody.ts`): it takes such a note up 90 ms after the one before. At the points, the
half notes last 1:12, the accompaniment 1:57, the quarters 2:46 and 2:52, the piece struck again
3:33 on the eighth and 3:55 on the sixteenth, the piece 2:43 at the top: the exaggeration slows it (a
tempo exaggerated slows down by more than it speeds up).

And the performance, once espressivo has made it, is struck less exactly
(`src/worker/imprecision.ts`, `IMPRECISION`): each date of the score comes early or late, each note
louder or softer, by the table's inexactness (one standard deviation: 50 ms at the bare end, 10 ms
over the accompaniment, 4 ms over the quarters, none from 0.43; in loudness 8.3 % of its velocity at
100 ms). espressivo performs the MPM's own imprecision maps, but not reproducibly
where notes share a date, and the piano, its harmonies and the voice must be off by the same amounts
in every worker and every render; so the amounts come from a hash of the date (and, for the loudness,
the pitch). A date is off by the same wherever a key is struck or let go there: a chord stays
together, the voice keeps to the piano, and two notes legato stay legato, a key let go as late as
the next is struck (keeping half its length at least). Moved as a whole, by the amount of the date
it was struck at, a note came apart from the next by up to a third of a second, and the voice sang
the line detached, with "d"s and "n"s. Its effort reads each note's velocity against the dynamics,
so it is as inexact in loudness as the piano. The pedal is not moved.

espressivo, strongly exaggerated, leaves a few notes of rolled chords with an onset at their tick
(`repair`, `src/hummer/performance.ts`). Such a note is put right before the imprecision moves it
(`repaired`): moved off its tick, it was no longer known for one, and the voice sang the C of bar 10
three seconds late, with a breath a bar long before it. The hummer's clock (score time to performed
time, `src/hummer/clock.ts`) goes through every onset that no roll moves and every pedal change;
where no such point lies within a beat (over the harmonic reductions, which take no pedal and roll
nearly every chord), the first note of a rolled chord stands for it. The onsets are moved where the
pedal is not: it keeps only points that go on from the last it kept, in both, so that it never
stands still. A note held on to the next ends where that one is struck, not where the clock reckons
(the last chord, rolled, came 2.6 s after it).

The voice keeps as loosely to the pitch as the table has it: its approximateness (below), 0.7 at
the bare end, 0.71 to 0.74 up to 0.57, 0.85 at 0.71 and loosest at the top (1), where it is all but
gone. The voice is rendered for the fader's positions only: within a step at the step's point, else
in steps of 0.05 on the fader's side of a border (`voiceElaboration`), so that what is rendered is
what is heard: 21 settings in all (`RENDERED`), each rendered ahead (_The voice rendered ahead_,
below).

### The crossfade

A setting that is ready takes over the moment the fader comes to it, while it moves, without
waiting for it to rest: one rendered ahead and decoded, or one the workers have rendered whole as
the visitor listened (`src/page/library.ts`). Whatever sounds fades out, from where it is, while the
new one fades in, equal in power: a setting still coming in when the fader moves on is taken down
from where it had got to, so that two, three or more sound at once while the fader is dragged, their
powers summing to one throughout (`src/page/blend.ts`). Each sounds in a lane of its own
(`src/page/lane.ts`): its voice, and its piano's two parts, each through the setting's own mix (as
loud as the fader had them when it was asked for), and all three through one gain, its weight, which
the page knows as the audio thread plays it (a series of linear ramps a few milliseconds apart) and
draws it by. So the gains of the humming and the piano blend as the settings do. A lane faded out
is let go of: its sound stopped, and the library free to let go of its setting.

Equal power holds for sounds with nothing in common. Two settings placed at the same tick share
much, the same notes struck together, alike in phase or opposite; between neighbours, over a
crossfade of 0.4 s, the two came out from −0.76 to +0.73 alike (the mean of their product against
that of their powers), and the sum from 3.3 dB quieter to 1.7 dB louder than two unrelated sounds
would be, in a stretch of 20 ms from 7.9 dB quieter to 2.5 dB louder (32 crossfades of seven pairs,
the voice rendered ahead and the sampled grand, in an `OfflineAudioContext` with the page's code).
Where the page has both sounds as buffers (the voice rendered ahead, and the piano's recordings
where they are of the performance as it is, or none where an instrument plays it), it measures how
alike they are over the crossfade, from one setting heard alone, and takes both gains by as much as
keeps the sum where two unrelated sounds would have it, within 3 dB either way (`correction`): so
corrected, the same crossfades came within 1.1 dB quieter and 0.8 dB louder over the whole fade,
and from 4.9 dB quieter to 2.9 dB louder in a stretch of 20 ms (how alike two are changes within a
crossfade). The sampled grand plays notes as they come, of which there is no buffer to measure:
with it a crossfade stays equal in power. Settings that sound the same, voice, piano and mix (0.9,
0.95 and 1), are not crossfaded at all: the one playing goes on under the other's name.

The one coming in is placed so that at the crossfade's midpoint it is at the same tick of the score
as the one going out, to the sample (`src/page/alignment.ts`): each rendering's clock maps its
time to score time, and its sound starts (`AudioBufferSourceNode.start(when, offset)`, the whole
voice as one buffer) at the context time where that places it, the piano's recordings and notes
with it. Played at different tempi, the two drift apart on either side of the midpoint, by as much
as the tempi differ there. The crossfade is made as long as keeps them within 10 ms of each other
wherever each is at a quarter of its level or more (the middle two thirds of an equal-power
crossfade: about where two notes struck together begin to be heard as two, and a sound 12 dB under
another hardly doubles it), 0.4 s at most, from there down by a sixth at a time, 10 ms at least: the
misalignment is piecewise linear between the bends of the two clocks, so its most is found exactly.
Between neighbouring settings at nearly the same tempo it is 0.4 s; from the piece at Grünfeld's
tempo into the half notes, 2.4 times as fast, 37 ms.

Where the crossfade begins is chosen too (`findCrossfade`). Where a note struck by the one going out
lies within reach of its midpoint (beginning no more than 50 ms later, at least 60 ms long and half
as long as it could be at once), the crossfade is centred on it, so that both strike it together
(the bends of a clock are the dates no roll moves, its onsets). Else it begins at once if the two
keep together there over 60 ms or more; else at the first place within half a second where they do;
else at once if they keep together there at all, however briefly; else at the first place where
they do within a second, or where they are least apart. Where the reductions pass through a figure
of grace notes in a few milliseconds that the piece spends half a second on, no crossfade keeps them
within 10 ms: there it waits. Over every ordered pair of the 21 settings, started every 50 ms through
the piece (1,145,226 starts, the page's code over the plans' clocks), a crossfade that only chose its
length left 922 starts over 10 ms apart, in 126 of the 342 pairs, the worst 157.5 ms (0.05 into
0.65 in bar 6′) and between neighbours 46.6 ms (0.55 into 0.6); placed as well, none is over 10 ms.
Half the crossfades begin at once, nine in ten within 10 ms, 99 in 100 within 0.36 s, all within
0.72 s; one in five is centred on a note.

While the fader is dragged, the crossfade is placed against the setting that came in last, and
each older one still heard has to be under a quarter of its level before it is further apart than
10 ms from any it is heard with (the one coming in, once that is at a quarter, the last one, the
other older ones): it fades out from where it is, in a cosine as short as gets it there by then
(`olderFades`), while the last one takes what is left of the power, the powers still summing to
one. A setting that is not ready is rendered once
the fader rests, from as far ahead as the last ones took to be ready, and crossfades in the same
way once it has sound where it begins to be heard (which lies before where it is at the midpoint,
where it comes in faster), over as much as 1.5 s (`CROSSFADE`); one whose recording does not load
is rendered so too, the first setting from the beginning. An instrument over MIDI cannot
fade: it is handed its messages only a quarter of a second ahead, a crossfade begins after what it
has been handed, and it switches from the one setting to the other at the midpoint, the keys still
down let up there.

A lane's timeline is fixed in context time once it is placed: where its voice, its recordings and
its notes are at every moment. Each is started where the timeline puts it (`src/page/timeline.ts`):
the page reads `currentTime` as it starts one, and one whose time has passed, or comes sooner than
three render quanta from now (8.7 ms at 44.1 kHz), starts then instead, as far into its sound as its
place has passed, so that it is heard where it would have been and not late. A note of the sampled
grand comes in so, part-way through; one already over by then is left out. So that none has to, the
notes are handed over two seconds ahead (`LOOKAHEAD`): with the CPU slowed four times in Chromium,
the page's thread went as long as 1.4 s without a call to the audio graph. A crossfade whose
beginning has come too near by the time its ramps are set (the page's thread held up while it was
made) is made again from then, so that its weights are heard as placed. A pause stops everything
at an explicit context time, those three quanta ahead, and keeps where the playhead is then as the
place to go on from: playing on starts there, to the sample.

Measured in Chromium as the page plays (the sampled grand; every call to the audio graph logged, the
output kept sample by sample): each voice heard alone lies within half a sample of where its start
put it (70 lanes). Through the clocks, at every crossfade's midpoint the two are within 0.03 ms,
and wherever both are at a quarter within 9.8 ms: neighbours, the half notes into the piece struck
again and back, after a seek, at the grace notes of bar 3 (before, 39.7 ms there), and in drags of
moves 30 to 140 ms apart, in which three settings at a time are heard at a quarter or more, every
two of them within 9.6 ms (before, 29.7 ms) and their powers summing to 0.999 to 1. With the CPU
slowed four times, the same, no sound started after its time and no note late (before, as many as
86 starts in a run after their time, notes by up to a second). A pause and a play go on from the
sample where the pause stopped the sound (before, a render quantum was heard twice now and then).

With every setting's voice replaced by a click every 30 ticks through its own
clock, each lane's voice tapped as it leaves the lane (an `AudioWorklet` keeping every sample with
its frame): each click of the one coming in lands within 0.02 ms of where the clocks put it against
the one going out, and at the midpoint the two are within 0.02 ms of each other; the same code in an
`OfflineAudioContext` at 44.1 and 48 kHz, crossfades retargeted 50 to 300 ms after they began,
within 0.06 ms.

While settings blend, the strip draws each in its own time, its voice and its piano as strongly as
it is heard (its weight times the ink of its mix), along an axis that is theirs blended by their
powers: each setting's score positions where the blend puts them, the bar lines too, so that the
picture goes over from the layout of the one going out to that of the one coming in, aligned at the
playhead. Moved while paused, the fader blends the picture alone, over a quarter of a second.

The library decodes the voice at the rate it was rendered at (an `OfflineAudioContext` at 44.1 kHz,
whatever the sound card's), finds it in the decoded sound (`alignVoice`), and keeps the decoded
buffer as it is, with where the voice begins in it: copied out, the voice of four minutes held the
page's thread up for a tenth of a second, and a crossfade's start with it. For the same reason a
picture's sound goes to the worker that draws it in pieces of two seconds, which it draws from as
they come, and the sampled grand is handed the notes it plays ahead a few hundred at a time. It fetches every setting's files ahead (a phone, only those around the fader), and decodes the
setting the fader is at and its neighbours, three on the side it travels to and two behind, as far as a budget allows: 640 MB on a
computer, 320 MB where the browser says it has 4 GB, 192 MB on a phone. A second of a setting costs
172 kB of voice, 188 kB of the piano part heard (a Pianoteq recording at 48 kHz) and 288 kB of its
two pictures: the longest setting 147 MB, the shortest 45. So a computer keeps the setting playing
and three long ones around it, or thirteen short ones; a phone one long one, or four short. Beyond
the neighbours, the settings heard last are kept while they fit, and the one heard longest ago goes
first; what sounds is never let go of, and once it has faded out the library lets go of what no
longer fits. The voice at 0.9, 0.95 and 1 is the same, and decoded once; settings that sound the
same share their pictures too.

`test/player.test.ts` drives the transport with an audio graph made up for the test, whose clock
it moves on, and the plans of `voice/`: a setting faded out is let go of; one rendered as you listen
takes over wherever the playhead is when it is asked for; one whose recording does not load is
rendered, even the first; one rendered whole before the playhead comes to where it was asked for
still takes over; settings that sound the same go on into each other without a crossfade; a drag
of moves 20 to 140 ms apart keeps every two settings heard at once within 10 ms, their powers
summing to one; a start the page's thread came to late is heard where it was placed; a crossfade
whose beginning passed while it was made is made again, every ramp ahead of the clock; a pause and play
go on from the sample the pause stopped at. `test/alignment.test.ts` places crossfades through the
clocks of `voice/` (one at the figure of grace notes in bar 6′, where no crossfade begun at once
keeps within 10 ms) and fades older settings out in time; `test/timeline.test.ts` starts sources
whose time has passed.

### Wandering

The button with the double arrow beside the fader's name lets the fader glide by itself
(`src/page/wander.ts`): from the far right to the far left, then back, and so on while the music
plays, at an even pace counted in the music, two bars from one setting of the table to the next
(`WANDER_BARS`), so that each is heard as long however fast it goes: twelve bars from end to end.
Its ends are the first and the last point of the table (`WANDER_STOPS`: 0, 0.15, 0.3, 0.45, 0.6, 0.75
and 0.9); between them it goes anywhere, not in the fader's whole steps, so that the thumb moves
smoothly and the mix with it, and the voice rendered for each step on the way (every 0.05) takes over
from the one before as the fader comes to it, crossfading at the same place in the score, as in a
slow drag, the library having decoded the next ones on the side it travels to. Every 40 ms it looks
where the playhead is and moves on by as many bars as the music went on; not while paused, nor where
the playhead went back or leapt ahead (a seek: it goes on from there), nor while the setting it has
come to is neither heard nor ready (it waits there while that is rendered). Moving the fader, or
setting a detail apart, stops it.

### The details

Under the fader, a chevron beside its name opens what it sets, each on its own (`src/page/details.ts`,
collapsed at first): the flightiness (how much faster, how many ms off), the exaggeration (the
piano's and the voice's, both from where its slider stands) and what is heard (the humming, and
the piano's harmonies or its piece, one at a time, or neither; the harmonies are those the piano
plays, beside the piece the last it played before (the quarters); the piece is as the piano plays it
there, struck again or not). They follow the fader: their two sliders lie on its own scale, with
the same columns, so that they stand where it stands and move as it moves, and their readouts say
what that gives. One that is moved is set apart from the fader, until the fader moves again and
takes them all with it; the chevron carries a dot meanwhile, and the row set apart reads as the
fader does. A slider set apart is rendered as its own setting (`Setting`, `flighty` and
`exaggerated`: where it stands on the fader's scale, in the fader's steps; `shapeOf`,
`src/shared/shape.ts`), which neither the voice rendered ahead nor a Pianoteq recording is of: the
workers render it as you listen, and the sampled grand plays it. One set at
the fader's own step is no setting apart. What is heard is no setting: the voice and both parts of
the piano are always rendered, and the switches change the mix alone (`mixOf`): the part the fader
plays is as loud as the table has it, and one it does not play, switched on, at the piano's level,
−5 dB (the harmonies at the bare end, say). An instrument over MIDI plays the part that is heard.

## How the voice hums

For one elaboration a worker (`src/worker/worker.ts`) does this:

1. **The performance.** espressivo (`exaggerateMpm`, `performMsmToData`) performs the MPM twice:
   for the piano at its level, and for the voice at its own, both at the elaboration's tempo and
   struck as inexactly as it has it. The voice is the inner guide of the
   playing: a little more exaggerated than the piano, except in the dimensions that move
   notes in time (tempo, tempo shape, rubato, asynchrony, arpeggio spread and spacing, timing
   imprecision), which it shares with the piano, so the two keep the same onsets to the
   millisecond. A third rendering, with sub-note dynamics, gives the dynamics as a curve.
2. **The voice's decisions** (`src/hummer/vocal-map.ts`): a breath at each rest and wherever one
   is found in the line, sized by the dynamics; a scoop into each phrase (0.35 of what the
   recording measured, which sounded overdone: `BY_EAR`, `src/hummer/style.ts`, which also sets the
   pitch's wobble to 20 cents and lets a note fade 0.455 s before a breath) and a slight sag at its end (0.3 to
   0.8 semitones, scaled by 0.75 to 1.25 with the approximateness); between notes, what Grünfeld's
   fingers do: where the keys overlap by more than 30 ms the voice slides over half the overlap,
   within 15 ms it sings legato, a gap of 15–110 ms (or a repeated pitch) becomes a breath pulse,
   from 110 ms it stops, the lips closing before the note where they were open; a note that came
   out of a spread chord slides up from the chord's first note. The voice slides no further than a
   fourth: a wider step it breaks (`SLIDE_MOST`), silent for a moment before the note (90 ms, at
   most half of the note before), the velum shut behind the closed lips and, where the mouth is
   open, the lips closing, both moved in the tract states as the tongue tip is (the velum's
   gestures and the lips' took some 85 ms to close, and a dip of breath of 90 ms left the voice
   sounding, only softer); in the silence the pitch goes over, fast (a time constant of 12 ms: a
   tenth to nine tenths of the way in 67 ms), half way 35 ms before the note. A rest, a breath and
   a detached step are silent already; there the pitch goes over as fast. (Sliding, the pitch swept
   up to an octave and a half as the voice went on; across a rest, the voice came in half way.)
   Measured in the rendering, the voice falls 50 to 70 dB in a break and lands on the new pitch.
   The touch is also said with the
   tongue (`ARTICULATION.consonants`): a portato or a repeated note begins with an "n", the tip
   at the ridge behind the teeth for 80 ms while the hum goes on through the nose; a detached
   note with a "d", the same closure (at most 80 ms) with the velum shut, so that the voice falls
   silent and is released on the note, the lungs pushing again for 50 ms behind the tongue. The
   mouth opens rarely and slowly, and to an "a": where the dynamics smoothed over ±1.5 s pass 46
   on the roll's scale (fully at 49), over 3 to 4.5 s so as to be open at the peak, and it closes
   over 3.5 s once the dynamics have fallen back, both eased, so that the lips have no speed where
   they begin to move and where they stop: in 2 places (bars 9–10 and 13–14)
   under the piece, in 1 to 3 over the harmonies. The tongue goes first: from 1.2 s before the
   lips begin, behind them, to where the speaker's "a" has it (with the jaw and the hyoid; moved
   in the tract states, `TONGUE_A` in `src/hummer/articulators.ts`), and it is there while the
   lips are still all but closed; it leaves when they are all but closed again. Then the lips
   part, barely (the shape `ah`: that "a" with the lips 0.35 cm apart, not 1), and the nose
   closes as they do: the lips-open score has the velum shut. (The open shapes fitted to the
   recorded hum went half of the way from the hum's forward tongue to an "a", with the nose
   open: a nasal vowel between "ö" and "ä", with a resonance at 1.4 kHz, which bleated like a
   goat; and the lips parted on the hum's tongue. Before that, from 44, over 1 to 2 s at an even
   pace and closing with each phrase, the lips parted in 4 to 7 places and were heard to part;
   from 37.5 the mouth was open for a third of the piece.) The humming shape
   changes with each phrase, at pedal presses and in long notes. These decisions (the mouth, the depth of breaths and air)
   read the dynamics against the MPM's own range: its 10th to 90th percentile (19 to 32 in the
   reconstruction) is mapped onto the roll's (34 to 44), for which their thresholds were set, so
   the voice opens and breathes deeply in the piece's louder moments however soft its pianissimo.
   The glottis and the lungs follow the dynamics as they are: with the reconstruction's soft
   playing the voice stays breathy almost throughout (its folds half closed or more for under 2 s
   of the piece).

   The voice is heard where the performance moves (`src/hummer/presence.ts`). A pianist humming
   along sings the whole line inwardly; what comes out is what the playing does. At every moment
   of a sung note the voice asks how much the MPM's maps that govern it are moving, and takes the
   most of three: the dynamics changing, either way (6 units a second count as 1); the tempo
   changing, rubato and all, read from how fast score time passes (by 40 % of itself a second);
   an accent, a note above the dynamics curve in velocity (by 2), for 0.2 s after the note begins
   and then fading (450 ms). Change is read over half a second. From a movement of 0.6 on, all of
   the voice is heard (`THRESHOLD`: the dynamics at 3.6 units a second, the tempo changing by a
   quarter of itself); below a quarter of that, nothing; between, softly more. It begins to come
   0.2 s ahead and comes and goes through two lags, in over some 0.8 s and out over 1.1 s, so it
   does not set in: it swells with a hairpin or a turn of the tempo and sinks back where the
   playing holds still, in the tails of long notes and through even passages. The lung pressure
   follows (`FADE`, `src/hummer/gestures.ts`), falling evenly in decibels, 30 dB from the voice
   as it is down to nothing, the glottis as the dynamics have it: at half of the voice the sound
   lies some 17 dB under it. Movement is read by the second, and music gone through faster
   moves as much sooner without moving more, so the threshold rises with the tempo
   (`threshold`: the table's presence × the tempo, 0.86 at the bare end, 0.7 over the quarters, 0.49
   where the piece comes in, 0.18 at the top); the tuner set the presence low, falling towards the
   top, so that the voice is heard the more the more it recedes in level; and the more exaggerated
   the MPM, the more its maps move. Over the half notes the voice is heard (more than half of it) for
   74 % of what it sings, over the quarters for 78 %, where the piece comes in for 81 %, at 0.65 for
   87 %, under the piece as it is for 96 %; the breath before a phrase that begins unheard is
   drawn at 0.4 of its pressure.

   (Before, the voice sounded through every phrase at an even level and fell silent only in the
   tails of long, still notes, 6 to 11 times in the piece, dying away over 0.8 s and back within
   0.2 s. A first version of this one measured not movement but intensity, the dynamics' level
   and an impulse for every note, against a high threshold, and tired while it sounded: the voice
   was heard for a fifth of what it sang, far too little; and it came up with the folds swinging
   less while the lungs went on pushing, which sounded like a flute.) The calibration renders the
   voice whole (no threshold).

3. **Gestures** (`src/hummer/gestures.ts`): the pitch line; the effort, lung
   pressure following the dynamics within held notes (velocity^1.5, each note offset by its own
   velocity against the curve, corrected by the calibration) and the glottis from breathy to modal
   with loudness, the lungs pushing less where less of the voice is heard; two gestural scores,
   lips closed and lips open at their widest (`src/hummer/gestural-score.ts`), and the opening
   that blends them, eased from one amount to the next.
   The consonants are not gestures of the score: VocalTractLab sets a consonant's whole vocal
   tract to that of a prototype syllable, so jaw and lips would open for every "n" and "d", which
   made them all sound like "mä". Instead the tongue tip alone is moved, in the tract states
   VocalTractLab computes from the scores, to the speaker's alveolar closure in the /u/ context,
   easing in over 25 ms and out over 30 ms (`src/hummer/articulators.ts`,
   `src/worker/voice-states.ts`); jaw, lips and tongue body stay as the hum has them. Closures
   further back ("g", "ng") were tried on synthetic phrases and did not sound like themselves;
   they are not used.
4. **Sound** (`src/vtl/engine.ts`): VocalTractLab in WebAssembly turns both scores into tract
   states, and the tract states into sound, 110 samples (2.5 ms) at a time. The tube geometry is
   computed every 10 ms and only where the tract has moved by more than 0.03, and interpolated in
   between (0.03 dB from computing it every step, in the median); the closed and open tubes are
   blended by the opening, so the lips part gradually rather than with VocalTractLab's jump.

The pitch line holds every target still. VocalTractLab moves the pitch towards a target as a
fifth-order critically damped system that follows a sloped target exactly and then carries its
speed past the end of the slope: the slides and scoops that were written as slopes overshot the
next note by one to two semitones. A target that holds still cannot be overshot. Such a change is
half done 4.67 time constants (140 ms at 30 ms) after the target changes, which had put every new
pitch some 0.12 s behind the piano; each target now takes over that much earlier, so the pitch is
half way when the note is heard (or in the middle of a slide), plus a little that grows with the
approximateness. The dips of breath at pulses and stops are moved earlier by their own lag in the
same way (56 ms for the lungs), so that they land on the note. Within a note:

- A note led by a breath starts below its pitch: the scoop, held low, then let go.
- The note lands off its pitch by a random amount (sd 10 to 40 cents) and after 160 to 280 ms
  settles to a third of that, never quite on it.
- About it the pitch wobbles, a new random target every 125 to 200 ms (the measured 29 cents,
  scaled by 0.85 to 1.35), and a phrase's last note sags a little.

Each range runs from approximateness 0 to 1, and the time constant from 30 to 40 ms (VocalTractLab
allows at most 40). At 0.65, 300 ms into a note, the pitch is 12 cents off its note in the median
(27 at the 90th percentile), and half way to a new note 28 ms after it sounds. At 0 these are 26
cents (68) and 59 ms, at 1 8 cents (21) and 11 ms.

The page runs several such workers side by side (`src/page/pool.ts`; as many as there are cores
to spare, at most four); each loads VocalTractLab and the data as soon as it is there. The first
prepares a setting with the help of the next two, over channels of their own
(`src/shared/protocol.ts`): one performs the piano's two parts, which the plan needs and the voice
does not; the other performs the voice's dynamics while the first performs its notes, and turns the
lips-open gestural score into tract states while the first turns the lips-closed one
(`src/worker/prepare.ts`). With one helper it plays the piano and takes the open score; a worker
alone does it all. The first answers with the plan and goes straight on to the chunk that will be
heard first; once that chunk's first half second is out it hands a copy of what it prepared (the
tract states, some 27 MB) to each worker that has not got it, so that none prepares what another
has, and it keeps the last three settings it prepared: going back to one needs no preparation.

The voice is rendered in chunks (`src/worker/chunk.ts`): it is cut where it is silent, 250 ms after
the lungs have stopped pushing air, when it is some 100 dB down, so the chunks join without a seam.
They are handed out in the order they will be heard, from where playback is to the end and then
from the beginning, each worker getting its next a little before it finishes the one it is on, and
streamed to the page in blocks with their spectrogram columns, a chunk's first half second of sound
before any column. The piano's recordings of a setting are fetched and decoded while its voice is
prepared, and a change to a setting that is not ready starts the new voice as far ahead of the
playhead as the last changes took to be ready (0.4 to 1.2 s). Once the whole of a setting has come,
the page keeps it with those rendered ahead, to go back to at once. From the moment a new setting takes over, the playhead is reckoned in it (the barer
settings are shorter: reckoned in the old one's time, the new one seemed to be over, and playing
stopped), and a rendering that ends while another is on its way waits for that one.

Of the work, VocalTractLab's acoustics take six sevenths and its geometry a tenth; the spectrogram
adds a fortieth. One worker renders the voice 4.4 times as fast as it plays (in Node, on one core
of a cloud server: `npm run bench`), where it was 2.7 times; in Chromium on that server's four
cores, three workers render it 11.7 times as fast (the whole piece in 15 s, where it took 26),
and one 4.5 times (2.7). Rendering as you listen, the page can play 0.95 s after it asks for its
first setting (1.65 s), a setting changed while playing takes over after 1.1 s (1.8 s), and one gone
back to after 0.6 s (1.2 s); with the voice rendered ahead, it can play 1.1 s after it opens, and a
setting decoded takes over 15 to 30 ms after the fader comes to it (one not yet decoded, some 0.2 s).
The page (`src/page/`) plays the voice as it arrives, hands the roll and its harmonies, from the same performance, to the piano
chosen (below), and sends all into one small room: early reflections and a
stereo tail whose highs die sooner than its lows (1.6 s in the bass, 0.6 s in the treble), the
voice a little further in than the piano and after a 20 ms pre-delay.

espressivo 0.11, strongly exaggerated (from about ×1.8), leaves a few arpeggiated notes with
impossible times: an onset equal to the note's tick position or tens of seconds past the end, or
an end before the onset. `repair` (`src/hummer/performance.ts`) puts such a note back at the head
of its chord, and gives a note that ends too early a length, before the piano or the voice uses it.

## A take: the humming read back

`/take/` is a prototype of the other direction: not a voice made from the reconstruction, but a
reconstruction made from a voice. A few bars of the roll are played, the recorded notes themselves
(`/mpm/transcription.mei`), not the MPM; a listener hums along and taps the beat on any key. The
voice is read back into a body, and what the body did is brought together with the roll as calls
of MPM Desk. The premise: where an instruction begins and ends, and what happens between the
notes, is heard and felt before it is seen, so it is asked of the body, and the roll stays what
everything is fitted to.

The page (`../take/index.html`, `src/take/page.ts`) plays the bars with the bar before them (at the
beginning, 1.5 s of silence) and a second after, and records the microphone as it is (no echo
cancelling, no levelling) in an audio worklet (`capture.ts`). Sound and taps lie on the audio
context's clock: a block of the microphone by the frame it began at, a tap by the sound that was
being heard when the key went down (`getOutputTimestamp`). Headphones are needed, wired ones: the
microphone must hear the voice alone, and Bluetooth delays the roll by more than a spread lasts. A
take is saved as its sound and its timing (`take-1-4.wav`, `.json`) and opened again from them; the
calls are saved as JSON.

**The voice taken apart** (`body.ts`, `acoustics.ts`, `inversion.ts`). The body is VocalTractLab's
speaker moved by four things: the lungs push (pressure), the folds close more or less (from breathy
to modal, the speaker's `g00` to `g20`), they are tensed to a pitch, and the lips part (from the
hum's shape to the open `ah`, their tubes blended as the hummer blends them). The pitch is read off
the recording (YIN). The other three are found by synthesis: the model sings the take, and its
sound is held against the recording's frame by frame (5 ms), in level and in three bands, each
movement corrected by what it alone changes in the model: the lungs by the level (22 dB for ten
times the pressure), the folds by the band from 2.5 to 5 kHz against the one below 350 Hz (10 dB
from breathy to modal), the lips by the band between (16 dB from the hum to the "a"). Four rounds
bring the copy onto the take; the page plays it, with the roll or alone, so that the reading can
be heard. What a microphone cannot tell is left open and said: how loud the voice was (the
pressure is known against that of its loudest moments, set to 7000 dPa), and how the voice is
coloured (a real voice's bands are read against their own median, so the folds and the lips move
by what departs from it). Of a voice the model sang itself, the reading gives back the lungs
within 0.7 dB, the lips within 0.01 of their way, the pitch within 9 cents, the folds within 0.06
of theirs: they are the least certain, their band is faint and the lips colour it as they part.

**Movements** (`movements.ts`). From the tracks: the phrases and the breaths between them (a
silence of 180 ms or more; a shorter one is a stop within the phrase); the effort, the lung
pressure in decibels, carried over the dips that only begin a note (under 0.3 s) and smoothed
(0.6 s, on the page); its turns, the peaks and troughs that stand out by 2 dB on both sides, and
between them the swells: grow, shrink or hold, each with where half of its change is made; the
notes, by how the voice came to each (after a breath, by a slide, with a new push); where the lips
part.

**Against the roll** (`roll.ts`, `reading.ts`). The voice's notes against the roll's nearest give
how far the voice lies behind (which also takes up what the microphone's delay leaves). Each tap
goes to the beat of the tapped pulse it falls nearest. Where the beat's chord is struck at once
(its notes within 30 ms), tap and chord give how early the listener taps and how widely; that
lead is taken off every tap, and kept for a take that has too few such chords (Grünfeld spreads
most of his). Then:

- a tap on a beat where no note sounds is a **silent onset**, as the desk's tempo data holds them;
- a tap on a spread chord says where the beat falls in it: by the first note (`on-beat`), by the
  last (`before-beat`), or between (`estimate`), an `InsertTemporalSpread` each;
- a breath and a turn of the effort are **boundaries**, each at the nearest place something can
  begin (a chord, or half a beat of the pulse), no two closer than a beat: of two, a breath stays
  before a trough before a peak;
- between two boundaries lies one movement, and it becomes an `InsertTempo` and an
  `InsertDynamics` over the same stretch: tempo and dynamics begin and end together.
  The tempo is the beats': it is fitted to the chords on the tapped pulse, the silent onsets and
  the movement's own two ends, a spread chord counted where its beat was placed, with
  espressivo's own clock (`computeMillisecondsAt`). A movement takes exactly as long as on the
  roll; what is fitted is how the tempo goes within it (where it begins against where it ends,
  and where between the two it is half way), so that one movement's misfit is not carried into
  the next.
- where no note sounds, the dynamics are the voice's to say: **guides** of the dynamics call
  (values its curve passes through), at every half beat of the pulse without a chord while the
  voice sounds, and wherever a movement begins or ends without one. Each is the roll's own
  dynamics there (a straight line between the chords on either side) and on top what the voice
  does between those two chords beyond a straight line of its own: a swell through a held note, a
  sinking away. For this the effort is smoothed only lightly (0.15 s), and a decibel of it counts
  as many of the roll's velocity steps as the two spread against each other at the take's chords
  (between 0.3 and 3), times what the page is told (_the voice between the notes ×_). The voice
  at a chord is the voice where it sets in, up to 0.3 s after it. Where the voice is silent, a
  movement's end still gets its value, the straight line alone. The curve through chords and
  guides is the desk's to fit.

The roll's velocities are read as the desk's chain has them when the dynamics are fitted
(`withCorrections`, `roll.ts`): mapped by the reconstruction's expansion and changed by its
shifts, both of them `Modify` calls, a spread chord counted as its loudest note (the way up to it
is the spread's own gradient). The values between the notes are on that scale, or they would
stand 8 to 15 steps above the chords they lie between. What is played is the roll as recorded.

**What the curves leave** is read off them in turn (`reading.ts`):

- **rubato**: within each beat of the tapped pulse, what its notes do against the tempo curve. A
  note written a part x of the way through the beat sounds where the curve has x to the power of
  an intensity, fitted to the beat's notes on the roll (under 1 later than written, over 1
  sooner); an `InsertRubato` for every beat where it is 0.03 or more off 1.
- **metrical accentuation**: within each movement, what its chords do against the dynamics curve,
  each as a part of the largest (from half a velocity step); an `InsertMetricalAccentuation` over
  the movement.

**The take as MPM** (`mpm.ts`). The page does not wait for the desk: it writes the reading out as
Music Performance Markup, the tempo and dynamics instructions (each run closed by the value it
arrives at, without which its transition would have nowhere to end), the rubatos, the accents as a
pattern for each movement, the spread chords as ornaments (the notes in the order they sound,
from the first to the last about the beat, the way up to the loudest as the spread's gradient)
and the roll's pedal. espressivo performs it against the score, and _Hear the MPM_ plays that on
the sampled grand, with _its expression_ as it was read (× 1), with none (× 0) or exaggerated in
every dimension (`exaggerateMpm`, up to × 3). As read, the made-up listener's bars 1 to 4 come
back with their last note 0.04 s from the roll's and velocities within 2.4 steps of it in the
mean. The MPM can be saved.

The page draws the roll, the pitch, the three tracks with the effort (lightly smoothed, and as
the turns are read from it), its turns and the places where it speaks between the notes; then what
the reading comes to: the **tempo**, the roll's own from beat to beat of its clock and over it each
movement's curve as its instruction runs (`getTempoAt`), with the beats tapped where no note
sounds; the **dynamics**, the chords, the values between them, through both the curve the desk
fits (`fitDynamics`: its `approximateDynamics`, espressivo's `fitTransitionCurve` with the desk's
tolerance of five velocity steps and its seed), and each chord's accent as a stem from the curve;
then rows: the taps against the beats; the **spread chords**, each from its first note to its last
with the beat where it was placed (red by the last note, blue by the first, black between); the
**rubatos**, each beat with where its middle comes to lie (red later, blue sooner); and the take's
boundaries. Under it the values between the notes and the movements as a list. The calls are
saved as the work file holds them, `provenance` with the silent onsets in `secondary.tempo`.

Of the published reconstruction (`/mpm/work.json`) the page takes only what is said about the
source: which take of the roll is read, and the corrections of its velocities. Its instructions
are neither shown nor compared with.

What the prototype does not do yet: it has not been tuned on a real voice (of the one take
recorded so far only the calls were looked at; the tests and `npm run take` use the model's own
voice and the hummer's, which the same model sings); a tempo curve does not begin where the one
before it ended; articulation is not written, and a chord's notes other than a spread's are all
as loud; the calls for rubato and accentuation name their stretches and leave the fitting to the
desk, and have not been run through its chain; a take is analysed in about twice its length on
one core.

## Described: the roll with what was said of it

`/described/` shows the recording as a roll, and on it what a reader said of the playing in their
own words. It is the viewer of MPM Desk's prototype _DescribeIt!_, whose editor
goes into the Desk: nothing is written here, the roll is read and heard. For now a page of its own
(`../described/index.html`, `src/described/`, bundled to `described.js`); in the long run the
site's stage.

**It is read like a map** (`roll.ts`, `words.ts`, `geometry.ts`, `motion.ts`). The page is about
the words and the arrows, less about the notes. At rest the roll is the ruler with the bars and
the remarks, each one's words standing where its notes are, at their height; the notes themselves
come into sight for the remark that is pointed at or chosen. And a remark is there by how wide its passage is on the
screen, as a share of what the whole roll takes when it is fitted into the window: not at all
below a fortieth of that, wholly from a seventeenth (31 and 75 pixels in a window 1360 wide, never
less than 6 and 14), coming in continuously between the two as one zooms, its words and its arrow
together (`presence`). So from afar the few remarks on long passages are read, and those on short
ones come as one goes closer, and the whole roll across the window shows the same ones on a phone
as on a desk: 3 of the 109 wholly there and 21 on their way, as far as a narrow window has room
for their words. At the zoom the page opens at in a window 1360 wide (22 s across), 101 and 8; two
steps closer, all but one. What is not there takes no room and cannot be pointed at; the arrow keys
go through those that are there, and a remark chosen is there at any zoom. Gone into closely, a
remark whose passage is wider than what is seen of the roll steps back, down to half its ink at
twice that width, but only for remarks on shorter passages within its own, and as far as they are
there; its words stay in sight as its passage is scrolled through. The words' faces follow the
passage's length in the score, in three sizes (a bar and more, half a bar and more, less). The
closest zoom has some five seconds across a wide window. From afar the bars thin out as well:
every second, fifth or tenth has its number, and the ticks of the others go.

**The roll** (`sheet.ts`, `ruler.ts`, `reach.ts`, `notes.ts`, `staff.ts`, `glyphs.ts`) is on the
recording's clock: `roll.ts` is the view, what is shown and how far it is zoomed and scrolled, one frame after
another; the ruler, the notes and the remarks are drawn on its sheet by a module each, and
`pointer.ts` says what the pointer finds in a frame. A note
is a box at its staff position: a row to each letter, not to each key, and an
accidental where the note departs from the key, which is read off the notes.

**The positions are one system, and none of its lines is drawn** (`geometry.ts`: `positionsOf`,
`positionRows`). The rows go on from position to position without a break, through all the
octaves, as a staff would whose lines never stop: both hands stand in it, middle C a row over the
B under it and a row under the D, an octave seven rows wherever it lies, from the lowest position
the piece writes on to the highest (29 rows, B flat 1 to B flat 5; a row at most 8.5 pixels tall).
There are no staff lines, no ledger lines, no clefs and no key signature: a note is read by where
its box stands among the others, a third two rows off, and by its accidental. So nothing separates
the hands but their colours, and where they cross, or meet on one key, their boxes do. The roll has
no gutter: it begins a margin's width from the window's left edge (16 pixels, as the panels
stand from it), and scrolled it runs on to the edge. Nothing runs
down the roll but the line where the playing is: **the ruler** carries the bars, a tick and its
number for each and little ticks for the beats (where they are seven pixels apart and more), and
thins out with the zoom. The louder note is taller and more solid,
on a logarithmic scale (the recording's median velocity one row, its 98th percentile three). The
notes are what the MPM renders, and at the ideas nothing is shown of where they were played: that
is what Corrections shows (the same notes as the roll played them, `../mpm/transcription.mei` read
by the take's reader, `take/roll.ts`). The grace notes, which the score gives no date and the MPM
does not render, are where they were played; under the keys the pedals as the MPM moves them,
their names at the left end of their rows while any are in sight. The accidentals are glyphs of
Bravura Text, the SMuFL font MPM Desk sets them in, which the site hosts beside the page,
unmodified, with its licence (`../described/fonts/`: the SIL Open Font License 1.1 as the font's
own distribution has it). The font's glyphs are registered against a staff, its bottom line the
baseline and one em five staff spaces: an accidental is centred two spaces up, and is drawn
under half the size the staff would ask for, to go with the notes' boxes, as in the Desk. The font
is asked for with the glyphs themselves (a font of music glyphs alone is not found by asking for
ordinary text); until it has come, and where it does not come, the accidentals are drawn as lines
(`glyphs-drawn.ts`).

**The rendering, laid on the recording's clock** (`rendering.ts`). espressivo performs the MPM on a
clock of its own (`performMsmToData`, every note on its date). It is laid on the recording's as
MPM Desk's chain places a tempo: anew at every `<tempo>`, by how much later the chord on the
tempo's date was recorded than it is rendered (its notes one by one, so that a rolled chord is laid
on its roll), and that is added to every note and every move of a pedal the tempo governs; a tempo
that begins on no chord (6 of the 60) goes on from the one before. What one stretch gets wrong is
so not carried into the next: laid once, on the first note, the rendering's onsets are 55 ms from
the playing in the median; laid at every tempo, 17.5 ms (34 ms on average, 88 ms at the 90th
percentile). The bar lines stand where the tempo map has them (espressivo's own clock,
`computeMillisecondsAt`, summed over the tempos: where the renderer has the pedal's moves).

**The remarks** (`remarks.ts`). A remark is a step of the work file, MPM Desk's `Describe`, which
changes nothing and names the calls that came of it:

    { "id": "047fa902…", "name": "Describe", "options": { "text": "Hinspielen zur 1",
      "about": { "kind": "arrow", "from": 2520, "to": 3960, "notes": ["nrbga5m", "n10g2bbj"] },
      "model": null, "date": null, "steps": [], "calls": ["cbf5caab…", "…"] } }

It is about the whole piece, a passage (`span`, `to` exclusive), a set of notes (`notes`, `box`)
or a direction from a note to another (`arrow`). A direction is a bowed arrow, there at rest with
its words, quiet; a passage's brace and the hull round a set of notes (`marks.ts`) are not: they
come with the notes when the remark is lit, and go with them. The words stand on top of the notes,
in a serif on a pale ground: over the middle of the passage, at the height of its notes (an
arrow's with the hand it runs through), and they say all they say wherever nothing stands in the
way, running past their passage on either side. They do not lie on one another: the remark on the
longer passage has its place, and the others are cut against it, or put off their place, up or
down by whole lines, whichever takes less from them (`placeWords`: a line off weighs as much as a
third of the words cut; none is cut below 96 pixels). What is put where does not depend on where
the roll is scrolled to; at the window's edge words are cut to what is seen of their room, from
their beginning on, and go out when little of it is left. Remarks about the whole piece stand in
rows above the ruler.

Pointed at or chosen, a remark is lit: its words move out of the way of its notes, to over its
brace, hull or arrow, and say all they say; its notes come into sight, what is
played around them fainter (it is what is heard with them), the pedals under them, fading at the
two ends of the stretch; everything else goes pale. Left, it all goes back.

**A lit remark has its place to itself** (`aside.ts`, `words.ts`, `reach.ts`). Its place is the
stretch its notes and those played around them sound in, a little before it (20 pixels, where an
accidental stands) and after it (16, as far as a hull stands off), from above the highest of them
to below the lowest, and where its own words now stand. The words of the other remarks that stand there glide out of it,
the longer passage's first, each the shortest way that leaves it clear of the place and of the
other words: up or down by whole lines out of the notes' band, or sideways past the stretch's
end as far as enough of it stays in sight (96 pixels, or all of it). Where there is no such place
(a narrow window, a crowded stretch) the words give way, as the other remarks' arrows do within
the place: an arrow stands on its notes and cannot move. All of it is eased as everything is, and
goes back when the remark is let go; passing from one remark to a neighbour, the words go from
where they are to where they now belong. Words that have gone aside are what they were for the
pointer. Over a lit remark's place and the words that went aside for it the pointer stays with
that remark, so that they are reached as words inside its passage are, by resting on them or by a
click; and where the words of a remark stood when it was lit, nothing else comes to lie, so that
the pointer that lit it there does not find itself on another's. On the remark, the
pointer stays with it over its passage, though its words have gone from under it, and the pale
words of other remarks that lie there do not take it by being crossed: they do once the pointer
has rested on them for 300 ms (within 4 pixels), or at a click. So a remark inside the lit one is
reached by resting on its words. **Motion** is eased and takes 280 ms throughout: the words
moving, the notes coming and going, a step of the zoom by its buttons (the wheel's steps are small
and taken at once). The fading with the zoom follows the zoom itself; where the zoom changes which
line words stand on or how much room they have, they glide there. A reader whose system asks for
reduced motion gets none: everything is where it goes at once.

**While the piece plays from the line** with nothing chosen, the notes are in sight around the
line, from 1.5 s behind it to 4.5 s ahead, and only the remarks the line is in are there: each
comes, its words and its arrow, as the line enters its passage, and goes as it leaves, eased as
everything is; the others are hidden, not pale, until the playing stops or pauses, when they come
back as the zoom has them. A remark the line is in is there whatever the zoom, a short passage's
from afar as well. Their words keep out of the band the notes round the line take down the sheet
(all the rows of the system, and one beyond at either end), all along the roll and not only round the line,
so that where they stand does not depend on where the line is: each goes from where it stands at
rest the shortest way over or under that band that is clear of the others (`aside.ts`), and one
that has gone there stays where it went while the line is in its passage, those that come later
keeping clear of it, so that none moves as its neighbours come and go. Where no line is free
(there are some nine over the notes and six under them in a window 820 pixels tall, fewer in a
lower one), words give way. Pointed at or clicked, a remark that is there behaves as ever:
chosen, its passage plays instead. After the ideas nothing of this is seen, the other remarks'
words being gone there anyway.

What is in sight around the line is what is played from it. Where the fader has the piece played
exaggerated (below), the roll's own notes there give way to the player's picture of the piece so
played, laid on the roll as an idea's levels are (`RollView.global`): the piano's notes where that
playing has them, the pedals, and the voice as it sounds, as strongly as it is hummed over, never
its line. That voice is the playing's own as the workers render it, as far as it has come (they
render ahead of what plays); and where it has not, the voice of the piece as Grünfeld plays it,
drawn whole from its recording once the page has loaded (`PassagePlayer.voice`), moved to the
notes of the level as an idea's slider moves a passage heard to the level it now has: each
column where that level has the column's place in the score, the picture between two stretched or
pressed to the room it has there (`Sung.on`), paler for being a guess. The voice the level hums
there is the same melody, so the guess has the right notes, only not their timing to the
millisecond; while the fader is dragged it goes with each new level at once. All of it is laid
over the window around the line alone, coming and going at its ends as the notes do, its image
never made anew for it (`Sung.paint`'s window); and the line goes by that level's clock. A picture is asked for where the thumb comes to rest (the last twelve are
kept), and until it has come what was drawn before stays; from one to the next the notes glide as
an idea's do. The ideas keep their own: in the passage of a remark
that is lit the roll's own notes stay (what pointing at it plays), and a chosen idea's passage is
as its own slider has it, whatever the fader plays the piece as.

**The page is arranged as the front page is** (`../described/index.html`, `main.ts`). The roll
fills the window, as the spectrogram does there, and everything else lies over it where the front
page has its counterpart: the round button at the top right, which opens the info card (the page
has no title on it: the card has the reconstruction's); the fader in a panel at the bottom
left; the play button, with a word of what goes on, in a panel at the bottom right; at 640 pixels
and less the two panels one over the other, each as wide as the window. The page links the front
page's stylesheet as it is (`style.css`: its colours, the panels and their translucency, the
cards and their buttons, the play button, the sliders, the breakpoint) and adds only what is its
own; the card is the same native popover, closed by Escape or a click elsewhere. Of the code
it shares `page/dom.ts` (the elements, a slider's fill), `page/cards.ts` for the reconstruction's
title (`showMpmTitle`: the card's and the tab's, read from the MPM) and `shared/recordings.ts`
for the piano's credit, which the info card says as the front page's does; the pills of the
instructions are mirrored
(the front page's rule is bound to its own panel). The zoom is small, in a corner of its own
under the button, below the ruler; in a narrow window it stands in the title's row beside the
button, so that the stop's panel has the width under the ruler to itself. **The info card** is the reconstruction's own, as the front page's is: its title as the MPM gives
it and its byline, what it is a reconstruction of and what it consists of (these ideas, each
written out as instructions that open in MPM Desk, resting on what the fader leads to: the roll
as it was read and corrected, the base text of its takes, and the copies their versions are on),
how the roll and a copy's photograph are read, the links and the credits, the scans' among them. That the ideas are for now the segments of 8 November
carried over is recorded below, not on the page. The page has no settings, and so no
settings' card and no button for one: the notes are always at their staff positions, and the front
page's choice of the piano is not offered, the passages being played by `passage.ts`, which takes
a setting's recording where there is one and the sampled grand otherwise, and has no instrument
over MIDI.

The roll keeps what it draws clear of what lies over it by its own margins (`RollView.insets`):
its ruler stands under the title's row, and its notes, its words and its pedals end above the
two panels at the bottom, whichever is the taller, across the whole width, so that nothing is
under a panel at the roll's first bar or its last; only its ground runs on under them, and over
its scrollbar the panels are lifted. **What is said** lies over the roll in two panels
(`said.ts`). Of the idea that is chosen: a button for each instruction it wrote, and its
slider, in a panel that comes when the idea is chosen and goes when it is let go. Its words it
does not say again: they are the idea's name on the roll, beside the panel, and the panel has
them only for those who do not see the roll, unseen, so that a reader going from idea to idea
with the arrow keys hears which is chosen. It stands beside the idea's place, under it at its
beginning and above the pedals' rows, or over it
where there is no room under (`lineBeside`); where there is room for neither, as in a narrow
window, at the top or at the bottom, whichever hides less of the idea, and where it would lie
over the idea's words on the roll, they stand just over it, or under it where the ruler leaves
no room over it (`clearOf`); it is part of that place, so that the other ideas'
words keep out of it as they do of the idea's notes; and it stays within the window when the
idea is scrolled away. The buttons are the front page's for the instructions where the music is
(`page/instructions-view.ts`): the same words (`shared/instructions.ts`: `51 → 89 bpm`,
`Rubato 0.88`, `legato, 3 notes`), under the same names of the dimensions and in their order
(`INSTRUCTION_KINDS`), the same look, and behind each MPM Desk at that call (`mpmDeskUrl`), in a
tab of its own. They stand in one row; where an idea wrote more than have room (up to 13), the
row fades at its end and is scrolled, by hand or with the wheel. Of the stop the fader is at
after the ideas, or of a note pointed at there: a name, one sentence and its buttons, at the top
left under the ruler, where the front page lists the instructions. Beside the play button stands
only that something is being prepared or has failed, that it is the reconstruction that plays
after the ideas, and, until something is pointed at or chosen, what to do. A note pointed at at
the ideas says its name and what the MPM renders of it, nothing of how it was played.

**An idea's own slider** (`local.ts`, `levels.ts`, `pictures.ts`, `level-notes.ts`). An idea that
is chosen has a slider of its own in its panel, there only while it is chosen: how much it is
brought out. It is one slider, and as it goes up the idea's passage is played, and shown, in three
ways one after another, named under it: as the voice with the accompaniment; as
written, in its middle, where it starts; and, at its most, as written with the notes struck again in sixteenths (the front page's
table has these as its steps accompaniment, piece and piece on sixteenths: `shared/shape.ts`).
The strength of the bringing out, by how much the instructions the idea wrote are exaggerated
while everything else is held back to 0.35, rises along the whole of it, from ×1.3 to ×1.9. The
tie between the two is one table (`STRETCHES`: a stretch of the slider, what is played there, the
strength at its two ends). The slider has no steps: the thumb rests anywhere, the strength
follows it to a hundredth, and what is played changes at the two places where the stretches
meet. While it is dragged the roll follows as fast as pictures come: one is made at a time,
each for where the slider is when the one before has come, and each is shown as it comes, eased,
so that none is shown after a newer one; between two, the notes stay where the last one has them
while the thumb and the figure of the strength go on (on a slow machine the notes so lag behind
the thumb, and catch up when it rests). The voice's picture goes with the notes as a guess, and
is heard anew only when the thumb is let go (_The voice's picture goes with the slider_, below).
The passage is played again when the thumb is let go, or
a key that moved it, not at every movement. The keys move it by a hundredth of its length, with
Shift or the page keys by a tenth, and Home and End to its ends. It starts, and follows the
fader, where it brings the idea out as strongly as the fader has every instruction exaggerated
(`positionOf`, below): at the ideas ×1.9, at the slider's end, in sixteenths; half way along the
fader's way from them ×1.45, as the voice with the accompaniment; and from ×1.3 down at its
beginning. Moved by hand, it is set apart from the fader until that moves again, as the front
page's details are. A remark that is only pointed at shows its notes as written, and is played
so, ×1.5.

As written, the roll shows its own notes, as described above. In the other two stretches it shows
the player's picture of that setting (`PassagePlayer.picture`, made as a worker prepares what it
plays; with `?silent` on the page's own thread; asked for when an idea is first chosen): the
piano's notes as boxes, the piece's in the colours of the two hands, the accompaniment's in the
piano's ink, and over them the line the voice hums, in the humming's colour, as wide and dark as
the table has the voice there. It reaches no further than the passage and what is played around
it (`within`); the rest of the roll stays the ideas. The settings do not share a clock: each goes
at a tempo of its own, as exaggerated and as inexactly struck as the table has it. So a picture is
laid by score date: a time of its performance is taken back through its own tempo clock to the
place in the score it has there, and that place is where the roll's clock has it (`roll.msAt`).
The bars stay where they are whatever is played over them, and what a performance does between two
points of its clock, a chord rolled or a note held back, keeps its share of the beat. The picture
has the pedals too, move by move as the part that sounds is played with them (`Picture.pedals`):
the accompaniment is played with the MPM's pedalling here, as the piece is, since an idea's
passage is always played with its instructions brought out (above, `PEDALLED`). They are laid on
the roll as the notes are (`Level.pedals`) and drawn in the roll's own pedal rows over the stretch
that is played for the idea, as the roll's own pedals are under the piece (`paintLevelPedals`,
`paintPedalRows`), which give way to them there: how deep each is from move to move, from where
the stretch begins as the performance with the idea brought out has them by then. The idea is
brought out in the picture too: its own notes solid (of the accompaniment, the chords within its
passage; where the piece is struck again, the strikes of its notes), what is played around it at
0.38, drawn where the picture with its instructions brought out has them. That performance goes by
another clock again, and is put on the clock of the picture as it is where the stretch played for
the idea begins, so that what the bringing out moves is seen to move against the bars. From one
stretch to the next the picture passes over 280 ms: what both show would stay and move from the
one's place to the other's (`pair`), and the rest goes and comes; as written is the roll's own
notes, so there the picture and they give way to each other.

**The voice as it sounds** (`level-voice.ts`; `passage.ts`: `onVoice`). The line of the voice's
notes is what the roll shows of the humming until the passage has been heard. Then the humming
itself takes its place: the front page's spectrogram of the voice, in the melodic range and in the
humming's red, laid among the notes. It is of the very samples that are played. The workers that
render a passage draw its columns as they render it, with the front page's own analysis
(`worker/spectrogram.ts`), and the player hands them on as they come (`PassageVoice`: the columns
as greys, and for each where in the score its middle sounds, by the clock the playhead goes by);
of a passage played from a recording (`voice/`) the worker that performs the piece draws the
stretch that is played, from the decoded sound. Nothing is fetched for it that the playing does
not fetch, and nothing is rendered that is not heard: an idea that has not been played has the
line, as has the page with `?silent`. A column is laid where the playhead is on the roll while it
is heard (`Level.headAt`), so the picture of a note stands where its box would, and a frequency
at the height its pitch has among the staff positions (`pitchRows`). A staff has a position for
each letter, not for each
pitch: the pitches of the key stand on their positions, as the page writes its notes, and what
lies between two of them lies between the two positions in proportion, so a glide crosses the
positions between its notes and the vibrato moves about the note's own; a pitch the key
does not have sounds half a position off where the page writes it with its accidental. The
positions being one system, the picture goes up through all of them without a break: a partial
about middle C lies in its own row as any other does (while the two staves stood apart, the
picture was parted there from note to note). It is one line, the melody: of each column only its
own pitch, the lowest band that is at least four tenths as loud as the column's loudest, at its
loudest (`fundamentalOf`), and what lies within two semitones of that, fading out by three and a
half. The partials the front page draws with it, the octave, the twelfth and those above, are left
out: on the staff positions they would stand as other voices. It reaches up to the sheet's highest
row; over the three positions above it, it thins out. The ink follows the table's voice
level as the line does, and how the notes stand to the idea (its own, those around). The picture
is made once into an image (a pixel to 10 ms of the roll, the canvas's pixels to a row; some 700
by 550 pixels for a passage of six seconds) and that is laid in every frame; it grows as the
columns come, the line going on from where it ends, and is made anew when the rows change. It
comes over the page's 280 ms as everything does, the line under it going as it comes, also where
the whole of it is there at once (a passage played from a recording, or heard before). The
passage begins in the middle of a note, so the voice sounds before the first note that is written
in it: the idea's place, which the other ideas' words keep out of, reaches as far as the picture
does, from where its sound begins (`reachOfLaid`).
The voices of the last four passages heard are kept, each with its picture, so an idea heard at one
strength has its picture again when the slider comes back to it.

**The voice's picture goes with the slider** (`local.ts`: `nearest`; `level-voice.ts`: `Sung.on`,
`slices`). The voice is rendered when the slider is let go, not while it moves: a passage takes
seconds to hum. So while the thumb moves, the roll guesses, and with the picture alone. What was
heard of the idea's passage at that stretch of the slider stands for what would be heard where
the thumb now is: of the voices kept, one that came about as far as any (nine tenths; a voice cut
short shows little), of those the one heard at the nearest strength, of those the latest. Nothing
is worked out of its sound. Its image, made where it sounded, is cut into slices down its height,
each the image between two of the voice's columns and at least two pixels wide on the sheet, and
each slice is laid where the level now shown has those columns: a column heard at a place in the
score stands where that level's line is at that place (`columnsOn`). So the picture is shifted
with the notes, and stretched or pressed between them to the room they now have, a held note
longer where the idea's tempo is drawn out further; the slices begin and end on whole pixels of
the canvas and meet without a seam. From one place of the slider to the next the columns go from
where the one level has them to where the other does, with the notes and as they do, in the 280
ms everything takes; it is one picture that moves, not two that pass into each other. The guess
is drawn at six tenths of the ink (`GUESSED`): it has the passage's notes where they will be, and
knows nothing of what the other strength does to the sound itself, how loud a note comes or how
the line bends into it. Let go of, the passage is played and its own voice is drawn as it comes;
the guess gives way to it from the left, up to where the sound has come (over the 90 ms in which
a picture ends there, and by as much as the voice's own picture has come into sight: the guess
stays under it for those 280 ms, where the line would otherwise show), and is gone when all of it has. A guess is taken from the same idea at the
same stretch only: at another stretch the voice is another, louder or under the piano, and until
it has been heard there the line is all there is, as it is for an idea never heard.

**The fader** (`fader.ts`, `track.ts`) lies in its panel over the roll, and all of the above is its
second stop: the ideas, where the page opens. Before them, at its left end, is **the inner
voice**: there the piece is played as the front page plays the accompaniment with the melody sung
over it (its setting at 0.14, `INNER`), and the roll shows nothing but that voice as it sounds, the
melody's spectrogram as level-voice.ts draws a passage's voice, one line, laid on the level of
that setting, without its accompaniment, without words, and never as its line, not even where it
is not drawn yet. It is drawn for the whole piece without being played (`PassagePlayer.voice`: the
setting's recording, decoded for it alone unless it is the one the player keeps, and handed to the
worker that draws), once the fader is on its way there. The worker draws only its newest picture,
so the voices drawn whole are drawn one after another, the one asked for last first; one cut short,
by another or by a passage's voice, goes on from where it was once that one is drawn. On the way to the
ideas it goes over the first three quarters and the words come over the last three, slowly; what
is played is the inner voice's up to half way, the ideas' from there. From the ideas on (`Played`,
`playedAt`) the piece is played as Grünfeld plays it at the front page's last point (0.86,
`PIECE`), but with every instruction of the MPM that espressivo can bring out exaggerated, nothing
held back (`exaggerable`; the emphasis an idea's slider brings its own out with), and with the
voice humming over it (the voice that setting renders, the humming's gain set apart from the
setting's: `PassageRequest.hum`): at the ideas ×1.9 and as loud as the inner voice sings, both
less and less in proportion along the way, until at `GIVING_WAY` (0.86 of it) the piece is his,
×1 and no humming. What is played stands over the line at its left, in short. The ideas stay over
all of that way, the widest on the track; only past that point do they give way, and the thumb is
at the ideas until their words are half gone (`TURNS`), where the track turns to the next stop.
From there it goes to what the reconstruction rests on, the roll as it was read and
corrected and the takes' readings of it, and there it forks to the copies of the roll, a copy for
each take (all below). It is a table: `STOPS`, each stop with its name, its group and what it
shows, the two after the fork each with its branch; `COPIES`, which copy stands on which branch,
with the version its paper shows and the one it stands for; and `WAYS`, for each way from a stop
to the next (the way out of the fork is one, whichever branch is taken) how much there is, from
where to where along it, of five things: the words and arrows of the remarks that are not chosen,
the roll's own notes, what only the stop on the left shows, what only the one on the right does,
and how far what both show has moved from the one's place to the other's. `stageAt` reads the
roll's state off it at any place on either branch; a further stop is a row in each, and the track
drawn of them knows of neither what they show. The track is one line to the fork; the upper
branch goes straight on, the lower leaves it by a short kink downwards, each with its stop's name
on its own side, and the branch not taken is faint. It
names its groups that have a name always (the stops of what the reconstruction rests on go
without one, and without a bracket: that is plain), the stop the thumb is nearest always, then its two ends, then the other
stops as there is room, those nearest the thumb first; a name in the line's middle that would
touch the next stands a little to the left of its stop first. A name is a place to click, and a
branch's end sets the branch; the thumb is
dragged, and let go within 14 pixels of a stop goes to it; past the fork the pointer's height
chooses the branch, above or below the middle between the two. There is no way across: going to a
stop on the other branch, or dragged over to it, the thumb goes back through the fork and out
again, and the roll with it. Left and right move it by a tenth of a
way (with Shift by half), up and down take the upper and the lower branch, Page Up and Page Down or ] and [ go to the next stop and the one before,
Home and End to the ends. It glides to a stop (280 ms and up to half a second more by how far it
is), and not at all for a reader who asks for less motion. For assistive technology the slider
says where it is in words, and a group of two radio buttons beside it (`branches.ts`), seen when
it has the focus, sets the branch. The stop is in the page's address
(`#corrections`, `#st2`).

**What the piece rests on** (`base.ts`, `base-notes.ts`, `base-said.ts`). After the ideas the
fader has two stops in a group of their own, which the track does not name. What they show is made of the layers under the
reconstruction (`layers/layers.ts`: `layersOf`, of the score, the transcription and the work file,
which the page has; some 12 ms, in idle time once the page has loaded, or the moment the fader
leaves the ideas if that comes first: `under.ts`). On the way to **Corrections**, past
`GIVING_WAY`, the words of the remarks give way over the first half of what is left, and the
notes of the remark that is lit with them; the idea that is chosen is let go when half of the
words are gone; behind them what the roll gave comes in: each note where the preferred take plays it,
as long as it holds it and as loud as the corrections leave it (the page's own `played`), in the
hands' colours. The grace notes, to which the score gives no date and which the reconstruction
does not play, are there as the take plays them, in their own colour (no correction names them, so for drawing them among the others
their loudness is put on the mapping's scale). The pedals come back in their rows as the take
presses them. A note that a shift changed has a dotted outline at the loudness it was read at, as
the mapping has it before the shift, beside its box at the loudness it was corrected to, as MPM
Desk's describe roll draws a note that arrived otherwise. The stop's panel says what the corrections
come to: the mapping's points, how many notes are shifted in how many places, with the mapping and
the choice of take as buttons that open MPM Desk at them. A note pointed at says its own in one
sentence (read at, mapped to, shifted by), each of its calls a button (a shift named as the front
page names it, `Velocity −6`; where it holds, the button says when pointed at), and stays in the
panel, so that its buttons can be reached,
until another is pointed at, the fader comes to rest elsewhere, or Escape. A
grace note says that it was read and that no correction names it.

At **Base Text** each note comes apart into its readings, one for each take, as MPM Desk's base
text draws them: a bar each, half a row tall, one under the other; the reading taken solid, the
one set aside faint (0.35) and dashed; in the take's colour (MPM Desk's two, by the takes' order),
as strong as its velocity on the roll ((v + 40) / 127); a brace at their left where they differ. On
the way there a note's box becomes the bar of the reading taken, the hand's colour giving way to
the take's, and the reading set aside comes out from under it; the dotted outlines go, and each
pedal's row parts in two, a take each. A note of the score that no take plays is a dotted place
where the score has it; pointed at, it says why (mostly: the score writes its key twice there, in
two voices, and the roll has one hole for it). The stop's panel says how many notes the takes play, in how many they agree
and differ and in what, and how many the roll does not play; a note pointed at, how each take
reads it and which reading is taken, with a button that opens its hole on the site (two, where the
takes read different holes). The takes are called by the sigla of the versions they emulate, which are in
`../described/rolls.json`: it is asked for when the fader first comes to the way to Base Text and
never waited for; without it they are the preferred take and the other.

**The copies of the roll** (`paper.ts`, `holes.ts`, `scans.ts`, `paper-roll.ts`, `paper-said.ts`). After Base
Text the fader forks, a branch for each take, and at its end stands a copy of the roll: on the
upper branch **St2**, which shows R4, the version the preferred take emulates; on the lower
**Wi1**, the nearest paper to r1, the other take's. No copy shows r1 at first hand: Wi1 shows
R1.1, nine edits on, with 712 of r1's 716 holes, and is the only paper that still has the 59
that R2 deleted; the stop says so. A copy's stop is the photograph of its paper (`scans.ts`: the
scan the edition names for the copy, from its image server, Stanford's for St2 and Roll Desk's
for Wi1), the roll's hundred tracks over the whole sheet under the ruler, the bass at the bottom,
on the page's clock, so that both copies and every other stop show the same stretch at the same
place. Nothing is drawn over it but what has to be told apart (`holes.ts`): an outline round a
hole that is marked, round the one pointed at, and, dashed, the place of a hole the paper lacks; no grid, the ruler's ticks only. **What is marked**
(`paper.ts`: `paperOf`, of the rolls and the layers): on St2, in yellow, the 303 holes of R4 that
r1 had not, which is what the edits since r1 brought; on Wi1, in light blue, the 66 of r1's that
are gone by R4, in yellow the 12 that are not r1's (what R1.1's edits inserted), and dashed the
four of r1's that it lacks. A hole pointed at is said in the stop's panel, in one sentence: what
it is, its track and place, the version whose text it came into and the ones it went out of,
each edit with its motivation in the edition's words; its symbol and its edits are buttons that
open them on the site, and nothing lies over the photograph for it. The stop's panel otherwise
says in a line what paper this is and what the colours mean, with the scan's credit as a button;
the info card credits both scans.

On the way from Base Text the readings of the take that is followed become its version's holes,
each going to its track; the other take's readings fade, the staff positions with them, and the expression
holes and the paper come in. From one branch to the other the way is back through Base Text. The
paper has the height it needs to be read: in the sheet it has some seven pixels to a track in a
window 820 pixels tall; and gone into, from where a track
would be flatter than it is on the paper, it keeps its shape and is as tall as that, scrolled
down as well as along (a track is 3.2 mm wide, and at the zoom the page opens with, 22 seconds
across a wide window, a millimetre along the roll is 1.2 pixels: from some 1.8 times that
on). The other way to more height, a narrower band of only the tracks in use (63 of the hundred:
the keys from 21 to 69, the expression's 3 to 8 and 91 to 98) with the rest cut out, would give
half as much again at the opening zoom and cut the photograph into three strips; the vertical
zoom leaves it whole. The paper can also be drawn up and down beyond its edges, until an edge is
at the sheet's middle, so that the panels in the roll's corners hide no hole for good; zooming
out lays it whole under the ruler again, and the other copy is shown at the same track. Of a scan
the page fetches the whole roll very coarsely (two to four tiles, for paper everywhere at once)
and the stretch in sight at the size the zoom asks for, ten tiles at the most: a visit at the
opening zoom is eight or nine tiles and 350 to 520 kB in a wide window, five to seven and 220
to 270 kB in a narrow one. A tile is turned once when it has come and
drawn straight from then on, and one still on its way when the roll has been scrolled or zoomed
on is let go, its request cancelled. Without the image server the holes are drawn themselves,
between the edges of the tracker bar, and the panel says that the scan could not be fetched;
without `rolls.json` the takes' readings stay.

**The ideas stay at the ideas.** The stops after them are of other things than what was said of
the playing: what the roll gave, its readings, its paper. What is followed through them is a
note, which the alignment carries from each to the next, not an idea. So an idea that is chosen
is let go as the fader leaves the ideas, when half of the remarks' words are gone (`moved`), its
passage stops if it is playing, and no idea is chosen after them: a click on the roll leaves the
line there, and the arrow keys go from idea to idea only where the ideas are. The ruler, the line
and the zoom work as everywhere. What sounds after the ideas is still the piece, the reconstruction as it is
performed (the word beside the play button says so): neither the takes nor the copies are played.

The page takes the remarks from `../mpm/work.json` where it has any. Until MPM Desk publishes
some, it takes them from `../described/remarks.json`: **the reconstruction's 109 hand-made segments
of 8 November 2026, carried over**. The work file then grouped its calls into segments, each with a
note in the editor's words; replayed through the prototype, each was given a place in the score.
`npm run remarks -- <work file with segments> <today's work file> <directory of places>`
(`tools/remarks.ts`, `src/described/segments.ts`) made a remark of each: the segment's id, its
note, its place, and today's calls that were the segment's (402 of the 452 calls of then are in
today's file by their ids; the other 50 are each one half of a pedal's press, down or up, which is
one call today, so four presses are of two remarks). It fails where a call cannot be found or a
segment is left without calls. The file is a stand-in: it goes when the work file has remarks.

**Hearing a remark** (`main.ts`, `context.ts`, `passage.ts`). A click on a remark, or a tap,
chooses it and plays its passage, as does the pointer resting on one for half a second, once a
first gesture has allowed sound; the arrow keys go from one remark to the next. A passage is never played bare: what
is said of it is heard against what surrounds it, and how much that takes depends on what the
remark wrote, which the page knows from the elements of its calls in the MPM (tempo, rubato,
dynamics; an ornament is a roll, an articulation touch, an accentuation pattern an accent, a
movement the pedal). Always the chord before and the chord after; for a pulse back to the beat
before the passage's first and on through a second chord; for touch, and for notes that are named,
the neighbours in the same hand; for an accent pattern its whole bar, for the pedal the beat
either side; never more than two beats, nor what sounds further than 2.6 s from the passage, but
the nearest chord whatever it takes. The passage is played by `passage.ts` (the front page's piano
and inner voice): as written, or as the chosen idea's slider has it; and with the instructions the
remark wrote brought out, by as much as that slider says, every other dimension held back to
0.35. espressivo's exaggeration works on whole dimensions, not on single instructions; playing
only the passage is what keeps it to the remark. While a remark is brought out the notes are drawn
where that rendering has them (`PassagePlayer.notes`, laid on the roll where the passage's first
chord stands), and they move as the slider does. With nothing chosen, Space plays the piece from
the line a click on nothing leaves, as the fader's place has it (below): at the inner voice the
melody sung over the accompaniment, from the ideas on the piece exaggerated and hummed over, after
them the piece as Grünfeld plays it. Where the thumb comes to rest at another place, the piece
goes on from the line as that has it; it is not blended as on the front page. Around the line the roll draws what is played (above). `/described/?silent` starts no worker and makes no sound: the page keeps
time by itself (`sound.ts`).

Of the prototype's own reading side, the page leaves out: hearing the roll as it was played, or
both at once; the figure of how well the MPM matches the playing, and its four parts; the MPM as
text; the reconstruction's dashed, assumed tempo (the published MPM assumes none); the height of
loud notes as a setting; and, at the ideas, the shadows of the notes as they were played. `test/described.test.ts`,
`test/staff.test.ts`, `test/geometry.test.ts`, `test/motion.test.ts`, `test/context.test.ts`,
`test/fader.test.ts`, `test/base.test.ts`, `test/paper.test.ts` and `test/places.test.ts` hold the material, the laying on the clock (under 25
ms in the median, over the published files), the remarks' file against today's work file and the
score, the carrying over, the rules, how much a remark is there at a width, where words are
placed, the easing, the fader's table and what it has the roll show from end to end, the table of
an idea's slider, its settings as they are laid on the roll from the player's pictures and cut to
an idea's passage, where the voice's picture lies among the staff positions and on which level,
how it is cut and laid on another, which voice a guess is taken from and when it gives way
(`test/level-voice.test.ts`), what the two
stops after the ideas show and say, against the layers and the published files, the fork and
which copy stands on which branch, what each copy's paper shows, marks and says and where it lies
on the sheet, that the positions
are one system, what an idea's notes take of the roll, where words go aside from an opened idea, an idea's buttons against the
front page's names, and that the music font is
the one MPM Desk ships, with its licence beside it.

## The piano

The worker sends the piano with every plan as the roll plays it: each part's keys with their own
releases, its sustain pedal and its soft pedal (`src/worker/piano.ts`, `src/shared/piano.ts`). The
settings offer three ways to sound it (`src/page/settings.ts`, `outputs.ts`, `midi.ts`):

- **The C. Bechstein grand of 1899 as Pianoteq rendered it ahead**, where there are recordings in
  `piano/pianoteq/`: both parts at each setting of the elaboration the voice is rendered for
  (`RENDERED`: every 0.05, but a step at its point; the piano as exaggerated and as fast as that
  setting has it), mono MP3s listed in
  `manifest.json`. A setting's recordings are fetched with its voice; each part is decoded when it
  is wanted (the part heard, for a setting decoded around the fader; both for one that sounds, so
  that the details can switch to the other) and kept as long as the library keeps the setting
  (_The crossfade_, above). A setting that was not rendered, or whose recording is not of the performance as
  it is (its keys and the fingerprint of its messages against the manifest's: the keys alone do
  not tell a performance at another tempo), is played by the sampled grand. Where there are
  recordings they play, unless the visitor chose the sampled grand on an earlier visit.
- **The Salamander grand, sampled as you listen** (`src/page/piano.ts`): each key held while the
  sustain pedal is down, at least 0.3 s. The page loads it only when it plays.
- **The visitor's own instrument over MIDI** (Web MIDI: Chrome, Edge and Firefox, which ask
  first): a Disklavier, or Pianoteq or another program listening on a MIDI port. It plays the part
  that is heard (the details can have none): the keys, the sustain pedal
  with the MPM's positions between up and down (controller 64) and the soft pedal (67), each message timed for when its sound is to be heard. The instrument's delay, which
  the visitor gives (a Disklavier waits about half a second), is sent that much earlier, and the
  voice starts that much later. A key pressed again while it still sounds is let up just before,
  and two presses of a key at one time (eighteen in the piece, where the score doubles a note) are one.
  On a pause the instrument is silenced. What was already sent for later is cancelled where the
  browser can; where it cannot, the keys that would still go down are let up again after the last
  of them. The page's room does not reach the instrument.

`npm run pianoteq` makes the recordings (`tools/pianoteq.ts`). For each setting it writes both parts
as MIDI files, the messages an instrument would be sent (`tools/smf.ts`, a tick of half a
millisecond), and has Pianoteq render them (`--headless --midi … --wav …`, with the preset given,
its reverb and delay off: the page has its own room). The preset is Modartt's “C. Bechstein”
(Kremsegg Castle collection) with A at 438 Hz, a little under today's 440, where pitch around 1904
probably lay. It finds where the sound lies against the messages by
the strikes of the keys (`tools/audio.ts`: the rise in the energy of the sound's first difference,
millisecond by millisecond, against the keys' times weighted by their velocities, refined to a
tenth of a millisecond; a stand-in renderer's 37.3 ms came out at 36.9 to 37.4) and moves it into
place, and reports a lag that changes from the beginning to the end. All settings get one gain: the
piece at ×1 (the elaboration 1) as loud as the sampled grand plays it (−28.4 dB, from a
measurement in Chromium), and no recording above −0.5 dBFS. Chromium decodes the MP3s without moving them (it takes the encoder's
delay out), as measured against the messages; other browsers were not measured.

The manifest records each part's keys and the fingerprint of its messages, and
`test/recordings.test.ts` compares them with the performance as it is: after a change to the
reconstruction, the harmonies or the chain, CI fails until the recordings are rendered again, and
the page plays the sampled grand meanwhile. Earlier settings that the voice is no longer rendered
for leave the manifest with the next rendering.

## The voice rendered ahead

`npm run voices` renders the voice ahead for the same settings (`tools/voices.ts`), so that the
page has every setting at once and can blend one into another as it plays. Each setting is
prepared as a voice worker prepares it alone, with the worker's own code, and the whole voice is
rendered chunk by chunk as the workers render it when the page plays from the beginning: the same
chunks, each settled before it as a worker settles it, at the calibration's gain
(`tools/node-support.ts`: `prepareLevel`, `renderLevel`). The samples are those of a worker in
Node to the bit: a chunk sounds the same whatever was rendered before it and in whichever order
(VocalTractLab starts its noise afresh with each), the whole voice at the elaboration 1 is what
`npm run bench` collects from the chunks it is sent, and the setting at the page's first
elaboration sounds from 3 to 9 s as the engine test's fingerprint has it. In Chromium the page's
own worker (`worker.js`) renders the same but for the last bit of some of its maths, whose
functions (`Math.exp`, `Math.pow`, `Math.sin` …) round otherwise than Node's: at the elaborations 0
and 0.65 an eighth and a sixtieth of the samples differ, by at most 1.2·10⁻⁵ and 2.4·10⁻⁷, some 90
and 120 dB under the humming's peaks; the plans' bars, clock and seams are the same, the piano's
keys a femtosecond apart. The settings are rendered side by side, a VocalTractLab in each thread:
the 21, an hour of humming, take 5 minutes on four cores.

Each setting goes to `voice/`: the sound as a mono MP3 at LAME's V4, and the plan the page plays it
with (JSON: the bars, the clock from score time to performed time, the piano's two parts, as a
worker answers a request for a plan, but where it starts), listed in `manifest.json` with the
fingerprint of the voice's gestural scores and opening, the gain, the speaker and VocalTractLab's
fingerprint. At V4 the humming comes to 41 to 51 kbit/s, 0.4 to 1.5 MB a setting and 21 MB for all,
and lies 34 to 41 dB above the coding noise; V3 would give 1.5 to 2 dB more for an eighth to a
sixth more, V5 save a sixth to a fifth for 2 to 4 dB less. `test/voice-recordings.test.ts` compares the manifest and the plans
with the voice and the piano as they are: after a change, CI fails until the voice is rendered
again.

An MP3 encoder delays the sound and pads it (LAME by 1105 samples), and writes by how much into the
file's first frame. ffmpeg 6.1 and Chromium 158 take the delay out: decoded, each recording's first
sample is the rendering's first, as the tool measures against the rendering for every setting (with
the reference below, and without it at the loudest stretch of each third), the peak of their
correlation within a hundredth of a sample of it, the humming 34 to 41 dB above the difference,
12 dB less a sample off. A decoder that does not read that frame hands the sound over late: by 1105
samples, by 2257 with the frame decoded as silence, by 529 where it takes out the encoder's part
alone. So the page does not count on it. The manifest keeps a reference for each setting, the 1024
samples of the rendering that are least like their surroundings within 4096 samples either way (a
breath, a consonant, a voice coming up: at best 0.23 to 0.60 alike, where a decoded recording comes
to 0.9999), and `alignVoice` (`src/shared/voice-recordings.ts`) finds it in the decoded sound, in
sums of eight samples through the whole window and then sample by sample, in about a millisecond,
and falls back on the lead measured where nothing matches well enough. The test has it find a
recording decoded by ffmpeg, without its first frame, late by 529 and 2257 samples, and by
Chromium, each sample for sample where a chunk rendered afresh lies.

## Code

| Path                             | What it is                                                                                                                                                                                                                                                                                                                                                               |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `../index.html`, `style.css`     | the page (the site's front page) and its styles                                                                                                                                                                                                                                                                                                                          |
| `app.js`, `worker.js` (+ `.map`) | the page's and the worker's bundles, built from `src/` and committed, since GitHub Pages serves the repository as it is                                                                                                                                                                                                                                                  |
| `vtl.js`                         | VocalTractLab compiled to WebAssembly (`vtl/build.sh`), committed likewise                                                                                                                                                                                                                                                                                               |
| `src/reduction/`                 | reading the reduction's MEI                                                                                                                                                                                                                                                                                                                                              |
| `src/hummer/`                    | from a performance and the reduction to the two gestural scores                                                                                                                                                                                                                                                                                                          |
| `src/vtl/`                       | VocalTractLab's module, typed, and the streaming engine around it                                                                                                                                                                                                                                                                                                        |
| `src/worker/`                    | the worker: levels, the harmonies' score, the harmonic reductions and the line over them, the piano's parts, a setting's preparation, a chunk's rendering, spectrogram, the piano's picture                                                                                                                                                                              |
| `src/page/`                      | the page: audio graph and room, the elaboration mix and its details, the pianos (sampler, recordings, MIDI) and their settings, renderings, the library of ready settings, the workers' pool, transport and its lanes, the crossfade's alignment and weights, spectrogram view and when it is drawn (redraws, frame, glide), the readout, the pictures, the instructions |
| `src/take/`                      | a take (above): the body and its sound, the inversion, the movements, the roll's data, the reading against it, and the page with its worker, capture, drawing and WAV files                                                                                                                                                                                              |
| `take.js`, `take-worker.js`      | the take's bundles, committed as the others are                                                                                                                                                                                                                                                                                                                          |
| `src/described/`                 | the described page (above): the piece as the roll shows it, the rendering laid on the recording's clock, the remarks and what they wrote, the context a passage is played with, the roll, its geometry, motion, staff, glyphs and marks, the fader, its copies, an idea's slider, the page; `passage.ts` plays a passage; `segments.ts` carries the old segments over    |
| `described.js`                   | the described page's bundle, committed as the others are                                                                                                                                                                                                                                                                                                                 |
| `src/shared/`                    | what both sides use: units, maths, the table of points along the fader and the shape a setting gives (tempo, inexactness, exaggerations), the messages between them, the order of the chunks, the piano's parts and their MIDI messages, the recordings' manifests, the reconstruction's calls as instructions                                                           |
| `data/`                          | the speaker (VocalTractLab's JD3 with 66 mouth shapes fitted to a recorded hum, mixes of three, the open shape `ah`, and glottis shapes from breathy to modal, `g00` to `g20`), the hum style measured from it, the calibration                                                                                                                                          |
| `piano/`                         | Salamander Grand Piano samples, a minor third apart, at four velocities, mono, 7 s; in `pianoteq/`, the Pianoteq recordings and their manifest                                                                                                                                                                                                                           |
| `voice/`                         | the voice rendered ahead for every setting: MP3s, their plans and the manifest                                                                                                                                                                                                                                                                                           |
| `reduction/`                     | what is hummed (`reduction.mei`), its rendering, the script that drafted it, the harmonic reduction in half notes (`halves.mei`), the harmonies where the piece sounds them (`harmonies.mei`), and a reduction in quarter notes made by hand from those (`quarters.mei`, the repeat of A written out; so far only in the tuner)                                          |
| `tools/`                         | build, calibration, a benchmark, the Pianoteq recordings, the voice rendered ahead, a browser smoke test, the figure of the elaboration, and what they share for running in Node                                                                                                                                                                                         |
| `figures/`                       | what the elaboration does (`npm run figure`), as TikZ in the dialect of the dissertation's figures: it needs their `keynotefigures.sty`                                                                                                                                                                                                                                  |
| `test/`                          | unit tests, the voice against its fingerprint, VocalTractLab in Node                                                                                                                                                                                                                                                                                                     |
| `vtl/`                           | the VocalTractLab build and its patch                                                                                                                                                                                                                                                                                                                                    |
| `research/`                      | how it came to be: the report, the offline pipeline, the first renderings                                                                                                                                                                                                                                                                                                |

The score and the performance are the site's own (`/mpm/score.msm`, `/mpm/performance.mpm`), so
the voice follows the reconstruction as it is published. The piece's grace notes are in the
performance, not the score: MPM Desk writes each group as an MPM v3 ornament on the note it leads
to, timed as the roll plays it, and espressivo plays the figure in that note's place — the bass's
B♭–F of bars 3 and 19 with the F struck early and held, as Grünfeld does.

## Development

Node 22.18 or later runs the TypeScript directly; nothing is compiled but the two bundles.

```sh
npm ci
npm run check        # types (tsc, strict), lint (typescript-eslint, strict, type-aware), format, tests
npm run build        # app.js and worker.js
npm run bench        # the voice in Node as a worker renders it: where the time goes, fingerprints of sound and picture
npm run calibrate    # after changing the reduction, the hum style or the reconstruction
npm run smoke        # the page in Chromium (needs Playwright installed): plays, switches (at once where ready), seeks, info, instructions, pianos
npm run pianoteq -- render --pianoteq <Pianoteq's program> --preset <name>   # the recordings (above)
npm run pianoteq -- midi --out <dir>   # only the MIDI files of every setting
npm run voices       # the voice rendered ahead for every setting (above)
npm run take -- --bars 1-4            # a take through the analysis in Node: the hummer's own voice with taps, or --take <take.json>; --mpm <file> writes its MPM
npm run figure       # figures/elaboration.tex: what the fader does to the piano's exaggeration and the voice's
npm run remarks -- <work file with segments> <today's work file> <directory of places>   # ../described/remarks.json (above)
```

`npm run pianoteq` needs Pianoteq (the program itself, e.g. on a Mac `/Applications/Pianoteq
9/Pianoteq 9.app/Contents/MacOS/Pianoteq 9`, or in `PIANOTEQ`) and ffmpeg. It renders the 21
settings the voice is rendered for; `--elaborations 1,0.65` renders only those (the others in the
manifest stay, and the sampled grand plays any setting not rendered), `--fxp` takes a
preset file instead, and `--instrument` and `--credit` name the instrument on the page.

Serve the repository root (`python3 -m http.server`) and open `/`: the page loads `/hummed/` and
`/mpm/`.

`test/voice.test.ts` holds the voice to a fingerprint (`test/golden.json`), taken when the
TypeScript was shown to produce gestural scores byte for byte identical to the JavaScript it
replaced, and `test/engine.test.ts` holds six seconds of VocalTractLab's sound to another; after an
intended change to what the voice does, `UPDATE_GOLDEN=1 npm test`. `test/spectrogram.test.ts`
holds the columns of a synthetic swell, in both styles and at 48 kHz on the piano's scale, to
fingerprints taken from the first, plain implementation; `test/fft.test.ts` holds the transform to
a naive DFT and `test/greys.test.ts` the table of greys to the formula. CI
(`.github/workflows/hummed.yml`) runs the checks on every change to `hummed/` or `mpm/`, and fails
if the committed bundles are not what the sources build to.

`npm run calibrate` renders the voice at the page's first elaboration in Node, measures each sung note's level against what
the dynamics ask, and writes per-note corrections (by `xml:id`) and the output gain to
`data/calibration.json`; two rounds bring the notes within 0.01 dB of the dynamics.

`npm run bench` renders a setting in Node with the worker's own modules (`--elaboration`, 0.65 if
none is given; `--seconds 20` for the chunks that begin in the first 20 s only; `--vtl <file>` for
another build of VocalTractLab) and prints the preparation's parts, the time to the first half
second of sound, where the rendering's time goes, its speed against real time, and the SHA-256 of
all the samples and of all the spectrogram's pixels: a faster build has to print the same two.
`--audio <file>` writes the samples, to compare two builds one by one.

`vtl/build.sh` rebuilds `vtl.js` (Emscripten 3.1.6): VocalTractLab 2.4.2 with
`vtl/vocaltractlab.patch`, which raises the gestural model's limit from 60 s to 240 s (in one pass
over the whole piece every parameter froze after a minute) and adds `vtlGesturalScoreToStates`,
which returns a score's tract states in memory.

The patch also makes VocalTractLab faster without changing its output by a bit: the acoustic
simulation twice as fast as it came, the geometry twice, the gestural model eight times. Every
arithmetic operation that remains is the one VocalTractLab does, on the same values; what the
patch changes is marked "Speed (same results)" in the code. In the acoustics it keeps from one
sample to the next whatever has not changed:

- a tube section's resistances and inductances while its shape stays;
- while the tract holds still (six sevenths of the samples), all that follows from the tube alone,
  for each of a step's 110 samples: VocalTractLab interpolates between the step's two tubes for
  every sample, and between two equal tubes the result still flickers in its last bit from sample
  to sample, but it is the same at the same sample of every such step;
- the factorization of the trachea's rows of the network's matrix;
- the glottis's sine table, the noise filters, the noise sources that are off.

Each time step's equations are solved column by column instead of row by row (every entry gets the
same products subtracted in the same order), with the matrix's rows assembled just ahead of the
factorization and the currents and pressures updated just behind the back substitution, so that
the processor has work beside the two long chains of dependent divisions and square roots that the
solution is; quotients that do not depend on each other are divided two at a time. The patch
leaves out the products of the factorization that are zero, and compares numbers inline where
WebAssembly would call `memcmp`.

In the geometry (a tube from the tract's 19 parameters: 165 cuts through the surfaces of the
tract) each triangle is cut once per line, not once for every tile of the surface's grid that
names it; a triangle wholly on one side of the line is left after its three corners are tested;
the marks of what has been tested are numbered per line, not cleared in every corner and edge for
each line; and the 2048 cuts a cross-section can hold are not zeroed before each. In the gestural
model the gestures of a score are read in one pass (asking for the n-th counted from the first
every time), the curves are calculated once, not twice, those with the same timing together, plain
decimals are read without `strtod`, and the score's memory is kept between calls.

The sound's fingerprint in the tests was taken with the build before any of these changes. The
whole piece at the elaborations 0, 0.65 and 1 was compared with that build's by the fingerprints
of all its samples (`npm run bench`), as were the tract states and every tube.

`VTL_FLAGS=-DTDS_REORDERED_SOLVER vtl/build.sh` builds a solver that is not the same to the bit:
it eliminates the network's currents in rounds of currents that do not depend on each other (every
other one along a run of tube sections), which takes the two chains apart; the acoustics are a
fifth faster again (the whole piece 5.4 times as fast as it plays on one core, not 4.4). The
solution is the same but for rounding: over the whole piece 11.5 % of the samples differ, most of
them in the last bit of the 32-bit float, at most by 6·10⁻⁸ at 0.65 and 1.2·10⁻⁷ at 0 (141 and
139 dB under the loudest sample; all the differences together 152 dB under the sound), and the
spectrogram is the same to the pixel. The page's `vtl.js` is built without it.

`research/scripts/prep_static.py` wrote the
speaker, the hum style and the piano samples from the offline pipeline.

## Research

`research/` keeps how this came about, starting from a question: can any AI model imitate human
humming or singing perfectly when told exactly when which pitch should sound?

- `research/report/` answers it, from four literature surveys and the experiment record
  (`notes/`).
- `research/scripts/` rendered the melody of the roll (then the top line, 162 notes) with every
  voice synthesiser available in 2026: sine and additive tones, a Klatt cascade, VocalTractLab,
  Pink Trombone, DiffSinger, ESPnet's VISinger, Sinsy, DDSP, Seed-VC, each taking onsets, ends
  and dynamics from the MPM (`render.mjs`, `extract_melody.py`, `voicemodel.py`, the `render_*`
  scripts, `master.py`, `analysis.py`). `scripts/hummer/` fitted VocalTractLab to a recording of
  the pianist humming (`profile.py`, `step1`–`step5_ges.py`; the recording itself is not
  published) and wrote the voice's decisions into the MPM as a `<vocalMap>` in its global
  `<dated>` section (`hummer.py`, `run_hummer.py`): a proposal, not part of the MPM standard,
  which espressivo ignores (`research/data/performance_hummed.mpm`).
- Before the voice rendered live, five exaggeration levels were rendered ahead
  (`exag_render.mjs`, `exag_build_level.sh`, `research/data/exaggerated/`).
- `research/wasm-feasibility/` measured VocalTractLab in the browser: three quarters of its cost is
  the geometry; computing it only where the tract moves brought it from 0.35× to 1.2× real time on
  one core of a cloud server, and about 2× on a recent laptop.

The live page's hummer is a TypeScript port of `hummer.py` and `voicemodel.py`; the two differ in
the random wobble and falls (a seeded generator of its own), in the mouth (two scores blended
rather than rendered and cross-faded, opened rarely and to an "a", not to the shapes fitted to
the recording), in what is sung (the reduction rather
than the top line), and in how much of it is heard (where the maps move).

## Licences

- The code is GPL-3.0-only (`LICENSE`): `worker.js` bundles espressivo (GPL-3.0-only) and
  `vtl.js` is VocalTractLab 2.4.2 (GPL-3.0, Peter Birkholz et al.), whose source is the
  vocaltractlab-cython 0.0.17 sdist on PyPI with `vtl/vocaltractlab.patch` applied.
- The reduction, the data and the texts are CC BY 4.0, like the rest of the site.
- The piano samples are from the Salamander Grand Piano by Alexander Holm, CC BY 3.0, trimmed and
  made mono.
- The recordings in `piano/pianoteq/` are the performance as Pianoteq (Modartt) played it, with
  its model of the C. Bechstein grand of 1899 in the collection of Kremsegg Castle. Pianoteq's licence lets the sound it makes be distributed within a musical
  context, and not in forms that would let it be used as a sample-based instrument.
