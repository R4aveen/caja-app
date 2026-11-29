import * as XLSX from 'xlsx';
import { describe, expect, it } from 'vitest';
import { serialToIso } from '../src/format.js';
import { parseGeneric, parseStatement } from '../src/statement.js';

const rows = (r: { rows: { serial: number; description: string; ingreso: number | null; egreso: number | null }[] }) =>
  r.rows.map((x) => [serialToIso(x.serial), x.description, x.ingreso, x.egreso]);

const csv = (text: string) => Buffer.from(text, 'utf8');

describe('archivos CSV y Excel de distintos bancos', () => {
  it('CSV con punto y coma, montos chilenos con $ y una sola columna de monto', () => {
    const r = parseGeneric(csv('Fecha;Descripción;Monto\n03-11-2026;Spotify;-$4.590\n05/11/2026;Transferencia de Ana;$ 15.000\n'));
    expect(rows(r)).toEqual([
      ['2026-11-03', 'Spotify', null, 4590],
      ['2026-11-05', 'Transferencia De Ana', 15000, null],
    ]);
  });

  it('CSV con coma, columnas de cargo y abono y miles con punto', () => {
    const r = parseGeneric(csv('Fecha,Detalle,Cargos,Abonos\n2026-11-03,Compra Lider,"12.990",\n2026-11-04,Abono,,"1.500"\n'));
    expect(rows(r)).toEqual([
      ['2026-11-03', 'Compra Lider', null, 12990],
      ['2026-11-04', 'Abono', 1500, null],
    ]);
  });

  it('montos negativos entre paréntesis y "6.500" no se lee como 6,5', () => {
    const r = parseGeneric(csv('Fecha;Glosa;Monto\n01/11/2026;Uber;(6.500)\n02/11/2026;Devolución;6.500\n'));
    expect(rows(r)).toEqual([
      ['2026-11-01', 'Uber', null, 6500],
      ['2026-11-02', 'Devolución', 6500, null],
    ]);
  });

  it('Excel con fechas como fecha de Excel y el nombre del banco arriba', () => {
    const ws = XLSX.utils.aoa_to_sheet([['Movimientos Tenpo'], [], ['Fecha', 'Descripción', 'Cargo', 'Abono'], [46329, 'Netflix', 7990, null], [46330, 'Carga', null, 20000]]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Hoja1');
    const r = parseGeneric(XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }));
    expect(r.account).toBe('Tenpo');
    expect(rows(r)).toEqual([
      ['2026-11-03', 'Netflix', null, 7990],
      ['2026-11-04', 'Carga', 20000, null],
    ]);
  });

  it('se salta las filas de saldo y las vacías', () => {
    const r = parseGeneric(csv('Fecha;Descripción;Monto\n01/11/2026;Saldo anterior;50.000\n\n02/11/2026;Café;-2.500\n'));
    expect(rows(r)).toEqual([['2026-11-02', 'Café', null, 2500]]);
  });

  it('CSV en Latin-1 (Excel de Windows) también lee bien los tildes', () => {
    const r = parseGeneric(Buffer.from('Fecha;Descripción;Monto\n02/11/2026;Café;-2.500\n', 'latin1'));
    expect(rows(r)).toEqual([['2026-11-02', 'Café', null, 2500]]);
  });

  it('un archivo que no es cartola da un error que se entiende', async () => {
    await expect(parseStatement(csv('nombre,edad\nana,30\n'))).rejects.toThrow('No reconocí el formato');
  });

  it('un PDF que no es cartola tampoco se importa', async () => {
    await expect(parseStatement(Buffer.from('%PDF-1.4\n%nada\n'))).rejects.toThrow();
  });
});
