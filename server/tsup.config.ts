import { defineConfig } from 'tsup';

// Bundles the server and the shared package into dist/index.js.
// Packages from node_modules stay external and are installed in the image.
export default defineConfig({
  entry: ['src/index.ts'],
  format: ['esm'],
  platform: 'node',
  target: 'node22',
  clean: true,
  sourcemap: true,
  noExternal: ['@notes/shared'],
});
