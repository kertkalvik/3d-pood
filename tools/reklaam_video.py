"""3d.kalvik.ee reklaamvideo 16:9 (1920x1080, 30 fps), tahvelarvuti loop."""
import json, math, re, subprocess
from PIL import Image, ImageDraw, ImageFont, ImageSequence
import qrcode

W, H, FPS = 1920, 1080, 30
D = '/tmp/claude-0/rek/'
FD = '/usr/share/fonts/opentype/inter/'
def F(n, s): return ImageFont.truetype(FD + n, s)
BLACK, EXB, BOLD, SEMI, MED = 'InterDisplay-Black.otf', 'InterDisplay-ExtraBold.otf', 'InterDisplay-Bold.otf', 'InterDisplay-SemiBold.otf', 'InterDisplay-Medium.otf'
BG = (14, 15, 19); STRIPE = (19, 20, 26); WHITE = (244, 245, 247); YEL = (255, 210, 63); GREY = (150, 156, 166); INK = (21, 23, 28)

# hinnad poe lehelt
s = open('/home/claude/3d-pood/public/index.html', encoding='utf-8').read()
cfg = json.loads(re.search(r'window\.__ovApply\((\{"items".*?)\)\);\n</script>', s, re.S).group(1))
items = json.load(open(D + 'items.json'))
for it in items: it['price'] = cfg['items'][it['i']]['p']
NAMES = {'Kristalldraakon, 60 cm pikk': 'Kristalldraakon (60 cm)', 'Mõistatus-kinkekarp kruvilukuga': 'Mõistatus-kinkekarp', 'Arcspin – keeruta': 'Arcspin'}

def eur(v): return ('%.2f' % v).replace('.', ',') + ' €'
def ease(t): t = max(0.0, min(1.0, t)); return 1 - (1 - t) ** 3

def load(fn):
    im = Image.open(D + fn); fr, du = [], []
    for f in ImageSequence.Iterator(im):
        fr.append(f.convert('RGB').copy()); du.append(f.info.get('duration') or 80)
    return fr, du
for it in items: it['frames'], it['durs'] = load(it['file'])

def cover(img, w, h, zoom=1.0):
    s_ = max(w / img.width, h / img.height) * zoom
    im = img.resize((math.ceil(img.width * s_), math.ceil(img.height * s_)), Image.LANCZOS)
    x, y = (im.width - w) // 2, (im.height - h) // 2
    return im.crop((x, y, x + w, y + h))

def rmask(w, h, r):
    m = Image.new('L', (w, h), 0); ImageDraw.Draw(m).rounded_rectangle((0, 0, w - 1, h - 1), r, fill=255); return m

def qr_img(size, fg=INK, bg=(255, 255, 255)):
    q = qrcode.QRCode(border=2, box_size=10); q.add_data('https://3d.kalvik.ee'); q.make(fit=True)
    return q.make_image(fill_color=fg, back_color=bg).convert('RGB').resize((size, size), Image.NEAREST)
QR_S = qr_img(200); QR_L = qr_img(430)

def bg(t):
    img = Image.new('RGB', (W, H), BG); d = ImageDraw.Draw(img)
    off = (t * 40) % 160
    for k in range(-8, 26):
        x = k * 160 + off
        d.polygon([(x, 0), (x + 56, 0), (x + 56 - 700, H), (x - 700, H)], fill=STRIPE)
    return img, d

def wrap(d, text, font, maxw):
    # sidekriipsuga sõnad võib murda kriipsu järelt
    words = []
    for w_ in text.split():
        parts = w_.split('-')
        words += [p_ + '-' for p_ in parts[:-1]] + [parts[-1]] if len(parts) > 1 else [w_]
    lines, cur = [], ''
    for w_ in words:
        t = (cur + ('' if cur.endswith('-') else ' ') + w_).strip()
        if not cur or d.textlength(t, font=font) <= maxw: cur = t
        else: lines.append(cur); cur = w_
    if cur: lines.append(cur)
    return lines

def fit(d, text, maxw, sizes=(86, 78, 70, 62, 56)):
    for sz in sizes:
        f_ = F(EXB, sz); ls = wrap(d, text, f_, maxw)
        if len(ls) <= 2 and all(d.textlength(l, font=f_) <= maxw for l in ls): return f_, ls
    return f_, ls

def tag(d, x, y, txt, font, bgc, fg, pad=30):
    w = d.textlength(txt, font=font); bb = font.getbbox(txt); th = bb[3] - bb[1]; h = th + 44
    d.polygon([(x, y + h / 2), (x + 30, y), (x + 30 + w + 2 * pad, y), (x + 30 + w + 2 * pad, y + h), (x + 30, y + h)], fill=bgc)
    d.text((x + 30 + pad, y + (h - th) / 2 - bb[1]), txt, font=font, fill=fg)
    return h

