import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { reconcile } from '../src/reconcile.js';

const email = (name: string) => JSON.parse(readFileSync(new URL(`./fixtures/emails/${name}.json`, import.meta.url), 'utf8'));

// planilla chica: un sueldo y una compra ya confirmados, más una compra anotada a mano
let rows: unknown[][] = [];
const base = () => [
  [46351, 'Pago:de Sueldos', 500000, '', 'Banco de Chile', '', 'Confirmado', ''],
  [46351, 'Pago:santa Isabel', '', 23660, 'Banco de Chile', '', 'Confirmado', ''],
  [46351, 'Pago:jumbo', '', 7640, 'Banco de Chile', '', 'Provisorio', ''], // 25/11, sin id: anotado a mano
];
const writes: { range: string; values: unknown[][] }[] = [];
const sent: string[] = [];

vi.mock('../src/sheets.js', () => ({
  HttpError: class HttpError extends Error { constructor(public status: number, m: string) { super(m); } },
  batchGet: vi.fn(async (ranges: string[]) =>
    ranges.map((r) => {
      if (r.startsWith("'Caja'!A8:H")) return rows;
      if (r === "'Caja'!A8:A") return rows.map((x) => [x[0]]);
      if (r.includes('G5:G15')) return [[46381], [46351], [25], [500000], [0], [250000], [10000], [70000], [10000], [0], [0]];
      if (r.includes('A30:K35')) return [[1, 46351, '']]; // ciclo en curso desde el 25/11
      return [];
    }),
  ),
  updateValues: vi.fn(async (range: string, values: unknown[][]) => {
    writes.push({ range, values });
    // simula que quedaron escritas, para que la siguiente lectura las vea
    const start = Number(range.match(/A(\d+):/)?.[1]);
    values.forEach((v, i) => (rows[start - 8 + i] = v));
  }),
  batchUpdateValues: vi.fn(async (data: { range: string; values: unknown[][] }[]) => { data.forEach((d) => writes.push(d)); }),
  batchUpdate: vi.fn(async () => {}),
  sheetIdOf: vi.fn(async () => 1),
  sheetInfo: vi.fn(async () => ({ sheetId: 1, rowCount: 5000 })),
  ensureRows: vi.fn(async () => ({ sheetId: 1, rowCount: 5000 })),
}));
vi.mock('../src/telegram.js', async (orig) => ({
  ...(await orig<typeof import('../src/telegram.js')>()),
  notify: vi.fn(async (t: string) => { sent.push(t); }),
  telegram: vi.fn(async (_m: string, p: { text: string }) => { sent.push(p.text); return { ok: true }; }),
}));

// la cartola de prueba: se reemplaza el lector para no depender de un PDF real
let statement: unknown = null;
vi.mock('../src/statement.js', () => ({ parseStatement: vi.fn(async () => statement) }));

const { ingestEmails, parseGasto, telegramUpdate } = await import('../src/automation.js');
const { importStatement } = await import('../src/service.js');

beforeEach(() => {
  rows = base();
  writes.length = 0;
  sent.length = 0;
  process.env.TELEGRAM_CHAT_ID = '42';
});

