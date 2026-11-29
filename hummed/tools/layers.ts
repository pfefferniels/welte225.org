// Writes ../described/rolls.json: the roll under the piece on the described page, its versions in
// the order they came from one another, their texts as symbols on the roll's axis, the copies and
// their scans (src/described/layers/). It is made of the edition (../edition.jsonld), which is too
// large for the page to load, and of the reconstruction's takes (../mpm/). The page fetches it when
// its fader goes on from the base text to the roll; test/layers.test.ts fails when it is not what
// the published files give. The layers above it, the corrections and the takes' readings, need no
// file: the page makes them of the texts it has.
//
//     npm run layers
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { rollsUnder, serialize } from '../src/described/layers/rolls.ts';
import { ROOT } from './node-support.ts';

const read = (path: string): string => readFileSync(join(ROOT, '..', path), 'utf8');

const started = performance.now();
const rolls = rollsUnder(
  { mei: read('mpm/transcription.mei'), work: JSON.parse(read('mpm/work.json')) as unknown },
  JSON.parse(read('edition.jsonld')),
);
const text = serialize(rolls);
writeFileSync(join(ROOT, '../described/rolls.json'), text);

const size = (bytes: number): string => `${(bytes / 1024).toFixed(0)} kB`;
const given = rolls.versions.filter((version) => version.given).map((version) => version.siglum);
console.log(
  `described/rolls.json: ${size(Buffer.byteLength(text))}, ${size(gzipSync(text).length)} gzipped; ` +
    `${rolls.symbols.length} symbols and ${rolls.edits.length} edits of ${given.join(', ')}; ` +
    `${(performance.now() - started).toFixed(0)} ms`,
);
