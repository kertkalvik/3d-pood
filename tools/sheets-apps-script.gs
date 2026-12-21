/**
 * 3D pood – tellimused Google Sheetsi.
 * Cloudflare Pages funktsioon (functions/index.js) saadab iga uue tellimuse siia (POST, JSON).
 * Paigaldus: Laiendused → Apps Script → kleebi see kood → Juuruta → Uus juurutus →
 * tüüp "Veebirakendus", käivita kui "Mina", juurdepääs "Kõik". Kopeeri veebirakenduse URL
 * Cloudflare Pages keskkonnamuutujasse SHEETS_WEBHOOK_URL.
 */
var NOTIFY_TO = '3d@kalvik.ee';
var ADMIN_TO = 'kert@kalvik.ee';
var ACCOUNTANT_TO = 'yllekalvik@gmail.com';   // raamatupidaja saab iga kliendile saadetud arve koopia (bcc)

function doPost(e) {
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var o = JSON.parse(e.postData.contents);
    // admin-lehe (3d.kalvik.ee/admin) sisselogimiskood
    if (o && o.type === 'admincode') {
      if (!/^\d{6}$/.test(String(o.code || ''))) return out({ok: false, error: 'bad code'});
      MailApp.sendEmail({to: ADMIN_TO, subject: '3d.kalvik.ee admin – sisselogimiskood ' + o.code,
        body: 'Sinu sisselogimiskood: ' + o.code + '\n\nKood kehtib 10 minutit. Kui sa ei proovinud admin-lehele sisse logida, jäta see kiri tähelepanuta.'});
      return out({ok: true});
    }
    if (!o || !/^[TK]\d{6}-[A-Z0-9]{3,6}$/.test(String(o.nr || ''))) return out({ok: false, error: 'bad nr'});
    var ss = SpreadsheetApp.getActive();
    var tell = ss.getSheetByName('Tellimused'), read = ss.getSheetByName('Read'), tooted = ss.getSheetByName('Tooted');
    // kohapealne müük (3d.kalvik.ee/ost) läheb eraldi lehele, MITTE Kameeleoni tellimuste ja aruannete hulka
    if (o.type === 'sale') return out(writeSale(ss, o));
    // LHV makseteade (functions/api/lhv-callback.js): märgi "Makstud" või "Makse katkes"
    if (o.type === 'payment') return out(markPayment(ss, tell, o));
    // arve olemasolevale tellimusele (käsitsi uuesti genereerimine)
    if (o.type === 'invoice') {
      var invA = makeInvoice(ss, tell, o);
      MailApp.sendEmail({to: NOTIFY_TO, subject: 'Arve ' + invA.nr + ' (tellimus ' + o.nr + ') – 3d.kalvik.ee',
        body: 'Arve ' + invA.nr + ' tellimusele ' + o.nr + ' on manuses.', attachments: [invA.pdf]});
      return out({ok: true, invoice: invA.nr});
    }

    // sama tellimust kaks korda ei lisa
    if (lastRow(tell, 2) > 1) {
      var nrs = tell.getRange(2, 2, lastRow(tell, 2) - 1, 1).getValues().map(function (r) { return String(r[0]); });
      if (nrs.indexOf(o.nr) !== -1) return out({ok: true, duplicate: true});
    }
    var when = o.date ? new Date(o.date) : new Date();
    var email = String(o.email || '').trim().toLowerCase();

    var r = lastRow(tell, 2) + 1;
    tell.getRange(r, 1, 1, 11).setValues([[when, o.nr, o.name || '', email, o.tel ? "'" + o.tel : '', o.method || '', o.place || '',
      num(o.subtotal), num(o.discount), num(o.shipping), num(o.total)]]);
    tell.getRange(r, 15, 1, 2).setValues([[o.code || '', o.note || '']]);
    if (o.type === 'sale') {
      // kohapealne müük (3d.kalvik.ee/ost): makstud ja üle antud, märkusesse makse info
      tell.getRange(r, 6, 1, 2).setValues([['Kohapeal müük', o.payMethod || '']]);
      tell.getRange(r, 13, 1, 2).setValues([[true, true]]);
      tell.getRange(r, 16).setValue('Makstud ' + num(o.paid).toFixed(2) + ' € (' + (o.payMethod || '') + ')' + (num(o.change) ? ', tagasi ' + num(o.change).toFixed(2) + ' €' : '') + (o.note ? ' – ' + o.note : ''));
    }

    var lines = (o.items || []).map(function (it) {
      return [o.nr, when, email, it.name || '', it.color || '', num(it.qty) || 1, num(it.price)];
    });
    if (lines.length) read.getRange(lastRow(read, 1) + 1, 1, lines.length, 7).setValues(lines);

    // uus toode, mida tabelis veel pole → lisa Tooted lehele (kulu jääb tühjaks, rida on kollane)
    var tn = lastRow(tooted, 1);
    var known = tn > 1 ? tooted.getRange(2, 1, tn - 1, 1).getValues().map(function (x) { return String(x[0]); }) : [];
    (o.items || []).forEach(function (it) {
      if (it.name && known.indexOf(it.name) === -1) {
        tooted.getRange(lastRow(tooted, 1) + 1, 1, 1, 2).setValues([[it.name, num(it.price)]]);
        known.push(it.name);
      }
    });
    if (o.type === 'sale') return out({ok: true});
    // Arvet tellimuse esitamisel EI tehta: klient võib maksmise pooleli jätta.
    // Arve number ja PDF tekivad alles siis, kui Tellimused lehel märgitakse "Saadetud" (vt onOrderEdit).
    var inv = null;
    // teavituskiri poe postkasti
    try {
      var rowsTxt = (o.items || []).map(function (it) { return '- ' + (it.qty || 1) + ' × ' + it.name + (it.color ? ' (' + it.color + ')' : '') + ' – ' + num(it.price).toFixed(2) + ' €'; }).join('\n');
      MailApp.sendEmail({
        to: NOTIFY_TO,
        replyTo: email || NOTIFY_TO,
        subject: 'Uus tellimus ' + o.nr + ' (makse ootel) – 3d.kalvik.ee',
        body: 'Tellimus ' + o.nr + '\n\nNB! Klient esitas tellimuse, aga makse pole veel kinnitatud. Kontrolli LHV-st, kas ' + num(o.total).toFixed(2) + ' € selgitusega ' + o.nr + ' on laekunud, ja märgi tabelis "Makstud".\nArve läheb kliendile automaatselt, kui märgid tabelis "Saadetud".\n\n' + rowsTxt + '\n\nKokku: ' + num(o.total).toFixed(2) + ' € (tooted ' + num(o.subtotal).toFixed(2) + ' €, soodustus ' + num(o.discount).toFixed(2) + ' €' + (o.code ? ' ' + o.code : '') + ', tarne ' + num(o.shipping).toFixed(2) + ' €)' +
          '\n\nKlient: ' + (o.name || '') + '\nE-post: ' + email + '\nTelefon: ' + (o.tel || '') + '\nKättesaamine: ' + (o.method || '') + (o.place ? ' – ' + o.place : '') + (o.note ? '\nMärkus: ' + o.note : '') +
          (inv ? '\n\nArve ' + inv.nr + ' on manuses.' : '') +
          '\n\nTabel: ' + ss.getUrl(),
        attachments: inv ? [inv.pdf] : []
      });
    } catch (mailErr) { console.log('Kiri ebaõnnestus: ' + mailErr); }
    return out({ok: true});
  } catch (err) {
    return out({ok: false, error: String(err)});
  } finally {
    lock.releaseLock();
  }
}

