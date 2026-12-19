/**
 * Warenfoto & Prüfung – Server (Google Apps Script)
 * ------------------------------------------------------------
 * Datenablage im Google-Konto:
 *   - Tabelle  "Warenfoto & Prüfung – Daten"  (Benutzer, Partien, Fotos, Prüfungen, Einstellungen, Protokoll)
 *   - Ordner   "Warenfoto & Prüfung" / "Fotos" / <Partie> / PA33.jpg, PA33_1.jpg …
 *
 * Bereitstellung: Bereitstellen → Neue Bereitstellung → Web-App
 *   Ausführen als: Ich   |   Zugriff: Jeder
 * Die Oberfläche (foto.adh24.de) spricht diese Web-App per POST (JSON) an.
 * Alles wird beim ersten Aufruf automatisch eingerichtet.
 */

var VERSION = '3.3.1';
var SCHEMA = '4';
var TOKEN_TAGE = 30;            // so lange bleibt man angemeldet
var TOKEN_TAGE_MERKEN = 180;    // mit „Zugangsdaten merken“
var MAX_FEHLVERSUCHE = 5;       // danach 5 Minuten Sperre
var SPERRE_MIN = 5;
var HASH_RUNDEN = 300;

var BLATT = {
  benutzer:   { name: 'Benutzer',     kopf: ['ID','Benutzername','Name','Rolle','Aktiv','Salt','Hash','Erstellt','Geändert','Letzter Login','Fehlversuche','Gesperrt bis'] },
  partien:    { name: 'Partien',      kopf: ['Partie','Ordner-ID','Vorschau-Ordner-ID','Fotos','Nächster Index','Angelegt','Zuletzt','Angelegt von'] },
  fotos:      { name: 'Fotos',        kopf: ['Foto-ID','Partie','Dateiname','Nr','Aufnahme','Gespeichert','Benutzer','Benutzer-ID','Prüfung-ID','Datei-ID','Vorschau-ID','Client-ID','Bytes','Vorgang','Lieferant'] },
  pruefungen: { name: 'Prüfungen',    kopf: ['Prüfung-ID','Zeit','Benutzer','Benutzer-ID','Code Ware','Code Zettel','PA Ware','PA Zettel','Ergebnis','Vorgang','Art'] },
  einst:      { name: 'Einstellungen',kopf: ['Schlüssel','Wert'] },
  protokoll:  { name: 'Protokoll',    kopf: ['Zeit','Benutzer','Aktion','Details'] },
  lp:         { name: 'Lieferantenprüfungen', kopf: ['Vorgang','Lieferant','Datum','Bezeichnung','Bemerkung','Angelegt von','Benutzer-ID','Angelegt','Geändert','Geändert von','Status','Client-ID','Zettel-Dateien','Quelle'] },
  lief:       { name: 'Lieferanten',  kopf: ['ID','Name','Merkmale','Angelegt','Geändert','Geändert von'] },
  pos:        { name: 'Scanliste',    kopf: ['Pos-ID','Vorgang','Lfd','Partie','Code','Scanzeit','Benutzer','Benutzer-ID','Doppelt','Client-ID','Gelöscht','Geprüft','Geprüft von','Prüf-Code'] }
};
// Textspalten (dürfen nicht als Zahl/Datum gedeutet werden)
var TEXTSPALTEN = { partien: ['A:A'], fotos: ['A:C', 'I:L', 'N:O'], benutzer: ['A:B', 'F:G'], pruefungen: ['A:A', 'E:H', 'J:K'],
                    lp: ['A:B', 'D:E', 'G:G', 'L:N'], lief: ['A:C'], pos: ['A:B', 'D:E', 'H:J', 'N:N'] };

// Spalten (1-basiert)
var B = { id:1, login:2, name:3, rolle:4, aktiv:5, salt:6, hash:7, erstellt:8, geaendert:9, letzter:10, fehl:11, gesperrt:12 };
var P = { partie:1, ordner:2, vorschau:3, fotos:4, next:5, angelegt:6, zuletzt:7, von:8 };
var F = { id:1, partie:2, datei:3, nr:4, aufnahme:5, gespeichert:6, benutzer:7, benutzerId:8, pruefung:9, datei_id:10, vorschau_id:11, client:12, bytes:13, vorgang:14, lieferant:15 };
var R = { id:1, zeit:2, benutzer:3, benutzerId:4, codeWare:5, codeZettel:6, paWare:7, paZettel:8, ergebnis:9, vorgang:10, art:11 };
var L = { vorgang:1, lieferant:2, datum:3, bez:4, bem:5, von:6, vonId:7, angelegt:8, geaendert:9, geaendertVon:10, status:11, client:12, zettel:13, quelle:14 };
var Q = { id:1, vorgang:2, lfd:3, partie:4, code:5, zeit:6, benutzer:7, benutzerId:8, doppelt:9, client:10, geloescht:11, geprueft:12, gepruefVon:13, pruefCode:14 };

var STANDARD_EINST = {
  mailAdresse: 'thomasadh321+lhwarenkontrolle@gmail.com',   // Zettel per E-Mail (in den Einstellungen änderbar)
  praefix: 'PA',
  nullenEntfernen: 'ja',
  // Regeln werden der Reihe nach probiert; die erste Klammer-Gruppe ist die Nummer.
  regeln: JSON.stringify([
    { name: 'PA + Nummer (z. B. PA33, PA-0033, PA: 33)', muster: '(?:^|[^A-Z0-9])PA[\\s:=#._\\-]*0*([0-9]{1,12})(?![0-9])' },
    { name: 'Partie / Partienummer / Partie-Nr = Nummer', muster: 'PARTIE(?:[\\s_\\-]*(?:NUMMER|NR\\.?|NO\\.?))?[\\s:=#_\\-]*(?:PA[\\s:#._\\-]*)?0*([0-9]{1,12})(?![0-9])' },
    { name: 'Code enthält nur eine Nummer', muster: '^\\s*0*([0-9]{1,12})\\s*$' },
    { name: '8-stellige Nummer im Code', muster: '(?:^|[^0-9])([0-9]{8})(?![0-9])' }
  ]),
  fotoMaxPixel: '2000',
  fotoQualitaet: '0.85',
  // Ablauf (für alle Geräte, vom Administrator einstellbar)
  mehrfachscan: 'ja',          // Warenprüfung als Mehrfachscan (Prüfliste)
  zettelZuerst: 'nein',        // zuerst Wareneingabezettel, dann Ware scannen
  sofortFoto: 'nein',          // Vorgabe für den Haken „Sofort nach erfolgreicher Prüfung Foto machen“
  kameraNachScans: 'ja',       // nach „Fertig“ direkt mit der Fotodokumentation beginnen
  fotoKameraAuto: 'ja',        // Kamera sofort öffnen statt Frage „Foto hinzufügen?“
  fotoManuell: 'ja',           // Foto auch aus Galerie/Dateien auswählen
  fotoSpaeter: 'ja'            // Fotodokumentation überspringen / später fortsetzen
};
var SCHALTER = ['mehrfachscan', 'zettelZuerst', 'sofortFoto', 'kameraNachScans', 'fotoKameraAuto', 'fotoManuell', 'fotoSpaeter'];

/* =========================== Einstieg =========================== */

function doGet() {
  return json_({ ok: true, app: 'Warenfoto & Prüfung', version: VERSION });
}

function doPost(e) {
  var antwort;
  try {
    var req = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    antwort = { ok: true, daten: verarbeite_(req) };
  } catch (err) {
    var msg = (err && err.message) ? err.message : String(err);
    antwort = { ok: false, fehler: msg, code: (err && err.code) || 'FEHLER' };
    if (!(err && err.code)) try { protokoll_('System', 'Fehler', msg + ' ' + (err && err.stack || '')); } catch (x) {}
  }
  return json_(antwort);
}

function verarbeite_(req) {
  einrichten_();
  var a = String(req.aktion || '');

  // ---- ohne Anmeldung ----
  if (a === 'status') return { eingerichtet: alleBenutzer_().length > 0, version: VERSION };
  if (a === 'ersteinrichtung') return ersteinrichtung_(req);
  if (a === 'anmelden') return anmelden_(req);

  // ---- mit Anmeldung ----
  var u = pruefeToken_(req.token);
  switch (a) {
    case 'ich':               return { benutzer: oeffentlich_(u), einstellungen: einstellungenFuerApp_() };
    case 'eigenesPasswort':   return eigenesPasswort_(u, req);
    case 'pruefungSpeichern': return pruefungSpeichern_(u, req);
    case 'partieInfo':        return partieInfo_(normPartie_(req.partie));
    case 'fotoHochladen':     return fotoHochladen_(u, req);
    case 'partieSuchen':      return partieSuchen_(req);
    case 'fotoLaden':         return fotoLaden_(req);
    case 'letztePartien':     return letztePartien_();
    case 'lpListe':           return lpListe_();
    case 'lpSpeichern':       return lpSpeichern_(u, req);
    case 'lpLaden':           return lpLaden_(req.vorgang);
    case 'lpZettel':          return lpZettel_(u, req);
    case 'lpPositionLoeschen':return lpPositionLoeschen_(u, req);
    case 'lpWare':            return lpWare_(u, req);
    case 'lpLoeschen':        return lpLoeschen_(u, req);
    case 'lpListeLeeren':     return lpListeLeeren_(u, req);
    case 'pruefungLoeschen':  return pruefungLoeschen_(u, req);
    case 'fotoLoeschen':      return fotoLoeschen_(u, req);
    case 'lpSucheCodes':      return lpSucheCodes_(req);
    case 'lpZettelAblegen':   return lpZettelAblegen_(u, req);
    case 'zettelLaden':       return zettelLaden_(req);
    case 'lpZettelLoeschen':  return lpZettelLoeschen_(u, req);
    case 'lpOffenAlle':       return lpOffenAlle_();
    case 'lpFotos':           return lpFotos_(req);
    case 'lieferantenListe':  return lieferantenListe_();
    case 'lieferantSpeichern':return lieferantSpeichern_(u, req);
    case 'lieferantLoeschen': return lieferantLoeschen_(u, req);
    case 'eingangListe':      return eingangListe_();
    case 'mailAbrufen':       return mailAbholen_(true);
    case 'eingangNehmen':     return eingangNehmen_(u, req);
    case 'eingangErledigt':   return eingangErledigt_(u, req);
    case 'eingangZurueck':    return eingangZurueck_(req);
  }
  // ---- nur Administrator ----
  if (u.rolle !== 'Administrator') throw fehler_('Keine Berechtigung.', 'RECHTE');
  switch (a) {
    case 'benutzerListe':         return benutzerListe_();
    case 'benutzerSpeichern':     return benutzerSpeichern_(u, req);
    case 'passwortZuruecksetzen': return passwortZuruecksetzen_(u, req);
    case 'einstellungenSpeichern':return einstellungenSpeichern_(u, req);
    case 'uebersicht':            return uebersicht_();
  }
  throw fehler_('Unbekannte Aktion: ' + a, 'AKTION');
}

