// The layers under the piece: the corrections of what the roll was read as, and every take's reading
// of each note with the choice between them (`Layers`, made in the page by layers.ts); and the roll
// itself, its versions and the copies that show them (`Rolls`, made of the edition by
// tools/layers.ts into data/rolls.json).
import type { Midi, Ms, Ticks } from '../../shared/units.ts';

/**
 * A place along the roll on the edition's axis: mm of the reference copy's paper (St1's) from where
 * its scan begins.
 */
export type AxisMm = number;
/** A place along one copy's own paper, in mm from where its scan begins. */
export type OwnMm = number;
/**
 * A track of the Welte T-100 tracker bar: 1 at the bass edge, 100 at the treble; a key's is its
 * pitch less 13.
 */
export type Track = number;
/** A pixel of a scan at its full size: a column across the roll, a row along it. */
export type Px = number;

// ---- the takes, their readings, the choice, the corrections ----

/** One take's reading of a note: what the emulation of a version of the roll plays for it. */
export interface Reading {
  /** When it is struck, on the take's own clock (ms from where the emulated roll begins). */
  readonly ms: Ms;
  readonly duration: Ms;
  /** The roll's velocity, before anything is mapped or corrected. */
  readonly velocity: Midi;
  /** The symbol of the edition it is read from (`https://welte225.org/<id>`). */
  readonly symbol: string;
}

/** A pedal held, as a take has it. */
export interface PedalReading {
  readonly kind: 'sustain' | 'soft';
  /** When it goes down, on the take's own clock, and for how long it stays. */
  readonly ms: Ms;
  readonly duration: Ms;
  /** The symbols it is read from: the holes that put it down and let it up. */
  readonly symbols: readonly string[];
}

/** A take: the emulation of one version of the roll, aligned with the score. */
export interface Take {
  /** Its name in the transcription, `take-<version id>`; the work file names it `#take-…`. */
  readonly id: string;
  /** The version of the roll it emulates, by its id in the edition. */
  readonly version: string;
  /** Whether the reconstruction prefers it where the takes differ (`MakeChoice`). */
  readonly preferred: boolean;
  /** Its first note, on its own clock: where the roll's clock begins for it. */
  readonly zero: Ms;
  readonly presses: readonly PedalReading[];
}

/**
 * Which reading of a note the base text has, and why: `agree`, every take reads it alike;
 * `preferred`, the takes differ (`LayerNote.differs`) and the preferred take's is taken, but where a
 * choice of take over a stretch or of some notes takes another's; `only`, one take alone plays it;
 * `none`, no take does.
 */
export type Choice = 'agree' | 'preferred' | 'only' | 'none';

/** In what the readings of a note differ: the hole read, when it is struck, how long it is held, how loud. */
export type Difference = 'hole' | 'onset' | 'duration' | 'velocity';

/** A note with everything said of it below the piece. */
export interface LayerNote {
  /** The written note's `xml:id`; the written-out repeat's end in `-rend2`. */
  readonly id: string;
  /** Where the score has it; null for a grace note, to which the score gives no date. */
  readonly date: Ticks | null;
  readonly pitch: Midi;
  /** Its reading in each take, in the order of `Layers.takes`; null where a take does not play it. */
  readonly readings: readonly (Reading | null)[];
  readonly choice: Choice;
  /** In what the takes' readings differ; empty where they agree or fewer than two play it. */
  readonly differs: readonly Difference[];
  /**
   * The take whose reading the base text has, as its place in `Layers.takes`: the preferred one's,
   * but where a choice of take over a stretch or of some notes takes another's timing; null where
   * none plays it.
   */
  readonly base: number | null;
  /**
   * The take whose velocity the base text has: `base`, but where a choice of take takes another's
   * velocity; null where none plays it.
   */
  readonly velocityFrom: number | null;
  /**
   * For a note no take plays: the note of the same key on the same date that one does (the score
   * writes the key twice).
   */
  readonly double: string | null;
  /**
   * The base text's velocity through the corrections: as read, as mapped, and as the shifts leave
   * it, which is what the performance is fitted to. Null where no take plays the note.
   */
  readonly velocity: { readonly read: Midi; readonly mapped: number; readonly corrected: number } | null;
  /** The calls that corrected it, in the order they apply: the mapping first, then the shifts. */
  readonly calls: readonly string[];
}

