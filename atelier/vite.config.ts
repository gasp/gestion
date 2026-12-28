import { createHash } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';

const DESIGN_FILE = fileURLToPath(new URL('./public/arbre.json', import.meta.url));

const hash = (text: string) => createHash('sha1').update(text).digest('hex');

/**
 * Lets the dev server read and write the designer's tree, so it lives in the repository. A write must
 * name the version it replaces: if the file changed meanwhile (a git checkout, a hand edit), the server
 * answers 409 with what is on disk instead of overwriting it. Serve-only: a build ships no endpoint.
 */
function designFile(): Plugin {
  return {
    name: 'atelier-arbre',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/__atelier/arbre', (req, res) => {
        const send = (status: number, body: unknown) => {
          res.statusCode = status;
          res.setHeader('content-type', 'application/json');
          res.setHeader('cache-control', 'no-store');
          res.end(JSON.stringify(body));
        };
        const current = () => readFile(DESIGN_FILE, 'utf8').catch(() => null);
        void (async () => {
          if (req.method === 'GET') {
            const content = await current();
            if (content === null) return send(404, { version: null });
            return send(200, { content, version: hash(content) });
          }
          if (req.method !== 'PUT') return send(405, { error: 'GET ou PUT' });
          let raw = '';
          for await (const chunk of req) {
            raw += chunk;
            if (raw.length > 5_000_000) return send(413, { error: 'trop gros' });
          }
          const { content, base, force } = JSON.parse(raw) as { content: string; base: string | null; force?: boolean };
          JSON.parse(content);
          const disk = await current();
          const version = disk === null ? null : hash(disk);
          if (!force && disk !== null && version !== base) return send(409, { content: disk, version });
          await mkdir(dirname(DESIGN_FILE), { recursive: true });
          await writeFile(`${DESIGN_FILE}.tmp`, content);
          await rename(`${DESIGN_FILE}.tmp`, DESIGN_FILE);
          return send(200, { version: hash(content) });
        })().catch((err: Error) => send(500, { error: err.message }));
      });
    },
  };
}

// `vite atelier` serves this folder. Like the map tool, the bundle goes to code/, beside public/.
export default defineConfig({
  base: './',
  build: { target: 'es2022', assetsDir: 'code' },
  plugins: [designFile()],
});
