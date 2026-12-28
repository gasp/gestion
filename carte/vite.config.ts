import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readFile, rename, writeFile } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import { format, problems, type Etiquettes } from './src/etiquettes';

const TOOLS = fileURLToPath(new URL('./tools/', import.meta.url));
const TAGS = `${TOOLS}horsstyle.json`;
const VENV_PYTHON = fileURLToPath(new URL('./.venv/bin/python', import.meta.url));

const hash = (text: string) => createHash('sha1').update(text).digest('hex');

/** CARTE_PYTHON, else the folder's own virtual environment, else whatever python3 is on the PATH. */
const python = () => process.env.CARTE_PYTHON || (existsSync(VENV_PYTHON) ? VENV_PYTHON : 'python3');

function send(res: ServerResponse, status: number, body: unknown): void {
  res.statusCode = status;
  res.setHeader('content-type', 'application/json');
  res.setHeader('cache-control', 'no-store');
  res.end(JSON.stringify(body));
}

async function readBody(req: IncomingMessage): Promise<string> {
  let raw = '';
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 5_000_000) throw new Error('trop gros');
  }
  return raw;
}

/**
 * The editor's side of the dev server: it reads and writes tools/horsstyle.json, and runs
 * decompose.py then verify.py so that the map follows the tags. A write names the version it
 * replaces; if the file changed meanwhile (a git checkout, a hand edit) the server answers 409 with
 * what is on disk instead of overwriting it. Serve-only: a build ships neither endpoint.
 */
function edition(): Plugin {
  let rebuilding = false;
  return {
    name: 'carte-edition',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/__carte/etiquettes', (req, res) => {
        void (async () => {
          const text = await readFile(TAGS, 'utf8');
          if (req.method === 'GET') return send(res, 200, { doc: JSON.parse(text), version: hash(text) });
          if (req.method !== 'PUT') return send(res, 405, { error: 'GET ou PUT' });
          const { doc, base } = JSON.parse(await readBody(req)) as { doc: Etiquettes; base: string };
          const wrong = problems(doc);
          if (wrong.length) return send(res, 400, { error: wrong.join('\n') });
          if (rebuilding) return send(res, 423, { error: 'reconstruction en cours' });
          if (hash(text) !== base) return send(res, 409, { doc: JSON.parse(text), version: hash(text) });
          const out = format(doc);
          await writeFile(`${TAGS}.tmp`, out);
          await rename(`${TAGS}.tmp`, TAGS);
          return send(res, 200, { version: hash(out) });
        })().catch((err: Error) => send(res, 500, { error: err.message }));
      });

      // Streams the tools' output as plain text, ending with a line `#fin <exit code>`.
      server.middlewares.use('/__carte/reconstruire', (req, res) => {
        if (req.method !== 'POST') return send(res, 405, { error: 'POST' });
        if (rebuilding) return send(res, 409, { error: 'une reconstruction tourne déjà' });
        rebuilding = true;
        res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' });
        const run = (script: string) =>
          new Promise<number>((resolve) => {
            res.write(`$ python ${script}\n`);
            const child = spawn(python(), ['-u', script], { cwd: TOOLS });
            child.stdout.on('data', (chunk: Buffer) => res.write(chunk));
            child.stderr.on('data', (chunk: Buffer) => res.write(chunk));
            child.on('error', (err) => {
              res.write(`${err.message}\n`);
              resolve(-1);
            });
            child.on('close', (code) => resolve(code ?? -1));
          });
        void (async () => {
          let code = await run('decompose.py');
          if (code === 0) code = await run('verify.py');
          res.end(`#fin ${code}\n`);
        })().finally(() => {
          rebuilding = false;
        });
      });
    },
  };
}

// `vite carte` serves this folder; public/ holds what tools/decompose.py writes, including its
// assets/ folder, so the bundle goes to code/ instead of Vite's default assets/.
export default defineConfig({
  base: './',
  build: { target: 'es2022', assetsDir: 'code' },
  plugins: [edition()],
  server: { watch: { ignored: ['**/.venv/**', '**/.cache/**', '**/__pycache__/**'] } },
});
