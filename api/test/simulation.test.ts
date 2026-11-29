// Simulador de la planilla: Caja y Etiquetas viven en memoria y se leen, escriben y ordenan
// como en Google Sheets. Todo pasa por el código real (importar, correos, emparejar, rehacer, ajustes).
// Lo único reemplazado es el lector de archivos: cada "archivo" es una cartola ya leída.

import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ParsedStatement } from '../src/statement.js';
import { isoToSerial } from '../src/format.js';

type Cell = string | number | boolean | null;
let caja: Cell[][] = []; // índice 0 = fila 8
let tags: Cell[][] = []; // índice 0 = fila 2
let records: Cell[][] = []; // pestaña Cartolas, índice 0 = fila 2
let gridRows = 1000; // como Google: escribir más abajo de la última fila es un error

const COLS = 'ABCDEFGH';
function write(range: string, values: Cell[][]) {
  const m = range.match(/^'(Caja|Etiquetas|Cartolas)'!([A-H])(\d+)(?::([A-H])(\d+))?$/);
  if (!m) throw new Error(`rango que el simulador no entiende: ${range}`);
  const [, tab, c1, r1] = m;
  const grid = tab === 'Caja' ? caja : tab === 'Etiquetas' ? tags : records;
  const first = tab === 'Caja' ? 8 : 2;
  const lastRow = Number(r1) + values.length - 1;
  if (tab === 'Caja' && lastRow > gridRows) throw new Error(`Range (Caja!A${r1}) exceeds grid limits. Max rows: ${gridRows}`);
  values.forEach((row, i) => {
    const r = Number(r1) - first + i;
    while (grid.length <= r) grid.push([]);
    row.forEach((v, j) => {
      const c = COLS.indexOf(c1) + j;
      while (grid[r].length <= c) grid[r].push('');
      grid[r][c] = v;
    });
  });
}
const blank = (r: Cell[]) => !r.some((v) => v !== '' && v !== null && v !== undefined);

vi.mock('../src/sheets.js', () => ({
  HttpError: class HttpError extends Error {
    constructor(
      public status: number,
      m: string,
    ) {
      super(m);
    }
  },
  batchGet: vi.fn(async (ranges: string[]) =>
    ranges.map((r) => {
      if (r === "'Caja'!A8:H") return caja.map((x) => (blank(x) ? [] : x.slice(0, 8)));
      if (r === "'Caja'!A8:A") return caja.map((x) => [x[0] ?? '']);
      if (r === "'Etiquetas'!A2:E") return tags;
      if (r === "'Cartolas'!A2:G") return records;
      return [];
    }),
  ),
  updateValues: vi.fn(async (range: string, values: Cell[][]) => write(range, values)),
  batchUpdateValues: vi.fn(async (data: { range: string; values: Cell[][] }[]) => data.forEach((d) => write(d.range, d.values))),
  batchUpdate: vi.fn(async (requests: { sortRange?: unknown }[]) => {
    if (!requests.some((q) => q.sortRange)) return;
    // ordena como la planilla: fecha ascendente, ingreso descendente, filas vacías al final
    const num = (v: Cell) => (typeof v === 'number' ? v : -Infinity);
    caja = caja.slice().sort((a, b) => {
      if (blank(a) !== blank(b)) return blank(a) ? 1 : -1;
      return num(a[0]) - num(b[0]) || num(b[2]) - num(a[2]);
    });
  }),
  sheetIdOf: vi.fn(async () => 1),
  sheetInfo: vi.fn(async () => ({ sheetId: 1, rowCount: gridRows })),
  ensureRows: vi.fn(async (_t: string, rows: number) => {
    if (rows > gridRows) gridRows = rows + 1000;
    return { sheetId: 1, rowCount: gridRows };
  }),
}));
vi.mock('../src/telegram.js', async (orig) => ({ ...(await orig<typeof import('../src/telegram.js')>()), notify: vi.fn(async () => {}) }));

// "archivos": el contenido base64 es la llave de la cartola ya leída
const files = new Map<string, ParsedStatement>();
vi.mock('../src/statement.js', () => ({
  parseStatement: vi.fn(async (buf: Buffer) => {
    const s = files.get(buf.toString('base64'));
    if (!s) throw new Error('archivo desconocido');
    return structuredClone(s);
  }),
}));