/* =========================== Einrichtung =========================== */

function einrichten_() {
  var props = PropertiesService.getScriptProperties(), alle = props.getProperties();
  if (alle.SS_ID && alle.FOTO_ORDNER_ID && alle.GEHEIM && alle.SCHEMA === SCHEMA) return;
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    if (!props.getProperty('GEHEIM')) props.setProperty('GEHEIM', Utilities.getUuid() + Utilities.getUuid());
    if (!props.getProperty('SS_ID')) {
      var ss = SpreadsheetApp.create('Warenfoto & Prüfung – Daten');
      Object.keys(BLATT).forEach(function (k) {
        var sh = ss.insertSheet(BLATT[k].name);
        sh.getRange(1, 1, 1, BLATT[k].kopf.length).setValues([BLATT[k].kopf]).setFontWeight('bold');
        sh.setFrozenRows(1);
      });
      var erstes = ss.getSheets()[0];
      if (Object.keys(BLATT).map(function (k) { return BLATT[k].name; }).indexOf(erstes.getName()) < 0) ss.deleteSheet(erstes);
      // Text-Format für Spalten, die nicht als Zahl/Datum interpretiert werden dürfen
      Object.keys(TEXTSPALTEN).forEach(function (k) { TEXTSPALTEN[k].forEach(function (b) { ss.getSheetByName(BLATT[k].name).getRange(b).setNumberFormat('@'); }); });
      var e = ss.getSheetByName(BLATT.einst.name);
      Object.keys(STANDARD_EINST).forEach(function (k) { e.appendRow([k, STANDARD_EINST[k]]); });
      props.setProperty('SS_ID', ss.getId());
    }
    if (!props.getProperty('FOTO_ORDNER_ID')) {
      var haupt = DriveApp.createFolder('Warenfoto & Prüfung');
      var fotos = haupt.createFolder('Fotos');
      props.setProperty('HAUPT_ORDNER_ID', haupt.getId());
      props.setProperty('FOTO_ORDNER_ID', fotos.getId());
      try { DriveApp.getFileById(props.getProperty('SS_ID')).moveTo(haupt); } catch (x) {}
    }
    if (props.getProperty('SCHEMA') !== SCHEMA) { schemaErgaenzen_(); ordnerErgaenzen_(); props.setProperty('SCHEMA', SCHEMA); }
  } finally { lock.releaseLock(); }
}

/** Ordner für Zettel und den Eingang (Warenprogramm/WhatsApp speichern dorthin) */
function ordnerErgaenzen_() {
  var props = PropertiesService.getScriptProperties();
  var haupt = DriveApp.getFolderById(props.getProperty('HAUPT_ORDNER_ID'));
  var unter = function (eltern, name, key) {
    var id = props.getProperty(key);
    if (id) { try { DriveApp.getFolderById(id); return; } catch (x) {} }
    var it = eltern.getFoldersByName(name);
    props.setProperty(key, (it.hasNext() ? it.next() : eltern.createFolder(name)).getId());
  };
  unter(haupt, 'Zettel', 'ZETTEL_ORDNER_ID');
  unter(haupt, 'Eingang', 'EINGANG_ORDNER_ID');
  var eingang = DriveApp.getFolderById(props.getProperty('EINGANG_ORDNER_ID'));
  unter(eingang, 'in Arbeit', 'ARBEIT_ORDNER_ID');
  unter(eingang, 'erledigt', 'ERLEDIGT_ORDNER_ID');
}
function ordner_(key) { return DriveApp.getFolderById(PropertiesService.getScriptProperties().getProperty(key)); }

/**
 * Bringt eine bestehende Tabelle auf den neuen Stand, ohne vorhandene Daten anzufassen:
 * fehlende Blätter werden angelegt, fehlende Spaltenköpfe rechts angehängt.
 */
function schemaErgaenzen_() {
  var ss = ss_();
  Object.keys(BLATT).forEach(function (k) {
    var sh = ss.getSheetByName(BLATT[k].name), neu = false;
    if (!sh) { sh = ss.insertSheet(BLATT[k].name); sh.setFrozenRows(1); neu = true; }
    var kopf = BLATT[k].kopf, vorhanden = sh.getRange(1, 1, 1, kopf.length).getValues()[0];
    for (var i = 0; i < kopf.length; i++) {
      if (String(vorhanden[i] || '') === '') sh.getRange(1, i + 1).setValue(kopf[i]).setFontWeight('bold');
    }
    (TEXTSPALTEN[k] || []).forEach(function (b) { try { sh.getRange(b).setNumberFormat('@'); } catch (x) {} });
    if (neu) protokoll_('System', 'Blatt angelegt', BLATT[k].name);
  });
  var e = ss.getSheetByName(BLATT.einst.name), n = e.getLastRow() - 1;
  var da = {};
  if (n > 0) e.getRange(2, 1, n, 1).getValues().forEach(function (r) { da[String(r[0])] = true; });
  Object.keys(STANDARD_EINST).forEach(function (k) { if (!da[k]) e.appendRow([k, STANDARD_EINST[k]]); });
  SpreadsheetApp.flush();
  try { CacheService.getScriptCache().remove('einst'); } catch (x) {}
}

var _ss = null;
function ss_() { return _ss || (_ss = SpreadsheetApp.openById(PropertiesService.getScriptProperties().getProperty('SS_ID'))); }
function blatt_(k) { return ss_().getSheetByName(BLATT[k].name); }

/* =========================== Benutzer & Anmeldung =========================== */

function anzahlBenutzer_() { return Math.max(0, blatt_('benutzer').getLastRow() - 1); }

function alleBenutzer_() {
  var cache = CacheService.getScriptCache();
  var c = cache.get('benutzer');
  if (c) return JSON.parse(c);
  var sh = blatt_('benutzer');
  var n = sh.getLastRow() - 1;
  var liste = [];
  if (n > 0) {
    sh.getRange(2, 1, n, BLATT.benutzer.kopf.length).getValues().forEach(function (r, i) {
      if (!r[B.id - 1]) return;
      liste.push({
        zeile: i + 2, id: String(r[B.id - 1]), login: String(r[B.login - 1]), name: String(r[B.name - 1]),
        rolle: String(r[B.rolle - 1]), aktiv: r[B.aktiv - 1] === true || String(r[B.aktiv - 1]).toUpperCase() === 'TRUE' || r[B.aktiv - 1] === 'ja',
        salt: String(r[B.salt - 1]), hash: String(r[B.hash - 1]),
        letzter: datumIso_(r[B.letzter - 1]), fehl: Number(r[B.fehl - 1]) || 0, gesperrt: datumMs_(r[B.gesperrt - 1])
      });
    });
  }
  try { cache.put('benutzer', JSON.stringify(liste), 120); } catch (x) {}
  return liste;
}
function benutzerCacheLeeren_() { CacheService.getScriptCache().remove('benutzer'); }

function oeffentlich_(u) { return { id: u.id, benutzername: u.login, name: u.name, rolle: u.rolle, aktiv: u.aktiv, letzterLogin: u.letzter || '' }; }

function hashPw_(pw, salt) {
  var h = Utilities.computeHmacSha256Signature(String(pw), String(salt));
  for (var i = 0; i < HASH_RUNDEN; i++) h = Utilities.computeHmacSha256Signature(h, Utilities.newBlob(String(salt)).getBytes());
  return Utilities.base64Encode(h);
}
function pruefePasswortRegel_(pw) {
  if (!pw || String(pw).length < 4) throw fehler_('Das Passwort muss mindestens 4 Zeichen haben.', 'EINGABE');
}
function normLogin_(s) { return String(s || '').trim().toLowerCase(); }

function ersteinrichtung_(req) {
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    benutzerCacheLeeren_();
    if (anzahlBenutzer_() > 0) throw fehler_('Die App ist bereits eingerichtet.', 'EINGERICHTET');
    var login = normLogin_(req.benutzername);
    if (!/^[a-z0-9._\-]{2,40}$/.test(login)) throw fehler_('Benutzername: 2–40 Zeichen, nur Buchstaben, Zahlen, Punkt, Strich.', 'EINGABE');
    pruefePasswortRegel_(req.passwort);
    var salt = Utilities.getUuid(), jetzt = new Date();
    blatt_('benutzer').appendRow([Utilities.getUuid(), login, String(req.name || login).trim(), 'Administrator', true, salt, hashPw_(req.passwort, salt), jetzt, jetzt, '', 0, '']);
    SpreadsheetApp.flush();
    benutzerCacheLeeren_();
    protokoll_(login, 'Ersteinrichtung', 'Administrator angelegt');
  } finally { lock.releaseLock(); }
  return anmelden_({ benutzername: req.benutzername, passwort: req.passwort, merken: req.merken });
}

function anmelden_(req) {
  var login = normLogin_(req.benutzername);
  var u = alleBenutzer_().filter(function (x) { return x.login === login; })[0];
  var falsch = fehler_('Benutzername oder Passwort ist falsch.', 'LOGIN');
  if (!u) throw falsch;
  if (!u.aktiv) throw fehler_('Dieser Benutzer ist deaktiviert.', 'LOGIN');
  if (u.gesperrt && u.gesperrt > Date.now()) throw fehler_('Zu viele Fehlversuche. Bitte in ein paar Minuten erneut versuchen.', 'LOGIN');
  var sh = blatt_('benutzer');
  if (hashPw_(req.passwort || '', u.salt) !== u.hash) {
    var f = u.fehl + 1;
    sh.getRange(u.zeile, B.fehl).setValue(f >= MAX_FEHLVERSUCHE ? 0 : f);
    if (f >= MAX_FEHLVERSUCHE) sh.getRange(u.zeile, B.gesperrt).setValue(new Date(Date.now() + SPERRE_MIN * 60000));
    benutzerCacheLeeren_();
    throw falsch;
  }
  sh.getRange(u.zeile, B.letzter, 1, 3).setValues([[new Date(), 0, '']]);
  benutzerCacheLeeren_();
  return { token: erzeugeToken_(u, req.merken ? TOKEN_TAGE_MERKEN : TOKEN_TAGE), benutzer: oeffentlich_(u), einstellungen: einstellungenFuerApp_() };
}

