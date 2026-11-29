// The roll edition (../edition.jsonld, exported from Roll Desk) as far as the layers read it: the
// versions and how they descend, their edits and the symbols those insert and delete, the copies
// with their holes and how each copy's places are carried onto the axis. What the file does not
// state is worked out as the edition's own software works it out: a version's text, the version a
// copy shows, the sigla.
import type { AxisMm, OwnMm } from './types.ts';

export class EditionError extends Error {
  override name = 'EditionError';
}

/** A hole of a copy (a chain of perforations), at the copy's own places. */
export interface Hole {
  readonly id: string;
  /** The copy it is in, by its id. */
  readonly copy: string;
  readonly from: OwnMm;
  readonly to: OwnMm;
  /** Its track on that copy's tracker bar, counted from 1 at the bass edge. */
  readonly track: number;
  /** How many tracks it lies across: one, but for a hole read as running into its neighbour's. */
  readonly spans: number;
  /** The region of the copy's scan that shows it: [column, row, width, height] at full size. */
  readonly depicted: readonly [number, number, number, number] | null;
}

export interface EditionSymbol {
  readonly id: string;
  readonly kind: 'note' | 'expression';
  readonly pitch?: number;
  readonly type?: string;
  readonly scope?: string;
  /** The holes that carry it, one in each copy that has it. */
  readonly carriers: readonly string[];
}

export interface EditionEdit {
  readonly id: string;
  readonly motivation: string | null;
  readonly inserts: readonly EditionSymbol[];
  readonly deletes: readonly string[];
}

export interface EditionVersion {
  readonly id: string;
  readonly system: string;
  readonly basedOn: string | null;
  readonly procedure: string | null;
  readonly edits: readonly EditionEdit[];
}

export interface EditionCopy {
  readonly id: string;
  readonly siglum: string;
  readonly keeper: string | null;
  readonly system: string;
  readonly date: {
    readonly within?: string;
    readonly after?: string;
    readonly certainty: string | null;
  } | null;
  readonly known: string | null;
  /** The versions it is said to carry (a copy known from sound alone), the edition's first statement first. */
  readonly said: readonly { readonly version: string; readonly certainty: string | null }[];
  readonly alignment: {
    readonly shift: number;
    readonly scale: number;
    readonly matched: number;
    readonly residual: number;
  } | null;
  readonly scan: string | null;
  /** The roll's length as the edition gives it, in mm of the copy's own paper. */
  readonly length: OwnMm | null;
  /** The scan's resolution in pixels to the inch, where the edition states it. */
  readonly resolution: number | null;
  /** The edition's measure of where the tracks lie in the scan, in pixels (Roll Desk draws by it). */
  readonly tracks: { readonly offset: number; readonly separation: number; readonly shift: number } | null;
  readonly holes: readonly Hole[];
}

export interface Edition {
  /** A version after the one it is based on. */
  readonly versions: readonly EditionVersion[];
  readonly copies: readonly EditionCopy[];
  /** The copy whose paper is the axis. */
  readonly reference: string;
  readonly motivations: ReadonlyMap<string, string>;
  readonly symbols: ReadonlyMap<string, EditionSymbol>;
  readonly holes: ReadonlyMap<string, Hole>;
}

type Json = Readonly<Record<string, unknown>>;
const isObject = (x: unknown): x is Json => typeof x === 'object' && x !== null && !Array.isArray(x);
const object = (x: unknown): Json => (isObject(x) ? x : {});
const list = (x: unknown): readonly unknown[] => (Array.isArray(x) ? (x as readonly unknown[]) : []);
const string = (x: unknown): string | null => (typeof x === 'string' ? x : null);
const number = (x: unknown): number | null => (typeof x === 'number' && Number.isFinite(x) ? x : null);
const idOf = (x: unknown): string | null => string(isObject(x) ? x['@id'] : x);
/** The last part of a vocabulary's IRI: `…/system/welte-t100` is `welte-t100`. */
const term = (x: unknown): string | null => idOf(x)?.split('/').pop() ?? null;
/** How certain the edition is of a statement, where it says so beside it. */
const certaintyOf = (x: unknown): string | null => {
  const stated = object(x);
  const annotation = object(stated['@annotation'] ?? stated['annotation']);
  return string(object(annotation['belief'])['certainty']);
};

