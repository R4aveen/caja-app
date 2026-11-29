import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const baseRows = JSON.parse(readFileSync(new URL('./fixtures/caja-rows.json', import.meta.url), 'utf8')).map(
  (r: (string | number)[]) => [r[0], r[1], r[2] === '' ? '' : r[2], r[3] === '' ? '' : r[3], 'Banco de Chile', ''],
);
let rows: unknown[][] = baseRows;
const names = [['Traspasos a Bastián Rojas'], ['Traspasos a Luna Barrientos'], ['Otros traspasos'], ['Supermercado y almacén'], ['Mercado Pago (compras chicas)'], ['Transporte (Metro y Uber)'], ['Aramco'], ['Comisiones del banco']];
const rules = [['^traspaso a:bastian'], ['^traspaso a:luna'], ['^traspaso a:'], ['jumbo|lider|tottus|santa isabel|minimarket|almacen'], ['merpago'], ['metro |uber'], ['aramco'], ['comision']];
const writes: { range: string; values: unknown[][] }[] = [];
const batches: unknown[][] = [];

vi.mock('../src/sheets.js', () => ({
  HttpError: class HttpError extends Error { constructor(public status: number, m: string) { super(m); } },
  batchGet: vi.fn(async (ranges: string[]) =>
    ranges.map((r) => {
      if (r.startsWith("'Caja'!A8:H")) return rows;
      if (r === "'Caja'!A8:A") return rows.map((x: unknown[]) => [x[0]]);
      if (r.includes('A55:A62')) return names;
      if (r.includes('I55:I62')) return rules;
      if (r.includes('E12:E15')) return [[0], [0.1], [5000], [3]];
      if (r.includes('G5:G15')) return [[46381], [46356], [25], [295480], [0], [275480], [11019.2], [77134.4], [15460.4], [-4441.2], [20000]];
      if (r.includes('B4:B5')) return [[26500], [20000]];
      if (r.includes('A8:H47')) return [['Plan celular', 20000, 5, 'entel', true, 46361, false, 20000]];
      return [];
    }),
  ),
  updateValues: vi.fn(async (range: string, values: unknown[][]) => { writes.push({ range, values }); }),
  batchUpdateValues: vi.fn(async (data: { range: string; values: unknown[][] }[]) => { data.forEach((d) => writes.push(d)); }),
  batchUpdate: vi.fn(async (req: unknown[]) => { batches.push(req); }),
  sheetIdOf: vi.fn(async () => 2018730875),
  sheetInfo: vi.fn(async () => ({ sheetId: 2018730875, rowCount: 5000 })),
  ensureRows: vi.fn(async () => ({ sheetId: 2018730875, rowCount: 5000 })),
}));

const { addMovements, getDashboard, importStatement, listMovements, saveFixed } = await import('../src/service.js');

beforeEach(() => { writes.length = 0; batches.length = 0; rows = baseRows; });

describe('dashboard', () => {
  it('calcula el saldo y el mes con los datos reales', async () => {
    const d = await getDashboard('2026-11');
    expect(d.saldo).toBe(295480);
    expect(d.months.map((m) => m.month)).toEqual(['2026-09', '2026-10', '2026-11']);
    expect(d.month!.egresos).toBe(1849491);
    expect(d.month!.ingresos).toBe(1428914);
    const cats = Object.fromEntries(d.month!.categories.map((c) => [c.name, c.total]));
    expect(cats['Traspasos a Luna Barrientos']).toBe(747000);
    expect(cats['Supermercado y almacén']).toBe(100921);
    expect(d.month!.categories.reduce((s, c) => s + c.total, 0)).toBe(1849491);
    expect(d.month!.ants).toEqual({ count: 26, total: 67231 });
    expect(d.budget.nextPayday).toBe('2026-12-25');
    expect(d.week).toHaveLength(7);
  });
  it('arma los últimos 7 días separando compras de traspasos', async () => {
    const { todayInChile } = await import('../src/service.js');
    expect(todayInChile(new Date('2026-11-29T02:00:00Z'))).toBe('2026-11-28');
    vi.setSystemTime(new Date('2026-11-26T15:00:00Z'));
    const d = await getDashboard();
    vi.useRealTimers();
    const day = d.week.at(-1)!;
    expect(day.date).toBe('2026-11-26');
    expect(day.spent).toBe(3297 + 2690 + 500000 + 10750 + 7640 + 15000 + 15000 + 6190 + 10000);
    expect(day.purchases).toBe(3297 + 2690 + 10750 + 7640 + 6190);
  });
  it('lista movimientos del más nuevo al más viejo', async () => {
    const { movements } = await listMovements('2026-10');
    expect(movements[0].date >= movements.at(-1)!.date).toBe(true);
    expect(movements.every((m) => m.date.startsWith('2026-10'))).toBe(true);
  });
});

