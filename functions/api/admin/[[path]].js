// Admin API: sisselogimine e-posti koodiga (kood saadetakse Google Apps Scripti kaudu aadressile kert@kalvik.ee),
// sessioon KV-s, hindade / peitmise / sooduskoodide salvestamine KV-sse.
import { OV_KEY, getOv, sha256hex, json } from '../../_ov.js';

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
    return json({ ok: true, products, ov });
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