const { importStatement, loadCore, rebuildAccount, setBankBalance } = await import('../src/service.js');
const { ingestEmails } = await import('../src/automation.js');

let n = 0;
function file(s: ParsedStatement) {
  const key = Buffer.from(`archivo-${++n}`).toString('base64');
  files.set(key, s);
  return key;
}
const commit = (b64: string) => importStatement({ fileBase64: b64, commit: true });

type R = [date: string, description: string, ingreso: number | null, egreso: number | null, ref?: string];
const rows = (list: R[]) => list.map(([d, description, ingreso, egreso, ref]) => ({ serial: isoToSerial(d), description, ingreso, egreso, ...(ref ? { ref } : {}) }));
function closingOf(opening: number, list: R[]) {
  return list.reduce((s, [, , i, e]) => s + (i ?? 0) - (e ?? 0), opening);
}
const bePdf = (from: string, to: string, opening: number, list: R[]): ParsedStatement => ({
  format: 'bancoestado-pdf', account: 'BancoEstado', emittedAt: to, from, to, opening, closing: closingOf(opening, list), rows: rows(list),
});
const chilePdf = (from: string, to: string, opening: number, list: R[]): ParsedStatement => ({
  format: 'banco-de-chile-pdf', account: 'Banco de Chile', emittedAt: to, from, to, opening, closing: closingOf(opening, list), rows: rows(list),
});
const generic = (account: string, list: R[]): ParsedStatement => ({ format: 'generico', account, emittedAt: null, rows: rows(list) });

async function state() {
  const { movements } = await loadCore();
  const bal = (a: string) => movements.filter((m) => m.account === a).reduce((s, m) => s + (m.ingreso ?? 0) - (m.egreso ?? 0) + (m.internal ?? 0), 0);
  return { count: movements.length, chile: bal('Banco de Chile'), be: bal('BancoEstado'), movements };
}

// dos cartolas seguidas de BancoEstado que comparten el 02/11, con dos movimientos distintos de $10.000 ese día,
// y una transferencia con su comisión que tienen el mismo número de documento
const BE1: R[] = [
  ['2026-10-20', 'Pago:almacen', null, 3000, 'be:100'],
  ['2026-10-22', 'Traspaso A:Juan Perez', null, 5000, 'be:101'],
  ['2026-10-22', 'Comision Tef Terceros A Otros Banco', null, 300, 'be:101'],
  ['2026-11-02', 'Traspaso De:Jeimy Lillo', 10000, null, 'be:102'],
];
const BE2: R[] = [
  ['2026-11-02', 'Traspaso De:Rojas Rebolledo', 10000, null, 'be:200'],
  ['2026-11-05', 'Pago:metro Pasaje Qr', null, 795, 'be:201'],
  ['2026-11-05', 'Pago:metro Pasaje Qr', null, 795, 'be:202'],
];
const be1 = () => bePdf('2026-10-16', '2026-11-02', 50000, BE1);
const be2 = () => bePdf('2026-11-02', '2026-11-16', closingOf(50000, BE1), BE2);

beforeEach(() => {
  caja = [];
  tags = [];
  records = [];
  gridRows = 1000;
  files.clear();
});

describe('planilla llena', () => {
  it('cuando la tabla llega a la última fila, se agregan filas antes de escribir', async () => {
    gridRows = 12; // la tabla empieza en la fila 8: caben 5 movimientos
    const list: R[] = Array.from({ length: 9 }, (_, i) => [`2026-11-${String(i + 1).padStart(2, '0')}`, `Pago:x${i}`, null, 1000 + i]);
    const r = await commit(file(generic('Tenpo', list)));
    expect(r.added).toBe(9);
    expect(gridRows).toBeGreaterThan(16);
    expect((await state()).count).toBe(9);
  });
});

