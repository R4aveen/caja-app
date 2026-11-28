import { describe, expect, it } from 'vitest';
import { findPairs, type PairCandidate } from '../src/pairing.js';
import { parseGeneric } from '../src/statement.js';
import * as XLSX from 'xlsx';

const row = (row: number, serial: number, description: string, account: string, ingreso: number | null, egreso: number | null): PairCandidate => ({
  row, serial, description, account, ingreso, egreso, internal: null,
});

describe('emparejar traspasos entre mis cuentas', () => {
  const names = ['bastian rojas'];
  it('empareja salida y entrada del mismo monto, mismo día, cuentas distintas', () => {
    const pairs = findPairs([
      row(1, 100, 'Traspaso A:Bastian Rojas', 'Banco de Chile', null, 300000),
      row(2, 100, 'Transferencia recibida', 'BancoEstado', 300000, null),
    ], names);
    expect(pairs).toHaveLength(1);
    expect(pairs[0]).toMatchObject({ amount: 300000, out: { row: 1 }, in: { row: 2 } });
  });
  it('acepta un día de diferencia, pero no dos', () => {
    expect(findPairs([row(1, 100, 'Traspaso A:Bastian Rojas', 'Banco de Chile', null, 5000), row(2, 101, 'Abono', 'Tenpo', 5000, null)], names)).toHaveLength(1);
    expect(findPairs([row(1, 100, 'Traspaso A:Bastian Rojas', 'Banco de Chile', null, 5000), row(2, 102, 'Abono', 'Tenpo', 5000, null)], names)).toHaveLength(0);
  });
  it('nunca empareja un traspaso a otra persona', () => {
    expect(findPairs([row(1, 100, 'Traspaso A:Luna Barrientos', 'Banco de Chile', null, 20000), row(2, 100, 'Transferencia recibida', 'Tenpo', 20000, null)], names)).toHaveLength(0);
  });
  it('no empareja dentro de la misma cuenta ni montos distintos', () => {
    expect(findPairs([row(1, 100, 'Traspaso A:Bastian Rojas', 'Banco de Chile', null, 20000), row(2, 100, 'Traspaso De:Bastian Rojas', 'Banco de Chile', 20000, null)], names)).toHaveLength(0);
    expect(findPairs([row(1, 100, 'Traspaso A:Bastian Rojas', 'Banco de Chile', null, 20000), row(2, 100, 'Transferencia', 'Tenpo', 19999, null)], names)).toHaveLength(0);
  });
  it('con dos traspasos iguales el mismo día, cada entrada se usa una sola vez', () => {
    const pairs = findPairs([
      row(1, 100, 'Traspaso A:Bastian Rojas', 'Banco de Chile', null, 100000),
      row(2, 100, 'Traspaso A:Bastian Rojas', 'Banco de Chile', null, 100000),
      row(3, 100, 'Transferencia recibida', 'BancoEstado', 100000, null),
    ], names);
    expect(pairs).toHaveLength(1);
  });
});

describe('lector genérico de cartolas', () => {
  const book = (aoa: unknown[][], type: 'xlsx' | 'csv' = 'xlsx') => {
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), 'Hoja1');
    return Buffer.from(XLSX.write(wb, { type: 'base64', bookType: type }), 'base64');
  };
  it('lee columnas separadas de cargos y abonos con montos en texto chileno', () => {
    const r = parseGeneric(book([
      ['CuentaRUT'],
      [],
      ['Fecha', 'N° Operación', 'Descripción', 'Cargos', 'Abonos', 'Saldo'],
      ['02/11/2026', '123', 'COMPRA LIDER', '$ 12.990', '', '$ 50.000'],
      ['03/11/2026', '124', 'TRANSFERENCIA DE BASTIAN ROJAS', '', '$ 100.000', '$ 150.000'],
    ]));
    expect(r.rows).toEqual([
      { serial: 46328, description: 'Compra Lider', ingreso: null, egreso: 12990 },
      { serial: 46329, description: 'Transferencia De Bastian Rojas', ingreso: 100000, egreso: null },
    ]);
  });
  it('lee una sola columna de monto con signo, también en CSV', () => {
    const r = parseGeneric(book([['Fecha', 'Detalle', 'Monto'], ['2026-11-05', 'Pago Spotify', '-6.500'], ['2026-11-06', 'Recarga', '20000']], 'csv'));
    expect(r.rows.map((x) => [x.egreso, x.ingreso])).toEqual([[6500, null], [null, 20000]]);
  });
  it('explica qué falta si no reconoce el archivo', () => {
    expect(() => parseGeneric(book([['hola'], ['mundo']]))).toThrow('Fecha, Descripción');
  });
});
