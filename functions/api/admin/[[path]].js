// Admin API: sisselogimine e-posti koodiga (kood saadetakse Google Apps Scripti kaudu aadressile kert@kalvik.ee),
// sessioon KV-s, hindade / peitmise / sooduskoodide salvestamine KV-sse.
import { OV_KEY, getOv, sha256hex, json, getStats, addStats } from '../../_ov.js';

const SESSION_DAYS = 30;
const cookieName = 'adm';

function getCookie(req, name) {
  const m = (req.headers.get('cookie') || '').match(new RegExp('(?:^|;\\s*)' + name + '=([^;]+)'));
  return m ? m[1] : '';
}
function randHex(n) { const a = new Uint8Array(n); crypto.getRandomValues(a); return [...a].map((x) => x.toString(16).padStart(2, '0')).join(''); }
function sameOrigin(req) {
  const o = req.headers.get('origin'); if (!o) return true;
  try { return new URL(o).host === new URL(req.url).host; } catch (e) { return false; }
}
async function authed(req, env) {
  const sid = getCookie(req, cookieName);
  if (!/^[0-9a-f]{64}$/.test(sid)) return false;
  return !!(await env.ORDERS.get('adm:sess:' + sid));
}

export async function onRequest(ctx) {
  const { request, env, params } = ctx;
  const path = (params.path || []).join('/');
  const method = request.method;
  if (!env.ORDERS) return json({ ok: false, error: 'KV puudub' }, 500);
  if (method !== 'GET' && !sameOrigin(request)) return json({ ok: false, error: 'origin' }, 403);

  // 1) koodi küsimine
  if (path === 'request-code' && method === 'POST') {
    if (await env.ORDERS.get('adm:rl')) return json({ ok: false, error: 'Oota minut ja proovi uuesti.' }, 429);
    const code = String(100000 + (crypto.getRandomValues(new Uint32Array(1))[0] % 900000));
    await env.ORDERS.put('adm:code', JSON.stringify({ code, tries: 0 }), { expirationTtl: 600 });
    await env.ORDERS.put('adm:rl', '1', { expirationTtl: 60 });
    const url = (env.SHEETS_WEBHOOK_URL || '').trim();
    if (!url) return json({ ok: false, error: 'E-posti saatmine pole seadistatud' }, 500);
    try {
      const r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type: 'admincode', code }), redirect: 'follow' });
      const t = await r.text();
      if (!/"ok":\s*true/.test(t)) { console.log('admincode vastus', t.slice(0, 200)); return json({ ok: false, error: 'Koodi saatmine ebaõnnestus' }, 502); }
    } catch (e) { return json({ ok: false, error: 'Koodi saatmine ebaõnnestus' }, 502); }
    return json({ ok: true });
  }

  // 2) koodi kontroll → sessioon
  if (path === 'verify' && method === 'POST') {
    let body = {}; try { body = await request.json(); } catch (e) {}
    const rec = await env.ORDERS.get('adm:code', 'json');
    if (!rec) return json({ ok: false, error: 'Kood on aegunud. Küsi uus kood.' }, 400);
    if (rec.tries >= 5) { await env.ORDERS.delete('adm:code'); return json({ ok: false, error: 'Liiga palju katseid. Küsi uus kood.' }, 400); }
    if (String(body.code || '').trim() !== rec.code) {
      rec.tries += 1; await env.ORDERS.put('adm:code', JSON.stringify(rec), { expirationTtl: 600 });
      return json({ ok: false, error: 'Vale kood.' }, 400);
    }
    await env.ORDERS.delete('adm:code');
    const sid = randHex(32);
    await env.ORDERS.put('adm:sess:' + sid, '1', { expirationTtl: SESSION_DAYS * 86400 });
    return json({ ok: true }, 200, { 'set-cookie': `${cookieName}=${sid}; Path=/; Max-Age=${SESSION_DAYS * 86400}; HttpOnly; Secure; SameSite=Strict` });
  }

  if (path === 'logout' && method === 'POST') {
    const sid = getCookie(request, cookieName);
    if (/^[0-9a-f]{64}$/.test(sid)) await env.ORDERS.delete('adm:sess:' + sid);
    return json({ ok: true }, 200, { 'set-cookie': `${cookieName}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Strict` });
  }

  // kõik järgnev nõuab sisselogimist
  if (!(await authed(request, env))) return json({ ok: false, error: 'login' }, 401);

  if (path === 'state' && method === 'GET') {
    const ov = await getOv(env);
    let products = [];
    try { products = await (await env.ASSETS.fetch(new URL('/products.json', request.url))).json(); } catch (e) {}
    return json({ ok: true, products, ov, stats: await getStats(env) });
  }

  if (path === 'state' && method === 'POST') {
    let b = {}; try { b = await request.json(); } catch (e) { return json({ ok: false, error: 'Vigane päring' }, 400); }
    const prices = {};
    for (const [k, v] of Object.entries(b.prices || {})) {
      const n = Math.round(Number(String(v).replace(',', '.')) * 100) / 100;
      if (k && isFinite(n) && n > 0 && n < 10000) prices[String(k).slice(0, 200)] = n;
    }
    const hidden = (Array.isArray(b.hidden) ? b.hidden : []).map((x) => String(x).slice(0, 200)).slice(0, 500);
    let codes = null;
    if (Array.isArray(b.codes)) {
      codes = [];
      for (const c of b.codes.slice(0, 20)) {
        const code = String(c.code || '').toUpperCase().replace(/\s+/g, '').slice(0, 40);
        const v = Math.round(Number(c.pct));
        if (!code || !(v > 0 && v < 100)) continue;
        const until = /^\d{4}-\d{2}-\d{2}$/.test(c.until || '') ? c.until : '';
        const entry = { code, pct: v, until, bar: String(c.bar || '').slice(0, 160), active: !!c.active };
        codes.push(entry);
      }
    }
    const ov = { prices, hidden, codes: codes ? await toCfgCodes(codes) : null, codesAdmin: codes, updated: new Date().toISOString() };
    await env.ORDERS.put(OV_KEY, JSON.stringify(ov));
    return json({ ok: true, ov });
  }

  // kohapealne müük (3d.kalvik.ee/ost)
  if (path === 'sale' && method === 'POST') {
    let b = {}; try { b = await request.json(); } catch (e) { return json({ ok: false, error: 'Vigane päring' }, 400); }
    const items = (Array.isArray(b.items) ? b.items : []).slice(0, 50).map((x) => ({
      name: String(x.name || '').slice(0, 200), qty: Math.max(1, Math.min(99, Math.round(Number(x.qty) || 1))),
      price: Math.round(Number(x.price) * 100) / 100, color: String(x.color || '').slice(0, 60),
    })).filter((x) => x.name && isFinite(x.price) && x.price >= 0);
    if (!items.length) return json({ ok: false, error: 'Ostukorv on tühi' }, 400);
    const total = Math.round(items.reduce((a, x) => a + x.qty * x.price, 0) * 100) / 100;
    const paid = Math.round(Number(String(b.paid || '').replace(',', '.')) * 100) / 100;
    const payMethod = ['sularaha', 'kaart', 'ülekanne'].includes(b.payMethod) ? b.payMethod : 'sularaha';
    const change = payMethod === 'sularaha' && isFinite(paid) && paid >= total ? Math.round((paid - total) * 100) / 100 : 0;
    const now = new Date();
    const ymd = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Tallinn', year: '2-digit', month: '2-digit', day: '2-digit' }).format(now).replace(/-/g, '');
    const nr = 'K' + ymd + '-' + randHex(2).toUpperCase().slice(0, 3);
    const sale = { type: 'sale', nr, date: now.toISOString(), items, total, subtotal: total, discount: 0, shipping: 0,
      paid: payMethod === 'sularaha' ? paid : total, change, payMethod, name: String(b.name || '').slice(0, 100), note: String(b.note || '').slice(0, 300),
      method: 'Kohapeal müük', email: '' };
    await env.ORDERS.put('sale:' + sale.date + ':' + nr, JSON.stringify(sale), { metadata: { nr, total, paid: sale.paid, change, payMethod, n: items.reduce((a, x) => a + x.qty, 0), s: items.map((x) => x.qty + '× ' + x.name).join(', ').slice(0, 300) } });
    try { await addStats(env, items); } catch (e) { console.log('stats viga', String(e)); }
    const url = (env.SHEETS_WEBHOOK_URL || '').trim();
    if (url) ctx.waitUntil(fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(sale), redirect: 'follow' })
      .then(async (r) => console.log('Sheets sale', nr, r.status, (await r.text()).slice(0, 150))).catch((e) => console.log('Sheets sale viga', String(e))));
    return json({ ok: true, sale });
  }

  if (path === 'sales' && method === 'GET') {
    const day = new URL(request.url).searchParams.get('day') || '';
    const out = []; let cursor;
    do {
      const r = await env.ORDERS.list({ prefix: 'sale:', cursor });
      for (const k of r.keys) out.push({ key: k.name, date: k.name.slice(5, 29), ...(k.metadata || {}) });
      cursor = r.list_complete ? null : r.cursor;
    } while (cursor && out.length < 2000);
    const local = (iso) => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Tallinn' }).format(new Date(iso));
    const list = out.filter((x) => !day || local(x.date) === day).sort((a, b) => (a.date < b.date ? 1 : -1));
    return json({ ok: true, sales: list });
  }

  if (path === 'sale-delete' && method === 'POST') {
    let b = {}; try { b = await request.json(); } catch (e) {}
    if (!/^sale:[0-9TZ:.\-]+:K\d{6}-[A-F0-9]{3}$/.test(String(b.key || ''))) return json({ ok: false, error: 'Vigane võti' }, 400);
    const old = await env.ORDERS.get(b.key, 'json');
    await env.ORDERS.delete(b.key);
    if (old && old.items) { try { await addStats(env, old.items, -1); } catch (e) {} }
    return json({ ok: true });
  }

  return json({ ok: false, error: 'not found' }, 404);
}

async function toCfgCodes(list) {
  const out = [];
  for (const c of list) {
    if (!c.active) continue;
    out.push({ h: await sha256hex('3dp:' + c.code), k: 'pct', v: c.pct, m: 0, u: c.until || '', w: [], b: c.bar || '', n: c.code });
  }
  return out;
}