describe('la misma cartola dos veces no duplica nada', () => {
  it('BancoEstado PDF', async () => {
    const f = file(be1());
    const first = await commit(f);
    expect(first.added).toBe(4);
    const before = await state();
    const again = await commit(f);
    expect(again).toMatchObject({ added: 0, duplicates: 4, fresh: [] });
    expect(await state()).toMatchObject({ count: before.count, be: before.be });
    expect(again.check?.ok).toBe(true);
  });

  it('Banco de Chile PDF', async () => {
    const f = file(chilePdf('2026-10-01', '2026-10-31', 100000, [
      ['2026-10-05', 'Pago:uber', null, 5000, 'bch:2026-10-31:1'],
      ['2026-10-05', 'Pago:uber', null, 5000, 'bch:2026-10-31:2'],
      ['2026-10-25', 'Pago:de Sueldos', 900000, null, 'bch:2026-10-31:3'],
    ]));
    await commit(f);
    const before = await state();
    const again = await commit(f);
    expect(again).toMatchObject({ added: 0, duplicates: 3 });
    expect((await state()).count).toBe(before.count);
  });

  it('la cartola histórica del Chile en Excel y después el PDF del mismo mes', async () => {
    const list: R[] = [
      ['2026-10-05', 'Pago:uber', null, 5000],
      ['2026-10-05', 'Pago:uber', null, 5000],
    ];
    await commit(file(generic('Banco de Chile', list)));
    const r = await commit(file(chilePdf('2026-10-01', '2026-10-31', 0, list.map(([d, x, i, e], k) => [d, x, i, e, `bch:2026-10-31:${k + 1}`] as R))));
    expect(r.added).toBe(0);
    expect((await state()).movements.filter((m) => m.egreso === 5000)).toHaveLength(2);
  });

  it('Excel o CSV sin números de documento', async () => {
    const f = file(generic('Tenpo', [
      ['2026-11-03', 'Pago:spotify', null, 4500],
      ['2026-11-03', 'Pago:spotify', null, 4500],
    ]));
    await commit(f);
    expect((await commit(f)).added).toBe(0);
    expect((await state()).count).toBe(2);
  });
});

describe('cartolas seguidas y formatos distintos', () => {
  it('dos movimientos iguales el día que comparten dos cartolas quedan los dos', async () => {
    await commit(file(be1()));
    const r = await commit(file(be2()));
    expect(r.added).toBe(3);
    expect(r.check?.ok).toBe(true);
    const s = await state();
    expect(s.be).toBe(closingOf(closingOf(50000, BE1), BE2));
    // y reimportar las dos otra vez no cambia nada
    await commit(file(be1()));
    await commit(file(be2()));
    expect((await state()).count).toBe(s.count);
  });

  it('en el Banco de Chile también (cartolas mensuales que comparten el último día)', async () => {
    // como las arma el lector de PDF del Chile: bch:<fin de la cartola>:<posición>
    const oct: R[] = [['2026-10-30', 'Pago:santa Isabel', null, 7640, 'bch:2026-10-30:1']];
    const nov: R[] = [
      ['2026-10-30', 'Pago:minimarket', null, 7640, 'bch:2026-11-30:1'],
      ['2026-11-10', 'Pago:uber', null, 3000, 'bch:2026-11-30:2'],
    ];
    await commit(file(chilePdf('2026-09-30', '2026-10-30', 100000, oct)));
    const r = await commit(file(chilePdf('2026-10-30', '2026-11-30', closingOf(100000, oct), nov)));
    expect(r.added).toBe(2);
    expect((await state()).chile).toBe(closingOf(closingOf(100000, oct), nov));
  });

  it('importar en desorden (la más nueva primero) deja el mismo resultado', async () => {
    await commit(file(be2()));
    await commit(file(be1()));
    const s = await state();
    expect(s.be).toBe(closingOf(closingOf(50000, BE1), BE2));
    expect(s.movements.filter((m) => m.externalId === 'apertura:BancoEstado')).toHaveLength(1);
  });

  it('el PDF y después un Excel del mismo período no duplican', async () => {
    await commit(file(be1()));
    const before = await state();
    const r = await commit(file(generic('BancoEstado', BE1.map(([d, desc, i, e]) => [d, desc.toUpperCase(), i, e] as R))));
    expect(r.added).toBe(0);
    expect((await state()).count).toBe(before.count);
  });

  it('el Excel y después el PDF del mismo período no duplican', async () => {
    await commit(file(generic('BancoEstado', BE1.map(([d, desc, i, e]) => [d, desc, i, e] as R))));
    const before = await state();
    const r = await commit(file(be1()));
    expect(r.added).toBe(0);
    // solo se agrega el saldo inicial, que el Excel no traía
    expect((await state()).count).toBe(before.count + 1);
  });
});