describe('ingesta de correos', () => {
  it('una compra que ya anotaste a mano no se duplica: solo se le pone el id', async () => {
    const r = await ingestEmails({ emails: [email('chile-cargo')] });
    expect(r).toMatchObject({ added: 0, linked: 1 });
    expect(writes).toEqual([{ range: "'Caja'!H10", values: [['gm:m-chile-cargo']] }]);
  });

  it('el mismo correo dos veces se anota una vez', async () => {
    const first = await ingestEmails({ emails: [email('bancoestado-giro'), email('bancoestado-giro')] });
    expect(first).toMatchObject({ added: 1, existing: 1 });
    const again = await ingestEmails({ emails: [email('bancoestado-giro')] });
    expect(again).toMatchObject({ added: 0, existing: 1 });
  });

  it('traspaso a mi BancoEstado: dos correos, un solo traspaso con sus dos patas', async () => {
    const r = await ingestEmails({ emails: [email('chile-transferencia-propia'), email('chile-aviso-propio')] });
    expect(r).toMatchObject({ added: 2, existing: 2 });
    const appended = writes.find((w) => w.range.startsWith("'Caja'!A11"))!;
    expect(appended.values).toEqual([
      [46350, 'Traspaso A:BancoEstado', '', '', 'Banco de Chile', -2900, 'Provisorio', 'TEFMBCO2611240729126739931840:out'],
      [46350, 'Traspaso De:Banco de Chile', '', '', 'BancoEstado', 2900, 'Provisorio', 'TEFMBCO2611240729126739931840:in'],
    ]);
  });

  it('avisa por Telegram lo nuevo y cuánto queda del día', async () => {
    vi.useFakeTimers({ now: new Date('2026-11-25T23:00:00Z'), toFake: ['Date'] });
    rows = base().slice(0, 2);
    await ingestEmails({ emails: [email('chile-cargo')] });
    vi.useRealTimers();
    expect(sent.join('\n')).toContain('Gastaste $7.640 en merpago*minimarke (Banco de Chile).');
    expect(sent.join('\n')).toContain('Hoy llevas $31.300 y tu diario era $20.000: te pasaste por $11.300.');
  });

  it('ignora los avisos que no son movimientos y avisa los que no sabe leer', async () => {
    const r = await ingestEmails({
      emails: [email('bancoestado-rechazo'), { id: 'z', from: 'enviodigital@bancochile.cl', subject: 'Cargo en Cuenta', date: '2026-11-25T00:00:00Z', body: '???' }],
    });
    expect(r).toMatchObject({ ignored: 1, unrecognized: 1, added: 0 });
    expect(sent[0]).toContain('No supe leer este correo');
  });
});

describe('conciliación con la cartola', () => {
  const sheet = [
    { row: 8, serial: 46351, signed: -23660, provisional: false },
    { row: 9, serial: 46349, signed: -7640, provisional: true }, // compra del sábado, el banco la asienta el lunes
    { row: 10, serial: 46350, signed: -2900, provisional: true },
  ];
  it('confirma provisorios aunque la fecha difiera unos días, y separa duplicados y nuevos', () => {
    const r = reconcile(
      [
        { serial: 46351, description: 'Pago:santa Isabel', ingreso: null, egreso: 23660 },
        { serial: 46351, description: 'Pago:merpago*minimarke', ingreso: null, egreso: 7640 },
        { serial: 46350, description: 'Traspaso A:Bastian Rojas', ingreso: null, egreso: 2900 },
        { serial: 46351, description: 'Pago:uber', ingreso: null, egreso: 3000 },
      ],
      sheet,
    );
    expect(r.duplicates.map((d) => d.description)).toEqual(['Pago:santa Isabel']);
    expect(r.confirmed.map((c) => [c.row, c.daysOff])).toEqual([[10, 0], [9, 2]]);
    expect(r.fresh.map((f) => f.description)).toEqual(['Pago:uber']);
  });
  it('no confirma si pasaron más de 3 días', () => {
    const r = reconcile([{ serial: 46360, description: 'x', ingreso: null, egreso: 7640 }], sheet);
    expect(r.confirmed).toHaveLength(0);
    expect(r.fresh).toHaveLength(1);
  });
});

describe('bot', () => {
  it('lee /gasto con monto, descripción y cuenta opcional', () => {
    expect(parseGasto(['4500', 'almuerzo'])).toEqual({ amount: 4500, name: 'almuerzo', account: 'Banco de Chile' });
    expect(parseGasto(['$12.990', 'pizza', 'con', 'luna', 'tenpo'])).toEqual({ amount: 12990, name: 'pizza con luna', account: 'Tenpo' });
    expect(parseGasto(['5k', 'feria', 'bancoestado'])).toEqual({ amount: 5000, name: 'feria', account: 'BancoEstado' });
    expect(parseGasto(['almuerzo'])).toBeNull();
  });
  it('/gasto anota en la planilla como provisorio', async () => {
    await telegramUpdate({ message: { chat: { id: 42 }, text: '/gasto 4500 almuerzo' } });
    const w = writes.find((x) => x.range.startsWith("'Caja'!A11"))!;
    expect(w.values[0]).toMatchObject([expect.any(Number), 'Pago:almuerzo', '', 4500, 'Banco de Chile', '', 'Provisorio', '']);
    expect(sent.at(-1)).toContain('Anotado: $4.500 en almuerzo');
  });
  it('a otros chats solo les dice su id', async () => {
    await telegramUpdate({ message: { chat: { id: 7 }, text: '/hoy' } });
    expect(sent).toEqual(['Este bot es privado. Tu chat id es 7.']);
    expect(writes).toHaveLength(0);
  });
});

