import { describe, expect, it } from 'vitest';
import { serialToIso } from '../src/format.js';
import { bancoEstadoDescription, parseBancoChileLines, parseBancoEstadoLines, type PdfLine } from '../src/pdf.js';

// líneas armadas igual que las entrega pdfjs (x, texto), con nombres inventados
const L = (y: number, ...items: [number, string][]): PdfLine => ({ page: 1, y, items: items.map(([x, s]) => ({ x, s })) });

const bancoEstado: PdfLine[] = [
  L(1124, [69, 'ESTADO DE MOVIMIENTOS']),
  L(1109, [69, 'CuentaRUT']),
  L(1064, [69, 'NOMBRE'], [436, 'FECHA DE EMISIÓN'], [617, 'DESDE'], [710, 'HASTA']),
  L(1052, [69, 'PEREZ SOTO ANA'], [436, '26/11/2026'], [617, '02/11/2026'], [710, '16/11/2026']),
  L(962, [69, 'Nº'], [84, 'CUENTA'], [221, 'MONEDA'], [343, 'SUCURSAL'], [645, 'SALDO ANTERIOR']),
  L(950, [69, '00000000'], [221, 'PESOS'], [343, 'CENTRAL'], [736, '144.313']),
  L(908, [204, 'DESCRIPCIÓN'], [363, 'SUC'], [410, 'CARGOS O GIROS'], [506, 'ABONOS O DEPOSITOS'], [629, 'FECHA'], [718, 'SALDO']),
  L(889, [69, '8089374'], [111, 'TEF A JUAN PEREZ SOTO'], [359, '001'], [460, '127.000'], [592, '0'], [619, '02/11/2026'], [751, '17.313']),
  L(851, [69, '7015170'], [111, 'TRANSFERENCIA DE MARIA GONZALEZ'], [359, '001'], [484, '0'], [572, '10.000'], [619, '02/11/2026'], [751, '27.313']),
  L(813, [69, '1166060'], [111, 'TEF DE BASTIAN POOL ROJAS LILLO'], [359, '001'], [484, '0'], [572, '20.000'], [619, '04/11/2026'], [751, '47.313']),
  L(718, [69, '8034053'], [111, 'PAGO AUTOMATICO PASAJE QR'], [359, '001'], [475, '795'], [592, '0'], [619, '05/11/2026'], [756, '46.518']),
  // descripción en su propia línea, un poco arriba de los montos
  L(437, [111, 'GIRO CAJERO AUTOMATICO 19:14 2026-1']),
  L(433, [69, '8068237'], [359, '001'], [464, '20.000'], [592, '0'], [619, '10/11/2026'], [751, '26.518']),
  L(376, [69, '8009740'], [111, 'PAGO GOOGLE PLAY YOUTU'], [359, '001'], [469, '5.500'], [592, '0'], [619, '16/11/2026'], [751, '21.018']),
];

const chile: PdfLine[] = [
  L(756, [494, 'Estado de Cuenta']),
  L(733, [472, 'CUENTA CORRIENTE']),
  L(595, [26, 'TELEFONO'], [125, ': 0'], [309, 'DESDE'], [374, ': 30/12/2026'], [454, 'HASTA'], [513, ': 30/01/2027']),
  L(581, [23, 'FECHA'], [80, 'DETALLE DE TRANSACCION'], [237, 'SUCURSAL'], [298, 'N° DOCTO'], [344, 'MONTO CHEQUES'], [419, 'MONTO DEPOSITOS'], [534, 'SALDO']),
  L(556, [28, '30/12'], [60, 'SALDO INICIAL'], [551, '100.000']),
  L(546, [28, '31/12'], [60, 'PAGO:FU KANG'], [227, 'CENTRAL'], [393, '34.400']),
  L(537, [28, '31/12'], [60, 'TRASPASO A:Bastian rojas'], [227, 'INTERNET'], [393, '10.000'], [551, '55.600']),
  L(527, [28, '05/01'], [60, 'PAGO:DE SUELDOS 0964650004'], [227, 'CENTRAL'], [470, '1.000.000'], [551, '1.055.600']),
  L(518, [28, '30/01'], [60, 'SALDO FINAL'], [551, '1.055.600']),
];

describe('cartola PDF de BancoEstado', () => {
  it('lee período, saldo anterior, movimientos y cuadra con el saldo de cada línea', () => {
    const r = parseBancoEstadoLines(bancoEstado)!;
    expect(r).toMatchObject({ account: 'BancoEstado', from: '2026-11-02', to: '2026-11-16', opening: 144313, closing: 21018 });
    expect(r.rows.map((x) => x.ref)).toEqual(['be:8089374', 'be:7015170', 'be:1166060', 'be:8034053', 'be:8068237', 'be:8009740']);
    expect(r.rows.map((x) => [serialToIso(x.serial), x.description, x.ingreso, x.egreso])).toEqual([
      ['2026-11-02', 'Traspaso A:Juan Perez Soto', null, 127000],
      ['2026-11-02', 'Traspaso De:Maria Gonzalez', 10000, null],
      ['2026-11-04', 'Traspaso De:Bastian Pool Rojas Lillo', 20000, null],
      ['2026-11-05', 'Pago:metro Pasaje Qr', null, 795],
      ['2026-11-10', 'Giro Cajero Automatico', null, 20000],
      ['2026-11-16', 'Pago:google Play Youtu', null, 5500],
    ]);
  });
  it('si un monto cae en la columna equivocada, el saldo no cuadra y no importa nada', () => {
    const broken = bancoEstado.map((l) => (l.y === 718 ? L(718, [69, '4'], [111, 'PAGO X'], [359, '001'], [484, '0'], [575, '795'], [619, '05/11/2026'], [756, '46.518']) : l));
    expect(() => parseBancoEstadoLines(broken)).toThrow('no cuadra');
  });
  it('no confunde otra cartola con una de BancoEstado', () => {
    expect(parseBancoEstadoLines(chile)).toBeNull();
  });
});

describe('cartola PDF del Banco de Chile', () => {
  it('lee el período, cruza el año nuevo y cuadra con el saldo final', () => {
    const r = parseBancoChileLines(chile)!;
    expect(r).toMatchObject({ account: 'Banco de Chile', from: '2026-12-30', to: '2027-01-30', opening: 100000, closing: 1055600 });
    expect(r.rows.map((x) => x.ref)).toEqual(['bch:2027-01-30:1', 'bch:2027-01-30:2', 'bch:2027-01-30:3']);
    expect(r.rows.map((x) => [serialToIso(x.serial), x.description, x.ingreso, x.egreso])).toEqual([
      ['2026-12-31', 'Pago:fu Kang', null, 34400],
      ['2026-12-31', 'Traspaso A:Bastian Rojas', null, 10000],
      ['2027-01-05', 'Pago:de Sueldos 0964650004', 1000000, null],
    ]);
  });
});

describe('descripciones de BancoEstado', () => {
  it('quedan como las de la planilla', () => {
    expect(bancoEstadoDescription('TEF A BETZABE MARIEL MAGANA MONSALV')).toBe('Traspaso A:Betzabe Mariel Magana Monsalv');
    expect(bancoEstadoDescription('GIRO CAJA VECINA 16:09')).toBe('Giro Caja Vecina');
    expect(bancoEstadoDescription('PAGO INTERLAN INTERNET')).toBe('Pago:interlan Internet');
    expect(bancoEstadoDescription('ENFERMEDADES GRAVES ( TLM METLIFE C')).toBe('Enfermedades Graves ( Tlm Metlife C');
  });
});
