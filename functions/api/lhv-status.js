// Tagasipöördumise lehe (/makse) jaoks: makse olek payment_reference järgi.
import { lhvPayment, nrFromPayment, recordPayment } from '../_lhv.js';
export async function onRequestGet(ctx) {
  const u = new URL(ctx.request.url);
  const ref = String(u.searchParams.get('payment_reference') || '').trim();
  const h = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' };
  if (!/^[A-Za-z0-9-]{8,80}$/.test(ref)) return new Response(JSON.stringify({ ok: false }), { status: 400, headers: h });
  try {
    const p = await lhvPayment(ctx.env, ref);
    const nr = nrFromPayment(p, u.searchParams.get('order_reference'));
    if (nr) await recordPayment(ctx.env, ctx, nr, p);
    return new Response(JSON.stringify({ ok: true, state: p.payment_state || '', nr, amount: p.standing_amount || p.initial_amount || null }), { headers: h });
  } catch (e) {
    return new Response(JSON.stringify({ ok: false, error: 'status' }), { status: 502, headers: h });
  }
}
