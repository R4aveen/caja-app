// Fase 1: correos del banco -> planilla, avisos por Telegram y resumen diario.

import { legsOf, parseEmails, planLegs, writesFor, type EmailReport, type Leg } from './ingest.js';
import { serialToIso } from './format.js';
import { ACCOUNTS, STALE_DAYS } from './layout.js';
import { addMovements, appendRows, getDashboard, loadCore, pairTransfers, todayInChile, type Movement } from './service.js';
import { batchUpdateValues } from './sheets.js';
import { clp, notify, telegram } from './telegram.js';

type Dashboard = Awaited<ReturnType<typeof getDashboard>>;

const isPurchase = (m: { egreso: number | null; internal: number | null; description: string }) =>
  !!m.egreso && !m.internal && !m.description.startsWith('Traspaso');

/** Cuánto te toca gastar hoy y cuánto llevas. */
export function dayStatus(d: Dashboard, movements: Movement[]) {
  const today = d.today;
  const todays = movements.filter((m) => m.date === today && !m.internal);
  const spent = todays.filter(isPurchase).reduce((s, m) => s + (m.egreso ?? 0), 0);
  const days = Math.max(1, d.budget.daysLeft);
  // se suman de vuelta las compras de hoy para que el diario no se achique con cada compra del día
  const allowance = Math.max(0, Math.round((d.budget.available + spent) / days));
  return { today, spent, allowance, left: allowance - spent, daysLeft: d.budget.daysLeft, nextPayday: d.budget.nextPayday };
}

export function staleProvisionals(movements: Movement[], today: string, days = STALE_DAYS) {
  const limit = new Date(Date.parse(`${today}T12:00:00Z`) - days * 86_400_000).toISOString().slice(0, 10);
  return movements.filter((m) => m.status === 'provisional' && m.date <= limit);
}

const amountOf = (m: { ingreso: number | null; egreso: number | null; internal: number | null }) =>
  m.internal ? Math.abs(m.internal) : (m.ingreso ?? m.egreso ?? 0);

const line = (m: Movement) => `${m.date.slice(8, 10)}/${m.date.slice(5, 7)} ${m.description} ${clp(amountOf(m))} (${m.account})`;

// ---------- correos ----------

export async function ingestEmails(body: unknown) {
  const items = parseEmails((body as { emails?: unknown })?.emails);
  const { movements } = await loadCore();

  const legs: { leg: Leg; index: number }[] = [];
  items.forEach((it, index) => {
    if (it.parsed.kind === 'movement') for (const leg of legsOf(it.parsed.movement)) legs.push({ leg, index });
  });
  const plan = planLegs(legs.map((l) => l.leg), movements);
  const { append, updates } = writesFor(plan);

  if (updates.length) await batchUpdateValues(updates);
  if (append.length) await appendRows(append, movements.length ? Math.max(...movements.map((m) => m.row)) : undefined);
  const paired = append.length ? (await pairTransfers()).paired : 0;

  const reports: EmailReport[] = items.map(({ email, parsed }, index) => {
    const r: EmailReport = { messageId: email.id, subject: email.subject, result: parsed.kind };
    if (parsed.kind !== 'movement') r.reason = parsed.reason;
    else {
      r.movement = parsed.movement;
      r.outcome = plan
        .filter((_, i) => legs[i].index === index)
        .map((o) => (o.kind === 'add' ? 'agregado' : o.kind === 'claim' ? 'enlazado' : 'ya estaba'));
    }
    return r;
  });

  const added = plan.filter((o) => o.kind === 'add');
  if (added.length) await announce(added.map((o) => o.leg)).catch((e) => console.error('aviso', e));
  const unknown = reports.filter((r) => r.result === 'unrecognized');
  // el script de Gmail avisa qué correos ya mandó antes, para no repetir el aviso
  const seen = new Set(((body as { alreadySeen?: unknown })?.alreadySeen as string[] | undefined) ?? []);
  const fresh = unknown.filter((u) => !seen.has(u.messageId));
  if (fresh.length)
    await notify(`No supe leer ${fresh.length === 1 ? 'este correo' : 'estos correos'} del banco:\n${fresh.map((u) => `• ${u.subject}`).join('\n')}`);

  return {
    received: items.length,
    movements: legs.length,
    added: added.length,
    linked: plan.filter((o) => o.kind === 'claim').length,
    existing: plan.filter((o) => o.kind === 'exists').length,
    ignored: reports.filter((r) => r.result === 'ignored').length,
    unrecognized: unknown.length,
    paired,
    reports,
  };
}

