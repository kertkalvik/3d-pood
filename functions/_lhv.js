// LHV makse oleku kontroll ja tellimuse märkimine makstuks.
// Keskkonnamuutujad: LHV_API_USERNAME (portaal → Üldised seaded), LHV_API_SECRET (salajane), valikuline LHV_API_BASE.
export async function lhvPayment(env, ref) {
  const user = (env.LHV_API_USERNAME || '').trim(), secret = (env.LHV_API_SECRET || '').trim();
  if (!user || !secret) throw new Error('LHV_API_USERNAME või LHV_API_SECRET puudub');
  const base = (env.LHV_API_BASE || 'https://payment.lhv.ee/api/v4').replace(/\/$/, '');
  const r = await fetch(`${base}/payments/${encodeURIComponent(ref)}?api_username=${encodeURIComponent(user)}`, {
    headers: { Authorization: 'Basic ' + btoa(user + ':' + secret), Accept: 'application/json' }
  });
  if (!r.ok) throw new Error('LHV API ' + r.status);
  return r.json();
}
export const NR_RE = /^T\d{6}-[A-Z0-9]{3,6}$/;
// leia tellimuse number makse andmetest (order_reference või invoice_number)
export function nrFromPayment(p, fallback) {
  for (const v of [p && p.order_reference, p && p.invoice_number, fallback]) {
    const s = String(v || '').trim().toUpperCase();
    if (NR_RE.test(s)) return s;
  }
  return '';
}
// salvesta makse olek KV-sse ja teavita Sheetsi (üks kord iga oleku kohta)
export async function recordPayment(env, ctx, nr, p) {
  const state = String(p.payment_state || '');
  const key = 'pay:' + nr;
  const prev = env.ORDERS ? await env.ORDERS.get(key, 'json') : null;
  if (prev && prev.state === state) return { nr, state, duplicate: true };
  if (prev && prev.state === 'settled') return { nr, state: 'settled', duplicate: true };
  const rec = { nr, state, ref: p.payment_reference || '', amount: Number(p.standing_amount || p.initial_amount || 0), method: p.payment_method || '', at: new Date().toISOString() };
  if (env.ORDERS) await env.ORDERS.put(key, JSON.stringify(rec));
  const url = (env.SHEETS_WEBHOOK_URL || '').trim();
  if (url && ['settled', 'failed', 'abandoned', 'voided', 'refunded'].includes(state)) {
    const send = fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type: 'payment', ...rec }) }).catch(() => {});
    if (ctx && ctx.waitUntil) ctx.waitUntil(send); else await send;
  }
  return rec;
}
