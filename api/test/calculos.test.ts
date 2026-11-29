import { describe, expect, it } from 'vitest';
import { canAfford, dayStatus, parseGasto } from '../src/automation.js';
import { planGaps } from '../src/chain.js';
import { cycleBudget } from '../src/cycle.js';
import { analyzePeople, type Tag } from '../src/people.js';
import type { Movement } from '../src/service.js';

let row = 8;
const mv = (extra: Partial<Movement>): Movement => ({
  row: row++,
  date: '2026-11-29',
  description: 'Pago:x',
  ingreso: null,
  egreso: null,
  account: 'BancoEstado',
  internal: null,
  category: 'Otros pagos',
  status: 'confirmed',
  externalId: null,
  ...extra,
});
const loan = (id: string) => new Map<string, Tag>([[id, { id, kind: 'Préstamo', person: 'Luna', mine: null, note: '' }]]);

describe('tramo sin cartola', () => {
  const records = [
    { row: 2, account: 'BancoEstado', from: '2026-10-01', to: '2026-10-15', opening: 0, closing: 100000 },
    { row: 3, account: 'BancoEstado', from: '2026-11-01', to: '2026-11-15', opening: 60000, closing: 60000 },
  ];
  const email = (date: string, egreso: number) => mv({ date, egreso, status: 'provisional' });

  it('descuenta lo que ya estaba anotado dentro del tramo', () => {
    expect(planGaps([email('2026-10-20', 15000)], records)).toMatchObject([{ kind: 'add', gap: { amount: -25000 } }]);
    expect(planGaps([email('2026-10-15', 15000)], records)).toMatchObject([{ gap: { amount: -25000 } }]);
  });

  it('borra el ajuste cuando lo anotado ya explica todo', () => {
    const gap = mv({ date: '2026-11-01', internal: -40000, externalId: 'tramo:BancoEstado:2026-11-01' });
    expect(planGaps([email('2026-10-20', 40000), gap], records)).toEqual([{ kind: 'remove', row: gap.row }]);
  });
});

describe('plata real del ciclo', () => {
  const budget = (movements: Movement[], tags: Map<string, Tag>) =>
    cycleBudget({
      movements, people: analyzePeople(movements, tags), from: '2026-11-25', today: '2026-11-29', daysLeft: 20,
      cushion: 50000, fixedPending: 0, fallbackPace: 0, isAdjustment: () => false,
    });

  it('un préstamo baja lo que queda, pero no cuenta como compra', () => {
    const list = [mv({ ingreso: 500000 }), mv({ description: 'Traspaso A:Luna', egreso: 200000, externalId: 'L' })];
    expect(budget(list, loan('L'))).toMatchObject({ left: 300000, available: 250000, purchases: 0 });
  });

  it('lo que te devuelven de un préstamo anterior al sueldo se suma', () => {
    const list = [
      mv({ date: '2026-11-10', description: 'Traspaso A:Luna', egreso: 100000, externalId: 'L' }),
      mv({ date: '2026-11-25', ingreso: 500000 }),
      mv({ date: '2026-11-27', description: 'Traspaso De:Luna', ingreso: 100000 }),
    ];
    expect(budget(list, loan('L'))).toMatchObject({ income: 600000, left: 600000 });
  });

  it('cuenta lo que el banco ya fechó para después de hoy, salvo el sueldo siguiente', () => {
    const list = [
      mv({ date: '2026-11-25', description: 'Pago:de Sueldos', ingreso: 500000 }),
      mv({ date: '2026-11-30', description: 'Pago:santa Isabel', egreso: 23660 }),
      mv({ date: '2026-11-30', description: 'Pago:de Sueldos', ingreso: 500000 }),
    ];
    expect(budget(list, new Map())).toMatchObject({ income: 500000, spent: 23660, left: 476340 });
  });

  it('préstamo y devolución del mismo día se cancelan aunque el ingreso esté arriba', () => {
    const back = mv({ description: 'Traspaso De:Luna', ingreso: 30000 });
    const lend = mv({ description: 'Traspaso A:Luna', egreso: 30000, externalId: 'L' });
    const a = analyzePeople([back, lend], loan('L'));
    expect(a.people[0].owed).toBe(0);
    expect(a.effective.get(back.row)).toEqual({ out: 0, in: 0 });
  });
});

describe('diario cuando ya te pasaste', () => {
  const d = (free: number) => ({ today: '2026-11-29', budget: { available: Math.max(0, free), free, daysLeft: 10, cushion: 50000 } }) as never;

  it('las compras de hoy no inventan un diario', () => {
    expect(dayStatus(d(-500000), [mv({ egreso: 20000 })])).toMatchObject({ allowance: 0, left: -20000 });
  });

  it('no ofrece colchón que ya se gastó', () => {
    expect(canAfford(d(-60000), [], 30000).text).toContain('te faltarían $30.000');
    expect(canAfford(d(-40000), [], 8000).text).toContain('Solo si sacas $8.000 del colchón (quedan $10.000)');
  });
});

describe('montos en miles', () => {
  it('entiende decimales antes de la k', () => {
    const amount = (t: string) => parseGasto([t, 'x'])?.amount;
    expect(['1.5k', '4,5k', '12k', '$12.990', '1.500', '1.500k'].map(amount)).toEqual([1500, 4500, 12000, 12990, 1500, 1500000]);
    expect(amount('k')).toBeUndefined();
  });
});