/**
 * Where a correction holds: over the whole piece, over a stretch of the score (both ends
 * inclusive), or for the notes it names.
 */
export type Reach =
  | { readonly kind: 'piece' }
  | { readonly kind: 'stretch'; readonly from: Ticks; readonly to: Ticks }
  | { readonly kind: 'named'; readonly ids: readonly string[] };

/**
 * A `Modify` that maps the velocities onto another scale: straight lines through its points, and on
 * beyond.
 */
export interface Mapping {
  /** The call's id: `https://welte225.org/mpm/<id>` names it. */
  readonly call: string;
  /** [the roll's velocity, what it becomes]. */
  readonly points: readonly (readonly [number, number])[];
  readonly reach: Reach;
  /** The notes it reaches, by their ids, in the order of the score. */
  readonly notes: readonly string[];
}

/** A `Modify` that adds so many steps to the velocities of some notes. */
export interface Shift {
  readonly call: string;
  readonly change: number;
  readonly reach: Reach;
  readonly notes: readonly string[];
}

/** A choice of the pedalling over a stretch of the score. */
export interface PedallingChoice {
  readonly call: string;
  readonly from: Ticks;
  readonly to: Ticks;
  /** The take whose presses are taken, by its id. */
  readonly take: string;
  readonly pedals: readonly ('sustain' | 'soft')[];
}

/** A pedal's position along a press: 1 down, 0 up, from where the press goes down on. */
export interface TravelPoint {
  readonly ms: Ms;
  readonly position: number;
}

/**
 * A correction of a press of the base text (`CorrectPedal`): its line redrawn, the press removed,
 * or one the roll lacks added. The press is named as MPM Desk names it, by its pedal and the date
 * of the first note any take strikes from where it goes down (`soft-48960`).
 */
export type PedalCorrection = { readonly call: string; readonly pedal: string } & (
  | { readonly kind: 'redrawn'; readonly travel: readonly TravelPoint[] }
  | { readonly kind: 'removed' }
  | {
      readonly kind: 'added';
      readonly type: 'sustain' | 'soft';
      /** Where it goes down, on the clock of the take named, or else the preferred one's. */
      readonly onset: Ms;
      readonly take: string | null;
      readonly travel: readonly TravelPoint[];
    }
);

/** What the reconstruction changed in the velocities the roll was read with, before anything was fitted. */
export interface Corrections {
  /** The choice between the takes: the call, and the take it prefers. */
  readonly choice: { readonly call: string; readonly prefer: string } | null;
  /**
   * Choices of the pedalling over a stretch of the score (both ends inclusive): the take whose
   * presses of the pedals named sound there in the base text.
   */
  readonly pedalling: readonly PedallingChoice[];
  /** The corrections of the base text's presses, in the order they apply, after the choices. */
  readonly pedals: readonly PedalCorrection[];
  /** Every mapping applies before every shift, whatever order the calls come in. */
  readonly mappings: readonly Mapping[];
  readonly shifts: readonly Shift[];
}

export interface Layers {
  readonly takes: readonly Take[];
  /**
   * Every note of the score, and after them the grace notes the takes play, each group in the
   * score's order.
   */
  readonly notes: readonly LayerNote[];
  readonly corrections: Corrections;
}

// ---- rolls.json: the versions, the copies, the symbols, the scans ----

/** The format of the file; a reader that knows another refuses it. */
export const FORMAT = 1;

