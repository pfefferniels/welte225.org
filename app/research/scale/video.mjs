// The demonstration as a video: each take (scale-x060.mp3, then scale-x100.mp3) over its piano roll,
// drawn frame by frame by video.html in Chromium, with the takes' sound one after the other.
//   node research/scale/video.mjs        (from app/, after render.ts; needs Playwright and ffmpeg)
// Writes scale.mp4.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// required, as tools/smoke.ts does, so that a Playwright installed globally is found
const { chromium } = createRequire(import.meta.url)('playwright');
const HERE = dirname(fileURLToPath(import.meta.url));
const FPS = 30;
const data = JSON.parse(readFileSync(join(HERE, 'scale.json'), 'utf8'));
const run = (cmd, args) => {
  const r = spawnSync(cmd, args, { encoding: 'utf8', maxBuffer: 1 << 26 });
  if (r.status !== 0) throw new Error(`${cmd} failed:\n${r.stderr}`);
  return r.stdout;
};
const seconds = (file) =>
  Number(run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', join(HERE, file)]));

const work = mkdtempSync(join(tmpdir(), 'scale-video-'));
try {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1.5 });
  await page.goto(pathToFileURL(join(HERE, 'video.html')).href);
  let n = 0;
  data.voices.forEach((v) => (v.seconds = seconds(v.file)));
  for (const [take, v] of data.voices.entries()) {
    const frames = Math.round(v.seconds * FPS);
    for (let f = 0; f < frames; f++) {
      await page.evaluate(([d, t, ms]) => window.frame(d, t, ms), [data, take, (f / FPS) * 1000]);
      await page.screenshot({ path: join(work, `${String(n++).padStart(5, '0')}.png`) });
    }
  }
  await browser.close();
  // the takes' sound one after the other, each as long as its frames
  const inputs = data.voices.flatMap((v) => ['-i', join(HERE, v.file)]);
  const pads = data.voices
    .map((v, i) => `[${i + 1}:a]apad,atrim=0:${Math.round(v.seconds * FPS) / FPS}[a${i}]`)
    .join(';');
  const joined = data.voices.map((_, i) => `[a${i}]`).join('');
  run('ffmpeg', [
    '-v', 'error', '-y', '-framerate', String(FPS), '-i', join(work, '%05d.png'), ...inputs,
    '-filter_complex', `${pads};${joined}concat=n=${data.voices.length}:v=0:a=1[a]`,
    '-map', '0:v', '-map', '[a]', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '20',
    '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', join(HERE, 'scale.mp4'),
  ]);
  console.log(`scale.mp4: ${n} frames, ${(n / FPS).toFixed(1)} s`);
} finally {
  rmSync(work, { recursive: true, force: true });
}
