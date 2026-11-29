import { describe, expect, it } from 'vitest';
import { planAdjustment, refreshAdjustments } from '../src/adjust.js';
import { commissions, findDoubleCharges, findSubscriptions, merchantKey } from '../src/insights.js';
import { analyzePeople, samePerson, type Tag } from '../src/people.js';
import type { Movement } from '../src/service.js';

let row = 8;
const mv = (date: string, description: string, ingreso: number | null, egreso: number | null, extra: Partial<Movement> = {}): Movement => ({
  row: row++,
  date,
  description,
  ingreso,
  egreso,
  account: 'Banco de Chile',
  internal: null,
  category: 'Otros pagos',
  status: 'confirmed',
  externalId: null,
  ...extra,
});

describe('cuadrar con el banco', () => {
  const base = () => [mv('2026-11-20', 'Pago:x', null, 10000, { account: 'BancoEstado' }), mv('2026-11-02', 'Saldo', 50000, null, { account: 'BancoEstado' })];

  it('agrega un ajuste por la diferencia y reemplaza el anterior', () => {
    const p = planAdjustment(base(), 'BancoEstado', 150983, '2026-11-29');
    expect(p.amount).toBe(150983 - 40000);
    expect(p.add?.id).toBe('ajuste:BancoEstado:2026-11-29:150983');
    const withOld = [...base(), mv('2026-11-28', 'Ajuste', null, null, { account: 'BancoEstado', internal: 5, externalId: 'ajuste:BancoEstado:2026-11-28:40005' })];
    expect(planAdjustment(withOld, 'BancoEstado', 40000, '2026-11-29')).toMatchObject({ amount: 0, add: null, remove: [withOld[2].row] });
  });

  it('se achica si llega un movimiento de antes y se borra cuando la cartola cubre la fecha', () => {
    const adj = mv('2026-11-29', 'Ajuste', null, null, { account: 'BancoEstado', internal: 110983, externalId: 'ajuste:BancoEstado:2026-11-29:150983' });
    const late = mv('2026-11-25', 'Traspaso De:Banco de Chile', null, null, { account: 'BancoEstado', internal: 300000 });
    const list = [...base(), adj, late];
    expect(refreshAdjustments(list)).toEqual([{ kind: 'update', row: adj.row, amount: 150983 - 340000 }]);
    expect(refreshAdjustments(list, { BancoEstado: '2026-11-30' })).toEqual([{ kind: 'remove', row: adj.row }]);
    expect(refreshAdjustments(list, { BancoEstado: '2026-11-16' })).toHaveLength(1);
  });
});

describe('préstamos y compartidos', () => {
  const tags = (list: [string, Partial<Tag>][]) => new Map(list.map(([id, t]) => [id, { id, kind: 'Préstamo', person: '', mine: null, note: '', ...t } as Tag]));

  it('un préstamo no es gasto y lo que devuelve esa persona no es ingreso (hasta lo que debe)', () => {
    const lend = mv('2026-11-25', 'Traspaso A:Luna Barrientos', null, 200000, { externalId: 'tag:1' });
    const back1 = mv('2026-11-28', 'Traspaso De:Francisca Luna Barrientos Ri', 150000, null);
    const back2 = mv('2026-12-02', 'Traspaso De:Francisca Luna Barrientos Ri', 80000, null);
    const a = analyzePeople([lend, back1, back2], tags([['tag:1', { kind: 'Préstamo' }]]));
    expect(a.effective.get(lend.row)).toEqual({ out: 0, in: 0 });
    expect(a.effective.get(back1.row)).toEqual({ out: 0, in: 0 });
    // de los 80.000 solo 50.000 eran deuda: 30.000 sí son ingreso
    expect(a.effective.get(back2.row)).toEqual({ out: 0, in: 30000 });
    expect(a.people[0]).toMatchObject({ person: 'Luna Barrientos', lent: 200000, repaid: 200000, owed: 0 });
  });

  it('en un gasto compartido solo tu parte es gasto', () => {
    const dinner = mv('2026-11-20', 'Pago:lai Thai', null, 30000, { externalId: 'gm:1' });
    const a = analyzePeople([dinner], tags([['gm:1', { kind: 'Compartido', person: 'Luna', mine: 12000 }]]));
    expect(a.effective.get(dinner.row)).toEqual({ out: 12000, in: 0 });
    expect(a.people[0]).toMatchObject({ person: 'Luna', owed: 18000 });
  });

  it('la plata de alguien que no te debe nada sigue siendo ingreso', () => {
    const gift = mv('2026-11-20', 'Traspaso De:Jeimy Lillo', 30000, null);
    expect(analyzePeople([gift], new Map()).effective.size).toBe(0);
  });

  it('reconoce a la misma persona con el nombre completo o cortado', () => {
    expect(samePerson('Luna', 'Francisca Luna Barrientos Ri')).toBe(true);
    expect(samePerson('Luna Barrientos', 'Francisca Luna Barrientos Ri')).toBe(true);
    expect(samePerson('Luna', 'Jeimy Lillo')).toBe(false);
  });
});

