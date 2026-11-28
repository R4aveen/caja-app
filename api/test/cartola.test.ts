import { readFileSync, existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseCartola, splitNew } from '../src/cartola.js';
import { buildDescription, categorize, isoToSerial, normalizeDescription, serialToIso } from '../src/format.js';

const SEP = process.env.CARTOLA_SEP;
const OCT = process.env.CARTOLA_OCT;

describe('format', () => {
  it('normaliza descripciones como en la planilla', () => {
    expect(normalizeDescription('PAGO:MERPAGO*PEDRORAMO')).toBe('Pago:merpago*pedroramo');
    expect(normalizeDescription('TRASPASO A:Bastian rojas')).toBe('Traspaso A:Bastian Rojas');
    expect(normalizeDescription('PAGO:DE SUELDOS 0964650004')).toBe('Pago:de Sueldos 0964650004');
    expect(buildDescription('traspaso_a', 'luna barrientos')).toBe('Traspaso A:Luna Barrientos');
    expect(buildDescription('pago', 'Jumbo Puente Alto')).toBe('Pago:jumbo Puente Alto');
  });
  it('convierte fechas a número de serie de Sheets', () => {
    expect(isoToSerial('2026-11-02')).toBe(46328);
    expect(serialToIso(46290)).toBe('2026-09-25');
  });
  it('categoriza con la primera regla que calza', () => {
    const rules = [
      { name: 'Traspasos a Bastián Rojas', pattern: '^traspaso a:bastian' },
      { name: 'Otros traspasos', pattern: '^traspaso a:' },
      { name: 'Transporte', pattern: 'metro |uber' },
    ];
    expect(categorize('Traspaso A:Bastian Rojas', false, rules)).toBe('Traspasos a Bastián Rojas');
    expect(categorize('Traspaso A:Gael Villa', false, rules)).toBe('Otros traspasos');
    expect(categorize('Pago:metro Sotero Del', false, rules)).toBe('Transporte');
    expect(categorize('Pago:vendetta', false, rules)).toBe('Otros pagos');
    expect(categorize('Pago:de Sueldos', true, rules)).toBe('Ingresos');
  });
});

describe.runIf(SEP && OCT && existsSync(SEP!) && existsSync(OCT!))('cartolas reales', () => {
  it('lee septiembre y octubre y cuadra con el saldo del banco', () => {
    const sep = parseCartola(readFileSync(SEP!));
    const oct = parseCartola(readFileSync(OCT!));
    expect(sep.emittedAt).toBe('2026-09-30');
    expect(sep.rows).toHaveLength(15);
    expect(oct.rows).toHaveLength(60);
    const net = (rows: typeof sep.rows) => rows.reduce((s, r) => s + (r.ingreso ?? 0) - (r.egreso ?? 0), 0);
    expect(net(sep.rows)).toBe(569505);
    expect(net(sep.rows) + net(oct.rows)).toBe(716057);
  });
  it('no duplica lo que ya está y respeta repetidos del mismo día', () => {
    const oct = parseCartola(readFileSync(OCT!));
    const tuu = oct.rows.filter((r) => r.egreso === 6990 && r.serial === isoToSerial('2026-10-19'));
    expect(tuu).toHaveLength(2);
    const { fresh, duplicates } = splitNew(oct.rows, [tuu[0]]);
    expect(duplicates).toHaveLength(1);
    expect(fresh).toHaveLength(59);
  });
});