function readSymbol(x: unknown): EditionSymbol {
  const symbol = object(x);
  const id = idOf(symbol);
  if (id === null) throw new EditionError('a symbol has no id');
  const carriers = list(symbol['carriers']).flatMap((carrier) => idOf(carrier) ?? []);
  const pitch = number(symbol['pitch']);
  if (symbol['@type'] === 'note' && pitch !== null) return { id, kind: 'note', pitch, carriers };
  const type = string(symbol['expressionType']);
  if (type === null) throw new EditionError(`the symbol ${id} is neither a note nor an expression`);
  return { id, kind: 'expression', type, scope: string(symbol['scope']) ?? '', carriers };
}

function readVersion(x: unknown): EditionVersion {
  const version = object(x);
  const id = idOf(version);
  if (id === null) throw new EditionError('a version has no id');
  return {
    id,
    system: term(version['system']) ?? '',
    basedOn: idOf(list(version['basedOn']).at(0)),
    procedure: term(object(version['creation'])['procedure']),
    edits: list(version['edits']).map((x): EditionEdit => {
      const edit = object(x);
      return {
        id: idOf(edit) ?? '',
        motivation: string(edit['motivation']),
        inserts: list(edit['insert']).map(readSymbol),
        deletes: list(edit['delete']).flatMap((deleted) => idOf(deleted) ?? []),
      };
    }),
  };
}

const REGION = /\/(\d+),(\d+),(\d+),(\d+)\/[^/]+\/\d+\/default\.jpg$/;

function readCopy(x: unknown): EditionCopy {
  const copy = object(x);
  const id = idOf(copy);
  const siglum = string(copy['siglum']);
  if (id === null || siglum === null) throw new EditionError('a copy has no id or no siglum');
  const production = object(copy['production']);
  const measurements = object(copy['measurements']);
  const date = object(production['date']);
  const within = string(date['within']);
  const after = string(date['after']);
  const alignment = object(measurements['alignment']);
  const shift = number(object(alignment['shift'])['horizontal']);
  const scale = number(alignment['scale']);
  const separation = number(object(measurements['holeSeparation'])['value']);
  const bass = number(object(measurements['margins'])['bass']);
  const calibration = object(measurements['trackCalibration']);
  // without a calibration of its own a scan's tracks are counted from its bass margin, as Roll Desk counts them
  const tracks =
    number(calibration['separation']) !== null
      ? {
          offset: number(calibration['offset']) ?? 0,
          separation: number(calibration['separation']) ?? 0,
          shift: number(calibration['shift']) ?? 0,
        }
      : separation !== null && bass !== null
        ? { offset: bass + 1.5 * separation, separation, shift: 0 }
        : null;
  const holes = list(production['produced']).flatMap((x): Hole[] => {
    const hole = object(x);
    const horizontal = object(hole['horizontal']);
    const from = number(horizontal['from']);
    const vertical = object(hole['vertical']);
    const track = number(vertical['from']);
    const holeId = idOf(hole);
    if (hole['@type'] !== 'HoleChain' || holeId === null || from === null || track === null) return [];
    const region = REGION.exec(string(hole['depiction']) ?? '');
    return [
      {
        id: holeId,
        copy: id,
        from,
        to: number(horizontal['to']) ?? from,
        track,
        spans: Math.abs((number(vertical['to']) ?? track) - track) + 1,
        depicted: region
          ? [Number(region[1]), Number(region[2]), Number(region[3]), Number(region[4])]
          : null,
      },
    ];
  });
  return {
    id,
    siglum,
    keeper: string(object(copy['keeper'])['name']),
    system: term(production['system']) ?? '',
    date:
      within !== null || after !== null
        ? {
            ...(within !== null && { within }),
            ...(after !== null && { after }),
            certainty: certaintyOf(date),
          }
        : null,
    known: string(object(copy['readFrom'])['kind']),
    said: list(copy['carries']).flatMap((carried) => {
      const version = idOf(carried);
      return version === null ? [] : [{ version, certainty: certaintyOf(carried) }];
    }),
    alignment:
      shift !== null && scale !== null
        ? {
            shift,
            scale,
            matched: number(alignment['matched']) ?? 0,
            residual: number(alignment['residual']) ?? 0,
          }
        : null,
    scan: string(copy['scan']),
    length: number(object(measurements['dimensions'])['height']),
    resolution: number(object(measurements['scanResolution'])['value']),
    tracks,
    holes,
  };
}

