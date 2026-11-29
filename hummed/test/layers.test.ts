// The layers under the piece on the described page (src/described/layers/): the takes' readings,
// the choice and the corrections against the files the site publishes and its own reader of a
// take, the roll's versions and copies against the edition, the scans' geometry against the
// regions the edition gives for the holes, the maps between score, take and roll; and the file
// that holds the rolls against what the published files give.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { mapped } from '../src/described/layers/corrections.ts';
import { lineOf, readEdition, shownBy, siglaOf, textOf } from '../src/described/layers/edition.ts';
import { layersOf } from '../src/described/layers/layers.ts';
import {
  dateAtMm,
  dateAtMs,
  datesOf,
  fitLaw,
  mmAtDate,
  mmAtMs,
  msAtDate,
  msAtMm,
} from '../src/described/layers/maps.ts';
import {
  changesBetween,
  editsOf,
  isIn,
  lineTo,
  rollsFrom,
  standsAs,
  textAt,
} from '../src/described/layers/read.ts';
import { rollsUnder, serialize } from '../src/described/layers/rolls.ts';
import {
  axisAt,
  axisAtRow,
  columnAt,
  ownAt,
  readInfo,
  rowAt,
  stretchOf,
  tilesOver,
  trackAtColumn,
} from '../src/described/layers/scan.ts';
import { EDITION_BASE, readTakes } from '../src/described/layers/takes.ts';
import type { Copy, LayerNote, RollSymbol, Rolls, Scan } from '../src/described/layers/types.ts';
import { readRoll, withCorrections, type Correction } from '../src/take/roll.ts';
import { ROOT } from '../tools/node-support.ts';

const file = (path: string): string => readFileSync(join(ROOT, '..', path), 'utf8');
const msm = file('mpm/score.msm');
const mei = file('mpm/transcription.mei');
const work = JSON.parse(file('mpm/work.json')) as { provenance: (Correction & { id: string })[] };
const editionFile = JSON.parse(file('edition.jsonld')) as unknown;
const edition = readEdition(editionFile);
const layers = layersOf({ msm, mei, work });
const rolls = rollsUnder({ mei, work }, editionFile);

const noteOf = new Map(layers.notes.map((note) => [note.id, note]));
const note = (id: string): LayerNote => {
  const found = noteOf.get(id);
  assert.ok(found, `the note ${id}`);
  return found;
};
const symbolOf = new Map(rolls.symbols.map((symbol) => [symbol.id, symbol]));
const versionOf = (siglum: string): string => {
  const found = rolls.versions.find((version) => version.siglum === siglum);
  assert.ok(found, `the version ${siglum}`);
  return found.id;
};
const siglumOf = (id: string | undefined): string | undefined =>
  rolls.versions.find((version) => version.id === id)?.siglum;
const copyOf = (siglum: string): Copy & { scan: Scan } => {
  const found = rolls.copies.find((copy) => copy.siglum === siglum);
  assert.ok(found?.scan, `the scan of ${siglum}`);
  return { ...found, scan: found.scan };
};
/** Bar 5 begins here: the upbeat and four bars of four quarters. */
const BAR_5 = 720 + 4 * 2880;
const [R4, R1] = [0, 1];

describe('the file the page fetches', () => {
  it('is what the published files give (npm run layers writes it)', () => {
    assert.equal(file('hummed/data/rolls.json'), serialize(rolls), 'hummed/data/rolls.json is stale');
  });
  it('is read back as it was made', () => {
    assert.deepEqual(rollsFrom(JSON.parse(serialize(rolls))), JSON.parse(JSON.stringify(rolls)));
    assert.throws(() => rollsFrom({ format: 0 }), /format/);
    assert.throws(() => rollsFrom(null), /format/);
  });
  it('holds a version, a copy, an edit, a symbol to a line', () => {
    const lines = serialize(rolls).split('\n');
    for (const symbol of rolls.symbols.slice(0, 20))
      assert.equal(lines.filter((line) => line.includes(`{"id":"${symbol.id}"`)).length, 1);
    const records = rolls.versions.length + rolls.copies.length + rolls.edits.length + rolls.symbols.length;
    assert.ok(lines.length > records && lines.length < records + 60);
  });
});

describe('the takes', () => {
  it('are the emulations of R4 and r1, R4 preferred', () => {
    assert.deepEqual(
      layers.takes.map((take) => [siglumOf(take.version), take.preferred]),
      [
        ['R4', true],
        ['r1', false],
      ],
    );
    for (const take of layers.takes) {
      assert.equal(take.id, `take-${take.version}`);
      assert.equal(take.zero, 28618);
      assert.equal(take.aligned?.resp, 'Niels Pfeffer');
      assert.ok(take.emulation.some((parameter) => parameter.includes('9.85 ft/min')));
    }
    assert.equal(layers.corrections.choice?.prefer, layers.takes[R4].id);
  });
  it('are read as the site reads a take: the same notes at the same times, as loud', () => {
    layers.takes.forEach((take, k) => {
      const roll = readRoll(mei, msm, `#${take.id}`);
      const read = layers.notes.filter((n) => n.date !== null && n.readings[k] !== null);
      assert.equal(read.length, roll.notes.length);
      for (const played of roll.notes) {
        const reading = note(played.id).readings[k];
        assert.ok(reading);
        assert.ok(Math.abs((reading.ms - take.zero) / 1000 - played.onset) < 1e-9, played.id);
        assert.ok(Math.abs(reading.duration / 1000 - (played.end - played.onset)) < 1e-9, played.id);
        assert.equal(reading.velocity, played.velocity);
      }
      // the pedals as the site has them
      assert.equal(take.presses.length, roll.presses.length);
      assert.deepEqual(
        take.presses.map((press) => [press.kind, (press.ms - take.zero) / 1000]),
        [...roll.presses].sort((a, b) => a.onset - b.onset).map((press) => [press.kind, press.onset]),
      );
    });
  });
  it('press the pedals from two holes each, down and up', () => {
    assert.deepEqual(
      layers.takes.map((take) => [
        take.presses.filter((press) => press.kind === 'sustain').length,
        take.presses.filter((press) => press.kind === 'soft').length,
      ]),
      [
        [51, 2],
        [49, 5],
      ],
    );
    for (const take of layers.takes)
      for (const press of take.presses) {
        assert.equal(press.symbols.length, 2);
        for (const symbol of press.symbols) assert.ok(!symbol.startsWith(EDITION_BASE));
      }
  });
});

