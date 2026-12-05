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
