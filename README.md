# 3d.kalvik.ee

3D-prinditud toodete pood, majutatud **Cloudflare Pages**-is (projekt `3d-pood`, ehitab GitHubi `main` harust).
`public/index.html` ehitatakse Claude'i admin-lehest („Ekspordi kliendileht“).

- `functions/index.js` – võtab vastu tellimusvormi (POST `/`), salvestab varukoopia KV-sse `ORDERS` ja saadab tellimuse Google Sheetsi.
- `functions/api/pay.js` – allkirjastab LHV LinkPay makselingi (summa, tellimuse nr, nimi, e-post eeltäidetud).
- Keskkonnamuutujad: `LHV_API_SECRET` (salajane, kohustuslik), `LHV_LINKPAY_TOKEN` (vaikimisi `kzgd62vazd`), `SHEETS_WEBHOOK_URL`.
- Google Sheetsi Apps Script: `tools/sheets-apps-script.gs` (lisab tellimuse tabelisse ja saadab teavituskirja).

## Admin (3d.kalvik.ee/admin)

- `public/admin/index.html` + `functions/api/admin/[[path]].js` – sisselogimine e-posti koodiga (kood tuleb Apps Scripti kaudu aadressile kert@kalvik.ee), sessioon KV-s.
- Muudatused (hinnad, peidetud tooted, sooduskoodid) on KV võtmes `ov:v1`; poe leht laeb need `/api/ov` skriptiga enne käivitumist.
- Uue ekspordi panemine: `python3 tools/patch_index.py <eksporditud index.html> public/index.html` (lisab /api/ov ühenduse ja teeb `public/products.json`).
- Pärast pushi käivita Cloudflare'i deploy käsitsi (API: POST /pages/projects/3d-pood/deployments) – GitHubi push ise deploy'd ei käivita.

## Kohapeal müük (3d.kalvik.ee/ost)

- `public/ost/index.html` – kassaleht: tooted (pisipildid `public/thumbs/`, tehakse `tools/patch_index.py`-ga), kokku, klient andis → tagasi, makseviis.
- Müügid salvestuvad KV-sse (`sale:<aeg>:<nr>`, nr kujul K261205-ABC) ja Google Sheetsi Tellimused/Read lehtedele (Makstud ja Saadetud märgitud).
- Sama sisselogimine mis /admin lehel.