describe('every note with its readings', () => {
  const written = layers.notes.filter((n) => n.date !== null);
  const graces = layers.notes.filter((n) => n.date === null);
  it('is every note of the score, and the grace notes the takes play', () => {
    assert.equal(written.length, 476);
    assert.equal(graces.length, 13);
    assert.equal(new Set(layers.notes.map((n) => n.id)).size, 489);
    assert.deepEqual(
      written.map((n) => n.date),
      [...written.map((n) => n.date ?? 0)].sort((a, b) => a - b),
    );
    for (const n of layers.notes) assert.equal(n.readings.length, layers.takes.length);
    // a grace note sounds the key the edition has for its hole
    for (const grace of graces)
      assert.equal(symbolOf.get(grace.readings[R4]?.symbol ?? '')?.pitch, grace.pitch);
  });
  it('names for each reading a symbol of the edition, of the key the note is on', () => {
    for (const n of layers.notes)
      for (const reading of n.readings) {
        if (reading === null) continue;
        const symbol = symbolOf.get(reading.symbol);
        assert.ok(symbol, `${n.id} reads ${reading.symbol}`);
        assert.equal(symbol.kind, 'note');
        assert.equal(symbol.pitch, n.pitch, n.id);
        assert.equal(symbol.track, n.pitch - 13);
      }
  });
  it('says which reading the base text has, and why', () => {
    const count = (choice: string): number => layers.notes.filter((n) => n.choice === choice).length;
    assert.deepEqual([count('agree'), count('preferred'), count('only'), count('none')], [175, 288, 0, 26]);
    for (const n of layers.notes) {
      const played = n.readings.filter((reading) => reading !== null);
      if (n.choice === 'none') {
        assert.equal(played.length, 0);
        assert.deepEqual([n.base, n.velocity, n.calls], [null, null, []]);
        continue;
      }
      // both takes play every note either plays, and the base text has the preferred take's
      assert.equal(played.length, 2, n.id);
      assert.equal(n.base, R4);
      assert.equal(n.velocity?.read, n.readings[R4]?.velocity);
      assert.equal(n.choice === 'agree', n.differs.length === 0, n.id);
    }
    // the emulations' rounding, a millisecond or two, is no difference of reading
    const sameHole = layers.notes.filter((n) => n.base !== null && !n.differs.includes('hole'));
    assert.ok(sameHole.some((n) => n.readings[R4]?.ms !== n.readings[R1]?.ms));
    for (const n of sameHole)
      assert.ok(!n.differs.includes('onset') && !n.differs.includes('duration'), n.id);
  });
  it('agrees with the transcription where a note of the score names its reading', () => {
    const stated = [...mei.matchAll(/<note\b[^>]*\sxml:id="([^"]+)"[^>]*\scorresp="([^"]+)"/g)];
    assert.ok(stated.length > 400);
    let compared = 0;
    for (const [, id, corresp] of stated) {
      const n = noteOf.get(id);
      // the written-out repeat's notes name themselves, and a tied note has no hole of its own
      if (!n || !corresp.startsWith(EDITION_BASE) || n.base === null) continue;
      assert.equal(n.readings[n.base]?.symbol, corresp.slice(EDITION_BASE.length), id);
      compared++;
    }
    assert.equal(compared, 335);
  });
  it('gives a note no take plays the note that sounds its key, where the score writes the key twice', () => {
    const unplayed = layers.notes.filter((n) => n.choice === 'none');
    assert.equal(unplayed.filter((n) => n.double !== null).length, 18);
    for (const n of unplayed) {
      if (n.double === null) continue;
      const double = note(n.double);
      assert.deepEqual([double.date, double.pitch], [n.date, n.pitch]);
      assert.notEqual(double.base, null);
    }
    // the bass F of bar 1 is a quarter in one voice and a whole note in the other: one hole
    assert.equal(note('nyoi81f').double, 'n4vqmkc');
  });
});

describe('the first four bars', () => {
  const stretch = layers.notes.filter((n) => n.date !== null && n.date < BAR_5);
  // the two grace notes of bar 3, which the takes play before its second chord
  const graces = layers.notes.filter(
    (n) => n.date === null && (n.readings[R4]?.ms ?? Infinity) < msAtDate(layers.takes[R4], BAR_5),
  );
  const read = [...stretch, ...graces].filter((n) => n.base !== null);
  it('have 59 notes in the score, 60 with the bass of the next downbeat; the takes play 56 and two grace notes', () => {
    assert.equal(stretch.length, 59);
    assert.equal(note('ndu2x6i').date, BAR_5);
    assert.deepEqual(
      graces.map((n) => n.id),
      ['n1or9mhw', 'nw7mgns'],
    );
    assert.equal(read.length, 58);
    assert.deepEqual(
      stretch
        .filter((n) => n.base === null)
        .map((n) => n.id)
        .sort(),
      ['n4f4ukk', 'nanro74', 'nyoi81f'],
    );
  });
  it('differ between the takes in the velocity of 40 of the 58, and in the hole of one', () => {
    assert.equal(read.filter((n) => n.differs.includes('velocity')).length, 40);
    const hole = read.filter((n) => n.differs.includes('hole'));
    assert.deepEqual(
      hole.map((n) => [n.id, n.pitch, n.date]),
      // the C4 on the second beat of bar 4
      [['nh1xkvc', 60, 720 + 3 * 2880 + 720]],
    );
  });
  it('have, for that C4, a hole of r1 that R2 replaced, and R2’s replaced by R4', () => {
    const [inR4, inR1] = note('nh1xkvc').readings.map((reading) => symbolOf.get(reading?.symbol ?? ''));
    assert.ok(inR4 && inR1);
    assert.equal(siglumOf(inR1.inserted.version), 'r1');
    assert.deepEqual(
      inR1.deleted.map((by) => siglumOf(by.version)),
      ['R2'],
    );
    assert.equal(siglumOf(inR4.inserted.version), 'R4');
    assert.deepEqual(inR4.deleted, []);
    // R4's edit deletes the hole R2 punched there and inserts its own
    const edit = rolls.edits.find((e) => e.id === inR4.inserted.edit);
    assert.ok(edit);
    assert.deepEqual(edit.inserts, [inR4.id]);
    const between = symbolOf.get(edit.deletes[0]);
    assert.ok(between);
    assert.deepEqual([siglumOf(between.inserted.version), between.pitch], ['R2', 60]);
    assert.ok(Math.abs(between.from - inR4.from) < 1 && Math.abs(inR1.from - inR4.from) < 1);
    // it is shorter in R4 by a centimetre: the key is let go earlier
    assert.ok(inR1.to - inR4.to > 10);
  });
  it('lie on R4’s roll from 1437.8 to 2416.0 mm of the axis, as St2 has them', () => {
    const holes = [...read, note('ndu2x6i')].map((n) => symbolOf.get(n.readings[R4]?.symbol ?? ''));
    const begins = holes.map((symbol) => symbol?.holes['St2']?.[0] ?? NaN);
    assert.ok(Math.abs(Math.min(...begins) - 1437.8) < 0.05, String(Math.min(...begins)));
    assert.ok(
      Math.abs((symbolOf.get(note('ndu2x6i').readings[R4]?.symbol ?? '')?.from ?? NaN) - 2416.0) < 0.05,
    );
    assert.ok(begins.every((mm) => mm >= 1437.7 && mm <= 2416.1));
  });
});

