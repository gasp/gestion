import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Relative base: the built game works from any folder or sub-path.
  base: './',
  build: { target: 'es2022' },
  // `vite preview` serves the built game on the VM (see deploy/): it holds no secret, any host may ask.
  preview: { allowedHosts: true },
  test: { include: ['tests/**/*.test.ts'] },
});