/** What a version's edits do to the text of the one it is based on. */
export interface EditCount {
  readonly edits: number;
  readonly inserted: { readonly notes: number; readonly expression: number };
  readonly deleted: { readonly notes: number; readonly expression: number };
}

/** A version of the roll: a text, the symbols a copy of it would have. */
export interface Version {
  readonly id: string;
  /**
   * Its siglum (README, "Sigla"): the letter the system, the number the generation, lowercase where
   * no copy shows it at first hand. Identity rests in the id.
   */
  readonly siglum: string;
  /** The reproducing system it is coded for: `welte-t100`, `welte-licensee`, `welte-green`. */
  readonly system: string;
  readonly basedOn: string | null;
  /** How it was made of the one it is based on, where the edition says: a transfer to another system. */
  readonly procedure: string | null;
  readonly changes: EditCount;
  /** How many symbols its text has. */
  readonly size: number;
  /**
   * Whether `Rolls.symbols` and `Rolls.edits` give its text: they do for every version that came
   * about within the line's system.
   */
  readonly given: boolean;
}

/** A date as the edition gives it: on a day, or after one. */
export interface Dated {
  readonly within?: string;
  readonly after?: string;
  readonly certainty: string | null;
}

/** A copy's scan and where the roll lies in it. */
export interface Scan {
  /**
   * The IIIF Image API service: `<service>/info.json` describes it,
   * `<service>/<region>/<size>/<rotation>/default.jpg` is a piece of it.
   */
  readonly service: string;
  /** Along the roll: a row is `pxPerMm` × the copy's own mm. */
  readonly pxPerMm: number;
  /** The scan's rows: the length the edition gives the copy, in pixels. */
  readonly rows: Px;
  /**
   * Across the roll: the middle of a track is at column `separation × track + offset`, and `drift`
   * on top.
   */
  readonly separation: Px;
  readonly offset: Px;
  /**
   * How far the paper has wandered sideways along the roll: [own mm, columns], straight between
   * the points and held beyond them. Empty where it was not measured.
   */
  readonly drift: readonly (readonly [OwnMm, Px])[];
  /** How wide a hole is: the middle width of the regions that show one; a whole track where none is shown. */
  readonly hole: Px;
  /**
   * Where this comes from: `depictions`, fitted to the regions of the scan the edition gives for
   * every hole; `calibration`, the edition's own measure of the tracks, as Roll Desk draws by it.
   */
  readonly from: 'depictions' | 'calibration';
  /**
   * For a fit, how well it rests: the holes, and how far their depictions lie from it (rows along,
   * columns across).
   */
  readonly rests: {
    readonly holes: number;
    readonly along: Px;
    readonly across: Px;
    readonly worst: Px;
  } | null;
}

/** A copy of the roll: an object, as it was read. */
export interface Copy {
  readonly id: string;
  readonly siglum: string;
  readonly keeper: string | null;
  readonly system: string;
  /** When it was punched. */
  readonly date: Dated | null;
  /**
   * How it is known: `analysis` of a scan, a `reading` on a roll reader, an `emulation`, a
   * `recording` of it played.
   */
  readonly known: string | null;
  /**
   * The version it shows at first hand, for a copy read hole by hole: the version whose text its
   * holes carry, how many of that text's symbols it has, and how many it has that the text has not.
   */
  readonly shows: {
    readonly version: string;
    readonly carried: number;
    readonly of: number;
    readonly beside: number;
  } | null;
  /** The versions it is said to carry, for a copy known from sound alone, each with how certain that is. */
  readonly said: readonly { readonly version: string; readonly certainty: string | null }[];
  /**
   * How its own places are carried onto the axis: `axis = (own + shift) × scale`, found by matching
   * its notes with the reference copy's (how many, and how far they lie apart, in mm). Null for the
   * reference copy, whose places are the axis, and for a copy without places.
   */
  readonly alignment: {
    readonly shift: number;
    readonly scale: number;
    readonly matched: number;
    readonly residual: number;
  } | null;
  readonly scan: Scan | null;
}

