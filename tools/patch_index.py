"""Valmistab admin-lehelt eksporditud kliendilehe Cloudflare'i jaoks ette.

Kasutus: python3 tools/patch_index.py <eksporditud index.html> [public/index.html]
- lisab /api/ov skripti (admin-lehe 3d.kalvik.ee/admin hinnad, peitmine, sooduskoodid)
- mähib poe seaded funktsiooni window.__ovApply sisse
- lisab sooduskoodi riba koha, kui see puudub
- kirjutab public/products.json (toodete nimed ja põhihinnad admin-lehe jaoks)
"""
import json, re, sys, os

src = sys.argv[1]
dst = sys.argv[2] if len(sys.argv) > 2 else 'public/index.html'
s = open(src, encoding='utf-8').read()

if 'window.__ovApply(' not in s:
    m = re.search(r'\}\)\((\{"items".*?)\);\n</script>', s, re.S)
    if not m:
        sys.exit('Poe seadeid (cfg) ei leitud – kas see on kliendileht?')
    s = s[:m.start()] + '})(window.__ovApply(' + m.group(1) + '));\n</script>' + s[m.end():]
    k = s.rfind('<script>\n(function customerRuntime')
    if k < 0:
        sys.exit('customerRuntime skripti ei leitud')
    s = s[:k] + '<script src="/api/ov"></script>\n<script>window.__ovApply=window.__ovApply||function(c){return c};</script>\n' + s[k:]

if 'id="promoBar"' not in s:
    s = s.replace('<body>\n', '<body>\n<div class="promo-bar" id="promoBar" hidden role="region" aria-label="Soodustus"></div>', 1)

cfg = json.loads(re.search(r'window\.__ovApply\((\{"items".*?)\)\);\n</script>', s, re.S).group(1))
products = [{'i': i, 'n': x['n'], 'p': x['p']} for i, x in enumerate(cfg['items'])]

# väikesed pisipildid kohapealse müügi lehe (/ost) jaoks
try:
    import base64, io
    from PIL import Image
    tdir = os.path.join(os.path.dirname(dst), 'thumbs'); os.makedirs(tdir, exist_ok=True)
    for m in re.finditer(r'<article class="card"[^>]*data-i="(\d+)"[^>]*>.*?<img src="data:image/[a-z]+;base64,([^"]+)"', s, re.S):
        i = int(m.group(1))
        im = Image.open(io.BytesIO(base64.b64decode(m.group(2)))).convert('RGB')
        im.thumbnail((240, 240))
        im.save(os.path.join(tdir, '%d.jpg' % i), quality=82)
        for p_ in products:
            if p_['i'] == i: p_['t'] = '/thumbs/%d.jpg' % i
except Exception as e:
    print('pisipildid jäid tegemata:', e)

open(dst, 'w', encoding='utf-8').write(s)
open(os.path.join(os.path.dirname(dst), 'products.json'), 'w', encoding='utf-8').write(json.dumps(products, ensure_ascii=False, indent=1))
print('OK', dst, len(products), 'toodet')
