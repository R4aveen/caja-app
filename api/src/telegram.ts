// Mensajes por Telegram. Si faltan TELEGRAM_BOT_TOKEN o TELEGRAM_CHAT_ID, no se manda nada.

const API = 'https://api.telegram.org';

export const telegramReady = () => !!process.env.TELEGRAM_BOT_TOKEN && !!process.env.TELEGRAM_CHAT_ID;

export async function telegram(method: string, payload: Record<string, unknown>) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) return null;
  const res = await fetch(`${API}/bot${token}/${method}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = (await res.json().catch(() => ({}))) as { ok?: boolean; description?: string };
  if (!data.ok) console.error(`Telegram ${method}: ${data.description ?? res.status}`);
  return data;
}

export async function notify(text: string) {
  if (!telegramReady()) return;
  await telegram('sendMessage', { chat_id: process.env.TELEGRAM_CHAT_ID, text, disable_web_page_preview: true });
}

export const clp = (n: number) => `${n < 0 ? '-' : ''}$${Math.round(Math.abs(n)).toLocaleString('es-CL')}`;
