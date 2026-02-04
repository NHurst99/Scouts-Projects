import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = process.env.PORT ? Number(process.env.PORT) : 5180;

app.disable('x-powered-by');
app.use(express.static(path.join(__dirname, 'public'), {
  etag: true,
  lastModified: true,
  maxAge: '1h'
}));

app.get('/health', (_req, res) => res.json({ ok: true, now: new Date().toISOString() }));

app.listen(PORT, '0.0.0.0', () => {
  console.log(`WOW-LAB listening on http://127.0.0.1:${PORT}`);
});