describe('agregar movimientos', () => {
  it('escribe en la fila siguiente con el formato de la planilla y ordena', async () => {
    const res = await addMovements({ items: [
      { date: '2026-11-28', kind: 'pago', name: 'Jumbo Puente Alto', amount: 15990 },
      { date: '2026-11-28', kind: 'traspaso_de', name: 'luna barrientos', amount: 20000 },
    ] });
    expect(res.added).toBe(2);
    expect(writes[0].range).toBe("'Caja'!A152:H153");
    expect(writes[0].values).toEqual([
      [46354, 'Pago:jumbo Puente Alto', '', 15990, 'Banco de Chile', '', 'Provisorio', ''],
      [46354, 'Traspaso De:Luna Barrientos', 20000, '', 'Banco de Chile', '', 'Provisorio', ''],
    ]);
    expect(JSON.stringify(batches[0])).toContain('sortRange');
  });
  it('rechaza montos y fechas inválidas', async () => {
    await expect(addMovements({ items: [{ date: '28/11/2026', kind: 'pago', name: 'x', amount: 10 }] })).rejects.toThrow('AAAA-MM-DD');
    await expect(addMovements({ items: [{ date: '2026-11-28', kind: 'pago', name: 'x', amount: 0 }] })).rejects.toThrow('mayor a cero');
  });
});

describe('cuentas y traspasos propios', () => {
  it('un traspaso entre mis cuentas se anota con sus dos patas', async () => {
    await addMovements({ items: [{ date: '2026-11-28', kind: 'interno', name: '', amount: 50000, account: 'Banco de Chile', toAccount: 'Tenpo' }] });
    expect(writes[0].values).toEqual([
      [46354, 'Traspaso A:Tenpo', '', '', 'Banco de Chile', -50000, 'Provisorio', ''],
      [46354, 'Traspaso De:Banco de Chile', '', '', 'Tenpo', 50000, 'Provisorio', ''],
    ]);
  });

  it('al importar Tenpo, el abono que calza con un traspaso del Chile queda como entre mis cuentas', async () => {
    const XLSX = await import('xlsx');
    const ws = XLSX.utils.aoa_to_sheet([
      ['Movimientos Tenpo'],
      ['Fecha', 'Descripción', 'Monto'],
      ['23/10/2026', 'Transferencia recibida de Bastian Rojas', 300000],
      ['24/10/2026', 'Compra Uber', -4500],
    ]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Hoja1');
    const b64 = XLSX.write(wb, { type: 'base64', bookType: 'xlsx' });
    const res = await importStatement({ fileBase64: b64, account: 'Tenpo' });
    expect(res.format).toBe('generico');
    expect(res.duplicates).toBe(0);
    expect(res.fresh).toHaveLength(2);
    expect(res.fresh[0].betweenAccounts).toBe(true);
    expect(res.fresh[0].category).toBe('Entre mis cuentas');
    expect(res.fresh[1].betweenAccounts).toBe(false);
    expect(res.fresh[1].category).toBe('Transporte (Metro y Uber)');
  });

  it('una cartola del Chile se reconoce sola aunque la app mande otra cuenta', async () => {
    const SEP = process.env.CARTOLA_SEP;
    if (!SEP) return;
    const b64 = readFileSync(SEP).toString('base64');
    const ok = await importStatement({ fileBase64: b64, account: 'Tenpo' });
    expect(ok).toMatchObject({ account: 'Banco de Chile', accountDetected: true, duplicates: 15 });
    expect(ok.fresh).toHaveLength(0);
  });

  it('el dashboard separa saldo por cuenta y trae gastos fijos', async () => {
    rows = [
      ...baseRows,
      [46354, 'Traspaso De:Banco de Chile', '', '', 'Tenpo', 50000, 'Provisorio', ''],
      [46354, 'Traspaso A:Tenpo', '', '', 'Banco de Chile', -50000, 'Provisorio', ''],
    ];
    const d = await getDashboard('2026-11');
    expect(d.saldo).toBe(295480);
    const acc = Object.fromEntries(d.accounts.map((a) => [a.name, a.saldo]));
    expect(acc['Banco de Chile']).toBe(245480);
    expect(acc['Tenpo']).toBe(50000);
    expect(d.month!.betweenAccounts).toBe(50000);
    expect(d.month!.egresos).toBe(1849491);
    expect(d.budget.fixedPending).toBe(20000);
    expect(d.fixed.items[0]).toMatchObject({ name: 'Plan celular', nextDate: '2026-12-05', paid: false, pending: 20000 });
  });

  it('guarda gastos fijos validando y limpia las filas sobrantes', async () => {
    await saveFixed({ items: [{ name: 'Plan celular', amount: 20000, day: 5, match: 'entel' }] });
    expect(writes[0].range).toBe("'Gastos fijos'!A8:E47");
    expect(writes[0].values[0]).toEqual(['Plan celular', 20000, 5, 'entel', true]);
    expect(writes[0].values).toHaveLength(40);
    expect(writes[0].values[1]).toEqual(['', '', '', '', false]);
    await expect(saveFixed({ items: [{ name: 'x', amount: 10, day: 40 }] })).rejects.toThrow('1 al 31');
  });
});