/**
 * The edition, read. A version stands after the one it is based on, whatever order the file has
 * them in. Further beliefs about what a copy carries, which the file keeps apart from the copy
 * (`@included`), are added to the copy's own.
 */
export function readEdition(json: unknown): Edition {
  const file = object(json);
  const read = list(file['versions']).map(readVersion);
  const versions: EditionVersion[] = [];
  const placed = new Set<string>();
  while (versions.length < read.length) {
    const next = read.filter((v) => !placed.has(v.id) && (v.basedOn === null || placed.has(v.basedOn)));
    if (next.length === 0) throw new EditionError('the versions do not descend from a first one');
    for (const version of next) {
      versions.push(version);
      placed.add(version.id);
    }
  }
  const further = new Map<string, { version: string; certainty: string | null }[]>();
  for (const x of list(file['@included'])) {
    const statement = object(object(x)['@id']);
    const copy = idOf(statement);
    const certainty = string(object(object(x)['belief'])['certainty']);
    for (const carried of list(statement['carries'])) {
      const version = idOf(carried);
      if (copy !== null && version !== null)
        further.set(copy, [...(further.get(copy) ?? []), { version, certainty }]);
    }
  }
  const copies = list(file['copies'])
    .map(readCopy)
    .map((copy) => ({ ...copy, said: [...copy.said, ...(further.get(copy.id) ?? [])] }));
  const reference = string(file['referenceCopy']);
  if (reference === null || !copies.some((copy) => copy.id === reference))
    throw new EditionError('the edition names no reference copy');
  const symbols = new Map<string, EditionSymbol>();
  for (const version of versions)
    for (const edit of version.edits) for (const symbol of edit.inserts) symbols.set(symbol.id, symbol);
  return {
    versions,
    copies,
    reference,
    motivations: new Map(
      list(file['motivations']).flatMap((x): [string, string][] => {
        const id = idOf(x);
        const note = string(object(x)['note']);
        return id !== null && note !== null ? [[id, note]] : [];
      }),
    ),
    symbols,
    holes: new Map(copies.flatMap((copy) => copy.holes.map((hole) => [hole.id, hole]))),
  };
}

/** A place of a copy's own paper on the axis: `(own + shift) × scale`; the reference copy's are the axis. */
export const onAxis = (copy: Pick<EditionCopy, 'alignment'>, own: OwnMm): AxisMm =>
  copy.alignment ? (own + copy.alignment.shift) * copy.alignment.scale : own;

/** The versions a version descends from and itself, the first version first. */
export function lineOf(edition: Edition, version: string): string[] {
  const line: string[] = [];
  for (let id: string | null = version; id !== null;) {
    const found = edition.versions.find((v) => v.id === id);
    if (!found) throw new EditionError(`the edition has no version ${id}`);
    line.unshift(found.id);
    id = found.basedOn;
  }
  return line;
}