describe('the written-out repeat', () => {
  const repeat = layers.notes.filter((n) => n.id.endsWith('-rend2'));
  it('has its own readings, from other holes than the first time', () => {
    assert.equal(repeat.filter((n) => n.date !== null).length, 115);
    assert.equal(repeat.filter((n) => n.date !== null && n.base !== null).length, 109);
    assert.equal(repeat.filter((n) => n.date === null).length, 5);
    for (const again of repeat) {
      const first = note(again.id.replace(/-rend2$/, ''));
      // eight bars later
      if (again.date !== null) assert.equal(again.date - (first.date ?? NaN), 8 * 2880);
      assert.equal(again.base, first.base, again.id);
      if (again.base === null) continue;
      const [here, there] = [again.readings[R4], first.readings[R4]];
      assert.ok(here && there);
      assert.notEqual(here.symbol, there.symbol);
      assert.ok(here.ms - there.ms > 30_000);
      const [hole, before] = [symbolOf.get(here.symbol), symbolOf.get(there.symbol)];
      assert.ok(hole && before && hole.from > before.from + 1500, again.id);
    }
  });
});

describe('the corrections', () => {
  const { corrections } = layers;
  it('are a mapping of the velocities, 35 to 20 and 54 to 46, and 33 shifts', () => {
    assert.equal(corrections.mappings.length, 1);
    const [mapping] = corrections.mappings;
    assert.deepEqual(mapping.points, [
      [35, 20],
      [54, 46],
    ]);
    assert.deepEqual(mapping.reach, { kind: 'piece' });
    assert.equal(mapping.notes.length, 450);
    assert.equal(corrections.shifts.length, 33);
    assert.equal(mapped(mapping.points, 35), 20);
    assert.equal(mapped(mapping.points, 54), 46);
    // on beyond the outermost points
    assert.ok(Math.abs(mapped(mapping.points, 73) - 72) < 1e-9);
    // the published reconstruction corrects no pedal, and nothing but velocities
    assert.deepEqual([corrections.pedals, corrections.unread], [[], []]);
    const calls = work.provenance.filter((call) => call.name === 'Modify').map((call) => call.id);
    assert.deepEqual([mapping.call, ...corrections.shifts.map((shift) => shift.call)], calls);
  });
  it('leave every note as loud as the site’s reader has it', () => {
    const corrected = withCorrections(readRoll(mei, msm, `#${layers.takes[R4].id}`), work.provenance);
    assert.equal(corrected.notes.length, 450);
    for (const played of corrected.notes) {
      const velocity = note(played.id).velocity;
      assert.ok(velocity);
      assert.ok(Math.abs(velocity.corrected - played.velocity) < 1e-4, played.id);
      assert.ok(Math.abs(velocity.mapped - (20 + ((velocity.read - 35) * 26) / 19)) < 1e-4, played.id);
    }
  });
  it('name for each note the calls that reached it, the mapping first', () => {
    const [mapping] = corrections.mappings;
    for (const n of layers.notes) {
      if (n.date === null || n.base === null) {
        // a grace note stays as the roll was read
        assert.deepEqual(n.calls, []);
        if (n.velocity)
          assert.deepEqual([n.velocity.mapped, n.velocity.corrected], [n.velocity.read, n.velocity.read]);
        continue;
      }
      assert.equal(n.calls[0], mapping.call);
      const shifts = corrections.shifts.filter((shift) => shift.notes.includes(n.id));
      assert.deepEqual(
        n.calls.slice(1),
        shifts.map((shift) => shift.call),
      );
      const sum = shifts.reduce((total, shift) => total + shift.change, 0);
      assert.ok(
        Math.abs((n.velocity?.corrected ?? NaN) - Math.max(0, (n.velocity?.mapped ?? NaN) + sum)) < 1e-3,
      );
    }
    assert.equal(layers.notes.filter((n) => n.calls.length > 1).length, 83);
  });
  it('reach, with a shift that names its notes, those notes alone', () => {
    const named = corrections.shifts.filter((shift) => shift.reach.kind === 'named');
    assert.deepEqual(
      named.map((shift) => [shift.notes, shift.change]),
      [
        [['ntu78d0'], -6],
        [['nh71je6'], -4],
        [['n1rj5zce-rend2'], -4],
        [['negi5d2'], -2],
      ],
    );
    // the chord on the third beat of bar 2: two of its notes are shifted, each by its own call, the top is not
    const chord = layers.notes.filter((n) => n.date === 4320 && n.base !== null);
    assert.deepEqual(
      chord.map((n) => [n.id, n.velocity?.read, n.velocity?.mapped, n.velocity?.corrected, n.calls.length]),
      [
        ['nh71je6', 35, 20, 16, 2],
        ['ntu78d0', 35, 20, 14, 2],
        ['n162mama', 42, 29.5789, 29.5789, 1],
      ],
    );
    // a shift over a stretch reaches every note read in it, both ends included
    for (const shift of corrections.shifts) {
      if (shift.reach.kind !== 'stretch') continue;
      const { from, to } = shift.reach;
      const within = layers.notes.filter(
        (n) => n.date !== null && n.base !== null && n.date >= from && n.date <= to,
      );
      assert.deepEqual(
        shift.notes,
        within.map((n) => n.id),
        shift.call,
      );
      assert.ok(shift.notes.length > 0);
    }
  });
});