function lastRow(sheet, col) {
  var v = sheet.getRange(1, col, sheet.getMaxRows(), 1).getValues();
  for (var i = v.length - 1; i >= 0; i--) if (v[i][0] !== '' && v[i][0] !== null) return i + 1;
  return 1;
}
function num(x) { var n = Number(x); return isFinite(n) ? n : 0; }
function out(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }

var SALE_HEAD = ['Kuupäev', 'Müügi nr', 'Tooted', 'Tk', 'Summa (€)', 'Makseviis', 'Klient andis (€)', 'Tagasi (€)', 'Märkus'];
function writeSale(ss, o) {
  var sh = ss.getSheetByName('Kohapeal müük');
  if (!sh) { sh = ss.insertSheet('Kohapeal müük'); sh.getRange(1, 1, 1, SALE_HEAD.length).setValues([SALE_HEAD]).setFontWeight('bold'); sh.setFrozenRows(1); }
  var n = lastRow(sh, 2);
  if (n > 1) {
    var nrs = sh.getRange(2, 2, n - 1, 1).getValues().map(function (r) { return String(r[0]); });
    if (nrs.indexOf(o.nr) !== -1) return {ok: true, duplicate: true};
  }
  var items = o.items || [];
  var txt = items.map(function (it) { return (num(it.qty) || 1) + '× ' + it.name + ' (' + num(it.price).toFixed(2) + ' €)'; }).join('; ');
  var tk = items.reduce(function (a, it) { return a + (num(it.qty) || 1); }, 0);
  sh.getRange(n + 1, 1, 1, SALE_HEAD.length).setValues([[o.date ? new Date(o.date) : new Date(), o.nr, txt, tk, num(o.total), o.payMethod || '', num(o.paid), num(o.change), o.note || '']]);
  return {ok: true, sheet: 'Kohapeal müük'};
}

