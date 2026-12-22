# app

The code and data of the front page, <https://welte225.org/>: the reconstruction of WM 225 as a piano
roll with its ideas, played with a pianist's inner voice humming along (VocalTractLab), and a fader
from the inner voice through the corrections and the base text to the versions of the roll.

The root `index.html` sets `<base href="/app/">` and loads everything from here. Pages serves the
repository as it is, so the bundles (`page.js`, `worker.js`, with source maps) and `vtl.js` are
committed.

## Getting started

Node 22.18 or later (runs TypeScript directly).

```sh
npm ci
npm run check   # types, lint, formatting, tests: what CI runs
npm run build   # the bundles: commit them with the sources
cd .. && python3 -m http.server 8000   # http://localhost:8000/
```

| Address                      | Opens                                                                                       |
| ---------------------------- | ------------------------------------------------------------------------------------------- |
| `/?silent`                   | no workers, no sound (for drawing)                                                          |
| `/#inner-voice`              | the inner voice                                                                             |
| `/#editorial-modifications`  | the corrections; each also by its words, e.g. `/#differenzierung-unterhalb-der-pp-schwelle` |
| `/#base-text`, `/#emulation` | those stops                                                                                 |
| `/#r1-1`, `/#r4`             | the earliest, latest version (default)                                                      |

## Layout

| Path                        | Content                                                                   |
| --------------------------- | ------------------------------------------------------------------------- |
| `src/page/`                 | the page; `start.ts` → `main.ts`; the fader's stops in `fader.ts`         |
| `src/playback/`             | audio graph, worker pool, piano, recordings                               |
| `src/worker/`               | the voice worker: a setting prepared and rendered in chunks, spectrograms |
| `src/hummer/`               | performance + sung line → VocalTractLab's gestural scores                 |
| `src/vtl/`, `vtl/`          | VocalTractLab typed and streamed; its WASM build (`build.sh`, patch)      |
| `src/shared/`               | what page and workers share (elaboration table `shape.ts`, mix, protocol) |
| `tools/`                    | the npm scripts below                                                     |
| `test/`                     | `node --test`; fails where rendered data is stale                         |
| `data/`                     | speaker, hum style, calibration, melody ids, `rolls.json`                 |
| `reduction/`                | what the voice hums (`reduction.mei`) and the harmonic reductions         |
| `voice/`, `piano/pianoteq/` | voice and piano rendered ahead                                            |
| `piano/`, `fonts/`          | Salamander samples, Bravura Text                                          |
| `research/`, `figures/`     | the research behind the voice; the elaboration figure. Not built          |

## Scripts

| `npm run`   | Does                                                                           |
| ----------- | ------------------------------------------------------------------------------ |
| `build`     | esbuild: `src/page/start.ts` → `page.js`, `src/worker/worker.ts` → `worker.js` |
| `check`     | `typecheck`, `lint`, `format:check`, `test`                                    |
| `calibrate` | per-note corrections and gain → `data/calibration.json`                        |
| `voices`    | renders the voice ahead → `voice/` (needs ffmpeg)                              |
| `pianoteq`  | renders the piano ahead → `piano/pianoteq/` (needs Pianoteq, ffmpeg)           |
| `melody`    | `data/melody.json` from `../mpm/transcription.mei`                             |
| `layers`    | `data/rolls.json` from `../edition.jsonld` and `../mpm/`                       |
| `bench`     | renders a setting in Node; prints timings and fingerprints                     |
| `smoke`     | opens the page in Chromium and plays it (needs Playwright)                     |
| `figure`    | `figures/elaboration.tex`                                                      |

## After a change

The tests say what is stale. Run in order:

| Changed                                          | Then                                                                               |
| ------------------------------------------------ | ---------------------------------------------------------------------------------- |
| `src/`                                           | `build`, commit the bundles (CI checks them)                                       |
| voice code, hum style, `reduction/reduction.mei` | `calibrate`; `UPDATE_GOLDEN=1 npm test` if intended; `voices`                      |
| `../mpm/`                                        | as for the voice; `pianoteq`; `melody`, `layers` if transcription or takes changed |
| elaboration table, reductions, piano part        | `calibrate` if the voice's exaggeration changed; `voices`, `pianoteq`              |
| `../edition.jsonld`                              | `layers`                                                                           |
| `vtl/`                                           | `vtl/build.sh`; `bench` must print the same fingerprints                           |

The check of `piano/pianoteq/` is off until it is rendered again. MPM Desk carries copies of `vtl.js`
and `data/hummer.speaker.xml` (`vendor/vocaltractlab/`): carry changes over.

## espressivo

`vendor/espressivo-0.14.0-8743b21.tgz` is 0.14.0 before its release, packed from pfefferniels/espressivo#28
at `8743b21`. Once 0.14.0 is on npm: `npm install espressivo@0.14.0`, delete `vendor/`, run `check` and
`build`.

## Licences

- Code: GPL-3.0-only (`LICENSE`). The bundles include espressivo (GPL-3.0-only) and
  welte-mignon-emulator 1.1.0 (no licence stated); `vtl.js` is VocalTractLab 2.4.2 (GPL-3.0, Peter
  Birkholz et al.), from the vocaltractlab-cython 0.0.17 sdist with `vtl/vocaltractlab.patch`.
- Reductions, data, texts: CC BY 4.0 (`../LICENSE`).
- Piano samples: Salamander Grand Piano, Alexander Holm, CC BY 3.0 (trimmed, mono).
- `piano/pianoteq/`: rendered by Pianoteq (Modartt), C. Bechstein 1899 model; its licence allows
  distribution in a musical context, not as a sample-based instrument.
- Bravura Text: © Steinberg Media Technologies GmbH, SIL OFL 1.1 (`fonts/OFL.txt`).
