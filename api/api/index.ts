import { timingSafeEqual } from 'node:crypto';
import { HttpError } from '../src/sheets.js';
import { ingestEmails, morningDigest, pending, telegramUpdate } from '../src/automation.js';
import { telegram } from '../src/telegram.js';
import { GMAIL_ACTIONS, runGmail, type GmailAction } from '../src/gmail.js';
import { rebuildAccount, setBankBalance, getPeople, setTag, getInsights, addMovements, getDashboard, importStatement, listMovements, pairTransfers, saveFixed, updateSettings } from '../src/service.js';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'content-type, x-api-key',
  'Access-Control-Allow-Methods': 'GET, POST, PUT, OPTIONS',
};

const json = (data: unknown, status = 200) => Response.json(data, { status, headers: CORS });

function sameSecret(given: string, expected: string) {
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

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
  if (path === '/telegram' && method === 'POST') {
    // Telegram manda el secreto que definimos al registrar el webhook
    const secret = process.env.TELEGRAM_WEBHOOK_SECRET;
    if (!secret || !sameSecret(request.headers.get('x-telegram-bot-api-secret-token') ?? '', secret)) return json({ error: 'No autorizado' }, 401);
    try {
      await telegramUpdate(await request.json());
    } catch (e) {
      // si devolvemos error, Telegram reintenta el mismo mensaje una y otra vez
      console.error('telegram', e);
    }
    return json({ ok: true });
  }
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

  if (path === '/dashboard' && method === 'GET')
    return json(await getDashboard(month, url.searchParams.get('base') === 'saldo' ? 'saldo' : 'ciclo'));
  if (path === '/movements' && method === 'GET') return json(await listMovements(month, url.searchParams.get('account') ?? undefined));
  if (path === '/movements' && method === 'POST') return json(await addMovements(await body()), 201);
  if (path === '/import' && method === 'POST') return json(await importStatement(await body()));
  if (path === '/insights' && method === 'GET') return json(await getInsights());
  if (path === '/people' && method === 'GET') return json(await getPeople());
  if (path === '/tags' && method === 'PUT') return json(await setTag(await body()));
  if (path === '/balance' && method === 'POST') return json(await setBankBalance(await body()));
  if (path === '/rebuild' && method === 'POST') return json(await rebuildAccount(await body()));
  if (path === '/pair' && method === 'POST') return json(await pairTransfers());
  if (path === '/fixed' && method === 'PUT') return json(await saveFixed(await body()));
  if (path === '/ingest/email' && method === 'POST') return json(await ingestEmails(await body()));
  if (path === '/digest' && method === 'POST') return json(await morningDigest());
  if (path === '/gmail/status' && method === 'GET') return json(await runGmail('estado'));
  if (path === '/gmail' && method === 'POST') {
    const b = (await body()) as { action?: string; desde?: string; account?: string };
    if (!GMAIL_ACTIONS.includes(b.action as GmailAction)) throw new HttpError(400, `Acción desconocida. Usa: ${GMAIL_ACTIONS.join(', ')}.`);
    return json(await runGmail(b.action as GmailAction, b.desde, b.account));
  }
  if (path === '/pending' && method === 'GET') return json(await pending());
  if (path === '/telegram/setup' && method === 'POST') {
    const secret = process.env.TELEGRAM_WEBHOOK_SECRET;
    if (!process.env.TELEGRAM_BOT_TOKEN || !secret) throw new HttpError(400, 'Faltan TELEGRAM_BOT_TOKEN o TELEGRAM_WEBHOOK_SECRET en Vercel.');
    const hook = `${url.origin}/api/telegram`;
    const res = await telegram('setWebhook', { url: hook, secret_token: secret, allowed_updates: ['message'] });
    return json({ webhook: hook, telegram: res });
  }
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