def ctext(d, y, txt, font, fill, cx=W // 2):
    d.text((cx - d.textlength(txt, font=font) / 2, y), txt, font=font, fill=fill)

INTRO, PER, OUTRO = 4.0, 2.8, 5.5
TOTAL = INTRO + PER * len(items) + OUTRO
N = int(round(TOTAL * FPS))

def frame_intro(t):
    img, d = bg(t)
    a = ease(t / 0.7)
    ctext(d, 250 - 30 * (1 - a), '3D-PRINDITUD', F(EXB, 46), YEL)
    ctext(d, 330 - 30 * (1 - a), 'Mänguasjad', F(BLACK, 150), WHITE)
    ctext(d, 490 - 30 * (1 - a), 'ja kingitused', F(BLACK, 150), WHITE)
    if t > 0.6:
        ctext(d, 700, 'Iga ese on prinditud siin, Nõmmel', F(SEMI, 52), GREY)
    if t > 1.0:
        ctext(d, 810, '3d.kalvik.ee', F(BLACK, 80), YEL)
    return img

def frame_product(k, t):
    it = items[k]; img, d = bg(t + k * 3)
    a = ease(t / 0.45); out = ease((t - (PER - 0.3)) / 0.3)
    ms = int(t * 1000) % max(sum(it['durs']), 1); acc = 0; fr = it['frames'][0]
    for f_, du in zip(it['frames'], it['durs']):
        acc += du
        if ms < acc: fr = f_; break
    zoom = 1.0 + (0.06 * t / PER if len(it['frames']) == 1 else 0)
    pw, ph = 1000, 750
    pic = cover(fr, pw, ph, zoom)
    x0 = int(110 - 80 * (1 - a) - 60 * out); y0 = 165
    img.paste(pic, (x0, y0), rmask(pw, ph, 40))
    # parem pool
    rx = int(1200 + 80 * (1 - a) + 60 * out)
    d.text((rx, 210), '3D-PRINDITUD', font=F(EXB, 34), fill=YEL)
    name = NAMES.get(it['name'], it['name'])
    fn, lines = fit(d, name, 640)
    y = 270
    for ln in lines: d.text((rx, y), ln, font=fn, fill=WHITE); y += int(fn.size * 1.12)
    tag(d, rx - 6, y + 30, eur(it['price']), F(BLACK, 110), YEL, INK)
    d.text((rx, y + 230), 'Mitu värvi · küsi müüjalt', font=F(MED, 40), fill=GREY)
    # QR all paremal
    img.paste(QR_S, (W - 200 - 90, H - 200 - 70))
    d.text((W - 200 - 90 - 20 - d.textlength('Telli veebist', font=F(SEMI, 36)), H - 70 - 150), 'Telli veebist', font=F(SEMI, 36), fill=GREY)
    d.text((W - 200 - 90 - 20 - d.textlength('3d.kalvik.ee', font=F(BLACK, 52)), H - 70 - 100), '3d.kalvik.ee', font=F(BLACK, 52), fill=WHITE)
    # edenemisjoon
    d.rounded_rectangle((110, 960, 110 + int(1000 * (k + t / PER) / len(items)), 968), 4, fill=YEL)
    return img

def frame_outro(t):
    img, d = bg(t)
    a = ease(t / 0.6)
    d.text((160, 250 - 30 * (1 - a)), 'Telli ka veebist', font=F(BLACK, 110), fill=WHITE)
    d.text((160, 400 - 30 * (1 - a)), '3d.kalvik.ee', font=F(BLACK, 130), fill=YEL)
    if t > 0.6:
        for i, ln in enumerate(['Maksa pangalingiga', 'Järeletulek Nõmmelt või pakiautomaati', 'Eritellimused: 3d@kalvik.ee']):
            d.text((165, 620 + i * 70), '•  ' + ln, font=F(SEMI, 46), fill=GREY)
    if t > 0.3:
        img.paste(QR_L, (1330, 270))
        ctext(d, 730, 'Skänni telefoniga', F(SEMI, 40), GREY, cx=1330 + 215)
    return img

ff = subprocess.Popen(['ffmpeg', '-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', f'{W}x{H}', '-r', str(FPS), '-i', '-',
                       '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '24', '-preset', 'medium', '-movflags', '+faststart',
                       '/home/claude/3d-pood/public/reklaam/reklaam.mp4'], stdin=subprocess.PIPE)
for i in range(N):
    t = i / FPS
    if t < INTRO: im = frame_intro(t)
    elif t < INTRO + PER * len(items):
        k = int((t - INTRO) // PER); im = frame_product(k, (t - INTRO) - k * PER)
    else: im = frame_outro(t - INTRO - PER * len(items))
    ff.stdin.write(im.tobytes())
ff.stdin.close(); ff.wait()
print('frames', N, 'sec', round(TOTAL, 1))
