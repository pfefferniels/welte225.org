// The music font of the described page: Bravura Text as MPM Desk ships it, hosted beside the page
// with its licence, and named by the page's stylesheet.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { ROOT } from '../tools/node-support.ts';

const site = (path: string): Buffer => readFileSync(join(ROOT, '..', path));

describe('the music font', () => {
  it('is the file MPM Desk ships, unmodified', () => {
    const font = site('described/fonts/BravuraText.woff2');
    assert.equal(font.length, 335660);
    assert.equal(font.subarray(0, 4).toString('latin1'), 'wOF2');
    assert.equal(
      createHash('sha256').update(font).digest('hex'),
      'a16b67100c68b9f4aa14e4992fac57d2b1206c5bf86e5124ab1ebb35ed4f3400',
    );
  });
  it('has its licence beside it: the SIL Open Font License 1.1, with Bravura’s own notice', () => {
    const licence = site('described/fonts/OFL.txt').toString('utf8');
    assert.match(licence, /^Copyright © \d{4}, Steinberg Media Technologies GmbH/);
    assert.match(licence, /with Reserved Font Name "Bravura"\./);
    assert.match(licence, /SIL OPEN FONT LICENSE Version 1\.1 - 26 February 2007/);
    assert.match(licence, /PERMISSION & CONDITIONS/);
    assert.match(licence, /OTHER DEALINGS IN THE FONT SOFTWARE\.\s*$/);
  });
  it('is named by the page, from where the page is served whatever its base address', () => {
    const page = site('described/index.html').toString('utf8');
    assert.match(
      page,
      /@font-face\s*\{\s*font-family: "Bravura Text";\s*src: url\("\/described\/fonts\/BravuraText\.woff2"\) format\("woff2"\);/,
    );
    assert.match(page, /rel="preload"\s+href="\/described\/fonts\/BravuraText\.woff2"\s+as="font"/);
  });
});
