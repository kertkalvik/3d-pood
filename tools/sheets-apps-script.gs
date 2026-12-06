/**
 * 3D pood – tellimused Google Sheetsi.
 * Cloudflare Pages funktsioon (functions/index.js) saadab iga uue tellimuse siia (POST, JSON).
 * Paigaldus: Laiendused → Apps Script → kleebi see kood → Juuruta → Uus juurutus →
 * tüüp "Veebirakendus", käivita kui "Mina", juurdepääs "Kõik". Kopeeri veebirakenduse URL
 * Cloudflare Pages keskkonnamuutujasse SHEETS_WEBHOOK_URL.
 */
var NOTIFY_TO = '3d@kalvik.ee';
var ADMIN_TO = 'kert@kalvik.ee';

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
    // teavituskiri poe postkasti
    try {
      var rowsTxt = (o.items || []).map(function (it) { return '- ' + (it.qty || 1) + ' × ' + it.name + (it.color ? ' (' + it.color + ')' : '') + ' – ' + num(it.price).toFixed(2) + ' €'; }).join('\n');
      MailApp.sendEmail({
        to: NOTIFY_TO,
        replyTo: email || NOTIFY_TO,
        subject: 'Uus tellimus ' + o.nr + ' – 3d.kalvik.ee',
        body: 'Tellimus ' + o.nr + '\n\n' + rowsTxt + '\n\nKokku: ' + num(o.total).toFixed(2) + ' € (tooted ' + num(o.subtotal).toFixed(2) + ' €, soodustus ' + num(o.discount).toFixed(2) + ' €' + (o.code ? ' ' + o.code : '') + ', tarne ' + num(o.shipping).toFixed(2) + ' €)' +
          '\n\nKlient: ' + (o.name || '') + '\nE-post: ' + email + '\nTelefon: ' + (o.tel || '') + '\nKättesaamine: ' + (o.method || '') + (o.place ? ' – ' + o.place : '') + (o.note ? '\nMärkus: ' + o.note : '') +
          '\n\nTabel: ' + ss.getUrl()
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