// ---------- ARVE ----------
var SELLER = {name: 'MTÜ Kameeleon', reg: '80549042', addr: 'Lemmiku 34, Tallinn', email: '3d@kalvik.ee', web: '3d.kalvik.ee'};
function esc(t) { return String(t == null ? '' : t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
function eur(x) { return num(x).toFixed(2).replace('.', ',') + ' €'; }
function pad(n, w) { n = String(n); while (n.length < w) n = '0' + n; return n; }
// arve nr: 3D-AAAA-NNN, järjestikune; olemas olev number (veerg Q) jääb samaks
function makeInvoice(ss, tell, o) {
  var last = lastRow(tell, 2), row = 0, nr = '';
  if (last < 1) last = 1;
  var data = tell.getRange(1, 1, last, 17).getValues();
  if (String(data[0][16]) !== 'Arve nr') tell.getRange(1, 17).setValue('Arve nr').setFontWeight('bold');
  var year = new Date().getFullYear(), maxN = 0;
  for (var i = 1; i < data.length; i++) {
    if (String(data[i][1]) === o.nr) { row = i + 1; nr = String(data[i][16] || ''); }
    var m = /^3D-(\d{4})-(\d+)$/.exec(String(data[i][16] || ''));
    if (m && Number(m[1]) === year) maxN = Math.max(maxN, Number(m[2]));
  }
  if (!nr) nr = '3D-' + year + '-' + pad(maxN + 1, 3);
  if (row) tell.getRange(row, 17).setValue(nr);
  var html = invoiceHtml(o, nr, new Date());
  var pdf = Utilities.newBlob(html, 'text/html', 'arve.html').getAs('application/pdf').setName('Arve ' + nr + '.pdf');
  return {nr: nr, pdf: pdf};
}
function invoiceHtml(o, nr, d) {
  var date = pad(d.getDate(), 2) + '.' + pad(d.getMonth() + 1, 2) + '.' + d.getFullYear();
  var rows = (o.items || []).map(function (it) {
    var q = num(it.qty) || 1;
    return '<tr><td>' + esc(it.name) + (it.color ? '<br><span style="color:#666;font-size:11px">värv: ' + esc(it.color) + '</span>' : '') + '</td>' +
      '<td style="text-align:center">' + q + '</td><td style="text-align:right">' + eur(it.price) + '</td><td style="text-align:right">' + eur(q * num(it.price)) + '</td></tr>';
  }).join('');
  var td = 'style="text-align:right;padding:3px 6px"';
  return '<!DOCTYPE html><html><head><meta charset="utf-8"><style>body,td,th{font-family:Arial,Helvetica,sans-serif;font-size:12px;color:#111}body{margin:36px}' +
    'h1{font-size:24px;margin:0 0 4px}table.it{width:100%;border-collapse:collapse;margin-top:18px}table.it th{background:#f1f1f1;text-align:left;padding:6px;border-bottom:1px solid #999}' +
    'table.it td{padding:6px;border-bottom:1px solid #ddd;vertical-align:top}</style></head><body>' +
    '<table style="width:100%"><tr><td style="vertical-align:top"><h1>ARVE</h1><div>Nr <b>' + esc(nr) + '</b></div><div>Kuupäev: ' + date + '</div><div>Tellimus: ' + esc(o.nr) + '</div></td>' +
    '<td style="vertical-align:top;text-align:right"><b>' + SELLER.name + '</b><br>Reg. kood ' + SELLER.reg + '<br>' + SELLER.addr + '<br>' + SELLER.email + '<br>' + SELLER.web + '</td></tr></table>' +
    '<div style="margin-top:22px"><b>Ostja</b><br>' + esc(o.name) + (o.email ? '<br>' + esc(o.email) : '') + (o.tel ? '<br>' + esc(o.tel) : '') + '</div>' +
    '<table class="it"><tr><th>Toode</th><th style="text-align:center">Kogus</th><th style="text-align:right">Hind</th><th style="text-align:right">Summa</th></tr>' + rows + '</table>' +
    '<table style="margin-left:auto;margin-top:12px">' +
    '<tr><td ' + td + '>Tooted</td><td ' + td + '>' + eur(o.subtotal) + '</td></tr>' +
    (num(o.discount) ? '<tr><td ' + td + '>Soodustus' + (o.code ? ' (' + esc(o.code) + ')' : '') + '</td><td ' + td + '>−' + eur(Math.abs(num(o.discount))) + '</td></tr>' : '') +
    '<tr><td ' + td + '>Tarne</td><td ' + td + '>' + eur(o.shipping) + '</td></tr>' +
    '<tr><td ' + td + '><b>Kokku</b></td><td ' + td + '><b>' + eur(o.total) + '</b></td></tr></table>' +
    '<div style="margin-top:22px">Kättesaamine: ' + esc(o.method || '') + (o.place ? ' – ' + esc(o.place) : '') + '</div>' +
    '<div>Makseviis: pangalink (LHV), selgituses tellimuse nr ' + esc(o.nr) + '.</div>' +
    '<div style="margin-top:10px">Müüja ei ole käibemaksukohustuslane.</div>' +
    '<div style="margin-top:28px;color:#666;font-size:11px">' + SELLER.name + ' · ' + SELLER.email + ' · ' + SELLER.web + '</div></body></html>';
}

// ---------- ARVE KLIENDILE, KUI TELLIMUS ON TÄIDETUD ----------
// Tellimused lehel linnuke "Saadetud" (veerg N) → arve PDF läheb kliendi e-postile, veergu R kirjutatakse saatmise aeg.
// Käivitub paigaldatud onEdit päästikuga (seadista üks kord: käivita funktsioon setupTriggers ja anna luba).
function setupTriggers() {
  var ss = SpreadsheetApp.getActive();
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'onOrderEdit') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('onOrderEdit').forSpreadsheet(ss).onEdit().create();
}
function onOrderEdit(e) {
  var sh = e.range.getSheet();
  if (sh.getName() !== 'Tellimused') return;
  var r0 = e.range.getRow(), c0 = e.range.getColumn();
  if (c0 > 14 || c0 + e.range.getNumColumns() - 1 < 14) return;
  var lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    for (var r = Math.max(2, r0); r < r0 + e.range.getNumRows(); r++) {
      var v = sh.getRange(r, 1, 1, 18).getValues()[0];
      if (v[13] !== true || !v[1] || !v[3] || v[17]) continue;   // pole täidetud / pole e-posti / juba saadetud
      sendInvoiceForRow(sh, r, v);
    }
  } finally { lock.releaseLock(); }
}
function orderFromRow(v) {
  var nr = String(v[1]), read = SpreadsheetApp.getActive().getSheetByName('Read');
  var n = lastRow(read, 1), items = [];
  if (n > 1) read.getRange(2, 1, n - 1, 7).getValues().forEach(function (x) {
    if (String(x[0]) === nr) items.push({name: x[3], color: x[4], qty: num(x[5]) || 1, price: num(x[6])});
  });
  return {nr: nr, name: v[2], email: String(v[3]).trim(), tel: String(v[4] || '').replace(/^'/, ''), method: v[5], place: v[6],
    subtotal: num(v[7]), discount: num(v[8]), shipping: num(v[9]), total: num(v[10]), code: v[14], items: items};
}
function sendInvoiceForRow(sh, r, v) {
  var o = orderFromRow(v);
  var inv = makeInvoice(SpreadsheetApp.getActive(), sh, o);
  MailApp.sendEmail({
    to: o.email, bcc: ACCOUNTANT_TO, replyTo: NOTIFY_TO, name: 'MTÜ Kameeleon · 3d.kalvik.ee',
    subject: 'Arve ' + inv.nr + ' – tellimus ' + o.nr + ' (3d.kalvik.ee)',
    body: 'Tere' + (o.name ? ', ' + String(o.name).split(' ')[0] : '') + '!\n\nAitäh tellimuse eest! Manuses on arve ' + inv.nr + ' tellimusele ' + o.nr + '.\n\n' +
      'Küsimuste korral vasta sellele kirjale.\n\nLugupidamisega\nMTÜ Kameeleon\n3d.kalvik.ee',
    attachments: [inv.pdf]
  });
  if (String(sh.getRange(1, 18).getValue()) !== 'Arve saadetud') sh.getRange(1, 18).setValue('Arve saadetud').setFontWeight('bold');
  sh.getRange(r, 18).setValue(new Date()).setNumberFormat('dd.mm.yyyy hh:mm');
}

// ---------- LHV MAKSETEADE ----------
function markPayment(ss, tell, o) {
  var last = lastRow(tell, 2);
  if (last < 2) return {ok: false, error: 'no orders'};
  var nrs = tell.getRange(2, 2, last - 1, 1).getValues();
  var row = 0;
  for (var i = 0; i < nrs.length; i++) if (String(nrs[i][0]) === o.nr) { row = i + 2; break; }
  if (!row) return {ok: false, error: 'order not found'};
  var d = new Date(), stamp = pad(d.getDate(), 2) + '.' + pad(d.getMonth() + 1, 2) + ' ' + pad(d.getHours(), 2) + ':' + pad(d.getMinutes(), 2);
  var noteCell = tell.getRange(row, 16), note = String(noteCell.getValue() || '');
  if (o.state === 'settled') {
    tell.getRange(row, 13).setValue(true);
    noteCell.setValue((note ? note + ' | ' : '') + 'Makse laekus ' + stamp + ' (LHV, ' + num(o.amount).toFixed(2) + ' €)');
    try {
      MailApp.sendEmail({to: NOTIFY_TO, subject: 'Makse laekus: ' + o.nr + ' – ' + num(o.amount).toFixed(2) + ' € (3d.kalvik.ee)',
        body: 'Tellimuse ' + o.nr + ' makse ' + num(o.amount).toFixed(2) + ' € laekus (LHV, ' + (o.method || '') + ').\nTabelis on "Makstud" märgitud.\n\nTabel: ' + ss.getUrl()});
    } catch (e) {}
  } else if (o.state === 'refunded') {
    tell.getRange(row, 13).setValue(false);
    noteCell.setValue((note ? note + ' | ' : '') + 'Makse tagastatud ' + stamp);
  } else {
    if (tell.getRange(row, 13).getValue() !== true) noteCell.setValue((note ? note + ' | ' : '') + 'Makse katkes ' + stamp + ' (' + o.state + ')');
  }
  return {ok: true, row: row};
}
