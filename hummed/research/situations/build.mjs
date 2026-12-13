// Bundles espressivo's performer for the page in this directory (espressivo.js), from the
// espressivo that hummed/ depends on, so that the situations are performed as the voice hears them.
// Run from hummed/: node research/situations/build.mjs
import { build } from 'esbuild';

await build({
  stdin: {
    contents: "export { performMsmToData } from 'espressivo';",
    resolveDir: import.meta.dirname,
  },
  bundle: true,
  format: 'esm',
  minify: true,
  target: 'es2022',
  legalComments: 'none',
  banner: { js: '// espressivo (GPL-3.0-only, Niels Pfeffer; a port of meico by Axel Berndt et al.), bundled by build.mjs' },
  outfile: `${import.meta.dirname}/espressivo.js`,
});