describe('the versions of the roll', () => {
  it('have the sigla the stemma gives them', () => {
    assert.deepEqual(
      Object.fromEntries(rolls.versions.map((version) => [version.id.slice(0, 8), version.siglum])),
      {
        '0e5f443d': 'r1',
        '19fd4209': 'R2',
        '755d411a': 'R1.1',
        bab25aef: 'r3',
        c9050e75: 'R4',
        '2767844e': 'L1',
        e07c4be8: 'L2',
        '7828b5bd': 'G1',
        '8a074fdb': 'r5',
      },
    );
    for (const version of rolls.versions) {
      const before = rolls.versions.findIndex((other) => other.id === version.basedOn);
      assert.ok(version.basedOn === null || before < rolls.versions.indexOf(version));
    }
  });
  it('descend r1, R2, r3, R4 to the take the reconstruction prefers', () => {
    assert.deepEqual(rolls.line.map(siglumOf), ['r1', 'R2', 'r3', 'R4']);
    assert.deepEqual(lineTo(rolls, versionOf('R4')), rolls.line);
    assert.deepEqual(lineTo(rolls, versionOf('R1.1')).map(siglumOf), ['r1', 'R1.1']);
    assert.deepEqual(lineOf(edition, versionOf('L1')).map(siglumOf), ['r1', 'R2', 'r3', 'L1']);
    assert.deepEqual(
      rolls.versions.filter((version) => version.given).map((version) => version.siglum),
      ['r1', 'R2', 'R1.1', 'r3', 'R4', 'r5'],
    );
  });
  it('change what the edition says they change', () => {
    const changes = (siglum: string): unknown => {
      const { edits, inserted, deleted } = rolls.versions.find((v) => v.siglum === siglum)?.changes ?? {};
      return [edits, inserted, deleted];
    };
    assert.deepEqual(changes('r1'), [716, { notes: 463, expression: 253 }, { notes: 0, expression: 0 }]);
    assert.deepEqual(changes('R2'), [133, { notes: 8, expression: 164 }, { notes: 8, expression: 51 }]);
    assert.deepEqual(changes('r3'), [9, { notes: 0, expression: 16 }, { notes: 0, expression: 1 }]);
    assert.deepEqual(changes('R4'), [73, { notes: 1, expression: 124 }, { notes: 1, expression: 15 }]);
    assert.deepEqual(changes('R1.1'), [9, { notes: 0, expression: 12 }, { notes: 0, expression: 4 }]);
    assert.deepEqual(changes('r5'), [0, { notes: 0, expression: 0 }, { notes: 0, expression: 0 }]);
  });
  it('have texts of 716, 829, 844 and 953 symbols, each the one before with its edits', () => {
    assert.deepEqual(
      ['r1', 'R2', 'r3', 'R4', 'R1.1', 'r5'].map((siglum) => textAt(rolls, versionOf(siglum)).length),
      [716, 829, 844, 953, 724, 953],
    );
    for (const version of rolls.versions) {
      if (!version.given) continue;
      const text = textAt(rolls, version.id);
      assert.equal(text.length, version.size, version.siglum);
      assert.deepEqual(new Set(text.map((symbol) => symbol.id)), textOf(edition, version.id), version.siglum);
    }
    // r1's text and the edits of R2, r3 and R4, one after the other, give R4's
    const text = new Set(textAt(rolls, versionOf('r1')).map((symbol) => symbol.id));
    for (const id of rolls.line.slice(1)) {
      for (const edit of rolls.edits.filter((e) => e.version === id)) {
        for (const deleted of edit.deletes) assert.ok(text.delete(deleted), `${edit.id} deletes ${deleted}`);
        for (const inserted of edit.inserts) text.add(inserted);
      }
      assert.deepEqual(text, new Set(textAt(rolls, id).map((symbol) => symbol.id)), siglumOf(id));
    }
    assert.equal(text.size, 953);
  });
  it('are marked apart symbol by symbol', () => {
    const marks = (from: string, to: string): number[] => {
      const { gone, come } = changesBetween(rolls, versionOf(from), versionOf(to));
      return [gone.length, come.length];
    };
    assert.deepEqual(marks('r1', 'R2'), [59, 172]);
    assert.deepEqual(marks('R2', 'r3'), [1, 16]);
    assert.deepEqual(marks('r3', 'R4'), [16, 125]);
    assert.deepEqual(marks('r1', 'R4'), [66, 303]);
    assert.deepEqual(marks('R4', 'r1'), [303, 66]);
    assert.deepEqual(marks('r1', 'R1.1'), [4, 12]);
    assert.deepEqual(marks('R4', 'r5'), [0, 0]);
    // between two branches: what either has that the other lacks
    assert.deepEqual(marks('R1.1', 'R2'), [59 + 12, 172 + 4]);
    // almost all of it is expression: R4 differs from r1 in eight keys' holes
    const { gone, come } = changesBetween(rolls, versionOf('r1'), versionOf('R4'));
    assert.equal(gone.filter((symbol) => symbol.kind === 'note').length, 8);
    assert.equal(come.filter((symbol) => symbol.kind === 'note').length, 8);
  });
  it('give each edit its reason, and each symbol the version and edit that inserted and deleted it', () => {
    const versions = new Set(rolls.versions.filter((v) => v.given && v.basedOn !== null).map((v) => v.id));
    assert.equal(rolls.edits.length, 133 + 9 + 73 + 9);
    for (const edit of rolls.edits) {
      assert.ok(versions.has(edit.version));
      assert.ok(edit.motivation !== null, edit.id);
      // a reason of the edition's own, in its words, or one of the vocabulary's two, musical or technical
      assert.ok(
        edit.motivation in rolls.motivations || /\/motivation\/(musical|technical)$/.test(edit.motivation),
        edit.motivation,
      );
      for (const id of edit.inserts)
        assert.deepEqual(symbolOf.get(id)?.inserted, { version: edit.version, edit: edit.id });
      for (const id of edit.deletes)
        assert.ok(symbolOf.get(id)?.deleted.some((by) => by.version === edit.version && by.edit === edit.id));
    }
    assert.equal(rolls.motivations['chord-shading'], 'Dynamische Differenzierung innerhalb eines Akkordes');
    for (const symbol of rolls.symbols) {
      assert.equal(symbol.inserted.edit === null, siglumOf(symbol.inserted.version) === 'r1', symbol.id);
      // along one line of descent a symbol is deleted once at most
      for (const line of [rolls.line, lineTo(rolls, versionOf('R1.1'))])
        assert.ok(symbol.deleted.filter((by) => line.includes(by.version)).length <= 1);
      assert.equal(isIn(symbol, rolls.line), textOf(edition, versionOf('R4')).has(symbol.id));
    }
  });
  it('are gone through edit by edit along the roll', () => {
    assert.deepEqual(
      ['r1', 'R2', 'r3', 'R4', 'R1.1'].map((siglum) => editsOf(rolls, versionOf(siglum)).length),
      [0, 133, 9, 73, 9],
    );
    for (const id of rolls.line) {
      const steps = editsOf(rolls, id);
      for (const [k, step] of steps.entries()) {
        assert.ok(step.to > step.from && (k === 0 || step.from >= steps[k - 1].from));
        // an edit is of one place: what it deletes lies where it inserts
        assert.ok(step.to - step.from < 400, `${step.id} is ${step.to - step.from} mm long`);
      }
    }
    // the upbeat is accented twice over: R2 puts a swell of the bass before it, and R4 takes that
    // out again for a forzando on the upbeat and a swell after it, each "Betonte Auftaktfigur"
    const [inR2] = editsOf(rolls, versionOf('R2'));
    const [inR4] = editsOf(rolls, versionOf('R4'));
    const kinds = (ids: readonly string[]): unknown => ids.map((id) => symbolOf.get(id)?.type);
    assert.deepEqual(kinds(inR2.inserts), ['SlowCrescendoOn', 'SlowCrescendoOff']);
    assert.deepEqual(inR4.deletes, inR2.inserts);
    assert.deepEqual(kinds(inR4.inserts), [
      'ForzandoOn',
      'ForzandoOff',
      'SlowCrescendoOn',
      'SlowCrescendoOff',
    ]);
    assert.deepEqual(
      [inR2, inR4].map((edit) => rolls.motivations[edit.motivation ?? '']),
      ['Betonte Auftaktfigur', 'Betonte Auftaktfigur'],
    );
    assert.ok(inR2.from < 1437.78 && inR2.to < 1445 && inR4.to > 1470);
  });
  it('lie on the axis, each symbol where one copy’s hole has it', () => {
    assert.equal(rolls.symbols.length, 716 + 172 + 16 + 125 + 12);
    const begins = rolls.symbols.map((symbol) => symbol.from);
    assert.deepEqual(
      begins,
      [...begins].sort((a, b) => a - b),
    );
    for (const symbol of rolls.symbols) {
      assert.ok(symbol.to > symbol.from && symbol.from > 1300 && symbol.to < 10100, symbol.id);
      assert.ok(symbol.track >= 1 && symbol.track <= 100);
      if (symbol.kind === 'note') assert.equal(symbol.track, (symbol.pitch ?? NaN) - 13);
      else
        assert.ok(
          symbol.track <= 10 === (symbol.scope === 'bass') && (symbol.track <= 10 || symbol.track >= 91),
        );
      const hole = symbol.holes[symbol.via];
      // two symbols of r3, which no red roll shows, lie where the Licensee copy Ne1 has them
      if (hole === undefined) assert.equal(symbol.via, 'Ne1');
      else assert.deepEqual(hole, [symbol.from, symbol.to]);
    }
    assert.equal(rolls.symbols.filter((symbol) => symbol.via === 'Ne1').length, 2);
    // R4's text lies as St2 has it, hole for hole
    const text = textAt(rolls, versionOf('R4'));
    assert.ok(text.every((symbol) => symbol.via === 'St2' && 'St2' in symbol.holes));
    // the copies agree on a hole's beginning to a millimetre or so
    const apart = rolls.symbols.flatMap((symbol) =>
      symbol.holes['St1'] && symbol.holes['St2']
        ? [Math.abs(symbol.holes['St1'][0] - symbol.holes['St2'][0])]
        : [],
    );
    assert.ok(apart.length > 800);
    assert.ok(apart.sort((a, b) => a - b)[apart.length >> 1] < 1);
  });
});

