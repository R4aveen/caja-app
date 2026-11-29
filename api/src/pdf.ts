// Cartolas en PDF: las que mandan por correo el Banco de Chile (mensual) y BancoEstado (CuentaRUT, cada ~15 días).
// Vienen con clave (los 4 últimos dígitos del RUT): se configura en CARTOLA_PDF_PASSWORD.
//
// Se leen por posición: cada texto del PDF trae su x e y, así se sabe en qué columna cae cada monto.
// Después se comprueba con los saldos que trae la misma cartola; si no cuadran, no se importa nada.

import type { ParsedRow } from './cartola.js';
import { isOwnName } from './email.js';
import { isoToSerial, normalizeDescription } from './format.js';

export interface PdfItem {
  x: number;
  s: string;
}
export interface PdfLine {
  page: number;
  y: number;
  items: PdfItem[];
}

export interface PdfStatement {
  format: 'banco-de-chile-pdf' | 'bancoestado-pdf';
  account: string;
  emittedAt: string | null;
  from: string;
  to: string;
  opening: number;
  closing: number;
  rows: ParsedRow[];
}

export class PdfPasswordError extends Error {}

const isPdf = (data: Uint8Array) => data.length > 4 && data[0] === 0x25 && data[1] === 0x50 && data[2] === 0x44 && data[3] === 0x46; // %PDF
export { isPdf };

const passwords = () =>
  (process.env.CARTOLA_PDF_PASSWORD ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

/** Saca el texto del PDF agrupado en líneas (mismo y, con 3 puntos de tolerancia), de arriba abajo. */
export async function pdfLines(data: Uint8Array): Promise<PdfLine[]> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  // en Node no hay worker: cargar el módulo del worker hace que pdfjs lo use en el mismo hilo
  await import('pdfjs-dist/legacy/build/pdf.worker.mjs');

  const tries = ['', ...passwords()];
  let doc: Awaited<ReturnType<typeof pdfjs.getDocument>['promise']> | null = null;
  let task: ReturnType<typeof pdfjs.getDocument> | null = null;
  for (const password of tries) {
    task = pdfjs.getDocument({ data: new Uint8Array(data), password: password || undefined, verbosity: 0 });
    try {
      doc = await task.promise;
      break;
    } catch (e) {
      await task.destroy();
      if ((e as { name?: string }).name !== 'PasswordException') throw e;
    }
  }
  if (!doc)
    throw new PdfPasswordError(
      passwords().length
        ? 'La clave de la cartola no funcionó. Revisa CARTOLA_PDF_PASSWORD en Vercel (los 4 últimos dígitos de tu RUT, sin dígito verificador).'
        : 'La cartola viene con clave. Agrega CARTOLA_PDF_PASSWORD en Vercel con los 4 últimos dígitos de tu RUT (sin dígito verificador).',
    );

  const lines: PdfLine[] = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const content = await page.getTextContent();
    const pageLines: PdfLine[] = [];
    for (const it of content.items) {
      if (!('str' in it) || !it.str.trim()) continue;
      const x = it.transform[4];
      const y = it.transform[5];
      let line = pageLines.find((l) => Math.abs(l.y - y) <= 3);
      if (!line) pageLines.push((line = { page: p, y, items: [] }));
      line.items.push({ x, s: it.str.trim() });
    }
    pageLines.sort((a, b) => b.y - a.y).forEach((l) => l.items.sort((a, b) => a.x - b.x));
    lines.push(...pageLines);
  }
  await task?.destroy();
  return lines;
}

const DMY = /^(\d{2})\/(\d{2})\/(\d{4})$/;
const DM = /^(\d{2})\/(\d{2})$/;
const AMOUNT = /^-?[\d.]+$/;
const iso = (d: string, m: string, y: string | number) => `${y}-${m}-${d}`;
const money = (s: string) => Number(s.replace(/\./g, ''));
const text = (l: PdfLine) => l.items.map((i) => i.s).join(' ');

function title(s: string) {
  return s
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/(^|\s)(\S)/g, (_, sp: string, c: string) => sp + c.toUpperCase());
}

// ---------- BancoEstado CuentaRUT ----------

