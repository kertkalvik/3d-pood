// Ühised abifunktsioonid: admin-muudatused (hinnad, peidetud tooted, sooduskoodid) KV-s ORDERS võtmega "ov:v1".
export const OV_KEY = 'ov:v1';
export const EMPTY = { prices: {}, hidden: [], codes: null, updated: null };

export async function getOv(env) {
  try {
    const v = env.ORDERS && (await env.ORDERS.get(OV_KEY, 'json'));
    return Object.assign({}, EMPTY, v || {});
  } catch (e) { return Object.assign({}, EMPTY); }
}

export async function sha256hex(t) {
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t));
  return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
}

export function json(obj, status = 200, headers = {}) {
  return new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers } });
}

// Ostustatistika: mitu tükki iga toodet on ostetud (veebitellimused + kohapeal müük). KV võti "stats:v1" = { nimi: kogus }.
export const STATS_KEY = 'stats:v1';
export async function getStats(env) {
  try { return (env.ORDERS && (await env.ORDERS.get(STATS_KEY, 'json'))) || {}; } catch (e) { return {}; }
}
export async function addStats(env, items, sign = 1) {
  if (!env.ORDERS || !Array.isArray(items)) return;
  const st = await getStats(env);
  for (const it of items) {
    const n = String(it.name || '').trim(); if (!n || n.startsWith('Muu:')) continue;
    st[n] = Math.max(0, (st[n] || 0) + sign * Math.max(1, Math.round(Number(it.qty) || 1)));
  }
  await env.ORDERS.put(STATS_KEY, JSON.stringify(st));
}