function b64url_(bytes) { return Utilities.base64EncodeWebSafe(bytes).replace(/=+$/, ''); }
function signatur_(text) {
  return b64url_(Utilities.computeHmacSha256Signature(text, PropertiesService.getScriptProperties().getProperty('GEHEIM')));
}
function erzeugeToken_(u, tage) {
  var ablauf = Date.now() + (tage || TOKEN_TAGE) * 86400000;
  var teil = u.id + '|' + ablauf + '|' + u.hash.slice(0, 10);
  var t = b64url_(Utilities.newBlob(teil).getBytes());
  return t + '.' + signatur_(t);
}
function pruefeToken_(token) {
  var raus = fehler_('Bitte neu anmelden.', 'ANMELDUNG');
  if (!token || String(token).indexOf('.') < 0) throw raus;
  var p = String(token).split('.');
  if (signatur_(p[0]) !== p[1]) throw raus;
  var teil;
  try { teil = Utilities.newBlob(Utilities.base64DecodeWebSafe(p[0] + '==='.slice((p[0].length + 3) % 4))).getDataAsString().split('|'); } catch (x) { throw raus; }
  if (Number(teil[1]) < Date.now()) throw raus;
  var u = alleBenutzer_().filter(function (x) { return x.id === teil[0]; })[0];
  if (!u || !u.aktiv || u.hash.slice(0, 10) !== teil[2]) throw raus;   // Passwort geändert / deaktiviert → abmelden
  return u;
}

function eigenesPasswort_(u, req) {
  if (hashPw_(req.alt || '', u.salt) !== u.hash) throw fehler_('Das bisherige Passwort ist falsch.', 'EINGABE');
  pruefePasswortRegel_(req.neu);
  setzePasswort_(u, req.neu);
  var neu = alleBenutzer_().filter(function (x) { return x.id === u.id; })[0];
  protokoll_(u.login, 'Passwort geändert', '');
  return { token: erzeugeToken_(neu, req.merken ? TOKEN_TAGE_MERKEN : TOKEN_TAGE) };
}
function setzePasswort_(u, pw) {
  var salt = Utilities.getUuid();
  blatt_('benutzer').getRange(u.zeile, B.salt, 1, 2).setValues([[salt, hashPw_(pw, salt)]]);
  blatt_('benutzer').getRange(u.zeile, B.geaendert).setValue(new Date());
  blatt_('benutzer').getRange(u.zeile, B.fehl, 1, 2).setValues([[0, '']]);
  SpreadsheetApp.flush();
  benutzerCacheLeeren_();
}

function benutzerListe_() {
  return { benutzer: alleBenutzer_().map(oeffentlich_).sort(function (a, b) { return a.name.localeCompare(b.name, 'de'); }) };
}

function benutzerSpeichern_(admin, req) {
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    benutzerCacheLeeren_();
    var liste = alleBenutzer_();
    var login = normLogin_(req.benutzername);
    var name = String(req.name || '').trim();
    var rolle = req.rolle === 'Administrator' ? 'Administrator' : 'Benutzer';
    var aktiv = req.aktiv !== false;
    if (!/^[a-z0-9._\-]{2,40}$/.test(login)) throw fehler_('Benutzername: 2–40 Zeichen, nur Buchstaben, Zahlen, Punkt, Strich (keine Leerzeichen).', 'EINGABE');
    if (!name) throw fehler_('Bitte einen Namen eingeben.', 'EINGABE');
    var doppelt = liste.filter(function (x) { return x.login === login && x.id !== req.id; })[0];
    if (doppelt) throw fehler_('Den Benutzernamen „' + login + '“ gibt es schon.', 'EINGABE');
    var sh = blatt_('benutzer'), jetzt = new Date();
    if (req.id) {
      var u = liste.filter(function (x) { return x.id === req.id; })[0];
      if (!u) throw fehler_('Benutzer nicht gefunden.', 'EINGABE');
      var adminsDanach = liste.filter(function (x) {
        return x.id === u.id ? (rolle === 'Administrator' && aktiv) : (x.rolle === 'Administrator' && x.aktiv);
      }).length;
      if (adminsDanach < 1) throw fehler_('Es muss mindestens ein aktiver Administrator bleiben.', 'EINGABE');
      sh.getRange(u.zeile, B.login, 1, 4).setValues([[login, name, rolle, aktiv]]);
      sh.getRange(u.zeile, B.geaendert).setValue(jetzt);
      if (req.passwort) { pruefePasswortRegel_(req.passwort); setzePasswort_(u, req.passwort); }
      protokoll_(admin.login, 'Benutzer geändert', login + ' (' + rolle + (aktiv ? '' : ', deaktiviert') + ')');
    } else {
      pruefePasswortRegel_(req.passwort);
      var salt = Utilities.getUuid();
      sh.appendRow([Utilities.getUuid(), login, name, rolle, aktiv, salt, hashPw_(req.passwort, salt), jetzt, jetzt, '', 0, '']);
      protokoll_(admin.login, 'Benutzer angelegt', login + ' (' + rolle + ')');
    }
    SpreadsheetApp.flush();
    benutzerCacheLeeren_();
  } finally { lock.releaseLock(); }
  return benutzerListe_();
}

function passwortZuruecksetzen_(admin, req) {
  var u = alleBenutzer_().filter(function (x) { return x.id === req.id; })[0];
  if (!u) throw fehler_('Benutzer nicht gefunden.', 'EINGABE');
  pruefePasswortRegel_(req.passwort);
  setzePasswort_(u, req.passwort);
  protokoll_(admin.login, 'Passwort zurückgesetzt', u.login);
  return { ok: true };
}

/* =========================== Einstellungen =========================== */