/** Un mensaje por movimiento nuevo de hoy o ayer; si llegan muchos de golpe (la primera vez), un resumen. */
async function announce(legs: Leg[]) {
  const d = await getDashboard();
  const { movements } = await loadCore();
  const s = dayStatus(d, movements);
  const yesterday = new Date(Date.parse(`${s.today}T12:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
  const recent = legs.filter((l) => serialToIso(l.serial) >= yesterday && !(l.internal !== '' && l.internal > 0));
  const old = legs.length - recent.length;

  const parts: string[] = [];
  if (recent.length > 5) parts.push(`Anoté ${recent.length} movimientos nuevos de tus correos.`);
  else
    for (const l of recent) {
      const amount = Number(l.egreso || l.ingreso || Math.abs(Number(l.internal)));
      if (l.internal !== '') parts.push(`Traspaso de ${clp(amount)}: ${l.account} → ${l.description.replace('Traspaso A:', '')}.`);
      else if (l.ingreso) parts.push(`Te llegaron ${clp(amount)}: ${l.description} (${l.account}).`);
      else parts.push(`Gastaste ${clp(amount)} en ${l.description.replace(/^Pago:/, '')} (${l.account}).`);
    }
  if (old) parts.push(`También anoté ${old} movimiento${old === 1 ? '' : 's'} de días anteriores.`);
  if (!parts.length) return;
  parts.push(
    s.left >= 0
      ? `Hoy llevas ${clp(s.spent)} de ${clp(s.allowance)}. Te quedan ${clp(s.left)}.`
      : `Hoy llevas ${clp(s.spent)} y tu diario era ${clp(s.allowance)}: te pasaste por ${clp(-s.left)}. Mañana el diario baja un poco.`,
  );
  await notify(parts.join('\n'));
}

// ---------- resumen diario ----------

export async function morningDigest() {
  const d = await getDashboard();
  const { movements } = await loadCore();
  const s = dayStatus(d, movements);
  const yesterday = new Date(Date.parse(`${s.today}T12:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
  const spentYesterday = movements.filter((m) => m.date === yesterday && isPurchase(m)).reduce((a, m) => a + (m.egreso ?? 0), 0);
  const stale = staleProvisionals(movements, s.today);
  const soon = d.fixed.items.filter((f) => f.active && !f.paid && f.nextDate && f.nextDate >= s.today && f.nextDate <= addDays(s.today, 3));

  const lines = [
    `Buenos días. Hoy puedes gastar ${clp(s.allowance)}.`,
    `Ayer gastaste ${clp(spentYesterday)}. Saldo total ${clp(d.saldo)}; faltan ${s.daysLeft} días para el sueldo.`,
  ];
  if (soon.length) lines.push(`Gastos fijos que vienen: ${soon.map((f) => `${f.name} ${clp(f.amount)} el ${f.nextDate!.slice(8, 10)}`).join(', ')}.`);
  if (stale.length)
    lines.push(`${stale.length} movimiento${stale.length === 1 ? '' : 's'} sin aparecer en la cartola hace más de ${STALE_DAYS} días. Escribe /pendientes para verlos.`);
  const text = lines.join('\n');
  await notify(text);
  return { sent: true, text, stale: stale.length };
}

const addDays = (iso: string, n: number) => new Date(Date.parse(`${iso}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

export async function pending() {
  const { movements } = await loadCore();
  const today = todayInChile();
  const provisional = movements.filter((m) => m.status === 'provisional');
  const stale = staleProvisionals(movements, today);
  return { today, provisional: provisional.length, stale: stale.map((m) => ({ ...m, amount: amountOf(m) })) };
}

// ---------- bot ----------

interface TelegramUpdate {
  message?: { chat: { id: number }; text?: string };
}

const HELP = [
  'Comandos:',
  '/hoy: cuánto llevas y cuánto te queda hoy',
  '/gasto 4500 almuerzo: anota un gasto (agrega "bancoestado" o "tenpo" al final si no fue con el Chile)',
  '/pendientes: movimientos que aún no aparecen en la cartola',
].join('\n');

export async function telegramUpdate(update: TelegramUpdate) {
  const msg = update.message;
  if (!msg?.text) return { ok: true };
  const chat = String(msg.chat.id);
  const reply = (text: string) => telegram('sendMessage', { chat_id: msg.chat.id, text });

  if (chat !== process.env.TELEGRAM_CHAT_ID) {
    // así sabes qué número poner en TELEGRAM_CHAT_ID
    await reply(`Este bot es privado. Tu chat id es ${chat}.`);
    return { ok: true };
  }
  const [cmd, ...rest] = msg.text.trim().split(/\s+/);
  const command = cmd.toLowerCase().replace(/@.*$/, '');

  if (command === '/hoy') {
    const d = await getDashboard();
    const { movements } = await loadCore();
    const s = dayStatus(d, movements);
    await reply(
      s.left >= 0
        ? `Hoy llevas ${clp(s.spent)} de ${clp(s.allowance)}. Te quedan ${clp(s.left)}.`
        : `Hoy llevas ${clp(s.spent)} de ${clp(s.allowance)}. Te pasaste por ${clp(-s.left)}.`,
    );
  } else if (command === '/gasto') {
    const parsed = parseGasto(rest);
    if (!parsed) await reply('Escríbelo así: /gasto 4500 almuerzo');
    else {
      await addMovements({ items: [{ date: todayInChile(), kind: 'pago', name: parsed.name, amount: parsed.amount, account: parsed.account }] });
      await reply(`Anotado: ${clp(parsed.amount)} en ${parsed.name} (${parsed.account}). Queda provisorio hasta que llegue el correo o la cartola.`);
    }
  } else if (command === '/pendientes') {
    const p = await pending();
    await reply(
      p.stale.length
        ? `Estos no aparecen en la cartola hace más de ${STALE_DAYS} días:\n${p.stale.map(line).join('\n')}`
        : `Todo calza. Hay ${p.provisional} movimiento${p.provisional === 1 ? '' : 's'} provisorio${p.provisional === 1 ? '' : 's'} esperando la próxima cartola.`,
    );
  } else await reply(HELP);
  return { ok: true };
}

export function parseGasto(words: string[]) {
  if (!words.length) return null;
  const amount = Number(words[0].replace(/[$.]/g, '').replace(/k$/i, '000'));
  if (!Number.isFinite(amount) || amount <= 0) return null;
  let rest = words.slice(1);
  let account: string = ACCOUNTS[0];
  const last = rest.at(-1)?.toLowerCase().replace(/\s/g, '');
  const match = ACCOUNTS.find((a) => a.toLowerCase().replace(/\s/g, '') === last || (last === 'chile' && a === 'Banco de Chile') || (last === 'estado' && a === 'BancoEstado'));
  if (match && rest.length > 1) {
    account = match;
    rest = rest.slice(0, -1);
  }
  const name = rest.join(' ').trim();
  if (!name) return null;
  return { amount: Math.round(amount), name: name.slice(0, 80), account };
}