describe('cartola de BancoEstado automática', () => {
  const be = (rows: [string, string, number | null, number | null][], opening = 144313, closing = 156513) => ({
    format: 'bancoestado-pdf',
    account: 'BancoEstado',
    emittedAt: '2026-11-26',
    from: '2026-11-02',
    to: '2026-11-16',
    opening,
    closing,
    rows: rows.map(([d, description, ingreso, egreso]) => ({ serial: Number(d), description, ingreso, egreso })),
  });

  it('reconoce la cuenta, pone el saldo inicial, empareja el traspaso del Chile y comprueba el saldo', async () => {
    // 04/11: traspaso del Chile a mi BancoEstado, que hasta ahora contaba como gasto
    rows = [...base(), [46330, 'Traspaso A:Bastian Rojas', '', 20000, 'Banco de Chile', '', 'Confirmado', '']];
    statement = be([
      ['46328', 'Giro Caja Vecina', null, 7800],
      ['46330', 'Traspaso De:Bastian Pool Rojas Lillo', 20000, null],
    ]);
    const r = await importStatement({ fileBase64: 'JVBERg==', account: 'Banco de Chile', commit: true, source: 'email' });
    expect(r).toMatchObject({ account: 'BancoEstado', accountDetected: true, added: 2, paired: 1, opening: { action: 'add', amount: 144313 } });
    expect(r.check).toEqual({ bank: 156513, sheet: 156513, ok: true });
    const appended = writes.find((w) => w.range.startsWith("'Caja'!A"))!;
    expect(appended.values[0]).toEqual([46328, 'Saldo inicial BancoEstado', '', '', 'BancoEstado', 144313, 'Confirmado', 'apertura:BancoEstado']);
    // las dos patas del traspaso pasan a "Entre mis cuentas"
    expect(writes.filter((w) => /'Caja'!C\d+:F/.test(w.range)).map((w) => w.values[0][3]).sort()).toEqual([-20000, 20000]);
    expect(sent.at(-1)).toContain('Importé la cartola de BancoEstado (02/11 al 16/11).');
    expect(sent.at(-1)).toContain('1 traspaso entre tus cuentas emparejado.');
    expect(sent.at(-1)).toContain('El saldo cuadra con el banco: $156.513.');
  });

  it('avisa si no cuadra y qué provisorios no aparecen en la cartola', async () => {
    rows = [...base(), [46333, 'Pago:dl*google Youtube', '', 3000, 'BancoEstado', '', 'Provisorio', 'gm:x']];
    statement = be([['46328', 'Giro Caja Vecina', null, 7800]], 144313, 136513);
    const r = await importStatement({ fileBase64: 'JVBERg==' });
    expect(r.check).toEqual({ bank: 136513, sheet: 133513, ok: false });
    expect(r.notInStatement).toEqual([{ date: '2026-11-07', description: 'Pago:dl*google Youtube', amount: 3000 }]);
    expect(writes).toHaveLength(0); // sin commit no escribe
  });
});

describe('cuenta de ahorro', () => {
  it('lo que va y viene de tu cuenta de ahorro no es gasto ni ingreso', async () => {
    rows = [
      ...base(),
      [46328, 'Transferencia Desde Mis Cuentas', 115000, '', 'BancoEstado', '', 'Confirmado', ''],
      [46329, 'Traspaso A:Mi Cuenta Ahorro 0000000000', '', 40000, 'BancoEstado', '', 'Confirmado', ''],
    ];
    const { pairTransfers } = await import('../src/service.js');
    const r = await pairTransfers();
    expect(r.savings).toBe(2);
    expect(writes).toEqual([
      { range: "'Caja'!C11:F11", values: [['', '', 'BancoEstado', 115000]] },
      { range: "'Caja'!C12:F12", values: [['', '', 'BancoEstado', -40000]] },
    ]);
  });
});