describe('the copies', () => {
  const copy = (siglum: string): Copy => {
    const found = rolls.copies.find((c) => c.siglum === siglum);
    assert.ok(found);
    return found;
  };
  it('show at first hand: St1 R2, St2 R4, Wi1 R1.1, and none r1 or r3', () => {
    assert.deepEqual(
      rolls.copies.map((c) => [
        c.siglum,
        siglumOf(c.shows?.version),
        c.shows?.carried,
        c.shows?.of,
        c.shows?.beside,
      ]),
      [
        ['St1', 'R2', 828, 829, 0],
        ['St2', 'R4', 953, 953, 0],
        ['Wi1', 'R1.1', 724, 724, 0],
        ['Ch1', 'L2', 953, 954, 0],
        ['Bo1', 'G1', 742, 742, 0],
        ['Sc1', undefined, undefined, undefined, undefined],
        ['Ne1', 'L1', 865, 866, 0],
        ['Go1', undefined, undefined, undefined, undefined],
        ['Si1', undefined, undefined, undefined, undefined],
      ],
    );
    const shown = new Set(rolls.copies.map((c) => siglumOf(c.shows?.version)));
    assert.ok(!shown.has('r1') && !shown.has('r3') && !shown.has('r5'));
    assert.deepEqual(
      [...shownBy(edition)].map(([id, shows]) => [id, shows.version]),
      rolls.copies.filter((c) => c.shows).map((c) => [c.id, c.shows?.version]),
    );
    const sigla = siglaOf(edition, new Set([...shownBy(edition).values()].map((shows) => shows.version)));
    assert.deepEqual([...sigla.values()].sort(), rolls.versions.map((v) => v.siglum).sort());
  });
  it('are said to carry a version where only their sound is known', () => {
    const said = (siglum: string): unknown =>
      copy(siglum).said.map(({ version, certainty }) => [siglumOf(version), certainty]);
    assert.deepEqual(said('Si1'), [
      ['r1', 'likely'],
      ['R1.1', 'possible'],
      ['R2', 'unlikely'],
    ]);
    assert.deepEqual(said('Sc1'), [
      ['R4', 'likely'],
      ['r5', 'possible'],
      ['R1.1', 'unlikely'],
      ['R2', 'unlikely'],
    ]);
    assert.deepEqual(said('Go1'), [
      ['L1', 'likely'],
      ['L2', 'unlikely'],
    ]);
  });
  it('have their dates and their scans', () => {
    assert.deepEqual(
      rolls.copies.map((c) => [
        c.siglum,
        c.date?.within ?? (c.date?.after && `after ${c.date.after}`),
        c.date?.certainty,
      ]),
      [
        ['St1', '1909-01-18', 'true'],
        ['St2', '1914-01-14', 'possible'],
        ['Wi1', '1910-10-28', 'likely'],
        ['Ch1', 'after 1916-01-01', 'true'],
        ['Bo1', 'after 1924-01-01', 'likely'],
        ['Sc1', undefined, undefined],
        ['Ne1', 'after 1916-01-01', 'true'],
        ['Go1', 'after 1916-01-01', 'true'],
        ['Si1', undefined, undefined],
      ],
    );
    assert.deepEqual(
      rolls.copies.filter((c) => c.scan).map((c) => [c.siglum, c.scan?.service, c.scan?.from, c.scan?.rows]),
      [
        [
          'St1',
          'https://stacks.stanford.edu/image/iiif/mf320jq4997%2Fmf320jq4997_0001',
          'depictions',
          128537,
        ],
        [
          'St2',
          'https://stacks.stanford.edu/image/iiif/wv912mm2332%2Fwv912mm2332_0001',
          'depictions',
          129480,
        ],
        ['Wi1', 'https://rolldesk.welte225.org/facsimiles/WR0225_02', 'calibration', 104024],
        ['Ch1', 'https://rolldesk.welte225.org/facsimiles/WelteLicensee_225', 'calibration', 90477],
        ['Bo1', 'https://rolldesk.welte225.org/facsimiles/WelteT98_225', 'calibration', 96038],
      ],
    );
    // the axis is St1's paper
    assert.equal(rolls.reference, copy('St1').id);
    assert.equal(copy('St1').alignment, null);
  });
});

