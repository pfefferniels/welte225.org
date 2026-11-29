// Writes ../described/layers.json and ../described/rolls.json: what lies under the piece on the
// described page, on the way back to the paper (src/described/layers/), made of the files the site
// publishes: the reconstruction's (../mpm/) for the takes, their readings, the choice and the
// corrections, and the edition (../edition.jsonld) for the roll's versions, its copies and their
// scans. The page fetches them when its fader leaves the piece; test/layers.test.ts fails when
// they are not what the published files give.
//
//     npm run layers
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { layersOf, rollsUnder, serialize } from '../src/described/layers/layers.ts';
import { ROOT } from './node-support.ts';

const read = (path: string): string => readFileSync(join(ROOT, '..', path), 'utf8');

const started = performance.now();
const texts = {
  msm: read('mpm/score.msm'),
  mei: read('mpm/transcription.mei'),
  work: JSON.parse(read('mpm/work.json')) as unknown,
};
const layers = layersOf(texts);
const rolls = rollsUnder(texts, JSON.parse(read('edition.jsonld')));

const size = (bytes: number): string => `${(bytes / 1024).toFixed(0)} kB`;
for (const [name, text] of [
  ['layers.json', serialize(layers)],
  ['rolls.json', serialize(rolls)],
] as const) {
  writeFileSync(join(ROOT, '../described', name), text);
  const bytes = Buffer.byteLength(text);
  console.log(`described/${name}: ${size(bytes)}, ${size(gzipSync(text).length)} gzipped`);
}
const given = rolls.versions.filter((version) => version.given).map((version) => version.siglum);
console.log(
  `${layers.notes.length} notes in ${layers.takes.length} takes, ${layers.corrections.shifts.length} shifts; ` +
    `${rolls.symbols.length} symbols of ${given.join(', ')}; ${(performance.now() - started).toFixed(0)} ms`,
);
