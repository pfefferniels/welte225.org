// VocalTractLab loaded in a worker beside vtl.js, with the speaker. Its script is fetched and run
// from a blob rather than imported by address, which would hold the thread up until it came.
import { fetched, fetchedText } from '../shared/files.ts';
import { VtlEngine } from './engine.ts';
import type { CreateVtl } from './module.ts';

/** VocalTractLab with the speaker (data/hummer.speaker.xml), and the speaker's text. */
export async function loadVtl(): Promise<{ readonly engine: VtlEngine; readonly speaker: string }> {
  const [script, speaker] = await Promise.all([
    fetched('vtl.js').then((r) => r.blob()),
    fetchedText('data/hummer.speaker.xml'),
  ]);
  const url = URL.createObjectURL(script);
  try {
    importScripts(url);
  } finally {
    URL.revokeObjectURL(url);
  }
  const createVtl = (self as unknown as { createVTL: CreateVtl }).createVTL;
  const module = await createVtl({ print: () => undefined, printErr: () => undefined });
  return { engine: new VtlEngine(module, speaker), speaker };
}