function einstellungen_() {
  var cache = CacheService.getScriptCache();
  var c = cache.get('einst');
  if (c) return JSON.parse(c);
  var e = {};
  Object.keys(STANDARD_EINST).forEach(function (k) { e[k] = STANDARD_EINST[k]; });
  var sh = blatt_('einst'), n = sh.getLastRow() - 1;
  if (n > 0) sh.getRange(2, 1, n, 2).getValues().forEach(function (r) { if (r[0]) e[String(r[0])] = String(r[1]); });
  try { cache.put('einst', JSON.stringify(e), 300); } catch (x) {}
  return e;
}
function einstellungenFuerApp_() {
  var e = einstellungen_(), regeln = [];
  try { regeln = JSON.parse(e.regeln); } catch (x) { regeln = JSON.parse(STANDARD_EINST.regeln); }
  return {
    praefix: e.praefix, nullenEntfernen: e.nullenEntfernen !== 'nein', regeln: regeln,
    fotoMaxPixel: Number(e.fotoMaxPixel) || 2000, fotoQualitaet: Number(e.fotoQualitaet) || 0.85,
    ablauf: SCHALTER.reduce(function (o, k) { o[k] = String(e[k] || STANDARD_EINST[k]) === 'ja'; return o; }, {}),
    mailAdresse: String(e.mailAdresse || ''), mailKonto: mailKonto_()
  };
}
function einstellungenSpeichern_(admin, req) {
  var neu = req.einstellungen || {};
  var werte = {};
  if (neu.praefix !== undefined) {
    var pf = String(neu.praefix).trim().toUpperCase();
    if (!/^[A-Z]{0,6}$/.test(pf)) throw fehler_('Präfix: höchstens 6 Buchstaben.', 'EINGABE');
    werte.praefix = pf;
  }
  if (neu.nullenEntfernen !== undefined) werte.nullenEntfernen = neu.nullenEntfernen ? 'ja' : 'nein';
  if (neu.regeln !== undefined) {
    if (!Array.isArray(neu.regeln) || !neu.regeln.length) throw fehler_('Mindestens eine Erkennungsregel ist nötig.', 'EINGABE');
    neu.regeln.forEach(function (r) {
      try { new RegExp(r.muster, 'i'); } catch (x) { throw fehler_('Ungültiges Muster: ' + r.muster, 'EINGABE'); }
      if (!/\((?!\?)/.test(r.muster)) throw fehler_('Muster braucht eine Klammer-Gruppe ( … ) für die Nummer: ' + r.muster, 'EINGABE');
    });
    werte.regeln = JSON.stringify(neu.regeln.map(function (r) { return { name: String(r.name || '').slice(0, 80), muster: String(r.muster) }; }));
  }
  if (neu.fotoMaxPixel !== undefined) werte.fotoMaxPixel = String(Math.min(4000, Math.max(800, Number(neu.fotoMaxPixel) || 2000)));
  if (neu.fotoQualitaet !== undefined) werte.fotoQualitaet = String(Math.min(0.95, Math.max(0.5, Number(neu.fotoQualitaet) || 0.85)));
  if (neu.mailAdresse !== undefined) {
    var ma = String(neu.mailAdresse).trim().toLowerCase();
    if (ma && !/^[^\s@()"]+@[^\s@()"]+\.[a-z]{2,}$/.test(ma)) throw fehler_('Bitte eine gültige E-Mail-Adresse eingeben.', 'EINGABE');
    werte.mailAdresse = ma;
  }
  if (neu.ablauf) SCHALTER.forEach(function (k) { if (neu.ablauf[k] !== undefined) werte[k] = neu.ablauf[k] ? 'ja' : 'nein'; });
  var sh = blatt_('einst'), n = sh.getLastRow() - 1;
  var daten = n > 0 ? sh.getRange(2, 1, n, 2).getValues() : [];
  Object.keys(werte).forEach(function (k) {
    var i = -1;
    for (var j = 0; j < daten.length; j++) if (String(daten[j][0]) === k) { i = j; break; }
    if (i >= 0) sh.getRange(i + 2, 2).setValue(werte[k]); else sh.appendRow([k, werte[k]]);
  });
  SpreadsheetApp.flush();
  CacheService.getScriptCache().remove('einst');
  protokoll_(admin.login, 'Einstellungen geändert', Object.keys(werte).join(', '));
  return einstellungenFuerApp_();
}

/* =========================== Partien & Fotos =========================== */

function normPartie_(s) {
  var p = String(s || '').trim().toUpperCase().replace(/\s+/g, '');
  if (!/^[A-Z0-9][A-Z0-9\-]{0,39}$/.test(p)) throw fehler_('Ungültige Partienummer: „' + s + '“', 'EINGABE');
  return p;
}
function dateiname_(partie, idx) { return idx === 0 ? partie + '.jpg' : partie + '_' + idx + '.jpg'; }

function findeZeile_(sh, spalte, wert) {
  if (sh.getLastRow() < 2) return 0;
  var r = sh.getRange(2, spalte, sh.getLastRow() - 1, 1).createTextFinder(String(wert)).matchEntireCell(true).matchCase(true).findNext();
  return r ? r.getRow() : 0;
}
/** Alle Zeilen eines Blatts mit wert in spalte – ein einziger Lesezugriff statt einer pro Zeile. */
function zeilenMit_(k, spalte, wert) {
  wert = String(wert);
  return zeilenAlle_(k).filter(function (r) { return String(r[spalte - 1]) === wert; });
}
function findeZeilen_(sh, spalte, wert) {
  if (sh.getLastRow() < 2) return [];
  return sh.getRange(2, spalte, sh.getLastRow() - 1, 1).createTextFinder(String(wert)).matchEntireCell(true).matchCase(true).findAll()
    .map(function (r) { return r.getRow(); });
}

function partieInfo_(partie) {
  var sh = blatt_('partien'), z = findeZeile_(sh, P.partie, partie);
  if (!z) return { partie: partie, vorhanden: false, fotos: 0, naechsterDateiname: dateiname_(partie, 0) };
  var r = sh.getRange(z, 1, 1, BLATT.partien.kopf.length).getValues()[0];
  return { partie: partie, vorhanden: true, fotos: Number(r[P.fotos - 1]) || 0,
           naechsterDateiname: dateiname_(partie, Number(r[P.next - 1]) || 0), zuletzt: datumIso_(r[P.zuletzt - 1]) };
}

function pruefungSpeichern_(u, req) {
  var id = String(req.pruefungId || '').slice(0, 60);
  if (!id) throw fehler_('Prüfung-ID fehlt.', 'EINGABE');
  var sh = blatt_('pruefungen');
  if (findeZeile_(sh, 1, id)) return { doppelt: true };   // bei Wiederholung nicht doppelt speichern
  var ergebnis = req.ergebnis === 'OK' ? 'OK' : (req.ergebnis === 'ABWEICHUNG' ? 'ABWEICHUNG' : 'FEHLER');
  var art = req.art === 'MEHRFACH' ? 'MEHRFACH' : 'EINZEL';
  sh.appendRow([id, zeit_(req.zeit), u.name, u.id, String(req.codeWare || '').slice(0, 2000), String(req.codeZettel || '').slice(0, 2000),
                String(req.paWare || ''), String(req.paZettel || ''), ergebnis, '', art]);
  var markiert = [];
  if (ergebnis === 'OK' && req.paWare) try {
    markiert = lpPartieMarkieren_(u, normPartie_(req.paWare), req.zeit, req.codeWare);
    // merken, welche Lieferantenprüfung abgehakt wurde – damit Löschen den Haken wieder entfernt
    if (markiert.length) { var zz = findeZeile_(sh, R.id, id); if (zz) sh.getRange(zz, R.vorgang).setValue(markiert[0]); }
  } catch (x) {}
  return { gespeichert: true, lpMarkiert: markiert };
}
/** Eine geprüfte Partie auch in offenen Lieferantenprüfungen als „geprüft“ eintragen (egal über welchen Weg gescannt wurde). */
function lpPartieMarkieren_(u, partie, zeit, code) {
  if (!partie) return [];
  var sh = blatt_('pos'), lock = LockService.getScriptLock(), vorgaenge = {};
  lock.waitLock(30000);
  try {
    var alle = zeilenAlle_('pos'), schon = {};
    alle.forEach(function (r) { if (String(r[Q.partie - 1]) === partie && !istGeloescht_(r) && r[Q.geprueft - 1]) schon[String(r[Q.vorgang - 1])] = true; });
    for (var i = 0; i < alle.length; i++) {
      var r = alle[i], vg = String(r[Q.vorgang - 1]);
      if (String(r[Q.partie - 1]) !== partie || istGeloescht_(r) || r[Q.geprueft - 1] || schon[vg] || vorgaenge[vg]) continue;
      sh.getRange(i + 2, Q.geprueft, 1, 3).setValues([[zeit_(zeit), u.name, String(code || '').slice(0, 2000)]]);
      vorgaenge[vg] = true;
    }
    SpreadsheetApp.flush();
  } finally { lock.releaseLock(); }
  Object.keys(vorgaenge).forEach(function (vg) {        // alles geprüft → Lieferantenprüfung abschließen
    var d = lpLaden_(vg);
    if (d.zaehler.erwartet && !d.zaehler.offen && d.lp.status !== 'abgeschlossen') {
      var lz = findeZeile_(blatt_('lp'), L.vorgang, vg); if (lz) blatt_('lp').getRange(lz, L.status).setValue('abgeschlossen');
    }
  });
  return Object.keys(vorgaenge);
}

/**
 * Speichert ein Foto. Die Nummer wird unter einer Sperre vergeben,
 * damit auch bei gleichzeitigen Aufnahmen nichts doppelt vergeben oder überschrieben wird.
 * Wiederholte Sendungen (gleiche clientId) werden erkannt und nicht doppelt gespeichert.
 */
function fotoHochladen_(u, req) {
  var partie = normPartie_(req.partie);
  var clientId = String(req.clientId || '').slice(0, 60);
  if (!clientId) throw fehler_('Client-ID fehlt.', 'EINGABE');
  if (!req.bild) throw fehler_('Kein Bild empfangen.', 'EINGABE');
  var bytes = Utilities.base64Decode(String(req.bild).replace(/^data:image\/\w+;base64,/, ''));
  if (bytes.length < 1000) throw fehler_('Bild ist leer oder beschädigt.', 'EINGABE');
  var vBytes = req.vorschau ? Utilities.base64Decode(String(req.vorschau).replace(/^data:image\/\w+;base64,/, '')) : null;
  var vorgang = String(req.vorgang || '').slice(0, 40), lieferant = '';
  if (vorgang) { var lpz = findeZeile_(blatt_('lp'), L.vorgang, vorgang); if (lpz) lieferant = String(blatt_('lp').getRange(lpz, L.lieferant).getValue()); else vorgang = ''; }

  var fs = blatt_('fotos');
  var schon = findeZeile_(fs, F.client, clientId);
  if (schon) return fotoAntwort_(fs.getRange(schon, 1, 1, BLATT.fotos.kopf.length).getValues()[0], true);

  var lock = LockService.getScriptLock();
  if (!lock.tryLock(60000)) throw fehler_('Server ist gerade ausgelastet – das Foto wird automatisch erneut gesendet.', 'BESCHAEFTIGT');
  try {
    schon = findeZeile_(fs, F.client, clientId);                       // nochmals innerhalb der Sperre
    if (schon) return fotoAntwort_(fs.getRange(schon, 1, 1, BLATT.fotos.kopf.length).getValues()[0], true);

    var ps = blatt_('partien'), z = findeZeile_(ps, P.partie, partie), jetzt = new Date();
    var ordner, vorschauOrdner, idx, anzahl;
    if (!z) {
      var wurzel = DriveApp.getFolderById(PropertiesService.getScriptProperties().getProperty('FOTO_ORDNER_ID'));
      var vorhanden = wurzel.getFoldersByName(partie);                  // falls Ordner schon existiert (z. B. manuell)
      ordner = vorhanden.hasNext() ? vorhanden.next() : wurzel.createFolder(partie);
      var vv = ordner.getFoldersByName('_vorschau');
      vorschauOrdner = vv.hasNext() ? vv.next() : ordner.createFolder('_vorschau');
      ps.appendRow([partie, ordner.getId(), vorschauOrdner.getId(), 0, 0, jetzt, jetzt, u.name]);
      z = ps.getLastRow();
      idx = 0; anzahl = 0;
    } else {
      var pr = ps.getRange(z, 1, 1, BLATT.partien.kopf.length).getValues()[0];
      ordner = DriveApp.getFolderById(pr[P.ordner - 1]);
      vorschauOrdner = DriveApp.getFolderById(pr[P.vorschau - 1]);
      idx = Number(pr[P.next - 1]) || 0; anzahl = Number(pr[P.fotos - 1]) || 0;
    }
    // Niemals überschreiben: falls der Name im Ordner schon existiert, weiterzählen
    var name = dateiname_(partie, idx);
    while (ordner.getFilesByName(name).hasNext()) { idx++; name = dateiname_(partie, idx); }

    var datei = ordner.createFile(Utilities.newBlob(bytes, 'image/jpeg', name));
    var vorschauId = '';
    if (vBytes && vBytes.length > 200) vorschauId = vorschauOrdner.createFile(Utilities.newBlob(vBytes, 'image/jpeg', name)).getId();

    var zeile = [Utilities.getUuid(), partie, name, idx, zeit_(req.aufnahme), jetzt, u.name, u.id,
                 String(req.pruefungId || ''), datei.getId(), vorschauId, clientId, bytes.length, vorgang, lieferant];
    fs.appendRow(zeile);
    ps.getRange(z, P.fotos, 1, 2).setValues([[anzahl + 1, idx + 1]]);
    ps.getRange(z, P.zuletzt).setValue(jetzt);
    SpreadsheetApp.flush();
    return fotoAntwort_(zeile, false);
  } finally { lock.releaseLock(); }
}
function fotoAntwort_(r, doppelt) {
  return { fotoId: String(r[F.id - 1]), partie: String(r[F.partie - 1]), dateiname: String(r[F.datei - 1]), nr: Number(r[F.nr - 1]),
           aufnahme: datumIso_(r[F.aufnahme - 1]), benutzer: String(r[F.benutzer - 1]), schonVorhanden: doppelt };
}

function partieSuchen_(req) {
  var eingabe = String(req.partie || '').trim().toUpperCase().replace(/\s+/g, '');
  if (!eingabe) throw fehler_('Bitte eine Partienummer eingeben.', 'EINGABE');
  var ps = blatt_('partien');
  var z = /^[A-Z0-9][A-Z0-9\-]{0,39}$/.test(eingabe) ? findeZeile_(ps, P.partie, eingabe) : 0;
  if (!z) {
    // Vorschläge: Partien, die die Eingabe enthalten
    var vorschlaege = [];
    if (ps.getLastRow() > 1 && eingabe.length >= 1) {
      var treffer = ps.getRange(2, P.partie, ps.getLastRow() - 1, 1).createTextFinder(eingabe).matchEntireCell(false).findAll();
      for (var i = 0; i < treffer.length && vorschlaege.length < 30; i++) vorschlaege.push(String(treffer[i].getValue()));
    }
    var vg = /^[A-Z0-9][A-Z0-9\-]{0,39}$/.test(eingabe) ? vorgaengeZuPartie_(eingabe) : [];
    return { partie: eingabe, gefunden: false, vorschlaege: vorschlaege, fotos: [], vorgaenge: vg };
  }
  var fotos = zeilenMit_('fotos', F.partie, eingabe).map(function (r) {
    return { id: String(r[F.id - 1]), dateiname: String(r[F.datei - 1]), nr: Number(r[F.nr - 1]), aufnahme: datumIso_(r[F.aufnahme - 1]),
             benutzer: String(r[F.benutzer - 1]), vorschauId: String(r[F.vorschau_id - 1]), dateiId: String(r[F.datei_id - 1]) };
  }).sort(function (a, b) { return a.nr - b.nr; });
  var mitBild = req.mitVorschau !== false;
  fotos.forEach(function (f) {
    if (mitBild) {
      try { f.vorschau = Utilities.base64Encode(DriveApp.getFileById(f.vorschauId || f.dateiId).getBlob().getBytes()); }
      catch (x) { f.vorschau = ''; }
    }
    delete f.vorschauId; delete f.dateiId;
  });
  return { partie: eingabe, gefunden: true, fotos: fotos, vorgaenge: vorgaengeZuPartie_(eingabe) };
}

function fotoLaden_(req) {
  var fs = blatt_('fotos'), z = findeZeile_(fs, F.id, String(req.id || ''));
  if (!z) throw fehler_('Foto nicht gefunden.', 'EINGABE');
  var r = fs.getRange(z, 1, 1, BLATT.fotos.kopf.length).getValues()[0];
  return { id: String(r[F.id - 1]), dateiname: String(r[F.datei - 1]), bild: Utilities.base64Encode(DriveApp.getFileById(r[F.datei_id - 1]).getBlob().getBytes()) };
}

function letztePartien_() {
  var ps = blatt_('partien'), n = ps.getLastRow() - 1;
  if (n < 1) return { partien: [] };
  var von = Math.max(2, ps.getLastRow() - 499);
  var daten = ps.getRange(von, 1, ps.getLastRow() - von + 1, BLATT.partien.kopf.length).getValues();
  var liste = daten.map(function (r) { return { partie: String(r[P.partie - 1]), fotos: Number(r[P.fotos - 1]) || 0, zuletzt: datumIso_(r[P.zuletzt - 1]) }; })
    .sort(function (a, b) { return a.zuletzt < b.zuletzt ? 1 : -1; }).slice(0, 12);
  return { partien: liste };
}

function uebersicht_() {
  var heute = Utilities.formatDate(new Date(), 'Europe/Berlin', 'yyyy-MM-dd');
  var pr = blatt_('pruefungen'), n = pr.getLastRow() - 1, ok = 0, abw = 0;
  if (n > 0) {
    var von = Math.max(2, pr.getLastRow() - 1999);
    pr.getRange(von, 2, pr.getLastRow() - von + 1, 8).getValues().forEach(function (r) {
      if (!datumMs_(r[0]) || Utilities.formatDate(new Date(datumMs_(r[0])), 'Europe/Berlin', 'yyyy-MM-dd') !== heute) return;
      if (r[7] === 'OK') ok++; else if (r[7] !== 'DOPPELT') abw++;
    });
  }
  return { partien: Math.max(0, blatt_('partien').getLastRow() - 1), fotos: Math.max(0, blatt_('fotos').getLastRow() - 1),
           heuteOk: ok, heuteAbweichung: abw, tabelleUrl: ss_().getUrl(),
           ordnerUrl: DriveApp.getFolderById(PropertiesService.getScriptProperties().getProperty('FOTO_ORDNER_ID')).getUrl(),
           eingangUrl: ordner_('EINGANG_ORDNER_ID').getUrl() };
}

/* =========================== Lieferantenprüfung =========================== */

function zeilenAlle_(k) {
  var sh = blatt_(k), n = sh.getLastRow() - 1;
  return n > 0 ? sh.getRange(2, 1, n, BLATT[k].kopf.length).getValues() : [];
}
function lpObjekt_(r) {
  return { vorgang: String(r[L.vorgang - 1]), lieferant: String(r[L.lieferant - 1]), datum: datumTag_(r[L.datum - 1]),
           bezeichnung: String(r[L.bez - 1]), bemerkung: String(r[L.bem - 1]), angelegtVon: String(r[L.von - 1]),
           angelegt: datumIso_(r[L.angelegt - 1]), geaendert: datumIso_(r[L.geaendert - 1]), geaendertVon: String(r[L.geaendertVon - 1]),
           status: String(r[L.status - 1] || 'offen'),
           zettel: String(r[L.zettel - 1] || '').split(',').filter(String).map(function (x) { var p = x.split('|'); return { id: p[0], typ: p[1] || '' }; }),
           quelle: String(r[L.quelle - 1] || '') };
}
function datumTag_(v) {
  if (!v) return '';
  if (v instanceof Date) return Utilities.formatDate(v, 'Europe/Berlin', 'yyyy-MM-dd');
  var t = String(v);
  return /^\d{4}-\d{2}-\d{2}/.test(t) ? t.slice(0, 10) : t;
}
function istGeloescht_(r) { var g = r[Q.geloescht - 1]; return g !== '' && g !== false && g != null; }

/** Positionen eines Vorgangs. Doppelte Partien: die erste zählt, weitere sind „doppelt“. */
function positionen_(vorgang, alle) {
  var liste = [], erste = {};
  (alle || zeilenAlle_('pos')).forEach(function (r) {
    if (String(r[Q.vorgang - 1]) !== vorgang || istGeloescht_(r)) return;
    liste.push({ id: String(r[Q.id - 1]), lfd: Number(r[Q.lfd - 1]) || 0, partie: String(r[Q.partie - 1]), code: String(r[Q.code - 1]),
                 zeit: datumIso_(r[Q.zeit - 1]), benutzer: String(r[Q.benutzer - 1]),
                 geprueft: datumIso_(r[Q.geprueft - 1]), gepruefVon: String(r[Q.gepruefVon - 1]) });
  });
  liste.sort(function (a, b) { return a.lfd - b.lfd; });
  liste.forEach(function (p) {
    if (erste[p.partie]) { p.doppelt = true; p.doppeltVon = erste[p.partie].lfd; }
    else { p.doppelt = false; erste[p.partie] = p; }
  });
  // Prüfstatus gilt für die Partie (auch wenn die Prüfung an einer doppelten Zeile vermerkt wäre)
  liste.forEach(function (p) { if (p.geprueft && erste[p.partie] && !erste[p.partie].geprueft) { erste[p.partie].geprueft = p.geprueft; erste[p.partie].gepruefVon = p.gepruefVon; } });
  return liste;
}
function zaehler_(pos) {
  var erwartet = 0, geprueft = 0;
  pos.forEach(function (p) { if (!p.doppelt) { erwartet++; if (p.geprueft) geprueft++; } });
  return { erwartet: erwartet, geprueft: geprueft, offen: erwartet - geprueft, doppelt: pos.length - erwartet };
}

function lpListe_() {
  var posAlle = zeilenAlle_('pos'), proVorgang = {};
  posAlle.forEach(function (r) { var v = String(r[Q.vorgang - 1]); (proVorgang[v] = proVorgang[v] || []).push(r); });
  var abw = {};
  zeilenAlle_('pruefungen').forEach(function (r) { var v = String(r[R.vorgang - 1] || ''); if (v && r[R.ergebnis - 1] === 'NICHT_IN_LISTE') abw[v] = (abw[v] || 0) + 1; });
  var liste = zeilenAlle_('lp').filter(function (r) { return r[L.vorgang - 1]; }).map(function (r) {
    var o = lpObjekt_(r);
    var pos = positionen_(o.vorgang, proVorgang[o.vorgang] || []), z = zaehler_(pos), wer = {};
    o.erwartet = z.erwartet; o.geprueft = z.geprueft; o.offen = z.offen; o.abweichungen = abw[o.vorgang] || 0;
    pos.forEach(function (p) { if (p.geprueft && p.gepruefVon) wer[p.gepruefVon] = true; });
    o.geprueftVon = Object.keys(wer).join(', ');
    return o;
  });
  liste.sort(function (a, b) { return (b.datum + b.angelegt).localeCompare(a.datum + a.angelegt); });
  return { liste: liste };
}

function lpSpeichern_(u, req) {
  var lieferant = String(req.lieferant || '').trim().slice(0, 120);
  var bez = String(req.bezeichnung || '').trim().slice(0, 120) || 'Wareneingang';
  var bem = String(req.bemerkung || '').trim().slice(0, 2000);
  var datum = String(req.datum || '').slice(0, 10);
  if (!lieferant) throw fehler_('Bitte den Lieferanten eingeben.', 'EINGABE');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(datum)) datum = Utilities.formatDate(new Date(), 'Europe/Berlin', 'yyyy-MM-dd');
  var status = req.status === 'abgeschlossen' ? 'abgeschlossen' : 'offen';
  var sh = blatt_('lp'), jetzt = new Date();
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var vorgang = String(req.vorgang || '');
    if (vorgang) {
      var z = findeZeile_(sh, L.vorgang, vorgang);
      if (!z) throw fehler_('Lieferantenprüfung nicht gefunden.', 'EINGABE');
      sh.getRange(z, L.lieferant, 1, 4).setValues([[lieferant, datum, bez, bem]]);
      sh.getRange(z, L.geaendert, 1, 3).setValues([[jetzt, u.name, status]]);
      protokoll_(u.login, 'Lieferantenprüfung geändert', vorgang);
    } else {
      var cid = String(req.clientId || '').slice(0, 60);
      var schon = cid ? findeZeile_(sh, L.client, cid) : 0;
      if (schon) return lpLaden_(String(sh.getRange(schon, L.vorgang).getValue()));
      var props = PropertiesService.getScriptProperties();
      var jahr = Utilities.formatDate(jetzt, 'Europe/Berlin', 'yyyy');
      var nr = (Number(props.getProperty('LP_NR_' + jahr)) || 0) + 1;
      vorgang = 'LP-' + jahr + '-' + ('000' + nr).slice(-Math.max(4, String(nr).length));
      while (findeZeile_(sh, L.vorgang, vorgang)) { nr++; vorgang = 'LP-' + jahr + '-' + ('000' + nr).slice(-Math.max(4, String(nr).length)); }
      props.setProperty('LP_NR_' + jahr, String(nr));
      sh.appendRow([vorgang, lieferant, datum, bez, bem, u.name, u.id, jetzt, jetzt, u.name, 'offen', cid, '', String(req.quelle || '').slice(0, 40)]);
      if (req.zettel) zettelSpeichern_(sh, sh.getLastRow(), vorgang, lieferant, req.zettel);
      protokoll_(u.login, 'Lieferantenprüfung angelegt', vorgang + ' ' + lieferant);
    }
    SpreadsheetApp.flush();
  } finally { lock.releaseLock(); }
  return lpLaden_(vorgang);
}

