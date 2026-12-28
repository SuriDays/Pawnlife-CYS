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
function doGet(e) {
  if (e && e.parameter && e.parameter.info) {
    try { return uit_(info_()); } catch (err) { return uit_({ ok: false, fout: String(err) }); }
  }
  return uit_({ ok: true, tekst: 'PawnLife-ontvanger v2 werkt. Stuur een POST.' });
}
// Alles wat de app bij het openen nodig heeft: volgend gamenummer, spelerslijst van die game, stats van games na de basis (Game 57), badges en kills-records.
var BASIS = 57; // profielen.json in de app bevat alles t/m deze game
function p_(v) {
  var s = String(v === null || v === undefined ? '' : v).trim();
  if (!s) return 0;
  var m = s.match(/^(-?[\d.,]+)\s*([KkMm]?)$/);
  if (!m) return 0;
  var n = m[1].indexOf(',') >= 0 ? parseFloat(m[1].replace(/\./g, '').replace(',', '.')) : parseFloat(m[1]);
  if (isNaN(n)) return 0;
  return n * (/[Mm]/.test(m[2]) ? 1e6 : /[Kk]/.test(m[2]) ? 1e3 : 1);
}
function info_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var gd = ss.getSheetByName('Game_Data');
  var data = gd.getRange(2, 1, gd.getLastRow() - 1, 26).getValues();
  var maxGame = 0, delta = {}, kills = [];
  data.forEach(function (r) {
    var g = Number(r[0]); if (!g) return;
    if (g > maxGame) maxGame = g;
    var k = Number(r[9]) || 0;
    if (k > 0) kills.push([k, g, String(r[5]), String(r[1])]);
    if (g <= BASIS) return;
    var n = String(r[5]); if (!n) return;
    var d = delta[n] = delta[n] || { g: 0, w: 0, top5: 0, k: 0, d: 0, att: 0, def: 0, hosp: 0, rd: 0, ap: 0, worth: 0, rp: 0, best: 0 };
    var plek = Number(r[23]) || 999;
    d.g++; if (plek === 1) d.w++; if (plek <= 5) d.top5++;
    d.k += k; d.d += Number(r[10]) || 0; d.att += Number(r[8]) || 0; d.def += Number(r[25]) || 0;
    d.hosp += Number(r[11]) || 0; d.rd += Number(r[12]) || 0; d.ap += p_(r[16]); d.worth += p_(r[17]);
    var rp = p_(r[18]); d.rp += rp; if (rp > d.best) d.best = rp;
  });
  // troffee-delta + badges uit Trofee_Log
  var tl = ss.getSheetByName('Trofee_Log'), badges = {}, first = {};
  if (tl && tl.getLastRow() > 1) {
    var t = tl.getRange(2, 1, tl.getLastRow() - 1, 12).getValues();
    t.forEach(function (r) {
      var g = Number(r[2]), n = String(r[3]), mode = String(r[10]), soort = String(r[6]);
      if (!n || !g || soort !== 'Wins') return;
      var f = first[mode];
      if (!f || g < f.g || (g === f.g && Number(r[7]) < f.plek)) first[mode] = { g: g, n: n, plek: Number(r[7]) };
      if (g > BASIS) { (delta[n] = delta[n] || { g: 0, w: 0, top5: 0, k: 0, d: 0, att: 0, def: 0, hosp: 0, rd: 0, ap: 0, worth: 0, rp: 0, best: 0 }).tr = ((delta[n] || {}).tr || 0) + 1; }
    });
    Object.keys(first).forEach(function (m) { (badges[first[m].n] = badges[first[m].n] || []).push('FIRST ever trophy in ' + m + ' (Game ' + first[m].g + ')'); });
    t.forEach(function (r) {
      var g = Number(r[2]), n = String(r[3]), mode = String(r[10]);
      if (String(r[6]) !== 'Wins' || !n || !mode || g <= BASIS) return;
      if (first[mode] && first[mode].n === n && first[mode].g === g) return;
      badges[n] = badges[n] || [];
      var tx = mode + ' trophy (Game ' + g + ', place ' + r[7] + ')';
      if (badges[n].indexOf(tx) < 0) badges[n].push(tx);
    });
  }
  // top 10 meeste kills in 1 game
  kills.sort(function (a, b) { return b[0] - a[0]; });
  var cut = kills.length >= 10 ? kills[9][0] : 1;
  kills.filter(function (x) { return x[0] >= cut; }).forEach(function (x) {
    var rank = 1 + kills.filter(function (y) { return y[0] > x[0]; }).length;
    (badges[x[2]] = badges[x[2]] || []).push(x[0] + ' kills in 1 game: #' + rank + ' of all time (Game ' + x[1] + ')');
  });
  // volgende game + spelerslijst uit tab Game_<volgende>
  var next = maxGame + 1, roster = [], mode = '';
  var gt = ss.getSheetByName('Game_' + next);
  if (gt) {
    mode = String(gt.getRange(2, 1).getValues()[0][0]).replace(/^Gamemode:\s*/i, '').trim();
    var a = gt.getRange(5, 1, Math.min(gt.getLastRow(), 130) - 4, 1).getValues(), blk = '';
    a.forEach(function (r) {
      var v = String(r[0]).trim();
      if (/^Block [A-Z]:$/.test(v)) blk = v.charAt(6);
      else if (v && blk && !/^Totaal/.test(v) && !/^(Golems|Total|Golem|Attacked|Defended|Kills|Deaths|RP|Rondes|Score)/.test(v)) roster.push([blk, v]);
      if (/^Golems:/.test(v)) blk = '';
    });
  }
  return { ok: true, next: next, basis: BASIS, roster: roster, mode: mode, delta: delta, badges: badges, t: new Date().toISOString() };
}
function uit_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
