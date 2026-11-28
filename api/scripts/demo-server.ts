// Servidor local con datos de ejemplo: npm run demo  (no toca la planilla real)
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';

process.env.CAJA_DEMO_FIXTURE ??= fileURLToPath(new URL('../test/fixtures/sheet.json', import.meta.url));
process.env.APP_API_KEY ??= 'demo';
const { default: handler } = await import('../api/index.js');

const port = Number(process.env.PORT ?? 3030);
createServer(async (req, res) => {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  const body = chunks.length ? Buffer.concat(chunks) : undefined;
  const request = new Request(`http://localhost:${port}${req.url}`, {
    method: req.method,
    headers: req.headers as Record<string, string>,
    body: req.method === 'GET' || req.method === 'HEAD' ? undefined : body,
  });
  const response = await handler.fetch(request);
  res.writeHead(response.status, Object.fromEntries(response.headers));
  res.end(Buffer.from(await response.arrayBuffer()));
}).listen(port, () => console.log(`API demo en http://localhost:${port}/api (clave: ${process.env.APP_API_KEY})`));
