import { defineConfig } from 'vite';

// `vite carte` serves this folder; public/ holds what tools/decompose.py writes, including its
// assets/ folder, so the bundle goes to code/ instead of Vite's default assets/.
export default defineConfig({
  base: './',
  build: { target: 'es2022', assetsDir: 'code' },
});
