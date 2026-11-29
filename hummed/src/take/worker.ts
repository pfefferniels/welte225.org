// The take's worker: inverts a take with VocalTractLab and reads it against the roll. It keeps the
// last take's inversion, so that its movements can be read again with other options.
import { VtlEngine } from '../vtl/engine.ts';
import type { CreateVtl } from '../vtl/module.ts';
import { readBody, type Body } from './body.ts';
import { readTake } from './index.ts';
import { invert, type Inversion } from './inversion.ts';
import { performTake, takeMpm } from './mpm.ts';
import type { TakeRequest, TakeResponse } from './protocol.ts';
import type { TakeTiming } from './reading.ts';
import type { Roll } from './roll.ts';

const PASSES = 4;
const TITLE = 'A take: hummed and tapped along with the roll';

const scope = self as unknown as { postMessage(message: TakeResponse): void };
const post = (message: TakeResponse): void => {
  scope.postMessage(message);
};

const get = async (url: string): Promise<Response> => {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  return response;
};

/** VocalTractLab with the speaker, and the body's shapes read from it. */
async function load(): Promise<{ engine: VtlEngine; body: Body }> {
  const [script, speaker] = await Promise.all([
    get('vtl.js').then((r) => r.blob()),
    get('data/hummer.speaker.xml').then((r) => r.text()),
  ]);
  const url = URL.createObjectURL(script);
  try {
    importScripts(url);
  } finally {
    URL.revokeObjectURL(url);
  }
  const createVtl = (self as unknown as { createVTL: CreateVtl }).createVTL;
  const module = await createVtl({ print: () => undefined, printErr: () => undefined });
  return { engine: new VtlEngine(module, speaker), body: readBody(speaker) };
}

let loaded: ReturnType<typeof load> | null = null;
let score: Promise<string> | null = null;
let last: { take: number; inversion: Inversion; roll: Roll; timing: TakeTiming; mpm: string } | null = null;

async function handle(request: TakeRequest): Promise<void> {
  if (request.type === 'perform') {
    if (!last) throw new Error('no take to perform');
    const msm = await (score ??= get('../mpm/score.msm').then((r) => r.text()));
    post({ type: 'performed', ...performTake(msm, last.mpm, last.timing.section, request.factor) });
    return;
  }
  if (request.type === 'reread') {
    if (!last) throw new Error('no take to read again');
    const { take, inversion, roll, timing } = last;
    const { movements, reading } = readTake(inversion, roll, timing, request);
    last.mpm = takeMpm(roll, timing.section, reading, TITLE);
    post({ type: 'reread', take, movements, reading, mpm: last.mpm });
    return;
  }
  const { take, roll, timing } = request;
  const { engine, body } = await (loaded ??= load());
  const inversion = invert(engine, body, request.samples, {
    passes: PASSES,
    equalize: request.equalize,
    onPass: (pass, misfit) => {
      post({ type: 'round', take, pass, passes: PASSES, misfit });
    },
  });
  const { movements, reading } = readTake(inversion, roll, timing, request);
  const mpm = takeMpm(roll, timing.section, reading, TITLE);
  last = { take, inversion, roll, timing, mpm };
  const { tracks, voiced, copy, misfits } = inversion;
  post({ type: 'done', take, result: { tracks, voiced, copy, misfits, movements, reading, mpm } });
}

self.addEventListener('message', (event: MessageEvent<TakeRequest>) => {
  handle(event.data).catch((error: unknown) => {
    post({ type: 'failed', message: error instanceof Error ? error.message : String(error) });
  });
});
