// The pages in a real browser: serve the site (the repository root, as GitHub Pages does), open the
// roll, the front page, and play it from the line with Space, and open the take's page and listen to
// its bars; fail on any page error, any file that is not there, and a voice rendered ahead that the
// roll asks for and its manifest does not list. Needs Playwright with Chromium installed (not a
// dependency of this project):   npm run smoke
import { createReadStream, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import type { AddressInfo } from 'node:net';
import { extname, join, normalize } from 'node:path';
import { parseVoiceManifest, VOICE_DIRECTORY } from '../src/shared/voice-recordings.ts';
import { ROOT } from './node-support.ts';

/** The part of Playwright this uses. */
interface Page {
  goto(url: string): Promise<unknown>;
  waitForFunction(fn: string, arg?: unknown, options?: { timeout: number }): Promise<unknown>;
  textContent(selector: string): Promise<string | null>;
  click(selector: string): Promise<void>;
  focus(selector: string): Promise<void>;
  waitForTimeout(ms: number): Promise<void>;
  readonly keyboard: { press(key: string): Promise<void> };
  on(event: 'pageerror', listener: (error: Error) => void): void;
  on(event: 'console', listener: (message: { type(): string; text(): string }) => void): void;
  on(event: 'response', listener: (response: { url(): string; status(): number }) => void): void;
}
interface Browser {
  newPage(): Promise<Page>;
  close(): Promise<void>;
}
interface Playwright {
  chromium: { launch(options: { args: string[] }): Promise<Browser> };
}

const TYPES: Readonly<Record<string, string>> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.jsonld': 'application/ld+json',
  '.xml': 'application/xml',
  '.mei': 'application/xml',
  '.msm': 'application/xml',
  '.mpm': 'application/xml',
  '.mp3': 'audio/mpeg',
  '.woff2': 'font/woff2',
  '.map': 'application/json',
};
const site = join(ROOT, '..');
const server = createServer((request, response) => {
  let path = normalize(decodeURIComponent(new URL(request.url ?? '/', 'http://x').pathname));
  if (path.endsWith('/')) path += 'index.html';
  const file = join(site, path);
  try {
    if (!file.startsWith(site) || !statSync(file).isFile()) throw new Error('not found');
  } catch {
    response.writeHead(404).end();
    return;
  }
  response.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' });
  createReadStream(file).pipe(response);
});
await new Promise<void>((resolve) => server.listen(0, resolve));
const { port } = server.address() as AddressInfo;

const { chromium } = createRequire(import.meta.url)('playwright') as Playwright;
const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
const errors: string[] = [];

/** Every error a page has, and every file it is refused; what it fetched, by path. */
function watch(page: Page, what: string): string[] {
  const fetched: string[] = [];
  page.on('pageerror', (error) => errors.push(`${what}: ${error.message}`));
  page.on('console', (message) => {
    // espressivo notes that the MSM's parts have no MPM parts of their own: this MPM's are global
    if (message.type() === 'error' && !message.text().startsWith('No MPM part found'))
      errors.push(`${what}: ${message.text()}`);
  });
  page.on('response', (response) => {
    const path = new URL(response.url()).pathname;
    fetched.push(path);
    if (response.status() >= 400) errors.push(`${what}: ${path} ${response.status()}`);
  });
  return fetched;
}

const seconds = (since: number): string => `${((Date.now() - since) / 1000).toFixed(1)} s`;
try {
  // the roll: read, then played from the line; the first key opens the sound, and with it the
  // recording of the piece as Grünfeld plays it is decoded
  const roll = await browser.newPage();
  const fetched = watch(roll, 'the roll');
  const started = Date.now();
  await roll.goto(`http://localhost:${port}/`);
  await roll.waitForFunction("document.getElementById('loading').hidden", undefined, { timeout: 90000 });
  console.log(`the roll: read in ${seconds(started)}`);
  await roll.focus('#roll');
  await roll.keyboard.press(' ');
  await roll.waitForFunction(
    "document.getElementById('play').getAttribute('aria-label') === 'Pause'",
    undefined,
    { timeout: 10000 },
  );
  const voice = `/hummed/${VOICE_DIRECTORY}`;
  await roll.waitForFunction(
    `performance.getEntriesByType('resource').some((r) => new URL(r.name).pathname.startsWith('${voice}e'))`,
    undefined,
    { timeout: 30000 },
  );
  await roll.waitForTimeout(8000);
  const manifest = parseVoiceManifest(
    JSON.parse(readFileSync(join(ROOT, VOICE_DIRECTORY, 'manifest.json'), 'utf8')),
  );
  const listed = new Set((manifest?.settings ?? []).flatMap((s) => [s.file, s.plan]));
  const asked = [
    ...new Set(fetched.filter((path) => path.startsWith(voice) && !path.endsWith('manifest.json'))),
  ];
  console.log(
    `the roll: played with Space; asked for ${asked.map((path) => path.slice(voice.length)).join(', ')}`,
  );
  if (asked.length === 0) errors.push('the roll: no voice rendered ahead was asked for');
  for (const path of asked)
    if (!listed.has(path.slice(voice.length)))
      errors.push(`the roll: ${path} is not in the voice's manifest`);
  console.log(`the roll: ${(await roll.textContent('#status')) ?? ''}`);

  // the take's page: read, then a few bars of the roll played on the sampled grand
  const take = await browser.newPage();
  const taken = watch(take, 'the take');
  const opened = Date.now();
  await take.goto(`http://localhost:${port}/take/`);
  await take.waitForFunction("!document.getElementById('listen').disabled", undefined, { timeout: 60000 });
  console.log(`the take: read in ${seconds(opened)}`);
  await take.click('#listen');
  await take.waitForTimeout(5000);
  const samples = taken.filter((path) => /^\/hummed\/piano\/p\d+v\d+\.mp3$/.test(path)).length;
  console.log(
    `the take: listened, ${samples} of the piano's samples; ${(await take.textContent('#status')) ?? ''}`,
  );
  if (samples === 0) errors.push('the take: the piano’s samples were not loaded');
} finally {
  await browser.close();
  server.close();
}
if (errors.length > 0) {
  console.error(errors.join('\n'));
  process.exit(1);
}
console.log('no page errors');
