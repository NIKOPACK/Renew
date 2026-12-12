import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const WWW = path.join(ROOT, 'www');
const PORT = Number(process.env.PORT) || 3000;

if (!fs.existsSync(path.join(WWW, 'index.html'))) {
  execFileSync(process.execPath, [path.join(ROOT, 'scripts', 'build.mjs')], {
    cwd: ROOT,
    stdio: 'inherit',
  });
}

const app = express();
app.disable('x-powered-by');
app.use(express.static(WWW, { index: 'index.html', etag: true, maxAge: 0 }));

app.get('*', (_req, res) => {
  res.sendFile(path.join(WWW, 'index.html'));
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`Renew preview running at http://0.0.0.0:${PORT}`);
});