describe('correos y cartolas juntos', () => {
  const email = (name: string) => JSON.parse(readFileSync(new URL(`./fixtures/emails/${name}.json`, import.meta.url), 'utf8'));

  it('el aviso llega antes: la cartola lo confirma y releer el correo no lo duplica', async () => {
    await ingestEmails({ emails: [email('bancoestado-giro')] }); // giro $20.000 el 09/11
    const pdf = file(bePdf('2026-11-02', '2026-11-16', 30000, [['2026-11-10', 'Giro Cajero Automatico', null, 20000, 'be:300']]));
    const r = await commit(pdf);
    expect(r).toMatchObject({ added: 0 });
    expect(r.confirmed).toHaveLength(1);
    await ingestEmails({ emails: [email('bancoestado-giro')] });
    await commit(pdf);
    const s = await state();
    expect(s.movements.filter((m) => m.egreso === 20000)).toHaveLength(1);
    expect(s.be).toBe(10000);
  });

  it('la cartola llega antes: releer los avisos después no los duplica', async () => {
    await commit(file(bePdf('2026-11-02', '2026-11-16', 30000, [['2026-11-10', 'Giro Cajero Automatico', null, 20000, 'be:300']])));
    const r = await ingestEmails({ emails: [email('bancoestado-giro')] });
    expect(r.added).toBe(0);
    await ingestEmails({ emails: [email('bancoestado-giro')] });
    expect((await state()).movements.filter((m) => m.egreso === 20000)).toHaveLength(1);
  });

  it('un traspaso a mi BancoEstado que ya venía en la cartola del Chile queda entre mis cuentas, una sola vez', async () => {
    await commit(file(chilePdf('2026-11-01', '2026-11-30', 100000, [['2026-11-24', 'Traspaso A:Bastian Rojas', null, 2900]])));
    await ingestEmails({ emails: [email('chile-transferencia-propia'), email('chile-aviso-propio')] });
    await ingestEmails({ emails: [email('chile-transferencia-propia'), email('chile-aviso-propio')] });
    const s = await state();
    const legs = s.movements.filter((m) => Math.abs(m.internal ?? 0) === 2900 || m.egreso === 2900);
    expect(legs.map((m) => [m.account, m.internal, m.egreso])).toEqual([
      ['Banco de Chile', -2900, null],
      ['BancoEstado', 2900, null],
    ]);
    expect(s.chile + s.be).toBe(100000);
  });
});

describe('números de documento reciclados', () => {
  it('BancoEstado repite números entre años: una compra nueva con un número viejo no se descarta', async () => {
    await commit(file(bePdf('2024-11-01', '2024-11-15', 10000, [['2024-11-05', 'Pago:almacen', null, 2190, 'be:8020998']])));
    const r = await commit(file(bePdf('2026-11-02', '2026-11-16', 7810, [['2026-11-12', 'Pago:almacen Lo Quiere', null, 2190, 'be:8020998']])));
    expect(r).toMatchObject({ added: 1, duplicates: 0 });
    expect((await state()).movements.filter((m) => m.externalId === 'be:8020998')).toHaveLength(2);
  });
});

describe('cartolas que faltan', () => {
  // tres cartolas seguidas; la del medio no llegó
  const A: R[] = [['2026-09-10', 'Pago:a', null, 1000, 'be:1']];
  const B: R[] = [['2026-10-10', 'Pago:b', null, 7000, 'be:2'], ['2026-10-12', 'Traspaso De:Ana', 2000, null, 'be:3']];
  const C: R[] = [['2026-11-10', 'Pago:c', null, 500, 'be:4']];
  const a = () => bePdf('2026-09-01', '2026-09-30', 20000, A);
  const b = () => bePdf('2026-10-01', '2026-10-31', closingOf(20000, A), B);
  const c = () => bePdf('2026-11-01', '2026-11-30', closingOf(closingOf(20000, A), B), C);

  it('si falta una cartola, un ajuste exacto deja el saldo igual al del banco', async () => {
    await commit(file(a()));
    const r = await commit(file(c()));
    expect(r.gaps).toEqual([{ after: '2026-09-30', before: '2026-11-01', amount: -5000 }]);
    expect(r.check?.ok).toBe(true);
    expect((await state()).be).toBe(c().closing);
  });

  it('cuando llega la que faltaba, el ajuste desaparece y no se duplica nada', async () => {
    await commit(file(a()));
    await commit(file(c()));
    const r = await commit(file(b()));
    expect(r.gaps).toEqual([]);
    expect(r.check?.ok).toBe(true);
    const s = await state();
    expect(s.be).toBe(c().closing);
    expect(s.movements.filter((m) => m.externalId?.startsWith('tramo:'))).toHaveLength(0);
    expect(s.count).toBe(1 + A.length + B.length + C.length); // + saldo inicial
  });

  it('en cualquier orden y dos veces cada una, termina igual', async () => {
    for (const f of [c, a, b, c, a, b]) await commit(file(f()));
    const s = await state();
    expect(s.be).toBe(c().closing);
    expect(s.count).toBe(1 + A.length + B.length + C.length);
  });

  it('rehacer borra también los ajustes de tramo y el registro de cartolas', async () => {
    await commit(file(a()));
    await commit(file(c()));
    await rebuildAccount({ account: 'BancoEstado', confirm: true });
    expect((await state()).count).toBe(0);
    await commit(file(c()));
    expect((await state()).be).toBe(c().closing);
  });
});

