/* Partienummer aus dem Inhalt eines QR-/Aztec-Codes lesen.
   Die Regeln kommen aus den Einstellungen (Administrator) und werden der Reihe nach probiert.
   Die erste Klammer-Gruppe eines Musters ist die Nummer. */
(function (global) {
  'use strict';

  function vorbereiten(text) {
    var t = String(text == null ? '' : text);
    // Steuerzeichen (z. B. GS1-Trenner) und Zeilenumbrüche als Trenner behandeln
    t = t.replace(/[\u0000-\u001f\u007f]+/g, '\n');
    // JSON-Inhalte in "SCHLÜSSEL=WERT"-Zeilen umwandeln, damit Regeln wie "Partie=33" greifen
    var s = t.trim();
    if (s.charAt(0) === '{' || s.charAt(0) === '[') {
      try {
        var zeilen = [];
        (function flach(o, pfad) {
          if (o && typeof o === 'object') { Object.keys(o).forEach(function (k) { flach(o[k], Array.isArray(o) ? pfad : k); }); }
          else zeilen.push((pfad || '') + '=' + o);
        })(JSON.parse(s), '');
        t = zeilen.join('\n') + '\n' + t;
      } catch (e) { /* kein JSON */ }
    }
    // Umlaute/ß vereinheitlichen (PARTIENUMMER, PARTIE-NR …)
    return t.toUpperCase().replace(/Ä/g, 'AE').replace(/Ö/g, 'OE').replace(/Ü/g, 'UE').replace(/ß/g, 'SS');
  }

  function nummerAufbereiten(n, e) {
    n = String(n).toUpperCase().replace(/\s+/g, '');
    if (e.nullenEntfernen !== false) n = n.replace(/^0+(?=[0-9])/, '');
    return n;
  }

  /**
   * @returns {{pa:string, nummer:string, regel:string}|{fehler:string}}
   */
  function partieAusCode(text, einst) {
    var e = einst || {};
    var praefix = (e.praefix == null ? 'PA' : String(e.praefix)).toUpperCase();
    var regeln = e.regeln || [];
    var t = vorbereiten(text);
    if (!t.trim()) return { fehler: 'Der Code ist leer.' };
    for (var i = 0; i < regeln.length; i++) {
      var re;
      try { re = new RegExp(regeln[i].muster, 'gi'); } catch (x) { continue; }
      var funde = {}, m, n = 0;
      while ((m = re.exec(t)) !== null) {
        if (m[1]) { funde[nummerAufbereiten(m[1], e)] = true; n++; }
        if (m.index === re.lastIndex) re.lastIndex++;
        if (n > 50) break;
      }
      var werte = Object.keys(funde);
      if (werte.length === 1) {
        var nr = werte[0];
        var pa = (praefix && nr.indexOf(praefix) !== 0) ? praefix + nr : nr;
        return { pa: pa, nummer: nr, regel: regeln[i].name || ('Regel ' + (i + 1)) };
      }
      if (werte.length > 1) return { fehler: 'Mehrere verschiedene Partienummern im Code gefunden (' + werte.join(', ') + ').' };
    }
    return { fehler: 'Keine Partienummer im Code gefunden.' };
  }

  /**
   * Alle Partienummern eines Codes (z. B. Wareneingabezettel mit mehreren Partien).
   * Es gilt die erste Regel, die überhaupt etwas findet.
   * @returns {{partien:string[], regel:string}|{fehler:string}}
   */
  function partienAusCode(text, einst) {
    var e = einst || {};
    var praefix = (e.praefix == null ? 'PA' : String(e.praefix)).toUpperCase();
    var regeln = e.regeln || [];
    var t = vorbereiten(text);
    if (!t.trim()) return { fehler: 'Der Code ist leer.' };
    for (var i = 0; i < regeln.length; i++) {
      var re;
      try { re = new RegExp(regeln[i].muster, 'gi'); } catch (x) { continue; }
      var liste = [], gesehen = {}, m, n = 0;
      while ((m = re.exec(t)) !== null) {
        if (m[1]) {
          var nr = nummerAufbereiten(m[1], e);
          var pa = (praefix && nr.indexOf(praefix) !== 0) ? praefix + nr : nr;
          if (!gesehen[pa]) { gesehen[pa] = true; liste.push(pa); }
          n++;
        }
        if (m.index === re.lastIndex) re.lastIndex++;
        if (n > 200) break;
      }
      if (liste.length) return { partien: liste, regel: regeln[i].name || ('Regel ' + (i + 1)) };
    }
    return { fehler: 'Keine Partienummer im Code gefunden.' };
  }

  function normPartie(s) { return String(s || '').trim().toUpperCase().replace(/\s+/g, ''); }

  var api = { partieAusCode: partieAusCode, partienAusCode: partienAusCode, normPartie: normPartie };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else global.PA = api;
})(this);