/** An edit: what a version inserts into, and deletes from, the text it is based on, for one reason. */
export interface Edit {
  readonly id: string;
  readonly version: string;
  /**
   * Its reason: one the edition gives in its own words, by its id (a key of `Rolls.motivations`), or
   * the vocabulary's IRI for a change said only to be musical or technical
   * (`https://w3id.org/reo/type/motivation/…`).
   */
  readonly motivation: string | null;
  /** The symbols it inserts and deletes, by their ids. */
  readonly inserts: readonly string[];
  readonly deletes: readonly string[];
}

/** A symbol of the roll's text: a note, or a hole that works the expression or a pedal. */
export interface RollSymbol {
  /** Its id in the edition: `https://welte225.org/<id>` names it. */
  readonly id: string;
  readonly kind: 'note' | 'expression';
  /** A note's pitch. */
  readonly pitch?: Midi;
  /**
   * What an expression hole does (`SlowCrescendoOn`, `SustainPedalOff` …), and for which half of
   * the keyboard.
   */
  readonly type?: string;
  readonly scope?: string;
  readonly track: Track;
  /** Where it lies on the axis, as the hole of copy `via` has it. */
  readonly from: AxisMm;
  readonly to: AxisMm;
  /** The copy whose hole places it, by its siglum. */
  readonly via: string;
  /**
   * The version that inserted it, and the edit; null for the edit of a symbol of the first version,
   * whose text is not made of changes to another.
   */
  readonly inserted: { readonly version: string; readonly edit: string | null };
  /** The versions that deleted it, each with the edit: at most one along a line of descent. */
  readonly deleted: readonly { readonly version: string; readonly edit: string }[];
  /**
   * Its hole in each scanned copy of its system that has it, by the copy's siglum: from and to on
   * the axis. A copy's scan lies under these, not under `from` and `to`, where another copy's
   * hole places the symbol.
   */
  readonly holes: Readonly<Partial<Record<string, readonly [AxisMm, AxisMm]>>>;
}

/** A take on the roll: where its clock is on the axis, and what of it the version's text no longer has. */
export interface TakeOnRoll {
  /** The take's id, as in `Layers.takes`. */
  readonly take: string;
  /**
   * Where the roll is at a time of the take: `mm = x0 + v·t + a·t²/2`, t in seconds on the take's
   * clock, fitted to its notes and the holes they are read from (the roll speeds up as the take-up
   * spool fills). `rests` says how many notes, and how far their holes lie from it, in mm.
   */
  readonly x0: AxisMm;
  readonly v: number;
  readonly a: number;
  readonly rests: { readonly notes: number; readonly rms: number; readonly worst: number };
  /**
   * The symbols the take names that its version's text does not have, the edition having changed
   * since the take was made: each with the symbol of that text that stands in its place (the same
   * key or the same kind of hole, at the same place), or null where none does.
   */
  readonly replaced: readonly { readonly symbol: string; readonly by: string | null }[];
}

export interface Rolls {
  readonly format: typeof FORMAT;
  /** The copy whose paper is the axis, by its id. */
  readonly reference: string;
  /** Every version of the edition, a version after the one it is based on. */
  readonly versions: readonly Version[];
  /**
   * The line of descent the reconstruction's takes stand on, from the first version to the
   * preferred take's.
   */
  readonly line: readonly string[];
  readonly copies: readonly Copy[];
  /** The reasons given for edits, by their ids, in the edition's words. */
  readonly motivations: Readonly<Record<string, string>>;
  /**
   * The edits of the versions given, a version's in the edition's order. The first version's are
   * its symbols and are left out.
   */
  readonly edits: readonly Edit[];
  /** The symbols of the versions given, in the order they lie on the axis. */
  readonly symbols: readonly RollSymbol[];
  readonly takes: readonly TakeOnRoll[];
}