describe('rehacer, ajustes y etiquetas', () => {
  it('rehacer y volver a importar deja exactamente lo mismo', async () => {
    await commit(file(be1()));
    await commit(file(be2()));
    const before = await state();
    await rebuildAccount({ account: 'BancoEstado', confirm: true });
    expect((await state()).be).toBe(0);
    await commit(file(be1()));
    await commit(file(be2()));
    const after = await state();
    expect(after.count).toBe(before.count);
    expect(after.be).toBe(before.be);
  });

  it('un ajuste de "cuadrar con el banco" nunca se toma como un movimiento de la cartola', async () => {
    await commit(file(be1()));
    const s0 = await state();
    // en el banco hay 7.000 más: el ajuste queda en el 03/11 por exactamente 7.000
    await setBankBalance({ account: 'BancoEstado', balance: s0.be + 7000, date: '2026-11-03' });
    expect((await state()).be).toBe(s0.be + 7000);
    // una cartola que no llega a esa fecha trae un abono de 7.000 el 03/11... no, del 01/11: no puede confundirse con el ajuste
    const r = await commit(file(bePdf('2026-10-16', '2026-11-02', 50000, [...BE1, ['2026-11-01', 'Traspaso De:Ana', 7000, null, 'be:999']])));
    expect(r.added).toBe(1);
  });

  it('marcar un movimiento como préstamo no hace que la cartola lo vuelva a agregar', async () => {
    const f = file(chilePdf('2026-11-01', '2026-11-30', 100000, [['2026-11-25', 'Traspaso A:Luna Barrientos', null, 200000]]));
    await commit(f);
    const { setTag } = await import('../src/service.js');
    const m = (await state()).movements.find((x) => x.egreso === 200000)!;
    await setTag({ row: m.row, date: m.date, amount: 200000, kind: 'Préstamo', person: 'Luna' });
    await commit(f);
    const s = await state();
    expect(s.movements.filter((x) => x.egreso === 200000)).toHaveLength(1);
    expect(s.movements.find((x) => x.egreso === 200000)?.tag?.kind).toBe('Préstamo');
  });
});

// Con tus cartolas reales (no están en el repo): CARTOLA_PDF_BE=... CARTOLA_PDF_CHILE=... CARTOLA_PDF_PASSWORD=...
describe.skipIf(!process.env.CARTOLA_PDF_BE || !process.env.CARTOLA_PDF_CHILE)('cartolas PDF reales', () => {
  it('cada una importada dos veces: mismo resultado y cuadra con el banco', async () => {
    const { parsePdfStatement } = await vi.importActual<typeof import('../src/pdf.js')>('../src/pdf.js');
    for (const path of [process.env.CARTOLA_PDF_BE!, process.env.CARTOLA_PDF_CHILE!]) {
      const parsed = await parsePdfStatement(new Uint8Array(readFileSync(path)));
      const f = file(parsed as unknown as ParsedStatement);
      const first = await commit(f);
      expect(first.added).toBe(parsed.rows.length);
      expect(first.check?.ok).toBe(true);
      const second = await commit(f);
      expect(second).toMatchObject({ added: 0, duplicates: parsed.rows.length });
      const s = await state();
      expect(s.movements.filter((m) => m.account === parsed.account)).toHaveLength(parsed.rows.length + 1); // + saldo inicial
    }
  });
});
