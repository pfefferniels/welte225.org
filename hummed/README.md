# hummed

The code and data of the site's front page, <https://welte225.org/>.

The front page shows the reconstruction of WM 225 (`/mpm/`, Grünfeld playing Schumann's _Träumerei_)
as a piano roll with its ideas, the remarks made about the playing, over their passages. It plays the
piece with a pianist's inner voice humming along, synthesised by VocalTractLab, and a fader leads from
the inner voice by the ideas to what the reconstruction rests on: the corrections of the roll as it was
read, the base text of its takes, and on in time through the versions of the roll.

The page is the repository's root `index.html`. It sets `<base href="/hummed/">` and loads everything
else from here. GitHub Pages serves the repository as it is, so the bundles built from `src/`
(`page.js` and `worker.js`, with source maps) and VocalTractLab's `vtl.js` are committed.

## Getting started

Node 22.18 or later runs the TypeScript directly (type stripping); only the browser bundles are built.

```sh
npm ci
npm run check   # types, lint, formatting and tests, as CI runs them
npm run build   # the bundles: commit them together with the sources
```

To open the page, serve the repository root as GitHub Pages does:

```sh
cd .. && python3 -m http.server 8000   # http://localhost:8000/
```

`/?silent` starts no worker and makes no sound (the page keeps time on its own thread), which is
enough for work on the drawing. A stop of the fader is named in the address: `/#inner-voice`, the
modifications by the words of their texts, e.g. `/#differenzierung-unterhalb-der-pp-schwelle`
(`/#editorial-modifications`, or `/#modifications` or `/#corrections` as it was called, is the first
of them, where every one is made; `/#recording`, `/#parallel` and `/#below-pp`, their names while they were written by hand,
still name theirs), `/#base-text`, `/#emulation`, the takes' versions by their sigla, `/#r1-1`
(`/#wi1`, as the copy showing it had a stop, names it too), the earliest, and `/#r4` (or `/#st2`),
the latest, at the right end of the fader, where the page opens.

### npm scripts

| Script      | What it does                                                                                                                                                                                                                                                               |
| ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `build`     | `tools/build.ts`: esbuild bundles `src/page/start.ts` (and with it `main.ts`) → `page.js` and `src/worker/worker.ts` → `worker.js`; minified, with linked source maps                                                                                                      |
| `check`     | `typecheck` (`tsc --noEmit`, strict), `lint` (ESLint with typescript-eslint, strict and type-aware), `format:check` (Prettier; `format` writes) and `test` (`node --test 'test/**/*.test.ts'`)                                                                             |
| `calibrate` | `tools/calibrate.ts`: renders the voice at `DEFAULT_ELABORATION` (0.65), measures each sung note against the dynamics, and writes per-note corrections and the output gain to `data/calibration.json` (`-- <rounds>`, default 2)                                           |
| `voices`    | `tools/voices.ts`: renders the voice ahead into `voice/` (below; `--elaborations`, `--jobs`). Needs ffmpeg; where Playwright is installed it also checks Chromium's decoding                                                                                               |
| `pianoteq`  | `tools/pianoteq.ts`: renders the piano ahead into `piano/pianoteq/` (below): `render --pianoteq <program> --preset <name>` (the program also from `PIANOTEQ`; `--fxp <file>` for a preset file), or `midi --out <dir>` for the MIDI files alone. Needs Pianoteq and ffmpeg |
| `melody`    | `tools/melody.ts`: writes `data/melody.json`, the ids of the piece's top voice, from `../mpm/transcription.mei`                                                                                                                                                            |
| `layers`    | `tools/layers.ts`: writes `data/rolls.json`, the rolls under the takes, from `../edition.jsonld` and `../mpm/`                                                                                                                                                             |
| `bench`     | `tools/bench.ts`: renders a setting's voice in Node as a worker does; prints where the time goes and SHA-256 fingerprints of the samples and the spectrogram (`--elaboration`, `--seconds`, `--vtl <build>`, `--audio <file>`)                                             |
| `smoke`     | `tools/smoke.ts`: serves the repository root, opens `/` in Chromium and plays it; fails on any page error or missing file. Needs Playwright with Chromium (not a dependency)                                                                                               |
| `figure`    | `tools/elaboration-figure.ts`: writes `figures/elaboration.tex`                                                                                                                                                                                                            |

`tools/audio.ts`, `mp3.ts`, `smf.ts` and `node-support.ts` are what the tools and tests share:
measuring a rendering against its MIDI messages, MP3 encoding and decoding, MIDI files, and running the
browser code in Node.

## Source layout

`src/` is one TypeScript project for the page, the workers, the tools and the tests (`tsconfig.json`).

- `page/`: the front page; `start.ts` reads the work file and starts it, `main.ts` wires it together (below).
- `playback/`: what sounds in a page: the audio graph and its room (`audio-graph.ts`), the voice
  workers' pool (`pool.ts`), a rendering streaming in or decoded (`rendering.ts`), lanes with their
  weights and timelines (`lane.ts`, `blend.ts`, `timeline.ts`), the sampled grand (`piano.ts`) and the
  Pianoteq recordings (`recordings.ts`, `outputs.ts`).
- `worker/`: the worker (`worker.ts` → `worker.js`): a setting prepared (`prepare.ts`, `levels.ts`,
  `materials.ts`, `reductions.ts`, `repeats.ts`, `harmonies.ts`, `imprecision.ts`, `piano.ts`,
  `emphasis.ts`) and rendered chunk by chunk (`chunk.ts`, `voice-states.ts`); spectrograms
  (`spectrogram.ts`, `fft.ts`, `greys.ts`, `picture.ts`); the notes and pictures of what a setting
  plays (`notes.ts`, `played.ts`).
- `hummer/`: from a performance and a sung line to VocalTractLab's two gestural scores (below).
- `vtl/`: VocalTractLab's module, typed (`module.ts`), loaded by both workers (`load.ts`), and the
  streaming engine around it (`engine.ts`).
- `reduction/`: reading `reduction/reduction.mei`, what the voice hums.
- `shared/`: what the page and the workers share: the elaboration table (`shape.ts`) and the mix at a
  point of it (`mix.ts`), the messages (`protocol.ts`), the order of a rendering's chunks
  (`chunks.ts`), emphases (`emphasis.ts`), the reconstruction's calls as instructions
  (`instructions.ts`), the piano's parts and their MIDI messages (`piano.ts`), what a setting plays
  (`played.ts`), the spectrogram's styles (`spectrogram.ts`), the recordings' manifests
  (`recordings.ts`, `voice-recordings.ts`), the transcription read as a roll with the reconstruction's
  corrections (`transcription.ts`), fetching (`files.ts`), reading attributes and JSON (`parse.ts`), and
  units, maths, MPM and DOM helpers.

`src/page/`, by concern:

- **Material**: `assemble.ts` builds the roll from the site's texts: `piece.ts` (score and
  transcription), `rendering.ts` (the MPM performed and laid on the recording's clock), `remarks.ts`
  (the ideas), `context.ts` (how much music around a passage is played with it);
  `types.ts` holds the types they share.
- **Drawing**: `roll.ts` holds the view's state, layout, zoom and frame loop; a frame is painted on
  `sheet.ts` by `ruler.ts`, `notes.ts`, `level-notes.ts`, `base-roll.ts` (with `base-reasons.ts` and
  `base-words.ts`), `versions-roll.ts` and the `words*.ts`; `pointer.ts` hit-tests what was painted. `geometry.ts`, `staff.ts` (spelling, one
  continuous system of staff positions, no lines drawn), `glyphs*.ts` (accidentals in Bravura Text,
  stroked until the font has loaded), `marks.ts`, `aside.ts`, `places.ts`, `reach.ts`, `motion.ts` (one
  easing for everything, none under reduced motion).
- **Fader**: `fader.ts` (the table of stops and ways), `track.ts` (the SVG slider), `frame.ts` (how the
  roll is framed at a stop).
- **Playing**: `transport.ts`, `passage.ts` and the `passage-*.ts`, `performer.ts`, `sound.ts`
  (`?silent`), `audition.ts` (a correction heard); what the roll draws of it: `local.ts` (the chosen
  idea's passage), `line-levels.ts` (the piece from the line), `levels.ts`, `level-*.ts`,
  `pictures.ts`, `kept.ts`.
- **Past the ideas**: `under.ts`, `base*.ts`, `versions*.ts`, `holes.ts`, `dynamics.ts`, and `layers/`: the
  edition, the takes, the corrections and the rolls under the reconstruction.
- **Panels and input**: `said.ts`, `panels.ts`, `input.ts`.

## How the page works

### Data flow

`start.ts` fetches `../mpm/work.json` before anything else, as the fader's stops are its corrections,
and keeps it (`work.ts`; the tests keep it first too, `test/work.ts`); then `main.ts` starts and
fetches `../mpm/score.msm`, `transcription.mei` and `performance.mpm`. Nothing of `../mpm/` is
bundled: a change to it shows when the page is opened again. The ideas
are the work file's `Describe` steps, each with the calls it is about: those its steps resolved to,
which it owns, and those made by hand it points to (`pointsTo`), which it does not; MPM Desk runs and
keeps the latter as made by hand. A step every call of which is a correction (the choice of take, a
`Modify` of the velocities) is no idea but that correction's text, which names its stop.
`assemble.ts` makes of these the roll: the score's notes as espressivo renders the MPM, the grace
notes and pedals, the bars, and each idea with the notes it is about and the instructions its calls
wrote (`shared/instructions.ts`; each opens MPM Desk at its call). The rendering is laid on the
recording's clock anew at every `<tempo>`, on the chord the tempo starts on, as MPM Desk's chain does,
so that one stretch's error is not carried into the next.

The stops past the ideas need more (`under.ts`). `layers/layers.ts` makes the takes' readings and the
corrections of the texts already loaded, in idle time; `data/rolls.json` is fetched when the fader
first goes past the corrections, or at once where the page opens on a version, for the versions'
holes and edits (`versions.ts`). The copies' scans are left to Roll Desk. Nothing is waited for: a stop
shows what there is.

### The fader and what is played

`fader.ts` is a table: `STOPS`, `WAYS` (how much of the ideas' words, the roll's notes, lit and
unlit, and each stop's own drawing there is along the way from one stop to the next, and past the
ideas how far each step of the chain is undone and how much of its reason is shown, `Rests`) and
`playedAt` (what is played from the line at each place). `track.ts` draws it and knows nothing of what the stops
show. Only the groups are named on the line, a click on a name going to its first stop. The inner
voice, the ideas, the corrections (Editorial Modifications) and the roll text are regions of the
track rather than rows of stops (`region`): each is named over a bracket as long as the stretch where
the thumb is nearest one of its stops, and its stops have no tick. Base Text, Emulation and the
takes' versions of the roll are the region Roll Text, reaching to the right end: R1.1, the earliest,
then R4, the latest, on in time to the right; the versions between have no stop. The bubble names
them, not the line.
A bubble under the thumb says where it is: while the
ideas last, what is played from the line (`melody and accompaniment`, or how much the piece is
exaggerated, e.g. `1.37×`), and after them the correction the thumb is nearest, the base text or
the emulation, or, nearest a version, the version the roll shows most on the way from R1.1 to R4
(`main.ts`, `showNote`). The page opens at the right end, R4.

On the way from Ideas the roll shows how the piece is played: up to `GIVING_WAY` the ideas' words
are drawn as large and heavy as the piece is exaggerated (×1.9: 1.15 times as large and thickened by
a stroke; ×1: as written), laid out once at their largest so that they never move for it
(`words-text.ts`). The inner voice's sound, still hummed, shows faintly at Ideas and goes as slowly as
the humming; a little before `GIVING_WAY` the roll's notes come in unlit, to half their strength,
moving from where the MPM renders them to where they were played. Around `GIVING_WAY` the words go,
slowly; only once they are gone do the corrections come, close to their stop. For two hundredths of
the track before it (`ALONE`) nothing of the ideas shows.

From the corrections on everything is drawn on the piano roll, every note in its staff row, as tall
as its velocity rather than logarithmically, which draws the softest notes alike (`sheet.ts`,
`rect`; at most as tall as velocity 127 is drawn, `geometry.ts`, `tallness`), and each way to the next stop undoes one step of what the reconstruction did
with the roll, while the reason for it is written over the roll (`base-roll.ts`, `base-reasons.ts`);
a little either side of each stop (`STILL`) nothing changes. The corrections are a region of the
track named Editorial Modifications, as none of them mends a misreading of the roll, with a stop for each
(`fader.ts`, `STEPS`), as the corrections' texts in the work file group its calls: each text that
names a correction of the velocities is a stop, labelled with its words, in the order the work file
has them, one with a mapping last. They are read from `../mpm/work.json` whenever the page opens.
Coming from the base text, the further left the thumb, the more of them are made: at the last stop
only its own, at the first stop every one, as the performance is fitted to the roll. A correction's stop shows its reason: a shift's notes in a hull
under its text, laid out as the ideas' words are at rest (`base-words.ts`; where hulls crowd a text is
cut or left out, and a text stands again only a view's width on from where it stood), each with a
dotted outline where it was before the shift, the notes no shift of it reaches standing back; or the
mapping's text over the roll with its points. By how many steps of velocity the correction changes
each note it reaches is written after the note and level with it, signed (`−4`), in the note's
colour deepened toward the ink on a halo of the ground, as MPM Desk writes a difference of velocity:
at half strength up to four steps and whole at eight and past (`base-roll.ts`, `significance`), so
that the changes that can be heard stand out. At a shifting correction's stop the roll is narrowed
to the stretches its shifts change (`Rests.narrowed`): what lies further than a little from every
one of them fades out, notes and pedals (`keptNear`), and on the way to the next stop the roll
widens or narrows to the next one's stretches as its reason comes. On the way to the next stop it is undone
under its reason, each note growing back into its outline, or, the mapping, every note shrinking or
growing to as loud as it was read; then its reason goes and the next one's comes. On the way to
Emulation the choice of take is undone under the choice's text and the copies'
colours (each copy has its take's colour, as MPM Desk has them): a note the takes read alike turns
grey, one they read otherwise the colour of the copy whose take the base text follows, as that take
reads it, and the reading set aside comes out of it, dashed, in the other copy's colour, as long, as
late and as loud as that take reads it; the takes' pedals come apart the same way. The choice, general
and local, is shown only there. On from Emulation the take of the earliest version, R1.1, stands
alone (`Rests.alone`): first what is not its take's gives way, the other take's readings and pedals,
then its own come forward whole in its copy's colour, Wi1's green, a reading set aside or read alike
as much as one taken, and its pedals over the whole of each row (`base-roll.ts`, `givenWay` and
`comeForward`). The choice's text goes meanwhile. Then the emulation is undone (`Rests.holes`): its
readings turn into the holes of its version, R1.1, as long as the holes and as tall as one another
and in the same green, on the roll's hundred tracks, bass at the bottom and the expression's and
pedals' tracks at either edge (`holes.ts`); a reading no hole stands for fades, and so do the
pedals' rows, as the pedals are holes now.

The versions are one line in time, not a stemma (`fader.ts`, `VERSIONS`; `versions.ts`): R1.1, R2, r3
and R4, the earliest first, from the other take's version, the earliest any copy shows, on to the
preferred take's. Only the takes' versions, R1.1 and R4, have stops; the way from one to the other
goes through R2 and r3, a step for each version's changes, with a stretch between where the version
made rests as it is (`ON_IN_TIME`, `MADE`). Each version is drawn as its holes, the expression's grey
and the notes in the colour of the copy whose take emulates the version, as at Emulation: R1.1's
Wi1's green, R4's St2's red, those between on the way from the one to the other (`versions.ts`,
`takesAlong`). What a version changed since the one before it is not marked: it is seen as it is
made (`Rests.line`; `holes.ts`, `GO`, `MOVE` and `COME`), the holes it took away fading out, then
those it moved along their tracks going to where it has them, then those it added fading in; back
towards R1.1 the same undone, the latest first. There are no captions over the roll. The changes are
worked out per edit of the edition: the edits in the later version's lineage and not in the
earlier's made them, and where the earlier is no forebear of the later (R1.1 of R2) its own edits
are undone, what they inserted taken away and what they deleted back. Every hole that differs
between two versions on the line is in one change; a hole an edit took away and one it added on the
same track are one hole moved (`movesOf`). The page says nothing of a version or a change: the panel
is empty at the versions, and the bubble under the thumb names the version the roll shows most, R1.1,
R2, r3 or R4 in turn (`fader.ts`, `versionShown`). A hole pointed at is outlined, and where the
version shown, or being made, changed it (`fader.ts`, `changedAt`), the other holes of that change
with it. A hole clicked opens in Roll Desk, at its symbol (`layers/scan.ts`, `rollDeskUrl`), in a
tab of its own. The copies and their scans are left to Roll Desk.
Each version's dynamics are drawn under its holes, the treble's and the bass's, as the Welte-Mignon
T-100 plays them (`dynamics.ts`): welte-mignon-emulator runs the nuancing bellows of the consensus
instrument on the version's expression holes, the paper going under the tracker bar as Welte's spool
takes it up, and maps their travel between the rails to velocity as linked-rolls does, piano 35 at
the bottom rail, mezzoforte 60 at the Mezzoforte hook and forte 90 at the top, which is how Roll
Desk's emulation plays a version. Each half's curve lies inside the keys by that half's expression
tracks, where this roll has no notes (`holes.ts`, `CURVE_TRACKS`: the treble's under the treble's,
the bass's over the bass's), louder upward, over faint rules at p, mf (dashed) and f, in the colour
of the version's notes; at each pixel across it is as loud as the loudest row of paper there, so a
sforzando shows however far out. From one version to the next the earlier's curves go as the
later's come, over most of the way together (`CURVE_GOES`, `CURVE_COMES`), so that how they differ
is seen. A version's dynamics take a tenth of a second or so to work out: the one shown first, the
others once the page is idle (`Curves`).
The work file corrects no timing, so there is no step for it. The base text is the preferred take's
reading of each note, but where a choice of take over a stretch or of some notes (`MakeChoice` with an
`aspect`) takes the other take's loudness or timing, as MPM Desk takes it: R1.1's loudness for some
notes of bar 2 and from bar 3 to the middle of bar 4, and R1.1's onset and length of one note each in
bars 11, 20 and 27, which R2 moved before a sforzando (`layers/corrections.ts`, `takingOf`; the site's
reader alike, `shared/transcription.ts`, `readChosen`). Of the pedals Editorial Modifications and Base Text
draw the base text's presses (`base.ts`, `basedPresses`): the preferred take's, but R1.1's una corda
for bars 9 to 12 (`MakeChoice` over a range), its quick changes there read as one press let up by
degrees (`CorrectPedal`, the press named as MPM Desk names it). A redrawn press is as deep as the
pedal is down along its line, straight from point to point as the curve fitted to it goes; on the
way to Emulation it gives way to the takes' presses as they were read. The ideas' pedal rows show
the pedals as the MPM moves them.

A shift pointed at a moment is heard (`audition.ts`): its stretch played twice on the sampled grand as
the roll played it, with its sustain pedal, first without the shift and then with it, its notes
outlined and as loud as each sounds. It stops when the pointer leaves, the fader moves or the piece
plays. The shift pointed at has its hull emphasized.

Past the ideas the page puts nothing into words of its own: there is no tip by the pointer, and what
the roll shows is left to the drawing. A stop's panel holds only buttons into MPM Desk at its calls
(`base-said.ts`): the mapping, and each of a correction's shifts where it has at most three; at Base
Text and Emulation the choice of take, under the work file's text of it. A correction's own text names
its stop in the bubble and is not repeated. Where there is nothing, there is no panel. A note clicked at Base Text or
Emulation opens in Roll Desk the hole the base text reads it from (`under.ts`, `linkOf`).

Arriving at a stop, the roll is framed so that the places its text is about are in view (`frame.ts`;
`roll.ts`, `frame`): a correction's shifts, every note for a mapping; in the roll text, at Base
Text, Emulation and the versions alike, the whole roll. The roll text is framed once, as the thumb
comes to rest in it, and not again while it goes on there (`frameKeyOf`; `main.ts`, `frameAt`), so
that from Base Text to R4 the view stays as it is, or as the reader zooms it. Where the places fit at
the reader's own zoom, the roll keeps it and glides to them only where they are not in view, at
least `EDGE` from either edge. Where they do not, as the softening below the pp threshold all along
the piece or the whole roll, it zooms out until they all are; and at a stop whose places fit again,
or that has none, as the ideas, back to the reader's own zoom, about where it was or where the
reader has scrolled to since. Zooming by hand makes that zoom the reader's own.
Nothing is framed while the piece plays.

| Stop                    | The roll shows                                                                                                                                                                                                                                                                                                                                   | Played from the line                                                                                                                                                                                      |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Inner voice             | the voice alone, as it sounds                                                                                                                                                                                                                                                                                                                    | the accompaniment (`reduction/harmonies.mei`) with the melody sung over it two octaves down: the elaboration table's point `INNER`                                                                        |
| Ideas                   | the ideas' words over their passages, as large as the piece is exaggerated, over the inner voice's sound, faint; an idea's notes when it is pointed at or chosen                                                                                                                                                                                 | the piece (`PIECE`) with every instruction exaggerated ×1.9 and hummed over as loud as the inner voice sings, both falling linearly to ×1 and silence at `GIVING_WAY`, 0.86 of the way to the corrections |
| Editorial Modifications | the roll's notes with the corrections made as far as the stop's, its shifts' notes in hulls under their texts, dotted where they were before, each with its change of velocity written after it; or the mapping's text; the base text's pedals                                                                                                   | the piece as Grünfeld plays it                                                                                                                                                                            |
| Base Text               | the roll's notes as they were read, before any correction                                                                                                                                                                                                                                                                                        | the same                                                                                                                                                                                                  |
| Emulation               | each take's reading of each note in the colour of its copy, grey where they read it alike; each take's pedals                                                                                                                                                                                                                                    | the same                                                                                                                                                                                                  |
| R1.1, R4                | R1.1's take's emulation alone, in its copy's colour, turning into R1.1's holes in the same green; then on in time through R2 and r3 to R4's holes in red, each version's changes made in turn, holes fading out, moving and fading in; each version's treble and bass dynamics as the T-100 plays them, crossfading from one version to the next | the same                                                                                                                                                                                                  |

An idea's passage, chosen or pointed at, is played as the table's point `SIXTEENTHS` has it (the piece
with its melody struck again on every sixteenth), brought out by contrast: what the idea's own
instructions govern as exaggerated as the fader has the piece played there, everything else held back
the more the further that is, to nothing at ×1.9 (`local.ts`: `heldBack`; `main.ts`: `emphasisOf`;
`shared/emphasis.ts`, `worker/emphasis.ts`), and hummed over as loud as the fader has it. At Ideas an
idea of the rubato is heard on one tempo and one loudness. What is held back is held back around the
performance's own tempo and loudness (espressivo's `global` scope), and to a thousandth rather than
nothing, as espressivo will not make a transition constant. Only the passage is played: espressivo exaggerates whole dimensions, not single instructions, and playing only
the passage is what keeps it to the idea. An idea that wrote articulations is the one exception: how
its notes end is heard only against what comes next, so `context.ts` adds the chord after the passage.
A note struck again is one key pressed again and again (`worker/repeats.ts`): its first strike is the
whole note as the MPM performs it, so that an articulation lengthens or shortens the note and not its
first sixteenth, and each strike sounds until the next, the last until the note ends there. A strike
the shortened note no longer reaches is not struck, nor one that a roll has moved past the next or
within `SHORTEST_STRIKE` of the one before.

The elaboration table (`shared/shape.ts`, set by ear) gives at points from 0 to 1 what the piano plays
and the voice follows, and how loud, fast, exaggerated and inexact each is; the page plays three of
its points (`INNER`, `SIXTEENTHS`, `PIECE`). The voice is rendered on a grid of twentieths
(`voiceElaboration`), so these are rendered as 0.15, 0.75 and 0.9.

The voice keeps the piano's timing, as it must to hum along with it, but its own gestures (the
dynamics, the articulation, the accents) are less exaggerated than Grünfeld's throughout, ×0.6
where the page hums: an inner voice swells and falls far less than the playing. Where the fader
exaggerates the piece, or an idea is brought out, the voice follows an MPM of its own
(`worker/emphasis.ts`, `voiceEmphasised`): timed as the piano's, its own gestures exaggerated only
to the power `VOICE_SHARE` (0.25), so that ×1.9 becomes ×1.17 for them, and the voice at Ideas
swells between velocities of about 20 and 84 while the piano goes from 11 to 127.

