// The melody the voice sings: the piece's top voice, its ids kept in data/melody.json so that the
// worker need not load the transcription; and the piece struck again, which data/melody.json picks.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { performMsmToData } from 'espressivo';
import { readPerformance, type Note } from '../src/hummer/performance.ts';
import { ELABORATION, MELODY_OCTAVES, shapeAt } from '../src/shared/shape.ts';
import { performedParts } from '../src/worker/piano.ts';
import { melodyLine, SHORTEST_STRIKE, strikesInOrder, topVoiceIds } from '../src/worker/repeats.ts';
import { loadMaterials, loadPianoScore, loadReduction, loadScore, ROOT } from '../tools/node-support.ts';

const ids = JSON.parse(readFileSync(join(ROOT, 'data/melody.json'), 'utf8')) as string[];

describe('the melody', () => {
  it('is the transcription’s top voice (else: npm run melody)', () => {
    assert.deepEqual(ids, topVoiceIds(readFileSync(join(ROOT, '../mpm/transcription.mei'), 'utf8')));
  });

  it('is one note at a time, each in the score, by octaves where it is sung', () => {
    const { msm } = loadScore();
    const line = melodyLine(msm, new Set(ids), loadReduction().bars, MELODY_OCTAVES);
    const notes = line.events.flatMap((e) => (e.kind === 'note' ? [e] : []));
    assert.ok(notes.length > 150, String(notes.length));
    notes.forEach((n, i) => {
      assert.ok(n.end > n.start);
      if (i > 0) assert.ok(n.start >= (notes[i - 1]?.end ?? 0));
      assert.ok(msm.includes(`xml:id="${n.ref}"`), n.ref);
      // below where the piano plays it: Träumerei's melody lies above C4
      assert.ok(n.pitch < 60, String(n.pitch));
    });
  });

  it('lies as far over the melodic reduction as over its singing: the roll draws the voice where the melody is', () => {
    const reduction = loadReduction();
    const melody = melodyLine(loadScore().msm, new Set(ids), reduction.bars, 0).events.flatMap((e) =>
      e.kind === 'note' ? [e] : [],
    );
    // each of its notes, so moved, within a major third of what the melody spans within a bar of it
    const BAR = 2880;
    for (const n of reduction.events) {
      if (n.kind !== 'note') continue;
      const near = melody.filter((m) => m.end > n.start - BAR && m.start < n.end + BAR).map((m) => m.pitch);
      const moved = n.pitch - 12 * MELODY_OCTAVES;
      assert.ok(moved >= Math.min(...near) - 4 && moved <= Math.max(...near) + 4, `${n.id}: ${moved}`);
    }
  });
});

describe('the piece struck again', () => {
  const count = (msm: string): number => (msm.match(/<note\b/g) ?? []).length;
  const piece = loadScore();

  it('strikes every voice again on every eighth, the melody alone on every sixteenth', () => {
    const eighths = loadMaterials().piece('piece on eighths');
    const sixteenths = loadMaterials().piece('piece on sixteenths');
    assert.ok(count(eighths.msm) > 2 * count(piece.msm));
    const again = [...sixteenths.msm.matchAll(/xml:id="([^"]+)-r\d+"/g)].map((m) =>
      m[1].replace(/-rend2$/, ''),
    );
    assert.ok(again.length > 300);
    assert.ok(again.every((id) => ids.includes(id)));
  });

  it('keeps a note whole in its first strike, so that its articulation is the whole note’s', () => {
    const tags = (msm: string): Map<string, string> =>
      new Map([...msm.matchAll(/<note\b[^>]*xml:id="([^"]+)"[^>]*>/g)].map((m) => [m[1], m[0]]));
    const length = (tag: string | undefined): number => Number(/\sduration="([^"]+)"/.exec(tag ?? '')?.[1]);
    const date = (tag: string | undefined): number => Number(/\sdate="([^"]+)"/.exec(tag ?? '')?.[1]);
    const written = tags(piece.msm);
    const struck = tags(loadMaterials().piece('piece on sixteenths').msm);
    // the b♭′ of bar 19 that a finger holds over (fingerpedal-3): as long as written, and struck
    // again once, a sixteenth from its end
    assert.equal(length(struck.get('nel8wtc')), length(written.get('nel8wtc')));
    assert.equal(length(struck.get('nel8wtc')), 360);
    assert.equal(date(struck.get('nel8wtc-r1')), 52740);
    assert.equal(length(struck.get('nel8wtc-r1')), 180);
    for (const [id, tag] of struck)
      if (!/-r\d+$/.test(id)) assert.equal(length(tag), length(written.get(id)), id);
  });
});

