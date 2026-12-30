// Bundles the functions and the shared package into lib/index.js.
// The shared package is compiled in, so the cloud only installs the packages listed in package.json.
import { build } from 'esbuild';
import { readFileSync } from 'node:fs';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url)));

await build({
  entryPoints: ['src/index.ts'],
  outfile: 'lib/index.js',
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'cjs',
  sourcemap: true,
  external: Object.keys(pkg.dependencies),
  alias: { '@awd/shared': '../packages/shared/src/index.ts' },
  logLevel: 'info'
});
