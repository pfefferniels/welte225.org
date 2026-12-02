// The reasons drawn over the stops after the ideas (base-roll.ts), each while what it is the reason
// for changes on the roll: a shift's text over its hull, laid out as the ideas' words are at rest
// (base-words.ts), dimmed beside the one pointed at, which stands in full; and a caption over the
// roll in view, in the ideas' lettering with a line of figures under it, for what reaches every
// note: the mapping, the choice of take with the colour of each copy, the emulation.
import { atRest, inView, litOver, unrepeated, type Hanging, type Hung as Laid } from './base-words.ts';
import type { Hung } from './base-roll.ts';
import type { Room } from './aside.ts';
import { clamp, fitted, HULL, lerp, type Rect } from './geometry.ts';
import type { ThingAt } from './pointer.ts';
import type { Remark } from './remarks.ts';
import type { Sheet } from './sheet.ts';
import { BESIDE, FOUND, label, type Ink } from './words-paint.ts';
import { INSET, swellAt, WORDS, type Lettering } from './words-text.ts';

/** The corrections' texts by the calls they name, and the lettering they are drawn in. */
export interface Texts {
  readonly said: ReadonlyMap<string, Remark>;
  readonly lettering: Lettering;
}

/** A shift's text to be laid out over its hull. */
type Over = Laid & {
  readonly call: string;
  readonly remark: Remark;
  readonly text: string;
  readonly font: string;
};

/**
 * The shifts' texts at opacity `amount`, in the ideas' lettering as the piece is played as it is:
 * at rest as base-words.ts lays them out, dimmed beside the one of the shift `lit`, which stands in
 * full over its hull. A draft's ground is the draft's colour. Returns where they were drawn.
 */
export function paintShiftTexts(
  sheet: Sheet,
  hung: readonly Hung[],
  { said, lettering }: Texts,
  amount: number,
  lit: string | null,
): ThingAt[] {
  if (amount <= 0.01) return [];
  const swell = swellAt(0);
  const room = lettering.room;
  // the shifts that have a text, in the order they are struck
  const over = hung
    .flatMap(({ call, rects, first }): (Over & { readonly first: number; readonly count: number })[] => {
      const remark = said.get(call);
      if (!remark) return [];
      const font = lettering.faceOf(remark);
      const text = remark.text.replace(/\s+/g, ' ').trim();
      return [
        {
          call,
          remark,
          text,
          font,
          first,
          count: rects.length,
          xa: Math.min(...rects.map((r) => r.x)) - HULL,
          xb: Math.max(...rects.map((r) => r.x + r.w)) + HULL,
          top: Math.min(...rects.map((r) => r.y)) - HULL,
          w: lettering.width(text, font) * swell.scale,
        },
      ];
    })
    .sort((a, b) => a.first - b.first || b.count - a.count);
  const stands = unrepeated(
    over.map(({ text, xa }) => ({ text, x: xa })),
    sheet.view,
  );
  const resting = over.filter((_, k) => stands[k]);
  const places = atRest(resting, WORDS, room, sheet.x(0) + INSET.left, Infinity);
  // the text of the shift pointed at stands in full while its hull is in view
  const pointed = over.find(({ call, xa, xb }) => call === lit && sheet.seen(xa, xb)) ?? null;
  const found: ThingAt[] = [];
  const paint = (one: Over, at: Hanging, from: number, to: number, ink: Ink, shows: number): void => {
    const measure = (words: string): number => lettering.width(words, one.font) * swell.scale;
    const words = fitted(one.text, to - from, measure);
    if (words === null) return;
    const w = measure(words);
    const cx = clamp(at.cx, from + w / 2, to - w / 2);
    const box = label(
      sheet,
      lettering,
      words,
      one.font,
      cx,
      at.cy,
      { ...ink, draft: one.remark.draft },
      swell,
    );
    if (shows >= FOUND) found.push({ thing: { kind: 'shift', id: one.call }, ...box, words: true });
  };
  const beside = pointed ? 1 : 0;
  resting.forEach((one, k) => {
    const at = places[k];
    if (!at || one === pointed || !sheet.seen(at.left, at.right)) return;
    const { from, to, shows } = inView(at, room);
    const whole = amount * shows;
    paint(
      one,
      at,
      from,
      to,
      {
        strength: whole * lerp(1, BESIDE.words, beside),
        ground: 0.8 * whole * lerp(1, BESIDE.ground, beside),
        lit: 0,
      },
      whole,
    );
  });
  if (pointed) {
    const at = litOver(pointed, WORDS, room);
    paint(pointed, at, room.left, room.right, { strength: amount, ground: 0.96 * amount, lit: amount }, 1);
  }
  return found;
}

/** A colour named in a caption's line of figures. */
export interface Keyed {
  readonly colour: string;
  readonly label: string;
}

/**
 * A caption: its reason in the ideas' lettering (`draft` where the text is not yet reviewed), and
 * under it a line of figures, each part after a swatch where it names a colour.
 */
export interface Caption {
  readonly said: string;
  readonly draft?: boolean | undefined;
  readonly figures: readonly (string | Keyed)[];
}

