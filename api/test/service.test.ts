import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const rows = JSON.parse(readFileSync(new URL('./fixtures/caja-rows.json', import.meta.url), 'utf8')).map(
  (r: (string | number)[]) => [r[0], r[1], r[2] === '' ? '' : r[2], r[3] === '' ? '' : r[3]],
);
const names = [['Traspasos a Bastián Rojas'], ['Traspasos a Luna Barrientos'], ['Otros traspasos'], ['Supermercado y almacén'], ['Mercado Pago (compras chicas)'], ['Transporte (Metro y Uber)'], ['Aramco'], ['Comisiones del banco']];
const rules = [['^traspaso a:bastian'], ['^traspaso a:luna'], ['^traspaso a:'], ['jumbo|lider|tottus|santa isabel|minimarket|almacen'], ['merpago'], ['metro |uber'], ['aramco'], ['comision']];
const writes: { range: string; values: unknown[][] }[] = [];
const batches: unknown[][] = [];

vi.mock('../src/sheets.js', () => ({
  HttpError: class HttpError extends Error { constructor(public status: number, m: string) { super(m); } },
  batchGet: vi.fn(async (ranges: string[]) =>
    ranges.map((r) => {
      if (r.startsWith("'Caja'!A8:D")) return rows;
      if (r === "'Caja'!A8:A") return rows.map((x: unknown[]) => [x[0]]);
      if (r.includes('A55:A62')) return names;
      if (r.includes('I55:I62')) return rules;
      if (r.includes('E12:E15')) return [[0], [0.1], [5000], [3]];
      if (r.includes('G5:G14')) return [[46381], [46356], [25], [295480], [0], [295480], [11819.2], [82734.4], [15460.4], [-3641.2]];
      return [];
    }),
  ),
  updateValues: vi.fn(async (range: string, values: unknown[][]) => { writes.push({ range, values }); }),
  batchUpdate: vi.fn(async (req: unknown[]) => { batches.push(req); }),
  sheetIdOf: vi.fn(async () => 2018730875),
}));

const { addMovements, getDashboard, listMovements } = await import('../src/service.js');

beforeEach(() => { writes.length = 0; batches.length = 0; });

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
    expect(writes[0].range).toBe("'Caja'!A152:D153");
    expect(writes[0].values).toEqual([
      [46354, 'Pago:jumbo Puente Alto', '', 15990],
      [46354, 'Traspaso De:Luna Barrientos', 20000, ''],
    ]);
    expect(JSON.stringify(batches[0])).toContain('sortRange');
  });
  it('rechaza montos y fechas inválidas', async () => {
    await expect(addMovements({ items: [{ date: '28/11/2026', kind: 'pago', name: 'x', amount: 10 }] })).rejects.toThrow('AAAA-MM-DD');
    await expect(addMovements({ items: [{ date: '2026-11-28', kind: 'pago', name: 'x', amount: 0 }] })).rejects.toThrow('mayor a cero');
  });
});