/** A version's text: the symbols its line of descent has inserted and not deleted, by their ids. */
export function textOf(edition: Edition, version: string): Set<string> {
  const text = new Set<string>();
  for (const id of lineOf(edition, version))
    for (const edit of edition.versions.find((v) => v.id === id)?.edits ?? []) {
      for (const symbol of edit.inserts) text.add(symbol.id);
      for (const deleted of edit.deletes) text.delete(deleted);
    }
  return text;
}

/** What a copy shows at first hand. */
export interface Shown {
  readonly version: string;
  /** How many of the version's symbols the copy has, of how many, and how many it has beside them. */
  readonly carried: number;
  readonly of: number;
  readonly beside: number;
}

/**
 * The version each copy shows at first hand, for the copies read hole by hole: the version whose
 * text is nearest to the symbols the copy's holes carry. A version that changes nothing cannot be
 * told from the one it is based on, and the copy shows that one.
 */
export function shownBy(edition: Edition): Map<string, Shown> {
  const texts = edition.versions.map((version) => ({ version, text: textOf(edition, version.id) }));
  const shown = new Map<string, Shown>();
  for (const copy of edition.copies) {
    if (copy.holes.length === 0) continue;
    const own = new Set(copy.holes.map((hole) => hole.id));
    const has = new Set(
      [...edition.symbols.values()].filter((s) => s.carriers.some((hole) => own.has(hole))).map((s) => s.id),
    );
    let best: (Shown & { apart: number }) | null = null;
    for (const { version, text } of texts) {
      const carried = [...text].filter((symbol) => has.has(symbol)).length;
      const beside = has.size - carried;
      const apart = text.size - carried + beside;
      if (best === null || apart < best.apart)
        best = { version: version.id, carried, of: text.size, beside, apart };
    }
    if (best)
      shown.set(copy.id, { version: best.version, carried: best.carried, of: best.of, beside: best.beside });
  }
  return shown;
}

const LETTERS: Readonly<Record<string, string>> = {
  'welte-t100': 'R',
  'welte-licensee': 'L',
  'welte-green': 'G',
};

/**
 * The versions' sigla, read off the stemma as the site's README states the rule: a letter for the
 * system, a number for the generation within it, an appended number for a branch that leaves a
 * generation. The main line runs through the child of the same system that carries the most of
 * the stemma. A transfer begins its own system's count, several by the generation they derive
 * from. A version no copy shows at first hand is in lowercase.
 */
export function siglaOf(edition: Edition, shown: ReadonlySet<string>): Map<string, string> {
  const children = (id: string): EditionVersion[] => edition.versions.filter((v) => v.basedOn === id);
  const carries = (id: string): number => children(id).reduce((sum, child) => sum + 1 + carries(child.id), 0);
  const sigla = new Map<string, string>();
  /** A version named `stem` + `count`, and those of its system that come from it. */
  const name = (version: EditionVersion, stem: string, count: number): void => {
    const siglum = `${stem}${count}`;
    sigla.set(version.id, shown.has(version.id) ? siglum : siglum.toLowerCase());
    children(version.id)
      .filter((child) => child.system === version.system)
      .sort((a, b) => carries(b.id) - carries(a.id))
      .forEach((child, k) => {
        if (k === 0) name(child, stem, count + 1);
        else name(child, `${siglum}.`, k);
      });
  };
  const depth = (version: EditionVersion): number => lineOf(edition, version.id).length;
  const systemOf = (id: string | null): string | null =>
    edition.versions.find((v) => v.id === id)?.system ?? null;
  // the versions that begin a system's count: the first of all, and every transfer
  const entering = edition.versions.filter((v) => systemOf(v.basedOn) !== v.system);
  for (const system of new Set(entering.map((v) => v.system)))
    entering
      .filter((v) => v.system === system)
      .sort((a, b) => depth(a) - depth(b))
      .forEach((version, k) => {
        name(version, LETTERS[system] ?? system, k + 1);
      });
  return sigla;
}