describe('a scan under the symbols', () => {
  const depicted = (siglum: string) => {
    const read = edition.copies.find((c) => c.siglum === siglum);
    assert.ok(read);
    return read.holes.flatMap((hole) =>
      hole.depicted && hole.spans === 1 ? [{ ...hole, depicted: hole.depicted }] : [],
    );
  };
  it('is carried onto the axis and back', () => {
    const st2 = copyOf('St2');
    assert.ok(Math.abs(axisAt(st2, ownAt(st2, 2416.03)) - 2416.03) < 1e-9);
    // St2's paper is a fifth of a percent longer than St1's, and its scan begins 93 mm earlier on the roll
    assert.ok(Math.abs(ownAt(st2, 1437.78) - 1533.73) < 0.01);
    assert.equal(ownAt(copyOf('St1'), 1437.78), 1437.78);
    assert.ok(Math.abs(axisAtRow(st2, rowAt(st2, 5000)) - 5000) < 1e-9);
    assert.ok(Math.abs(trackAtColumn(st2, columnAt(st2, 47, 5000), 5000) - 47) < 1e-9);
  });
  for (const [siglum, across, worst] of [
    ['St2', 2, 3],
    ['St1', 4, 14],
  ] as const)
    it(`lands on the hole depictions of ${siglum}: the rows to the pixel, the columns to a few`, () => {
      const copy = copyOf(siglum);
      const holes = depicted(siglum);
      assert.ok(holes.length > 800);
      assert.equal(copy.scan.rests?.holes, holes.length);
      const off = holes.map((hole) => {
        const [x, y, width, height] = hole.depicted;
        const [from, to] = [axisAt(copy, hole.from), axisAt(copy, hole.to)];
        return {
          top: y - rowAt(copy, from),
          bottom: y + height - rowAt(copy, to),
          across: Math.abs(x + width / 2 - columnAt(copy, hole.track, (from + to) / 2)),
        };
      });
      // a hole's depiction begins and ends within a row of where its place is
      for (const hole of off) assert.ok(Math.abs(hole.top) < 1 && Math.abs(hole.bottom) < 1.1);
      assert.ok(copy.scan.rests.along < 0.05);
      const sorted = off.map((hole) => hole.across).sort((a, b) => a - b);
      assert.ok(
        sorted[Math.floor(sorted.length * 0.95)] < across,
        `${sorted[Math.floor(sorted.length * 0.95)]}`,
      );
      // never as far off as the next track
      assert.ok(sorted[sorted.length - 1] < worst && worst < copy.scan.separation / 2);
      assert.ok(copy.scan.rests.across < across);
      // the holes are some 27 pixels wide on tracks 37.8 apart, 11.82 rows to the mm
      assert.ok(copy.scan.hole > 25 && copy.scan.hole < 28);
      assert.ok(Math.abs(copy.scan.separation - 37.77) < 0.03);
      assert.ok(Math.abs(copy.scan.pxPerMm - 300.25 / 25.4) < 1e-6);
      assert.ok(copy.scan.drift.length > 20);
    });
  it('puts every symbol of R4 on a depicted hole of St2', () => {
    const st2 = copyOf('St2');
    const holes = depicted('St2');
    for (const symbol of textAt(rolls, versionOf('R4'))) {
      const [from, to] = symbol.holes['St2'] ?? [NaN, NaN];
      const [top, bottom, column] = [
        rowAt(st2, from),
        rowAt(st2, to),
        columnAt(st2, symbol.track, (from + to) / 2),
      ];
      const under = holes.filter(
        ({ depicted: [x, y, width, height] }) =>
          Math.abs(y - top) < 1.5 &&
          Math.abs(y + height - bottom) < 1.5 &&
          Math.abs(x + width / 2 - column) < 4,
      );
      assert.equal(under.length, 1, symbol.id);
      assert.equal(under[0].track, symbol.track);
    }
  });
  it('follows the edition’s measure of the tracks where no hole is depicted', () => {
    const wi1 = copyOf('Wi1');
    assert.deepEqual([wi1.scan.from, wi1.scan.rests, wi1.scan.drift], ['calibration', null, []]);
    // Roll Desk has a track's middle at offset + (track − shift) × separation: 2.79191 + (track + 4) × 37.6685
    assert.ok(Math.abs(columnAt(wi1, 8, 2000) - (2.79191 + 12 * 37.6685)) < 0.01);
  });
  it('asks a server that cuts any region for a stretch, turned so that the roll runs from left to right', () => {
    const st2 = copyOf('St2');
    const piece = stretchOf(st2, 1437.8 - 25, 2416 + 25, [1, 100], 2400);
    assert.equal(
      piece.url,
      'https://stacks.stanford.edu/image/iiif/wv912mm2332%2Fwv912mm2332_0001/99,17834,3780,12181/,2400/270/default.jpg',
    );
    assert.deepEqual([piece.rows, piece.columns, piece.along], [[17834, 30015], [99, 3879], 2400]);
    assert.ok(piece.from <= 1412.8 && piece.from > 1412.6 && piece.to >= 2441 && piece.to < 2441.2);
    assert.ok(stretchOf(st2, 1437.8, 2416, [1, 100], 800, false).url.endsWith('/,800/0/default.jpg'));
    // not beyond the scan's ends
    assert.deepEqual(stretchOf(st2, -500, 100, [1, 100], 100).rows[0], 0);
    assert.equal(stretchOf(st2, 10800, 99999, [1, 100], 100).rows[1], st2.scan.rows);
  });
  it('asks any server for its own tiles over a stretch, at the reduction the view needs', () => {
    const stanford = readInfo({
      width: 4096,
      height: 129480,
      tiles: [{ width: 1024, height: 1024, scaleFactors: [1, 2, 4, 8, 16, 32, 64] }],
      profile: ['http://iiif.io/api/image/2/level2.json'],
    });
    const rollDesk = readInfo({
      width: 4096,
      height: 104024,
      tiles: [{ width: 1024, scaleFactors: [2, 4, 8, 16, 32] }],
      profile: ['http://iiif.io/api/image/2/level0.json'],
    });
    assert.ok(stanford && rollDesk);
    assert.deepEqual([stanford.level, rollDesk.level, rollDesk.tile], [2, 0, 1024]);
    assert.equal(readInfo('no'), null);
    const st2 = copyOf('St2');
    // 1.5 pixels to the mm of the axis: a quarter of the scan's 11.8 has that, an eighth has not
    const coarse = tilesOver(st2, stanford, 1437.8, 2416, 1.5);
    assert.deepEqual(
      coarse.map((tile) => tile.url.slice(st2.scan.service.length)),
      [16384, 20480, 24576, 28672].map((row) => `/0,${row},4096,4096/1024,/0/default.jpg`),
    );
    assert.ok(coarse[0].from <= 1437.8 && (coarse.at(-1)?.to ?? 0) >= 2416);
    for (const [k, tile] of coarse.entries()) {
      assert.deepEqual([tile.across, tile.along], [1024, 1024]);
      if (k > 0) assert.equal(tile.from, coarse[k - 1].to);
    }
    // at full size, four tiles across
    const fine = tilesOver(st2, stanford, 1437.8, 2416, 8);
    assert.equal(fine.length, 4 * 13);
    assert.ok(fine.every((tile) => tile.rows[1] - tile.rows[0] === 1024 && tile.url.includes('/1024,/0/')));
    // the last tile of a scan is cut off at its end
    const end = tilesOver(st2, stanford, 10850, 10960, 1.5).at(-1);
    assert.deepEqual(end?.rows, [126976, 129480]);
    assert.ok(end.url.endsWith('/0,126976,4096,2504/1024,/0/default.jpg'));
    assert.equal(end.along, 626);
    // Roll Desk's facsimiles are tiles only, at half size the finest
    const wi1 = copyOf('Wi1');
    const tiles = tilesOver(wi1, rollDesk, 1437.8, 2416, 8);
    assert.equal(
      tiles[0].url,
      'https://rolldesk.welte225.org/facsimiles/WR0225_02/0,0,2048,2048/1024,/0/default.jpg',
    );
    assert.ok(tiles.every((tile) => /\/(0|2048),\d+,2048,2048\/1024,\/0\/default\.jpg$/.test(tile.url)));
  });
});

