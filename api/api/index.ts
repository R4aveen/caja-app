import { timingSafeEqual } from 'node:crypto';
import { HttpError } from '../src/sheets.js';
import { addMovements, getDashboard, importStatement, listMovements, pairTransfers, saveFixed, updateSettings } from '../src/service.js';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'content-type, x-api-key',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, OPTIONS',
};

const json = (data: unknown, status = 200) => Response.json(data, { status, headers: CORS });

function authorized(request: Request) {
  const expected = process.env.APP_API_KEY;
  const given = request.headers.get('x-api-key') ?? '';
  if (!expected) throw new HttpError(500, 'Falta la variable APP_API_KEY en el servidor.');
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

const MONTH = /^\d{4}-\d{2}$/;

async function route(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname.replace(/^\/api/, '').replace(/\/$/, '') || '/';
  const method = request.method;

  if (method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  if (path === '/health') return json({ ok: true });
  if (!authorized(request)) return json({ error: 'Clave incorrecta. Revisa la clave en Ajustes.' }, 401);

  const month = url.searchParams.get('month') ?? undefined;
  if (month && !MONTH.test(month)) throw new HttpError(400, 'El mes debe venir como AAAA-MM.');
  const body = async () => {
    try {
      return await request.json();
    } catch {
      throw new HttpError(400, 'El cuerpo de la solicitud no es JSON válido.');
    }
  };

  if (path === '/dashboard' && method === 'GET') return json(await getDashboard(month));
  if (path === '/movements' && method === 'GET') return json(await listMovements(month, url.searchParams.get('account') ?? undefined));
  if (path === '/movements' && method === 'POST') return json(await addMovements(await body()), 201);
  if (path === '/import' && method === 'POST') return json(await importStatement(await body()));
  if (path === '/pair' && method === 'POST') return json(await pairTransfers());
  if (path === '/fixed' && method === 'PUT') return json(await saveFixed(await body()));
  if (path === '/settings' && method === 'PUT') return json(await updateSettings(await body()));
  return json({ error: `No existe ${method} ${path}` }, 404);
}

export default {
  async fetch(request: Request) {
    try {
      return await route(request);
    } catch (e) {
      if (e instanceof HttpError) return json({ error: e.message }, e.status);
      console.error(e);
      return json({ error: 'Error inesperado en el servidor.' }, 500);
    }
  },
};
