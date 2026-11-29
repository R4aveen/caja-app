// Lee los correos de aviso de Banco de Chile y BancoEstado y los convierte en movimientos.
// Cada lector devuelve null si el correo no es un aviso de movimiento (cambio de clave, pago rechazado, etc.).

import { normalizeDescription } from './format.js';

export interface BankEmail {
  id: string; // id del mensaje en Gmail
  from: string;
  subject: string;
  date: string; // fecha de recepción en ISO (UTC)
  body: string; // texto plano
}

export interface EmailMovement {
  messageId: string;
  /** Número de operación del banco, si viene. Sirve para no duplicar cuando el mismo traspaso llega en dos correos. */
  opId: string | null;
  account: string;
  date: string; // AAAA-MM-DD, hora de Chile
  time: string | null; // HH:MM
  description: string;
  amount: number;
  direction: 'ingreso' | 'egreso';
  /** Si es un traspaso entre tus propias cuentas: de dónde sale y a dónde llega. */
  transfer: { from: string; to: string } | null;
  /** Te llegó plata tuya pero el correo no dice de qué cuenta (pasa con BancoEstado). */
  fromSelf?: boolean;
  source: string; // qué lector lo leyó
}

export type ParseResult =
  | { kind: 'movement'; movement: EmailMovement }
  | { kind: 'ignored'; reason: string }
  | { kind: 'unrecognized'; reason: string };

const MONTHS: Record<string, string> = {
  enero: '01', febrero: '02', marzo: '03', abril: '04', mayo: '05', junio: '06',
  julio: '07', agosto: '08', septiembre: '09', setiembre: '09', octubre: '10', noviembre: '11', diciembre: '12',
};

const flat = (s: string) => s.replace(/\|/g, ' ').replace(/\s+/g, ' ').trim();
const amountOf = (s: string) => Number(s.replace(/[^\d]/g, ''));
const strip = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

export function ownNameList(): string[] {
  return (process.env.OWN_NAMES ?? 'bastian rojas').split(',').map((s) => strip(s.trim())).filter(Boolean);
}

/** "Bastian Pool Rojas" es tuyo si contiene todas las palabras de alguno de tus nombres. */
export function isOwnName(name: string, names = ownNameList()) {
  const words = strip(name).split(/\s+/);
  return names.some((n) => n.split(/\s+/).every((w) => words.includes(w)));
}

/** Nombre del banco tal como viene en el correo -> nombre de la cuenta en la planilla. */
export function accountFromBank(bank: string): string {
  const b = strip(bank);
  if (b.includes('estado')) return 'BancoEstado';
  if (b.includes('tenpo')) return 'Tenpo';
  if (b.includes('chile') || b.includes('edwards')) return 'Banco de Chile';
  return bank.trim();
}