describe('the maps between score, take and roll', () => {
  it('ascend: a take’s dates and times, and the roll under its clock', () => {
    for (const take of layers.takes) {
      assert.equal(take.dates.length, 215);
      assert.deepEqual(take.dates[0], [0, take.zero]);
      for (let k = 1; k < take.dates.length; k++) {
        assert.ok(take.dates[k][0] > take.dates[k - 1][0], `date ${k}`);
        assert.ok(take.dates[k][1] > take.dates[k - 1][1], `ms ${k}`);
      }
    }
    for (const law of rolls.takes) {
      let before = -Infinity;
      for (let ms = 0; ms <= 200_000; ms += 500) {
        const mm = mmAtMs(law, ms);
        assert.ok(mm > before);
        before = mm;
      }
    }
    // from one end of the piece to the other, a date further on is a place further on
    const [take] = layers.takes;
    const [law] = rolls.takes;
    let before = -Infinity;
    for (let date = -720; date <= 92880 + 720; date += 90) {
      const mm = mmAtDate(take, law, date);
      assert.ok(mm > before, `date ${date}`);
      before = mm;
    }
  });
  it('are a take’s first note of each date', () => {
    layers.takes.forEach((take, k) => {
      for (const [date, ms] of take.dates) {
        const sounding = layers.notes.flatMap((n) =>
          n.date === date && n.readings[k] ? [n.readings[k].ms] : [],
        );
        assert.equal(ms, Math.min(...sounding));
        assert.equal(msAtDate(take, date), ms);
        assert.equal(dateAtMs(take, ms), date);
      }
      // straight between two dates, and on beyond the ends
      const [[d0, t0], [d1, t1]] = take.dates;
      assert.equal(msAtDate(take, (d0 + d1) / 2), (t0 + t1) / 2);
      assert.ok(msAtDate(take, -360) < take.zero);
      assert.ok(msAtDate(take, 92880) > (take.dates.at(-1)?.[1] ?? 0));
    });
    // a date whose first note does not come after the date before's is left out
    assert.deepEqual(
      datesOf([
        { date: 0, ms: 10 },
        { date: 0, ms: 5 },
        { date: 720, ms: 5 },
        { date: 1440, ms: 9 },
      ]),
      [
        [0, 5],
        [1440, 9],
      ],
    );
  });
  it('have the roll at 50.2 mm a second, quickening, within a millimetre of the holes', () => {
    for (const law of rolls.takes) {
      assert.ok(Math.abs(law.v - 50.22) < 0.01 && law.a > 0.0145 && law.a < 0.0155, JSON.stringify(law));
      assert.equal(law.rests.notes, 463);
      assert.ok(law.rests.rms < 0.6 && law.rests.worst < 3);
      for (const ms of [0, 28618, 100_000, 189_000])
        assert.ok(Math.abs(msAtMm(law, mmAtMs(law, ms)) - ms) < 1e-6);
    }
    // each note's hole begins where the law has the roll when the take strikes it
    const [take] = layers.takes;
    const [law] = rolls.takes;
    assert.equal(law.take, take.id);
    for (const n of layers.notes) {
      const reading = n.readings[R4];
      if (!reading) continue;
      const symbol = symbolOf.get(reading.symbol);
      assert.ok(symbol && Math.abs(mmAtMs(law, reading.ms) - symbol.from) < 3, n.id);
      if (n.date !== null && take.dates.some(([date, ms]) => date === n.date && ms === reading.ms))
        assert.ok(Math.abs(dateAtMm(take, law, symbol.from) - n.date) < 60, n.id);
    }
    const exact = fitLaw([0, 1, 2, 3, 4].map((t) => [t, 7 + 50 * t + (0.02 * t * t) / 2] as const));
    assert.ok(
      Math.abs(exact.x0 - 7) < 1e-9 && Math.abs(exact.v - 50) < 1e-9 && Math.abs(exact.a - 0.02) < 1e-9,
    );
    assert.ok(exact.rms < 1e-9);
  });
});

