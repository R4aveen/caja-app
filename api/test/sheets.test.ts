import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('google-auth-library', () => ({ GoogleAuth: class { getAccessToken = async () => 'token'; } }));

afterEach(() => vi.unstubAllGlobals());

describe('límite de lecturas de Google Sheets', () => {
  it('espera y reintenta cuando Google responde 429', async () => {
    process.env.GOOGLE_SERVICE_ACCOUNT_B64 = Buffer.from('{}').toString('base64');
    process.env.SPREADSHEET_ID = 'x';
    const sheets = await import('../src/sheets.js');
    sheets.RETRY_WAITS.splice(0, sheets.RETRY_WAITS.length, 1, 1, 1);
    let calls = 0;
    vi.stubGlobal('fetch', vi.fn(async () => (++calls < 3 ? new Response('quota', { status: 429 }) : Response.json({ valueRanges: [{ values: [[1]] }] }))));
    await expect(sheets.batchGet(["'Caja'!A8:A"])).resolves.toEqual([[[1]]]);
    expect(calls).toBe(3);
  });
  it('si sigue limitado, explica que hay que esperar', async () => {
    const sheets = await import('../src/sheets.js');
    vi.stubGlobal('fetch', vi.fn(async () => new Response('quota', { status: 429 })));
    await expect(sheets.batchGet(["'Caja'!A8:A"])).rejects.toThrow('60 por minuto');
  });
});