/** "TEF A JUAN PEREZ" -> "Traspaso A:Juan Perez"; "PAGO AUTOMATICO PASAJE QR" -> igual que el correo. */
export function bancoEstadoDescription(raw: string) {
  const t = raw.replace(/\s+/g, ' ').trim();
  let m: RegExpMatchArray | null;
  if (/PASAJE QR/i.test(t)) return 'Pago:metro Pasaje Qr';
  if ((m = t.match(/^TEF A (.+)$/i))) return `Traspaso A:${title(m[1])}`;
  if ((m = t.match(/^(?:TEF|TRANSFERENCIA) DE (.+)$/i))) return `Traspaso De:${title(m[1])}`;
  if ((m = t.match(/^PAGO (.+)$/i))) return normalizeDescription(`Pago:${m[1]}`);
  if ((m = t.match(/^(GIRO (?:CAJA VECINA|CAJERO AUTOMATICO|CAJERO BANCOESTADO|[A-Z ]+?))\b(?:\s+\d{1,2}:\d{2}.*)?$/i))) return title(m[1]);
  return title(t);
}

export function parseBancoEstadoLines(lines: PdfLine[]): PdfStatement | null {
  const all = lines.map(text).join('\n');
  if (!/CuentaRUT/i.test(all) || !/ESTADO DE MOVIMIENTOS/i.test(all)) return null;

  // FECHA DE EMISIÓN | DESDE | HASTA en la línea siguiente al título
  const headIdx = lines.findIndex((l) => /DESDE/.test(text(l)) && /HASTA/.test(text(l)));
  const dates = (lines[headIdx + 1]?.items ?? []).map((i) => i.s.match(DMY)).filter(Boolean) as RegExpMatchArray[];
  if (dates.length < 3) throw new Error('No encontré el período de la cartola de BancoEstado.');
  const [emitted, from, to] = dates.map((m) => iso(m[1], m[2], m[3]));

  const saldoIdx = lines.findIndex((l) => /SALDO ANTERIOR/.test(text(l)));
  const openingItem = lines[saldoIdx + 1]?.items.filter((i) => AMOUNT.test(i.s)).at(-1);
  if (!openingItem) throw new Error('No encontré el saldo anterior en la cartola de BancoEstado.');
  const opening = money(openingItem.s);

  // columnas según los títulos de la tabla (se repiten en cada página)
  const colsLine = lines.find((l) => /CARGOS O GIROS/.test(text(l)));
  const col = (re: RegExp) => colsLine?.items.find((i) => re.test(i.s))?.x ?? NaN;
  const xCargo = col(/CARGOS/);
  const xAbono = col(/ABONOS/);
  const xFecha = col(/^FECHA$/);
  const xSuc = col(/^SUC$/);
  if ([xCargo, xAbono, xFecha, xSuc].some(Number.isNaN)) throw new Error('No reconocí las columnas de la cartola de BancoEstado.');

  const rows: (ParsedRow & { balance: number })[] = [];
  let balance = opening;
  lines.forEach((l, i) => {
    const date = l.items.find((it) => it.x >= xFecha - 20 && DMY.test(it.s));
    if (!date) return;
    let desc = l.items.filter((it) => it.x > 100 && it.x < xSuc - 5 && !AMOUNT.test(it.s)).map((it) => it.s).join(' ');
    if (!desc) {
      // a veces la descripción queda en una línea propia, justo arriba o abajo
      const near = [lines[i - 1], lines[i + 1]].find((n) => n && n.page === l.page && Math.abs(n.y - l.y) < 10 && !n.items.some((it) => DMY.test(it.s)));
      desc = near ? near.items.filter((it) => it.x > 100 && it.x < xSuc - 5).map((it) => it.s).join(' ') : '';
    }
    const nums = l.items.filter((it) => it.x > xSuc + 20 && AMOUNT.test(it.s) && it !== date);
    // los montos van alineados a la derecha: los cargos terminan antes del título ABONOS y los abonos después
    const split = xAbono + 30;
    const cargoItem = nums.find((it) => it.x < split);
    const abonoItem = nums.find((it) => it.x >= split && it.x < xFecha - 5);
    const saldoItem = nums.filter((it) => it.x > xFecha).at(-1);
    const cargo = cargoItem ? money(cargoItem.s) : 0;
    const abono = abonoItem ? money(abonoItem.s) : 0;
    if (!saldoItem || (!cargo && !abono)) return;
    const m = date.s.match(DMY)!;
    balance = balance + abono - cargo;
    const stated = money(saldoItem.s);
    if (balance !== stated)
      throw new Error(`La cartola de BancoEstado no cuadra en ${date.s} (${desc}): calculé ${balance} y la cartola dice ${stated}.`);
    // Nº DOCTO: primera columna, a veces vacío
    const docto = l.items.find((it) => it.x < 100 && /^\d{4,}$/.test(it.s))?.s;
    rows.push({
      ...(docto ? { ref: `be:${docto}` } : {}),
      serial: isoToSerial(iso(m[1], m[2], m[3])),
      description: bancoEstadoDescription(desc),
      ingreso: abono || null,
      egreso: cargo || null,
      balance: stated,
    });
  });
  return {
    format: 'bancoestado-pdf',
    account: 'BancoEstado',
    emittedAt: emitted,
    from,
    to,
    opening,
    closing: balance,
    rows: rows.map(({ balance: _b, ...r }) => r),
  };
}

