// PawnLife app -> Google Sheet (v2). Vervangt de oude code in je Apps Script-project (zelfde Web-app-URL: Implementeren > Implementaties beheren > Bewerken > Nieuwe versie).
// Schrijft nu naar: App_Uitslagen, App_Games, Game_Data (A:Z + JA + sleutel) en Trofee_Log (Wins plek 1-5).
var GEHEIM = '';
function doPost(e) {
  try {
    var d = JSON.parse(e.postData.contents);
    if (GEHEIM && d.token !== GEHEIM) return uit_({ ok: false, fout: 'geheim woord klopt niet' });
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var n = d.header.length;
    var live = !!d.live;
    // 1. App_Uitslagen (oude rijen van dezelfde game eerst weg)
    var sh = ss.getSheetByName('App_Uitslagen') || ss.insertSheet('App_Uitslagen');
    if (sh.getLastRow() === 0) sh.appendRow(d.header);
    wis_(sh, 0, d.game);
    sh.getRange(sh.getLastRow() + 1, 1, d.rows.length, n).setValues(d.rows);
    // 1b. rondes-log (App_Rondes): per game opnieuw
    if (d.rounds && d.rounds.length) {
      var rs = ss.getSheetByName('App_Rondes') || ss.insertSheet('App_Rondes');
      if (rs.getLastRow() === 0) rs.appendRow(['Game', 'Ronde', 'Speler', 'Geld', 'RP', 'Kills', 'Deaths', 'Positie', 'Status']);
      wis_(rs, 0, d.game);
      rs.getRange(rs.getLastRow() + 1, 1, d.rounds.length, 9).setValues(d.rounds);
    }
    // tussenstand tijdens het spel: alleen App_Uitslagen + App_Rondes, de rest pas bij de eindstand
    if (live) return uit_({ ok: true, live: true, rijen: d.rows.length });
    // 2. App_Games
    var g = ss.getSheetByName('App_Games') || ss.insertSheet('App_Games');
    if (g.getLastRow() === 0) g.appendRow(['Ontvangen', 'Game', 'Gamemode', 'Spelers', 'Winnaar (plek 1)']);
    g.appendRow([new Date(), d.game, d.mode, d.rows.length, d.rows[0] ? d.rows[0][6] : '']);
    // 3. Game_Data: kolommen A-Z, AL = JA, AM = sleutel (game|Speler). RP/geld als afgeronde K-tekst.
    var gd = ss.getSheetByName('Game_Data');
    if (gd) {
      wis_(gd, 0, d.game);
      var rij = d.rows.map(function (r) {
        var o = r.slice(0, 26);
        o[2] = String(o[2]).replace(' (app)', '');
        if (String(o[1]).toLowerCase() === 'killer') o[1] = 'Killermode';
        [18, 19, 20, 22].forEach(function (i) { o[i] = k_(o[i]); });
        var pad = new Array(12 - 0).fill(''); // AA..AL = 12 kolommen
        pad[11] = 'JA';
        return o.concat(pad).concat([r[0] + '|' + r[6]]);
      });
      gd.getRange(gd.getLastRow() + 1, 1, rij.length, rij[0].length).setValues(rij);
    }
    // 4. Trofee_Log: Wins plek 1-5 (alleen als die game nog niet in de log staat)
    var tl = ss.getSheetByName('Trofee_Log');
    if (tl) {
      var al = tl.getRange(2, 3, Math.max(tl.getLastRow() - 1, 1), 6).getValues();
      var bestaat = al.some(function (x) { return String(x[0]) === String(d.game) && x[4] === 'Wins'; });
      if (!bestaat) {
        var dat = Utilities.formatDate(new Date(), 'Europe/Amsterdam', 'dd-MM-yyyy');
        var top = d.rows.filter(function (r) { return Number(r[23]) >= 1 && Number(r[23]) <= 5; })
          .sort(function (a, b) { return a[23] - b[23]; })
          .map(function (r) {
            return [String(r[2]).replace(' (app)', ''), '', r[0], r[5], r[4], 'Trofee', 'Wins', r[23], r[23] == 1 ? '1e plek' : r[23] + 'e plek',
              'Auto app: Wins ' + r[23] + 'e plek (' + r[1] + ')', String(r[1]).toLowerCase() === 'killer' ? 'Killermode' : r[1], dat];
          });
        if (top.length) tl.getRange(tl.getLastRow() + 1, 1, top.length, 12).setValues(top);
      }
    }
    return uit_({ ok: true, rijen: d.rows.length });
  } catch (err) {
    return uit_({ ok: false, fout: String(err) });
  }
}
function wis_(sh, kol, game) {
  var last = sh.getLastRow();
  if (last < 2) return;
  var v = sh.getRange(2, kol + 1, last - 1, 1).getValues();
  for (var i = v.length - 1; i >= 0; i--) if (String(v[i][0]) === String(game)) sh.deleteRow(i + 2);
}
function k_(x) {
  if (typeof x === 'string' && /[0-9]\s*[KkMm]$/.test(x.trim())) return x.trim().toUpperCase();
  var s = String(x).replace(/[^0-9.\-]/g, ''); var v = parseFloat(s);
  if (isNaN(v)) return x;
  return Math.abs(v) >= 1000 ? Math.round(v / 1000) + 'K' : v;
}
function doGet() { return uit_({ ok: true, tekst: 'PawnLife-ontvanger v2 werkt. Stuur een POST.' }); }
function uit_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
