// La API le pasa órdenes al script de Gmail (publicado como aplicación web en tu cuenta de Google).
// El script responde solo si le mandan la misma APP_API_KEY que tiene en sus propiedades.

import { HttpError } from './sheets.js';

export const GMAIL_ACTIONS = ['revisar', 'revisar30', 'cartolas', 'rehacer', 'estado'] as const;
export type GmailAction = (typeof GMAIL_ACTIONS)[number];

export async function runGmail(action: GmailAction, desde?: string, account?: string) {
  const url = process.env.GMAIL_SCRIPT_URL;
  if (!url) throw new HttpError(400, 'Falta GMAIL_SCRIPT_URL en Vercel: es la URL de la aplicación web del script de Gmail.');
  if (desde !== undefined && !/^\d{4}\/\d{2}\/\d{2}$/.test(desde)) throw new HttpError(400, 'La fecha debe venir como AAAA/MM/DD.');
  // Google responde con una redirección: fetch la sigue con GET y ahí viene la respuesta del script
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ secret: process.env.APP_API_KEY, action, desde, account }),
    redirect: 'follow',
  });
  const text = await res.text();
  let data: { ok?: boolean; error?: string } & Record<string, unknown>;
  try {
    data = JSON.parse(text);
  } catch {
    throw new HttpError(
      502,
      'El script de Gmail no respondió como se esperaba. Revisa que esté implementado como aplicación web con acceso para "cualquier persona".',
    );
  }
  if (!data.ok) throw new HttpError(502, `El script de Gmail dijo: ${data.error ?? 'error desconocido'}`);
  return data;
}