function lpLaden_(vorgang) {
  vorgang = String(vorgang || '');
  var sh = blatt_('lp'), z = findeZeile_(sh, L.vorgang, vorgang);
  if (!z) throw fehler_('Lieferantenprüfung nicht gefunden.', 'EINGABE');
  var lp = lpObjekt_(sh.getRange(z, 1, 1, BLATT.lp.kopf.length).getValues()[0]);
  var pos = positionen_(vorgang);
  // Fotos je Partie (gesamt, über alle Prüfungen)
  var fotos = {}, ps = blatt_('partien');
  var gesucht = {}; pos.forEach(function (p) { gesucht[p.partie] = true; });
  if (ps.getLastRow() > 1 && pos.length) ps.getRange(2, 1, ps.getLastRow() - 1, P.fotos).getValues().forEach(function (r) {
    if (gesucht[String(r[0])]) fotos[String(r[0])] = Number(r[P.fotos - 1]) || 0;
  });
  pos.forEach(function (p) { p.fotos = fotos[p.partie] || 0; });
  // Abweichende Warenscans (nicht in der Liste)
  var abw = [];
  zeilenMit_('pruefungen', R.vorgang, vorgang).forEach(function (r) {
    if (r[R.ergebnis - 1] === 'NICHT_IN_LISTE') abw.push({ id: String(r[R.id - 1]), partie: String(r[R.paWare - 1]), code: String(r[R.codeWare - 1]), zeit: datumIso_(r[R.zeit - 1]), benutzer: String(r[R.benutzer - 1]) });
  });
  var lpFotos = [];
  zeilenMit_('fotos', F.vorgang, vorgang).forEach(function (r) {
    lpFotos.push({ id: String(r[F.id - 1]), dateiname: String(r[F.datei - 1]), partie: String(r[F.partie - 1]), aufnahme: datumIso_(r[F.aufnahme - 1]), benutzer: String(r[F.benutzer - 1]), vorschauId: String(r[F.vorschau_id - 1] || r[F.datei_id - 1]) });
  });
  return { lp: lp, positionen: pos, abweichungen: abw, zaehler: zaehler_(pos), fotos: lpFotos, stand: Date.now() };
}