describe('a note struck again, performed', () => {
  /** A strike: the note's id (and which strike it is), when it is struck and let go. */
  const strike = (id: string, onMs: number, endMs: number): Note => ({
    id,
    pitch: 72,
    date: 0,
    duration: 0,
    velocity: 40,
    ornamented: false,
    onMs,
    endMs,
  });
  const times = (notes: readonly Note[]): [string, number, number][] =>
    notes.map(({ id, onMs, endMs }) => [id, onMs, endMs]);

  it('is one key struck again and again, until the note ends where it ends as a whole', () => {
    // held over by an articulation: its first strike, the whole note, ends late; so does its last
    const legato = [strike('n', 0, 700), strike('n-r1', 250, 500)];
    assert.deepEqual(times(strikesInOrder(legato)), [
      ['n', 0, 250],
      ['n-r1', 250, 700],
    ]);
    // shortened by an articulation: what the note no longer reaches is not struck
    const short = [strike('n', 0, 330), strike('n-r1', 250, 500), strike('n-r2', 500, 750)];
    assert.deepEqual(times(strikesInOrder(short)), [
      ['n', 0, 250],
      ['n-r1', 250, 330],
    ]);
    // a note struck once, and a note whose id merely looks like a strike's, stay as they are
    const alone = [strike('m', 0, 400), strike('m-rend2', 500, 900)];
    assert.deepEqual(times(strikesInOrder(alone)), times(alone));
  });

  it('is struck no sooner than the strike before it, nor so close that it trembles', () => {
    // rolled late, the note's own strike comes after its first strike again, which is left out
    const rolled = [strike('n', 300, 1000), strike('n-r1', 250, 500), strike('n-r2', 500, 750)];
    assert.deepEqual(times(strikesInOrder(rolled)), [
      ['n', 300, 500],
      ['n-r2', 500, 1000],
    ]);
    // a roll on a date struck again moves its strike right up to the next, which is left out
    const close = [strike('n', 0, 750), strike('n-r1', 490, 500), strike('n-r2', 500, 750)];
    assert.deepEqual(times(strikesInOrder(close)), [
      ['n', 0, 490],
      ['n-r1', 490, 750],
    ]);
  });

  describe('in the piece on sixteenths, as Grünfeld plays it', () => {
    const at = ELABORATION.points[ELABORATION.piano.plays.indexOf('piece on sixteenths')];
    // struck again as the table has it, whether or not the piano strikes it so now (STRUCK_AGAIN)
    const struck = { ...loadPianoScore(at), ...loadMaterials().piece('piece on sixteenths') };
    const notes = performedParts(struck, shapeAt(at)).piece().notes;
    const strikesOf = (id: string): Note[] =>
      notes.filter((n) => n.id === id || n.id.startsWith(`${id}-r`)).sort((a, b) => a.onMs - b.onMs);

    it('holds the melody of bar 10 over as its Überlegato has it, from the last strike of each note', () => {
      // the c‴ is still down when the f″ after it is struck
      const c = strikesOf('n10g2bbj-rend2');
      const [f] = strikesOf('nv84jxp-rend2');
      assert.equal(c.length, 2);
      assert.ok(c[0].endMs === c[1].onMs);
      assert.ok(c[1].endMs > f.onMs + 50, `${c[1].endMs - f.onMs} ms`);
    });

    it('strikes the f′ of the last chord no longer than its articulation lets it sound', () => {
      // a half note on every sixteenth would be eight strikes; shortened to 0.74 of it, six
      const f = strikesOf('n1ennzqw');
      assert.equal(f.length, 6);
      for (let k = 0; k + 1 < f.length; k++) assert.equal(f[k].endMs, f[k + 1].onMs);
    });

    it('strikes a key again only after the strike before it has sounded, and lets each sound', () => {
      const strikes = new Map<string, Note[]>();
      for (const n of notes) {
        const id = n.id.replace(/-r\d+$/, '');
        strikes.set(id, [...(strikes.get(id) ?? []), n]);
      }
      const which = (n: Note): number => Number(/-r(\d+)$/.exec(n.id)?.[1] ?? 0);
      let struck = 0;
      for (const list of strikes.values()) {
        if (list.length < 2) continue;
        struck++;
        list.sort((a, b) => which(a) - which(b));
        list.forEach((n, k) => {
          assert.ok(n.endMs - n.onMs >= SHORTEST_STRIKE, `${n.id}: ${n.endMs - n.onMs} ms`);
          const next = list.at(k + 1);
          if (next) assert.equal(n.endMs, next.onMs, n.id);
        });
      }
      assert.ok(struck > 150, String(struck));
    });
  });

  it('rolls a chord struck again between the chords rolled before and after it', () => {
    const { mpm } = loadMaterials().piece('piece on eighths');
    const morphs = [...mpm.matchAll(/<ornament date="(\d+)" name\.ref="(def_morph_\d+)"/g)];
    assert.ok(morphs.length > 100);
    // each has its definition, in the style the map's ornaments are found in
    for (const [, , name] of morphs) assert.ok(mpm.includes(`<ornamentDef name="${name}">`), name);
    // halfway between two rolls, halfway between their spreads: at 1080, between 720 and 1440
    const spread = (name: string): number =>
      Number(
        new RegExp(`<ornamentDef name="${name}">[\\s\\S]*?frameLength="([-\\d.]+)ticks"`).exec(mpm)?.[1],
      );
    assert.ok(
      Math.abs(
        spread('def_morph_1080') -
          (spread('def_global_ornament_720') + spread('def_global_ornament_1440')) / 2,
      ) < 1e-3,
    );
  });

  it('rolls only the strikes again: a note struck for the first time is played as the piece plays it', () => {
    const materials = loadMaterials();
    const { mpm } = materials.piece('piece on sixteenths');
    // each roll names its strikes, and no note struck there for the first time
    for (const [, order] of mpm.matchAll(
      /<ornament date="\d+" name\.ref="def_morph_\d+"[^>]*note\.order="([^"]*)"/g,
    ))
      for (const id of order.split(' ')) assert.match(id, /^#.+-r\d+$/, order);
    // the bass under a melody struck again, wherever the piece's MPM rolls nothing (bar 4: the
    // eighths under the held g' and e', 10440 to 11160), sounds as it does in the piece
    const piece = materials.piece('piece');
    const rolled = new Set(
      [...piece.mpm.matchAll(/<ornament date="([\d.]+)"/g)].map(([, date]) => Number(date)),
    );
    const performed = (score: { msm: string; mpm: string }): Map<string, Note> =>
      new Map(
        readPerformance(performMsmToData(score, { expandOrnaments: false })).notes.map((n) => [n.id, n]),
      );
    const own = performed(piece);
    let compared = 0;
    for (const [id, note] of performed(materials.piece('piece on sixteenths'))) {
      const was = own.get(id);
      if (!was || rolled.has(note.date)) continue;
      compared++;
      assert.ok(Math.abs(note.onMs - was.onMs) < 1e-6, `${id}: ${note.onMs - was.onMs} ms`);
      assert.ok(
        Math.abs(note.velocity - was.velocity) < 1e-6,
        `${id}: velocity ${note.velocity - was.velocity}`,
      );
    }
    assert.ok(compared > 100, String(compared));
  });
});