/** The figures' size, a swatch's, and the room between the parts. */
const FIGURES = 11;
const SWATCH = 9;
const GAP = 12;

/** The least width a caption takes beside what lies over the roll, before it goes under it instead. */
const BESIDE_AT_LEAST = 320;
/** The room kept between a caption and what lies over the roll. */
const KEEP = 10;

/**
 * Where a caption `needs` wide and `tall` high stands: at the top of the room words may take, in the
 * widest stretch of it that nothing lying over the roll (`over`: the stop's panel, the zoom) takes,
 * as wide as that stretch; where none is wide enough, under all of them, across the room.
 */
export function captionPlace(
  room: Pick<Room, 'top' | 'left' | 'right'>,
  over: readonly Rect[],
  needs: number,
  tall: number,
): { readonly left: number; readonly right: number; readonly top: number } {
  const across = over.filter(({ y, h }) => y < room.top + tall + KEEP && y + h > room.top - KEEP);
  const taken = across.map(({ x, w }) => [x - KEEP, x + w + KEEP] as const).sort(([a], [b]) => a - b);
  let widest = { left: room.left, right: room.left };
  let from = room.left;
  for (const [xa, xb] of [...taken, [room.right, room.right] as const]) {
    const to = Math.min(xa, room.right);
    if (to - from > widest.right - widest.left) widest = { left: from, right: to };
    from = Math.max(from, xb);
  }
  if (widest.right - widest.left >= Math.min(needs, BESIDE_AT_LEAST)) return { ...widest, top: room.top };
  return {
    left: room.left,
    right: room.right,
    top: Math.max(room.top, ...across.map(({ y, h }) => y + h + KEEP)),
  };
}

/**
 * A caption at opacity `amount`, over the roll in view, at the top of the room words may take and
 * clear of what lies over the roll (`over`).
 */
export function paintCaption(
  sheet: Sheet,
  lettering: Lettering,
  caption: Caption,
  amount: number,
  over: readonly Rect[],
): void {
  if (amount <= 0.01) return;
  const { c, palette } = sheet;
  const swell = swellAt(0);
  const font = `600 ${Math.round(16 * 1.15 * 100) / 100}px ${palette.serif}`;
  const measure = (words: string): number => lettering.width(words, font) * swell.scale;
  const said = caption.said.replace(/\s+/g, ' ').trim();
  // the figures in their own lettering, each part after a swatch where it names a colour
  c.font = `400 ${FIGURES}px ${palette.sans}`;
  const parts = caption.figures.map((part) => {
    const words = typeof part === 'string' ? part : part.label;
    const keyed = typeof part === 'string' ? null : part.colour;
    return { words, keyed, w: c.measureText(words).width + (keyed ? SWATCH + 4 : 0) };
  });
  const figures = parts.reduce((sum, { w }) => sum + w, 0) + GAP * Math.max(0, parts.length - 1);
  const tall = WORDS + (parts.length > 0 ? FIGURES + 8 : 0);
  const room = captionPlace(lettering.room, over, Math.max(measure(said), figures) + 16, tall);
  const text = fitted(said, room.right - room.left - 16, measure);
  const cx = (room.left + room.right) / 2;
  const cy = room.top + WORDS / 2 + 2;
  if (text !== null)
    label(
      sheet,
      lettering,
      text,
      font,
      cx,
      cy,
      { strength: amount, ground: 0.92 * amount, lit: 0, draft: caption.draft === true },
      swell,
    );
  if (parts.length === 0) return;
  // the figures on a ground of their own, under the reason; words alone cut where they are too wide
  c.font = `400 ${FIGURES}px ${palette.sans}`;
  const most = room.right - room.left - 10;
  const shown =
    figures > most && parts.every(({ keyed }) => keyed === null)
      ? [
          {
            words:
              fitted(parts.map(({ words }) => words).join(' · '), most, (one) => c.measureText(one).width) ??
              '',
            keyed: null,
            w: Math.min(figures, most),
          },
        ]
      : parts;
  const width = Math.min(most, shown.reduce((sum, { w }) => sum + w, 0) + GAP * (shown.length - 1));
  const y = cy + WORDS / 2 + 2 + FIGURES / 2 + 2;
  let x = clamp(cx - width / 2, room.left + 5, Math.max(room.left + 5, room.right - 5 - width));
  c.globalAlpha = 0.92 * amount;
  c.fillStyle = '#ffffff';
  sheet.rounded(x - 5, y - FIGURES / 2 - 3, width + 10, FIGURES + 6, 3);
  c.fill();
  c.textBaseline = 'middle';
  c.textAlign = 'left';
  for (const { words, keyed, w } of shown) {
    if (keyed) {
      c.globalAlpha = amount;
      c.fillStyle = keyed;
      sheet.rounded(x, y - SWATCH / 2, SWATCH, SWATCH, 2);
      c.fill();
    }
    c.globalAlpha = amount;
    c.fillStyle = palette.muted;
    c.fillText(words, x + (keyed ? SWATCH + 4 : 0), y + 0.5);
    x += w + GAP;
  }
  c.globalAlpha = 1;
}
