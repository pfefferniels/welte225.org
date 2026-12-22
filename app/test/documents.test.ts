// The score and the MPM as records (shared/documents.ts).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { mpmNode, ORNAMENTATION_STYLE, TEMPO_MAP, writeMpm } from 'espressivo';
import {
  DocumentError,
  idsOf,
  instructionsOf,
  mpmFrom,
  msmFrom,
  performanceOf,
  titleOf,
  withDefs,
  withEntries,
} from '../src/shared/documents.ts';
import { loadScore, ROOT } from '../tools/node-support.ts';
import { mpmOf, ofKind, ornamentDef } from './mpm.ts';

const small = mpmOf(
  `<tempoMap><tempo date="0" bpm="59.2" beatLength="0.25" xml:id="tempo_0"/><tempo date="720" bpm="76" beatLength="0.25"/></tempoMap>
   <ornamentationMap><style date="0" name.ref="s"/><ornament date="0" name.ref="o" xml:id="ornament_0"/></ornamentationMap>`,
  `<ornamentationStyles><styleDef name="s"><ornamentDef name="o"/></styleDef></ornamentationStyles>
   <metricalAccentuationStyles><styleDef name="s"><accentuationPatternDef name="a" length="4"><accentuation beat="1" value="1" xml:id="beat_1"/></accentuationPatternDef></styleDef></metricalAccentuationStyles>`,
);

describe('a document', () => {
  it('is refused where its text is none', () => {
    assert.throws(() => mpmFrom('<mpm'), DocumentError);
    assert.throws(() => msmFrom('nothing'), DocumentError);
  });
  it('is read again as it was written', () => {
    const { mpm } = loadScore();
    assert.deepEqual(mpmFrom(writeMpm(mpm.record, mpm.layout)), mpm);
  });
  it('has a performance, or is refused', () => {
    assert.equal(performanceOf(small).global.maps.size, 2);
    assert.throws(
      () => performanceOf(mpmFrom('<mpm xmlns="http://www.cemfi.de/mpm/ns/1.0"/>')),
      DocumentError,
    );
  });
});

describe('the MPM’s title', () => {
  const withMetadata = (metadata: string): string | null =>
    titleOf(mpmFrom(`<mpm xmlns="http://www.cemfi.de/mpm/ns/1.0"><metadata>${metadata}</metadata></mpm>`));

  it('is the first comment in the metadata that says something', () => {
    assert.equal(
      withMetadata('<author>A</author><comment> </comment><comment>  A\n title </comment>'),
      'A title',
    );
    assert.equal(withMetadata('<author>A</author>'), null);
    assert.equal(titleOf(small), null);
  });
  it('is the page’s own, for readers without scripts and for link previews', () => {
    const title = titleOf(loadScore().mpm);
    assert.ok(title?.includes('Grünfeld'));
    const page = readFileSync(join(ROOT, '../index.html'), 'utf8');
    const text = (pattern: RegExp): string | undefined =>
      pattern.exec(page)?.[1]?.replace(/\s+/g, ' ').trim();
    assert.equal(text(/<title>([^<]*)<\/title>/), title);
    assert.equal(text(/<h1 id="info-title">([^<]*)<\/h1>/), title);
  });
});

describe('what an MPM has by its ids', () => {
  it('is every instruction and definition, and what a definition holds', () => {
    assert.deepEqual(idsOf(small), new Set(['tempo_0', 'ornament_0', 'beat_1']));
  });
  it('is, of the instructions, those that govern a dimension', () => {
    const instructions = instructionsOf(small);
    assert.deepEqual([...instructions.keys()], ['tempo_0', 'ornament_0']);
    assert.equal(instructions.get('ornament_0')?.kind, 'ornament');
  });
});

describe('an MPM changed', () => {
  it('has the definitions added to its style, and is itself without any', () => {
    const def = mpmNode('ornamentDef', { name: 'new' });
    const changed = withDefs(small, ORNAMENTATION_STYLE, [def]);
    assert.ok(ornamentDef(changed, 'new') && ornamentDef(changed, 'o'));
    assert.equal(ornamentDef(small, 'new'), undefined);
    assert.equal(withDefs(small, ORNAMENTATION_STYLE, []), small);
    assert.throws(() => withDefs(mpmOf(''), ORNAMENTATION_STYLE, [def]), DocumentError);
  });
  it('has the entries of the maps named changed, every other map as it was', () => {
    const changed = withEntries(small, TEMPO_MAP, (entries) => entries.slice(1));
    assert.deepEqual(
      ofKind(changed, 'tempo').map(({ date }) => date),
      [720],
    );
    assert.deepEqual(ofKind(changed, 'ornament'), ofKind(small, 'ornament'));
    assert.equal(ofKind(small, 'tempo').length, 2);
  });
});
