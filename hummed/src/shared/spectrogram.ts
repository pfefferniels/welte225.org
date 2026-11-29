// How sound is drawn: 360 log-spaced rows, 100 columns a second, in one of two styles. The melodic
// range (after Sonic Visualiser's), which the page shows, covers 40 Hz to 1.5 kHz in amplitude, so
// that the sung line stands out; the full one, up to 4.5 kHz in decibels, the tools.

/** What every style shares. */
export const SPECTROGRAM = {
  rows: 360,
  columnsPerSecond: 100,
  /** Samples between columns, of the voice (44.1 kHz). */
  hop: 441,
} as const;

/** How a level becomes a grey. */
export type SpectrogramScale =
  /** Decibels: `topDb` (of the raw FFT magnitude) darkest, `rangeDb` below it white. */
  | { readonly kind: 'db'; readonly topDb: number; readonly rangeDb: number }
  /** Amplitude: `full` (raw FFT magnitude) darkest, the fraction of it raised to `power`. */
  | { readonly kind: 'amplitude'; readonly full: number; readonly power: number };

export interface SpectrogramStyle {
  readonly fmin: number;
  readonly fmax: number;
  /** The analysis window (Hann), and the FFT it is zero-padded to. */
  readonly window: number;
  readonly fftSize: number;
  readonly scale: SpectrogramScale;
}

export const SPECTROGRAM_STYLES = {
  full: {
    fmin: 70,
    fmax: 4500,
    window: 4096,
    fftSize: 8192,
    scale: { kind: 'db', topDb: 33.09, rangeDb: 60 },
  },
  // full black at the 99th percentile of each column's peak in the voice: the line and its octave
  melodic: {
    fmin: 40,
    fmax: 1500,
    window: 8192,
    fftSize: 8192,
    scale: { kind: 'amplitude', full: 86.39, power: 1 },
  },
} as const satisfies Record<string, SpectrogramStyle>;

export type SpectrogramStyleName = keyof typeof SPECTROGRAM_STYLES;

export const isSpectrogramStyleName = (name: string | null): name is SpectrogramStyleName =>
  name !== null && Object.hasOwn(SPECTROGRAM_STYLES, name);

/** The humming's ink (RGB). */
export const INKS = {
  hum: [184, 28, 44],
} as const satisfies Record<string, readonly [number, number, number]>;