/** Codes vom Wareneingabezettel übernehmen. Jede erkannte Partie wird eine Zeile der Scanliste. */
function lpZettel_(u, req) {
  var vorgang = String(req.vorgang || '');
  var lsh = blatt_('lp'), lz = findeZeile_(lsh, L.vorgang, vorgang);
  if (!lz) throw fehler_('Lieferantenprüfung nicht gefunden.', 'EINGABE');
  var codes = Array.isArray(req.codes) ? req.codes.slice(0, 200) : [];
  var sh = blatt_('pos');
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var alle = zeilenAlle_('pos'), lfd = 0, vorhanden = {}, cids = {}, codesDa = {}, uebersprungen = 0;
    alle.forEach(function (r) {
      if (String(r[Q.vorgang - 1]) !== vorgang) return;
      lfd = Math.max(lfd, Number(r[Q.lfd - 1]) || 0);
      cids[String(r[Q.client - 1])] = true;
      if (!istGeloescht_(r)) { vorhanden[String(r[Q.partie - 1])] = true; codesDa[String(r[Q.code - 1])] = true; }
    });
    var neu = [], jetzt = new Date();
    codes.forEach(function (c) {
      var codeText = String(c.code || '').slice(0, 2000);
      if (cids[String(c.clientId || '').slice(0, 50) + '#0']) return;            // Wiederholung derselben Sendung
      if (codeText && codesDa[codeText]) { uebersprungen++; return; }              // jeder Code nur einmal
      codesDa[codeText] = true;
      var partien = (Array.isArray(c.partien) ? c.partien : [c.partie]).filter(function (x) { return x; });
      partien.forEach(function (pa, i) {
        var partie = normPartie_(pa), cid = String(c.clientId || Utilities.getUuid()).slice(0, 50) + '#' + i;
        if (cids[cid]) return;                       // schon übernommen (Wiederholung)
        cids[cid] = true; lfd++;
        neu.push([Utilities.getUuid(), vorgang, lfd, partie, String(c.code || '').slice(0, 2000), zeit_(c.zeit), u.name, u.id,
                  vorhanden[partie] ? 'ja' : '', cid, '', '', '', '']);
        vorhanden[partie] = true;
      });
    });
    if (neu.length) {
      sh.getRange(sh.getLastRow() + 1, 1, neu.length, BLATT.pos.kopf.length).setValues(neu);
      lsh.getRange(lz, L.geaendert, 1, 2).setValues([[jetzt, u.name]]);
      SpreadsheetApp.flush();
    }
  } finally { lock.releaseLock(); }
  var d = lpLaden_(vorgang); d.uebersprungen = uebersprungen;
  return d;
}

function lpPositionLoeschen_(u, req) {
  var sh = blatt_('pos'), z = findeZeile_(sh, Q.id, String(req.id || ''));
  if (!z) throw fehler_('Eintrag nicht gefunden.', 'EINGABE');
  var r = sh.getRange(z, 1, 1, BLATT.pos.kopf.length).getValues()[0];
  sh.getRange(z, Q.geloescht).setValue(new Date());
  protokoll_(u.login, 'Scanliste: Eintrag entfernt', r[Q.vorgang - 1] + ' ' + r[Q.partie - 1]);
  return lpLaden_(String(r[Q.vorgang - 1]));
}

/** Alle Partien aller offenen Lieferantenprüfungen – für „Warenprüfung gegen alle Zettel“. */
function lpOffenAlle_() {
  var lps = {}, liste = [];
  zeilenAlle_('lp').forEach(function (r) {
    if (String(r[L.status - 1] || 'offen') === 'abgeschlossen') return;
    lps[String(r[L.vorgang - 1])] = { vorgang: String(r[L.vorgang - 1]), lieferant: String(r[L.lieferant - 1]), datum: datumTag_(r[L.datum - 1]) };
  });
  zeilenAlle_('pos').forEach(function (r) {
    var vg = String(r[Q.vorgang - 1]);
    if (!lps[vg] || istGeloescht_(r)) return;
    liste.push({ v: vg, p: String(r[Q.partie - 1]), g: r[Q.geprueft - 1] ? 1 : 0 });
  });
  return { lps: Object.keys(lps).map(function (k) { return lps[k]; }), pos: liste, stand: Date.now() };
}

/**
 * Warenetikett gegen die Scanliste prüfen.
 * OK = Partie steht in der Liste und war noch nicht geprüft · DOPPELT = schon geprüft · NICHT_IN_LISTE = rot.
 * Wiederholte Sendungen (gleiche clientId) liefern das gespeicherte Ergebnis.
 */
function lpWare_(u, req) {
  var vorgang = String(req.vorgang || ''), cid = String(req.clientId || '').slice(0, 60);
  if (!cid) throw fehler_('Client-ID fehlt.', 'EINGABE');
  var partie = normPartie_(req.partie);
  if (!findeZeile_(blatt_('lp'), L.vorgang, vorgang)) throw fehler_('Lieferantenprüfung nicht gefunden.', 'EINGABE');
  var pr = blatt_('pruefungen'), sh = blatt_('pos'), ergebnis, lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var schon = findeZeile_(pr, R.id, cid);
    if (schon) ergebnis = String(pr.getRange(schon, R.ergebnis).getValue());
    else {
      var alle = zeilenAlle_('pos'), treffer = 0, geprueft = false;
      for (var i = 0; i < alle.length; i++) {
        var r = alle[i];
        if (String(r[Q.vorgang - 1]) !== vorgang || istGeloescht_(r) || String(r[Q.partie - 1]) !== partie) continue;
        if (r[Q.geprueft - 1]) { geprueft = true; break; }
        if (!treffer) treffer = i + 2;
      }
      ergebnis = geprueft ? 'DOPPELT' : (treffer ? 'OK' : 'NICHT_IN_LISTE');
      if (ergebnis === 'OK') sh.getRange(treffer, Q.geprueft, 1, 3).setValues([[zeit_(req.zeit), u.name, String(req.code || '').slice(0, 2000)]]);
      pr.appendRow([cid, zeit_(req.zeit), u.name, u.id, String(req.code || '').slice(0, 2000), '', partie, ergebnis === 'NICHT_IN_LISTE' ? '' : partie,
                    ergebnis, vorgang, 'LIEFERANT']);
      SpreadsheetApp.flush();
    }
  } finally { lock.releaseLock(); }
  var d = lpLaden_(vorgang);
  if (d.zaehler.erwartet && !d.zaehler.offen && d.lp.status !== 'abgeschlossen') {     // alles geprüft → fertig
    var lz = findeZeile_(blatt_('lp'), L.vorgang, vorgang);
    blatt_('lp').getRange(lz, L.status).setValue('abgeschlossen');
    d.lp.status = 'abgeschlossen'; d.fertig = true;
  }
  d.ergebnis = ergebnis; d.partie = partie;
  return d;
}

