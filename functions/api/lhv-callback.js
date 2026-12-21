// LHV makseteade (Callback Notification URL: https://3d.kalvik.ee/api/lhv-callback).
// Teates on payment_reference ja order_reference; oleku küsime alati LHV API-st, teate sisu ei usalda.
import { lhvPayment, nrFromPayment, recordPayment } from '../_lhv.js';

async function handle(ctx, params) {
  const ref = String(params.get('payment_reference') || '').trim();
  if (!/^[A-Za-z0-9-]{8,80}$/.test(ref)) return new Response('bad ref', { status: 400 });
  try {
    const p = await lhvPayment(ctx.env, ref);
    const nr = nrFromPayment(p, params.get('order_reference'));
    if (!nr) { console.log('lhv-callback: tellimuse nr puudub', ref, p.order_reference); return new Response('ok'); }
    const rec = await recordPayment(ctx.env, ctx, nr, p);
    console.log('lhv-callback', nr, rec.state);
    return new Response('ok');
  } catch (e) {
    console.log('lhv-callback viga', String(e));
    return new Response('error', { status: 500 });   // LHV proovib hiljem uuesti
  }
}
export async function onRequestGet(ctx) { return handle(ctx, new URL(ctx.request.url).searchParams); }
export async function onRequestPost(ctx) {
  const u = new URL(ctx.request.url).searchParams;
  const t = (ctx.request.headers.get('content-type') || '').toLowerCase();
  let b = new URLSearchParams();
  try {
    if (t.includes('json')) { const j = await ctx.request.json(); b = new URLSearchParams(Object.entries(j).map(([k, v]) => [k, String(v)])); }
    else b = new URLSearchParams(await ctx.request.text());
  } catch (e) {}
  for (const [k, v] of u) if (!b.has(k)) b.set(k, v);
  return handle(ctx, b);
}