describe('what the takes name that their version no longer has', () => {
  const taken = readTakes(mei);
  it('is six notes and six pedal holes of R4’s take, and five holes of the soft pedal of r1’s', () => {
    const [r4, r1] = rolls.takes;
    const kinds = (take: Rolls['takes'][number]): string[] =>
      take.replaced.map(({ symbol }) => symbolOf.get(symbol)?.type ?? symbolOf.get(symbol)?.kind ?? 'gone');
    assert.deepEqual(
      kinds(r4).sort(),
      [
        ...Array<string>(6).fill('note'),
        ...Array<string>(4).fill('SustainPedalOn'),
        'SustainPedalOff',
        'gone',
      ].sort(),
    );
    assert.deepEqual(kinds(r1).sort(), [
      'SoftPedalOff',
      'SoftPedalOff',
      'SoftPedalOn',
      'SoftPedalOn',
      'SoftPedalOn',
    ]);
    for (const [take, text, read] of [
      [r4, textAt(rolls, versionOf('R4')), taken[R4]],
      [r1, textAt(rolls, versionOf('r1')), taken[R1]],
    ] as const) {
      const ids = new Set(text.map((symbol) => symbol.id));
      const named = new Set(read.whens.flatMap((when) => when.symbols));
      assert.deepEqual(
        take.replaced.map(({ symbol }) => symbol).sort(),
        [...named].filter((symbol) => !ids.has(symbol)).sort(),
      );
      for (const { symbol, by } of take.replaced) {
        assert.equal(standsAs(take, symbol), by);
        if (by === null) continue;
        assert.ok(ids.has(by));
        const [was, is] = [symbolOf.get(symbol), symbolOf.get(by)] as [RollSymbol, RollSymbol];
        assert.deepEqual([is.kind, is.track, is.type], [was.kind, was.track, was.type]);
        assert.ok(Math.abs(is.from - was.from) < 5, symbol);
      }
      assert.equal(standsAs(take, text[0].id), text[0].id);
    }
    // R4's six notes are holes of r1 that R2 replaced, which both takes still read: there the takes agree
    for (const { symbol, by } of r4.replaced) {
      const was = symbolOf.get(symbol);
      if (was?.kind !== 'note') continue;
      assert.deepEqual(
        [siglumOf(was.inserted.version), was.deleted.map((d) => siglumOf(d.version))],
        ['r1', ['R2']],
      );
      assert.equal(siglumOf(symbolOf.get(by ?? '')?.inserted.version), 'R2');
      const reads = layers.notes.find((n) => n.readings[R4]?.symbol === symbol);
      assert.ok(reads && !reads.differs.includes('hole'), symbol);
    }
    // r1's five are R1.1's, the una corda let up by degrees: r1's text has nothing in their place
    for (const { symbol, by } of r1.replaced) {
      assert.equal(siglumOf(symbolOf.get(symbol)?.inserted.version), 'R1.1');
      assert.equal(by, null);
    }
    // one hole of the sustain pedal the edition no longer has at all
    assert.deepEqual(
      r4.replaced.filter(({ symbol }) => !symbolOf.has(symbol)),
      [{ symbol: 'symbol_b9d3b596-e628-41d4-abe1-cae2c2ec24bb', by: null }],
    );
  });
});