### Playback: recordings and live rendering

`transport.ts` takes play requests (an idea's passage, or the piece from the line) and keeps only the
latest; `passage.ts` plays a stretch of the score at a setting.

- **Voice, rendered ahead.** A setting with nothing brought out plays at once from its recording in
  `voice/` (`passage-recorded.ts`), provided the manifest is of the current elaboration table.
  `alignVoice` (`shared/voice-recordings.ts`) finds the rendering's first sample in the decoded MP3 by
  a reference stored in the manifest, whatever the decoder does with the encoder's delay.
- **Voice, rendered live.** Anything else, an idea brought out among it, is rendered by up to three
  voice workers (`worker.js` named `voice`; fewer on small devices, `playback/pool.ts`). The first
  prepares the setting with the others' help (espressivo performs the MPM for the piano and the voice,
  the hummer makes the gestural scores, VocalTractLab their tract states) and answers with the plan;
  the voice, cut where it is silent into chunks that join without a seam, is then handed out in the
  order it will be heard and streamed back with its spectrogram columns. The passage starts once
  enough has come. The inexactness is seeded by the score (`worker/imprecision.ts`), so that every
  worker strikes the piano and the voice alike.
- **Piano.** Each plan carries the piano's two parts, the piece and the harmonies, of which the mix
  sounds one (`shared/mix.ts`). A part plays from its Pianoteq recording where `piano/pianoteq/`
  has one of exactly this performance (its keys and a fingerprint of its MIDI messages), else on the
  sampled Salamander grand (`playback/outputs.ts`, `playback/piano.ts`).
