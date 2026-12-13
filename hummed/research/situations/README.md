# situations

A bench for fitting the voice to a pianist's own humming, published as a claude.ai artifact
("Hum the standard situations"): 32 short pianistic situations, each a score (MSM) and its
performance (MPM), played on the Salamander grand of `../../piano/`. One hums each as one would to
oneself at the piano and adds the recording. The page measures every note of the line where the
voice goes into it (the dip in loudness, its depth and length, whether it stays voiced, when it
opens, the noise as it opens, where the pitch comes from and when it arrives) and sets those
measurements beside the same for the voice as it is now. The transitions between notes come first,
because they are what the consonants are fitted to.

| File            | What it is                                                                                                                            |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `situations.js` | the situations: a small notation of the hands, the MPM instructions, and `msmOf` / `mpmOf` (plain JavaScript, for the page and Node) |
| `index.html`    | the page                                                                                                                              |
| `app.js`        | the page's code: performing, playing, listening (YIN, energy, bands, spectrogram), placing a take, measuring, the artifact's store    |
| `build.mjs`     | bundles espressivo's performer into `espressivo.js` for the page                                                                      |
| `voice-now.ts`  | renders each situation with the voice as it is now into `voice/<id>.wav` and `voice/<id>.json` (its decisions)                         |

```sh
# from hummed/
node research/situations/build.mjs
node research/situations/voice-now.ts            # every situation, or name some
```

The page is published from this directory with `voice/`, `espressivo.js` and `../../piano/*.mp3`
beside it, and keeps its takes in the artifact's store: each take a document in `takes` with the MPM
and MSM it was hummed to, the performed notes, where it starts against the piano (`offsetS`, and
`sync`: the count-in's clicks, pitch, by hand or recorded on the page), its octave against the line,
its pitch and energy every 10 ms and its measurements, and its sound as an asset (`audio`: JSON of
16-bit PCM, 22050 Hz, mono). After a change to the voice, render `voice/` again and publish it.
