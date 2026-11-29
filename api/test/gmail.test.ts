import { afterEach, describe, expect, it, vi } from 'vitest';
import { runGmail } from '../src/gmail.js';

afterEach(() => vi.unstubAllGlobals());

describe('órdenes al script de Gmail', () => {
  it('manda la acción con la clave y devuelve lo que responde el script', async () => {
    process.env.GMAIL_SCRIPT_URL = 'https://script.google.com/macros/s/x/exec';
    process.env.APP_API_KEY = 'clave';
    const fetch = vi.fn(async () => new Response(JSON.stringify({ ok: true, emails: { added: 3 } })));
    vi.stubGlobal('fetch', fetch);
    await expect(runGmail('revisar30')).resolves.toMatchObject({ emails: { added: 3 } });
    expect(JSON.parse((fetch.mock.calls[0] as unknown as [string, RequestInit])[1].body as string)).toEqual({ secret: 'clave', action: 'revisar30' });
  });
  it('explica qué pasa si el script no está publicado como aplicación web', async () => {
    process.env.GMAIL_SCRIPT_URL = 'https://script.google.com/macros/s/x/exec';
    vi.stubGlobal('fetch', vi.fn(async () => new Response('<html>Iniciar sesión</html>')));
    await expect(runGmail('estado')).rejects.toThrow('aplicación web');
  });
  it('pasa el error del script', async () => {
    process.env.GMAIL_SCRIPT_URL = 'https://script.google.com/macros/s/x/exec';
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ ok: false, error: 'Clave incorrecta.' }))));
    await expect(runGmail('estado')).rejects.toThrow('Clave incorrecta.');
  });
});