- **Pictures.** A further worker without VocalTractLab (`performer.ts`) performs the piece, makes the
  pictures of what a setting plays that the roll draws (`worker/played.ts`), and draws the spectrogram
  of a recorded voice. The roll draws the voice as it sounds, two octaves up where the melody is
  played, from the columns of the very samples that are played (`level-voice.ts`, `passage-voice.ts`).
  Until they have come a guess stands in, paler: the voice heard at another setting moved onto the
  level's notes, or one made at once from the level's line, each note's pitch and how hard it is sung
  (`level-guess.ts`). It gives way to the voice column by column as that comes.

The page checks each Pianoteq recording against the performance and plays the sampled grand where they
differ. Of the voice it checks only that the recordings are of the current elaboration table (else it
renders live), so after any other change to the voice or the reconstruction `voice/` has to be rendered
again; the tests fail until it is.

### The voice

`src/hummer/` turns a performance into what VocalTractLab sings (`index.ts`):

- the line (`melody.ts`): the reduction, or at the inner voice the melody, each note timed by the piano
  note it follows, with breaths chosen by dynamic programming;
- where it is heard (`presence.ts`): where the dynamics or the tempo move or a note is accented; where
  the playing holds still it sinks back towards silence;
- the decisions between notes (`vocal-map.ts`): breaths, scoops, slides, breaks wider than a fourth,
  "n" and "d" consonants, the rare opening of the mouth to an "a"; out of a chord rolled up to a note
  from the same pitch or below, the voice scoops up into it over the roll, the arpeggio standing for
  the singer's gliding pitch (Kilian Sprau, _Gleitende Tonhöhen auf klingenden Konsonanten_, 2023),
  the longer the roll the further, at most a semitone and a half, and strikes it again with breath
  alone, without an "n";