describe('suscripciones, cobros dobles y comisiones', () => {
  const months = ['2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11'];

  it('encuentra lo que se cobra cada mes y avisa si subió', () => {
    const list = months.map((m, i) => mv(`${m}-26`, 'Pago:dl*disney Plus Burbank Us', null, i < 5 ? 13990 : 15990, { account: 'BancoEstado' }));
    const subs = findSubscriptions(list, '2026-11-29');
    expect(subs).toHaveLength(1);
    expect(subs[0]).toMatchObject({ amount: 15990, previous: 13990, change: 2000, months: 6, nextDate: '2026-12-26' });
  });

  it('no confunde el almacén de todos los días con una suscripción', () => {
    const list = months.flatMap((m) => [5, 12, 19].map((d) => mv(`${m}-${d}`, 'Pago:almacen Lo Quiere', null, 1300)));
    expect(findSubscriptions(list, '2026-11-29')).toHaveLength(0);
  });

  it('detecta un cobro doble', () => {
    const list = [mv('2026-10-19', 'Pago:tuu*comercialinfi', null, 6990), mv('2026-10-19', 'Pago:tuu*comercialinfi', null, 6990), mv('2026-10-19', 'Pago:metro Pasaje Qr', null, 895), mv('2026-10-19', 'Pago:metro Pasaje Qr', null, 895)];
    expect(findDoubleCharges(list, '2026-10-20')).toEqual([{ description: 'tuu*comercialinfi', amount: 6990, account: 'Banco de Chile', dates: ['2026-10-19', '2026-10-19'] }]);
  });

  it('suma las comisiones sin confundir nombres de personas', () => {
    const list = [
      mv('2026-11-02', 'Comision Tef Terceros A Otros Banco', null, 300),
      mv('2026-11-03', 'Comision Tef Terceros A Otros Banco', null, 300),
      mv('2026-11-26', 'Comision Admin. Mensual Plan Cuent', null, 3297),
      mv('2026-11-26', 'Traspaso A:Benjamin Ivan Jesus Leiva Mun', null, 2600),
    ];
    expect(commissions(list, '2026-11-29')).toMatchObject({ thisYear: 3897, count12: 3 });
  });

  it('la llave del comercio junta variantes del mismo cobro', () => {
    expect(merchantKey('Pago:dl*google Youtube Santiago Cl')).toBe(merchantKey('Pago:DL*GOOGLE YOUTUBE'));
  });
});

describe('/puedo', () => {
  it('dice cómo queda el diario o cuánto saldría del colchón', async () => {
    const { canAfford } = await import('../src/automation.js');
    const d = { today: '2026-11-29', budget: { available: 92027, free: 92027, daysLeft: 26, cushion: 200000 } } as never;
    expect(canAfford(d, [], 45000).text).toBe('Sí. Tu diario baja de $3.540 a $1.809 por los 26 días que quedan hasta el sueldo.');
    expect(canAfford(d, [], 150000).text).toContain('Solo si sacas $57.973 del colchón');
    expect(canAfford(d, [], 400000).text).toContain('No te alcanza');
  });
});

describe('presupuesto desde el sueldo', () => {
  it('cuenta solo desde el día de pago, sin traspasos tuyos ni ajustes, y reparte en los días que quedan', async () => {
    const { cycleBudget } = await import('../src/cycle.js');
    const list = [
      mv('2026-10-20', 'Pago:algo viejo', null, 999999), // antes del sueldo: no cuenta
      mv('2026-11-25', 'Pago:de Sueldos', 1000000, null),
      mv('2026-11-25', 'Traspaso A:Bastian Rojas', null, 300000), // a mi otra cuenta, sin emparejar todavía
      mv('2026-11-26', 'Traspaso A:Luna Barrientos', null, 200000),
      mv('2026-11-26', 'Pago:jumbo', null, 30000),
      mv('2026-11-27', 'Ajuste: falta la cartola', null, null, { internal: -50000, externalId: 'tramo:Banco de Chile:2026-11-01' }),
      mv('2026-11-28', 'Pago:uber', null, 10000),
    ];
    const c = cycleBudget({
      movements: list, people: null, from: '2026-11-25', today: '2026-11-29', daysLeft: 26, cushion: 200000, fixedPending: 50000, fallbackPace: 0,
      isAdjustment: (m) => /^(ajuste|tramo):/.test(m.externalId ?? ''),
    });
    expect(c).toMatchObject({ income: 1000000, spent: 240000, purchases: 40000, left: 760000, days: 5, available: 510000, free: 510000, perDay: 19615, pace: 8000 });
  });
});

describe('día de pago', () => {
  it('toma el último inicio de ciclo que ya pasó, no la fecha de hoy', async () => {
    const { lastPayday } = await import('../src/service.js');
    expect(lastPayday(['2026-09-25', '2026-10-23', '2026-11-25'], '2026-11-29')).toBe('2026-11-25');
    expect(lastPayday(['2026-11-25', '2026-12-25'], '2026-11-29')).toBe('2026-11-25');
    expect(lastPayday([], '2026-11-29')).toBeNull();
  });
});