// ---------- Banco de Chile, cuenta corriente ----------

export function parseBancoChileLines(lines: PdfLine[]): PdfStatement | null {
  const all = lines.map(text).join('\n');
  if (!/Estado de Cuenta/i.test(all) || !/CUENTA CORRIENTE/i.test(all) || !/DETALLE DE TRANSACCION/i.test(all)) return null;

  const period = all.match(/DESDE\s*:?\s*(\d{2})\/(\d{2})\/(\d{4}).*?HASTA\s*:?\s*(\d{2})\/(\d{2})\/(\d{4})/s);
  if (!period) throw new Error('No encontré el período de la cartola del Banco de Chile.');
  const from = iso(period[1], period[2], period[3]);
  const to = iso(period[4], period[5], period[6]);
  const yearFor = (month: string) => (period[3] !== period[6] && Number(month) < Number(period[2]) ? period[6] : period[3]);

  const head = lines.find((l) => /MONTO CHEQUES/.test(text(l)));
  const x = (re: RegExp) => head?.items.find((i) => re.test(i.s))?.x ?? NaN;
  const xCargo = x(/MONTO CHEQUES/);
  const xAbono = x(/MONTO DEPOSITOS/);
  const xSaldo = x(/^SALDO$/);
  if ([xCargo, xAbono, xSaldo].some(Number.isNaN)) throw new Error('No reconocí las columnas de la cartola del Banco de Chile.');

  let opening: number | null = null;
  let closing: number | null = null;
  let balance = 0;
  const rows: ParsedRow[] = [];
  for (const l of lines) {
    const date = l.items.find((i) => i.x < 50 && DM.test(i.s));
    if (!date) continue;
    const desc = l.items.filter((i) => i.x > 50 && i.x < xCargo - 60 && !AMOUNT.test(i.s)).map((i) => i.s);
    const description = desc[0] ?? '';
    const nums = l.items.filter((i) => i.x >= xCargo - 30 && AMOUNT.test(i.s));
    const saldo = nums.find((i) => i.x >= xSaldo - 5);
    const amounts = nums.filter((i) => i !== saldo);
    if (/^SALDO INICIAL/i.test(description)) {
      opening = balance = saldo ? money(saldo.s) : 0;
      continue;
    }
    if (/^SALDO FINAL/i.test(description)) {
      closing = saldo ? money(saldo.s) : balance;
      continue;
    }
    if (opening === null || !amounts.length) continue;
    const amt = amounts[0];
    const isAbono = amt.x >= xAbono - 10;
    const value = money(amt.s);
    balance += isAbono ? value : -value;
    if (saldo && money(saldo.s) !== balance)
      throw new Error(`La cartola del Banco de Chile no cuadra el ${date.s}: calculé ${balance} y la cartola dice ${saldo.s}.`);
    const [, d, m] = date.s.match(DM)!;
    rows.push({
      // el Banco de Chile no trae número de documento: la línea se identifica por su cartola y su posición
      ref: `bch:${to}:${rows.length + 1}`,
      serial: isoToSerial(iso(d, m, yearFor(m))),
      description: normalizeDescription(description),
      ingreso: isAbono ? value : null,
      egreso: isAbono ? null : value,
    });
  }
  if (opening === null) throw new Error('No encontré el saldo inicial en la cartola del Banco de Chile.');
  if (closing !== null && closing !== balance)
    throw new Error(`La cartola del Banco de Chile no cuadra: calculé ${balance} y el saldo final es ${closing}.`);
  return { format: 'banco-de-chile-pdf', account: 'Banco de Chile', emittedAt: to, from, to, opening, closing: balance, rows };
}

export async function parsePdfStatement(data: Uint8Array): Promise<PdfStatement> {
  const lines = await pdfLines(data);
  const parsed = parseBancoEstadoLines(lines) ?? parseBancoChileLines(lines);
  if (!parsed) throw new Error('Este PDF no parece una cartola del Banco de Chile ni de BancoEstado.');
  return parsed;
}

/** ¿El traspaso es entre tus cuentas? ("TEF DE BASTIAN POOL ROJAS LILLO") */
export const namesYou = (description: string) => {
  const m = description.match(/^Traspaso (?:A|De):(.+)$/);
  return !!m && isOwnName(m[1]);
};