const dmy = (d: string, m: string, y: string) => `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;

/** Fecha en Chile a partir de la fecha de recepción del correo (para avisos que no traen fecha propia). */
export function chileDate(iso: string) {
  const d = new Date(iso);
  const date = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Santiago' }).format(d);
  const time = new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Santiago', hour: '2-digit', minute: '2-digit', hour12: false }).format(d);
  return { date, time };
}

function field(text: string, label: string, after?: string): string | null {
  const scope = after && text.includes(after) ? text.slice(text.indexOf(after)) : text;
  const m = scope.match(new RegExp(`\\|\\s*${label}\\s*\\|\\s*([^|\\n]*?)\\s*\\|`, 'i'));
  return m && m[1].trim() ? m[1].trim() : null;
}

function longDate(text: string): { date: string; time: string } | null {
  const m = strip(text).match(/(\d{1,2}) de ([a-z]+) de (\d{4}) (\d{2}):(\d{2})/);
  if (!m || !MONTHS[m[2]]) return null;
  return { date: `${m[3]}-${MONTHS[m[2]]}-${m[1].padStart(2, '0')}`, time: `${m[4]}:${m[5]}` };
}

// ---------- Banco de Chile ----------

function chileCargo(e: BankEmail): ParseResult {
  const t = flat(e.body);
  const m = t.match(/compra por \$\s*([\d.]+) con cargo a Cuenta \*+\d+ en (.+?) el (\d{2})\/(\d{2})\/(\d{4}) (\d{2}:\d{2})/i);
  if (!m) return { kind: 'unrecognized', reason: 'Cargo en Cuenta con un formato que no conozco' };
  return movement(e, {
    source: 'bancochile-cargo',
    opId: null,
    account: 'Banco de Chile',
    date: dmy(m[3], m[4], m[5]),
    time: m[6],
    description: normalizeDescription(`Pago:${m[2]}`),
    amount: amountOf(m[1]),
    direction: 'egreso',
    transfer: null,
  });
}

function chileTransferOut(e: BankEmail): ParseResult {
  const name = field(e.body, 'Nombre y Apellido', 'Destino');
  const bank = field(e.body, 'Banco', 'Destino');
  const amount = field(e.body, 'Monto');
  const when = longDate(e.body);
  const op = e.body.match(/Transacci[oó]n\s+(\S+)/i)?.[1] ?? null;
  if (!name || !amount || !when) return { kind: 'unrecognized', reason: 'Transferencia a Terceros sin destino, monto o fecha' };
  const own = isOwnName(name);
  const to = accountFromBank(bank ?? '');
  return movement(e, {
    source: 'bancochile-transferencia',
    opId: op,
    account: 'Banco de Chile',
    date: when.date,
    time: when.time,
    description: own ? `Traspaso A:${to}` : normalizeDescription(`Traspaso A:${name}`),
    amount: amountOf(amount),
    direction: 'egreso',
    transfer: own ? { from: 'Banco de Chile', to } : null,
  });
}

/** Lo manda el Banco de Chile cuando uno de sus clientes (tú u otra persona) te transfiere a ti. */
function chileTransferIn(e: BankEmail): ParseResult {
  const t = flat(e.body);
  const sender = t.match(/nuestro\(a\) cliente (.+?) ha efectuado una transferencia/i)?.[1];
  const bank = field(e.body, 'Banco', 'Datos de destinatario');
  const amount = field(e.body, 'Monto');
  const op = field(e.body, 'Número de comprobante') ?? field(e.body, 'Numero de comprobante');
  const when = longDate(e.body);
  if (!sender || !amount || !when) return { kind: 'unrecognized', reason: 'Aviso de transferencia sin remitente, monto o fecha' };
  const to = accountFromBank(bank ?? 'Banco de Chile');
  const own = isOwnName(sender);
  return movement(e, {
    source: 'bancochile-aviso',
    opId: op,
    account: to,
    date: when.date,
    time: when.time,
    description: own ? 'Traspaso De:Banco de Chile' : normalizeDescription(`Traspaso De:${sender}`),
    amount: amountOf(amount),
    direction: 'ingreso',
    transfer: own ? { from: 'Banco de Chile', to } : null,
  });
}

// ---------- BancoEstado ----------

function estadoCompra(e: BankEmail): ParseResult {
  const t = flat(e.body);
  const m = t.match(/compra(?: [\w-]+)? por \$\s*([\d.]+) en (.+?) asociado a su tarjeta.*?el d[ií]a (\d{2})\/(\d{2})\/(\d{4}) a las (\d{2}:\d{2})/i);
  if (!m) return { kind: 'unrecognized', reason: 'Notificación de compra con un formato que no conozco' };
  return movement(e, {
    source: 'bancoestado-compra',
    opId: null,
    account: 'BancoEstado',
    date: dmy(m[3], m[4], m[5]),
    time: m[6],
    description: normalizeDescription(`Pago:${m[2]}`),
    amount: amountOf(m[1]),
    direction: 'egreso',
    transfer: null,
  });
}

function estadoPasaje(e: BankEmail): ParseResult {
  const t = flat(e.body);
  if (/no se pudo realizar/i.test(t)) return { kind: 'ignored', reason: 'Cobro de pasaje que no se pudo realizar' };
  const m = t.match(/cobro por \$\s*([\d.]+) en tu cuenta/i);
  if (!m) return { kind: 'unrecognized', reason: 'Cobro de pasaje con un formato que no conozco' };
  const { date, time } = chileDate(e.date);
  return movement(e, {
    source: 'bancoestado-pasaje',
    opId: null,
    account: 'BancoEstado',
    date,
    time,
    // "metro " hace que caiga en la categoría Transporte
    description: 'Pago:metro Pasaje Qr',
    amount: amountOf(m[1]),
    direction: 'egreso',
    transfer: null,
  });
}

function estadoGiro(e: BankEmail): ParseResult {
  const t = flat(e.body);
  const m = t.match(/giro en (.+?) por \$\s*([\d.]+).*?el d[ií]a (\d{2})\/(\d{2})\/(\d{4}) a las (\d{2}:\d{2})/i);
  if (!m) return { kind: 'unrecognized', reason: 'Notificación de giro con un formato que no conozco' };
  return movement(e, {
    source: 'bancoestado-giro',
    opId: null,
    account: 'BancoEstado',
    date: dmy(m[3], m[4], m[5]),
    time: m[6],
    description: normalizeDescription(`Giro ${m[1]}`),
    amount: amountOf(m[2]),
    direction: 'egreso',
    transfer: null,
  });
}

function estadoTef(e: BankEmail): ParseResult {
  const t = flat(e.body);
  const amount = t.match(/Monto transferido:\s*\$\s*([\d.]+)/i)?.[1];
  const when = t.match(/(\d{2})\/(\d{2})\/(\d{4}) (\d{2}:\d{2})/);
  const op = t.match(/N[uú]mero de Operaci[oó]n:\s*(\d+)/i)?.[1] ?? null;
  if (!amount || !when) return { kind: 'unrecognized', reason: 'Aviso de transferencia de BancoEstado sin monto o fecha' };
  const date = dmy(when[1], when[2], when[3]);
  const received = /has recibido/i.test(t);
  if (received) {
    const sender = t.match(/cliente (.+?), con los siguientes datos/i)?.[1] ?? 'desconocido';
    const own = isOwnName(sender);
    return movement(e, {
      source: 'bancoestado-recibido',
      opId: op ? `BE${op}` : null,
      account: 'BancoEstado',
      date,
      time: when[4],
      description: normalizeDescription(`Traspaso De:${sender}`),
      amount: amountOf(amount),
      direction: 'ingreso',
      transfer: null,
      fromSelf: own,
    });
  }
  const to = t.match(/Detalle del destinatario Nombre:\s*(.+?) RUT/i)?.[1] ?? 'desconocido';
  const bank = t.match(/Banco:\s*(.+?) N /i)?.[1] ?? '';
  const own = isOwnName(to);
  const dest = accountFromBank(bank);
  return movement(e, {
    source: 'bancoestado-enviado',
    opId: op ? `BE${op}` : null,
    account: 'BancoEstado',
    date,
    time: when[4],
    description: own ? `Traspaso A:${dest}` : normalizeDescription(`Traspaso A:${to}`),
    amount: amountOf(amount),
    direction: 'egreso',
    transfer: own ? { from: 'BancoEstado', to: dest } : null,
  });
}

function movement(e: BankEmail, m: Omit<EmailMovement, 'messageId'>): ParseResult {
  if (!(m.amount > 0)) return { kind: 'unrecognized', reason: 'Monto en cero o ilegible' };
  return { kind: 'movement', movement: { messageId: e.id, ...m } };
}

const IGNORE = /rechazad|cambio de clave|cartola|destinatario para transferencias|ingreso en mi banco|actualizaci[oó]n|seguro|requerimiento|kit de cuenta|contrataci[oó]n|billetera/i;

export function parseBankEmail(e: BankEmail): ParseResult {
  const from = e.from.toLowerCase();
  const subject = strip(e.subject);
  if (from.includes('bancochile')) {
    if (subject.includes('cargo en cuenta')) return chileCargo(e);
    if (subject.includes('transferencia a terceros')) return chileTransferOut(e);
    if (subject.includes('aviso de transferencia de fondos')) return chileTransferIn(e);
  }
  if (from.includes('bancoestado')) {
    if (subject.includes('notificacion de compra')) return estadoCompra(e);
    if (subject.includes('cobro pasaje')) return estadoPasaje(e);
    if (subject.includes('notificacion de giro')) return estadoGiro(e);
    if (subject.includes('envio o recepcion de dinero')) return estadoTef(e);
  }
  if (IGNORE.test(subject)) return { kind: 'ignored', reason: `No es un movimiento: ${e.subject}` };
  return { kind: 'unrecognized', reason: `Correo que no sé leer: ${e.subject}` };
}

const ENTITIES: Record<string, string> = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", ntilde: 'ñ', Ntilde: 'Ñ', ordm: 'º', deg: '°' };

/**
 * Pasa el HTML del correo a texto con las tablas como "| celda | celda |".
 * Así los avisos del Banco de Chile, que vienen en tablas, se leen igual venga de donde venga el correo.
 */
export function htmlToText(html: string): string {
  return html
    .replace(/<(style|script|head)[\s\S]*?<\/\1>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<tr[^>]*>/gi, '\n| ')
    .replace(/<\/t[dh]>/gi, ' | ')
    .replace(/<\/(p|div|h\d|li|table)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([\da-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&([a-z]+);/gi, (m, n: string) => ENTITIES[n] ?? (/^[aeiou](acute|grave|uml)$/i.test(n) ? accent(n) : m))
    .replace(/[ \t]+/g, ' ')
    .replace(/\| (\| )+/g, '| ')
    .replace(/\n\s*\n+/g, '\n')
    .trim();
}

function accent(name: string) {
  const base = name[0];
  const mark = { acute: '́', grave: '̀', uml: '̈' }[name.slice(1)] ?? '';
  return (base + mark).normalize('NFC');
}