- the tiers and the two gestural scores, lips closed and lips open (`gestures.ts`, `gestural-score.ts`).

Consonants and breaks move only the articulator concerned, the tongue tip or the velum, in the tract
states (`articulators.ts`): VocalTractLab's consonant gestures would set every tract parameter to a
vowel's, opening jaw and lips. `src/vtl/engine.ts` turns the states into sound 110 samples at a time,
blending the closed and the open tube by the opening. The hum style is measured from a recording of a
pianist humming and partly set by ear (`hummer/style.ts`, `data/hum-style.json`).

`vtl.js` is VocalTractLab 2.4.2 compiled to WebAssembly by `vtl/build.sh` (Emscripten 3.1.6) with
`vtl/vocaltractlab.patch`, which raises the gestural model's limit from 60 s to 240 s, adds
`vtlGesturalScoreToStates` (a score's tract states in memory), and speeds the simulation, the geometry
and the gestural model up with output identical to the bit (marked "Speed (same results)").
`VTL_FLAGS=-DTDS_REORDERED_SOLVER` builds a faster solver whose sound differs in the last bit; the
committed `vtl.js` is built without it, and the tests' fingerprints are of that build.

## Data

| Path                                   | What it is                                                                                                                                                                                                              | Made by                                               |
| -------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| `data/hummer.speaker.xml`              | VocalTractLab's JD3 speaker with a lattice of 66 mouth shapes mixed from three fitted to a recorded hum (`c<i>_<j>`), the open shape `ah` and glottis shapes `g00` to `g20`                                             | `research/scripts/prep_static.py`; `ah` added by hand |
| `data/hum-style.json`                  | the hum style measured from the recording: scoops, release, wobble                                                                                                                                                      | `research/scripts/prep_static.py`                     |
| `data/calibration.json`                | the output gain and per-note level corrections, by `xml:id`                                                                                                                                                             | `npm run calibrate`                                   |
| `data/melody.json`                     | the ids of the piece's top voice, so that the worker need not load the transcription                                                                                                                                    | `npm run melody`                                      |
| `data/rolls.json`                      | the versions, their texts as symbols on the roll's axis, the copies with their scans, the takes' clocks on the roll: `../edition.jsonld` is too large for the page to load                                              | `npm run layers`                                      |
| `reduction/reduction.mei`              | what the voice hums over the piece: one bass staff, each note pointing with `@corresp` to the note of `../mpm/transcription.mei` it follows; `reduction.png` is an engraving of it                                      | drafted by `reduction/draft.py`, then edited by hand  |
| `reduction/harmonies.mei`              | the harmonic reduction with every chord where the piece sounds it: the accompaniment at the inner voice                                                                                                                 | by hand                                               |
| `reduction/halves.mei`, `quarters.mei` | the harmonic reduction in half notes as first drafted, and in quarter notes made from `harmonies.mei`: for the table's points the page does not play (`quarters.mei` is also the silent harmonies part under the piece) | by hand                                               |
| `voice/`                               | the voice rendered ahead: per setting a mono MP3 (`e015.mp3` …) and its plan (`e015.json`), listed in `manifest.json` with what the recording must match                                                                | `npm run voices`                                      |
| `piano/p<pitch>v<layer>.mp3`           | Salamander Grand Piano samples: 16 pitches a minor third apart, four velocity layers, mono, 7 s                                                                                                                         | `research/scripts/prep_static.py`                     |
| `piano/pianoteq/`                      | the piano rendered ahead by Pianoteq: per setting both parts as mono MP3s, listed in `manifest.json` with their keys and MIDI fingerprints                                                                              | `npm run pianoteq`                                    |
| `fonts/`                               | Bravura Text (`BravuraText.woff2`, as MPM Desk ships it) with its licence (`OFL.txt`), for the accidentals                                                                                                              | unmodified                                            |

The settings rendered ahead are `RENDERED` (`shared/mix.ts`): those the roll plays with nothing
brought out, 0.15, 0.75 and 0.9. `npm run voices` renders each with the workers' own code, chunk by
chunk as they render it when the page plays from the beginning, so that a recording holds the samples
a worker would render; the manifest records the elaboration table's key, the gain, the speaker's and
VocalTractLab's fingerprints and the gestural scores' fingerprint. `npm run pianoteq` writes each
setting's two parts as MIDI (`tools/smf.ts`), has Pianoteq render them with its reverb and delay off
(the page has its own room), moves the sound into place against the messages (`tools/audio.ts`) and
gives all settings one gain.

## After a change

The tests say what is stale. Within a row, run the commands in order:

| Changed                                                    | Then                                                                                                                     |
| ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `src/`                                                     | `npm run build`, and commit the bundles (CI fails if they are not what the sources build to)                             |
| the voice's code, the hum style, `reduction/reduction.mei` | `npm run calibrate`; `UPDATE_GOLDEN=1 npm test` if the change to the voice is intended; `npm run voices`                 |
| `../mpm/` (the reconstruction)                             | as for the voice; `npm run pianoteq`; `npm run melody` and `npm run layers` where the transcription or the takes changed |
| the elaboration table, the reductions, the piano part      | `npm run calibrate` if the voice's exaggeration changed; `npm run voices`, `npm run pianoteq`                            |
| `../edition.jsonld`                                        | `npm run layers`                                                                                                         |
| `vtl/`                                                     | `vtl/build.sh`; `npm run bench` must print the same fingerprints as before                                               |

The remarks of `../mpm/work.json` point to its calls, and `test/described.test.ts` fails where one of
them is gone (or, of the corrections' texts, is no correction). MPM Desk takes a pointer out with the
call it points to.

`test/voice.test.ts` and `test/engine.test.ts` hold the voice's gestural scores and six seconds of
VocalTractLab's sound to fingerprints in `test/golden.json`. `test/voice-recordings.test.ts` and
`test/recordings.test.ts` fail when `voice/` or `piano/pianoteq/` is not of the voice and the piano as
they are now, `test/layers.test.ts` when `data/rolls.json` is stale, `test/melody.test.ts` when
`data/melody.json` is. The check of `piano/pianoteq/` is off for now: the recordings there are of an
earlier performance, and it goes back on once `npm run pianoteq` has rendered them again. CI
(`../.github/workflows/hummed.yml`) runs `npm run check` and the bundles' check on every change to
`hummed/`, `index.html`, `mpm/` or `edition.jsonld`.

## MPM Desk's copy of the voice

MPM Desk's take desk reads a hummed take back with `vtl.js` and the speaker of this directory
(`data/hummer.speaker.xml`), of which it carries copies in its `vendor/vocaltractlab/`. A change to
either is to be carried over there.

## research/ and figures/

`research/` is the record of the research behind the voice, used by nothing in the build: a report on
synthesising humming from a score, with four literature surveys and the experiments (`report/`); the
offline pipeline that rendered the melody with many synthesisers and fitted VocalTractLab to a
recorded hum, and its data (`scripts/`, `data/`); and a study of VocalTractLab's speed in WebAssembly
(`wasm-feasibility/`). `figures/elaboration.tex` is the elaboration table drawn as TikZ for the
dissertation (`npm run figure`; it needs the dissertation's `keynotefigures.sty`).

## Licences

- The code is GPL-3.0-only (`LICENSE`). `page.js` and `worker.js` bundle
  espressivo (GPL-3.0-only); `page.js` also bundles welte-mignon-emulator 1.1.0, whose package names
  no licence; `vtl.js` is VocalTractLab 2.4.2 (GPL-3.0, Peter Birkholz et al.), built
  from the vocaltractlab-cython 0.0.17 sdist on PyPI with `vtl/vocaltractlab.patch` applied.
- The reductions, the data and the texts are CC BY 4.0, like the rest of the site (`../LICENSE`).
- The piano samples are from the Salamander Grand Piano by Alexander Holm, CC BY 3.0, trimmed and
  made mono.
- The recordings in `piano/pianoteq/` are the performance as Pianoteq (Modartt) plays it with its
  model of the C. Bechstein grand of 1899 (Kremsegg Castle collection). Pianoteq's licence lets its
  sound be distributed in a musical context, not in a form that could be used as a sample-based
  instrument.
- Bravura Text is © Steinberg Media Technologies GmbH under the SIL Open Font License 1.1
  (`fonts/OFL.txt`).
