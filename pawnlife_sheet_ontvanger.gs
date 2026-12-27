// PawnLife app -> Google Sheet. Zet dit in een NIEUW Apps Script-project dat aan jouw Sheet hangt (Extensies > Apps Script).
// Daarna: Implementeren > Nieuwe implementatie > Type: Web-app > Uitvoeren als: Ik > Toegang: Iedereen > Implementeren. Kopieer de Web-app-URL naar de game (knop SHEET).
var GEHEIM = ''; // optioneel: kies een geheim woord en vul hetzelfde in bij SHEET in de game
function doPost(e) {
  try {
    var d = JSON.parse(e.postData.contents);
    if (GEHEIM && d.token !== GEHEIM) return uit_({ ok: false, fout: 'geheim woord klopt niet' });
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sh = ss.getSheetByName('App_Uitslagen') || ss.insertSheet('App_Uitslagen');
    if (sh.getLastRow() === 0) sh.appendRow(d.header);
    // dezelfde game opnieuw gestuurd? Eerst oude rijen van die game weghalen
    var last = sh.getLastRow();
    if (last > 1) {
      var games = sh.getRange(2, 1, last - 1, 1).getValues();
      for (var i = games.length - 1; i >= 0; i--) if (String(games[i][0]) === String(d.game)) sh.deleteRow(i + 2);
    }
    sh.getRange(sh.getLastRow() + 1, 1, d.rows.length, d.header.length).setValues(d.rows);
    var g = ss.getSheetByName('App_Games') || ss.insertSheet('App_Games');
    if (g.getLastRow() === 0) g.appendRow(['Ontvangen', 'Game', 'Gamemode', 'Spelers', 'Winnaar (plek 1)']);
    g.appendRow([new Date(), d.game, d.mode, d.rows.length, d.rows[0] ? d.rows[0][6] : '']);
    if (d.rounds && d.rounds.length) {
      var r = ss.getSheetByName('App_Rondes') || ss.insertSheet('App_Rondes');
      if (r.getLastRow() === 0) r.appendRow(['Game', 'Ronde', 'Speler', 'Geld (eind ronde)', 'RP', 'Kills', 'Deaths', 'Positie (vakje)', 'Uit']);
      var lr = r.getLastRow();
      if (lr > 1) {
        var gg = r.getRange(2, 1, lr - 1, 1).getValues();
        for (var j = gg.length - 1; j >= 0; j--) if (String(gg[j][0]) === String(d.game)) r.deleteRow(j + 2);
      }
      r.getRange(r.getLastRow() + 1, 1, d.rounds.length, 9).setValues(d.rounds);
    }
    return uit_({ ok: true, rijen: d.rows.length, rondes: (d.rounds || []).length });
  } catch (err) {
    return uit_({ ok: false, fout: String(err) });
  }
}
function doGet() { return uit_({ ok: true, tekst: 'PawnLife-ontvanger werkt. Stuur een POST.' }); }
function uit_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
