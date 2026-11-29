import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { isOwnName, parseBankEmail, type BankEmail } from '../src/email.js';

const load = (name: string): BankEmail => JSON.parse(readFileSync(new URL(`./fixtures/emails/${name}.json`, import.meta.url), 'utf8'));
const mov = (name: string) => {
  const r = parseBankEmail(load(name));
  if (r.kind !== 'movement') throw new Error(`${name}: ${r.kind} ${r.reason}`);
  return r.movement;
};

describe('correos del Banco de Chile', () => {
  it('cargo en cuenta: compra con débito, con la misma descripción que la cartola', () => {
    expect(mov('chile-cargo')).toMatchObject({
      account: 'Banco de Chile',
      date: '2026-11-25',
      time: '19:34',
      description: 'Pago:merpago*minimarke',
      amount: 7640,
      direction: 'egreso',
      transfer: null,
    });
  });
  it('transferencia a otra persona', () => {
    expect(mov('chile-transferencia-terceros')).toMatchObject({
      date: '2026-11-17',
      time: '07:44',
      description: 'Traspaso A:Ana Perez',
      amount: 20000,
      opId: 'TEFMBCO2611170744126634917950',
      transfer: null,
    });
  });
  it('transferencia a mi propia cuenta en BancoEstado: queda como traspaso entre mis cuentas', () => {
    expect(mov('chile-transferencia-propia')).toMatchObject({
      account: 'Banco de Chile',
      amount: 2900,
      description: 'Traspaso A:BancoEstado',
      transfer: { from: 'Banco de Chile', to: 'BancoEstado' },
      opId: 'TEFMBCO2611240729126739931840',
    });
  });
  it('el aviso de llegada del mismo traspaso trae el mismo número de operación', () => {
    const out = mov('chile-transferencia-propia');
    const arrival = mov('chile-aviso-propio');
    expect(arrival).toMatchObject({ account: 'BancoEstado', direction: 'ingreso', amount: 2900, transfer: { from: 'Banco de Chile', to: 'BancoEstado' } });
    expect(arrival.opId).toBe(out.opId);
  });
});

describe('correos de BancoEstado', () => {
  it('compra con débito', () => {
    expect(mov('bancoestado-compra')).toMatchObject({ account: 'BancoEstado', date: '2026-11-12', time: '15:38', description: 'Pago:dl*google Youtube Santiago Cl', amount: 50 });
  });
  it('compra internacional (suscripciones)', () => {
    expect(mov('bancoestado-internacional')).toMatchObject({ date: '2026-11-26', description: 'Pago:disney Plus Burbank Us', amount: 15990 });
  });
  it('pasaje QR usa la fecha de Chile del correo y cae en transporte', () => {
    expect(mov('bancoestado-pasaje')).toMatchObject({ date: '2026-11-28', time: '03:58', description: 'Pago:metro Pasaje Qr', amount: 1550 });
  });
  it('giro en cajero', () => {
    expect(mov('bancoestado-giro')).toMatchObject({ date: '2026-11-09', description: 'Giro Cajero Bancoestado', amount: 20000, direction: 'egreso' });
  });
  it('transferencia recibida', () => {
    expect(mov('bancoestado-recibido')).toMatchObject({ date: '2026-11-24', time: '13:13', description: 'Traspaso De:Maria Gonzalez Soto', amount: 5000, direction: 'ingreso', opId: 'BE8048250' });
  });
  it('ignora pagos rechazados y pasajes que no se cobraron', () => {
    expect(parseBankEmail(load('bancoestado-rechazo')).kind).toBe('ignored');
    expect(parseBankEmail(load('bancoestado-pasaje-fallido')).kind).toBe('ignored');
  });
  it('avisa cuando no conoce un correo del banco', () => {
    expect(parseBankEmail({ id: 'x', from: 'enviodigital@bancochile.cl', subject: 'Cargo en Cuenta', date: '2026-11-25T00:00:00Z', body: 'otro formato' }).kind).toBe('unrecognized');
  });
});

describe('mis nombres', () => {
  it('reconoce variantes de tu nombre y no a otras personas', () => {
    expect(isOwnName('Bastian Pool Rojas', ['bastian rojas'])).toBe(true);
    expect(isOwnName('BASTIAN POOL ROJAS LILLO', ['bastian rojas'])).toBe(true);
    expect(isOwnName('Bastián rojas', ['bastian rojas'])).toBe(true);
    expect(isOwnName('Ana Perez', ['bastian rojas'])).toBe(false);
    expect(isOwnName('Bastian Diaz', ['bastian rojas'])).toBe(false);
  });
});

describe('correos en HTML', () => {
  it('lee la transferencia del Chile aunque llegue como tablas HTML', async () => {
    const { htmlToText } = await import('../src/email.js');
    const html = `<html><head><style>td{color:red}</style></head><body><table>
      <tr><td><b>Destino</b></td></tr>
      <tr><td>Nombre y Apellido</td><td>Ana P&eacute;rez</td></tr>
      <tr><td>Banco</td><td>Banco&nbsp;Estado</td></tr>
      <tr><td>Monto</td><td>$20.000</td></tr>
      <tr><td>Fecha y Hora: martes 17 de noviembre de 2026 07:44 Transacci&oacute;n TEFMBCO1</td></tr>
    </table></body></html>`;
    const r = parseBankEmail({ id: 'h', from: 'serviciodetransferencias@bancochile.cl', subject: 'Transferencia a Terceros', date: '2026-11-17T10:44:00Z', body: htmlToText(html) });
    expect(r).toMatchObject({ kind: 'movement', movement: { description: 'Traspaso A:Ana Pérez', amount: 20000, opId: 'TEFMBCO1', date: '2026-11-17' } });
  });
});
