// GET /api/ov – kliendilehe skript, mis rakendab admin-muudatused enne poe käivitumist.
import { getOv, getStats } from '../_ov.js';

const APPLY = `window.__ovApply=function(c){try{var o=window.__OV||{};var pr=o.prices||{},hid=o.hidden||[];
(c.items||[]).forEach(function(x,i){if(Object.prototype.hasOwnProperty.call(pr,x.n)){var p=Number(pr[x.n]);if(isFinite(p)&&p>0)x.p=p;}
if(hid.indexOf(x.n)>=0){x.s=true;var el=document.querySelector('.card[data-i="'+i+'"]');if(el)el.remove();}});
if(Array.isArray(o.codes))c.codes=o.codes;
var sold=o.sold||{};(c.items||[]).forEach(function(x,i){var k=sold[x.n]||0;if(k<1)return;var el=document.querySelector('.card[data-i="'+i+'"]');if(!el||el.querySelector('.sold-n'))return;
var b=document.createElement('span');b.className='sold-n';b.textContent=k+'× ostetud';b.title='Nii mitu tükki on seda toodet ostetud';el.appendChild(b);});
if(!document.getElementById('sold-n-css')){var st=document.createElement('style');st.id='sold-n-css';st.textContent='.sold-n{position:absolute;top:10px;right:10px;z-index:2;font:700 12px/1 var(--f-body,system-ui);letter-spacing:.02em;padding:6px 10px;border-radius:999px;background:rgba(21,23,28,.82);color:#fff;pointer-events:none}.sold-n:before{content:"🔥 ";}';document.head.appendChild(st);}
var n=document.querySelectorAll('.card[data-i]').length,cnt=document.querySelector('.section-head .count');if(cnt&&hid.length)cnt.textContent=n+' toodet';
}catch(e){}return c;};`;

export async function onRequestGet({ env }) {
  const ov = await getOv(env);
  const pub = { prices: ov.prices, hidden: ov.hidden, codes: ov.codes, sold: await getStats(env) };
  return new Response('window.__OV=' + JSON.stringify(pub).replace(/</g, '\\u003c') + ';\n' + APPLY + '\n', {
    headers: { 'content-type': 'application/javascript; charset=utf-8', 'cache-control': 'no-store' },
  });
}