describe('rehacer una cuenta desde sus cartolas', () => {
  it('borra lo que vino de cartolas, deja lo del correo y suelta los traspasos emparejados', async () => {
    rows = [
      [46328, 'Saldo inicial BancoEstado', '', '', 'BancoEstado', 144313, 'Confirmado', 'apertura:BancoEstado'],
      [46330, 'Traspaso A:Bastian Rojas', '', '', 'Banco de Chile', -20000, 'Confirmado', ''],
      [46330, 'Traspaso De:Bastian Pool Rojas Lillo', '', '', 'BancoEstado', 20000, 'Confirmado', 'be:1166060'],
      [46331, 'Pago:uber', '', 5000, 'BancoEstado', '', 'Confirmado', ''],
      [46351, 'Pago:disney', '', 15990, 'BancoEstado', '', 'Provisorio', 'gm:abc'],
      [46351, 'Pago:de Sueldos', 500000, '', 'Banco de Chile', '', 'Confirmado', ''],
    ];
    const { rebuildAccount } = await import('../src/service.js');
    await expect(rebuildAccount({ account: 'BancoEstado' })).rejects.toThrow('confirm');
    const r = await rebuildAccount({ account: 'BancoEstado', confirm: true });
    expect(r).toEqual({ account: 'BancoEstado', removed: 3, reverted: 1 });
    expect(writes[0].range).toBe("'Caja'!A8:H13");
    expect(writes[0].values).toEqual([
      [46330, 'Traspaso A:Bastian Rojas', '', 20000, 'Banco de Chile', '', 'Confirmado', ''],
      [46351, 'Pago:disney', '', 15990, 'BancoEstado', '', 'Provisorio', 'gm:abc'],
      [46351, 'Pago:de Sueldos', 500000, '', 'Banco de Chile', '', 'Confirmado', ''],
      ['', '', '', '', '', '', '', ''],
      ['', '', '', '', '', '', '', ''],
      ['', '', '', '', '', '', '', ''],
    ]);
  });

  it('una línea de cartola con número de documento nunca se confunde con otra del mismo monto y día', async () => {
    rows = [
      ...base(),
      [46328, 'Traspaso De:Jeimy Lillo', 10000, '', 'BancoEstado', '', 'Confirmado', 'be:111'],
    ];
    statement = {
      format: 'bancoestado-pdf', account: 'BancoEstado', emittedAt: null, from: '2026-11-02', to: '2026-11-16', opening: 10000, closing: 20000,
      rows: [{ ref: 'be:222', serial: 46328, description: 'Traspaso De:Rojas Rebolledo', ingreso: 10000, egreso: null }],
    };
    const r = await importStatement({ fileBase64: 'JVBERg==' });
    expect(r.duplicates).toBe(0);
    expect(r.fresh).toHaveLength(1);
  });
});

describe('números de documento repetidos', () => {
  it('una transferencia y su comisión comparten número: si falta una, se agrega solo esa', async () => {
    rows = [...base(), [46328, 'Traspaso A:Juan', '', 1000, 'BancoEstado', '', 'Confirmado', 'be:8019361']];
    statement = {
      format: 'bancoestado-pdf', account: 'BancoEstado', emittedAt: null, from: '2026-11-02', to: '2026-11-16', opening: 1300, closing: 0,
      rows: [
        { ref: 'be:8019361', serial: 46328, description: 'Traspaso A:Juan', ingreso: null, egreso: 1000 },
        { ref: 'be:8019361', serial: 46328, description: 'Comision Tef Terceros A Otros Banco', ingreso: null, egreso: 300 },
      ],
    };
    const r = await importStatement({ fileBase64: 'JVBERg==' });
    expect(r.duplicates).toBe(1);
    expect(r.fresh.map((f) => f.description)).toEqual(['Comision Tef Terceros A Otros Banco']);
  });
});
