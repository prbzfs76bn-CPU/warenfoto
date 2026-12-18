/* Warenfoto & Prüfung – App */
(function () {
  'use strict';
  var VERSION = '1.0.0';
  var API = (window.WF_CONFIG && window.WF_CONFIG.api) || '';
  var FORMATE = ['QRCode', 'MicroQRCode', 'Aztec', 'DataMatrix'];

  /* ---------------- Hilfen ---------------- */
  var $ = function (s, el) { return (el || document).querySelector(s); };
  var $$ = function (s, el) { return Array.prototype.slice.call((el || document).querySelectorAll(s)); };
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function uuid() { return (crypto.randomUUID ? crypto.randomUUID() : 'x' + Date.now().toString(36) + Math.random().toString(36).slice(2)); }
  function warte(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  var lokal = {
    get: function (k) { try { return JSON.parse(localStorage.getItem('wf_' + k)); } catch (e) { return null; } },
    set: function (k, v) { try { localStorage.setItem('wf_' + k, JSON.stringify(v)); } catch (e) {} },
    del: function (k) { try { localStorage.removeItem('wf_' + k); } catch (e) {} }
  };
  function datumZeit(iso) {
    if (!iso) return '';
    var d = new Date(iso);
    return d.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' }) + ', ' + d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }) + ' Uhr';
  }
  var toastTimer;
  function toast(text, fehler) {
    var t = $('#toast'); t.textContent = text; t.className = fehler ? 'fehler' : ''; t.hidden = false;
    clearTimeout(toastTimer); toastTimer = setTimeout(function () { t.hidden = true; }, fehler ? 4500 : 2600);
  }

  /* ---------------- Ton & Vibration ---------------- */
  var audio = null;
  function audioBereit() { try { if (!audio) audio = new (window.AudioContext || window.webkitAudioContext)(); if (audio.state === 'suspended') audio.resume(); } catch (e) {} }
  document.addEventListener('pointerdown', audioBereit, { passive: true });
  function ton(art) {
    try {
      if (!audio) return;
      var folge = art === 'gut' ? [[880, 0, .09], [1320, .1, .16]] : art === 'schlecht' ? [[220, 0, .22], [180, .25, .35]] : [[1200, 0, .07]];
      folge.forEach(function (f) {
        var o = audio.createOscillator(), g = audio.createGain();
        o.type = art === 'schlecht' ? 'square' : 'sine'; o.frequency.value = f[0];
        g.gain.setValueAtTime(.0001, audio.currentTime + f[1]);
        g.gain.exponentialRampToValueAtTime(.35, audio.currentTime + f[1] + .01);
        g.gain.exponentialRampToValueAtTime(.0001, audio.currentTime + f[2]);
        o.connect(g); g.connect(audio.destination); o.start(audio.currentTime + f[1]); o.stop(audio.currentTime + f[2] + .02);
      });
    } catch (e) {}
    try { if (navigator.vibrate) navigator.vibrate(art === 'gut' ? [60, 40, 60] : art === 'schlecht' ? [300, 100, 300, 100, 300] : 40); } catch (e) {}
  }

  /* ---------------- Server ---------------- */
  var Z = { token: lokal.get('token'), benutzer: lokal.get('benutzer'), einst: lokal.get('einst') };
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

  /* ---------------- Navigation ---------------- */
  var TITEL = { suche: 'Partie suchen', benutzer: 'Benutzerverwaltung', einstellungen: 'Einstellungen', fertig: 'Fotodokumentation' };
  var aktuelleSeite = 'laden';
  function zeige(name) {
    $$('.seite').forEach(function (s) { s.classList.toggle('aktiv', s.id === 's-' + name); });
    aktuelleSeite = name;
    var mitKopf = !!TITEL[name];
    $('#kopf').classList.toggle('ausgeblendet', !mitKopf);
    if (mitKopf) $('#kopfTitel').textContent = TITEL[name];
    var s = $('#s-' + name); if (s) s.scrollTop = 0;
    if (['start', 'login', 'laden'].indexOf(name) < 0 && verlaufTief === 0) { history.pushState({ s: 'unter' }, ''); verlaufTief = 1; }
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
    if (!$('#lightbox').hidden) { lightboxZu(); if (!vonBrowser && verlaufTief > 1) { popIgnorieren++; verlaufTief--; history.back(); } return; }
    if (!$('#dialog').hidden) { dialogZu(); if (vonBrowser) verlaufPush(); return; }
    if (aktuelleSeite === 'frage') { if (vonBrowser) verlaufPush(); $('#btnNein').click(); return; }
    if (aktuelleSeite === 'kamera' || aktuelleSeite === 'ergebnis') { ablaufAbbrechen(); return; }
    if (aktuelleSeite !== 'start' && aktuelleSeite !== 'login') startseite();
  }
  function startseite() {
    kamera.stopp(); ablauf = null; wachHalten(false);
    zeige('start');
    if (verlaufTief > 0) { popIgnorieren++; history.go(-verlaufTief); verlaufTief = 0; }
    startFussAktualisieren();
  }

  /* ---------------- Dialoge ---------------- */
  function dialog(html, beimOeffnen) {
    $('#dlgKarte').innerHTML = html; $('#dialog').hidden = false;
    if (beimOeffnen) beimOeffnen($('#dlgKarte'));
  }
  function dialogZu() { $('#dialog').hidden = true; $('#dlgKarte').innerHTML = ''; }
  $('#dialog').addEventListener('click', function (e) { if (e.target.id === 'dialog') dialogZu(); });
  function frage(titel, text, jaText, neinText) {
    return new Promise(function (res) {
      dialog('<h2>' + esc(titel) + '</h2><p class="leise">' + esc(text) + '</p><div class="dlg-knoepfe"><button class="btn btn-primaer btn-gross" data-a="1">' + esc(jaText || 'OK') + '</button><button class="btn btn-sekundaer" data-a="0">' + esc(neinText || 'Abbrechen') + '</button></div>',
        function (k) { $$('button', k).forEach(function (b) { b.onclick = function () { dialogZu(); res(b.dataset.a === '1'); }; }); });
    });
  }

  /* ---------------- Anmeldung ---------------- */
  var setupModus = false;
  function abmelden(hinweis) {
    Z.token = null; lokal.del('token');
    kamera.stopp(); ablauf = null;
    loginZeigen(hinweis || 'Bitte anmelden');
  }
  function loginZeigen(hinweis) {
    document.body.classList.remove('admin');
    $('#loginHinweis').textContent = setupModus ? 'Ersteinrichtung: Lege jetzt den ersten Administrator an.' : (hinweis || 'Bitte anmelden');
    $('#setupName').hidden = !setupModus;
    $('#btnLogin').textContent = setupModus ? 'Administrator anlegen' : 'Anmelden';
    $('#formLogin').passwort.autocomplete = setupModus ? 'new-password' : 'current-password';
    $('#loginFehler').textContent = '';
    zeige('login');
  }
  $('#formLogin').addEventListener('submit', function (e) {
    e.preventDefault();
    var f = e.target, b = $('#btnLogin');
    b.disabled = true; $('#loginFehler').textContent = '';
    var daten = { benutzername: f.benutzername.value, passwort: f.passwort.value, name: f.name.value };
    api(setupModus ? 'ersteinrichtung' : 'anmelden', daten, { stumm: true }).then(function (d) {
      setupModus = false; f.passwort.value = '';
      angemeldet(d);
    }).catch(function (err) { $('#loginFehler').textContent = err.message; }).then(function () { b.disabled = false; });
  });
  function angemeldet(d) {
    if (d.token) { Z.token = d.token; lokal.set('token', d.token); }
    Z.benutzer = d.benutzer; lokal.set('benutzer', d.benutzer);
    Z.einst = d.einstellungen; lokal.set('einst', d.einstellungen);
    document.body.classList.toggle('admin', Z.benutzer.rolle === 'Administrator');
    $('#startBenutzer').textContent = Z.benutzer.name + (Z.benutzer.rolle === 'Administrator' ? ' · Administrator' : '');
    startseite();
    warteschlange.anstossen();
  }

  /* ---------------- Startseite ---------------- */
  $$('.kachel').forEach(function (k) {
    k.addEventListener('click', function () {
      var z = k.dataset.ziel;
      if (z === 'pruefung') pruefungStarten();
      else if (z === 'suche') sucheOeffnen();
      else if (z === 'benutzer') benutzerOeffnen();
      else if (z === 'einstellungen') einstellungenOeffnen();
    });
  });
  function startFussAktualisieren() {
    var heute = new Date().toDateString(), z = lokal.get('zaehler') || {};
    var n = z.tag === heute ? z.n : 0;
    $('#startFuss').textContent = n ? 'Heute auf diesem Gerät: ' + n + (n === 1 ? ' Prüfung' : ' Prüfungen') : '';
  }
  function zaehlerPlus() {
    var heute = new Date().toDateString(), z = lokal.get('zaehler') || {};
    lokal.set('zaehler', { tag: heute, n: (z.tag === heute ? z.n : 0) + 1 });
  }
  $('#btnMenue').addEventListener('click', function () {
    dialog('<h2>' + esc(Z.benutzer.name) + '</h2><p class="leise">' + esc(Z.benutzer.benutzername) + ' · ' + esc(Z.benutzer.rolle) + '</p>' +
      '<button class="menue-eintrag" data-m="pw"><svg viewBox="0 0 24 24"><rect x="4" y="10" width="16" height="11" rx="2"/><path d="M8 10V7a4 4 0 018 0v3"/></svg>Passwort ändern</button>' +
      '<button class="menue-eintrag" data-m="neu"><svg viewBox="0 0 24 24"><path d="M20 12a8 8 0 11-2.3-5.7M20 4v5h-5"/></svg>App neu laden</button>' +
      '<button class="menue-eintrag" data-m="aus"><svg viewBox="0 0 24 24"><path d="M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10"/></svg>Abmelden</button>' +
      '<p class="leise" style="text-align:center;font-size:13px;margin-top:16px">Version ' + VERSION + '</p>',
      function (k) {
        $$('[data-m]', k).forEach(function (b) {
          b.onclick = function () {
            var m = b.dataset.m; dialogZu();
            if (m === 'aus') warteschlange.anzahl().then(function (n) {
              if (!n) return abmelden('Abgemeldet.');
              frage('Noch nicht alle Fotos gespeichert', n + ' Foto(s) werden noch hochgeladen. Sie bleiben auf dem Gerät und werden nach der nächsten Anmeldung dieses Benutzers gesendet.', 'Trotzdem abmelden').then(function (j) { if (j) abmelden('Abgemeldet.'); });
            });
            if (m === 'neu') location.reload();
            if (m === 'pw') passwortDialog();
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
          api('eigenesPasswort', { alt: e.target.alt.value, neu: e.target.neu.value }).then(function (d) {
            Z.token = d.token; lokal.set('token', d.token); dialogZu(); toast('Passwort geändert.');
          }).catch(function (err) { $('#pwFehler').textContent = err.message; });
        };
      });
  }

  /* ---------------- Bildschirm wach halten ---------------- */
  var wakeLock = null;
  function wachHalten(an) {
    try {
      if (an && 'wakeLock' in navigator && !wakeLock) navigator.wakeLock.request('screen').then(function (w) { wakeLock = w; w.addEventListener('release', function () { wakeLock = null; }); }).catch(function () {});
      if (!an && wakeLock) { wakeLock.release(); wakeLock = null; }
    } catch (e) {}
  }
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible' && ablauf) { wachHalten(true); if (aktuelleSeite === 'kamera') kamera.start().catch(function () {}); }
  });

  /* ---------------- Kamera ---------------- */
  var video = $('#video');
  var kamera = {
    stream: null, track: null, zoomAn: false, lichtAn: false,
    start: function () {
      var self = this;
      if (self.stream && self.track && self.track.readyState === 'live') { if (video.srcObject !== self.stream) video.srcObject = self.stream; return video.play().catch(function () {}); }
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return Promise.reject(new Error('Kamera wird von diesem Browser nicht unterstützt. Bitte „Code abfotografieren“ benutzen.'));
      return navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } } })
        .catch(function () { return navigator.mediaDevices.getUserMedia({ audio: false, video: true }); })
        .then(function (s) {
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
          throw new Error(e && e.name === 'NotAllowedError' ? 'Kamera-Zugriff wurde nicht erlaubt. Bitte in den Einstellungen des Handys die Kamera für diese Seite erlauben.' : 'Kamera konnte nicht gestartet werden.');
        });
    },
    stopp: function () {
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
  $('#kamZu').addEventListener('click', function () { ablaufAbbrechen(); });

  /* ---------------- Code-Erkennung (ZXing) ---------------- */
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
  function leseCodes(bild, gruendlich) {
    return zxing().then(function () {
      return window.ZXingWASM.readBarcodes(bild, { formats: FORMATE, tryHarder: true, tryRotate: true, tryInvert: true, tryDownscale: true, tryDenoise: !!gruendlich, maxNumberOfSymbols: 4 });
    }).then(function (r) { return r.filter(function (x) { return x.isValid && x.text; }); });
  }
  var scanCanvas = document.createElement('canvas');
  var scanCtx = scanCanvas.getContext('2d', { willReadFrequently: true });
  function bildDatenAusQuelle(quelle, w, h, max) {
    var f = Math.min(1, max / Math.max(w, h));
    scanCanvas.width = Math.round(w * f); scanCanvas.height = Math.round(h * f);
    scanCtx.drawImage(quelle, 0, 0, scanCanvas.width, scanCanvas.height);
    return scanCtx.getImageData(0, 0, scanCanvas.width, scanCanvas.height);
  }

  /**
   * Scannt einen Code. pruefe(text) → {ok:true, wert} | {fehler, roh, trotzdem}
   * Liefert Promise<{text, format, wert, manuell}> oder null bei Abbruch.
   */
  var scan = null;
  function scanneCode(opt) {
    return new Promise(function (resolve) {
      if (scan) scan.beenden(null);
      var s = scan = { aktiv: true, pause: false, resolve: resolve, start: Date.now() };
      s.beenden = function (erg) { if (!s.aktiv) return; s.aktiv = false; if (scan === s) scan = null; $('#kamMeldung').hidden = true; resolve(erg); };
      $('#kamSchritt').textContent = opt.schritt || '';
      $('#kamText').textContent = opt.text || 'Code scannen';
      $('#scanRahmen').hidden = false; $('#scanRahmen').classList.remove('treffer');
      $('#kamUntenScan').hidden = false; $('#kamUntenFoto').hidden = true;
      $('#scanErste').hidden = !opt.erste; $('#scanErste').textContent = opt.erste || '';
      $('#kamMeldung').hidden = true;
      $('#btnManuell').hidden = opt.ohneManuell === true;
      zeige('kamera');
      kamera.start().catch(function (e) { meldung(e.message); });

      function meldung(html, knoepfe) {
        var m = $('#kamMeldung');
        m.innerHTML = html + (knoepfe || '');
        m.hidden = false;
      }
      s.meldung = meldung;
      s.treffer = function (text, format, manuell) {
        var p = opt.pruefe(text);
        if (p.ok) {
          $('#kamMeldung').hidden = true;
          ton('piep');
          $('#scanRahmen').classList.add('treffer');
          setTimeout(function () { s.beenden({ text: text, format: format, wert: p.wert, manuell: !!manuell }); }, 180);
          return;
        }
        if (p.hinweis) {   // nicht blockierend: weiter scannen, Hinweis anzeigen
          if (Date.now() - s.start < 1500) return;
          if (!$('#kamMeldung').hidden && s.hinweisText === text) return;
          s.hinweisText = text;
          meldung('<div>' + esc(p.hinweis) + '</div>', '<button class="btn btn-sekundaer" style="width:100%" data-k="trotzdem">' + esc(p.trotzdem) + '</button>');
          $('#kamMeldung [data-k=trotzdem]').onclick = function () { $('#kamMeldung').hidden = true; s.beenden({ text: text, format: format, wert: p.wert, manuell: !!manuell }); };
          return;
        }
        ton('schlecht');
        s.pause = true;
        meldung('<div>' + esc(p.fehler) + '</div>' + (p.roh != null ? '<pre>' + esc(p.roh) + '</pre>' : ''),
          '<button class="btn btn-primaer btn-gross" data-k="weiter">Erneut scannen</button>' + (p.trotzdem ? '<button class="btn btn-sekundaer" style="width:100%" data-k="trotzdem">' + esc(p.trotzdem) + '</button>' : ''));
        $$('#kamMeldung [data-k]').forEach(function (b) {
          b.onclick = function () {
            $('#kamMeldung').hidden = true;
            if (b.dataset.k === 'trotzdem') { s.beenden({ text: text, format: format, wert: p.wert, manuell: !!manuell }); return; }
            setTimeout(function () { s.pause = false; }, 400);
          };
        });
      };
      s.erneutPruefen = function () {};

      var letzterFehlschlag = 0;
      (function schleife() {
        if (!s.aktiv) return;
        // kurze Ruhezeit nach dem Start, damit nicht der zuletzt gesehene Code sofort übernommen wird
        if (s.pause || !kamera.bereit() || document.hidden || Date.now() - s.start < (opt.ruhe == null ? 700 : opt.ruhe)) { setTimeout(schleife, 120); return; }
        var w = video.videoWidth, h = video.videoHeight;
        // Abwechselnd ganzes Bild und vergrößerten Mittelteil lesen (kleine Codes)
        var mitte = (letzterFehlschlag++ % 2 === 1);
        var daten;
        if (mitte) {
          var k = Math.min(w, h) * 0.6;
          scanCanvas.width = scanCanvas.height = Math.min(900, Math.round(k * 1.5));
          scanCtx.drawImage(video, (w - k) / 2, (h - k) / 2, k, k, 0, 0, scanCanvas.width, scanCanvas.height);
          daten = scanCtx.getImageData(0, 0, scanCanvas.width, scanCanvas.height);
        } else daten = bildDatenAusQuelle(video, w, h, 1280);
        leseCodes(daten, false).then(function (r) {
          if (!s.aktiv || s.pause) return;
          if (r.length) s.treffer(r[0].text, r[0].format);
        }).catch(function () {}).then(function () { setTimeout(schleife, 60); });
      })();
    });
  }
  // Standbild: Foto vom Code mit der Handy-Kamera (für kleine/schwierige Codes)
  $('#btnStandbild').addEventListener('click', function () { $('#dateiStandbild').value = ''; $('#dateiStandbild').click(); });
  $('#dateiStandbild').addEventListener('change', function () {
    var datei = this.files && this.files[0]; if (!datei || !scan) return;
    var s = scan; s.pause = true;
    s.meldung('<div class="spinner" style="margin:0 auto"></div><div style="margin-top:8px">Code wird gesucht …</div>');
    ladeBild(datei).then(function (bild) {
      var w = bild.width || bild.naturalWidth, h = bild.height || bild.naturalHeight;
      return leseCodes(bildDatenAusQuelle(bild, w, h, 2400), true).then(function (r) {
        if (!r.length) r = []; return r;
      });
    }).then(function (r) {
      $('#kamMeldung').hidden = true;
      if (!r.length) { s.meldung('<div>Auf dem Foto wurde kein QR- oder Aztec-Code gefunden. Bitte näher herangehen und scharf fotografieren.</div>', '<button class="btn btn-primaer btn-gross" onclick="this.parentNode.hidden=true">OK</button>'); s.pause = false; return; }
      s.pause = false; s.treffer(r[0].text, r[0].format);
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
          var t = PA.normPartie(inp.value);
          if (/^[0-9]+$/.test(t)) t = (Z.einst.praefix || '') + t.replace(/^0+(?=[0-9])/, '');
          s.treffer(t, 'manuell', true);
        };
      });
  });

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

  /* ---------------- Warenprüfung ---------------- */
  var ablauf = null;   // { id, ware, zettel, partie, fotos:[], info }
  function partiePruefer(sonst) {
    return function (text) {
      var r = PA.partieAusCode(text, Z.einst);
      if (r.pa && !/^[A-Z0-9][A-Z0-9\-]{0,39}$/.test(r.pa)) r = { fehler: 'Erkannte Partienummer „' + r.pa + '“ ist ungültig.' };
      if (r.fehler) return { fehler: r.fehler + ' Inhalt des Codes:', roh: text };
      if (sonst) { var x = sonst(text, r); if (x) return x; }
      return { ok: true, wert: r.pa };
    };
  }
  function ablaufAbbrechen() {
    if (scan) scan.beenden(null);
    if (ablauf && ablauf.fotos && ablauf.fotos.length) { fertigZeigen(); return; }
    startseite();
  }
  function pruefungStarten() {
    audioBereit();
    ablauf = { id: uuid(), fotos: [] };
    wachHalten(true);
    scanneCode({ schritt: 'Schritt 1 von 2 · Ware', text: 'Code auf der Ware scannen', pruefe: partiePruefer() }).then(function (w) {
      if (!w) return startseite();
      ablauf.ware = w;
      return scanneCode({
        schritt: 'Schritt 2 von 2 · Zettel', text: 'Code auf dem Wareneingabezettel scannen', erste: '✓ Ware: ' + w.wert,
        pruefe: partiePruefer(function (text, r) {
          if (text === w.text && !w.manuell) return { hinweis: 'Das ist noch der Code der Ware. Bitte jetzt den Code auf dem Wareneingabezettel scannen.', trotzdem: 'Es ist wirklich der Zettel – übernehmen', wert: r.pa };
        })
      }).then(function (z) {
        if (!z) return startseite();
        ablauf.zettel = z;
        vergleichen();
      });
    });
  }
  function vergleichen() {
    var a = ablauf, gleich = PA.normPartie(a.ware.wert) === PA.normPartie(a.zettel.wert);
    a.partie = gleich ? PA.normPartie(a.ware.wert) : null;
    zaehlerPlus();
    warteschlange.hinzufuegen({
      typ: 'pruefung', clientId: a.id, erstellt: Date.now(),
      daten: { pruefungId: a.id, zeit: new Date().toISOString(), ergebnis: gleich ? 'OK' : 'ABWEICHUNG',
               codeWare: (a.ware.manuell ? '[manuell] ' : '') + a.ware.text, codeZettel: (a.zettel.manuell ? '[manuell] ' : '') + a.zettel.text,
               paWare: a.ware.wert, paZettel: a.zettel.wert }
    });
    var s = $('#s-ergebnis');
    s.classList.remove('gruen', 'rot');
    void s.offsetWidth;
    s.classList.add(gleich ? 'gruen' : 'rot');
    $('#ergSymbol').innerHTML = gleich ? '<svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>' : '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>';
    $('#ergTitel').textContent = gleich ? 'PARTIE STIMMT' : 'PARTIE STIMMT NICHT';
    $('#ergPartie').textContent = gleich ? a.partie : '';
    $('#ergPartie').hidden = !gleich;
    $('#ergVergleich').innerHTML = gleich ? '' : '<span>Ware:</span><b>' + esc(a.ware.wert) + '</b><span>Zettel:</span><b>' + esc(a.zettel.wert) + '</b>';
    $('#ergInfo').textContent = gleich ? 'Fotodokumentation wird freigegeben …' : 'Keine Fotodokumentation möglich. Bitte Ware und Zettel prüfen und erneut scannen.';
    var fort = $('#ergFortschritt');
    fort.classList.remove('laeuft'); fort.hidden = !gleich;
    $('#ergKnoepfe').innerHTML = gleich
      ? '<button class="btn btn-weiss btn-gross" id="ergWeiter">Fotos aufnehmen</button><button class="btn btn-durch" id="ergAbbr">Abbrechen</button>'
      : '<button class="btn btn-weiss btn-gross" id="ergNochmal">Erneut scannen</button><button class="btn btn-durch" id="ergAbbr">Abbrechen</button>';
    zeige('ergebnis');
    ton(gleich ? 'gut' : 'schlecht');
    $('#ergAbbr').onclick = function () { clearTimeout(a.timer); startseite(); };
    if (!gleich) { $('#ergNochmal').onclick = function () { pruefungStarten(); }; return; }
    a.info = null;
    api('partieInfo', { partie: a.partie }, { timeout: 8000 }).then(function (i) {
      a.info = i;
      if (ablauf === a && aktuelleSeite === 'ergebnis') $('#ergInfo').textContent = i.vorhanden ? 'Partie bereits vorhanden (' + i.fotos + ' Foto' + (i.fotos === 1 ? '' : 's') + ') – neue Fotos werden ergänzt.' : 'Neue Partie – Fotodokumentation wird freigegeben.';
    }).catch(function () {});
    var los = function () { clearTimeout(a.timer); if (ablauf === a && aktuelleSeite === 'ergebnis') fotoModus(); };
    $('#ergWeiter').onclick = los;
    fort.style.setProperty('--dauer', '1.8s');
    requestAnimationFrame(function () { fort.classList.add('laeuft'); });
    a.timer = setTimeout(los, 1800);
  }

  /* ---------------- Fotos ---------------- */
  function voraussichtlicherName(a, n) {
    var start = a.info && a.info.naechsterDateiname ? (/_(\d+)\.jpg$/.exec(a.info.naechsterDateiname) || [0, 0])[1] * 1 : 0;
    var idx = start + n;
    return idx === 0 ? a.partie + '.jpg' : a.partie + '_' + idx + '.jpg';
  }
  function fotoModus() {
    var a = ablauf; if (!a || !a.partie) return startseite();
    if (scan) scan.beenden(null);
    $('#scanRahmen').hidden = true; $('#scanErste').hidden = true; $('#kamMeldung').hidden = true;
    $('#kamUntenScan').hidden = true; $('#kamUntenFoto').hidden = false;
    $('#kamSchritt').textContent = 'Fotodokumentation';
    $('#kamText').textContent = a.partie;
    $('#fotoZaehler').textContent = a.fotos.length ? a.fotos.length + ' gespeichert' : '';
    zeige('kamera');
    kamera.start().catch(function (e) { toast(e.message, true); });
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
  $('#btnAusloeser').addEventListener('click', function () {
    if (!kamera.bereit() || !ablauf) return;
    var b = $('#blitz'); b.classList.remove('an'); void b.offsetWidth; b.classList.add('an');
    ton('piep');
    offenesFoto = bildVerarbeiten(video, video.videoWidth, video.videoHeight);
    frageZeigen();
  });
  $('#btnSystemKamera').addEventListener('click', function () { $('#dateiSystemFoto').value = ''; $('#dateiSystemFoto').click(); });
  $('#dateiSystemFoto').addEventListener('change', function () {
    var datei = this.files && this.files[0]; if (!datei || !ablauf) return;
    ladeBild(datei).then(function (img) {
      offenesFoto = bildVerarbeiten(img, img.width || img.naturalWidth, img.height || img.naturalHeight);
      frageZeigen();
    }).catch(function () { toast('Foto konnte nicht gelesen werden.', true); });
  });
  function frageZeigen() {
    $('#frageBild').src = offenesFoto.vorschau;
    $('#frageName').textContent = voraussichtlicherName(ablauf, ablauf.fotos.length);
    zeige('frage');
  }
  function fotoUebernehmen() {
    var a = ablauf, f = offenesFoto; offenesFoto = null;
    if (!a || !f) return;
    var eintrag = { clientId: uuid(), name: voraussichtlicherName(a, a.fotos.length), vorschau: f.vorschau, status: 'wartet' };
    a.fotos.push(eintrag);
    warteschlange.hinzufuegen({
      typ: 'foto', clientId: eintrag.clientId, erstellt: Date.now(), benutzerId: Z.benutzer.id, token: Z.token,
      daten: { partie: a.partie, pruefungId: a.id, aufnahme: f.aufnahme, bild: f.bild.split(',')[1], vorschau: f.vorschau.split(',')[1] }
    });
  }
  $('#btnJa').addEventListener('click', function () { fotoUebernehmen(); fotoModus(); });
  $('#btnNein').addEventListener('click', function () { fotoUebernehmen(); fertigZeigen(); });
  $('#btnVerwerfen').addEventListener('click', function () { offenesFoto = null; fotoModus(); });

  function fertigZeigen() {
    var a = ablauf; if (!a) return startseite();
    if (scan) scan.beenden(null);
    $('#fertigTitel').textContent = 'Partie ' + a.partie + ' abgeschlossen';
    fertigListe();
    zeige('fertig');
  }
  function fertigListe() {
    var a = ablauf; if (!a) return;
    var ok = a.fotos.filter(function (f) { return f.status === 'ok'; }).length;
    $('#fertigInfo').textContent = a.fotos.length + ' Foto' + (a.fotos.length === 1 ? '' : 's') + ' · ' + (ok === a.fotos.length ? 'alle zentral gespeichert ✓' : ok + ' von ' + a.fotos.length + ' gespeichert – der Rest wird automatisch hochgeladen');
    $('#fertigListe').innerHTML = a.fotos.map(function (f) {
      var st = f.status === 'ok' ? '<span class="status ok">✓ gespeichert</span>' : f.status === 'fehler' ? '<span class="status fehler">Fehler</span>' : '<span class="status wartet">wird gespeichert …</span>';
      return '<li><img src="' + f.vorschau + '" alt=""><span class="n">' + esc(f.name) + '</span>' + st + '</li>';
    }).join('');
  }
  $('#btnNaechste').addEventListener('click', function () { pruefungStarten(); });
  $('#btnZurStart').addEventListener('click', function () { startseite(); });

  /* ---------------- Warteschlange (nichts geht verloren) ---------------- */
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
      return tx('readwrite', function (st) { return st.put(item); }).then(function () { self.anzeigen(); self.anstossen(); })
        .catch(function () { toast('Achtung: Foto konnte nicht auf dem Gerät zwischengespeichert werden – es wird direkt gesendet.', true); self.direkt(item); });
    },
    alle: function () { return tx('readonly', function (st) { return st.getAll(); }).then(function (l) { return (l || []).sort(function (a, b) { return a.erstellt - b.erstellt; }); }); },
    anzahl: function () { return this.alle().then(function (l) { return l.filter(function (x) { return x.typ === 'foto'; }).length; }); },
    entfernen: function (id) { return tx('readwrite', function (st) { return st.delete(id); }); },
    senden: function (item) {
      var tok = item.token || Z.token;
      if (item.typ === 'pruefung') return api('pruefungSpeichern', item.daten, { stumm: true });
      return api('fotoHochladen', Object.assign({ clientId: item.clientId }, item.daten), { token: tok, timeout: 120000 }).catch(function (e) {
        if (e.code === 'ANMELDUNG' && Z.token && Z.benutzer && item.benutzerId === Z.benutzer.id && tok !== Z.token) {
          return api('fotoHochladen', Object.assign({ clientId: item.clientId }, item.daten), { token: Z.token, timeout: 120000 });
        }
        throw e;
      });
    },
    direkt: function (item) { var self = this; self.senden(item).then(function (d) { self.erledigt(item, d); }).catch(function () {}); },
    erledigt: function (item, d) {
      if (item.typ !== 'foto' || !ablauf) return;
      ablauf.fotos.forEach(function (f) { if (f.clientId === item.clientId) { f.status = 'ok'; f.name = d.dateiname; } });
      if (aktuelleSeite === 'fertig') fertigListe();
      var gesp = ablauf.fotos.filter(function (f) { return f.status === 'ok'; }).length;
      if (aktuelleSeite === 'kamera' && $('#kamUntenFoto').hidden === false) $('#fotoZaehler').textContent = ablauf.fotos.length + ' aufgenommen · ' + gesp + ' gespeichert';
    },
    anstossen: function () {
      var self = this;
      if (self.laeuft || !Z.token) return;
      self.laeuft = true;
      (function weiter() {
        self.alle().then(function (liste) {
          var offen = liste.filter(function (x) { return !x.dauerFehler; });
          self.anzeigen(liste);
          if (!offen.length) { self.laeuft = false; self.wartezeit = 0; return; }
          var item = offen[0];
          return self.senden(item).then(function (d) {
            return self.entfernen(item.clientId).then(function () { self.erledigt(item, d); self.wartezeit = 0; weiter(); });
          }, function (e) {
            if (e.code === 'EINGABE') {   // dauerhafter Fehler: aufheben, nicht verwerfen
              item.dauerFehler = e.message;
              return tx('readwrite', function (st) { return st.put(item); }).then(function () { toast('Foto konnte nicht gespeichert werden: ' + e.message, true); weiter(); });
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
        var fotos = l.filter(function (x) { return x.typ === 'foto'; }), n = fotos.length;
        var chip = $('#syncChip');
        chip.className = 'kopf-sync' + (n ? (problem || navigator.onLine === false ? ' offline' : ' laeuft') : '');
        chip.textContent = n ? (problem || navigator.onLine === false ? '⚠ ' + n + ' Foto' + (n === 1 ? '' : 's') + ' warten auf Netz' : '⇪ ' + n + (n === 1 ? ' Foto wird' : ' Fotos werden') + ' gespeichert') : '';
        var fuss = $('#startFuss');
        if (aktuelleSeite === 'start') { startFussAktualisieren(); if (n) fuss.textContent = (fuss.textContent ? fuss.textContent + ' · ' : '') + chip.textContent; }
      }).catch(function () {});
    }
  };
  $('#syncChip').addEventListener('click', function () { warteschlange.wartezeit = 0; warteschlange.anstossen(); });
  window.addEventListener('online', function () { warteschlange.wartezeit = 0; warteschlange.anstossen(); });
  setInterval(function () { warteschlange.anstossen(); }, 30000);
  window.addEventListener('beforeunload', function (e) { if (warteschlange.laeuft) { e.preventDefault(); e.returnValue = ''; } });

  /* ---------------- Partie suchen ---------------- */
  var galerie = [];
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
      if (w) { $('#suchFeld').value = w.wert; suchen(w.wert); }
    });
  });
  function suchen(eingabe) {
    var t = PA.normPartie(eingabe);
    if (!t) return;
    if (/^[0-9]+$/.test(t) && Z.einst && Z.einst.praefix) t = Z.einst.praefix + t.replace(/^0+(?=[0-9])/, '');
    $('#suchFeld').value = t;
    var e = $('#suchErgebnis');
    e.innerHTML = '<div class="leer"><div class="spinner" style="margin:0 auto"></div><div style="margin-top:10px">Suche ' + esc(t) + ' …</div></div>';
    api('partieSuchen', { partie: t }).then(function (d) {
      if (!d.gefunden) {
        e.innerHTML = '<div class="leer"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M9 9l6 6M15 9l-6 6"/></svg><div>Keine Fotos zu <b>' + esc(d.partie) + '</b> gefunden.</div></div>' +
          (d.vorschlaege.length ? '<div class="leise" style="font-weight:700">Meintest du?</div><div class="chips">' + d.vorschlaege.map(function (p) { return '<button class="chip" data-p="' + esc(p) + '">' + esc(p) + '</button>'; }).join('') + '</div>' : '');
        $$('.chip', e).forEach(function (c) { c.onclick = function () { suchen(c.dataset.p); }; });
        return;
      }
      galerie = d.fotos.map(function (f) { f.partie = d.partie; return f; });
      e.innerHTML = '<div class="erg-kopf"><h2>' + esc(d.partie) + '</h2><span class="leise">' + d.fotos.length + ' Foto' + (d.fotos.length === 1 ? '' : 's') + '</span></div><div class="galerie">' +
        d.fotos.map(function (f, i) {
          return '<button class="bild-karte" data-i="' + i + '"><div class="bk-bild" style="background-image:url(data:image/jpeg;base64,' + f.vorschau + ')"></div>' +
            '<div class="bk-text"><b>' + esc(f.dateiname) + '</b>' + esc(datumZeit(f.aufnahme)) + '<br>' + esc(f.benutzer) + '</div></button>';
        }).join('') + '</div>';
      $$('.bild-karte', e).forEach(function (b) { b.onclick = function () { lightboxAuf(+b.dataset.i); }; });
    }).catch(function (err) {
      e.innerHTML = '<div class="leer">' + esc(err.message) + '<br><br><button class="btn btn-sekundaer" id="nochmal">Erneut versuchen</button></div>';
      $('#nochmal').onclick = function () { suchen(t); };
    });
  }

  /* ---------------- Großansicht ---------------- */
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
  $('#lbZurueck').addEventListener('click', function () { lbZeige(lbIndex - 1); });
  $('#lbWeiter').addEventListener('click', function () { lbZeige(lbIndex + 1); });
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

  /* ---------------- Benutzerverwaltung ---------------- */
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

  /* ---------------- Einstellungen ---------------- */
  var regeln = [];
  function einstellungenOeffnen() {
    zeige('einstellungen');
    var e = Z.einst || {};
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
        '<div class="zahl"><b style="color:#4be087">' + d.heuteOk + '</b><small>Heute grün</small></div><div class="zahl"><b style="color:#ff8a8a">' + d.heuteAbweichung + '</b><small>Heute rot</small></div>' +
        '<a href="' + esc(d.tabelleUrl) + '" target="_blank" rel="noopener">Google-Tabelle öffnen</a><a href="' + esc(d.ordnerUrl) + '" target="_blank" rel="noopener">Foto-Ordner öffnen</a>';
    }).catch(function (err) { $('#uebersicht').textContent = err.message; });
  }
  function regelnZeichnen() {
    $('#regelListe').innerHTML = regeln.map(function (r, i) {
      return '<div class="regel" data-i="' + i + '"><div class="regel-nr">Regel ' + (i + 1) + '</div>' +
        '<input data-f="name" value="' + esc(r.name) + '" placeholder="Bezeichnung"><input data-f="muster" value="' + esc(r.muster) + '" placeholder="Muster" autocapitalize="none" autocorrect="off" spellcheck="false" style="font-family:ui-monospace,Menlo,monospace">' +
        '<div class="rz"><button data-a="hoch">▲ nach oben</button><button data-a="runter">▼ nach unten</button><button data-a="weg" style="color:#ff8a8a">Entfernen</button></div></div>';
    }).join('');
    $$('#regelListe .regel').forEach(function (el) {
      var i = +el.dataset.i;
      $$('input', el).forEach(function (inp) { inp.oninput = function () { regeln[i][inp.dataset.f] = inp.value; testen(); }; });
      $$('[data-a]', el).forEach(function (b) {
        b.onclick = function () {
          var a = b.dataset.a;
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
    var r = PA.partieAusCode(t, testEinst());
    $('#testErgebnis').innerHTML = r.pa ? '<span class="gut">Erkannt: ' + esc(r.pa) + '</span><div class="leise" style="font-size:14px;font-weight:600">über „' + esc(r.regel) + '“</div>' : '<span class="schlecht">' + esc(r.fehler) + '</span>';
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

  /* ---------------- Start ---------------- */
  function boot() {
    if (!API) { $('#ladeText').textContent = 'Server-Adresse fehlt (config.js).'; return; }
    zxing().catch(function () {});   // Code-Erkennung schon vorladen
    if (Z.token) {
      if (Z.benutzer && Z.einst) angemeldet({ benutzer: Z.benutzer, einstellungen: Z.einst });   // sofort bedienbar
      api('ich', {}, { stumm: true }).then(function (d) { angemeldet(d); }).catch(function (e) {
        if (e.code === 'ANMELDUNG') abmelden('Bitte neu anmelden.');
        else if (!Z.benutzer) { $('#ladeText').textContent = e.message; setTimeout(boot, 4000); }
        else toast('Offline – Fotos werden gespeichert, sobald wieder Netz da ist.', true);
      });
      return;
    }
    api('status', {}, { stumm: true }).then(function (d) { setupModus = !d.eingerichtet; loginZeigen(); })
      .catch(function (e) { $('#ladeText').textContent = e.message + ' Neuer Versuch …'; setTimeout(boot, 4000); });
  }
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(function () {});
  window.WF_TEST = { Z: Z, warteschlange: warteschlange, get ablauf() { return ablauf; } };
  boot();
})();