/** Lieferantenprüfung komplett löschen (Scanliste wird mit gelöscht; Fotos bleiben bei ihren Partien). */
function lpLoeschen_(u, req) {
  // eine (vorgang) oder mehrere (vorgaenge) Lieferantenprüfungen auf einmal
  var liste = Array.isArray(req.vorgaenge) ? req.vorgaenge.map(String) : [String(req.vorgang || '')];
  var lsh = blatt_('lp'), sh = blatt_('pos');
  var lock = LockService.getScriptLock(); lock.waitLock(30000);
  try {
    var weg = {}; liste.forEach(function (v) { if (v) weg[v] = true; });
    if (!Array.isArray(req.vorgaenge) && !findeZeile_(lsh, L.vorgang, liste[0])) throw fehler_('Lieferantenprüfung nicht gefunden.', 'EINGABE');
    // von unten nach oben löschen, damit sich die Zeilennummern nicht verschieben
    var pd = zeilenAlle_('pos');
    for (var i = pd.length - 1; i >= 0; i--) if (weg[String(pd[i][Q.vorgang - 1])]) sh.deleteRow(i + 2);
    var ld = zeilenAlle_('lp'), n = 0;
    for (var j = ld.length - 1; j >= 0; j--) if (weg[String(ld[j][L.vorgang - 1])]) { lsh.deleteRow(j + 2); n++; }
    SpreadsheetApp.flush();
    protokoll_(u.login, n === 1 ? 'Lieferantenprüfung gelöscht' : n + ' Lieferantenprüfungen gelöscht', Object.keys(weg).join(', ').slice(0, 900));
  } finally { lock.releaseLock(); }
  return lpListe_();
}
/** Alle Einträge der Scanliste entfernen */
function lpListeLeeren_(u, req) {
  var vorgang = String(req.vorgang || ''), sh = blatt_('pos'), jetzt = new Date();
  var lock = LockService.getScriptLock(); lock.waitLock(30000);
  try {
    findeZeilen_(sh, Q.vorgang, vorgang).forEach(function (zz) { if (!sh.getRange(zz, Q.geloescht).getValue()) sh.getRange(zz, Q.geloescht).setValue(jetzt); });
    lpWiederOeffnen_([vorgang]);
    SpreadsheetApp.flush();
    protokoll_(u.login, 'Scanliste geleert', vorgang);
  } finally { lock.releaseLock(); }
  return lpLaden_(vorgang);
}
/** Einzelnen Prüfeintrag löschen (z. B. falschen Scan). War es ein „OK“, ist die Partie danach wieder offen. */
function pruefungLoeschen_(u, req) {
  // ein Eintrag (id) oder mehrere (ids, z. B. „Ganze Prüfliste löschen“)
  var ids = Array.isArray(req.ids) ? req.ids.map(String) : [String(req.id || '')];
  ids = ids.filter(String);
  var pr = blatt_('pruefungen'), sh = blatt_('pos'), vorgaenge = {}, betroffen = {}, n = 0;
  var lock = LockService.getScriptLock(); lock.waitLock(30000);
  try {
    var weg = {}; ids.forEach(function (i) { weg[i] = true; });
    var daten = pr.getLastRow() > 1 ? pr.getRange(2, 1, pr.getLastRow() - 1, BLATT.pruefungen.kopf.length).getValues() : [];
    var pos = zeilenAlle_('pos');
    for (var j = daten.length - 1; j >= 0; j--) {
      var r = daten[j];
      if (!weg[String(r[R.id - 1])]) continue;
      var vg = String(r[R.vorgang - 1] || '');
      if (vg) betroffen[vg] = true;
      if (vg && r[R.ergebnis - 1] === 'OK') {        // Haken in der Lieferantenprüfung wieder entfernen
        pos.forEach(function (p, k) {
          if (String(p[Q.vorgang - 1]) === vg && String(p[Q.partie - 1]) === String(r[R.paWare - 1]) && p[Q.geprueft - 1]) {
            sh.getRange(k + 2, Q.geprueft, 1, 3).setValues([['', '', '']]); p[Q.geprueft - 1] = '';
          }
        });
        vorgaenge[vg] = true;
      }
      pr.deleteRow(j + 2); n++;
    }
    lpWiederOeffnen_(Object.keys(vorgaenge));
    SpreadsheetApp.flush();
    if (n) protokoll_(u.login, n === 1 ? 'Prüfeintrag gelöscht' : n + ' Prüfeinträge gelöscht', ids.join(', ').slice(0, 900));
  } finally { lock.releaseLock(); }
  if (!n && ids.length === 1 && !req.ids) throw fehler_('Eintrag nicht gefunden.', 'EINGABE');
  var vs = Object.keys(betroffen);
  return vs.length === 1 && !req.ids ? lpLaden_(vs[0]) : { geloescht: n, vorgaenge: vs };
}
/** Lieferantenprüfungen, bei denen wieder etwas offen ist, auf „offen“ zurücksetzen. */
function lpWiederOeffnen_(vorgaenge) {
  if (!vorgaenge.length) return;
  var lsh = blatt_('lp');
  vorgaenge.forEach(function (vg) {
    var lz = findeZeile_(lsh, L.vorgang, vg);
    if (lz && String(lsh.getRange(lz, L.status).getValue()) === 'abgeschlossen') lsh.getRange(lz, L.status).setValue('offen');
  });
}
/** Foto löschen: Datei kommt in den Papierkorb von Google Drive (30 Tage wiederherstellbar).
    Die Nummer wird nicht neu vergeben – spätere Fotos zählen weiter, nichts wird überschrieben. */
function fotoLoeschen_(u, req) {
  var fs = blatt_('fotos');
  var lock = LockService.getScriptLock(); lock.waitLock(30000);
  try {
    var z = findeZeile_(fs, F.id, String(req.id || ''));
    if (!z && req.clientId) z = findeZeile_(fs, F.client, String(req.clientId));
    if (!z) throw fehler_('Foto nicht gefunden.', 'EINGABE');
    var r = fs.getRange(z, 1, 1, BLATT.fotos.kopf.length).getValues()[0];
    [r[F.datei_id - 1], r[F.vorschau_id - 1]].forEach(function (id) { if (id) try { DriveApp.getFileById(String(id)).setTrashed(true); } catch (x) {} });
    fs.deleteRow(z);
    var ps = blatt_('partien'), pz = findeZeile_(ps, P.partie, String(r[F.partie - 1]));
    if (pz) ps.getRange(pz, P.fotos).setValue(Math.max(0, (Number(ps.getRange(pz, P.fotos).getValue()) || 0) - 1));
    SpreadsheetApp.flush();
    protokoll_(u.login, 'Foto gelöscht', r[F.datei - 1]);
    return { geloescht: String(r[F.datei - 1]), partie: String(r[F.partie - 1]) };
  } finally { lock.releaseLock(); }
}

function vorgaengeZuPartie_(partie) {
  var ids = {};
  findeZeilen_(blatt_('pos'), Q.partie, partie).forEach(function (z) {
    var r = blatt_('pos').getRange(z, 1, 1, BLATT.pos.kopf.length).getValues()[0];
    if (!istGeloescht_(r)) ids[String(r[Q.vorgang - 1])] = true;
  });
  findeZeilen_(blatt_('fotos'), F.partie, partie).forEach(function (z) {
    var v = String(blatt_('fotos').getRange(z, F.vorgang).getValue() || ''); if (v) ids[v] = true;
  });
  var lsh = blatt_('lp');
  return Object.keys(ids).map(function (v) {
    var z = findeZeile_(lsh, L.vorgang, v);
    return z ? lpObjekt_(lsh.getRange(z, 1, 1, BLATT.lp.kopf.length).getValues()[0]) : null;
  }).filter(function (x) { return x; });
}

/* =========================== Zettel-Dateien & Eingang =========================== */

