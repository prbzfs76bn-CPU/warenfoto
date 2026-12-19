/* Warenfoto & Prüfung – App (Version 2) */
(function () {
  'use strict';
  var VERSION = '3.3.2';
  var API = (window.WF_CONFIG && window.WF_CONFIG.api) || '';
  var FORMATE = ['QRCode', 'MicroQRCode', 'Aztec', 'DataMatrix'];

  /* ================= Hilfen ================= */
  var $ = function (s, el) { return (el || document).querySelector(s); };
  var $$ = function (s, el) { return Array.prototype.slice.call((el || document).querySelectorAll(s)); };
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function uuid() { return (crypto.randomUUID ? crypto.randomUUID() : 'x' + Date.now().toString(36) + Math.random().toString(36).slice(2)); }
  function speicher(art) {
    return {
      get: function (k) { try { return JSON.parse(art.getItem('wf_' + k)); } catch (e) { return null; } },
      set: function (k, v) { try { art.setItem('wf_' + k, JSON.stringify(v)); } catch (e) {} },
      del: function (k) { try { art.removeItem('wf_' + k); } catch (e) {} }
    };
  }
  var lokal = speicher(window.localStorage), sitzung = speicher(window.sessionStorage);
  function datumZeit(iso) {
    if (!iso) return '';
    var d = new Date(iso);
    return d.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' }) + ', ' + d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }) + ' Uhr';
  }
  function uhrzeit(iso) { return iso ? new Date(iso).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : ''; }
  function tagDe(iso) { if (!iso) return ''; var p = String(iso).slice(0, 10).split('-'); return p.length === 3 ? p[2] + '.' + p[1] + '.' + p[0] : iso; }
  function heuteIso() { var d = new Date(); return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }
  function mehrzahl(n, eins, viele) { return n + ' ' + (n === 1 ? eins : viele); }
  var toastTimer;
  function toast(text, fehler) {
    var t = $('#toast'); t.textContent = text; t.className = fehler ? 'fehler' : ''; t.hidden = false;
    clearTimeout(toastTimer); toastTimer = setTimeout(function () { t.hidden = true; }, fehler ? 4500 : 2600);
  }
  var ICON = {
    haken: '<svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
    kreuz: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>',
    doppelt: '<svg viewBox="0 0 24 24"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 00-2-2H6a2 2 0 00-2 2v8a2 2 0 002 2h2"/></svg>',
    scanner: '<svg viewBox="0 0 24 24"><path d="M4 5h11l3 5v3H8l-4-4z"/><path d="M8 13l-1 6h4l1-6M15 5l1-2"/></svg>',
    kamera: '<svg viewBox="0 0 24 24"><rect x="3" y="6" width="18" height="14" rx="2"/><circle cx="12" cy="13" r="4"/><path d="M8 6l2-3h4l2 3"/></svg>',
    muell: '<svg viewBox="0 0 24 24"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg>'
  };

  /* ================= Ton & Vibration ================= */
  var audio = null;
  function audioBereit() { try { if (!audio) audio = new (window.AudioContext || window.webkitAudioContext)(); if (audio.state === 'suspended') audio.resume(); } catch (e) {} }
  document.addEventListener('pointerdown', audioBereit, { passive: true });
  document.addEventListener('keydown', audioBereit, { passive: true });
  function ton(art) {
    try {
      if (!audio) return;
      var folge = art === 'gut' ? [[880, 0, .09], [1320, .1, .16]] : art === 'schlecht' ? [[220, 0, .22], [180, .25, .35]] : art === 'warnung' ? [[660, 0, .12], [660, .18, .3]] : [[1200, 0, .07]];
      folge.forEach(function (f) {
        var o = audio.createOscillator(), g = audio.createGain();
        o.type = art === 'schlecht' ? 'square' : 'sine'; o.frequency.value = f[0];
        g.gain.setValueAtTime(.0001, audio.currentTime + f[1]);
        g.gain.exponentialRampToValueAtTime(.35, audio.currentTime + f[1] + .01);
        g.gain.exponentialRampToValueAtTime(.0001, audio.currentTime + f[2]);
        o.connect(g); g.connect(audio.destination); o.start(audio.currentTime + f[1]); o.stop(audio.currentTime + f[2] + .02);
      });
    } catch (e) {}
    try { if (navigator.vibrate) navigator.vibrate(art === 'gut' ? [60, 40, 60] : art === 'schlecht' ? [300, 100, 300, 100, 300] : art === 'warnung' ? [120, 80, 120] : 40); } catch (e) {}
  }

  /* ================= Anmeldedaten & Server ================= */
  // „Zugangsdaten merken“: Anmeldung bleibt dauerhaft auf dem Gerät (sonst nur bis die App geschlossen wird).
  // Das Passwort selbst speichert die App nie – das übernimmt der Passwort-Manager des Geräts/Browsers.
  function merkenAn() { return lokal.get('merken') !== false; }
  var Z = { token: lokal.get('token') || sitzung.get('token'), benutzer: lokal.get('benutzer'), einst: lokal.get('einst') };
  function tokenSetzen(t) {
    Z.token = t;
    lokal.del('token'); sitzung.del('token');
    if (t) (merkenAn() ? lokal : sitzung).set('token', t);
  }
  var STANDARD_ABLAUF = { mehrfachscan: true, zettelZuerst: false, sofortFoto: false, kameraNachScans: true, fotoKameraAuto: true, fotoManuell: true, fotoSpaeter: true };
  function A() { var a = (Z.einst && Z.einst.ablauf) || {}; var o = {}; Object.keys(STANDARD_ABLAUF).forEach(function (k) { o[k] = a[k] === undefined ? STANDARD_ABLAUF[k] : !!a[k]; }); return o; }
  // Geräte-Einstellungen (Scanner) – gelten nur für dieses Gerät
  var istTouch = ('ontouchstart' in window) || navigator.maxTouchPoints > 0;
  var STANDARD_GERAET = { scanner: true, autoVerbinden: true, kameraScan: istTouch, layout: 'auto' };
  function G() { var g = lokal.get('geraet') || {}; var o = {}; Object.keys(STANDARD_GERAET).forEach(function (k) { o[k] = g[k] === undefined ? STANDARD_GERAET[k] : g[k]; }); return o; }
  function gSetzen(k, v) { var g = G(); g[k] = v; lokal.set('geraet', g); if (k === 'scanner' && v) sitzung.set('scannerAn', true); }
  // „Automatische Wiederverbindung“: Scanner beim nächsten Öffnen der App sofort wieder verwenden.
  // Aus: der Scanner gilt nur für die laufende Sitzung und muss nach dem Öffnen wieder eingeschaltet werden.
  function scannerAktiv() { var g = G(); return g.scanner && (g.autoVerbinden || sitzung.get('scannerAn') === true); }

  function ApiFehler(text, code) { var e = new Error(text); e.code = code; return e; }
  function api(aktion, daten, opt) {
    opt = opt || {};
    var body = Object.assign({ aktion: aktion, token: opt.token || Z.token }, daten || {});
    var ctrl = window.AbortController ? new AbortController() : null;
    var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, opt.timeout || 90000) : null;
    return fetch(API, { method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'text/plain;charset=utf-8' }, redirect: 'follow', signal: ctrl ? ctrl.signal : undefined })
      .then(function (r) { if (!r.ok) throw ApiFehler('Server antwortet nicht (' + r.status + ').', 'NETZ'); return r.json(); },
            function () { throw ApiFehler(navigator.onLine === false ? 'Keine Internetverbindung.' : 'Server nicht erreichbar.', 'NETZ'); })
      .then(function (j) {
        if (timer) clearTimeout(timer);
        if (!j.ok) {
          if (j.code === 'ANMELDUNG' && !opt.token && !opt.stumm) abmelden('Bitte neu anmelden.');
          throw ApiFehler(j.fehler || 'Unbekannter Fehler', j.code);
        }
        return j.daten;
      }, function (e) { if (timer) clearTimeout(timer); throw e.code ? e : ApiFehler('Server nicht erreichbar.', 'NETZ'); });
  }

  /* ================= Navigation ================= */
  var TITEL = { suche: 'Partie suchen', benutzer: 'Benutzerverwaltung', einstellungen: 'Einstellungen', fertig: 'Fotodokumentation',
                lpliste: 'Lieferantenprüfung', lp: 'Lieferantenprüfung', lpzettel: 'Wareneingabezettel scannen', mehrfach: 'Mehrfachprüfung' };
  var aktuelleSeite = 'laden';
  function zeige(name) {
    $$('.seite').forEach(function (s) { s.classList.toggle('aktiv', s.id === 's-' + name); });
    aktuelleSeite = name;
    var mitKopf = !!TITEL[name];
    $('#kopf').classList.toggle('ausgeblendet', !mitKopf);
    if (mitKopf) $('#kopfTitel').textContent = TITEL[name];
    var s = $('#s-' + name); if (s) s.scrollTop = 0;
    if (['start', 'login', 'laden'].indexOf(name) < 0 && verlaufTief === 0) { history.pushState({ s: 'unter' }, ''); verlaufTief = 1; }
    scanner.seiteGewechselt();
  }
  // Eigene Verlaufseinträge, damit die Zurück-Geste (Android/Browser) innerhalb der App bleibt
  var verlaufTief = 0, popIgnorieren = 0;
  function verlaufPush() { history.pushState({ s: 'unter' }, ''); verlaufTief++; }
  window.addEventListener('popstate', function () {
    if (popIgnorieren > 0) { popIgnorieren--; return; }
    verlaufTief = Math.max(0, verlaufTief - 1);
    zurueck(true);
  });
  $('#btnZurueck').addEventListener('click', function () { zurueck(false); });
  function zurueck(vonBrowser) {
    if (!$('#zettelAnsicht').hidden) { zettelAnsichtZu(); return; }
    if (!$('#lightbox').hidden) { lightboxZu(); if (!vonBrowser && verlaufTief > 1) { popIgnorieren++; verlaufTief--; history.back(); } return; }
    if (!$('#dialog').hidden) { dialogZu(); if (vonBrowser) verlaufPush(); return; }
    if (vonBrowser && aktuelleSeite !== 'start' && aktuelleSeite !== 'login') verlaufPush();
    if (aktuelleSeite === 'frage') { $('#btnNein').click(); return; }
    if (aktuelleSeite === 'fotofrage') { dokuBeenden(); return; }
    if (aktuelleSeite === 'kamera' || aktuelleSeite === 'ergebnis') { kameraZu(); return; }
    if (aktuelleSeite === 'lp') { lpListeOeffnen(); return; }
    if (aktuelleSeite === 'lpzettel') { lpOeffnen(LP.vorgang); return; }
    if (aktuelleSeite === 'fertig' && doku && doku.opt.zurueck) { var z = doku.opt.zurueck; doku = null; z(); return; }
    if (aktuelleSeite !== 'start' && aktuelleSeite !== 'login') startseite();
  }
  function startseite() {
    kamera.stopp(); ablauf = null; doku = null; wachHalten(false);
    if (scan) scan.beenden(null);
    zeige('start');
    if (verlaufTief > 0) { popIgnorieren++; history.go(-verlaufTief); verlaufTief = 0; }
    startFussAktualisieren();
    startHinweise();
  }

  /* ================= Dialoge ================= */
  function dialog(html, beimOeffnen) {
    $('#dlgKarte').innerHTML = html; $('#dialog').hidden = false;
    if (beimOeffnen) beimOeffnen($('#dlgKarte'));
  }
  function dialogZu() { $('#dialog').hidden = true; $('#dlgKarte').innerHTML = ''; scanner.fokus(); }
  $('#dialog').addEventListener('click', function (e) { if (e.target.id === 'dialog') dialogZu(); });
  function frage(titel, text, jaText, neinText) {
    return new Promise(function (res) {
      dialog('<h2>' + esc(titel) + '</h2><p class="leise">' + esc(text) + '</p><div class="dlg-knoepfe"><button class="btn btn-primaer btn-gross" data-a="1">' + esc(jaText || 'OK') + '</button><button class="btn btn-sekundaer" data-a="0">' + esc(neinText || 'Abbrechen') + '</button></div>',
        function (k) { $$('button', k).forEach(function (b) { b.onclick = function () { dialogZu(); res(b.dataset.a === '1'); }; }); });
    });
  }

  /* ================= Anmeldung ================= */
  var setupModus = false;
  function abmelden(hinweis) {
    tokenSetzen(null);
    kamera.stopp(); ablauf = null; doku = null;
    if (scan) scan.beenden(null);
    loginZeigen(hinweis || 'Bitte anmelden');
  }
  function loginZeigen(hinweis) {
    document.body.classList.remove('admin');
    var f = $('#formLogin');
    $('#loginHinweis').textContent = setupModus ? 'Ersteinrichtung: Lege jetzt den ersten Administrator an.' : (hinweis || 'Bitte anmelden');
    $('#setupName').hidden = !setupModus;
    $('#btnLogin').textContent = setupModus ? 'Administrator anlegen' : 'Anmelden';
    f.passwort.autocomplete = setupModus ? 'new-password' : 'current-password';
    f.merken.checked = merkenAn();
    if (!f.benutzername.value && merkenAn() && lokal.get('login')) f.benutzername.value = lokal.get('login');
    $('#btnZugangLoeschen').hidden = !lokal.get('login');
    $('#loginFehler').textContent = '';
    zeige('login');
    // Browser mit Passwort-Speicher (Chrome, Edge): gespeicherte Zugangsdaten anbieten
    if (!setupModus && merkenAn() && window.PasswordCredential && navigator.credentials && !f.passwort.value) {
      navigator.credentials.get({ password: true, mediation: 'optional' }).then(function (c) {
        if (c && c.password && aktuelleSeite === 'login') { f.benutzername.value = c.id; f.passwort.value = c.password; }
      }).catch(function () {});
    }
  }
  $('#formLogin').addEventListener('submit', function (e) {
    e.preventDefault();
    var f = e.target, b = $('#btnLogin');
    b.disabled = true; $('#loginFehler').textContent = '';
    var merken = f.merken.checked;
    lokal.set('merken', merken);
    var daten = { benutzername: f.benutzername.value, passwort: f.passwort.value, name: f.name.value, merken: merken };
    api(setupModus ? 'ersteinrichtung' : 'anmelden', daten, { stumm: true }).then(function (d) {
      setupModus = false;
      if (merken) {
        lokal.set('login', d.benutzer.benutzername);
        if (window.PasswordCredential && navigator.credentials) {
          try { navigator.credentials.store(new window.PasswordCredential({ id: d.benutzer.benutzername, password: f.passwort.value, name: d.benutzer.name })).catch(function () {}); } catch (x) {}
        }
      } else lokal.del('login');
      f.passwort.value = '';
      angemeldet(d);
    }).catch(function (err) { $('#loginFehler').textContent = err.message; }).then(function () { b.disabled = false; });
  });
  function zugangsdatenLoeschen() {
    lokal.del('login'); lokal.set('merken', false);
    $('#formLogin').benutzername.value = ''; $('#formLogin').passwort.value = '';
    if (navigator.credentials && navigator.credentials.preventSilentAccess) navigator.credentials.preventSilentAccess().catch(function () {});
    if (Z.token) { var t = Z.token; tokenSetzen(t); }   // Anmeldung gilt jetzt nur noch bis zum Schließen der App
  }
  $('#btnZugangLoeschen').addEventListener('click', function () {
    zugangsdatenLoeschen();
    $('#btnZugangLoeschen').hidden = true; $('#formLogin').merken.checked = false;
    toast('Gespeicherte Zugangsdaten gelöscht.');
  });
  function angemeldet(d) {
    if (d.token) tokenSetzen(d.token);
    Z.benutzer = d.benutzer; lokal.set('benutzer', d.benutzer);
    Z.einst = d.einstellungen; lokal.set('einst', d.einstellungen);
    document.body.classList.toggle('admin', Z.benutzer.rolle === 'Administrator');
    $('#startBenutzer').textContent = Z.benutzer.name + (Z.benutzer.rolle === 'Administrator' ? ' · Administrator' : '');
    kachelText();
    api('lpListe', {}, { stumm: true }).then(function (d) { LP.liste = d.liste; lokal.set('lpListe', d.liste.slice(0, 200)); kachelText(); }).catch(function () {});
    if (aktuelleSeite === 'laden' || aktuelleSeite === 'login') startseite(); else startHinweise();
    warteschlange.anstossen();
    lieferantenLaden().then(function () { eingangPruefen(false); geoeffneteDateien(); setTimeout(function () { nachZuordnen(false); }, 3000); setTimeout(function () { pdfjs().catch(function () {}); }, 5000); });
  }

  /* ================= Startseite ================= */
  $$('.kachel').forEach(function (k) {
    k.addEventListener('click', function () {
      var z = k.dataset.ziel;
      audioBereit();
      if (z === 'pruefung') pruefungKachel();
      else if (z === 'lieferant') lpListeOeffnen();
      else if (z === 'suche') sucheOeffnen();
      else if (z === 'benutzer') benutzerOeffnen();
      else if (z === 'einstellungen') einstellungenOeffnen();
    });
  });
  function startFussAktualisieren() {
    var heute = new Date().toDateString(), z = lokal.get('zaehler') || {};
    var n = z.tag === heute ? z.n : 0;
    $('#startFuss').textContent = n ? 'Heute auf diesem Gerät: ' + mehrzahl(n, 'Prüfung', 'Prüfungen') : '';
  }
  function zaehlerPlus() {
    var heute = new Date().toDateString(), z = lokal.get('zaehler') || {};
    lokal.set('zaehler', { tag: heute, n: (z.tag === heute ? z.n : 0) + 1 });
  }
  /** Hinweise auf der Startseite: unterbrochene Arbeit fortsetzen, App installieren */
  function startHinweise() {
    var h = [], m = lokal.get('mehrfach'), o = lokal.get('dokuOffen');
    if (eingang.zahl) h.push('<button class="hinweis hinweis-eingang" data-h="eingang">' + ICON.kamera + '<span><b>' + mehrzahl(eingang.zahl, 'Zettel', 'Zettel') + ' im Eingang</b><small>Antippen – wird automatisch als Lieferantenprüfung übernommen</small></span></button>');
    if (m && m.items && m.items.length) h.push('<div class="hinweis-zeile"><button class="hinweis" data-h="mehrfach">' + ICON.scanner + '<span><b>Mehrfachprüfung fortsetzen</b><small>' + mehrzahl(m.items.length, 'Artikel', 'Artikel') + ' in der Prüfliste</small></span></button><button class="hinweis-weg" data-h="mehrfachweg" aria-label="Löschen">' + ICON.muell + '</button></div>');
    if (o && o.items && o.items.length) h.push('<div class="hinweis-zeile"><button class="hinweis" data-h="doku">' + ICON.kamera + '<span><b>Fotodokumentation fortsetzen</b><small>' + mehrzahl(o.items.length, 'Artikel', 'Artikel') + ' noch ohne Fotos' + (o.lieferant ? ' · ' + esc(o.lieferant) : '') + '</small></span></button><button class="hinweis-weg" data-h="dokuweg" aria-label="Löschen">' + ICON.muell + '</button></div>');
    $('#startHinweise').innerHTML = h.join('');
    $$('#startHinweise [data-h]').forEach(function (b) {
      b.onclick = function (e) {
        e.stopPropagation();
        var x = b.dataset.h;
        if (x === 'mehrfach') mehrfachOeffnen();
        if (x === 'eingang') lpListeOeffnen();
        if (x === 'doku') dokuFortsetzen();
        if (x === 'installzu') { lokal.set('installAus', true); startHinweise(); }
        if (x === 'mehrfachweg') frage('Prüfliste löschen?', 'Die unterbrochene Mehrfachprüfung wird gelöscht.', 'Löschen').then(function (j) { if (j) { lokal.del('mehrfach'); startHinweise(); } });
        if (x === 'dokuweg') frage('Offene Fotodokumentation löschen?', 'Die gemerkten Artikel ohne Fotos werden verworfen.', 'Löschen').then(function (j) { if (j) { lokal.del('dokuOffen'); startHinweise(); } });
        if (x === 'install' && installEreignis) { installEreignis.prompt(); installEreignis.userChoice.then(function () { installEreignis = null; startHinweise(); }); }
      };
    });
  }
  var installEreignis = null;
  window.addEventListener('beforeinstallprompt', function (e) { e.preventDefault(); installEreignis = e; if (aktuelleSeite === 'start') startHinweise(); });

  $('#btnMenue').addEventListener('click', function () {
    dialog('<h2>' + esc(Z.benutzer.name) + '</h2><p class="leise">' + esc(Z.benutzer.benutzername) + ' · ' + esc(Z.benutzer.rolle) + '</p>' +
      '<button class="menue-eintrag" data-m="pw"><svg viewBox="0 0 24 24"><rect x="4" y="10" width="16" height="11" rx="2"/><path d="M8 10V7a4 4 0 018 0v3"/></svg>Passwort ändern</button>' +
      '<button class="menue-eintrag" data-m="neu"><svg viewBox="0 0 24 24"><path d="M20 12a8 8 0 11-2.3-5.7M20 4v5h-5"/></svg>App neu laden</button>' +
      (lokal.get('login') ? '<button class="menue-eintrag" data-m="zugang"><svg viewBox="0 0 24 24"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg>Gespeicherte Zugangsdaten löschen</button>' : '') +
      '<button class="menue-eintrag" data-m="aus"><svg viewBox="0 0 24 24"><path d="M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10"/></svg>Abmelden</button>' +
      '<p class="leise" style="text-align:center;font-size:13px;margin-top:16px">Version ' + VERSION + '</p>',
      function (k) {
        $$('[data-m]', k).forEach(function (b) {
          b.onclick = function () {
            var m = b.dataset.m; dialogZu();
            if (m === 'aus') warteschlange.anzahl().then(function (n) {
              if (!n) return abmelden('Abgemeldet.');
              frage('Noch nicht alles gespeichert', n + ' Eintrag/Einträge (Fotos/Scans) werden noch gesendet. Sie bleiben auf dem Gerät und werden nach der nächsten Anmeldung dieses Benutzers gesendet.', 'Trotzdem abmelden').then(function (j) { if (j) abmelden('Abgemeldet.'); });
            });
            if (m === 'neu') location.reload();
            if (m === 'pw') passwortDialog();
            if (m === 'zugang') { zugangsdatenLoeschen(); toast('Gespeicherte Zugangsdaten gelöscht. Beim nächsten Öffnen ist eine Anmeldung nötig.'); }
          };
        });
      });
  });
  function passwortDialog() {
    dialog('<h2>Passwort ändern</h2><form id="fPw"><label>Bisheriges Passwort<input type="password" name="alt" autocomplete="current-password" required></label>' +
      '<label>Neues Passwort (mind. 4 Zeichen)<input type="password" name="neu" autocomplete="new-password" minlength="4" required></label>' +
      '<p class="fehlertext" id="pwFehler"></p><div class="dlg-knoepfe"><button class="btn btn-primaer btn-gross">Speichern</button><button type="button" class="btn btn-sekundaer" id="pwAbbr">Abbrechen</button></div></form>',
      function (k) {
        $('#pwAbbr', k).onclick = dialogZu;
        $('#fPw', k).onsubmit = function (e) {
          e.preventDefault();
          api('eigenesPasswort', { alt: e.target.alt.value, neu: e.target.neu.value, merken: merkenAn() }).then(function (d) {
            tokenSetzen(d.token); dialogZu(); toast('Passwort geändert.');
          }).catch(function (err) { $('#pwFehler').textContent = err.message; });
        };
      });
  }

  /* ================= Bildschirm wach halten ================= */
  var wakeLock = null;
  function wachHalten(an) {
    try {
      if (an && 'wakeLock' in navigator && !wakeLock) navigator.wakeLock.request('screen').then(function (w) { wakeLock = w; w.addEventListener('release', function () { wakeLock = null; }); }).catch(function () {});
      if (!an && wakeLock) { wakeLock.release(); wakeLock = null; }
    } catch (e) {}
  }
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible' && (ablauf || scan || doku)) { wachHalten(true); if (aktuelleSeite === 'kamera' && kamera.soll) kamera.start().catch(function () {}); }
    if (document.visibilityState === 'visible') scanner.fokus();
  });

  /* ================= Kamera ================= */
  var video = $('#video');
  var kamera = {
    stream: null, track: null, zoomAn: false, lichtAn: false, soll: false,
    start: function () {
      var self = this; self.soll = true;
      if (self.stream && self.track && self.track.readyState === 'live') { if (video.srcObject !== self.stream) video.srcObject = self.stream; return video.play().catch(function () {}); }
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return Promise.reject(new Error('Kamera wird von diesem Browser nicht unterstützt.'));
      return navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } } })
        .catch(function () { return navigator.mediaDevices.getUserMedia({ audio: false, video: true }); })
        .then(function (s) {
          if (!self.soll) { s.getTracks().forEach(function (t) { t.stop(); }); return; }
          self.stream = s; self.track = s.getVideoTracks()[0];
          video.srcObject = s;
          try { self.track.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }).catch(function () {}); } catch (e) {}
          var cap = {};
          try { cap = self.track.getCapabilities ? self.track.getCapabilities() : {}; } catch (e) {}
          $('#kamLicht').hidden = !cap.torch;
          $('#kamZoom').hidden = !(cap.zoom && cap.zoom.max >= 2);
          self.zoomAn = false; self.lichtAn = false;
          $('#kamZoom').classList.remove('an'); $('#kamLicht').classList.remove('an');
          return video.play().catch(function () {});
        }, function (e) {
          throw new Error(e && e.name === 'NotAllowedError' ? 'Kamera-Zugriff wurde nicht erlaubt. Bitte in den Einstellungen des Geräts die Kamera für diese Seite erlauben.' : 'Kamera konnte nicht gestartet werden.');
        });
    },
    stopp: function () {
      this.soll = false;
      if (this.stream) this.stream.getTracks().forEach(function (t) { t.stop(); });
      this.stream = null; this.track = null; video.srcObject = null;
    },
    bereit: function () { return video.readyState >= 2 && video.videoWidth > 0; }
  };
  $('#kamLicht').addEventListener('click', function () {
    kamera.lichtAn = !kamera.lichtAn;
    kamera.track.applyConstraints({ advanced: [{ torch: kamera.lichtAn }] }).catch(function () {});
    this.classList.toggle('an', kamera.lichtAn);
  });
  $('#kamZoom').addEventListener('click', function () {
    kamera.zoomAn = !kamera.zoomAn;
    var cap = kamera.track.getCapabilities();
    kamera.track.applyConstraints({ advanced: [{ zoom: kamera.zoomAn ? Math.min(2, cap.zoom.max) : Math.max(1, cap.zoom.min) }] }).catch(function () {});
    this.classList.toggle('an', kamera.zoomAn);
  });
  $('#kamZu').addEventListener('click', function () { kameraZu(); });
  /** X-Knopf oben links: im Scan → Scan beenden (der Ablauf entscheidet), in der Fotodokumentation → beenden */
  function kameraZu() {
    if (scan) { scan.beenden(null); return; }
    if (doku) { dokuBeenden(); return; }
    if (ablauf && ablauf.timer) clearTimeout(ablauf.timer);
    startseite();
  }

  /* ================= Code-Erkennung (ZXing) ================= */
  var zxingBereit = null;
  function zxing() {
    if (!zxingBereit) {
      zxingBereit = window.ZXingWASM.prepareZXingModule({
        overrides: { locateFile: function (p, prefix) { return p.slice(-5) === '.wasm' ? 'zxing_reader.wasm?v=3.1.9' : prefix + p; } },
        fireImmediately: true
      });
    }
    return zxingBereit;
  }
  function leseCodes(bild, gruendlich, max) {
    return zxing().then(function () {
      return window.ZXingWASM.readBarcodes(bild, { formats: FORMATE, tryHarder: true, tryRotate: true, tryInvert: true, tryDownscale: true, tryDenoise: !!gruendlich, maxNumberOfSymbols: max || 4 });
    }).then(function (r) { return r.filter(function (x) { return x.isValid && x.text; }); });
  }
  var scanCanvas = document.createElement('canvas');
  var scanCtx = scanCanvas.getContext('2d', { willReadFrequently: true });
  /** Alle Codes auf einem Foto (z. B. ganzer Wareneingabezettel). Jeder Code-Inhalt nur einmal,
      sortiert von oben nach unten. Zusätzlich in Kacheln gelesen, damit auch kleine Codes gefunden werden. */
  function alleCodesAusBild(bild) {
    var w = bild.width || bild.naturalWidth, h = bild.height || bild.naturalHeight;
    var gefunden = {}, c = document.createElement('canvas'), ctx = c.getContext('2d', { willReadFrequently: true });
    var laeufe = [[0, 0, w, h, 3000]];
    [2, 3].forEach(function (n) {
      var kw = Math.min(w, w / n * 1.35), kh = Math.min(h, h / n * 1.35);
      for (var i = 0; i < n; i++) for (var j = 0; j < n; j++) laeufe.push([Math.max(0, Math.min(w - kw, i * w / n - (kw - w / n) / 2)), Math.max(0, Math.min(h - kh, j * h / n - (kh - h / n) / 2)), kw, kh, 2000]);
    });
    var kette = Promise.resolve();
    laeufe.forEach(function (l) {
      kette = kette.then(function () {
        var f = Math.min(1, l[4] / Math.max(l[2], l[3]));
        c.width = Math.round(l[2] * f); c.height = Math.round(l[3] * f);
        ctx.drawImage(bild, l[0], l[1], l[2], l[3], 0, 0, c.width, c.height);
        return leseCodes(ctx.getImageData(0, 0, c.width, c.height), true, 60).then(function (r) {
          r.forEach(function (x) {
            if (gefunden[x.text]) return;
            var p = x.position && x.position.topLeft ? x.position.topLeft : { x: 0, y: 0 };
            gefunden[x.text] = { text: x.text, y: l[1] + p.y / f, x: l[0] + p.x / f };
          });
        }).catch(function () {});
      });
    });
    return kette.then(function () {
      return Object.keys(gefunden).map(function (k) { return gefunden[k]; })
        .sort(function (a, b) { return Math.abs(a.y - b.y) > h * 0.03 ? a.y - b.y : a.x - b.x; }).map(function (x) { return x.text; });
    });
  }
  function bildDatenAusQuelle(quelle, w, h, max) {
    var f = Math.min(1, max / Math.max(w, h));
    scanCanvas.width = Math.round(w * f); scanCanvas.height = Math.round(h * f);
    scanCtx.drawImage(quelle, 0, 0, scanCanvas.width, scanCanvas.height);
    return scanCtx.getImageData(0, 0, scanCanvas.width, scanCanvas.height);
  }
  /* ================= Handscanner (USB / Bluetooth, Tastatur-Modus „HID“) =================
     Handscanner „tippen“ den Code-Inhalt sehr schnell wie eine Tastatur und schließen mit Enter ab.
     Die App erkennt solche schnellen Eingaben überall (ohne dass ein Feld angeklickt werden muss)
     und gibt sie an die gerade offene Funktion weiter. Zeilenumbrüche innerhalb eines Codes
     (mehrzeilige Aztec-Codes) werden zusammengehalten. */
  var US_TASTEN = { Minus: ['-', '_'], Equal: ['=', '+'], BracketLeft: ['[', '{'], BracketRight: [']', '}'], Backslash: ['\\', '|'], Semicolon: [';', ':'],
    Quote: ["'", '"'], Comma: [',', '<'], Period: ['.', '>'], Slash: ['/', '?'], Backquote: ['`', '~'], Space: [' ', ' '], IntlBackslash: ['<', '>'],
    NumpadDecimal: ['.', '.'], NumpadAdd: ['+', '+'], NumpadSubtract: ['-', '-'], NumpadMultiply: ['*', '*'], NumpadDivide: ['/', '/'] };
  var US_ZIFFERN_SHIFT = ')!@#$%^&*(';
  function istTextfeld(el) {
    if (!el || !el.tagName) return false;
    if (el.isContentEditable || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT') return true;
    return el.tagName === 'INPUT' && !/^(checkbox|radio|button|submit|reset|range|file|color|image)$/i.test(el.type || '');
  }
  var scanner = {
    puffer: '', abstaende: [], letzteTaste: 0, timer: null, letzterScan: 0, letzterText: '', anzahl: 0, tempo: 0, test: null, senkeNoetig: lokal.get('senke') === true,
    zeichen: function (e) {
      if (e.key === 'Enter') return '\n';
      if (e.key === 'Tab') return this.puffer ? '\n' : null;
      if (G().layout === 'us' && e.code) {
        var c = e.code, sh = e.shiftKey;
        if (/^Key[A-Z]$/.test(c)) { var b = c.slice(3); return sh ? b : b.toLowerCase(); }
        if (/^Digit[0-9]$/.test(c)) return sh ? US_ZIFFERN_SHIFT[+c.slice(5)] : c.slice(5);
        if (/^Numpad[0-9]$/.test(c)) return c.slice(6);
        if (US_TASTEN[c]) return US_TASTEN[c][sh ? 1 : 0];
      }
      return e.key && e.key.length === 1 ? e.key : null;
    },
    taste: function (e) {
      if (!scannerAktiv() || e.ctrlKey || e.metaKey || e.altKey) return;
      var a = e.target;
      if (a && a.id !== 'scanSenke' && istTextfeld(a)) return;   // normales Tippen in ein Feld
      if (e.key === 'Unidentified' || e.key === 'Process') { if (!this.senkeNoetig) { this.senkeNoetig = true; lokal.set('senke', true); this.fokus(); } return; }   // kommt über das Eingabefeld (siehe unten)
      var jetzt = Date.now(), abstand = jetzt - this.letzteTaste;
      if (abstand > 400) { this.puffer = ''; this.abstaende = []; }
      var z = this.zeichen(e);
      if (z === null) return;
      if (!this.puffer && (z === '\n' || z === ' ')) return;    // Enter/Leertaste auf einem Knopf normal wirken lassen
      e.preventDefault();
      if (this.puffer) this.abstaende.push(abstand);
      this.letzteTaste = jetzt;
      this.puffer += z;
      this.planen(z === '\n' ? 90 : 300);
    },
    planen: function (ms) { var self = this; clearTimeout(self.timer); self.timer = setTimeout(function () { self.abschluss(); }, ms); },
    abschluss: function () {
      var roh = this.puffer, abst = this.abstaende;
      this.puffer = ''; this.abstaende = [];
      var text = roh.replace(/\n+$/, '');
      if (!text) return;
      var mittel = abst.length ? abst.reduce(function (s, x) { return s + x; }, 0) / abst.length : 999;
      // Nur schnelle Eingaben (Scanner) übernehmen; normales Tippen auf der Tastatur ignorieren
      if (text.length < 3 || mittel > 70) return;
      this.letzterScan = Date.now(); this.letzterText = text; this.anzahl++; this.tempo = Math.round(mittel);
      if (this.test) { this.test(text); return; }
      var ziel = this.ziel();
      if (ziel) ziel(text);
      else if (Z.token && aktuelleSeite !== 'login') { ton('warnung'); toast('Scan empfangen – bitte zuerst eine Funktion wählen (z. B. „Warenprüfung“).', true); }
    },
    /** Wohin geht ein Scan auf der aktuellen Seite? */
    ziel: function () {
      if (!$('#dialog').hidden && !this.test) return null;
      if (scan) { var s = scan; return function (t) { if (s.aktiv && !s.pause) s.treffer(t, 'Handscanner'); }; }
      if (aktuelleSeite === 'lpzettel') return function (t) { lpZettelCode(t, 'Handscanner'); };
      if (aktuelleSeite === 'mehrfach') return function (t) { mehrfachScannen(t); };
      if (aktuelleSeite === 'lp') return function (t) { lpScanAufUebersicht(t); };
      if (aktuelleSeite === 'suche') return function (t) {
        var r = PA.partieAusCode(t, Z.einst); if (r.fehler) { ton('schlecht'); toast(r.fehler, true); return; }
        ton('piep'); suchen(r.pa);
      };
      return null;
    },
    /** Nur für Geräte, die Scanner-Tasten nicht direkt melden (manche Android-Geräte):
        unsichtbares Feld fokussieren, damit die Eingaben dort ankommen. iPhone/iPad/PC brauchen das nicht. */
    fokus: function () {
      if (!this.senkeNoetig || !scannerAktiv() || !Z.token) return;
      if (!$('#dialog').hidden || !$('#lightbox').hidden) return;
      if (!this.ziel() && !this.test) return;
      var a = document.activeElement;
      if (a && a.id !== 'scanSenke' && istTextfeld(a)) return;
      try { $('#scanSenke').focus({ preventScroll: true }); } catch (e) {}
    },
    seiteGewechselt: function () { var self = this; setTimeout(function () { self.fokus(); }, 60); },
    status: function () {
      if (!G().scanner) return { text: 'Aus – Handscanner-Eingaben werden ignoriert.', klasse: 'aus' };
      if (!scannerAktiv()) return { text: 'Pausiert – „Automatische Wiederverbindung“ ist aus. Zum Verwenden „Handscanner verwenden“ aus- und wieder einschalten.', klasse: 'wartet' };
      if (!this.letzterScan) return { text: 'Noch kein Scan empfangen. Scanner koppeln/einstecken und einen Code scannen.', klasse: 'wartet' };
      var s = Math.round((Date.now() - this.letzterScan) / 1000);
      return { text: 'Verbunden – letzter Scan vor ' + (s < 60 ? s + ' s' : Math.round(s / 60) + ' min') + ' (' + this.anzahl + ' Scans, ' + this.tempo + ' ms/Zeichen)', klasse: 'ok' };
    }
  };
  document.addEventListener('keydown', function (e) { scanner.taste(e); }, true);
  // Fallback für Geräte, die keine Tastencodes liefern: Eingaben über das unsichtbare Feld einsammeln
  $('#scanSenke').addEventListener('input', function () {
    var v = this.value; if (!v) return; this.value = '';
    scanner.puffer += v; scanner.abstaende.push(10); scanner.letzteTaste = Date.now(); scanner.planen(300);
  });
  $('#scanSenke').addEventListener('keydown', function (e) { if (e.key === 'Enter' && scanner.puffer) { e.preventDefault(); scanner.planen(90); } });
  $('#scanSenke').addEventListener('blur', function () { setTimeout(function () { if (document.activeElement === document.body || !document.activeElement) scanner.fokus(); }, 400); });
  document.addEventListener('click', function () { setTimeout(function () { scanner.fokus(); }, 0); });

  /* ================= Scannen (Kamera oder Handscanner) =================
     scanneCode(opt) – opt.pruefe(text) → {ok, wert} | {hinweis, trotzdem, wert} | {fehler, roh, trotzdem}
     Liefert Promise<{text, format, wert, manuell}> | null (abgebrochen) | {fertig:true}.
     Mit opt.fortlaufend(erg) bleibt der Scan offen und meldet jeden Code einzeln. */
  var scan = null, kameraErzwungen = false;
  // Kamera-Sperre: ein Code, der gerade gelesen wurde, wird nicht noch einmal genommen,
  // solange er im Bild bleibt. Erst wenn er 1,5 s nicht mehr zu sehen war, zählt er wieder.
  var kamSperre = { text: null, bis: 0 };
  function mitKamera() { return kameraErzwungen || G().kameraScan || !scannerAktiv(); }
  function scanneCode(opt) {
    return new Promise(function (resolve) {
      if (scan) scan.beenden(null);
      var s = scan = { aktiv: true, pause: false, start: Date.now(), opt: opt };
      s.beenden = function (erg) { if (!s.aktiv) return; s.aktiv = false; if (scan === s) scan = null; $('#kamMeldung').hidden = true; resolve(erg); };
      $('#kamSchritt').textContent = opt.schritt || '';
      $('#kamText').textContent = opt.text || 'Code scannen';
      $('#scanRahmen').classList.remove('treffer');
      $('#kamUntenScan').hidden = false; $('#kamUntenFoto').hidden = true;
      $('#scanErste').hidden = !opt.erste; $('#scanErste').textContent = opt.erste || '';
      $('#kamMeldung').hidden = true;
      $('#btnManuell').hidden = opt.ohneManuell === true;
      $('#btnScanFertig').hidden = !opt.fertigText; $('#btnScanFertig').textContent = opt.fertigText || '';
      scanInfo(opt.info || '');
      if (!opt.ergebnisBleibt) kamErgebnisZu();
      zeige('kamera');
      wachHalten(true);
      kameraModus();
      function meldung(html, knoepfe) {
        var m = $('#kamMeldung');
        m.innerHTML = html + (knoepfe || '');
        m.hidden = false;
      }
      s.meldung = meldung;
      s.treffer = function (text, format, manuell) {
        var jetzt = Date.now();
        if (format !== 'Handscanner' && !manuell) {
          if (kamSperre.text === text && jetzt < kamSperre.bis) { kamSperre.bis = jetzt + 1500; return; }   // Kamera sieht denselben Code noch
          kamSperre = { text: text, bis: jetzt + 1500 };
        }
        var p = opt.pruefe(text);
        var erg = { text: text, format: format, wert: p.wert, manuell: !!manuell, mehr: p.mehr };
        if (p.ok) {
          $('#kamMeldung').hidden = true;
          if (!opt.fortlaufend) ton('piep');
          $('#scanRahmen').classList.add('treffer');
          if (opt.fortlaufend) {
            setTimeout(function () { $('#scanRahmen').classList.remove('treffer'); }, 250);
            opt.fortlaufend(erg);
            return;
          }
          setTimeout(function () { s.beenden(erg); }, 180);
          return;
        }
        if (p.hinweis) {   // nicht blockierend: weiter scannen, Hinweis anzeigen
          if (!$('#kamMeldung').hidden && s.hinweisText === text) return;
          s.hinweisText = text;
          if (format === 'Handscanner') ton('warnung');
          meldung('<div>' + esc(p.hinweis) + '</div>', '<button class="btn btn-sekundaer" style="width:100%" data-k="trotzdem">' + esc(p.trotzdem) + '</button>');
          $('#kamMeldung [data-k=trotzdem]').onclick = function () { $('#kamMeldung').hidden = true; if (opt.fortlaufend) opt.fortlaufend(erg); else s.beenden(erg); };
          return;
        }
        ton('schlecht');
        s.pause = true;
        meldung('<div>' + esc(p.fehler) + '</div>' + (p.roh != null ? '<pre>' + esc(p.roh) + '</pre>' : ''),
          '<button class="btn btn-primaer btn-gross" data-k="weiter">Erneut scannen</button>' + (p.trotzdem ? '<button class="btn btn-sekundaer" style="width:100%" data-k="trotzdem">' + esc(p.trotzdem) + '</button>' : ''));
        $$('#kamMeldung [data-k]').forEach(function (b) {
          b.onclick = function () {
            $('#kamMeldung').hidden = true;
            if (b.dataset.k === 'trotzdem') { s.pause = false; if (opt.fortlaufend) opt.fortlaufend(erg); else s.beenden(erg); return; }
            kamSperre = { text: text, bis: Date.now() + 1500 };
            setTimeout(function () { s.pause = false; scanner.fokus(); }, 300);
          };
        });
      };

      var zug = 0;
      (function schleife() {
        if (!s.aktiv) return;
        // kurze Ruhezeit nach dem Start, damit nicht der zuletzt gesehene Code sofort übernommen wird
        if (s.pause || !mitKamera() || !kamera.bereit() || document.hidden || Date.now() - s.start < (opt.ruhe == null ? 700 : opt.ruhe)) { setTimeout(schleife, 120); return; }
        var w = video.videoWidth, h = video.videoHeight;
        // Abwechselnd ganzes Bild und vergrößerten Mittelteil lesen (kleine Codes)
        var mitte = (zug++ % 2 === 1);
        var daten;
        if (mitte) {
          var k = Math.min(w, h) * 0.6;
          scanCanvas.width = scanCanvas.height = Math.min(900, Math.round(k * 1.5));
          scanCtx.drawImage(video, (w - k) / 2, (h - k) / 2, k, k, 0, 0, scanCanvas.width, scanCanvas.height);
          daten = scanCtx.getImageData(0, 0, scanCanvas.width, scanCanvas.height);
        } else daten = bildDatenAusQuelle(video, w, h, 1280);
        leseCodes(daten, false).then(function (r) {
          if (!s.aktiv || s.pause || !r.length) return;
          // Mehrere Codes im Bild (z. B. QR-Code oder Zettel daneben): den nehmen, der passt.
          // Codes ohne Partienummer stoppen die Kamera nicht – nur ein kurzer Hinweis, wenn nichts Passendes kommt.
          var gut = null;
          for (var i = 0; i < r.length && !gut; i++) { var pp = opt.pruefe(r[i].text); if (pp.ok || pp.hinweis) gut = r[i]; }
          if (gut) { s.fremd = null; s.treffer(gut.text, gut.format); return; }
          var jetzt = Date.now();
          if (!s.fremd || s.fremd.text !== r[0].text) s.fremd = { text: r[0].text, seit: jetzt };
          else if (jetzt - s.fremd.seit > 1500 && $('#kamMeldung').hidden) {
            meldung('<div>Dieser Code enthält keine Partienummer – bitte den Partie-Code auf dem Etikett scannen.</div><pre>' + esc(String(r[0].text).slice(0, 300)) + '</pre>');
            setTimeout(function () { if (s.aktiv && !s.pause) $('#kamMeldung').hidden = true; }, 2500);
            s.fremd.seit = jetzt + 3000;
          }
        }).catch(function () {}).then(function () { setTimeout(schleife, 60); });
      })();
    });
  }
  /** Kamera oder Handscanner-Anzeige im Scan-Bildschirm */
  function kameraModus() {
    var k = mitKamera();
    $('#scanPanel').hidden = k;
    $('#scanRahmen').hidden = !k;
    $('#btnStandbild').hidden = !k;
    $('#btnKameraAn').hidden = k;
    $('#btnKameraAus').hidden = !k;
    $('#kamInfo').hidden = !k || !$('#kamInfo').innerHTML;
    if (k) kamera.start().catch(function (e) { if (scan) scan.meldung('<div>' + esc(e.message) + '</div>', scannerAktiv() ? '<button class="btn btn-sekundaer" style="width:100%" onclick="this.parentNode.hidden=true">Mit Handscanner weiter</button>' : ''); });
    else kamera.stopp();
    scanner.fokus();
  }
  $('#btnKameraAn').addEventListener('click', function () { kameraErzwungen = true; kameraModus(); });
  $('#btnKameraAus').addEventListener('click', function () { kameraErzwungen = false; gSetzen('scanner', true); gSetzen('kameraScan', false); kameraModus(); toast('Kamera aus – bereit für den Handscanner.'); });
  $('#btnScanFertig').addEventListener('click', function () { if (scan) scan.beenden({ fertig: true }); });
  function scanInfo(html) { $('#kamInfo').innerHTML = html || ''; $('#kamInfo').hidden = !html || !mitKamera(); $('#panelInfo').innerHTML = html || ''; }

  /** Großes Ergebnis über dem Scan-Bild (grün / gelb / rot) */
  var kamErgTimer = null;
  function kamErgebnis(art, titel, gross, klein, dauer) {
    var e = $('#kamErgebnis');
    clearTimeout(kamErgTimer);
    e.className = 'kam-ergebnis ' + art;
    e.innerHTML = '<div class="ke-symbol">' + (art === 'gruen' ? ICON.haken : art === 'gelb' ? ICON.doppelt : ICON.kreuz) + '</div><div class="ke-titel">' + esc(titel) + '</div>' +
      (gross ? '<div class="ke-gross">' + esc(gross) + '</div>' : '') + (klein ? '<div class="ke-klein">' + klein + '</div>' : '') +
      (dauer ? '' : '<div class="ke-tipp">Tippen zum Schließen · weiter scannen</div>');
    e.hidden = false;
    void e.offsetWidth; e.classList.add('an');
    if (dauer) kamErgTimer = setTimeout(kamErgebnisZu, dauer);
  }
  function kamErgebnisZu() { clearTimeout(kamErgTimer); $('#kamErgebnis').hidden = true; }
  $('#kamErgebnis').addEventListener('click', kamErgebnisZu);

  // Standbild: Foto vom Code mit der Handy-Kamera (für kleine/schwierige Codes)
  $('#btnStandbild').addEventListener('click', function () { $('#dateiStandbild').value = ''; $('#dateiStandbild').click(); });
  $('#dateiStandbild').addEventListener('change', function () {
    var datei = this.files && this.files[0]; if (!datei || !scan) return;
    var s = scan; s.pause = true;
    s.meldung('<div class="spinner" style="margin:0 auto"></div><div style="margin-top:8px">Code wird gesucht …</div>');
    ladeBild(datei).then(function (bild) {
      var w = bild.width || bild.naturalWidth, h = bild.height || bild.naturalHeight;
      return leseCodes(bildDatenAusQuelle(bild, w, h, 2400), true);
    }).then(function (r) {
      $('#kamMeldung').hidden = true;
      if (!r || !r.length) { s.meldung('<div>Auf dem Foto wurde kein QR- oder Aztec-Code gefunden. Bitte näher herangehen und scharf fotografieren.</div>', '<button class="btn btn-primaer btn-gross" onclick="this.parentNode.hidden=true">OK</button>'); s.pause = false; return; }
      s.pause = false; s.treffer(r[0].text, r[0].format, true);
    }).catch(function () { s.pause = false; s.meldung('<div>Foto konnte nicht gelesen werden.</div>', '<button class="btn btn-primaer btn-gross" onclick="this.parentNode.hidden=true">OK</button>'); });
  });
  $('#btnManuell').addEventListener('click', function () {
    if (!scan) return;
    var s = scan; s.pause = true;
    dialog('<h2>Partienummer eintippen</h2><p class="leise">Nur wenn der Code beschädigt ist. Die Eingabe wird als „manuell“ protokolliert.</p>' +
      '<form id="fMan"><input name="nr" inputmode="text" autocapitalize="characters" autocorrect="off" placeholder="z. B. PA33" required>' +
      '<div class="dlg-knoepfe"><button class="btn btn-primaer btn-gross">Übernehmen</button><button type="button" class="btn btn-sekundaer" id="manAbbr">Abbrechen</button></div></form>',
      function (k) {
        var inp = $('input', k); setTimeout(function () { inp.focus(); }, 50);
        $('#manAbbr', k).onclick = function () { dialogZu(); s.pause = false; };
        $('#fMan', k).onsubmit = function (e) {
          e.preventDefault(); dialogZu(); s.pause = false;
          s.treffer(manuellePartie(inp.value), 'manuell', true);
        };
      });
  });
  function manuellePartie(v) {
    var t = PA.normPartie(v);
    if (/^[0-9]+$/.test(t)) t = ((Z.einst && Z.einst.praefix) || '') + (Z.einst && Z.einst.nullenEntfernen === false ? t : t.replace(/^0+(?=[0-9])/, ''));
    return t;
  }

  function ladeBild(datei) {
    if (window.createImageBitmap) {
      return createImageBitmap(datei, { imageOrientation: 'from-image' }).catch(function () { return ladeBildImg(datei); });
    }
    return ladeBildImg(datei);
  }
  function ladeBildImg(datei) {
    return new Promise(function (res, rej) {
      var url = URL.createObjectURL(datei), img = new Image();
      img.onload = function () { res(img); setTimeout(function () { URL.revokeObjectURL(url); }, 1000); };
      img.onerror = rej; img.src = url;
    });
  }
  function partiePruefer(sonst) {
    return function (text) {
      var r = PA.partieAusCode(text, Z.einst);
      if (r.pa && !/^[A-Z0-9][A-Z0-9\-]{0,39}$/.test(r.pa)) r = { fehler: 'Erkannte Partienummer „' + r.pa + '“ ist ungültig.' };
      if (r.fehler) return { fehler: r.fehler + ' Inhalt des Codes:', roh: text };
      if (sonst) { var x = sonst(text, r); if (x) return x; }
      return { ok: true, wert: r.pa };
    };
  }
  /* ================= Warenprüfung: Ware ↔ Zettel ================= */
  var ablauf = null;   // aktueller Artikel (Einzelprüfung bzw. Fotodokumentation)
  var SCHRITT = { ware: { name: 'Ware', text: 'Code auf der Ware scannen', der: 'der Ware', auf: 'auf der Ware', die: 'die Ware' },
                  zettel: { name: 'Zettel', text: 'Code auf dem Wareneingabezettel scannen', der: 'vom Zettel', auf: 'auf dem Wareneingabezettel', die: 'der Zettel' } };
  function reihenfolge() { return A().zettelZuerst ? ['zettel', 'ware'] : ['ware', 'zettel']; }
  function kachelText() {
    var offeneZettel = (LP.liste || []).filter(function (x) { return x.status !== 'abgeschlossen' && x.offen > 0; }).length;
    $('#kachelPruefText').textContent = offeneZettel ? 'Ware scannen · automatisch gegen ' + mehrzahl(offeneZettel, 'offenen Zettel', 'offene Zettel') + ' prüfen'
      : A().mehrfachscan ? 'Mehrere Artikel nacheinander · Ware ↔ Zettel' : 'Ware ↔ Zettel vergleichen · fotografieren';
  }
  $('#btnPaarPruefung').addEventListener('click', function () { audioBereit(); einzelPruefung(); });
  window.__wfTest = { mehrfachOeffnen: mehrfachOeffnen };   // nur für automatische Tests
  function pruefungKachel() {
    audioBereit();
    // Gibt es offene Zettel in der App, wird die Ware automatisch gegen ALLE offenen Zettel geprüft.
    alleZettelLaden().then(function (o) {
      if (o && o.pos.some(function (x) { return !x.g; })) alleZettelPruefen(o);
      else if (A().mehrfachscan) mehrfachOeffnen(); else einzelPruefung();
    });
  }
  /* ---------- Warenprüfung gegen alle offenen Zettel ---------- */
  var AZ = null;
  /** Grünes Ergebnis: zeigen, auf welchem offenen Zettel die Partie abgehakt wird (der Server hakt sie beim Speichern ab). */
  function zettelHakenZeigen(partie) {
    var el = $('#ergZettel'); el.hidden = true; if (!partie) return;
    alleZettelLaden(true).then(function (o) {
      if (!o || $('#ergPartie').textContent !== partie) return;
      var namen = {};
      o.pos.forEach(function (x) { if (x.p === partie) o.lps.forEach(function (l) { if (l.vorgang === x.v) namen[l.lieferant || l.vorgang] = true; }); });
      var n = Object.keys(namen);
      if (!n.length) return;
      el.innerHTML = '✓ Abgehakt auf dem Zettel von <b>' + esc(n.join(', ')) + '</b>'; el.hidden = false;
      lokal.set('offenAlle', null);
    });
  }
  function alleZettelLaden(still) {
    var alt = lokal.get('offenAlle');
    var neu = api('lpOffenAlle', {}, { stumm: true, timeout: 15000 }).then(function (d) { lokal.set('offenAlle', d); return d; });
    if (alt && Date.now() - alt.stand < 120000) { neu.catch(function () {}); return Promise.resolve(alt); }   // ganz frisch: sofort los, im Hintergrund auffrischen
    if (!still) toast('Zettel werden geladen …');
    return neu.catch(function () { return alt || null; });
  }
  function azZaehler() {
    var offen = AZ.pos.filter(function (x) { return !x.g; }).length, geprueft = AZ.pos.length - offen;
    return '<b>' + geprueft + '</b> von ' + AZ.pos.length + ' geprüft · ' + mehrzahl(AZ.lps.length, 'offener Zettel', 'offene Zettel');
  }
  function alleZettelPruefen(o) {
    AZ = { lps: o.lps, pos: o.pos.map(function (x) { return { v: x.v, p: x.p, g: x.g }; }), geprueft: [] };
    var lief = {}; AZ.lps.forEach(function (l) { lief[l.vorgang] = l.lieferant; });
    AZ.lieferant = lief;
    azSchleife();
  }
  function azSchleife() {
    scanneCode({ schritt: 'Warenprüfung · alle offenen Zettel', text: 'Etikett der Ware scannen', pruefe: partiePruefer(), ergebnisBleibt: true,
                 fertigText: 'FERTIG – ZUR FOTODOKUMENTATION', info: azZaehler(), fortlaufend: azCode })
      .then(function (r) {
        if (r && r.sofortFoto) {          // Einstellung „Sofort nach erfolgreicher Prüfung Foto machen“
          var it = r.sofortFoto; it.foto = true;
          setTimeout(function () {
            dokuStarten([{ partie: it.partie, pruefungId: it.cid, vorgang: it.vorgang, lieferant: it.lieferant }],
                        { quelle: 'sofort', vorgang: it.vorgang, lieferant: it.lieferant, danach: azSchleife });
          }, 900);
          return;
        }
        lokal.set('offenAlle', null);
        if (r && r.fertig) {              // FERTIG – ZUR FOTODOKUMENTATION: alle eben geprüften Partien ohne Foto
          var items = AZ.geprueft.filter(function (x) { return !x.foto; }).map(function (x) { return { partie: x.partie, pruefungId: x.cid, vorgang: x.vorgang, lieferant: x.lieferant }; });
          if (items.length) return dokuStarten(items, { quelle: 'lp', direktKamera: A().kameraNachScans, zurueck: lpListeOeffnen });
        }
        lpListeOeffnen();
      });
  }
  function azCode(erg) {
    var partie = PA.normPartie(erg.wert);
    var treffer = AZ.pos.filter(function (x) { return x.p === partie; });
    var frei = treffer.filter(function (x) { return !x.g; })[0];
    if (!treffer.length) {
      ton('schlecht');
      kamErgebnis('rot', 'PARTIE STIMMT NICHT', partie, 'Steht auf keinem offenen Wareneingabezettel.');
      return;
    }
    if (!frei) {
      ton('gut');
      kamErgebnis('gruen', 'PARTIE STIMMT', partie, 'Schon geprüft (' + esc(AZ.lieferant[treffer[0].v] || '') + ') – zählt nicht doppelt.', 1500);
      return;
    }
    // alle Vorkommen dieser Partie im selben Zettel als geprüft merken
    AZ.pos.forEach(function (x) { if (x.v === frei.v && x.p === partie) x.g = 1; });
    var cid = uuid();
    warteschlange.hinzufuegen({ typ: 'lpware', clientId: cid, erstellt: Date.now(), lokal: 'gruen',
      daten: { vorgang: frei.v, clientId: cid, partie: partie, code: (erg.manuell ? '[manuell] ' : '') + erg.text, zeit: new Date().toISOString() } });
    zaehlerPlus();
    scanInfo(azZaehler());
    ton('gut');
    var restLp = AZ.pos.filter(function (x) { return x.v === frei.v && !x.g; }).length;
    var name = esc(AZ.lieferant[frei.v] || frei.v);
    var eintrag = { partie: partie, vorgang: frei.v, lieferant: AZ.lieferant[frei.v] || '', cid: cid };
    AZ.geprueft.push(eintrag);
    var sofort = A().sofortFoto;
    if (!restLp) kamErgebnis('gruen', 'ZETTEL KOMPLETT ✓', partie, name + ' – alle Partien geprüft.', sofort ? 1200 : 2000);
    else kamErgebnis('gruen', 'PARTIE STIMMT', partie, name + ' · noch ' + restLp + ' offen', sofort ? 900 : 1300);
    if (sofort && scan) scan.beenden({ sofortFoto: eintrag });
  }

  /** Zwei Codes nacheinander scannen (Reihenfolge laut Einstellung). → {ware, zettel} | null | {fertig} | {abbruch2} */
  function paarScannen(opt) {
    var r = reihenfolge();
    var p = scanneCode({ schritt: (opt.vorne || '') + 'Schritt 1 von 2 · ' + SCHRITT[r[0]].name, text: SCHRITT[r[0]].text, pruefe: partiePruefer(),
                         fertigText: opt.fertigText, info: opt.info, ergebnisBleibt: opt.ergebnisBleibt });
    if (opt.vorgabe) { var s0 = scan; setTimeout(function () { if (s0 && s0.aktiv) s0.treffer(opt.vorgabe, 'Handscanner'); }, 0); }
    return p.then(function (a) {
      if (!a || a.fertig) return a;
      return scanneCode({
        schritt: (opt.vorne || '') + 'Schritt 2 von 2 · ' + SCHRITT[r[1]].name, text: SCHRITT[r[1]].text, erste: '✓ ' + SCHRITT[r[0]].name + ': ' + a.wert, info: opt.info,
        // Etikett und Zettel tragen oft genau denselben Code → das ist richtig, kein Fehler.
        // Dass die Kamera den ersten Code nicht sofort nochmal liest, regelt die Kamera-Sperre (Code muss erst aus dem Bild).
        pruefe: partiePruefer()
      }).then(function (b) {
        if (!b) return { abbruch2: true };
        if (b.fertig) return b;
        var o = {}; o[r[0]] = a; o[r[1]] = b; return o;
      });
    });
  }
  function vergleichSpeichern(id, ware, zettel, art) {
    var gleich = PA.normPartie(ware.wert) === PA.normPartie(zettel.wert);
    zaehlerPlus();
    warteschlange.hinzufuegen({
      typ: 'pruefung', clientId: id, erstellt: Date.now(),
      daten: { pruefungId: id, zeit: new Date().toISOString(), ergebnis: gleich ? 'OK' : 'ABWEICHUNG', art: art,
               codeWare: (ware.manuell ? '[manuell] ' : '') + ware.text, codeZettel: (zettel.manuell ? '[manuell] ' : '') + zettel.text,
               paWare: ware.wert, paZettel: zettel.wert }
    });
    return gleich;
  }

  /* ---------- Einzelprüfung (Mehrfachscan ausgeschaltet) ---------- */
  function einzelPruefung() {
    audioBereit();
    ablauf = { id: uuid() };
    paarScannen({}).then(function (p) {
      if (!p || p.abbruch2 || p.fertig) return startseite();
      ablauf.ware = p.ware; ablauf.zettel = p.zettel;
      einzelVergleich();
    });
  }
  function einzelVergleich() {
    var a = ablauf, gleich = vergleichSpeichern(a.id, a.ware, a.zettel, 'EINZEL');
    a.partie = gleich ? PA.normPartie(a.ware.wert) : null;
    var s = $('#s-ergebnis');
    s.classList.remove('gruen', 'rot');
    void s.offsetWidth;
    s.classList.add(gleich ? 'gruen' : 'rot');
    $('#ergSymbol').innerHTML = gleich ? ICON.haken : ICON.kreuz;
    $('#ergTitel').textContent = gleich ? 'PARTIE STIMMT' : 'PARTIE STIMMT NICHT';
    $('#ergPartie').textContent = gleich ? a.partie : '';
    $('#ergPartie').hidden = !gleich;
    $('#ergVergleich').innerHTML = gleich ? '' : '<span>Ware:</span><b>' + esc(a.ware.wert) + '</b><span>Zettel:</span><b>' + esc(a.zettel.wert) + '</b>';
    zettelHakenZeigen(gleich ? a.partie : '');
    var auto = A().fotoKameraAuto;
    $('#ergInfo').textContent = gleich ? (auto ? 'Fotodokumentation wird freigegeben …' : 'FOTO HINZUFÜGEN?') : 'Keine Fotodokumentation möglich. Bitte Ware und Zettel prüfen und erneut scannen.';
    var fort = $('#ergFortschritt');
    fort.classList.remove('laeuft'); fort.hidden = !(gleich && auto);
    $('#ergKnoepfe').innerHTML = !gleich
      ? '<button class="btn btn-weiss btn-gross" id="ergNochmal">Erneut scannen</button><button class="btn btn-durch" id="ergAbbr">Abbrechen</button>'
      : auto ? '<button class="btn btn-weiss btn-gross" id="ergWeiter">Fotos aufnehmen</button><button class="btn btn-durch" id="ergAbbr">Abbrechen</button>'
             : '<div class="frage-knoepfe"><button class="btn btn-ja btn-ja-weiss" id="ergWeiter">JA</button><button class="btn btn-nein btn-durch" id="ergOhne">NEIN</button></div>';
    zeige('ergebnis');
    ton(gleich ? 'gut' : 'schlecht');
    if ($('#ergAbbr')) $('#ergAbbr').onclick = function () { clearTimeout(a.timer); startseite(); };
    if (!gleich) { $('#ergNochmal').onclick = function () { einzelPruefung(); }; return; }
    var item = { partie: a.partie, pruefungId: a.id };
    var los = function () { clearTimeout(a.timer); if (ablauf === a && aktuelleSeite === 'ergebnis') dokuStarten([item], { quelle: 'einzel', direktKamera: true }); };
    $('#ergWeiter').onclick = los;
    if ($('#ergOhne')) $('#ergOhne').onclick = function () { einzelPruefung(); };
    api('partieInfo', { partie: a.partie }, { timeout: 8000 }).then(function (i) {
      item.info = i;
      if (ablauf === a && aktuelleSeite === 'ergebnis' && auto) $('#ergInfo').textContent = i.vorhanden ? 'Partie bereits vorhanden (' + mehrzahl(i.fotos, 'Foto', 'Fotos') + ') – neue Fotos werden ergänzt.' : 'Neue Partie – Fotodokumentation wird freigegeben.';
    }).catch(function () {});
    if (!auto) return;
    fort.style.setProperty('--dauer', '1.8s');
    requestAnimationFrame(function () { fort.classList.add('laeuft'); });
    a.timer = setTimeout(los, 1800);
  }

  /* ---------- Mehrfachprüfung (Prüfliste ohne Lieferantenliste) ---------- */
  function M() { return lokal.get('mehrfach'); }
  function mSichern(m) { if (m && m.items.length) lokal.set('mehrfach', m); else lokal.del('mehrfach'); }
  function mNeu() { return { id: uuid(), items: [], sofort: A().sofortFoto, start: Date.now() }; }
  function mehrfachOeffnen() {
    var m = M() || mNeu();
    if (!M()) lokal.set('mehrfach', m);
    ablauf = null; doku = null;
    mehrfachZeichnen(m);
    zeige('mehrfach');
    kamera.stopp();
  }
  function mZaehler(m) {
    var g = 0, r = 0, d = 0, f = 0;
    m.items.forEach(function (x) { if (x.art === 'gruen') { g++; if (x.dokumentiert) f++; } else if (x.art === 'gelb') d++; else r++; });
    return { gruen: g, rot: r, doppelt: d, foto: f, offen: g - f };
  }
  function mInfoHtml(m) { var z = mZaehler(m); return '<b class="t-gruen">✓ ' + z.gruen + '</b> geprüft · <b class="t-rot">✗ ' + z.rot + '</b> falsch' + (z.doppelt ? ' · <b class="t-gelb">' + z.doppelt + '</b> doppelt' : ''); }
  function mehrfachZeichnen(m) {
    var z = mZaehler(m);
    $('#mfSofort').checked = !!m.sofort;
    $('#mfZahlen').className = 'zahlen zahlen3';
    $('#mfZahlen').innerHTML = '<div class="zahl"><b class="t-gruen">' + z.gruen + '</b><small>Geprüft ✓</small></div>' +
      '<div class="zahl"><b>' + z.foto + '</b><small>Mit Foto</small></div><div class="zahl"><b>' + z.offen + '</b><small>Foto offen</small></div>';
    $('#btnMfFertig').disabled = !z.gruen;
    $('#btnMfLeeren').hidden = !m.items.length;
    var sichtbar = m.items.filter(function (x) { return x.art !== 'rot'; });   // falsche Scans werden nur kurz rot angezeigt, nicht aufgelistet
    $('#mfListe').innerHTML = sichtbar.length ? sichtbar.slice().reverse().map(function (x, i) {
      var nr = sichtbar.length - i;
      var st = x.art === 'gruen' ? (x.dokumentiert ? '<span class="status ok">✓ ' + (x.fotos ? mehrzahl(x.fotos, 'Foto', 'Fotos') : 'ohne Foto') + '</span>' : '<span class="status ok">✓ geprüft</span>')
        : x.art === 'gelb' ? '<span class="status wartet">doppelt</span>' : '<span class="status fehler">✗ stimmt nicht</span>';
      return '<li class="pl-zeile ' + x.art + '"><span class="pl-nr">' + nr + '</span><span class="pl-text"><b>' + esc(x.art === 'rot' ? x.paWare + ' ≠ ' + x.paZettel : x.partie) + '</b><small>' + uhrzeit(x.zeit) + (x.art === 'rot' ? ' · Ware ' + esc(x.paWare) + ', Zettel ' + esc(x.paZettel) : '') + '</small></span>' + st +
        '<button class="mini-weg" data-mf="' + esc(x.id) + '" aria-label="Löschen">' + ICON.muell + '</button></li>';
    }).join('') + '' : '<li class="leer">Noch keine Artikel geprüft.<br>Tippe auf „Artikel scannen“' + (scannerAktiv() ? ' oder scanne direkt mit dem Handscanner' : '') + '.</li>';
  }
  $('#mfListe').addEventListener('click', function (e) {
    var b = e.target.closest('[data-mf]'); if (!b) return;
    var m = M(); if (!m) return;
    var x = m.items.filter(function (i) { return i.id === b.dataset.mf; })[0]; if (!x) return;
    frage('Eintrag löschen?', (x.partie || x.paWare + ' ≠ ' + x.paZettel) + ' wird aus der Prüfliste gelöscht.', 'Löschen').then(function (j) {
      if (!j) return;
      m.items = m.items.filter(function (i) { return i.id !== x.id; }); lokal.set('mehrfach', m); mehrfachZeichnen(m);
      // auch im Prüfprotokoll löschen (falls schon gesendet) bzw. aus der Warteschlange nehmen
      warteschlange.entfernen(x.pruefungId).catch(function () {}).then(function () { api('pruefungLoeschen', { id: x.pruefungId }).then(function () { lokal.set('offenAlle', null); }).catch(function () {}); });
      toast('Gelöscht.');
    });
  });
  $('#mfSofort').addEventListener('change', function () { var m = M() || mNeu(); m.sofort = this.checked; lokal.set('mehrfach', m); });
  $('#btnMfScan').addEventListener('click', function () { audioBereit(); mehrfachSchleife(); });
  $('#btnMfFertig').addEventListener('click', function () { mehrfachFertig(); });
  $('#btnMfLeeren').addEventListener('click', function () {
    frage('Ganze Prüfliste löschen?', 'Alle Prüfungen dieser Liste werden gelöscht. Abgehakte Partien sind in den Lieferantenprüfungen danach wieder offen.', 'Alles löschen').then(function (j) {
      if (!j) return;
      var ids = (M() ? M().items : []).map(function (x) { return x.pruefungId; }).filter(Boolean);
      lokal.set('mehrfach', mNeu()); mehrfachZeichnen(M());
      Promise.all(ids.map(function (i) { return warteschlange.entfernen(i).catch(function () {}); })).then(function () {
        if (ids.length) api('pruefungLoeschen', { ids: ids }).then(function () { lokal.set('offenAlle', null); toast('Prüfliste gelöscht.'); }).catch(function (e) { toast(e.message, true); });
      });
    });
  });
  function mehrfachScannen(text) { audioBereit(); mehrfachSchleife(text); }
  function mehrfachSchleife(vorgabe) {
    var m = M() || mNeu();
    paarScannen({ vorne: 'Artikel ' + (m.items.length + 1) + ' · ', fertigText: 'FERTIG', info: mInfoHtml(m), ergebnisBleibt: true, vorgabe: vorgabe }).then(function (p) {
      if (!p || p.abbruch2) { mehrfachOeffnen(); return; }
      if (p.fertig) { mehrfachFertig(); return; }
      var e = mehrfachEintragen(p.ware, p.zettel);
      var mm = M();
      if (e.art === 'gruen') {
        kamErgebnis('gruen', 'PARTIE STIMMT', e.partie, 'Artikel ' + mm.items.length + ' · ' + mInfoHtml(mm), mm.sofort ? 1000 : 1500);
        ton('gut');
        if (mm.sofort) {
          setTimeout(function () {
            dokuStarten([{ partie: e.partie, pruefungId: e.pruefungId, mfId: e.id }], { quelle: 'sofort', direktKamera: undefined, danach: function () { mehrfachSchleife(); } });
          }, 1000);
          return;
        }
      } else if (e.art === 'gelb') {
        kamErgebnis('gruen', 'PARTIE STIMMT', e.partie, 'Schon in der Prüfliste – zählt nicht doppelt.', 1800);
        ton('gut');
      } else {
        kamErgebnis('rot', 'PARTIE STIMMT NICHT', '', '<span class="ke-vgl">Ware <b>' + esc(e.paWare) + '</b> · Zettel <b>' + esc(e.paZettel) + '</b></span>Bitte prüfen und erneut scannen.');
        ton('schlecht');
      }
      mehrfachSchleife();
    });
  }
  function mehrfachEintragen(ware, zettel) {
    var m = M() || mNeu(), id = uuid();
    var gleich = vergleichSpeichern(id, ware, zettel, 'MEHRFACH');
    var partie = PA.normPartie(ware.wert);
    var schon = gleich && m.items.some(function (x) { return x.art === 'gruen' && x.partie === partie; });
    var e = { id: id, pruefungId: id, zeit: new Date().toISOString(), paWare: ware.wert, paZettel: zettel.wert, partie: gleich ? partie : '',
              art: gleich ? (schon ? 'gelb' : 'gruen') : 'rot', fotos: 0, dokumentiert: false };
    m.items.push(e); lokal.set('mehrfach', m);
    return e;
  }
  function mehrfachFertig() {
    var m = M(); if (!m) return startseite();
    var offen = m.items.filter(function (x) { return x.art === 'gruen' && !x.dokumentiert; });
    if (!offen.length) {
      lokal.del('mehrfach');
      toast(m.items.length ? 'Alle geprüften Artikel sind dokumentiert.' : 'Keine Artikel geprüft.');
      dokuStarten([], { quelle: 'mehrfach', vorher: m.items.filter(function (x) { return x.art === 'gruen'; }) });
      return;
    }
    var erledigt = m.items.filter(function (x) { return x.art === 'gruen' && x.dokumentiert; });
    lokal.del('mehrfach');   // Prüfungen abgeschlossen – offene Fotos laufen über die Fotodokumentation (fortsetzbar)
    dokuStarten(offen.map(function (x) { return { partie: x.partie, pruefungId: x.pruefungId }; }), { quelle: 'mehrfach', direktKamera: A().kameraNachScans, vorher: erledigt });
  }
  function mErledigt(mfId, fotos) {
    var m = M(); if (!m) return;
    m.items.forEach(function (x) { if (x.id === mfId) { x.dokumentiert = true; x.fotos = fotos; } });
    lokal.set('mehrfach', m);
  }

  /* ================= Fotodokumentation ================= */
  var fotoLokal = {};   // Partien mit Fotos aus dieser Sitzung (noch nicht in den Server-Zahlen)
  var doku = null;   // { items:[{partie, pruefungId, vorgang, lieferant, fotos:[], info}], i, opt }
  function dokuStarten(items, opt) {
    opt = opt || {};
    doku = { items: items.map(function (x) { return { partie: x.partie, pruefungId: x.pruefungId || uuid(), vorgang: x.vorgang || opt.vorgang || '', lieferant: x.lieferant || opt.lieferant || '', mfId: x.mfId, info: x.info || null, fotos: [] }; }), i: 0, opt: opt };
    wachHalten(true);
    if (!doku.items.length) return dokuAbschluss();
    dokuSichern();
    dokuArtikel(opt.direktKamera);
  }
  function dokuArtikel(direkt) {
    var it = doku && doku.items[doku.i]; if (!it) return dokuAbschluss();
    ablauf = it;
    if (!it.info) api('partieInfo', { partie: it.partie }, { timeout: 8000 }).then(function (i) { it.info = i; if (aktuelleSeite === 'fotofrage' && ablauf === it) fotoFrageZeichnen(); }).catch(function () {});
    var kameraSofort = direkt === undefined ? A().fotoKameraAuto : direkt;
    if (kameraSofort) fotoModus(); else fotoFrageZeigen();
  }
  function dokuPosText() { return doku && doku.items.length > 1 ? 'Artikel ' + (doku.i + 1) + ' von ' + doku.items.length : ''; }
  function fotosBisher(it) { return (it.info && it.info.fotos ? it.info.fotos : 0) + it.fotos.length; }
  function fotoFrageZeigen() { fotoFrageZeichnen(); zeige('fotofrage'); kamera.stopp(); }
  function fotoFrageZeichnen() {
    var it = ablauf;
    $('#ffPos').textContent = dokuPosText() || 'Fotodokumentation';
    $('#ffPartie').textContent = it.partie;
    $('#ffInfo').textContent = (it.lieferant ? it.lieferant + ' · ' : '') + (fotosBisher(it) ? 'Bereits ' + mehrzahl(fotosBisher(it), 'Foto', 'Fotos') : 'Noch keine Fotos');
    $('#btnFfSpaeter').hidden = !A().fotoSpaeter;
  }
  $('#btnFfJa').addEventListener('click', function () { fotoModus(); });
  $('#btnFfNein').addEventListener('click', function () { dokuNaechster(); });
  $('#btnFfSpaeter').addEventListener('click', function () { dokuSpaeter(); });
  function dokuNaechster() {
    var it = doku && doku.items[doku.i]; if (!it) return dokuAbschluss();
    it.fertig = true;
    if (it.mfId) mErledigt(it.mfId, it.fotos.length);
    doku.i++;
    dokuSichern();
    if (doku.i >= doku.items.length) return dokuAbschluss();
    dokuArtikel();
  }
  /** Offene Artikel auf dem Gerät merken, damit die Dokumentation fortgesetzt werden kann */
  function dokuSichern() {
    if (!doku) return;
    var rest = doku.items.slice(doku.i).filter(function (x) { return !x.fertig; });
    if (doku.opt.quelle === 'sofort' && !A().fotoSpaeter) rest = [];
    if (rest.length && A().fotoSpaeter) lokal.set('dokuOffen', { items: rest.map(function (x) { return { partie: x.partie, pruefungId: x.pruefungId, vorgang: x.vorgang, lieferant: x.lieferant }; }), lieferant: doku.opt.lieferant || '', vorgang: doku.opt.vorgang || '' });
    else lokal.del('dokuOffen');
  }
  function dokuFortsetzen() {
    var o = lokal.get('dokuOffen'); if (!o || !o.items.length) return;
    dokuStarten(o.items, { quelle: 'offen', lieferant: o.lieferant, vorgang: o.vorgang, zurueck: o.vorgang ? function () { lpOeffnen(o.vorgang); } : null });
  }
  /** „Später fortsetzen“: offene Artikel bleiben gemerkt */
  function dokuSpaeter() {
    if (!doku) return startseite();
    var rest = doku.items.slice(doku.i).length;
    doku.pausiert = true;
    dokuSichern();
    toast(rest ? mehrzahl(rest, 'Artikel', 'Artikel') + ' für später gemerkt – auf der Startseite fortsetzen.' : 'Fotodokumentation beendet.');
    if (doku.opt.danach) { var d = doku.opt.danach; doku = null; ablauf = null; d(); return; }
    dokuAbschluss();
  }
  /** X während der Fotodokumentation */
  function dokuBeenden() {
    if (!doku) return startseite();
    if (doku.opt.danach) { dokuNaechster(); return; }      // Sofort-Foto: zurück zum Scannen
    if (A().fotoSpaeter && doku.i < doku.items.length) return dokuSpaeter();
    doku.i = doku.items.length; lokal.del('dokuOffen'); dokuAbschluss();
  }
  function dokuAbschluss() {
    var d = doku; if (!d) return startseite();
    if (d.opt.danach && !d.pausiert) { lokal.del('dokuOffen'); doku = null; ablauf = null; d.opt.danach(); return; }
    if (!d.pausiert) lokal.del('dokuOffen');
    kamera.stopp();
    var einzel = d.opt.quelle === 'einzel';
    $('#fertigTitel').textContent = einzel && d.items[0] ? 'Partie ' + d.items[0].partie + ' abgeschlossen' : d.pausiert ? 'Fotodokumentation pausiert' : 'Fotodokumentation abgeschlossen';
    $('#btnNaechste').innerHTML = '<svg viewBox="0 0 24 24"><path d="M3 7V4h3M18 4h3v3M21 17v3h-3M6 20H3v-3"/><path d="M8 12h8M13 9l3 3-3 3"/></svg>' +
      ((d.opt.vorgang || d.opt.quelle === 'lp') && d.opt.zurueck ? 'Zurück zur Lieferantenprüfung' : d.opt.quelle === 'mehrfach' ? 'Neue Mehrfachprüfung' : 'Nächste Partie prüfen');
    fertigListe();
    zeige('fertig');
  }
  function fertigListe() {
    var d = doku; if (!d) return;
    var fotos = [], html = [];
    d.items.forEach(function (it) { fotos = fotos.concat(it.fotos); });
    var ok = fotos.filter(function (f) { return f.status === 'ok'; }).length;
    var mehr = d.items.length > 1 || (d.opt.vorher && d.opt.vorher.length);
    $('#fertigInfo').textContent = (mehr ? mehrzahl(d.items.length + (d.opt.vorher ? d.opt.vorher.length : 0), 'Artikel', 'Artikel') + ' · ' : '') + mehrzahl(fotos.length, 'Foto', 'Fotos') + (fotos.length ? ' · ' + (ok === fotos.length ? 'alle zentral gespeichert ✓' : ok + ' von ' + fotos.length + ' gespeichert – der Rest wird automatisch hochgeladen') : '');
    (d.opt.vorher || []).forEach(function (x) { html.push('<li class="fl-kopf"><b>' + esc(x.partie) + '</b><span class="leise">' + (x.fotos ? mehrzahl(x.fotos, 'Foto', 'Fotos') + ' (schon dokumentiert)' : 'ohne Foto') + '</span></li>'); });
    d.items.forEach(function (it, i) {
      if (mehr) html.push('<li class="fl-kopf"><b>' + esc(it.partie) + '</b><span class="leise">' + (it.fotos.length ? mehrzahl(it.fotos.length, 'Foto', 'Fotos') : (i >= d.i && d.pausiert ? 'offen – später fortsetzen' : 'ohne Foto')) + '</span></li>');
      it.fotos.forEach(function (f) {
        var st = f.status === 'ok' ? '<span class="status ok">✓ gespeichert</span>' : f.status === 'fehler' ? '<span class="status fehler">Fehler</span>' : '<span class="status wartet">wird gespeichert …</span>';
        if (f.geloescht) return;
        html.push('<li><img src="' + f.vorschau + '" alt=""><span class="n">' + esc(f.name) + '</span>' + st + '<button class="mini-weg" data-foto="' + esc(f.clientId) + '" aria-label="Foto löschen">' + ICON.muell + '</button></li>');
      });
    });
    $('#fertigListe').innerHTML = html.join('');
    $$('#fertigListe [data-foto]').forEach(function (b) { b.onclick = function () { fotoAusAbschlussLoeschen(b.dataset.foto); }; });
  }
  function fotoAusAbschlussLoeschen(cid) {
    var f = null; doku.items.forEach(function (it) { it.fotos.forEach(function (x) { if (x.clientId === cid) f = x; }); });
    if (!f) return;
    frage('Foto löschen?', f.name + ' wird gelöscht.', 'Löschen').then(function (j) {
      if (!j) return;
      warteschlange.entfernen(cid).catch(function () {}).then(function () {
        // war es schon hochgeladen (oder wird gerade), auch auf dem Server löschen
        return api('fotoLoeschen', f.fotoId ? { id: f.fotoId } : { clientId: cid }).catch(function (e) { if (e.code !== 'EINGABE') throw e; });
      }).then(function () { f.geloescht = true; fertigListe(); warteschlange.anzeigen(); toast('Foto gelöscht.'); })
        .catch(function (e) { toast(e.message, true); });
    });
  }
  $('#btnNaechste').addEventListener('click', function () {
    var d = doku; doku = null; ablauf = null;
    if (d && (d.opt.vorgang || d.opt.quelle === 'lp') && d.opt.zurueck) return d.opt.zurueck();
    if (d && d.opt.quelle === 'mehrfach') { lokal.set('mehrfach', mNeu()); return mehrfachOeffnen(); }
    pruefungKachel();
  });
  $('#btnZurStart').addEventListener('click', function () { startseite(); });

  /* ---------------- Fotos ---------------- */
  function voraussichtlicherName(a, n) {
    var start = a.info && a.info.naechsterDateiname ? (/_(\d+)\.jpg$/.exec(a.info.naechsterDateiname) || [0, 0])[1] * 1 : 0;
    var idx = start + n;
    return idx === 0 ? a.partie + '.jpg' : a.partie + '_' + idx + '.jpg';
  }
  function fotoModus() {
    var a = ablauf; if (!a || !a.partie) return startseite();
    if (scan) scan.beenden(null);
    kamErgebnisZu();
    $('#scanRahmen').hidden = true; $('#scanErste').hidden = true; $('#kamMeldung').hidden = true; $('#scanPanel').hidden = true; $('#kamInfo').hidden = true;
    $('#kamUntenScan').hidden = true; $('#kamUntenFoto').hidden = false;
    $('#btnGalerie').hidden = !A().fotoManuell;
    $('#kamSchritt').textContent = 'Fotodokumentation' + (dokuPosText() ? ' · ' + dokuPosText() : '');
    $('#kamText').textContent = a.partie;
    $('#fotoZaehler').textContent = a.fotos.length ? a.fotos.length + ' aufgenommen' : (fotosBisher(a) ? 'bisher ' + fotosBisher(a) : '');
    zeige('kamera');
    kamera.start().catch(function (e) { toast(e.message + ' Bitte „Handy-Kamera“ benutzen.', true); });
  }
  function bildVerarbeiten(quelle, w, h) {
    var e = Z.einst || {}, max = e.fotoMaxPixel || 2000, q = e.fotoQualitaet || 0.85;
    var c = document.createElement('canvas'), f = Math.min(1, max / Math.max(w, h));
    c.width = Math.round(w * f); c.height = Math.round(h * f);
    c.getContext('2d').drawImage(quelle, 0, 0, c.width, c.height);
    var bild = c.toDataURL('image/jpeg', q);
    var v = document.createElement('canvas'), fv = Math.min(1, 480 / Math.max(w, h));
    v.width = Math.round(w * fv); v.height = Math.round(h * fv);
    v.getContext('2d').drawImage(c, 0, 0, v.width, v.height);
    return { bild: bild, vorschau: v.toDataURL('image/jpeg', 0.7), aufnahme: new Date().toISOString() };
  }
  var offenesFoto = null;
  $('#btnAusloeser').addEventListener('click', function ausloesen(e, versuch) {
    if (!ablauf || aktuelleSeite !== 'kamera') return;
    if (!kamera.bereit()) {      // Kamera startet noch: Foto aufnehmen, sobald sie bereit ist
      versuch = versuch || 0;
      if (versuch === 0) toast('Kamera startet …');
      if (versuch < 40) setTimeout(function () { ausloesen(null, versuch + 1); }, 100);
      return;
    }
    var b = $('#blitz'); b.classList.remove('an'); void b.offsetWidth; b.classList.add('an');
    ton('piep');
    offenesFoto = bildVerarbeiten(video, video.videoWidth, video.videoHeight);
    frageZeigen();
  });
  $('#btnSystemKamera').addEventListener('click', function () { $('#dateiSystemFoto').value = ''; $('#dateiSystemFoto').click(); });
  $('#btnGalerie').addEventListener('click', function () { $('#dateiGalerie').value = ''; $('#dateiGalerie').click(); });
  function dateiAlsFoto() {
    var datei = this.files && this.files[0]; if (!datei || !ablauf) return;
    ladeBild(datei).then(function (img) {
      offenesFoto = bildVerarbeiten(img, img.width || img.naturalWidth, img.height || img.naturalHeight);
      frageZeigen();
    }).catch(function () { toast('Foto konnte nicht gelesen werden.', true); });
  }
  $('#dateiSystemFoto').addEventListener('change', dateiAlsFoto);
  $('#dateiGalerie').addEventListener('change', dateiAlsFoto);
  function frageZeigen() {
    var a = ablauf;
    $('#frageBild').src = offenesFoto.vorschau;
    $('#frageName').textContent = voraussichtlicherName(a, a.fotos.length);
    $('#frageInfo').textContent = [a.lieferant, dokuPosText(), 'Foto ' + (a.fotos.length + 1) + (fotosBisher(a) ? ' (bisher ' + fotosBisher(a) + ')' : '')].filter(Boolean).join(' · ');
    zeige('frage');
  }
  function fotoUebernehmen() {
    var a = ablauf, f = offenesFoto; offenesFoto = null;
    if (!a || !f) return;
    var eintrag = { clientId: uuid(), name: voraussichtlicherName(a, a.fotos.length), vorschau: f.vorschau, status: 'wartet' };
    a.fotos.push(eintrag);
    if (a.vorgang) fotoLokal[a.vorgang + '|' + a.partie] = true;
    warteschlange.hinzufuegen({
      typ: 'foto', clientId: eintrag.clientId, erstellt: Date.now(), benutzerId: Z.benutzer.id, token: Z.token,
      daten: { partie: a.partie, pruefungId: a.pruefungId || a.id, vorgang: a.vorgang || '', aufnahme: f.aufnahme, bild: f.bild.split(',')[1], vorschau: f.vorschau.split(',')[1] }
    });
  }
  $('#btnJa').addEventListener('click', function () { fotoUebernehmen(); fotoModus(); });
  $('#btnNein').addEventListener('click', function () { fotoUebernehmen(); if (doku) dokuNaechster(); else startseite(); });
  $('#btnVerwerfen').addEventListener('click', function () { offenesFoto = null; fotoModus(); });
  /* ================= Lieferantenprüfung ================= */
  var LP = { vorgang: null, daten: null, offen: [], liste: lokal.get('lpListe') || [], filter: 'offen', tab: 'liste', timer: null };
  function lpListeOeffnen() {
    LP.vorgang = null; doku = null; ablauf = null; kamera.stopp();
    zeige('lpliste');
    $('#btnLpMail').hidden = !(Z.einst && Z.einst.mailAdresse);
    lpListeZeichnen();
    eingangPruefen(true);
    api('lpListe').then(function (d) { LP.liste = d.liste; lokal.set('lpListe', d.liste.slice(0, 200)); kachelText(); if (aktuelleSeite === 'lpliste') lpListeZeichnen(); })
      .catch(function (e) { if (aktuelleSeite === 'lpliste' && !LP.liste.length) $('#lpListe').innerHTML = '<div class="leer">' + esc(e.message) + '</div>'; });
  }
  function lpGefiltert() {
    var such = ($('#lpSuche').value || '').toLowerCase();
    return LP.liste.filter(function (x) {
      if (LP.filter === 'offen' && x.status === 'abgeschlossen' && !such) return false;   // beim Suchen immer alle Zettel
      return !such || (x.lieferant + ' ' + x.bezeichnung + ' ' + x.vorgang + ' ' + tagDe(x.datum) + ' ' + x.bemerkung).toLowerCase().indexOf(such) >= 0;
    });
  }
  function lpListeZeichnen() {
    $$('#lpFilter button').forEach(function (b) { b.classList.toggle('an', b.dataset.f === LP.filter); });
    var l = lpGefiltert();
    $('#btnLpAlleWeg').hidden = !l.length;
    $('#btnLpAlleWeg').lastChild.textContent = l.length > 1 ? 'Alle ' + l.length + ' löschen' : 'Löschen';
    $('#lpListe').innerHTML = l.length ? l.map(function (x) {
      var proz = x.erwartet ? Math.round(100 * x.geprueft / x.erwartet) : 0;
      return '<button class="lp-karte' + (x.status === 'abgeschlossen' ? ' zu' : '') + '" data-v="' + esc(x.vorgang) + '">' +
        '<div class="lpk-oben"><b>' + esc(x.lieferant) + '</b><span>' + esc(tagDe(x.datum)) + '</span></div>' +
        '<div class="lpk-mitte">' + esc(x.bezeichnung) + ' · <span class="leise">' + esc(x.vorgang) + '</span>' + (x.status === 'abgeschlossen' ? ' <span class="marke gruen">✓ Alles geprüft</span>' : '') + '</div>' +
        '<div class="balken"><i style="width:' + proz + '%"></i></div>' +
        (x.geprueftVon ? '<div class="lpk-wer">Geprüft von <b>' + esc(x.geprueftVon) + '</b></div>' : '') +
        '<div class="lpk-unten"><span class="t-gruen">✓ ' + x.geprueft + ' / ' + x.erwartet + ' geprüft</span>' + (x.offen ? '<span>' + x.offen + ' offen</span>' : '') + (x.zettel && x.zettel.length ? '<span>📄 Zettel</span>' : '') + '</div>' +
        '<span class="lpk-weg" data-weg="' + esc(x.vorgang) + '" role="button" aria-label="Löschen">' + ICON.muell + '</span></button>';
    }).join('') : '<div class="leer">' + (LP.liste.length ? 'Keine passende Lieferantenprüfung.' : 'Noch keine Lieferantenprüfung angelegt.') + '</div>';
    $$('#lpListe .lp-karte').forEach(function (b) {
      b.onclick = function (e) {
        var w = e.target.closest('.lpk-weg');
        if (!w) return lpOeffnen(b.dataset.v);
        var x = LP.liste.filter(function (i) { return i.vorgang === w.dataset.weg; })[0]; if (!x) return;
        frage('Löschen?', x.lieferant + ' – ' + tagDe(x.datum) + ' wird mit Scanliste gelöscht. Fotos bleiben bei ihren Partien.', 'Löschen').then(function (j) {
          if (j) api('lpLoeschen', { vorgang: x.vorgang }).then(function (d) { LP.liste = d.liste; lpListeZeichnen(); toast('Gelöscht.'); }).catch(function (er) { toast(er.message, true); });
        });
      };
    });
  }
  $('#lpSuche').addEventListener('input', lpListeZeichnen);
  $$('#lpFilter button').forEach(function (b) { b.addEventListener('click', function () { LP.filter = b.dataset.f; lpListeZeichnen(); }); });
  $('#btnLpNeu').addEventListener('click', function () { lpDialog(null); });
  $('#btnLpFoto').addEventListener('click', function () { audioBereit(); $('#dateiNeuFoto').value = ''; $('#dateiNeuFoto').click(); });
  $('#btnLpDatei').addEventListener('click', function () { audioBereit(); $('#dateiNeu').value = ''; $('#dateiNeu').click(); });
  ['#dateiNeuFoto', '#dateiNeu'].forEach(function (id) { $(id).addEventListener('change', function () { var d = this.files && this.files[0]; if (d) zettelNeu(d).catch(function () {}); }); });
  // Alle angezeigten Lieferantenprüfungen auf einmal löschen
  $('#btnLpAlleWeg').addEventListener('click', function () {
    var l = lpGefiltert(); if (!l.length) return;
    frage('Alle löschen?', mehrzahl(l.length, 'Lieferantenprüfung', 'Lieferantenprüfungen') + ' (' + (LP.filter === 'offen' ? 'alle offenen' : 'alle') + ($('#lpSuche').value ? ', passend zur Suche' : '') + ') werden mit ihren Scanlisten gelöscht. Fotos bleiben bei ihren Partien.', 'Alle löschen').then(function (ja) {
      if (!ja) return;
      api('lpLoeschen', { vorgaenge: l.map(function (x) { return x.vorgang; }) }).then(function (d) {
        l.forEach(function (x) { lokal.del('lp_' + x.vorgang); });
        LP.liste = d.liste; lokal.set('lpListe', d.liste.slice(0, 200)); lpListeZeichnen(); toast(mehrzahl(l.length, 'Lieferantenprüfung', 'Lieferantenprüfungen') + ' gelöscht.');
      }).catch(function (e) { toast(e.message, true); });
    });
  });

  function lpDialog(lp) {
    var neu = !lp; lp = lp || { lieferant: '', datum: heuteIso(), bezeichnung: 'Wareneingang', bemerkung: '', status: 'offen' };
    var namen = {}; (Z.lieferanten || []).forEach(function (x) { namen[x.name] = true; }); LP.liste.forEach(function (x) { if (!/^Zettel \d/.test(x.lieferant)) namen[x.lieferant] = true; });
    dialog('<h2>' + (neu ? 'Neue Lieferantenprüfung' : 'Lieferantenprüfung bearbeiten') + '</h2><form id="fLp">' +
      '<label>Lieferant<input name="lieferant" list="lpNamen" value="' + esc(lp.lieferant) + '" required autocomplete="off" placeholder="z. B. Blumen Müller"></label>' +
      '<datalist id="lpNamen">' + Object.keys(namen).map(function (n) { return '<option value="' + esc(n) + '">'; }).join('') + '</datalist>' +
      '<div class="zeile2 stapeln"><label>Datum<input name="datum" type="date" value="' + esc(lp.datum || heuteIso()) + '" required></label>' +
      '<label>Bezeichnung<input name="bezeichnung" value="' + esc(lp.bezeichnung) + '" placeholder="Wareneingang"></label></div>' +
      '<label>Kürzel <span class="leise">(optional)</span><input name="merkmal" autocomplete="off" placeholder="z. B. VDH"></label>' +
      '<label>Bemerkung<textarea name="bemerkung" rows="2" style="font-family:inherit;font-size:17px">' + esc(lp.bemerkung) + '</textarea></label>' +
      (neu ? '<p class="leise" style="font-size:14px">Angelegt von: ' + esc(Z.benutzer.name) + '</p>' : '<label>Status</label><div class="segment"><button type="button" data-s="offen">Offen</button><button type="button" data-s="abgeschlossen">Abgeschlossen</button></div>') +
      '<p class="fehlertext" id="lpFehler"></p><div class="dlg-knoepfe"><button class="btn btn-primaer btn-gross">' + (neu ? 'Anlegen' : 'Speichern') + '</button><button type="button" class="btn btn-sekundaer" id="lpAbbr">Abbrechen</button>' +
      (neu ? '' : '<button type="button" class="btn btn-gefahr" id="lpWeg">' + ICON.muell + 'Lieferantenprüfung löschen</button>') + '</div></form>',
      function (k) {
        var status = lp.status || 'offen';
        var seg = function () { $$('.segment button', k).forEach(function (b) { b.classList.toggle('an', b.dataset.s === status); }); };
        $$('.segment button', k).forEach(function (b) { b.onclick = function () { status = b.dataset.s; seg(); }; }); seg();
        if (neu) setTimeout(function () { $('[name=lieferant]', k).focus(); }, 60);
        $('#lpAbbr', k).onclick = dialogZu;
        if ($('#lpWeg', k)) $('#lpWeg', k).onclick = function () {
          dialogZu();
          frage('Lieferantenprüfung löschen?', lp.lieferant + ' – ' + lp.bezeichnung + ' ' + tagDe(lp.datum) + ' wird mit der ganzen Scanliste gelöscht. Fotos bleiben bei ihren Partien.', 'Löschen').then(function (j) {
            if (!j) return;
            api('lpLoeschen', { vorgang: lp.vorgang }).then(function (d) { LP.liste = d.liste; lokal.del('lp_' + lp.vorgang); toast('Gelöscht.'); lpListeOeffnen(); }).catch(function (e) { toast(e.message, true); });
          });
        };
        $('#fLp', k).onsubmit = function (e) {
          e.preventDefault();
          var f = e.target, btn = $('button.btn-primaer', k); btn.disabled = true;
          api('lpSpeichern', { vorgang: neu ? '' : lp.vorgang, clientId: neu ? uuid() : '', lieferant: f.lieferant.value, datum: f.datum.value, bezeichnung: f.bezeichnung.value, bemerkung: f.bemerkung.value, status: status })
            .then(function (d) {
              dialogZu(); toast(neu ? 'Angelegt: ' + d.lp.vorgang : 'Gespeichert.');
              if (aktuelleSeite === 'lpzettel') { LP.daten = d; lpZettelZeichnen(); } else lpOeffnen(d.lp.vorgang, d);
              // Lieferant mit Merkmal hinterlegen → wird beim nächsten Zettel automatisch erkannt
              if (f.merkmal.value.trim()) api('lieferantSpeichern', { name: f.lieferant.value, merkmale: f.merkmal.value, merge: true })
                .then(function (l) { Z.lieferanten = l.lieferanten; lokal.set('lieferanten', l.lieferanten); toast('Lieferant mit Kürzel gemerkt.'); nachZuordnen(false); }).catch(function () {});
            })
            .catch(function (err) { $('#lpFehler').textContent = err.code === 'NETZ' ? err.message + ' Zum Anlegen wird Internet benötigt.' : err.message; btn.disabled = false; });
        };
      });
  }

  function lpOeffnen(vorgang, daten) {
    if (LP.vorgang !== vorgang) { LP.tab = 'liste'; LP.daten = null; }
    if (LP.vorgang !== vorgang) LP.fotos = [];
    LP.vorgang = vorgang; doku = null; ablauf = null; kamera.stopp();
    if (daten) LP.daten = daten;
    if (!LP.daten) { var c = LP.liste.filter(function (x) { return x.vorgang === vorgang; })[0]; LP.daten = lokal.get('lp_' + vorgang) || (c ? { lp: c, positionen: [], abweichungen: [], zaehler: { erwartet: c.erwartet, geprueft: c.geprueft, offen: c.offen } } : null); }
    zeige('lp');
    $('#lpSofort').checked = A().sofortFoto;
    lpOffenLaden().then(function () { lpZeichnen(); });
    lpZeichnen();
    lpFotosZeichnen();
    lpAktualisieren();
    lpFotosLaden();
    zettelVorladen(LP.daten && LP.daten.lp);
    clearInterval(LP.timer);
    LP.timer = setInterval(function () {
      if (['lp', 'lpzettel'].indexOf(aktuelleSeite) < 0 && !(aktuelleSeite === 'kamera' && LP.wareAktiv)) { clearInterval(LP.timer); return; }
      if (!LP.offen.length && !document.hidden) lpAktualisieren();
    }, 15000);
  }
  function lpAktualisieren() {
    var v = LP.vorgang; if (!v) return Promise.resolve();
    return api('lpLaden', { vorgang: v }).then(function (d) { if (LP.vorgang === v) { lpDatenSetzen(d); } })
      .catch(function (e) { if (e.code !== 'NETZ') toast(e.message, true); });
  }
  function lpDatenSetzen(d) {
    LP.daten = d;
    try { lokal.set('lp_' + d.lp.vorgang, d); } catch (x) {}
    lpNeuZeichnen();
  }
  function lpNeuZeichnen() {
    if (aktuelleSeite === 'lp') lpZeichnen();
    if (aktuelleSeite === 'lpzettel') lpZettelZeichnen();
    if (aktuelleSeite === 'kamera' && LP.wareAktiv) scanInfo(lpZaehlerHtml());
  }
  function lpOffenLaden() {
    return warteschlange.alle().then(function (l) {
      LP.offen = l.filter(function (x) { return (x.typ === 'lpzettel' || x.typ === 'lpware') && x.daten.vorgang === LP.vorgang; });
    }).catch(function () {});
  }
  /** Ansicht = Stand vom Server + noch nicht gesendete Scans dieses Geräts */
  function lpAnsicht() {
    var d = LP.daten || { positionen: [], abweichungen: [] };
    var pos = (d.positionen || []).map(function (p) { return Object.assign({}, p); });
    var abw = (d.abweichungen || []).slice();
    var lfd = pos.reduce(function (m, p) { return Math.max(m, p.lfd || 0); }, 0);
    LP.offen.forEach(function (o) {
      if (o.typ === 'lpzettel') o.daten.codes.forEach(function (c) { c.partien.forEach(function (pa) { pos.push({ id: c.clientId + pa, lfd: ++lfd, partie: pa, code: c.code, zeit: c.zeit, benutzer: Z.benutzer.name, wartet: true }); }); });
    });
    var erste = {};
    pos.sort(function (a, b) { return a.lfd - b.lfd; });
    pos.forEach(function (p) { if (erste[p.partie]) { p.doppelt = true; p.doppeltVon = erste[p.partie].lfd; } else { p.doppelt = false; erste[p.partie] = p; } });
    LP.offen.forEach(function (o) {
      if (o.typ !== 'lpware') return;
      var p = erste[o.daten.partie];
      if (p && !p.geprueft) { p.geprueft = o.daten.zeit; p.gepruefVon = Z.benutzer.name; p.wartet = true; }
      else if (!p) abw.push({ partie: o.daten.partie, code: o.daten.code, zeit: o.daten.zeit, benutzer: Z.benutzer.name, wartet: true });
    });
    pos.forEach(function (p) { p.fotoLokal = !!fotoLokal[LP.vorgang + '|' + p.partie]; });
    var z = { erwartet: 0, geprueft: 0, offen: 0, doppelt: 0, falsch: abw.length, ohneFoto: 0 };
    pos.forEach(function (p) { if (p.doppelt) z.doppelt++; else { z.erwartet++; if (p.geprueft) { z.geprueft++; if (!p.fotos && !p.fotoLokal) z.ohneFoto++; } } });
    z.offen = z.erwartet - z.geprueft;
    return { lp: d.lp || {}, pos: pos, erste: erste, abw: abw, z: z };
  }
  function lpZaehlerHtml() { var z = lpAnsicht().z; return '<b class="t-gruen">✓ ' + z.geprueft + '</b> von ' + z.erwartet + ' geprüft · <b>' + z.offen + '</b> offen' + (z.falsch ? ' · <b class="t-rot">✗ ' + z.falsch + '</b> falsch' : ''); }
  function lpZeichnen() {
    var v = lpAnsicht(), lp = v.lp, z = v.z;
    if (!lp.vorgang) { $('#lpKopf').innerHTML = '<div class="spinner"></div>'; return; }
    $('#lpKopf').innerHTML = '<div class="lpk-oben"><div><h2>' + esc(lp.lieferant) + '</h2><div>' + esc(lp.bezeichnung) + ' · ' + esc(tagDe(lp.datum)) + '</div></div><button class="rund" id="btnLpEdit" aria-label="Bearbeiten"><svg viewBox="0 0 24 24"><path d="M4 20h4L19 9l-4-4L4 16z"/></svg></button></div>' +
      '<div class="leise klein">' + esc(lp.vorgang) + ' · angelegt von ' + esc(lp.angelegtVon) + (lp.status === 'abgeschlossen' ? ' · <span class="marke">abgeschlossen</span>' : '') + '</div>' +
      (lp.bemerkung ? '<div class="lp-bem">' + esc(lp.bemerkung) + '</div>' : '') +
      ((lp.zettel || []).length ? '<div class="lp-zettel-knoepfe">' + lp.zettel.map(function (z, i) { return '<button class="btn btn-sekundaer" data-zettel="' + i + '">' + (z.typ === 'pdf' ? '📄 Zettel (PDF)' : '📷 Zettel-Foto') + (lp.zettel.length > 1 ? ' ' + (i + 1) : '') + '</button>'; }).join('') + '</div>' : '');
    $('#btnLpEdit').onclick = function () { lpDialog(lp); };
    $$('#lpKopf [data-zettel]').forEach(function (b) { b.onclick = function () { zettelAnsehen(lp.zettel[+b.dataset.zettel], lp); }; });
    var alles = z.erwartet && !z.offen;
    $('#lpFertig').hidden = !alles;
    $('#lpFertig').innerHTML = alles ? '<b>✓ ALLES GEPRÜFT</b>' + mehrzahl(z.erwartet, 'Partie', 'Partien') + ' stimmen' : '';
    $('#lpZahlen').innerHTML = '<div class="zahl"><b>' + z.erwartet + '</b><small>Erwartet</small></div><div class="zahl"><b class="t-gruen">' + z.geprueft + '</b><small>Geprüft ✓</small></div>' +
      '<div class="zahl"><b>' + z.offen + '</b><small>Noch offen</small></div>';
    $('#lpZahlen').className = 'zahlen zahlen3';
    $('#lpBalken').style.width = (z.erwartet ? Math.round(100 * z.geprueft / z.erwartet) : 0) + '%';
    $('#btnLpDoku').hidden = !z.ohneFoto;
    $('#btnLpDoku').innerHTML = ICON.kamera + 'Fotodokumentation · ' + mehrzahl(z.ohneFoto, 'Partie', 'Partien') + ' ohne Foto';
    var gefunden = v.pos.filter(function (p) { return !p.doppelt && p.geprueft; }), fehlend = v.pos.filter(function (p) { return !p.doppelt && !p.geprueft; });
    if (LP.tab === 'falsch') LP.tab = 'liste';
    var tabs = { liste: 'Scanliste (' + v.pos.length + ')', fehlend: 'Fehlend (' + fehlend.length + ')', gefunden: 'Gefunden (' + gefunden.length + ')' };
    $('#lpTabs').innerHTML = Object.keys(tabs).map(function (k) { return '<button data-t="' + k + '" class="' + (LP.tab === k ? 'an' : '') + '">' + tabs[k] + '</button>'; }).join('');
    $$('#lpTabs button').forEach(function (b) { b.onclick = function () { LP.tab = b.dataset.t; lpZeichnen(); }; });
    var html;
    if (LP.tab === 'falsch') html = v.abw.length ? tabelle(['Partie', 'Code-Inhalt', 'Zeit', 'Benutzer'], v.abw.slice().reverse().map(function (a) {
      return '<tr class="z-rot"><td><b>' + esc(a.partie) + '</b></td><td class="code">' + esc(a.code) + '</td><td>' + esc(datumZeit(a.zeit)) + '</td><td>' + esc(a.benutzer) + (a.wartet ? ' <span class="status wartet">wird gespeichert</span>' : '') + (a.id && !a.wartet ? '<button class="mini-weg" data-pr="' + esc(a.id) + '" aria-label="Löschen">' + ICON.muell + '</button>' : '') + '</td></tr>';
    })) : '<div class="leer">Keine falschen Codes.</div>';
    else {
      var l = LP.tab === 'fehlend' ? fehlend : LP.tab === 'gefunden' ? gefunden : v.pos;
      html = l.length ? tabelle(['Nr.', 'Partie', 'Code-Inhalt', 'Prüfstatus', 'Scanzeit'], l.map(posZeile)) : '<div class="leer">' + (LP.tab === 'liste' ? 'Noch keine Codes vom Wareneingabezettel. Tippe auf „Zettel einscannen“.' : LP.tab === 'fehlend' ? 'Nichts mehr offen – alle Partien geprüft. ✓' : 'Noch keine Partie geprüft.') + '</div>';
    }
    $('#lpTabelle').innerHTML = html;
    $('#btnLpLeeren').hidden = !(LP.tab === 'liste' && v.pos.length);
    $$('#lpTabelle [data-weg]').forEach(function (b) { b.onclick = function (e) { e.stopPropagation(); lpPositionWeg(b.dataset.weg); }; });
    $$('#lpTabelle [data-pr]').forEach(function (b) {
      b.onclick = function (e) {
        e.stopPropagation();
        frage('Falschen Scan löschen?', 'Der Eintrag verschwindet aus der Liste „Falsch“.', 'Löschen').then(function (j) {
          if (j) api('pruefungLoeschen', { id: b.dataset.pr }).then(function (d) { lpDatenSetzen(d); toast('Gelöscht.'); }).catch(function (x) { toast(x.message, true); });
        });
      };
    });
    $$('#lpTabelle [data-partie]').forEach(function (b) { b.onclick = function () { sucheOeffnen(b.dataset.partie); }; });
  }
  function tabelle(kopf, zeilen) { return '<table class="tab"><thead><tr>' + kopf.map(function (k) { return '<th>' + k + '</th>'; }).join('') + '</tr></thead><tbody>' + zeilen.join('') + '</tbody></table>'; }
  function posZeile(p) {
    var st = p.doppelt ? '<span class="status wartet">Doppelt (wie Nr. ' + p.doppeltVon + ')</span>'
      : p.geprueft ? '<span class="status ok">✓ geprüft ' + esc(uhrzeit(p.geprueft).slice(0, 5)) + (p.gepruefVon ? ' · ' + esc(p.gepruefVon) : '') + '</span>' + (p.fotos ? ' <span class="status foto">' + mehrzahl(p.fotos, 'Foto', 'Fotos') + '</span>' : '')
      : '<span class="status offen">offen</span>';
    if (p.wartet) st += ' <span class="status wartet">⇪</span>';
    var weg = !p.wartet && p.id ? '<button class="mini-weg" data-weg="' + esc(p.id) + '" aria-label="Löschen">' + ICON.muell + '</button>' : '';
    return '<tr class="' + (p.doppelt ? 'z-gelb' : p.geprueft ? 'z-gruen' : '') + '"><td>' + (p.wartet && !p.lfd ? '…' : p.lfd) + '</td><td><button class="link-partie" data-partie="' + esc(p.partie) + '">' + esc(p.partie) + '</button><small class="nur-schmal">' + esc(uhrzeit(p.zeit)) + '</small></td><td class="code">' + esc(p.code) + '</td><td>' + st + '</td><td><span class="nur-breit">' + esc(uhrzeit(p.zeit)) + '</span>' + weg + '</td></tr>';
  }
  function lpPositionWeg(id) {
    var p = lpAnsicht().pos.filter(function (x) { return x.id === id; })[0]; if (!p) return;
    frage('Eintrag löschen?', 'Nr. ' + p.lfd + ' · ' + p.partie + ' wird aus der Scanliste gelöscht.', 'Löschen').then(function (j) {
      if (!j) return;
      api('lpPositionLoeschen', { id: id }).then(function (d) { lpDatenSetzen(d); toast('Gelöscht.'); }).catch(function (e) { toast(e.message, true); });
    });
  }
  function lpScanAufUebersicht() { ton('warnung'); toast('Bitte zuerst „Zettel einscannen“ oder „Ware prüfen“ antippen.', true); }

  /* ---------- Eingang: vom Warenprogramm / WhatsApp in Google Drive abgelegte Zettel ---------- */
  var eingang = { laeuft: false, zahl: 0, url: '' };
  function eingangPruefen(uebernehmen) {
    if (!Z.token || eingang.laeuft) return;
    api('eingangListe', {}, { stumm: true, timeout: 20000 }).then(function (d) {
      eingang.zahl = d.dateien.length; eingang.url = d.url;
      if (d.mail && d.mail.fehler && !eingang.mailFehler) { eingang.mailFehler = true; toast('E-Mail-Abholung: ' + d.mail.fehler, true); }
      eingangAnzeigen();
      if (uebernehmen && d.dateien.length && aktuelleSeite === 'lpliste') eingangUebernehmen(d.dateien);
      if (aktuelleSeite === 'start') startHinweise();
    }).catch(function () {});
  }
  function eingangAnzeigen(text) {
    var el = $('#eingangHinweis'); if (!el) return;
    el.innerHTML = text ? '<div class="hinweis hinweis-eingang"><div class="spinner" style="width:28px;height:28px;border-width:3px"></div><span><b>' + esc(text) + '</b></span></div>'
      : eingang.zahl ? '<button class="hinweis hinweis-eingang" id="btnEingang">' + ICON.kamera + '<span><b>' + mehrzahl(eingang.zahl, 'Zettel', 'Zettel') + ' im Eingang</b><small>Antippen zum Übernehmen</small></span></button>' : '';
    if ($('#btnEingang')) $('#btnEingang').onclick = function () { eingangPruefen(true); };
  }
  function eingangUebernehmen(dateien) {
    eingang.laeuft = true;
    var fertig = 0, fehler = 0, kette = Promise.resolve();
    dateien.forEach(function (f, i) {
      kette = kette.then(function () {
        eingangAnzeigen('Eingang: Zettel ' + (i + 1) + ' von ' + dateien.length + ' wird übernommen …');
        return api('eingangNehmen', { id: f.id }, { timeout: 120000 }).then(function (r) {
          if (r.vergeben) return;
          var bytes = Uint8Array.from(atob(r.daten), function (c) { return c.charCodeAt(0); });
          var datei = new File([bytes], r.name, { type: r.mime });
          return zettelNeu(datei, { still: true, quelle: 'Eingang' }).then(function (v) {
            fertig++; return api('eingangErledigt', { id: f.id, vorgang: v });
          }, function (e) {
            fehler++; return api('eingangZurueck', { id: f.id, fehler: e.message });
          });
        }).catch(function () { fehler++; });
      });
    });
    kette.then(function () {
      eingang.laeuft = false; eingang.zahl = 0; eingangAnzeigen();
      if (fertig) toast(mehrzahl(fertig, 'Zettel', 'Zettel') + ' aus dem Eingang übernommen.');
      if (fehler) toast(mehrzahl(fehler, 'Datei', 'Dateien') + ' im Eingang ohne lesbaren Code – liegt im Ordner „erledigt“.', true);
      api('lpListe').then(function (d) { LP.liste = d.liste; if (aktuelleSeite === 'lpliste') lpListeZeichnen(); }).catch(function () {});
    });
  }
  setInterval(function () { if (!document.hidden && (aktuelleSeite === 'lpliste' || aktuelleSeite === 'start')) eingangPruefen(aktuelleSeite === 'lpliste'); }, 60000);

  /* ---------- Zettel ansehen (Foto oder PDF) ---------- */
  var zaLauf = 0, zaAktuell = null;
  /** Zettel-Dateien ändern sich nie → einmal laden, danach sofort aus dem Speicher des Geräts. */
  var zettelSpeicher = {};
  function zettelHolen(id) {
    if (zettelSpeicher[id]) return zettelSpeicher[id];
    var schluessel = './__zettel/' + id;
    var p = (window.caches ? caches.open('warenfoto-zettel').then(function (c) { return c.match(schluessel); }).then(function (r) { return r ? r.json() : null; }).catch(function () { return null; }) : Promise.resolve(null))
      .then(function (d) {
        if (d) return d;
        return api('zettelLaden', { id: id }, { timeout: 120000 }).then(function (d2) {
          if (window.caches) caches.open('warenfoto-zettel').then(function (c) { return c.put(schluessel, new Response(JSON.stringify(d2), { headers: { 'Content-Type': 'application/json' } })); }).catch(function () {});
          return d2;
        });
      });
    zettelSpeicher[id] = p;
    p.catch(function () { delete zettelSpeicher[id]; });
    return p;
  }
  function zettelVorladen(lp) {
    if (lp && lp.zettel && lp.zettel.length) setTimeout(function () { zettelHolen(lp.zettel[0].id).catch(function () {}); }, 1500);
  }
  function zettelAnsehen(z, lp) {
    var lauf = ++zaLauf; zaAktuell = { z: z, lp: lp };
    $('#zettelAnsicht').hidden = false; verlaufPush();
    $('#zaInfo').textContent = (lp.lieferant || '') + ' · ' + tagDe(lp.datum);
    $('#zaSeiten').innerHTML = '<div class="spinner" style="margin:40px auto"></div>';
    zettelHolen(z.id).then(function (d) {
      if (lauf !== zaLauf || $('#zettelAnsicht').hidden) return;      // inzwischen geschlossen
      var el = $('#zaSeiten');
      if (!/pdf/i.test(d.mime)) { el.innerHTML = '<img src="data:' + d.mime + ';base64,' + d.daten + '" alt="Zettel">'; return; }
      el.innerHTML = '';
      var bytes = Uint8Array.from(atob(d.daten), function (c) { return c.charCodeAt(0); });
      return pdfjs().then(function (m) { return m.getDocument({ data: bytes }).promise; }).then(function (doc) {
        var k = Promise.resolve();
        for (var i = 1; i <= Math.min(doc.numPages, 20); i++) (function (nr) {
          k = k.then(function () { if (lauf !== zaLauf) return null; return doc.getPage(nr); }).then(function (seite) {
            if (!seite || lauf !== zaLauf) return;
            var ziel = Math.min(1600, Math.max(1000, window.innerWidth * (window.devicePixelRatio || 1)));
            var v = seite.getViewport({ scale: Math.min(2.5, ziel / seite.getViewport({ scale: 1 }).width) });
            var c = document.createElement('canvas'); c.width = v.width; c.height = v.height; el.appendChild(c);
            return seite.render({ canvasContext: c.getContext('2d'), viewport: v }).promise;
          });
        })(i);
        return k;
      });
    }).catch(function (e) { $('#zaSeiten').innerHTML = '<div class="leer">' + esc(e.message) + '</div>'; });
  }
  function zettelAnsichtZu() { zaLauf++; $('#zettelAnsicht').hidden = true; $('#zaSeiten').innerHTML = ''; }
  // Schließen per Knopf: Ansicht zu und den Verlaufs-Eintrag wieder entfernen (Zurück-Wischen bleibt richtig)
  function zettelSchliessen(e) {
    if (e) { e.preventDefault(); e.stopPropagation(); }
    if ($('#zettelAnsicht').hidden) return;
    zettelAnsichtZu();
    if (verlaufTief > 0) { popIgnorieren++; verlaufTief--; history.back(); }
  }
  $('#zaDruck').addEventListener('click', function () {
    var seiten = $$('#zaSeiten canvas, #zaSeiten img');
    if (!seiten.length) { toast('Zettel lädt noch …'); return; }
    var d = $('#druckBereich');
    d.innerHTML = seiten.map(function (x) {
      return '<img src="' + (x.tagName === 'CANVAS' ? x.toDataURL('image/jpeg', 0.92) : x.src) + '" alt="">';
    }).join('');
    d.hidden = false;
    var bilder = $$('img', d), fertig = 0;
    function los() { setTimeout(function () { window.print(); setTimeout(druckAufraeumen, 60000); }, 50); }
    bilder.forEach(function (b) { if (b.complete) fertig++; else b.onload = b.onerror = function () { if (++fertig === bilder.length) los(); }; });
    if (fertig === bilder.length) los();
  });
  function druckAufraeumen() { var d = $('#druckBereich'); d.hidden = true; d.innerHTML = ''; }
  window.addEventListener('afterprint', druckAufraeumen);
  $('#zaWeg').addEventListener('click', function () {
    var a = zaAktuell; if (!a) return;
    frage('Zettel löschen?', 'Der Zettel wird aus dieser Lieferantenprüfung gelöscht. Die gescannten Codes und Fotos bleiben.', 'Löschen').then(function (ja) {
      if (!ja) return;
      api('lpZettelLoeschen', { vorgang: a.lp.vorgang, id: a.z.id }).then(function (d) {
        zettelSchliessen();
        if (LP.vorgang === a.lp.vorgang) lpDatenSetzen(d);
        toast('Zettel gelöscht.');
      }).catch(function (e) { toast(e.message, true); });
    });
  });
  ['#zaZu', '#zaZu2'].forEach(function (id) { $(id).addEventListener('click', zettelSchliessen); $(id).addEventListener('touchend', zettelSchliessen); });

  /* ---------- Fotos einer Lieferantenprüfung ---------- */
  function lpFotosLaden() {
    var v = LP.vorgang; if (!v) return;
    api('lpFotos', { vorgang: v }, { stumm: true }).then(function (d) {
      if (LP.vorgang !== v) return;
      LP.fotos = d.fotos;
      lpFotosZeichnen();
    }).catch(function () {});
  }
  function lpFotosZeichnen() {
    var f = LP.fotos || [], el = $('#lpFotos'); if (!el) return;
    el.innerHTML = f.length ? '<div class="lp-fotos-titel">Fotos (' + f.length + ')</div><div class="galerie">' + f.map(function (x, i) {
      return '<div class="bild-rahmen"><button class="bild-karte" data-i="' + i + '"><div class="bk-bild" style="background-image:url(data:image/jpeg;base64,' + x.vorschau + ')"></div><div class="bk-text"><b>' + esc(x.dateiname) + '</b>' + esc(datumZeit(x.aufnahme)) + '</div></button>' +
        '<button class="bk-weg" data-weg="' + i + '" aria-label="Foto löschen">' + ICON.muell + '</button></div>';
    }).join('') + '</div>' : '';
    $$('.bild-karte', el).forEach(function (b) { b.onclick = function () { galerie = f; galerieKontext = 'lp'; lightboxAuf(+b.dataset.i); }; });
    $$('.bk-weg', el).forEach(function (b) { b.onclick = function () { galerie = f; galerieKontext = 'lp'; galerieFotoLoeschen(+b.dataset.weg); }; });
  }

  /* ---------- Wareneingabezettel scannen ---------- */
  $('#btnLpZettel').addEventListener('click', function () { lpZettelOeffnen(); });
  function lpZettelOeffnen() {
    zeige('lpzettel');
    $('#lzLetzter').innerHTML = '<div class="lz-bereit">' + ICON.kamera + '<div><b>Zettel fotografieren</b><small>Den ganzen Wareneingabezettel aufs Foto – alle Codes werden gelesen, jeder genau einmal.' + (istTouch ? '' : ' Am PC: PDF oder Bild einfach hierher ziehen.') + (scannerAktiv() ? ' Oder Codes mit dem Handscanner scannen.' : '') + '</small></div></div>';
    lpZettelZeichnen();
  }
  function lpZettelZeichnen() {
    var v = lpAnsicht();
    $('#lzKopf').textContent = (v.lp.lieferant || '') + ' · ' + (v.lp.bezeichnung || '') + ' ' + tagDe(v.lp.datum);
    $('#lzZahl').innerHTML = '<b>' + v.pos.length + '</b> Codes/Partien in der Liste · <b>' + v.z.erwartet + '</b> verschiedene Partien' + (v.z.doppelt ? ' · <b class="t-gelb">' + v.z.doppelt + '</b> doppelt' : '');
    $('#lzTabelle').innerHTML = v.pos.length ? tabelle(['Nr.', 'Partie', 'Code-Inhalt', 'Prüfstatus', 'Scanzeit'], v.pos.slice().reverse().map(posZeile)) : '';
    $('#btnLzLeeren').hidden = !v.pos.length;
    $$('#lzTabelle [data-weg]').forEach(function (b) { b.onclick = function (e) { e.stopPropagation(); lpPositionWeg(b.dataset.weg); }; });
  }
  /** Codes vom Wareneingabezettel übernehmen – jeder Code-Inhalt genau einmal. */
  function lpZettelCode(text, format) { lpZettelCodes([text], format); }
  function lpZettelCodes(texte, format) {
    var v = lpAnsicht(), codesDa = {}, ergebnis = [], codes = [], neuNr = v.pos.length + 1, zeit = new Date().toISOString();
    v.pos.forEach(function (p) { codesDa[p.code] = p; });
    texte.forEach(function (text) {
      if (codesDa[text]) { ergebnis.push({ art: 'schon', text: text, partie: codesDa[text].partie }); return; }
      var r = PA.partienAusCode(text, Z.einst);
      var partien = (r.partien || []).filter(function (pa) { return /^[A-Z0-9][A-Z0-9\-]{0,39}$/.test(pa); });
      if (!partien.length) { ergebnis.push({ art: 'fehler', text: text, fehler: r.fehler || 'Keine gültige Partienummer.' }); return; }
      codesDa[text] = { partie: partien.join(', ') };
      var cid = uuid();
      codes.push({ clientId: cid, code: text, partien: partien, zeit: zeit });
      partien.forEach(function (pa) { ergebnis.push({ art: v.erste[pa] ? 'doppelt' : 'neu', text: text, partie: pa, nr: neuNr++ }); v.erste[pa] = v.erste[pa] || true; });
    });
    if (codes.length) {
      var item = { typ: 'lpzettel', clientId: codes[0].clientId, erstellt: Date.now(), daten: { vorgang: LP.vorgang, codes: codes } };
      LP.offen.push(item);
      warteschlange.hinzufuegen(item);
    }
    var neu = ergebnis.filter(function (e) { return e.art === 'neu' || e.art === 'doppelt'; }).length;
    var schon = ergebnis.filter(function (e) { return e.art === 'schon'; }).length;
    var fehler = ergebnis.filter(function (e) { return e.art === 'fehler'; }).length;
    ton(neu ? (fehler ? 'warnung' : 'gut') : fehler ? 'schlecht' : 'warnung');
    var farbe = neu ? (fehler ? 'gelb' : 'gruen') : fehler ? 'rot' : 'gelb';
    var datei = /Foto|PDF/.test(format || ''), wo = /PDF/.test(format || '') ? 'in der PDF' : 'auf dem Foto';
    var titel = datei ? (texte.length ? mehrzahl(texte.length, 'Code', 'Codes') + ' ' + wo + ' erkannt' : 'Kein Code ' + wo + ' gefunden')
      : neu ? 'Übernommen' : schon ? 'Schon in der Liste' : 'Nicht erkannt';
    var zusammen = [neu ? neu + ' übernommen' : '', schon ? schon + ' schon in der Liste (nicht nochmal genommen)' : '', fehler ? fehler + ' ohne Partienummer' : ''].filter(Boolean).join(' · ');
    var zeilen = ergebnis.map(function (e) {
      if (e.art === 'neu') return '<div>✓ Nr. ' + e.nr + ' · <b>' + esc(e.partie) + '</b></div>';
      if (e.art === 'doppelt') return '<div>✓ Nr. ' + e.nr + ' · <b>' + esc(e.partie) + '</b> – Partie doppelt</div>';
      if (e.art === 'schon') return '<div class="blass">= ' + esc(e.partie) + ' – Code schon in der Liste</div>';
      return '<div>✗ ' + esc(e.fehler) + '<pre>' + esc(e.text.slice(0, 200)) + '</pre></div>';
    }).join('');
    $('#lzLetzter').innerHTML = '<div class="lz-meldung ' + (texte.length ? farbe : 'rot') + '"><b>' + esc(titel) + '</b>' + (zusammen ? '<div class="lz-zus">' + esc(zusammen) + '</div>' : '') +
      '<div class="lz-zeilen">' + zeilen + '</div><small>' + esc(format || '') + ' · ' + uhrzeit(zeit) + '</small></div>';
    lpZettelZeichnen();
  }
  /* PDF lesen (pdf.js, nur bei Bedarf geladen): jede Seite als Bild → alle Codes, jeder genau einmal */
  var pdfjsBereit = null;
  function pdfjs() {
    if (!pdfjsBereit) pdfjsBereit = import('./pdf.min.mjs?v=4.10.38').then(function (m) { m.GlobalWorkerOptions.workerSrc = 'pdf.worker.min.mjs?v=4.10.38'; return m; }).catch(function (e) { pdfjsBereit = null; throw e; });
    return pdfjsBereit;
  }
  function istPdf(datei) { return /pdf/i.test(datei.type || '') || /\.pdf$/i.test(datei.name || ''); }
  function codesAusPdf(datei, fortschritt) {
    var alle = [], gesehen = {}, textZeilen = [];
    return datei.arrayBuffer().then(function (buf) { return pdfjs().then(function (m) { return m.getDocument({ data: new Uint8Array(buf) }).promise; }); }).then(function (doc) {
      var kette = Promise.resolve(), n = Math.min(doc.numPages, 30);
      for (var i = 1; i <= n; i++) (function (nr) {
        kette = kette.then(function () { if (fortschritt) fortschritt(nr, n); return doc.getPage(nr); }).then(function (seite) {
          var v1 = seite.getViewport({ scale: 1 }), skala = Math.min(4, 3000 / Math.max(v1.width, v1.height)), v = seite.getViewport({ scale: skala });
          var c = document.createElement('canvas'); c.width = Math.round(v.width); c.height = Math.round(v.height);
          var ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
          var text = seite.getTextContent().then(function (tc) {
            var zeilen = {};
            tc.items.forEach(function (it) { if (!it.str) return; var y = Math.round(it.transform[5] / 3); (zeilen[y] = zeilen[y] || []).push({ x: it.transform[4], s: it.str }); });
            Object.keys(zeilen).map(Number).sort(function (a, b) { return b - a; }).forEach(function (y) {
              textZeilen.push(zeilen[y].sort(function (a, b) { return a.x - b.x; }).map(function (i) { return i.s; }).join(' ').replace(/\s+/g, ' ').trim());
            });
          }).catch(function () {});
          return text.then(function () { return seite.render({ canvasContext: ctx, viewport: v }).promise; }).then(function () { return alleCodesAusBild(c); });
        }).then(function (texte) { texte.forEach(function (t) { if (!gesehen[t]) { gesehen[t] = true; alle.push(t); } }); });
      })(i);
      return kette.then(function () { return { texte: alle, seiten: n, text: textZeilen.filter(Boolean).join('\n') }; });
    });
  }
  /** Foto/PDF lesen → { texte: [Code-Inhalte], text: PDF-Text, seiten, pdf } */
  function leseZettel(datei, fortschritt) {
    if (istPdf(datei)) return codesAusPdf(datei, fortschritt).then(function (r) { r.pdf = true; return r; });
    return ladeBild(datei).then(alleCodesAusBild).then(function (t) { return { texte: t, text: '', pdf: false }; });
  }
  var EIGENE_NAMEN = /aufderheide|adh24/i;
  /* ---- Lieferanten mit Merkmalen (Einstellungen) ---- */
  Z.lieferanten = lokal.get('lieferanten') || [];
  function lieferantenLaden() {
    return api('lieferantenListe', {}, { stumm: true }).then(function (d) { Z.lieferanten = d.lieferanten; lokal.set('lieferanten', d.lieferanten); return d.lieferanten; }).catch(function () { return Z.lieferanten; });
  }
  function normText(t) { return String(t || '').toUpperCase().replace(/Ä/g, 'AE').replace(/Ö/g, 'OE').replace(/Ü/g, 'UE').replace(/ß/g, 'SS'); }
  /** Welcher hinterlegte Lieferant passt? Merkmale (Lieferantennummer, Kürzel …) und der Name werden im Text und in den Codes gesucht. */
  function lieferantNachMerkmal(text, codes) {
    var heu = normText((text || '') + '\n' + (codes || []).join('\n')), ohneLeer = heu.replace(/\s+/g, '');
    var best = null;
    (Z.lieferanten || []).forEach(function (l) {
      [l.name].concat(l.merkmale || []).forEach(function (m) {
        var n = normText(m).trim(); if (n.length < 2) return;
        var re = new RegExp('(?:^|[^A-Z0-9])' + n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s*') + '(?![A-Z0-9])');
        var treffer = re.test(heu) || (/^[0-9A-Z\-]{4,}$/.test(n) && /[0-9]/.test(n) && ohneLeer.indexOf(n) >= 0);
        if (treffer && (!best || n.length > best.laenge)) best = { name: l.name, merkmal: m, laenge: n.length };
      });
    });
    return best;
  }
  /** Zettel ohne erkannten Lieferanten („Zettel 18.12. 17:20“) nachträglich zuordnen,
   *  sobald es passende Lieferanten gibt. Ändert nur den Namen dieser Prüfungen. */
  var nzLaeuft = false;
  function pdfText(bytes) {
    return pdfjs().then(function (m) { return m.getDocument({ data: bytes }).promise; }).then(function (doc) {
      var k = Promise.resolve(), zeilen = [];
      for (var i = 1; i <= Math.min(doc.numPages, 10); i++) (function (nr) {
        k = k.then(function () { return doc.getPage(nr); }).then(function (s) { return s.getTextContent(); }).then(function (tc) { zeilen.push(tc.items.map(function (x) { return x.str + (x.hasEOL ? '\n' : ' '); }).join('')); });
      })(i);
      return k.then(function () { return zeilen.join('\n'); });
    });
  }
  function nachZuordnen(laut) {
    if (nzLaeuft || !Z.token || !(Z.lieferanten || []).length) return Promise.resolve(0);
    nzLaeuft = true;
    var stand = JSON.stringify(Z.lieferanten), versucht = lokal.get('nzVersucht') || {}, n = 0;
    return api('lpListe', {}, { stumm: true }).then(function (d) {
      LP.liste = d.liste;
      var offen = d.liste.filter(function (lp) { return /^Zettel \d/.test(lp.lieferant) && lp.zettel && lp.zettel.length && versucht[lp.vorgang] !== stand; }).slice(0, 15);
      if (laut && offen.length) toast(mehrzahl(offen.length, 'Zettel', 'Zettel') + ' ohne Lieferant werden geprüft …');
      var k = Promise.resolve();
      offen.forEach(function (lp) {
        k = k.then(function () { return zettelHolen(lp.zettel[0].id); }).then(function (z) {
          var bytes = Uint8Array.from(atob(z.daten), function (c) { return c.charCodeAt(0); });
          if (/pdf/i.test(z.mime)) return pdfText(bytes);
          return textAusFoto(new File([bytes], z.name || 'zettel.jpg', { type: z.mime }));
        }).then(function (text) {
          versucht[lp.vorgang] = stand; lokal.set('nzVersucht', versucht);
          var t = lieferantNachMerkmal(text, []);
          if (!t) return;
          return api('lpSpeichern', { vorgang: lp.vorgang, clientId: '', lieferant: t.name, datum: lp.datum, bezeichnung: lp.bezeichnung, status: lp.status,
            bemerkung: lp.bemerkung || ('Lieferant erkannt über „' + t.merkmal + '“') }, { stumm: true }).then(function (r) {
            n++; for (var i = 0; i < LP.liste.length; i++) if (LP.liste[i].vorgang === lp.vorgang) LP.liste[i].lieferant = t.name;
          });
        }).catch(function () {});
      });
      return k;
    }).then(function () {
      nzLaeuft = false;
      if (n) { toast(mehrzahl(n, 'Zettel', 'Zettel') + ' nachträglich dem Lieferanten zugeordnet.'); if (aktuelleSeite === 'lpliste' && typeof lpListeZeichnen === 'function') lpListeZeichnen(); }
      else if (laut) toast('Gespeichert.');
      return n;
    }, function () { nzLaeuft = false; return 0; });
  }
  /** Texterkennung (OCR) für fotografierte Zettel – läuft im Gerät, wird nur bei Bedarf geladen */
  var ocrBereit = null;
  function ocrStarten() {
    if (!ocrBereit) {
      var basis = new URL('ocr/', location.href).href;
      ocrBereit = new Promise(function (res, rej) { var sc = document.createElement('script'); sc.src = basis + 'tesseract.min.js'; sc.onload = res; sc.onerror = rej; document.head.appendChild(sc); })
        .then(function () { return window.Tesseract.createWorker('deu', 1, { workerPath: basis + 'worker.min.js', corePath: basis + 'tesseract-core-simd-lstm.js', workerBlobURL: false, langPath: basis.replace(/\/$/, ''), gzip: true, cacheMethod: 'write' }); })
        .catch(function (e) { ocrBereit = null; throw e; });
    }
    return ocrBereit;
  }
  function textAusFoto(datei) {
    return Promise.all([ocrStarten(), ladeBild(datei)]).then(function (x) {
      var w = x[1].width || x[1].naturalWidth, h = x[1].height || x[1].naturalHeight, f = Math.min(1, 2200 / Math.max(w, h));
      var c = document.createElement('canvas'); c.width = Math.round(w * f); c.height = Math.round(h * f);
      var ctx = c.getContext('2d'); ctx.filter = 'grayscale(1) contrast(1.4)'; ctx.drawImage(x[1], 0, 0, c.width, c.height);
      return x[0].recognize(c).then(function (r) { return (r && r.data && r.data.text) || ''; });
    });
  }
  /** Lieferant aus dem Text des Zettels (PDF) – z. B. „Lieferant: VDH“ */
  function lieferantAusText(text) {
    var z = String(text || '').split('\n').map(function (x) { return x.trim(); }).filter(Boolean);
    var sauber = function (n) { return n.replace(/^(nr\.?|nummer)?\s*[:#]?\s*\d{2,}\s*[-–:]?\s*/i, '').replace(/\s{2,}.*$/, '').replace(/[,;].*$/, '').trim().slice(0, 60); };
    var label = /^(lieferant(?:en)?(?:name)?|lieferer|absender|versender|kreditor|supplier|vendor|leverancier)\b(?:\s*(?:nr\.?|nummer)\s*[:#]?\s*\d+)?\s*[:\-]?\s*(.*)$/i;
    for (var i = 0; i < z.length; i++) {
      var m = label.exec(z[i]);
      if (m) { var n = sauber(m[2]); if (n.length >= 2 && !EIGENE_NAMEN.test(n)) return n; if (z[i + 1] && !EIGENE_NAMEN.test(z[i + 1])) { n = sauber(z[i + 1]); if (n.length >= 2) return n; } }
    }
    var firma = /\b(GmbH|KG|AG|B\.\s?V\.?|BV|e\.\s?K\.|OHG|GbR|Ltd\.?|UG|S\.A\.|N\.V\.|Kwekerij|Gärtnerei|Gartenbau|Baumschule|Blumen|Pflanzen|Flora)\b/i;
    for (var j = 0; j < z.length; j++) if (firma.test(z[j]) && !EIGENE_NAMEN.test(z[j]) && z[j].length <= 80) return sauber(z[j]);
    return '';
  }
  function datumAusText(text) {
    var m = /\b(\d{1,2})\.(\d{1,2})\.(\d{4}|\d{2})\b/.exec(String(text || ''));
    if (!m) return '';
    var j = m[3].length === 2 ? '20' + m[3] : m[3];
    return j + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[1]).slice(-2);
  }
  /** Zettel-Datei für die Ablage vorbereiten (Fotos verkleinert, PDF wie es ist) */
  function zettelFuerAblage(datei) {
    if (istPdf(datei)) return datei.size > 12 * 1024 * 1024 ? Promise.resolve(null) : datei.arrayBuffer().then(function (b) {
      var u8 = new Uint8Array(b), s2 = '', k = 0x8000; for (var i = 0; i < u8.length; i += k) s2 += String.fromCharCode.apply(null, u8.subarray(i, i + k));
      return { mime: 'application/pdf', daten: btoa(s2) };
    });
    return ladeBild(datei).then(function (img) {
      var w = img.width || img.naturalWidth, h = img.height || img.naturalHeight, f = Math.min(1, 2400 / Math.max(w, h));
      var c = document.createElement('canvas'); c.width = Math.round(w * f); c.height = Math.round(h * f);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      return { mime: 'image/jpeg', daten: c.toDataURL('image/jpeg', 0.8).split(',')[1] };
    }).catch(function () { return null; });
  }
  /**
   * NEUER ZETTEL: Datei lesen → Lieferant/Datum erkennen → Lieferantenprüfung automatisch anlegen → Codes übernehmen.
   * Ist derselbe Zettel schon da, wird die vorhandene Prüfung geöffnet (nichts doppelt).
   * opt.still: nicht öffnen (Eingang im Hintergrund). Liefert den Vorgang.
   */
  function zettelNeu(datei, opt) {
    opt = opt || {};
    var pdf = istPdf(datei);
    if (!pdf && !/^image\//i.test(datei.type || 'image/')) { toast('Bitte ein Foto oder eine PDF-Datei nehmen.', true); return Promise.resolve(null); }
    if (!opt.still) zettelArbeit(pdf ? 'PDF wird gelesen …' : 'Zettel wird gelesen …');
    var gelesen;
    var weiter = leseZettel(datei, function (nr, n) { if (!opt.still && n > 1) zettelArbeit('PDF wird gelesen … Seite ' + nr + ' von ' + n); }).then(function (r) {
      gelesen = r;
      if (!r.texte.length) throw ApiFehler(pdf ? 'In der PDF wurde kein Code gefunden.' : 'Auf dem Foto wurde kein Code gefunden. Bitte den ganzen Zettel scharf fotografieren.', 'KEINE_CODES');
      return api('lpSucheCodes', { codes: r.texte });
    }).then(function (such) {
      if (such.vorgang && such.treffer >= gelesen.texte.length) return { vorgang: such.vorgang, schonDa: true, doppelt: true };
      if (such.vorgang && such.treffer >= Math.ceil(gelesen.texte.length / 2)) return { vorgang: such.vorgang, schonDa: true };
      // Lieferant: 1. hinterlegte Merkmale in PDF-Text/Codes, 2. bei Fotos Texterkennung, 3. „Lieferant: …“ im PDF-Text
      var treffer = lieferantNachMerkmal(gelesen.text, gelesen.texte);
      var ocr = (!treffer && !pdf && Z.lieferanten && Z.lieferanten.length)
        ? (opt.still ? Promise.resolve('') : (zettelArbeit('Lieferant wird gesucht …'), Promise.resolve())).then(function () { return textAusFoto(datei); }).catch(function () { return ''; })
        : Promise.resolve('');
      return ocr.then(function (ocrText) {
        if (!treffer && ocrText) treffer = lieferantNachMerkmal(ocrText, []);
        return neuAnlegen(such, treffer);
      });
    });
    function neuAnlegen(such, treffer) {
      var lieferant = treffer ? treffer.name : lieferantAusText(gelesen.text), jetzt = new Date();
      var name = lieferant || ('Zettel ' + jetzt.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' }).replace(/\.$/, '') + '. ' + jetzt.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }));
      return zettelFuerAblage(datei).then(function (z) {
        return api('lpSpeichern', { clientId: uuid(), lieferant: name, datum: datumAusText(gelesen.text) || heuteIso(), bezeichnung: 'Wareneingang', bemerkung: treffer ? 'Lieferant erkannt über „' + treffer.merkmal + '“' : '', quelle: opt.quelle || (pdf ? 'PDF' : 'Foto'), zettel: z }, { timeout: 120000 });
      }).then(function (d) { LP.liste.unshift(d.lp); return { vorgang: d.lp.vorgang, daten: d, erkannt: !!lieferant }; });
    }
    return weiter.then(function (x) {
      var format = (opt.quelle ? opt.quelle + ' · ' : '') + (pdf ? 'PDF' + (gelesen.seiten > 1 ? ' (' + gelesen.seiten + ' Seiten)' : '') : 'Foto');
      if (opt.still) {
        var codes = codesFuerServer(gelesen.texte);
        return (codes.length ? api('lpZettel', { vorgang: x.vorgang, codes: codes }) : Promise.resolve()).then(function () { return x.vorgang; });
      }
      if (x.doppelt && !opt.still) { zettelArbeitZu(); ton('warnung'); toast('Diesen Zettel gibt es schon (' + x.vorgang + ') – verworfen.', true); return x.vorgang; }
      return lpOeffnenAsync(x.vorgang, x.daten).then(function () {
        lpZettelOeffnen();
        if (x.schonDa) toast('Zettel gehört zu ' + x.vorgang + ' – nur neue Codes werden ergänzt.');
        lpZettelCodes(gelesen.texte, format);
        if (!x.schonDa && !x.erkannt) $('#lzLetzter').insertAdjacentHTML('beforeend', '<button class="lz-hinweis" id="lzLiefSetzen">Lieferant nicht erkannt – hier antippen und eintragen. Mit Merkmal (z. B. Lieferantennummer) wird er nächstes Mal automatisch erkannt.</button>');
        if ($('#lzLiefSetzen')) $('#lzLiefSetzen').onclick = function () { lpDialog(lpAnsicht().lp); };
        return x.vorgang;
      });
    }).catch(function (e) {
      if (!opt.still) { zettelArbeitZu(); ton('schlecht'); dialog('<h2>Zettel nicht übernommen</h2><p>' + esc(e.message) + '</p>' + (e.code === 'NETZ' ? '<p class="leise">Für neue Zettel wird Internet benötigt.</p>' : '') + '<div class="dlg-knoepfe"><button class="btn btn-primaer btn-gross" id="zfOk">OK</button></div>', function (k) { $('#zfOk', k).onclick = dialogZu; }); }
      throw e;
    });
  }
  function codesFuerServer(texte) {
    var zeit = new Date().toISOString(), out = [];
    texte.forEach(function (t) {
      var r = PA.partienAusCode(t, Z.einst), p = (r.partien || []).filter(function (pa) { return /^[A-Z0-9][A-Z0-9\-]{0,39}$/.test(pa); });
      if (p.length) out.push({ clientId: uuid(), code: t, partien: p, zeit: zeit });
    });
    return out;
  }
  function zettelArbeit(text) { $('#arbeit').hidden = false; $('#arbeitText').textContent = text; }
  function zettelArbeitZu() { $('#arbeit').hidden = true; }
  function lpOeffnenAsync(v, d) { lpOeffnen(v, d); zettelArbeitZu(); return lpOffenLaden(); }

  /** Foto oder PDF zur GEÖFFNETEN Lieferantenprüfung hinzufügen */
  function zettelDatei(datei) {
    if (!datei) return;
    if (aktuelleSeite !== 'lpzettel') lpZettelOeffnen();
    var pdf = istPdf(datei);
    if (!pdf && !/^image\//i.test(datei.type || 'image/')) { toast('Bitte ein Foto oder eine PDF-Datei nehmen.', true); return; }
    $('#lzLetzter').innerHTML = '<div class="lz-bereit"><div class="spinner"></div><div><b id="lzLese">' + (pdf ? 'PDF wird gelesen …' : 'Codes werden gelesen …') + '</b><small>Jeder Code wird genau einmal übernommen.</small></div></div>';
    $('#btnLzFoto').disabled = $('#btnLzDatei').disabled = true;
    var vg = LP.vorgang;
    leseZettel(datei, function (nr, n) { var el = $('#lzLese'); if (el && n > 1) el.textContent = 'PDF wird gelesen … Seite ' + nr + ' von ' + n; })
      .then(function (r) {
        if (!r.texte.length) return r;
        return api('lpSucheCodes', { codes: r.texte }).then(function (such) {
          r.doppelt = such.vorgang && such.treffer >= r.texte.length ? such.vorgang : ''; return r;
        }, function () { return r; });
      })
      .then(function (r) {
        if (r.doppelt) {
          ton('warnung');
          $('#lzLetzter').innerHTML = '<div class="lz-meldung rot"><b>Diesen Zettel gibt es schon' + (r.doppelt !== vg ? ' (' + esc(r.doppelt) + ')' : ' in dieser Prüfung') + ' – verworfen.</b></div>';
          return;
        }
        lpZettelCodes(r.texte, pdf ? 'PDF' + (r.seiten > 1 ? ' (' + r.seiten + ' Seiten)' : '') : 'Foto');
        if (r.texte.length) zettelFuerAblage(datei).then(function (z) { if (z) api('lpZettelAblegen', { vorgang: vg, zettel: z }, { timeout: 120000 }).then(function (d) { if (LP.vorgang === vg) lpDatenSetzen(d); }).catch(function () {}); });
      })
      .catch(function () { $('#lzLetzter').innerHTML = '<div class="lz-meldung rot"><b>' + (pdf ? 'PDF' : 'Foto') + ' konnte nicht gelesen werden.</b></div>'; ton('schlecht'); })
      .then(function () { $('#btnLzFoto').disabled = $('#btnLzDatei').disabled = false; });
  }
  // PDF/Foto am Computer einfach in die Lieferantenprüfung ziehen
  (function () {
    var zaehler = 0;
    var aufLp = function () { return (aktuelleSeite === 'lp' || aktuelleSeite === 'lpzettel') && LP.vorgang; };
    var erlaubt = function () { return Z.token && ['login', 'laden', 'kamera', 'frage', 'fotofrage', 'ergebnis'].indexOf(aktuelleSeite) < 0; };
    document.addEventListener('dragenter', function (e) {
      if (!erlaubt()) return; e.preventDefault(); zaehler++;
      $('#ablageTitel').textContent = aufLp() ? 'Zu dieser Prüfung hinzufügen' : 'Neuen Zettel ablegen';
      $('#ablage').hidden = false;
    });
    document.addEventListener('dragover', function (e) { if (!erlaubt()) return; e.preventDefault(); if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy'; });
    document.addEventListener('dragleave', function () { if (--zaehler <= 0) { zaehler = 0; $('#ablage').hidden = true; } });
    document.addEventListener('drop', function (e) {
      zaehler = 0; $('#ablage').hidden = true;
      if (!erlaubt()) return;
      e.preventDefault();
      var d = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (!d) return;
      audioBereit();
      if (aufLp()) zettelDatei(d); else zettelNeu(d).catch(function () {});
    });
  })();
  // Zettel fotografieren: ein Foto → alle Codes darauf werden einmal gelesen, danach ist Schluss.
  $('#btnLzFoto').addEventListener('click', function () { audioBereit(); $('#dateiZettel').value = ''; $('#dateiZettel').click(); });
  $('#btnLzDatei').addEventListener('click', function () { audioBereit(); $('#dateiZettelWahl').value = ''; $('#dateiZettelWahl').click(); });
  function zettelFotoGewaehlt() { var d = this.files && this.files[0]; if (d) zettelDatei(d); }
  $('#dateiZettel').addEventListener('change', zettelFotoGewaehlt);
  $('#dateiZettelWahl').addEventListener('change', zettelFotoGewaehlt);
  $('#btnLpLeeren').addEventListener('click', function () { $('#btnLzLeeren').click(); });
  $('#btnLzLeeren').addEventListener('click', function () {
    frage('Ganze Scanliste löschen?', 'Alle Einträge vom Wareneingabezettel werden entfernt. Danach kann der Zettel neu eingescannt werden.', 'Alles löschen').then(function (j) {
      if (!j) return;
      api('lpListeLeeren', { vorgang: LP.vorgang }).then(function (d) { lpDatenSetzen(d); $('#lzLetzter').innerHTML = ''; toast('Scanliste gelöscht.'); }).catch(function (e) { toast(e.message, true); });
    });
  });
  $('#formLz').addEventListener('submit', function (e) {
    e.preventDefault();
    var t = $('#lzEingabe').value.trim(); if (!t) return;
    $('#lzEingabe').value = '';
    lpZettelCode(t, 'eingegeben');
  });
  $('#btnLzFertig').addEventListener('click', function () { lpOeffnen(LP.vorgang); });

  /* ---------- Ware gegen die Scanliste prüfen ---------- */
  $('#btnLpWare').addEventListener('click', function () {
    audioBereit();
    var z = lpAnsicht().z;
    if (!z.erwartet) { frage('Scanliste ist leer', 'Es wurden noch keine Codes vom Wareneingabezettel gescannt. Trotzdem Ware prüfen?', 'Trotzdem prüfen').then(function (j) { if (j) lpWareSchleife(); }); return; }
    lpWareSchleife();
  });
  function lpWareSchleife() {
    LP.wareAktiv = true;
    var lp = lpAnsicht().lp;
    scanneCode({ schritt: 'Ware prüfen · ' + (lp.lieferant || ''), text: 'Etikett der Ware scannen', pruefe: partiePruefer(), ergebnisBleibt: true,
                 fertigText: 'FERTIG – ZUR FOTODOKUMENTATION', info: lpZaehlerHtml(),
                 fortlaufend: function (erg) { lpWareCode(erg); } })
      .then(function (r) {
        LP.wareAktiv = false;
        if (r && r.sofortFoto) {
          setTimeout(function () {
            dokuStarten([{ partie: r.sofortFoto, pruefungId: r.pruefungId, vorgang: LP.vorgang, lieferant: lp.lieferant }], { quelle: 'sofort', vorgang: LP.vorgang, lieferant: lp.lieferant, danach: function () { if (r.alleGeprueft) lpAllesGeprueft(); else lpWareSchleife(); } });
          }, r.alleGeprueft ? 0 : 900);
          return;
        }
        if (r && r.alleGeprueft) return lpAllesGeprueft();
        if (r && r.fertig) return lpDokuStarten(A().kameraNachScans);
        lpOeffnen(LP.vorgang);
      });
  }
  function lpWareCode(erg) {
    var partie = PA.normPartie(erg.wert), v = lpAnsicht(), p = v.erste[partie];
    var art = !p ? 'rot' : p.geprueft ? 'gelb' : 'gruen';
    var cid = uuid(), zeit = new Date().toISOString();
    var item = { typ: 'lpware', clientId: cid, erstellt: Date.now(), lokal: art, daten: { vorgang: LP.vorgang, clientId: cid, partie: partie, code: (erg.manuell ? '[manuell] ' : '') + erg.text, zeit: zeit } };
    if (art !== 'gelb') LP.offen.push(item);
    warteschlange.hinzufuegen(item);   // auch Doppelscans werden zentral protokolliert
    zaehlerPlus();
    scanInfo(lpZaehlerHtml());
    if (art === 'gruen') {
      ton('gut');
      var sofort = $('#lpSofort').checked;
      var zz = lpAnsicht().z;
      if (zz.erwartet && !zz.offen) {           // letzte Partie: alles geprüft
        kamErgebnis('gruen', 'ALLES GEPRÜFT ✓', partie, mehrzahl(zz.erwartet, 'Partie', 'Partien') + ' stimmen mit dem Zettel überein.', 1600);
        var s0 = scan; setTimeout(function () { if (s0 && s0.aktiv) s0.beenden({ alleGeprueft: true, sofortFoto: sofort ? partie : '', pruefungId: cid }); }, 1600);
        return;
      }
      kamErgebnis('gruen', 'PARTIE STIMMT', partie, lpZaehlerHtml(), sofort ? 900 : 1300);
      if (sofort && scan) scan.beenden({ sofortFoto: partie, pruefungId: cid });
    } else if (art === 'gelb') {
      ton('gut');
      kamErgebnis('gruen', 'PARTIE STIMMT', partie, 'Schon geprüft um ' + esc(uhrzeit(p.geprueft).slice(0, 5)) + (p.gepruefVon ? ' von ' + esc(p.gepruefVon) : '') + ' – zählt nicht doppelt.', 1800);
    } else {
      ton('schlecht');
      kamErgebnis('rot', 'PARTIE STIMMT NICHT', partie, 'Steht nicht auf dem Wareneingabezettel von ' + esc(v.lp.lieferant || '') + '.');
    }
  }
  /** Alles geprüft: großes Grün, dann Fotos (falls gewünscht) oder fertig */
  function lpAllesGeprueft() {
    kamera.stopp();
    var v = lpAnsicht(), s = $('#s-ergebnis');
    s.classList.remove('gruen', 'rot'); void s.offsetWidth; s.classList.add('gruen');
    $('#ergSymbol').innerHTML = ICON.haken;
    $('#ergTitel').textContent = 'ALLES GEPRÜFT';
    $('#ergPartie').hidden = false; $('#ergPartie').textContent = v.lp.lieferant || '';
    $('#ergVergleich').innerHTML = '';
    $('#ergInfo').textContent = mehrzahl(v.z.erwartet, 'Partie stimmt', 'Partien stimmen') + ' mit dem Zettel überein.' + (v.z.falsch ? ' ' + mehrzahl(v.z.falsch, 'falscher Scan', 'falsche Scans') + ' notiert.' : '');
    $('#ergFortschritt').hidden = true;
    $('#ergKnoepfe').innerHTML = (v.z.ohneFoto ? '<button class="btn btn-weiss btn-gross" id="ergFotos">Fotos aufnehmen (' + v.z.ohneFoto + ')</button><button class="btn btn-durch" id="ergFertig">Fertig – ohne Fotos</button>'
      : '<button class="btn btn-weiss btn-gross" id="ergFertig">Fertig</button>');
    zeige('ergebnis'); ton('gut');
    if ($('#ergFotos')) $('#ergFotos').onclick = function () { lpDokuStarten(true); };
    $('#ergFertig').onclick = function () { lpOeffnen(LP.vorgang); };
  }
  $('#btnLpDoku').addEventListener('click', function () { lpDokuStarten(undefined); });
  function lpDokuStarten(direkt) {
    // vorher den aktuellen Stand holen (auch Prüfungen von Kollegen); ohne Netz mit dem Stand auf dem Gerät
    var vg0 = LP.vorgang;
    var fertig = function () { if (LP.vorgang === vg0) lpDokuItems(direkt); };
    warteschlange.alle().then(function (l) {
      var offen = l.some(function (x) { return (x.typ === 'lpzettel' || x.typ === 'lpware') && !x.dauerFehler; });
      if (offen) return fertig();
      api('lpLaden', { vorgang: vg0 }, { timeout: 8000 }).then(function (d) { if (LP.vorgang === vg0) LP.daten = d; }).catch(function () {}).then(fertig);
    }).catch(fertig);
  }
  function lpDokuItems(direkt) {
    var v = lpAnsicht();
    var items = v.pos.filter(function (p) { return !p.doppelt && p.geprueft && !p.fotos && !p.fotoLokal; }).map(function (p) { return { partie: p.partie, vorgang: LP.vorgang, lieferant: v.lp.lieferant }; });
    if (!items.length) { toast('Alle geprüften Partien haben bereits Fotos.'); return lpOeffnen(LP.vorgang); }
    var vg = LP.vorgang;
    dokuStarten(items, { quelle: 'lp', vorgang: vg, lieferant: v.lp.lieferant, direktKamera: direkt, zurueck: function () { lpOeffnen(vg); } });
  }
  /* ================= Warteschlange (nichts geht verloren) ================= */
  var idb = null;
  function db() {
    if (idb) return idb;
    idb = new Promise(function (res, rej) {
      var r = indexedDB.open('warenfoto', 1);
      r.onupgradeneeded = function () { r.result.createObjectStore('warteschlange', { keyPath: 'clientId' }); };
      r.onsuccess = function () { res(r.result); }; r.onerror = function () { rej(r.error); };
    });
    return idb;
  }
  function tx(modus, fn) {
    return db().then(function (d) {
      return new Promise(function (res, rej) {
        var t = d.transaction('warteschlange', modus), st = t.objectStore('warteschlange'), out;
        var req = fn(st); if (req) req.onsuccess = function () { out = req.result; };
        t.oncomplete = function () { res(out); }; t.onerror = function () { rej(t.error); }; t.onabort = function () { rej(t.error); };
      });
    });
  }
  var warteschlange = {
    laeuft: false, fehlerZahl: 0, wartezeit: 0,
    hinzufuegen: function (item) {
      var self = this;
      if (!item.benutzerId && Z.benutzer) item.benutzerId = Z.benutzer.id;
      return tx('readwrite', function (st) { return st.put(item); }).then(function () { self.anzeigen(); self.anstossen(); })
        .catch(function () { toast('Achtung: konnte nicht auf dem Gerät zwischengespeichert werden – wird direkt gesendet.', true); self.direkt(item); });
    },
    alle: function () { return tx('readonly', function (st) { return st.getAll(); }).then(function (l) { return (l || []).sort(function (a, b) { return a.erstellt - b.erstellt; }); }); },
    anzahl: function () { return this.alle().then(function (l) { return l.filter(function (x) { return x.typ !== 'pruefung'; }).length; }); },
    entfernen: function (id) { return tx('readwrite', function (st) { return st.delete(id); }); },
    senden: function (item) {
      var tok = item.token || Z.token;
      if (item.typ === 'pruefung') return api('pruefungSpeichern', item.daten, { stumm: true });
      if (item.typ === 'lpzettel') return api('lpZettel', item.daten, { stumm: true });
      if (item.typ === 'lpware') return api('lpWare', item.daten, { stumm: true });
      return api('fotoHochladen', Object.assign({ clientId: item.clientId }, item.daten), { token: tok, timeout: 120000 }).catch(function (e) {
        if (e.code === 'ANMELDUNG' && Z.token && Z.benutzer && item.benutzerId === Z.benutzer.id && tok !== Z.token) {
          return api('fotoHochladen', Object.assign({ clientId: item.clientId }, item.daten), { token: Z.token, timeout: 120000 });
        }
        throw e;
      });
    },
    direkt: function (item) { var self = this; self.senden(item).then(function (d) { self.erledigt(item, d); }).catch(function () {}); },
    erledigt: function (item, d) {
      if (item.typ === 'foto') {
        var alle = doku ? doku.items : (ablauf && ablauf.fotos ? [ablauf] : []);
        alle.forEach(function (it) { it.fotos.forEach(function (f) { if (f.clientId === item.clientId) { f.status = 'ok'; f.name = d.dateiname; f.fotoId = d.fotoId; } }); });
        if (aktuelleSeite === 'fertig') fertigListe();
        if (ablauf && aktuelleSeite === 'kamera' && $('#kamUntenFoto').hidden === false) {
          var gesp = ablauf.fotos.filter(function (f) { return f.status === 'ok'; }).length;
          $('#fotoZaehler').textContent = ablauf.fotos.length + ' aufgenommen · ' + gesp + ' gespeichert';
        }
        return;
      }
      if (item.typ === 'lpzettel' || item.typ === 'lpware') {
        LP.offen = LP.offen.filter(function (o) { return o.clientId !== item.clientId; });
        if (item.typ === 'lpware' && item.lokal === 'gruen' && d.ergebnis === 'DOPPELT') {
          var p = (d.positionen || []).filter(function (x) { return x.partie === d.partie && !x.doppelt; })[0];
          toast(d.partie + ' wurde bereits' + (p && p.gepruefVon ? ' von ' + p.gepruefVon : '') + ' geprüft – nicht doppelt gezählt.', true);
        }
        if (d && d.lp && d.lp.vorgang === LP.vorgang) lpDatenSetzen(d);
      }
    },
    anstossen: function () {
      var self = this;
      if (self.laeuft || !Z.token) return;
      self.laeuft = true;
      (function weiter() {
        self.alle().then(function (liste) {
          // nur Einträge des angemeldeten Benutzers senden (Fotos anderer Benutzer bleiben bis zu deren Anmeldung)
          var offen = liste.filter(function (x) { return !x.dauerFehler && (!x.benutzerId || !Z.benutzer || x.benutzerId === Z.benutzer.id || x.typ === 'foto'); });
          self.anzeigen(liste);
          if (!offen.length) { self.laeuft = false; self.wartezeit = 0; return; }
          var item = offen[0];
          return self.senden(item).then(function (d) {
            return self.entfernen(item.clientId).then(function () { self.erledigt(item, d); self.wartezeit = 0; weiter(); });
          }, function (e) {
            if (e.code === 'EINGABE') {   // dauerhafter Fehler: aufheben, nicht verwerfen
              item.dauerFehler = e.message;
              if (item.typ === 'lpzettel' || item.typ === 'lpware') { LP.offen = LP.offen.filter(function (o) { return o.clientId !== item.clientId; }); lpNeuZeichnen(); }
              return tx('readwrite', function (st) { return st.put(item); }).then(function () { toast('Konnte nicht gespeichert werden: ' + e.message, true); weiter(); });
            }
            if (e.code === 'ANMELDUNG') { self.laeuft = false; self.anzeigen(liste); return; }
            self.wartezeit = Math.min(60000, (self.wartezeit || 2000) * 2);
            self.anzeigen(liste, true);
            setTimeout(weiter, self.wartezeit);
          });
        }).catch(function () { self.laeuft = false; });
      })();
    },
    anzeigen: function (liste, problem) {
      var self = this;
      (liste ? Promise.resolve(liste) : self.alle()).then(function (l) {
        var offen = l.filter(function (x) { return !x.dauerFehler; });
        var fotos = offen.filter(function (x) { return x.typ === 'foto'; }).length, scans = offen.filter(function (x) { return x.typ === 'lpzettel' || x.typ === 'lpware'; }).length;
        var n = fotos + scans, was = [fotos ? mehrzahl(fotos, 'Foto', 'Fotos') : '', scans ? mehrzahl(scans, 'Scan', 'Scans') : ''].filter(Boolean).join(' + ');
        var chip = $('#syncChip'), schlecht = problem || navigator.onLine === false;
        chip.className = 'kopf-sync' + (n ? (schlecht ? ' offline' : ' laeuft') : '');
        chip.textContent = n ? (schlecht ? '⚠ ' + was + ' warten auf Netz' : '⇪ ' + was + ' werden gespeichert') : '';
        var fuss = $('#startFuss');
        if (aktuelleSeite === 'start') { startFussAktualisieren(); if (n) fuss.textContent = (fuss.textContent ? fuss.textContent + ' · ' : '') + chip.textContent; }
      }).catch(function () {});
    }
  };
  $('#syncChip').addEventListener('click', function () { warteschlange.wartezeit = 0; warteschlange.anstossen(); });
  window.addEventListener('online', function () { warteschlange.wartezeit = 0; warteschlange.anstossen(); });
  setInterval(function () { warteschlange.anstossen(); }, 30000);
  window.addEventListener('beforeunload', function (e) { if (warteschlange.laeuft) { e.preventDefault(); e.returnValue = ''; } });

  /* ================= Partie suchen ================= */
  var galerie = [], galerieKontext = 'suche';
  function sucheOeffnen(partie) {
    zeige('suche');
    $('#suchFeld').value = partie || '';
    if (partie) suchen(partie); else letzteZeigen();
  }
  function letzteZeigen() {
    var e = $('#suchErgebnis');
    e.innerHTML = '<div class="leer"><svg viewBox="0 0 24 24"><circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5L21 21"/></svg><div>Partienummer eingeben oder Code scannen</div></div><div id="letzte"></div>';
    api('letztePartien').then(function (d) {
      if (!d.partien.length || !$('#letzte')) return;
      $('#letzte').innerHTML = '<div class="leise" style="font-weight:700">Zuletzt bearbeitet</div><div class="chips">' +
        d.partien.map(function (p) { return '<button class="chip" data-p="' + esc(p.partie) + '">' + esc(p.partie) + '<small>' + p.fotos + '</small></button>'; }).join('') + '</div>';
      $$('#letzte .chip').forEach(function (c) { c.onclick = function () { $('#suchFeld').value = c.dataset.p; suchen(c.dataset.p); }; });
    }).catch(function () {});
  }
  $('#formSuche').addEventListener('submit', function (e) { e.preventDefault(); $('#suchFeld').blur(); suchen($('#suchFeld').value); });
  $('#btnSucheScan').addEventListener('click', function () {
    audioBereit();
    scanneCode({ schritt: 'Partie suchen', text: 'Code scannen', pruefe: partiePruefer() }).then(function (w) {
      kamera.stopp();
      zeige('suche');
      if (w && w.wert) { $('#suchFeld').value = w.wert; suchen(w.wert); }
    });
  });
  function vorgangChips(vg) {
    if (!vg || !vg.length) return '';
    return '<div class="leise" style="font-weight:700;margin-top:4px">Lieferantenprüfung</div><div class="chips">' + vg.map(function (x) {
      return '<button class="chip chip-lp" data-v="' + esc(x.vorgang) + '">' + esc(x.lieferant) + ' – ' + esc(x.bezeichnung) + ' ' + esc(tagDe(x.datum)) + '<small>' + esc(x.vorgang) + '</small></button>';
    }).join('') + '</div>';
  }
  function suchen(eingabe) {
    var t = PA.normPartie(eingabe);
    if (!t) return;
    if (!/[0-9]/.test(t)) return lieferantSuchen(String(eingabe).trim());
    if (/^[0-9]+$/.test(t) && Z.einst && Z.einst.praefix) t = Z.einst.praefix + t.replace(/^0+(?=[0-9])/, '');
    if (aktuelleSeite !== 'suche') zeige('suche');
    $('#suchFeld').value = t;
    var e = $('#suchErgebnis');
    e.innerHTML = '<div class="leer"><div class="spinner" style="margin:0 auto"></div><div style="margin-top:10px">Suche ' + esc(t) + ' …</div></div>';
    api('partieSuchen', { partie: t }).then(function (d) {
      if (!d.gefunden || !d.fotos.length) {
        e.innerHTML = '<div class="leer"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M9 9l6 6M15 9l-6 6"/></svg><div>Keine Fotos zu <b>' + esc(d.partie) + '</b> gefunden.</div></div>' + vorgangChips(d.vorgaenge) +
          ((d.vorschlaege || []).length ? '<div class="leise" style="font-weight:700">Meintest du?</div><div class="chips">' + d.vorschlaege.map(function (p) { return '<button class="chip" data-p="' + esc(p) + '">' + esc(p) + '</button>'; }).join('') + '</div>' : '');
      } else {
        galerie = d.fotos.map(function (f) { f.partie = d.partie; return f; }); galerieKontext = 'suche';
        e.innerHTML = '<div class="erg-kopf"><h2>' + esc(d.partie) + '</h2><span class="leise">' + mehrzahl(d.fotos.length, 'Foto', 'Fotos') + '</span></div>' + vorgangChips(d.vorgaenge) + '<div class="galerie">' +
          d.fotos.map(function (f, i) {
            return '<div class="bild-rahmen"><button class="bild-karte" data-i="' + i + '"><div class="bk-bild" style="background-image:url(data:image/jpeg;base64,' + f.vorschau + ')"></div>' +
              '<div class="bk-text"><b>' + esc(f.dateiname) + '</b>' + esc(datumZeit(f.aufnahme)) + '<br>' + esc(f.benutzer) + '</div></button>' +
              '<button class="bk-weg" data-weg="' + i + '" aria-label="Foto löschen">' + ICON.muell + '</button></div>';
          }).join('') + '</div>';
        $$('.bild-karte', e).forEach(function (b) { b.onclick = function () { lightboxAuf(+b.dataset.i); }; });
        $$('.bk-weg', e).forEach(function (b) { b.onclick = function () { galerieFotoLoeschen(+b.dataset.weg); }; });
      }
      $$('.chip[data-p]', e).forEach(function (c) { c.onclick = function () { suchen(c.dataset.p); }; });
      $$('.chip-lp', e).forEach(function (c) { c.onclick = function () { lpOeffnen(c.dataset.v); }; });
    }).catch(function (err) {
      e.innerHTML = '<div class="leer">' + esc(err.message) + '<br><br><button class="btn btn-sekundaer" id="nochmal">Erneut versuchen</button></div>';
      $('#nochmal').onclick = function () { suchen(t); };
    });
  }

  /** Nur Buchstaben eingegeben (z. B. „VDH“) → alle Zettel dieses Lieferanten */
  function lieferantSuchen(text) {
    if (aktuelleSeite !== 'suche') zeige('suche');
    var e = $('#suchErgebnis'), q = text.toLowerCase();
    e.innerHTML = '<div class="leer"><div class="spinner" style="margin:0 auto"></div></div>';
    api('lpListe').then(function (d) {
      LP.liste = d.liste;
      var l = d.liste.filter(function (x) { return (x.lieferant + ' ' + x.bezeichnung + ' ' + x.bemerkung).toLowerCase().indexOf(q) >= 0; });
      e.innerHTML = '<div class="erg-kopf"><h2>' + esc(text) + '</h2><span class="leise">' + mehrzahl(l.length, 'Zettel', 'Zettel') + '</span></div>' + (l.length ? '<div class="liste erg-gefunden">' + l.map(function (x) {
        return '<button class="lp-karte" data-v="' + esc(x.vorgang) + '"><div class="lpk-oben"><b>' + esc(x.lieferant) + '</b><span>' + esc(tagDe(x.datum)) + '</span></div><div class="lpk-unten"><span class="t-gruen">✓ ' + x.geprueft + ' / ' + x.erwartet + '</span>' + (x.status === 'abgeschlossen' ? '<span>fertig</span>' : '<span>' + x.offen + ' offen</span>') + '</div></button>';
      }).join('') + '</div>' : '<div class="leer">Keine Zettel von „' + esc(text) + '“.</div>');
      $$('.lp-karte', e).forEach(function (b) { b.onclick = function () { lpOeffnen(b.dataset.v); }; });
    }).catch(function (err) { e.innerHTML = '<div class="leer">' + esc(err.message) + '</div>'; });
  }

  /* ================= Großansicht ================= */
  var lbIndex = 0, lbCache = {};
  function lightboxAuf(i) { $('#lightbox').hidden = false; lbZeige(i); verlaufPush(); }
  function lightboxZu() { $('#lightbox').hidden = true; $('#lbBild').src = ''; }
  function lbZeige(i) {
    if (i < 0 || i >= galerie.length) return;
    lbIndex = i;
    var f = galerie[i];
    $('#lbInfo').innerHTML = '<b>' + esc(f.dateiname) + '</b>' + esc(datumZeit(f.aufnahme)) + ' · ' + esc(f.benutzer) + ' · ' + (i + 1) + '/' + galerie.length;
    $('#lbZurueck').hidden = i === 0; $('#lbWeiter').hidden = i === galerie.length - 1;
    var img = $('#lbBild');
    if (lbCache[f.id]) { img.src = lbCache[f.id]; $('#lbLaden').hidden = true; return; }
    img.src = 'data:image/jpeg;base64,' + f.vorschau; $('#lbLaden').hidden = false;
    api('fotoLaden', { id: f.id }).then(function (d) {
      lbCache[f.id] = 'data:image/jpeg;base64,' + d.bild;
      if (lbIndex === i && !$('#lightbox').hidden) { img.src = lbCache[f.id]; $('#lbLaden').hidden = true; }
    }).catch(function (e) { $('#lbLaden').hidden = true; toast(e.message, true); });
  }
  $('#lbZu').addEventListener('click', function () { zurueck(false); });
  $('#lbLoeschen').addEventListener('click', function () { galerieFotoLoeschen(lbIndex); });
  function galerieFotoLoeschen(i) {
    var f = galerie[i]; if (!f) return;
    frage('Foto löschen?', f.dateiname + ' wird gelöscht (liegt danach 30 Tage im Papierkorb von Google Drive).', 'Löschen').then(function (j) {
      if (!j) return;
      api('fotoLoeschen', { id: f.id }).then(function () {
        toast(f.dateiname + ' gelöscht.');
        if (!$('#lightbox').hidden) zurueck(false);
        if (galerieKontext === 'lp') { LP.fotos = (LP.fotos || []).filter(function (x) { return x.id !== f.id; }); lpFotosZeichnen(); lpAktualisieren(); }
        else suchen(f.partie);
      }).catch(function (e) { toast(e.message, true); });
    });
  }
  $('#lbZurueck').addEventListener('click', function () { lbZeige(lbIndex - 1); });
  $('#lbWeiter').addEventListener('click', function () { lbZeige(lbIndex + 1); });
  document.addEventListener('keydown', function (e) {
    if ($('#lightbox').hidden) return;
    if (e.key === 'ArrowLeft') lbZeige(lbIndex - 1); else if (e.key === 'ArrowRight') lbZeige(lbIndex + 1); else if (e.key === 'Escape') zurueck(false);
  });
  (function () {
    var x0 = null;
    $('.lb-bild').addEventListener('touchstart', function (e) { x0 = e.touches.length === 1 ? e.touches[0].clientX : null; }, { passive: true });
    $('.lb-bild').addEventListener('touchend', function (e) {
      if (x0 == null) return; var dx = e.changedTouches[0].clientX - x0; x0 = null;
      if (Math.abs(dx) > 60) lbZeige(lbIndex + (dx < 0 ? 1 : -1));
    }, { passive: true });
  })();
  $('#lbTeilen').addEventListener('click', function () {
    var f = galerie[lbIndex], src = lbCache[f.id];
    if (!src) return toast('Bild wird noch geladen …');
    fetch(src).then(function (r) { return r.blob(); }).then(function (blob) {
      var datei = new File([blob], f.dateiname, { type: 'image/jpeg' });
      if (navigator.canShare && navigator.canShare({ files: [datei] })) return navigator.share({ files: [datei], title: f.dateiname }).catch(function () {});
      var a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = f.dateiname; document.body.appendChild(a); a.click();
      setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
    });
  });
  /* ================= Benutzerverwaltung ================= */
  var benutzerDaten = [];
  function benutzerOeffnen() {
    zeige('benutzer');
    $('#benutzerListe').innerHTML = '<div class="leer"><div class="spinner" style="margin:0 auto"></div></div>';
    api('benutzerListe').then(function (d) { benutzerDaten = d.benutzer; benutzerZeichnen(); })
      .catch(function (e) { $('#benutzerListe').innerHTML = '<div class="leer">' + esc(e.message) + '</div>'; });
  }
  function benutzerZeichnen() {
    $('#benutzerListe').innerHTML = benutzerDaten.map(function (u, i) {
      var ini = u.name.split(/\s+/).map(function (w) { return w[0] || ''; }).join('').slice(0, 2).toUpperCase();
      return '<button class="person' + (u.aktiv ? '' : ' inaktiv') + '" data-i="' + i + '"><span class="av">' + esc(ini) + '</span><span class="pi"><b>' + esc(u.name) + '</b><small>' + esc(u.benutzername) +
        (u.aktiv ? '' : ' · deaktiviert') + (u.letzterLogin ? ' · zuletzt ' + esc(datumZeit(u.letzterLogin)) : '') + '</small></span><span class="marke' + (u.rolle === 'Administrator' ? ' admin' : '') + '">' + (u.rolle === 'Administrator' ? 'Admin' : 'Benutzer') + '</span></button>';
    }).join('');
    $$('#benutzerListe .person').forEach(function (b) { b.onclick = function () { benutzerDialog(benutzerDaten[+b.dataset.i]); }; });
  }
  $('#btnNeuerBenutzer').addEventListener('click', function () { benutzerDialog(null); });
  function benutzerDialog(u) {
    var neu = !u; u = u || { name: '', benutzername: '', rolle: 'Benutzer', aktiv: true };
    dialog('<h2>' + (neu ? 'Neuer Benutzer' : 'Benutzer bearbeiten') + '</h2><form id="fBen">' +
      '<label>Name<input name="name" value="' + esc(u.name) + '" required autocomplete="off"></label>' +
      '<label>Benutzername (für die Anmeldung)<input name="login" value="' + esc(u.benutzername) + '" required autocapitalize="none" autocorrect="off" spellcheck="false" autocomplete="off"></label>' +
      '<label>Berechtigung</label><div class="segment"><button type="button" data-r="Benutzer">Benutzer</button><button type="button" data-r="Administrator">Administrator</button></div>' +
      (neu ? '' : '<label class="schalter" style="margin-top:12px"><input type="checkbox" name="aktiv"' + (u.aktiv ? ' checked' : '') + '><span></span>Aktiv (darf sich anmelden)</label>') +
      '<label>' + (neu ? 'Passwort (mind. 4 Zeichen)' : 'Neues Passwort (leer lassen = unverändert)') + '<input name="pw" type="text" autocomplete="new-password" autocapitalize="none" autocorrect="off" spellcheck="false"' + (neu ? ' required minlength="4"' : '') + '></label>' +
      '<p class="fehlertext" id="benFehler"></p><div class="dlg-knoepfe"><button class="btn btn-primaer btn-gross">Speichern</button><button type="button" class="btn btn-sekundaer" id="benAbbr">Abbrechen</button></div></form>',
      function (k) {
        var rolle = u.rolle;
        var seg = function () { $$('.segment button', k).forEach(function (b) { b.classList.toggle('an', b.dataset.r === rolle); }); };
        $$('.segment button', k).forEach(function (b) { b.onclick = function () { rolle = b.dataset.r; seg(); }; }); seg();
        $('#benAbbr', k).onclick = dialogZu;
        $('#fBen', k).onsubmit = function (e) {
          e.preventDefault();
          var f = e.target, btn = $('button.btn-primaer', k); btn.disabled = true;
          api('benutzerSpeichern', { id: neu ? '' : u.id, name: f.name.value, benutzername: f.login.value, rolle: rolle, aktiv: neu ? true : f.aktiv.checked, passwort: f.pw.value })
            .then(function (d) {
              benutzerDaten = d.benutzer; benutzerZeichnen(); dialogZu();
              toast(neu ? 'Benutzer angelegt.' : 'Gespeichert.');
              if (!neu && u.id === Z.benutzer.id && (rolle !== 'Administrator' || !f.aktiv.checked || f.pw.value)) abmelden('Deine Daten wurden geändert. Bitte neu anmelden.');
            })
            .catch(function (err) { $('#benFehler').textContent = err.message; btn.disabled = false; });
        };
      });
  }


  /* ================= Einstellungen ================= */
  var regeln = [], statusTimer = null;
  function einstellungenOeffnen() {
    zeige('einstellungen');
    geraetZeichnen();
    liefZeichnen(); lieferantenLaden().then(function () { if (aktuelleSeite === 'einstellungen') liefZeichnen(); });
    clearInterval(statusTimer);
    statusTimer = setInterval(function () { if (aktuelleSeite !== 'einstellungen') { clearInterval(statusTimer); return; } scannerStatus(); }, 2000);
    $('#zugangStatus').textContent = lokal.get('login') ? 'Gemerkt: Benutzername „' + lokal.get('login') + '“ · Anmeldung bleibt bestehen.' : 'Keine Zugangsdaten gespeichert – Anmeldung gilt nur bis zum Schließen der App.';
    $('#btnZugangLoeschen2').hidden = !lokal.get('login');
    if (Z.benutzer.rolle !== 'Administrator') return;
    var e = Z.einst || {}, a = A();
    mailZeichnen();
    $$('[data-a]').forEach(function (c) { c.checked = !!a[c.dataset.a]; });
    $('#eiPraefix').value = e.praefix || '';
    $('#eiNullen').checked = e.nullenEntfernen !== false;
    $('#eiPixel').value = String(e.fotoMaxPixel || 2000);
    $('#eiQualitaet').value = String(e.fotoQualitaet || 0.85);
    regeln = (e.regeln || []).map(function (r) { return { name: r.name, muster: r.muster }; });
    regelnZeichnen();
    $('#testInhalt').value = ''; $('#testErgebnis').innerHTML = '';
    $('#uebersicht').innerHTML = '<div class="spinner"></div>';
    api('uebersicht').then(function (d) {
      $('#uebersicht').innerHTML = '<div class="zahl"><b>' + d.partien + '</b><small>Partien</small></div><div class="zahl"><b>' + d.fotos + '</b><small>Fotos</small></div>' +
        '<div class="zahl"><b class="t-gruen">' + d.heuteOk + '</b><small>Heute grün</small></div><div class="zahl"><b class="t-rot">' + d.heuteAbweichung + '</b><small>Heute rot</small></div>' +
        '<a href="' + esc(d.tabelleUrl) + '" target="_blank" rel="noopener">Google-Tabelle öffnen</a><a href="' + esc(d.ordnerUrl) + '" target="_blank" rel="noopener">Foto-Ordner öffnen</a>';
    }).catch(function (err) { $('#uebersicht').textContent = err.message; });
  }
  /* --- Lieferanten mit Merkmalen --- */
  function liefZeichnen() {
    var l = Z.lieferanten || [];
    $('#liefListe').innerHTML = l.length ? l.map(function (x, i) {
      return '<div class="lief-zeile"><button class="lief-text" data-i="' + i + '"><b>' + esc(x.name) + '</b><span>' + (x.merkmale.length ? x.merkmale.map(function (m) { return '<i>' + esc(m) + '</i>'; }).join('') : '<small class="leise">kein Kürzel</small>') + '</span></button>' +
        '<button class="mini-weg" data-weg="' + i + '" aria-label="Löschen">' + ICON.muell + '</button></div>';
    }).join('') : '<p class="leise klein">Noch keine Lieferanten hinterlegt.</p>';
    $$('#liefListe .lief-text').forEach(function (b) { b.onclick = function () { liefDialog(l[+b.dataset.i]); }; });
    $$('#liefListe [data-weg]').forEach(function (b) {
      b.onclick = function () {
        var x = l[+b.dataset.weg];
        frage('Lieferant löschen?', x.name + ' wird mit seinen Merkmalen gelöscht. Vorhandene Prüfungen bleiben.', 'Löschen').then(function (j) {
          if (j) api('lieferantLoeschen', { id: x.id }).then(function (d) { Z.lieferanten = d.lieferanten; lokal.set('lieferanten', d.lieferanten); liefZeichnen(); }).catch(function (e) { toast(e.message, true); });
        });
      };
    });
  }
  function liefDialog(x) {
    var neu = !x; x = x || { name: '', merkmale: [] };
    dialog('<h2>' + (neu ? 'Lieferant hinzufügen' : 'Lieferant bearbeiten') + '</h2><form id="fLief">' +
      '<label>Name<input name="name" value="' + esc(x.name) + '" required autocomplete="off" placeholder="z. B. VDH Blumen GmbH"></label>' +
      '<label>Kürzel <span class="leise">(mehrere mit Komma trennen)</span><input name="merkmale" value="' + esc(x.merkmale.join(', ')) + '" autocomplete="off" placeholder="z. B. VDH"></label>' +
      '<p class="leise klein">Steht der Name oder das Kürzel auf dem Zettel, wird der Lieferant automatisch eingetragen.</p>' +
      '<p class="fehlertext" id="liefFehler"></p><div class="dlg-knoepfe"><button class="btn btn-primaer btn-gross">Speichern</button><button type="button" class="btn btn-sekundaer" id="liefAbbr">Abbrechen</button></div></form>',
      function (k) {
        if (neu) setTimeout(function () { $('[name=name]', k).focus(); }, 60);
        $('#liefAbbr', k).onclick = dialogZu;
        $('#fLief', k).onsubmit = function (e) {
          e.preventDefault();
          api('lieferantSpeichern', { id: x.id || '', name: e.target.name.value, merkmale: e.target.merkmale.value })
            .then(function (d) { Z.lieferanten = d.lieferanten; lokal.set('lieferanten', d.lieferanten); dialogZu(); liefZeichnen(); toast('Gespeichert.'); nachZuordnen(true); })
            .catch(function (err) { $('#liefFehler').textContent = err.message; });
        };
      });
  }
  $('#btnLiefNeu').addEventListener('click', function () { liefDialog(null); });

  /* ---------- Zettel per E-Mail ---------- */
  function mailZeichnen() {
    var e = Z.einst || {}, k = e.mailKonto || '';
    $('#eiMail').value = e.mailAdresse || '';
    if (!k && e.mailAdresse) k = e.mailAdresse.replace(/\+[^@]*@/, '@');
    $('#mailHinweis').innerHTML = k ? 'Die Adresse muss bei <b>' + esc(k) + '</b> ankommen (z. B. <b>' + esc(k.replace('@', '+zettel@')) + '</b>) – oder von einem anderen Postfach dorthin weitergeleitet werden. Mails werden nicht gelöscht, nur mit „Warenfoto-Eingang“ markiert.' : '';
  }
  $('#btnMailSpeichern').addEventListener('click', function () {
    var b = this; b.disabled = true;
    api('einstellungenSpeichern', { einstellungen: { mailAdresse: $('#eiMail').value } })
      .then(function (d) { Z.einst = d; lokal.set('einst', d); mailZeichnen(); toast(d.mailAdresse ? 'Gespeichert – Mails an ' + d.mailAdresse + ' werden abgeholt.' : 'E-Mail-Abholung ausgeschaltet.'); })
      .catch(function (e) { toast(e.message, true); }).then(function () { b.disabled = false; });
  });
  $('#btnLpMail').addEventListener('click', function () {
    var b = this; b.disabled = true; toast('E-Mails werden abgerufen …');
    api('mailAbrufen', {}, { timeout: 60000 }).then(function (d) {
      var t = d.neu ? mehrzahl(d.neu, 'Zettel', 'Zettel') + ' aus E-Mails – werden jetzt übernommen.' : 'Keine neuen E-Mails mit Zettel.';
      if (d.ohneAnhang && d.ohneAnhang.length) t += ' Ohne PDF/Foto: „' + d.ohneAnhang.join('“, „') + '“.';
      toast(t); eingangPruefen(true);
    }).catch(function (e) { toast(e.message, true); }).then(function () { b.disabled = false; });
  });
  $('#btnMailAbruf').addEventListener('click', function () {
    var b = this; b.disabled = true;
    api('mailAbrufen', {}, { timeout: 60000 })
      .then(function (d) {
        if (d.aus) { toast('Erst eine Adresse eintragen und speichern.', true); return; }
        var t = d.neu ? mehrzahl(d.neu, 'Zettel', 'Zettel') + ' aus E-Mails übernommen – siehe Lieferantenprüfung „Zettel im Eingang“.' : 'Keine neuen Mails an diese Adresse.';
        if (d.ohneAnhang && d.ohneAnhang.length) t += ' Ohne PDF/Foto: „' + d.ohneAnhang.join('“, „') + '“.';
        toast(t, !d.neu); if (d.neu) eingangPruefen(false);
      })
      .catch(function (e) { toast(e.message, true); }).then(function () { b.disabled = false; });
  });

  /* --- Scanner (dieses Gerät) --- */
  function geraetZeichnen() {
    var g = G();
    $('#gScanner').checked = g.scanner; $('#gAuto').checked = g.autoVerbinden; $('#gKamera').checked = g.kameraScan; $('#gLayout').value = g.layout;
    $('#gAuto').disabled = $('#gLayout').disabled = !g.scanner;
    scannerStatus();
  }
  function scannerStatus() { var s = scanner.status(); $('#gStatus').className = 'scan-status ' + s.klasse; $('#gStatus').textContent = s.text; }
  $('#gScanner').addEventListener('change', function () { gSetzen('scanner', this.checked); if (!this.checked && !$('#gKamera').checked) { gSetzen('kameraScan', true); } geraetZeichnen(); toast(this.checked ? 'Handscanner eingeschaltet.' : 'Handscanner ausgeschaltet.'); });
  $('#gAuto').addEventListener('change', function () { gSetzen('autoVerbinden', this.checked); if (!this.checked && G().scanner) sitzung.set('scannerAn', true); toast('Gespeichert.'); });
  $('#gKamera').addEventListener('change', function () { gSetzen('kameraScan', this.checked); if (!this.checked && !G().scanner) { gSetzen('scanner', true); } geraetZeichnen(); toast('Gespeichert.'); });
  $('#gLayout').addEventListener('change', function () { gSetzen('layout', this.value); toast('Gespeichert.'); });
  $('#btnScanTest').addEventListener('click', function () {
    if (!scannerAktiv()) { gSetzen('scanner', true); geraetZeichnen(); }
    dialog('<h2>Verbindung testen</h2><p class="leise">Jetzt einen beliebigen Code mit dem Handscanner scannen.</p><div id="stErgebnis" class="st-warte"><div class="spinner" style="margin:0 auto"></div><div>Warte auf Scan …</div></div>' +
      '<div class="dlg-knoepfe"><button class="btn btn-sekundaer" id="stZu">Schließen</button></div>', function (k) {
      $('#stZu', k).onclick = function () { scanner.test = null; dialogZu(); scannerStatus(); };
      try { document.activeElement.blur(); } catch (x) {}
    });
    scanner.test = function (text) {
      var r = PA.partienAusCode(text, Z.einst), el = $('#stErgebnis'); if (!el) { scanner.test = null; return; }
      ton(r.partien ? 'gut' : 'warnung');
      el.className = 'st-ok';
      el.innerHTML = '<b class="t-gruen">✓ Scanner funktioniert</b><div class="leise" style="font-size:14px">' + scanner.tempo + ' ms pro Zeichen · ' + text.length + ' Zeichen empfangen</div>' +
        '<pre>' + esc(text) + '</pre>' + (r.partien ? '<div>Erkannte Partie' + (r.partien.length > 1 ? 'n' : '') + ': <b>' + esc(r.partien.join(', ')) + '</b></div>' : '<div class="t-gelb">' + esc(r.fehler) + '</div>') +
        '<p class="leise" style="font-size:13px">Stimmen Zeichen nicht (z. B. Y und Z vertauscht)? Dann unter „Tastatur-Layout“ auf „US“ umstellen.</p>';
    };
  });
  $('#btnScanTrennen').addEventListener('click', function () {
    gSetzen('scanner', false); if (!G().kameraScan) gSetzen('kameraScan', true); geraetZeichnen();
    dialog('<h2>Scanner getrennt</h2><p>Die App nimmt jetzt keine Eingaben vom Handscanner mehr an.</p><p class="leise">Die Bluetooth-Verbindung selbst kann eine Web-App nicht trennen. Ganz trennen: am iPhone/iPad <b>Einstellungen → Bluetooth → Scanner → ⓘ → Trennen</b>, am PC in den Bluetooth-Einstellungen oder einfach den Scanner ausschalten.</p><div class="dlg-knoepfe"><button class="btn btn-primaer btn-gross" id="trOk">OK</button></div>', function (k) { $('#trOk', k).onclick = dialogZu; });
  });
  $('#btnZugangLoeschen2').addEventListener('click', function () { zugangsdatenLoeschen(); toast('Gespeicherte Zugangsdaten gelöscht.'); einstellungenOeffnen(); });
  /* --- Ablauf (Administrator, für alle Geräte) --- */
  $$('[data-a]').forEach(function (c) {
    c.addEventListener('change', function () {
      var neu = {}; $$('[data-a]').forEach(function (x) { neu[x.dataset.a] = x.checked; });
      api('einstellungenSpeichern', { einstellungen: { ablauf: neu } })
        .then(function (d) { Z.einst = d; lokal.set('einst', d); toast('Gespeichert – gilt für alle Geräte.'); kachelText(); })
        .catch(function (err) { c.checked = !c.checked; toast(err.message, true); });
    });
  });
  function regelnZeichnen() {
    $('#regelListe').innerHTML = regeln.map(function (r, i) {
      return '<div class="regel" data-i="' + i + '"><div class="regel-nr">Regel ' + (i + 1) + '</div>' +
        '<input data-f="name" value="' + esc(r.name) + '" placeholder="Bezeichnung"><input data-f="muster" value="' + esc(r.muster) + '" placeholder="Muster" autocapitalize="none" autocorrect="off" spellcheck="false" style="font-family:ui-monospace,Menlo,monospace">' +
        '<div class="rz"><button data-r="hoch">▲ nach oben</button><button data-r="runter">▼ nach unten</button><button data-r="weg" style="color:#ff8a8a">Entfernen</button></div></div>';
    }).join('');
    $$('#regelListe .regel').forEach(function (el) {
      var i = +el.dataset.i;
      $$('input', el).forEach(function (inp) { inp.oninput = function () { regeln[i][inp.dataset.f] = inp.value; testen(); }; });
      $$('[data-r]', el).forEach(function (b) {
        b.onclick = function () {
          var a = b.dataset.r;
          if (a === 'weg') regeln.splice(i, 1);
          if (a === 'hoch' && i > 0) regeln.splice(i - 1, 0, regeln.splice(i, 1)[0]);
          if (a === 'runter' && i < regeln.length - 1) regeln.splice(i + 1, 0, regeln.splice(i, 1)[0]);
          regelnZeichnen(); testen();
        };
      });
    });
  }
  $('#btnRegelNeu').addEventListener('click', function () { regeln.push({ name: 'Neue Regel', muster: 'PARTIE=([0-9]+)' }); regelnZeichnen(); });
  function testEinst() { return { praefix: $('#eiPraefix').value.trim().toUpperCase(), nullenEntfernen: $('#eiNullen').checked, regeln: regeln }; }
  function testen() {
    var t = $('#testInhalt').value;
    if (!t) { $('#testErgebnis').innerHTML = ''; return; }
    var r = PA.partieAusCode(t, testEinst()), m = PA.partienAusCode(t, testEinst());
    $('#testErgebnis').innerHTML = r.pa ? '<span class="gut">Erkannt: ' + esc(r.pa) + '</span><div class="leise" style="font-size:14px;font-weight:600">über „' + esc(r.regel) + '“</div>'
      : m.partien && m.partien.length > 1 ? '<span class="gut">Zettel mit ' + m.partien.length + ' Partien: ' + esc(m.partien.join(', ')) + '</span><div class="leise" style="font-size:14px;font-weight:600">Beim Warenetikett wäre das mehrdeutig.</div>'
      : '<span class="schlecht">' + esc(r.fehler) + '</span>';
  }
  $('#testInhalt').addEventListener('input', testen);
  $('#eiPraefix').addEventListener('input', testen);
  $('#eiNullen').addEventListener('change', testen);
  $('#btnTestScan').addEventListener('click', function () {
    audioBereit();
    scanneCode({ schritt: 'Code testen', text: 'Beliebigen Code scannen', ohneManuell: true, pruefe: function () { return { ok: true, wert: '' }; } }).then(function (w) {
      kamera.stopp(); zeige('einstellungen');
      if (w) { $('#testInhalt').value = w.text; testen(); toast(w.format + ' gelesen'); }
    });
  });
  $('#btnTestKopieren').addEventListener('click', function () {
    var t = $('#testInhalt').value; if (!t) return;
    (navigator.clipboard ? navigator.clipboard.writeText(t) : Promise.reject()).then(function () { toast('Inhalt kopiert'); }, function () { $('#testInhalt').select(); document.execCommand('copy'); toast('Inhalt kopiert'); });
  });
  $('#btnEinstSpeichern').addEventListener('click', function () {
    var b = this; b.disabled = true;
    var e = testEinst();
    api('einstellungenSpeichern', { einstellungen: { praefix: e.praefix, nullenEntfernen: e.nullenEntfernen, regeln: regeln, fotoMaxPixel: +$('#eiPixel').value, fotoQualitaet: +$('#eiQualitaet').value } })
      .then(function (d) { Z.einst = d; lokal.set('einst', d); toast('Einstellungen gespeichert.'); })
      .catch(function (err) { toast(err.message, true); }).then(function () { b.disabled = false; });
  });

  /* ================= Start ================= */
  /** Dateien, die über „Öffnen mit“ (installierte App am PC) oder „Teilen“ (Android) gekommen sind */
  var wartendeDateien = [];
  if ('launchQueue' in window) window.launchQueue.setConsumer(function (p) {
    if (!p.files || !p.files.length) return;
    Promise.all(p.files.map(function (h) { return h.getFile(); })).then(function (f) { wartendeDateien = wartendeDateien.concat(f); if (Z.token && Z.benutzer) geoeffneteDateien(); });
  });
  function geoeffneteDateien() {
    var geteilt = /[?&]geteilt=1/.test(location.search) && window.caches ? caches.open('geteilt').then(function (c) {
      return c.match('datei').then(function (r) { if (!r) return null; return r.blob().then(function (b) { c.delete('datei'); return new File([b], decodeURIComponent(r.headers.get('x-name') || 'Zettel'), { type: b.type }); }); });
    }).catch(function () { return null; }) : Promise.resolve(null);
    geteilt.then(function (f) {
      if (f) wartendeDateien.push(f);
      if (/[?&]geteilt=1/.test(location.search)) history.replaceState(history.state, '', location.pathname);
      var d = wartendeDateien.shift(); if (!d) return;
      zettelNeu(d).catch(function () {}).then(function () { if (wartendeDateien.length) geoeffneteDateien(); });
    });
  }
  function boot() {
    document.body.classList.toggle('touch', istTouch);
    if (!API) { $('#ladeText').textContent = 'Server-Adresse fehlt (config.js).'; return; }
    zxing().catch(function () {});   // Code-Erkennung schon vorladen
    if (Z.token) {
      if (Z.benutzer && Z.einst) angemeldet({ benutzer: Z.benutzer, einstellungen: Z.einst });   // sofort bedienbar
      api('ich', {}, { stumm: true }).then(function (d) { angemeldet(d); }).catch(function (e) {
        if (e.code === 'ANMELDUNG') abmelden('Bitte neu anmelden.');
        else if (!Z.benutzer) { $('#ladeText').textContent = e.message; setTimeout(boot, 4000); }
        else toast('Offline – alles wird gespeichert, sobald wieder Netz da ist.', true);
      });
      return;
    }
    api('status', {}, { stumm: true }).then(function (d) { setupModus = !d.eingerichtet; loginZeigen(); })
      .catch(function (e) { $('#ladeText').textContent = e.message + ' Neuer Versuch …'; setTimeout(boot, 4000); });
  }
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(function () {});
  window.WF_TEST = { Z: Z, warteschlange: warteschlange, scanner: scanner, LP: LP, get ablauf() { return ablauf; }, get doku() { return doku; }, A: A, G: G };
  boot();
})();
