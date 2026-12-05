// GET /api/ov – kliendilehe skript, mis rakendab admin-muudatused enne poe käivitumist.
import { getOv } from '../_ov.js';

const APPLY = `window.__ovApply=function(c){try{var o=window.__OV||{};var pr=o.prices||{},hid=o.hidden||[];
(c.items||[]).forEach(function(x,i){if(Object.prototype.hasOwnProperty.call(pr,x.n)){var p=Number(pr[x.n]);if(isFinite(p)&&p>0)x.p=p;}
if(hid.indexOf(x.n)>=0){x.s=true;var el=document.querySelector('.card[data-i="'+i+'"]');if(el)el.remove();}});
if(Array.isArray(o.codes))c.codes=o.codes;
var n=document.querySelectorAll('.card[data-i]').length,cnt=document.querySelector('.section-head .count');if(cnt&&hid.length)cnt.textContent=n+' toodet';
}catch(e){}return c;};`;

export async function onRequestGet({ env }) {
  const ov = await getOv(env);
  const pub = { prices: ov.prices, hidden: ov.hidden, codes: ov.codes };
  return new Response('window.__OV=' + JSON.stringify(pub).replace(/</g, '\\u003c') + ';\n' + APPLY + '\n', {
    headers: { 'content-type': 'application/javascript; charset=utf-8', 'cache-control': 'no-store' },
  });
}
