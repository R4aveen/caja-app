import { GoogleAuth } from 'google-auth-library';

const BASE = 'https://sheets.googleapis.com/v4/spreadsheets';

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

let auth: GoogleAuth | null = null;

function getAuth() {
  if (auth) return auth;
  const b64 = process.env.GOOGLE_SERVICE_ACCOUNT_B64;
  if (!b64) throw new HttpError(500, 'Falta la variable GOOGLE_SERVICE_ACCOUNT_B64 en el servidor.');
  const credentials = JSON.parse(Buffer.from(b64, 'base64').toString('utf8'));
  auth = new GoogleAuth({ credentials, scopes: ['https://www.googleapis.com/auth/spreadsheets'] });
  return auth;
}

export function spreadsheetId() {
  const id = process.env.SPREADSHEET_ID;
  if (!id) throw new HttpError(500, 'Falta la variable SPREADSHEET_ID en el servidor.');
  return id;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Esperas ante "demasiadas solicitudes": Google permite 60 lecturas por minuto. */
export const RETRY_WAITS = [2000, 5000, 10000, 20000, 30000];

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = await getAuth().getAccessToken();
  let res: Response;
  for (let attempt = 0; ; attempt++) {
    res = await fetch(`${BASE}/${spreadsheetId()}${path}`, {
      ...init,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...init.headers },
    });
    if ((res.status !== 429 && res.status !== 503) || attempt >= RETRY_WAITS.length) break;
    await sleep(RETRY_WAITS[attempt]);
  }
  if (res.status === 429)
    throw new HttpError(503, 'Google Sheets está limitando las lecturas (60 por minuto). Espera un minuto y vuelve a intentar.');
  if (!res.ok) {
    const body = await res.text();
    if (res.status === 403)
      throw new HttpError(502, 'Google rechazó el acceso. Comparte la planilla con el correo de la cuenta de servicio como Editor.');
    throw new HttpError(502, `Google Sheets respondió ${res.status}: ${body.slice(0, 300)}`);
  }
  return res.json() as Promise<T>;
}

export type Cell = string | number | boolean | null;

/** Lee varios rangos de una vez, con valores sin formato (números y fechas como número de serie). */
export async function batchGet(ranges: string[]): Promise<Cell[][][]> {
  if (process.env.CAJA_DEMO_FIXTURE) return demoGet(ranges);
  const qs = new URLSearchParams({ valueRenderOption: 'UNFORMATTED_VALUE', dateTimeRenderOption: 'SERIAL_NUMBER' });
  ranges.forEach((r) => qs.append('ranges', r));
  const data = await call<{ valueRanges: { values?: Cell[][] }[] }>(`/values:batchGet?${qs}`);
  return data.valueRanges.map((v) => v.values ?? []);
}

/** Escribe valores tal cual (RAW): ningún texto se interpreta como fórmula. */
export async function updateValues(range: string, values: Cell[][]) {
  if (process.env.CAJA_DEMO_FIXTURE) return { demo: true, range, values };
  return call(`/values/${encodeURIComponent(range)}?valueInputOption=RAW`, {
    method: 'PUT',
    body: JSON.stringify({ values }),
  });
}

/** Escribe varios rangos sueltos en una sola llamada (RAW). */
export async function batchUpdateValues(data: { range: string; values: Cell[][] }[]) {
  if (process.env.CAJA_DEMO_FIXTURE) return { demo: true, data };
  return call('/values:batchUpdate', { method: 'POST', body: JSON.stringify({ valueInputOption: 'RAW', data }) });
}

export async function batchUpdate(requests: unknown[]) {
  if (process.env.CAJA_DEMO_FIXTURE) return { demo: true };
  return call(':batchUpdate', { method: 'POST', body: JSON.stringify({ requests }) });
}

let sheets: Record<string, { sheetId: number; rowCount: number }> | null = null;

/** Id y cantidad de filas de una pestaña (Google no agrega filas solo cuando se escribe por la API). */
export async function sheetInfo(title: string): Promise<{ sheetId: number; rowCount: number }> {
  if (process.env.CAJA_DEMO_FIXTURE) return { sheetId: 0, rowCount: 100_000 };
  if (!sheets) {
    const data = await call<{ sheets: { properties: { title: string; sheetId: number; gridProperties?: { rowCount?: number } } }[] }>(
      '?fields=sheets.properties.title,sheets.properties.sheetId,sheets.properties.gridProperties.rowCount',
    );
    sheets = Object.fromEntries(data.sheets.map((s) => [s.properties.title, { sheetId: s.properties.sheetId, rowCount: s.properties.gridProperties?.rowCount ?? 1000 }]));
  }
  const info = sheets[title];
  if (!info) throw new HttpError(500, `La planilla no tiene la pestaña "${title}".`);
  return info;
}

export async function sheetIdOf(title: string): Promise<number> {
  return (await sheetInfo(title)).sheetId;
}

/** Se asegura de que la pestaña tenga al menos `rows` filas; si no, agrega con holgura. */
export async function ensureRows(title: string, rows: number) {
  const info = await sheetInfo(title);
  if (rows <= info.rowCount) return info;
  const add = rows - info.rowCount + 1000;
  await batchUpdate([{ appendDimension: { sheetId: info.sheetId, dimension: 'ROWS', length: add } }]);
  info.rowCount += add;
  return info;
}

// --- Modo demo: lee una copia local de la planilla (solo desarrollo, nunca en Vercel) ---
let demo: Record<string, Cell[][]> | null = null;
async function demoGet(ranges: string[]) {
  if (!demo) {
    const { readFile } = await import('node:fs/promises');
    demo = JSON.parse(await readFile(process.env.CAJA_DEMO_FIXTURE!, 'utf8')) as Record<string, Cell[][]>;
  }
  return ranges.map((r) => demo![r] ?? []);
}