/** Zettel (Foto/PDF) im Ordner „Zettel“ ablegen und an die Lieferantenprüfung hängen */
function zettelSpeichern_(sh, zeile, vorgang, lieferant, z) {
  var mime = /pdf/i.test(z.mime || '') ? 'application/pdf' : 'image/jpeg';
  var bytes = Utilities.base64Decode(String(z.daten || '').replace(/^data:[^,]*,/, ''));
  if (bytes.length < 100) return;
  var name = vorgang + ' ' + String(lieferant).replace(/[\\/:*?"<>|]/g, ' ').slice(0, 60) + (mime === 'application/pdf' ? '.pdf' : '.jpg');
  var datei = ordner_('ZETTEL_ORDNER_ID').createFile(Utilities.newBlob(bytes, mime, name));
  var alt = String(sh.getRange(zeile, L.zettel).getValue() || '');
  sh.getRange(zeile, L.zettel).setValue((alt ? alt + ',' : '') + datei.getId() + '|' + (mime === 'application/pdf' ? 'pdf' : 'bild'));
}
function lpZettelAblegen_(u, req) {
  var sh = blatt_('lp'), z = findeZeile_(sh, L.vorgang, String(req.vorgang || ''));
  if (!z) throw fehler_('Lieferantenprüfung nicht gefunden.', 'EINGABE');
  zettelSpeichern_(sh, z, String(req.vorgang), String(sh.getRange(z, L.lieferant).getValue()), req.zettel || {});
  return lpLaden_(String(req.vorgang));
}
/** Vorschaubilder der Fotos einer Lieferantenprüfung */
function lpFotos_(req) {
  var zeilen = zeilenMit_('fotos', F.vorgang, String(req.vorgang || '')).slice(-80), liste = [];
  var cache = CacheService.getScriptCache(), ids = zeilen.map(function (r) { return String(r[F.vorschau_id - 1] || r[F.datei_id - 1]); });
  var imCache = ids.length ? cache.getAll(ids.map(function (i) { return 'vs_' + i; })) : {};
  zeilen.forEach(function (r, i) {
    var v = imCache['vs_' + ids[i]] || '';
    if (!v) {
      try { v = Utilities.base64Encode(DriveApp.getFileById(ids[i]).getBlob().getBytes()); } catch (x) {}
      if (v && v.length < 95000) try { cache.put('vs_' + ids[i], v, 21600); } catch (x) {}
    }
    liste.push({ id: String(r[F.id - 1]), dateiname: String(r[F.datei - 1]), partie: String(r[F.partie - 1]), aufnahme: datumIso_(r[F.aufnahme - 1]), benutzer: String(r[F.benutzer - 1]), vorschau: v });
  });
  return { fotos: liste };
}
/** Zettel-Datei aus einer Lieferantenprüfung entfernen (Datei in den Drive-Papierkorb). Die gescannten Codes bleiben. */
function lpZettelLoeschen_(u, req) {
  var lock = LockService.getScriptLock(); lock.waitLock(30000);
  try {
    var sh = blatt_('lp'), v = String(req.vorgang || ''), id = String(req.id || ''), z = findeZeile_(sh, L.vorgang, v);
    if (!z) throw fehler_('Lieferantenprüfung nicht gefunden.', 'EINGABE');
    var teile = String(sh.getRange(z, L.zettel).getValue() || '').split(',').filter(String);
    var rest = teile.filter(function (t) { return t.split('|')[0] !== id; });
    if (rest.length === teile.length) throw fehler_('Zettel nicht gefunden.', 'EINGABE');
    sh.getRange(z, L.zettel).setValue(rest.join(','));
    try { DriveApp.getFileById(id).setTrashed(true); } catch (x) {}
    protokoll_(u.login, 'Zettel gelöscht', v + ' · ' + id);
  } finally { lock.releaseLock(); }
  return lpLaden_(v);
}
function zettelLaden_(req) {
  var d = DriveApp.getFileById(String(req.id || ''));
  return { name: d.getName(), mime: d.getBlob().getContentType(), daten: Utilities.base64Encode(d.getBlob().getBytes()) };
}
/** Welche Lieferantenprüfung enthält diese Codes schon? (gleicher Zettel zweimal) */
function lpSucheCodes_(req) {
  var codes = {}; (req.codes || []).forEach(function (c) { codes[String(c)] = true; });
  var zaehl = {};
  zeilenAlle_('pos').forEach(function (r) { if (!istGeloescht_(r) && codes[String(r[Q.code - 1])]) zaehl[String(r[Q.vorgang - 1])] = (zaehl[String(r[Q.vorgang - 1])] || 0) + 1; });
  var best = '', n = 0; Object.keys(zaehl).forEach(function (v) { if (zaehl[v] > n) { n = zaehl[v]; best = v; } });
  return { vorgang: best, treffer: n };
}
/** Eingang: Dateien, die das Warenprogramm (oder WhatsApp über Google Drive) dort ablegt */
function eingangListe_() {
  var mail = {};
  try { mail = mailAbholen_(false); } catch (x) { mail = { fehler: String(x.message || x) }; }
  var ein = ordner_('EINGANG_ORDNER_ID'), arbeit = ordner_('ARBEIT_ORDNER_ID'), liste = [];
  // hängen gebliebene Dateien (> 10 min in Arbeit) zurücklegen
  var it = arbeit.getFiles();
  while (it.hasNext()) { var a = it.next(); if (Date.now() - datumMs_(a.getDescription()) > 600000) a.moveTo(ein); }
  it = ein.getFiles();
  while (it.hasNext() && liste.length < 30) {
    var f = it.next(), mime = mimeAusName_(f.getName(), f.getMimeType());
    if (!mime) continue;
    liste.push({ id: f.getId(), name: f.getName(), mime: mime, groesse: f.getSize() });
  }
  return { dateien: liste, url: ein.getUrl(), mail: mail };
}

/* =========================== Zettel per E-Mail =========================== */
var MAIL_LABEL = 'Warenfoto-Eingang';
function mailKonto_() {
  try { return Session.getEffectiveUser().getEmail() || ''; } catch (x) { return ''; }
}
/** Holt Anhänge (PDF/Foto) von Mails an die eingestellte Adresse in den Eingang-Ordner.
 *  Die Mails werden nicht gelöscht, nur mit dem Label „Warenfoto-Eingang“ markiert. */
function mailAbholen_(sofort) {
  var adr = String(einstellungen_().mailAdresse || '').trim().toLowerCase();
  if (!adr) return { aus: true, neu: 0 };
  var cache = CacheService.getScriptCache();
  if (!sofort && cache.get('mailZeit')) return { neu: 0 };
  cache.put('mailZeit', '1', 60);
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return { neu: 0 };
  try {
    var label = GmailApp.getUserLabelByName(MAIL_LABEL) || GmailApp.createLabel(MAIL_LABEL);
    var such = '(to:' + adr + ' OR cc:' + adr + ' OR deliveredto:' + adr + ') -label:' + MAIL_LABEL.toLowerCase() + ' newer_than:60d';
    var threads = GmailApp.search(such, 0, 20), ein = ordner_('EINGANG_ORDNER_ID'), neu = 0, mails = 0, ohne = [];
    threads.forEach(function (t) {
      t.getMessages().forEach(function (m) {
        mails++;
        var vorher = neu;
        // inline=true: Fotos, die das iPhone in den Mailtext setzt, sind „eingebettet“, nicht angehängt
        m.getAttachments({ includeInlineImages: true }).forEach(function (a) {
          var name = String(a.getName() || 'Anhang'), mime = mimeAusName_(name, a.getContentType());
          if (!mime || a.getSize() > 25 * 1024 * 1024) return;
          if (/^image/.test(mime) && a.getSize() < 30 * 1024) return;          // Logos/Signaturbilder
          if (!/\.(pdf|jpe?g|png|webp)$/i.test(name)) name += mime === 'application/pdf' ? '.pdf' : '.jpg';
          var f = ein.createFile(a.copyBlob().setContentType(mime).setName(name));
          f.setDescription('E-Mail von ' + m.getFrom() + ' – ' + m.getSubject());
          neu++;
        });
        if (neu === vorher) ohne.push(String(m.getSubject() || '(ohne Betreff)').slice(0, 60));
      });
      t.addLabel(label);
    });
    if (neu) protokoll_('E-Mail', 'Zettel per E-Mail', neu + ' Datei(en) an ' + adr);
    return { neu: neu, mails: mails, ohneAnhang: ohne };
  } finally { lock.releaseLock(); }
}
/** Dateityp aus Name/Typ bestimmen – viele Mail-Programme schicken PDFs als „application/octet-stream“. */
function mimeAusName_(name, typ) {
  typ = String(typ || '').toLowerCase(); name = String(name || '').toLowerCase();
  if (/pdf/.test(typ) || /\.pdf$/.test(name)) return 'application/pdf';
  if (/png/.test(typ) || /\.png$/.test(name)) return 'image/png';
  if (/webp/.test(typ) || /\.webp$/.test(name)) return 'image/webp';
  if (/jpe?g/.test(typ) || /\.jpe?g$/.test(name)) return 'image/jpeg';
  return '';
}
/** Einmal im Editor ausführen, um den Gmail-Zugriff zu erlauben. Ändert nichts. */
function mailZugriffErlauben() {
  Logger.log('Konto: ' + mailKonto_() + ' · Label vorhanden: ' + !!GmailApp.getUserLabelByName(MAIL_LABEL) + ' · Mails: ' + GmailApp.search('has:attachment', 0, 1).length);
}
function eingangNehmen_(u, req) {
  var lock = LockService.getScriptLock(); lock.waitLock(30000);
  try {
    var f = DriveApp.getFileById(String(req.id || '')), ein = ordner_('EINGANG_ORDNER_ID');
    var drin = false, p = f.getParents(); while (p.hasNext()) if (p.next().getId() === ein.getId()) drin = true;
    if (!drin) return { vergeben: true };                 // nimmt gerade ein anderes Gerät
    if (f.getSize() > 25 * 1024 * 1024) throw fehler_('Datei ist zu groß (über 25 MB): ' + f.getName(), 'EINGABE');
    f.setDescription(new Date().toISOString());
    f.moveTo(ordner_('ARBEIT_ORDNER_ID'));
    return { name: f.getName(), mime: mimeAusName_(f.getName(), f.getMimeType()) || f.getMimeType(), daten: Utilities.base64Encode(f.getBlob().getBytes()) };
  } finally { lock.releaseLock(); }
}
function eingangErledigt_(u, req) {
  var f = DriveApp.getFileById(String(req.id || ''));
  f.setDescription('Übernommen als ' + String(req.vorgang || '') + ' von ' + u.name);
  f.moveTo(ordner_('ERLEDIGT_ORDNER_ID'));
  protokoll_(u.login, 'Eingang übernommen', f.getName() + ' → ' + req.vorgang);
  return { ok: true };
}
function eingangZurueck_(req) {
  var f = DriveApp.getFileById(String(req.id || ''));
  f.setDescription(String(req.fehler || 'Fehler') + ' – ' + new Date().toISOString());
  f.moveTo(ordner_('ERLEDIGT_ORDNER_ID'));          // nicht lesbare Dateien nicht endlos wiederholen
  return { ok: true };
}

/* =========================== Lieferanten (Merkmale zum Wiedererkennen) =========================== */
function lieferantenListe_() {
  var liste = zeilenAlle_('lief').filter(function (r) { return r[0]; }).map(function (r) {
    return { id: String(r[0]), name: String(r[1]), merkmale: String(r[2] || '').split('|').map(function (m) { return m.trim(); }).filter(String) };
  });
  liste.sort(function (a, b) { return a.name.localeCompare(b.name, 'de'); });
  return { lieferanten: liste };
}
/** Anlegen/Ändern. Gibt es den Namen schon, werden die Merkmale ergänzt (merge: true). */
function lieferantSpeichern_(u, req) {
  var name = String(req.name || '').trim().slice(0, 120);
  if (!name) throw fehler_('Bitte einen Namen eingeben.', 'EINGABE');
  var neu = (Array.isArray(req.merkmale) ? req.merkmale : String(req.merkmale || '').split(/[,;|\n]/))
    .map(function (m) { return String(m).trim().slice(0, 60); }).filter(function (m) { return m.length >= 2; });
  var sh = blatt_('lief'), jetzt = new Date();
  var lock = LockService.getScriptLock(); lock.waitLock(30000);
  try {
    var z = req.id ? findeZeile_(sh, 1, String(req.id)) : 0;
    if (!z && req.merge) {
      var alle = zeilenAlle_('lief');
      for (var i = 0; i < alle.length; i++) if (String(alle[i][1]).toLowerCase() === name.toLowerCase()) { z = i + 2; break; }
      if (z) { name = String(sh.getRange(z, 2).getValue()); var alt = String(sh.getRange(z, 3).getValue() || '').split('|').filter(String); neu = alt.concat(neu.filter(function (m) { return alt.map(function (a) { return a.toLowerCase(); }).indexOf(m.toLowerCase()) < 0; })); }
    }
    var mm = neu.filter(function (m, i) { return neu.map(function (x) { return x.toLowerCase(); }).indexOf(m.toLowerCase()) === i; }).join('|');
    if (z) sh.getRange(z, 2, 1, 5).setValues([[name, mm, sh.getRange(z, 4).getValue() || jetzt, jetzt, u.name]]);
    else sh.appendRow([Utilities.getUuid(), name, mm, jetzt, jetzt, u.name]);
    SpreadsheetApp.flush();
    protokoll_(u.login, 'Lieferant gespeichert', name + ' (' + mm + ')');
  } finally { lock.releaseLock(); }
  return lieferantenListe_();
}
function lieferantLoeschen_(u, req) {
  var sh = blatt_('lief'), z = findeZeile_(sh, 1, String(req.id || ''));
  if (!z) throw fehler_('Lieferant nicht gefunden.', 'EINGABE');
  protokoll_(u.login, 'Lieferant gelöscht', sh.getRange(z, 2).getValue());
  sh.deleteRow(z); SpreadsheetApp.flush();
  return lieferantenListe_();
}

/* =========================== Hilfen =========================== */

function fehler_(text, code) { var e = new Error(text); e.code = code; return e; }
function json_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
function zeit_(iso) { var d = iso ? new Date(iso) : new Date(); return isNaN(d.getTime()) ? new Date() : d; }
function datumIso_(v) { if (!v) return ''; var d = v instanceof Date ? v : new Date(v); return isNaN(d.getTime()) ? '' : d.toISOString(); }
function datumMs_(v) { if (!v) return 0; var d = v instanceof Date ? v : new Date(v); return isNaN(d.getTime()) ? 0 : d.getTime(); }
function protokoll_(wer, aktion, details) {
  try { blatt_('protokoll').appendRow([new Date(), wer, aktion, String(details || '').slice(0, 1000)]); } catch (x) {}
}

/** Einmal im Editor ausführen, um Zugriffsrechte (Drive/Tabellen) zu bestätigen. */
function berechtigungenErteilen() {
  einrichten_();
  Logger.log('Tabelle: ' + ss_().getUrl());
  Logger.log('Fotos:   ' + DriveApp.getFolderById(PropertiesService.getScriptProperties().getProperty('FOTO_ORDNER_ID')).getUrl());
}
