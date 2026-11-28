/* Felt: UI, storage, data fetching. Logic lives in logic.js */
(function () {
  'use strict';
  var L = window.FeltLogic;
  var $ = function (id) { return document.getElementById(id); };
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function f(x, d) { return x == null || !isFinite(x) ? '–' : Number(x).toFixed(d == null ? 0 : d); }
  function sgn(x, d) { return x == null ? '–' : (x > 0 ? '+' : '') + x.toFixed(d == null ? 1 : d); }
  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }
  function r3(x) { return Math.round(x * 1000) / 1000; }
  var VOTE_COLOR = { '-2': '#1c4587', '-1': '#2f6fb5', '0': '#55606e', '1': '#b45a14', '2': '#b3321f' };
  var FEEL_COLOR = { '-3': '#1f3f9e', '-2': '#2f6fe0', '-1': '#4a86c8', '0': '#6b7490', '1': '#c8702a', '2': '#d9561a', '3': '#d8261c' };
  var WS = window.WXSprites, ART = window.FeltArt;

  /* ---------- settings (localStorage, small) ---------- */
  var DEFAULT_ACTS = [['work_to', 'Commute to work'], ['work_from', 'Commute home'], ['gym_to', 'Gym: going'], ['gym_from', 'Gym: coming back'], ['dog', 'Walking the dog'], ['errands', 'Errands / waiting outside']];
  var S = { logs: [], cfg: {}, place: null, exposure: null, lastLog: null, tab: 'log', outcome: 'feel', param: 'at', memOnly: false, persist: null, clothing: null, rain: false, dismissed: null };
  function loadCfg() {
    var c = null; try { c = JSON.parse(localStorage.getItem('felt.cfg') || 'null'); } catch (e) { }
    c = c || {};
    if (!c.activities || !c.activities.length) c.activities = DEFAULT_ACTS.map(function (a) { return { id: a[0], label: a[1] }; });
    c.places = c.places || [];
    S.cfg = c;
  }
  function saveCfg() { try { localStorage.setItem('felt.cfg', JSON.stringify(S.cfg)); } catch (e) { } }

  /* ---------- IndexedDB (logs) ---------- */
  var DB = null;
  function openDB() {
    return new Promise(function (res) {
      try {
        var r = indexedDB.open('felt', 1);
        r.onupgradeneeded = function () { r.result.createObjectStore('logs', { keyPath: 'id' }); };
        r.onsuccess = function () { DB = r.result; res(true); };
        r.onerror = function () { res(false); };
      } catch (e) { res(false); }
    });
  }
  function reqP(r) { return new Promise(function (res, rej) { r.onsuccess = function () { res(r.result); }; r.onerror = function () { rej(r.error); }; }); }
  function st(mode) { return DB.transaction('logs', mode).objectStore('logs'); }
  function putLog(l) { return DB ? reqP(st('readwrite').put(JSON.parse(JSON.stringify(l)))).catch(function () { }) : Promise.resolve(); }
  function delLog(id) { return DB ? reqP(st('readwrite').delete(id)).catch(function () { }) : Promise.resolve(); }
  function clearLogs() { return DB ? reqP(st('readwrite').clear()).catch(function () { }) : Promise.resolve(); }
  function allLogs() { return DB ? reqP(st('readonly').getAll()) : Promise.resolve([]); }

  /* ---------- network ---------- */
  function fetchJSON(url, ms) {
    var c = new AbortController(), t = setTimeout(function () { c.abort(); }, ms || 8000);
    return fetch(url, { signal: c.signal }).then(function (r) { if (!r.ok) { var e = new Error('HTTP ' + r.status); e.http = r.status; throw e; } return r.json(); })
      .then(function (j) { clearTimeout(t); return j; }, function (e) { clearTimeout(t); throw e; });
  }
  function getOM(lat, lon, pastDays) {
    var lists = [L.OM_VARS, L.OM_REDUCED, L.OM_MIN], i = 0;
    function next() {
      var v = lists[i].join(',');
      var url = 'https://api.open-meteo.com/v1/forecast?latitude=' + lat + '&longitude=' + lon + '&current=' + v + '&hourly=' + v +
        (pastDays ? '&past_days=' + pastDays + '&forecast_days=1' : '&past_hours=6&forecast_hours=2') + '&wind_speed_unit=kmh&timezone=auto';
      return fetchJSON(url, 9000).catch(function (e) { if (e.http && e.http >= 400 && e.http < 500 && ++i < lists.length) return next(); throw e; });
    }
    return next();
  }
  function getPrev(lat, lon, pastDays) {
    var full = 'temperature_2m,temperature_2m_previous_day1,apparent_temperature,apparent_temperature_previous_day1,wind_speed_10m,wind_speed_10m_previous_day1,precipitation,precipitation_previous_day1,cloud_cover,cloud_cover_previous_day1';
    var small = 'temperature_2m,temperature_2m_previous_day1';
    function u(h) { return 'https://previous-runs-api.open-meteo.com/v1/forecast?latitude=' + lat + '&longitude=' + lon + '&hourly=' + h + '&past_days=' + (pastDays || 1) + '&forecast_days=1&wind_speed_unit=kmh&timezone=auto'; }
    return fetchJSON(u(full), 9000).catch(function (e) { if (e.http && e.http < 500) return fetchJSON(u(small), 9000); throw e; });
  }
  var OBSST = { ok: null, at: 0, msg: '' };
  function getObs(lat, lon, ts) {
    var ss = L.nearestStations(lat, lon, 45, 2);
    if (!ss.length || Date.now() - ts > 20 * 3600000) return Promise.resolve(null);
    function one(s) {
      return cached('obs', s.slug, 8 * 60000, function () { return fetchJSON('https://prodapi.metweb.ie/observations/' + s.slug + '/today', 8000); })
        .then(function (arr) { var o = L.parseObs(arr, ts, null, s); if (!o || o.obs_age_min > 180) throw new Error('no recent report'); return o; })
        .then(function (o) { OBSST.ok = true; OBSST.at = Date.now(); OBSST.msg = ''; return o; },
              function (e) { OBSST.ok = false; OBSST.at = Date.now(); OBSST.msg = (e && e.http ? 'HTTP ' + e.http : e && e.name === 'AbortError' ? 'timed out' : e && e.message === 'no recent report' ? 'no recent report' : 'blocked or offline'); return null; });
    }
    return Promise.all(ss.map(one)).then(function (r) { var m = L.mergeObs(r); if (m) { OBSST.ok = true; OBSST.msg = ''; } return m; });
  }
  var C = {};
  function cached(slot, key, maxAge, fn) {
    var c = C[slot];
    if (c && c.key === key && Date.now() - c.at < maxAge) return Promise.resolve(c.data);
    return fn().then(function (d) { C[slot] = { key: key, at: Date.now(), data: d }; return d; });
  }
  function pk(p) { return r3(p.lat) + ',' + r3(p.lon); }

  /* ---------- location ---------- */
  function geo() {
    return new Promise(function (res) {
      if (!navigator.geolocation) return res(null);
      navigator.geolocation.getCurrentPosition(function (p) { res({ lat: p.coords.latitude, lon: p.coords.longitude }); }, function () { res(null); }, { timeout: 8000, maximumAge: 600000 });
    });
  }
  function nearestSaved(lat, lon) {
    var best = null; (S.cfg.places || []).forEach(function (p) { var d = L.distKm(lat, lon, p.lat, p.lon) * 1000; if (d <= 150 && (!best || d < best.d)) best = { p: p, d: d }; });
    return best ? best.p : null;
  }
  function resolvePlace() {
    var c = S.cfg;
    if (c.manual) return Promise.resolve({ name: c.manual.name, lat: c.manual.lat, lon: c.manual.lon, src: 'manual' });
    return geo().then(function (g) {
      if (g) {
        c.lastGps = { lat: r3(g.lat), lon: r3(g.lon) }; saveCfg();
        var sp = nearestSaved(g.lat, g.lon);
        return { name: sp ? sp.name : 'Current location', lat: r3(g.lat), lon: r3(g.lon), src: 'gps', saved: !!sp, raw: g };
      }
      if (c.lastGps) return { name: 'Last known location', lat: c.lastGps.lat, lon: c.lastGps.lon, src: 'last-gps' };
      return { name: 'Dublin (default)', lat: 53.35, lon: -6.26, src: 'default' };
    });
  }
  var placeAt = 0;
  function updatePlace() { if (Date.now() - placeAt < 90000) return Promise.resolve(); placeAt = Date.now(); return resolvePlace().then(function (p) { S.place = p; renderWx(); renderLoc(); }); }

  /* ---------- weather header ---------- */
  var HDR = { om: null, prev: null, obs: null, at: 0, err: false };
  function refreshWx(force) {
    if (!force && Date.now() - HDR.at < 5 * 60000 && HDR.om) return updatePlace();
    return resolvePlace().then(function (p) {
      S.place = p; placeAt = Date.now(); renderLoc();
      var ts = Date.now();
      var a = cached('om', pk(p), force ? 0 : 10 * 60000, function () { return getOM(p.lat, p.lon, null); });
      var b = cached('prev', pk(p), force ? 0 : 30 * 60000, function () { return getPrev(p.lat, p.lon, 1); }).catch(function () { return null; });
      var c = getObs(p.lat, p.lon, ts).catch(function () { return null; });
      return a.then(function (j) { HDR.om = j; HDR.err = false; HDR.at = Date.now(); renderWx(); return Promise.all([b, c]); })
        .then(function (r) { HDR.prev = r[0]; HDR.obs = r[1]; renderWx(); });
    }).catch(function () { HDR.err = true; renderWx(); });
  }
  function castSet() { return S.cfg.cast === 'beast' ? 'beast' : 'deity'; }
  function walkerHTML(w, d) {
    var k = WS.character(castSet(), { code: w.code, isDay: w.is_day, gust: w.gust, wind: w.wind, fl: w.at, frost: 'none', precip: w.precip, cloud: w.cloud });
    return '<div class="walker" id="walker" title="' + esc(k.name + ', ' + k.tag + ' (tap to switch set)') + '"><div class="sprite ' + k.set + '" style="background-position-y:' + (-64 * k.row) + 'px"></div></div>';
  }
  function renderWx() {
    var el = $('scene'), sub = $('wxsub'), p = S.place || { name: 'Locating…' }, pin = WS.ui('pin', 2);
    if (!HDR.om) {
      el.innerHTML = '<div class="txt"><div><span class="place">' + pin + '<span>' + esc(p.name) + '</span></span><span class="temp">--</span><span class="at">' + (HDR.err ? 'no weather yet' : 'loading') + '</span></div><div class="meta"><button class="rf" id="wxre">retry</button></div></div><div class="ground"></div>';
      sub.textContent = HDR.err ? 'Weather unavailable right now. You can still log; it is filled in later.' : '';
      $('wxre').onclick = function () { refreshWx(true); }; return;
    }
    var now = Date.now(), pr = L.parseOM(HDR.om, now, now), w = pr.w, d = L.derive(w, p.lat, p.lon, now), fc = L.parsePrev(HDR.prev, now), o = HDR.obs;
    el.innerHTML = '<div class="txt"><div><span class="place">' + pin + '<span>' + esc(p.name) + '</span></span><span class="temp">' + f(w.t, 1) + '°</span><span class="at">feels ' + f(w.at, 1) + '°</span></div>' +
      '<div class="meta">wind ' + (o && o.obs_wind != null ? f(o.obs_wind) + (o.obs_gust != null ? '/' + f(o.obs_gust) : '') + ' km/h*' : f(w.wind) + (w.gust != null ? '/' + f(w.gust) : '') + ' km/h') + '<br>RH ' + f(w.rh) + '%  dew ' + f(w.td, 0) + '°' + (d.windchill != null ? '<br>chill ' + f(d.windchill, 1) + '°' : '') + (w.precip ? '<br>rain ' + f(w.precip, 1) + ' mm' : '') +
      '<br><button class="rf" id="wxre">refresh ' + esc(pr.hour.slice(11)) + '</button></div></div><div class="ground"></div>' + walkerHTML(w, d);
    var t = [];
    if (fc && fc.fc1_t != null && w.t != null) t.push('Forecast yesterday ' + f(fc.fc1_t, 1) + '° (now ' + sgn(w.t - fc.fc1_t) + ')');
    if (o && o.obs_t != null) {
      var dd = w.t != null ? o.obs_t - w.t : null;
      t.push(esc(o.obs_station) + ' ' + f(o.obs_t) + '°' + (o.obs_wind != null ? ', ' + f(o.obs_wind) + ' km/h' + (o.obs_wind_station ? ' (' + esc(o.obs_wind_station) + ')' : '') : '') + ', ' + o.obs_age_min + ' min ago' + (dd != null && Math.abs(dd) > 2 ? ' · model off ' + sgn(-dd) : ''));
    }
    if (o && o.obs_wind != null) t.push('* wind from station');
    sub.innerHTML = t.join('<br>');
    $('wxre').onclick = function () { refreshWx(true); };
    $('walker').onclick = function () { S.cfg.cast = castSet() === 'deity' ? 'beast' : 'deity'; saveCfg(); renderWx(); };
  }

  /* ---------- log creation and enrichment ---------- */
  var devTz = (function () { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; } catch (e) { return 'UTC'; } })();
  function actLabel(id) { var a = S.cfg.activities.filter(function (x) { return x.id === id; })[0]; return a ? a.label : ''; }
  function logFeel(v) {
    var now = new Date(), p = S.place || { name: 'Unknown', lat: 53.35, lon: -6.26, src: 'default' };
    var log = { id: uid(), ts: now.toISOString(), tz: devTz, local: L.localStamp(now.getTime(), devTz).replace('T', ' '), place: { name: p.name, lat: r3(p.lat), lon: r3(p.lon), saved: !!p.saved }, loc_source: p.src,
      act_id: S.cfg.act || null, act_label: S.cfg.act ? actLabel(S.cfg.act) : '', exposure: S.exposure, clothing: S.clothing, rain_gear: S.rain ? true : null, feel: v, expect: null, wx_status: 'pending', wx: null, der: null, fc: null, obs: null, om_source: null };
    S.logs.push(log); S.lastLog = log; S.dismissed = null; putLog(log);
    if (!S.persist && navigator.storage && navigator.storage.persist) { S.persist = 'asked'; navigator.storage.persist().then(function (g) { S.persist = g ? 'granted' : 'denied'; }).catch(function () { }); }
    S.exposure = null; S.clothing = null; S.rain = false; renderExpo(); renderFeel();
    enrich(log).then(function () { renderBanner(); });
    renderBanner();
  }
  function undo(id) {
    S.logs = S.logs.filter(function (l) { return l.id !== id; }); delLog(id);
    if (S.lastLog && S.lastLog.id === id) S.lastLog = null; renderFeel(); renderBanner(); toast('Undone');
  }
  function enrich(log) {
    var p = log.place, ts = Date.parse(log.ts), age = Date.now() - ts, old = age > 5 * 3600000, pd = old ? Math.min(92, Math.ceil(age / 86400000) + 1) : null;
    var omP = old ? getOM(p.lat, p.lon, pd) : cached('om', pk(p), 10 * 60000, function () { return getOM(p.lat, p.lon, null); });
    var prevP = (old ? getPrev(p.lat, p.lon, pd) : cached('prev', pk(p), 30 * 60000, function () { return getPrev(p.lat, p.lon, 1); })).catch(function () { return null; });
    var obsP = (old ? Promise.resolve(null) : getObs(p.lat, p.lon, ts)).catch(function () { return null; });
    return omP.then(function (j) {
      var pr = L.parseOM(j, ts, Date.now());
      if (pr.source == null || pr.w.t == null) throw new Error('no data for hour');
      return Promise.all([prevP, obsP]).then(function (r) {
        log.wx = pr.w; log.om_source = pr.source; log.tz = pr.tz; log.local = L.localStamp(ts, pr.tz).replace('T', ' ');
        log.der = L.derive(pr.w, p.lat, p.lon, ts); log.fc = L.parsePrev(r[0], ts); log.obs = r[1]; log.wx_status = 'ok';
      });
    }).catch(function () { log.wx_status = 'failed'; })
      .then(function () { if (S.logs.indexOf(log) >= 0) { putLog(log); renderHist(); } });
  }
  var backfilling = false;
  function backfill(manual) {
    if (backfilling || !navigator.onLine) return Promise.resolve(0);
    var todo = S.logs.filter(function (l) { return l.wx_status !== 'ok' && Date.now() - Date.parse(l.ts) > 20000 - (manual ? 20000 : 0); }).slice(0, 15), n = 0;
    if (!todo.length) return Promise.resolve(0);
    backfilling = true;
    return todo.reduce(function (pr, l) { return pr.then(function () { return enrich(l).then(function () { if (l.wx_status === 'ok') n++; }); }); }, Promise.resolve())
      .then(function () { backfilling = false; renderBanner(); renderData(); return n; }, function () { backfilling = false; return n; });
  }

  /* ---------- toast ---------- */
  var toastT = null;
  function toast(msg, undoFn) {
    var t = $('toast'); t.innerHTML = '<span>' + esc(msg) + '</span>' + (undoFn ? '<button id="undo">Undo</button>' : '');
    t.classList.add('show'); if (undoFn) $('undo').onclick = function () { undoFn(); };
    clearTimeout(toastT); toastT = setTimeout(function () { t.classList.remove('show'); }, undoFn ? 7000 : 2500);
  }

  /* ---------- Log view ---------- */
  function renderActs() {
    var h = ''; S.cfg.activities.forEach(function (a) {
      h += '<button data-id="' + esc(a.id) + '" class="' + (S.cfg.act === a.id ? 'on' : '') + '"><span class="art">' + (ART.has(a.id) ? ART.activity(a.id) : ART.generic()) + '</span><span>' + esc(a.label) + '</span>' + ART.corner(a.id, 2) + '</button>';
    });
    $('acts').innerHTML = h;
    Array.prototype.forEach.call($('acts').children, function (b) { b.onclick = function () { S.cfg.act = S.cfg.act === b.dataset.id ? null : b.dataset.id; saveCfg(); renderActs(); }; });
  }
  function renderExpo() {
    var h = ''; L.EXPOSURE.forEach(function (e) { h += '<button class="chip' + (S.exposure === e.ord ? ' on' : '') + '" data-o="' + e.ord + '">' + e.label + '</button>'; });
    $('expo').innerHTML = h;
    Array.prototype.forEach.call($('expo').children, function (b) { b.onclick = function () { var o = +b.dataset.o; S.exposure = S.exposure === o ? null : o; renderExpo(); }; });
    var c = ''; L.CLOTHING.forEach(function (e) { c += '<button class="chip' + (S.clothing === e.k ? ' on' : '') + '" data-c="' + e.k + '">' + e.label + '</button>'; });
    c += '<button class="chip' + (S.rain ? ' on' : '') + '" data-rain="1">Rain gear</button>';
    $('clo').innerHTML = c;
    Array.prototype.forEach.call($('clo').children, function (b) { b.onclick = function () { if (b.dataset.rain) S.rain = !S.rain; else S.clothing = S.clothing === b.dataset.c ? null : b.dataset.c; renderExpo(); }; });
  }
  function renderFeelBtns() {
    var h = ''; L.FEEL.forEach(function (x) { h += '<button data-v="' + x.v + '" aria-label="' + x.label + '"><b>' + (x.v > 0 ? '+' : '') + x.v + '</b><span>' + esc(x.label.replace('Slightly ', 'Sl. ')) + '</span></button>'; });
    $('feelbtns').innerHTML = h;
    Array.prototype.forEach.call($('feelbtns').children, function (b) { b.onclick = function () { b.classList.add('flash'); setTimeout(function () { b.classList.remove('flash'); }, 180); logFeel(+b.dataset.v); }; });
  }
  var feelT = null;
  function renderFeel() {
    var el = $('feelpanel'), l = S.lastLog; clearTimeout(feelT);
    if (!l || S.tab !== 'log' || S.dismissed === l.id || Date.now() - Date.parse(l.ts) > 120000) { el.hidden = true; return; }
    var h = '<div class="fh"><span><b>Logged: ' + esc(L.label(L.FEEL, l.feel)) + '</b>' + (l.act_label ? ' · ' + esc(l.act_label) : '') + '</span><span><button id="fundo">Undo</button><button id="fx" aria-label="Close">x</button></span></div>' +
      '<div class="t">' + (l.expect == null ? 'Optional: compared with what you expected?' : 'Saved: ' + esc(L.label(L.EXPECT, l.expect))) + '</div><div class="egrid">';
    L.EXPECT.forEach(function (x) { h += '<button class="eb' + (l.expect === x.v ? ' on' : '') + '" data-v="' + x.v + '"><b>' + ['--', '-', '=', '+', '++'][x.v + 2] + '</b>' + esc(x.short) + '</button>'; });
    el.innerHTML = h + '</div>'; el.hidden = false;
    Array.prototype.forEach.call(el.querySelectorAll('.eb'), function (b) { b.onclick = function () { l.expect = l.expect === +b.dataset.v ? null : +b.dataset.v; putLog(l); renderFeel(); renderHist(); }; });
    $('fundo').onclick = function () { undo(l.id); }; $('fx').onclick = function () { S.dismissed = l.id; renderFeel(); };
    feelT = setTimeout(renderFeel, Math.max(500, 120000 - (Date.now() - Date.parse(l.ts)) + 200));
  }
  function renderBanner() {
    var el = $('banner'), c = S.cfg, n = S.logs.length, since = n - (c.logsAtBackup || 0), days = c.lastBackup ? (Date.now() - c.lastBackup) / 86400000 : null, msg = '';
    var failed = S.logs.filter(function (l) { return l.wx_status === 'failed'; }).length;
    if (S.memOnly) msg = 'Storage is unavailable in this browser mode, so logs will be lost when the app closes.';
    else if (n >= 20 && (days == null || days > 14 || since >= 50)) msg = days == null ? 'You have ' + n + ' logs and no backup yet. iOS can clear web storage.' : 'Last backup was ' + (days < 1 ? 'earlier today' : Math.round(days) + ' days ago') + ' (' + since + ' new logs).';
    var h = '';
    if (msg) h += '<div class="banner">' + esc(msg) + '<br><button id="bn-exp">Export now</button><button id="bn-x">Later</button></div>';
    if (failed && navigator.onLine) h += '<div class="banner">' + failed + ' log' + (failed > 1 ? 's' : '') + ' missing weather data. <button id="bn-fill">Fill in now</button></div>';
    el.innerHTML = h;
    if ($('bn-exp')) $('bn-exp').onclick = function () { showTab('set'); };
    if ($('bn-x')) $('bn-x').onclick = function () { c.lastBackup = Date.now() - 7 * 86400000; c.logsAtBackup = n; saveCfg(); renderBanner(); };
    if ($('bn-fill')) $('bn-fill').onclick = function () { backfill(true).then(function (k) { toast('Filled ' + k + ' log' + (k === 1 ? '' : 's')); }); };
  }

  /* ---------- History ---------- */
  var histN = 60;
  function fmtLocal(s) { var d = new Date(Date.parse(s.replace(' ', 'T') + ':00Z')); return d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }) + ', ' + s.slice(11, 16); }
  function renderHist() {
    var el = $('hist'), logs = S.logs.slice().sort(function (a, b) { return a.ts < b.ts ? 1 : -1; });
    if (!logs.length) { el.innerHTML = '<p class="muted">No logs yet. Tap a button on the Log tab.</p>'; return; }
    var h = '<p class="muted small">' + logs.length + ' logs. Tap one for details.</p>';
    logs.slice(0, histN).forEach(function (l) {
      var w = l.wx || {}, open = l.id === S.open;
      h += '<div class="hi" data-id="' + l.id + '"><div class="h1"><span>' + esc(fmtLocal(l.local)) + '</span><span class="pill" style="background:' + (l.feel != null ? FEEL_COLOR[l.feel] : VOTE_COLOR[l.expect]) + '">' + esc(l.feel != null ? L.label(L.FEEL, l.feel) : L.label(L.EXPECT, l.expect, 'short')) + '</span></div>' +
        '<div class="h2">' + esc(l.act_label || 'No activity') + (l.expect != null ? ' · ' + esc(L.label(L.EXPECT, l.expect).toLowerCase()) : '') + '</div>' +
        '<div class="h3">' + (l.wx_status === 'ok' ? f(w.t, 1) + '° (feels ' + f(w.at, 1) + '°) · wind ' + f(w.wind) + ' km/h · RH ' + f(w.rh) + '%' : l.wx_status === 'pending' ? 'Fetching weather…' : 'Weather missing, will retry') + '</div>';
      if (open) {
        h += '<div class="hd"><div class="kv">';
        var kv = []; function add(k, v, u) { if (v != null && v !== '') kv.push('<div><span>' + k + '</span> ' + esc(typeof v === 'number' ? v : v) + (u || '') + '</div>'); }
        var d = l.der || {}, fc = l.fc || {}, o = l.obs || {};
        add('Air', w.t, '°'); add('Feels-like', w.at, '°'); add('Dew point', w.td, '°'); add('Humidity', w.rh, '%'); add('Wind', w.wind, ' km/h'); add('Gust', w.gust, ' km/h'); add('Wind dir', w.wdir, '°');
        add('Wind chill', d.windchill, '°'); add('Humidex', d.humidex, ''); add('Wet-bulb', d.wetbulb, '°'); add('Dew-pt depr.', d.dpd, '°'); add('Abs. humidity', d.abs_hum, ' g/m³'); add('Pressure', w.pmsl, ' hPa'); add('P change 3h', d.p_trend3, ' hPa');
        add('Temp change 3h', d.t_trend3, '°'); add('Cloud', w.cloud, '%'); add('Solar', w.sw, ' W/m²'); add('UV', w.uv, ''); add('Sun elev.', d.sun_el, '°'); add('Rain', w.precip, ' mm'); add('Visibility', w.vis, ' m');
        add('Fcst (−1 d) air', fc.fc1_t, '°'); add('Fcst (−1 d) feels', fc.fc1_at, '°'); add('Station', o.obs_station); add('Station air', o.obs_t, '°'); add('Station wind', o.obs_wind, ' km/h');
        add('Source', l.om_source); add('Time out', l.exposure == null ? null : L.EXPOSURE[l.exposure].label); add('Clothing', l.clothing); add('Rain gear', l.rain_gear ? 'yes' : null); add('Place', l.place && l.place.name);
        h += kv.join('') + '</div><div class="fbtns" style="margin-top:8px;display:flex;gap:6px;flex-wrap:wrap"><span class="muted small" style="width:100%">Absolute feel:</span>';
        L.FEEL.forEach(function (x) { h += '<button class="chip' + (l.feel === x.v ? ' on' : '') + '" style="padding:6px 10px;min-height:34px;font-size:13px" data-feel="' + x.v + '">' + esc(x.label) + '</button>'; });
        h += '</div><button class="btn danger" style="margin-top:10px;width:100%" data-del="1">Delete this log</button></div>';
      }
      h += '</div>';
    });
    if (logs.length > histN) h += '<button class="btn ghost" id="more" style="width:100%">Show more</button>';
    el.innerHTML = h;
    Array.prototype.forEach.call(el.querySelectorAll('.hi'), function (c) {
      c.onclick = function (e) {
        var id = c.dataset.id, l = S.logs.filter(function (x) { return x.id === id; })[0];
        if (e.target.dataset.del) { if (confirm('Delete this log?')) { undoQuiet(id); } return; }
        if (e.target.dataset.feel !== undefined) { l.feel = l.feel === +e.target.dataset.feel ? null : +e.target.dataset.feel; putLog(l); renderHist(); return; }
        S.open = S.open === id ? null : id; renderHist();
      };
    });
    if ($('more')) $('more').onclick = function () { histN += 60; renderHist(); };
  }
  function undoQuiet(id) { S.logs = S.logs.filter(function (l) { return l.id !== id; }); delLog(id); if (S.lastLog && S.lastLog.id === id) S.lastLog = null; S.open = null; renderHist(); renderFeel(); }

  /* ---------- Insights ---------- */
  function g(l, grp, k) { var o = l[grp]; return o && o[k] != null && isFinite(o[k]) ? o[k] : null; }
  function P(key, label, unit, get, per) { return { key: key, label: label, unit: unit, get: get, per: per || 1 }; }
  var PARAMS = [
    P('at', 'Feels-like (API)', '°C', function (l) { return g(l, 'wx', 'at'); }, 1),
    P('t', 'Air temperature', '°C', function (l) { return g(l, 'wx', 't'); }, 1),
    P('windchill', 'Wind chill (≤10°C only)', '°C', function (l) { return g(l, 'der', 'windchill'); }, 1),
    P('humidex', 'Humidex', '', function (l) { return g(l, 'der', 'humidex'); }, 1),
    P('wetbulb', 'Wet-bulb temperature', '°C', function (l) { return g(l, 'der', 'wetbulb'); }, 1),
    P('td', 'Dew point', '°C', function (l) { return g(l, 'wx', 'td'); }, 1),
    P('dpd', 'Dew-point depression', '°C', function (l) { return g(l, 'der', 'dpd'); }, 1),
    P('rh', 'Relative humidity', '%', function (l) { return g(l, 'wx', 'rh'); }, 10),
    P('abs_hum', 'Absolute humidity', 'g/m³', function (l) { return g(l, 'der', 'abs_hum'); }, 1),
    P('wind', 'Wind speed', 'km/h', function (l) { return g(l, 'wx', 'wind'); }, 10),
    P('gust', 'Wind gust', 'km/h', function (l) { return g(l, 'wx', 'gust'); }, 10),
    P('sw', 'Solar radiation', 'W/m²', function (l) { return g(l, 'wx', 'sw'); }, 100),
    P('cloud', 'Cloud cover', '%', function (l) { return g(l, 'wx', 'cloud'); }, 10),
    P('uv', 'UV index', '', function (l) { return g(l, 'wx', 'uv'); }, 1),
    P('sun_el', 'Sun elevation', '°', function (l) { return g(l, 'der', 'sun_el'); }, 10),
    P('precip', 'Precipitation', 'mm/h', function (l) { return g(l, 'wx', 'precip'); }, 1),
    P('pmsl', 'Pressure', 'hPa', function (l) { return g(l, 'wx', 'pmsl'); }, 10),
    P('p_trend3', 'Pressure change, 3 h', 'hPa', function (l) { return g(l, 'der', 'p_trend3'); }, 1),
    P('t_trend3', 'Temperature change, 3 h', '°C', function (l) { return g(l, 'der', 't_trend3'); }, 1),
    P('at_minus_t', 'Feels-like minus air temp', '°C', function (l) { return g(l, 'der', 'at_minus_t'); }, 1),
    P('fc_diff', 'Feels-like minus yesterday’s forecast', '°C', function (l) { var a = g(l, 'wx', 'at'), b = g(l, 'fc', 'fc1_at'); if (a != null && b != null) return a - b; a = g(l, 'wx', 't'); b = g(l, 'fc', 'fc1_t'); return a != null && b != null ? a - b : null; }, 1),
    P('obs_diff', 'Station minus model air temp', '°C', function (l) { var a = g(l, 'obs', 'obs_t'), b = g(l, 'wx', 't'); return a != null && b != null ? a - b : null; }, 1),
    P('exp', 'Time outside (0–2)', '', function (l) { return l.exposure; }, 1),
    P('clo', 'Clothing (-1 lighter … +1 heavier)', '', function (l) { var c = L.CLOTHING.filter(function (x) { return x.k === l.clothing; })[0]; return c ? c.ord : 0; }, 1),
    P('rain_gear', 'Rain gear on', '', function (l) { return l.rain_gear ? 1 : 0; }, 1)
  ];
  var MODEL_KEYS = ['at', 'wind', 'rh', 'sw', 'precip', 't_trend3', 'fc_diff', 'exp', 'clo', 'rain_gear'];
  function outcomeFn() { return S.outcome === 'expect' ? function (l) { return l.expect; } : function (l) { return l.feel; }; }
  function outLabel() { return S.outcome === 'expect' ? 'expected-vs-actual vote (−2…+2)' : 'absolute feel (−3…+3)'; }
  function corrRows(logs) {
    var out = outcomeFn(), rows = [];
    PARAMS.forEach(function (p) {
      var x = [], y = [], d = [];
      logs.forEach(function (l) { var a = p.get(l), b = out(l); if (a != null && b != null && l.wx_status === 'ok') { x.push(a); y.push(b); d.push(L.DAY(l)); } });
      if (x.length < 15 || L.sd(x) < 1e-9) return;
      var r = L.spearman(x, y), ci = L.spearmanCI(x, y, d, 200, 5);
      rows.push({ p: p, n: x.length, r: r, lo: ci[0], hi: ci[1], sig: isFinite(ci[0]) && (ci[0] > 0 || ci[1] < 0) });
    });
    return rows.sort(function (a, b) { return Math.abs(b.r) - Math.abs(a.r); });
  }
  function scatterSVG(logs, p) {
    var out = outcomeFn(), pts = [];
    logs.forEach(function (l) { var a = p.get(l), b = out(l); if (a != null && b != null && l.wx_status === 'ok') pts.push([a, b, l.id]); });
    if (pts.length < 5) return '<p class="muted small">Not enough points for this variable yet.</p>';
    var W = 340, H = 200, m = { l: 30, r: 8, t: 8, b: 26 }, xs = pts.map(function (q) { return q[0]; }), x0 = Math.min.apply(null, xs), x1 = Math.max.apply(null, xs); if (x1 - x0 < 1e-9) { x1 = x0 + 1; }
    var yr = S.outcome === 'expect' ? 2 : 3, X = function (v) { return m.l + (v - x0) / (x1 - x0) * (W - m.l - m.r); }, Y = function (v) { return m.t + (yr - v) / (2 * yr) * (H - m.t - m.b); };
    var s = '<svg viewBox="0 0 ' + W + ' ' + H + '" width="100%" role="img" aria-label="Scatter of ' + esc(outLabel()) + ' against ' + esc(p.label) + '">';
    for (var v = -yr; v <= yr; v++) s += '<line class="axis" x1="' + m.l + '" x2="' + (W - m.r) + '" y1="' + Y(v) + '" y2="' + Y(v) + '"/><text x="' + (m.l - 6) + '" y="' + (Y(v) + 3) + '" text-anchor="end">' + (v > 0 ? '+' : '') + v + '</text>';
    for (var k = 0; k <= 4; k++) { var xv = x0 + (x1 - x0) * k / 4; s += '<text x="' + X(xv) + '" y="' + (H - 8) + '" text-anchor="middle">' + (Math.abs(xv) >= 100 ? xv.toFixed(0) : xv.toFixed(1)) + '</text>'; }
    pts.forEach(function (q) { var j = ((parseInt(q[2].slice(-3), 36) % 100) / 100 - .5) * .36; s += '<circle cx="' + X(q[0]).toFixed(1) + '" cy="' + Y(q[1] + j).toFixed(1) + '" r="4" fill="var(--dot)" fill-opacity=".75" stroke="var(--sf)" stroke-width="1.5"/>'; });
    return s + '</svg><div class="muted small">x: ' + esc(p.label) + (p.unit ? ' (' + esc(p.unit) + ')' : '') + ' · y: ' + esc(outLabel()) + ' (vertical jitter added so dots don’t overlap)</div>';
  }
  function pairSVG(pairs, unit) {
    var W = 340, H = 220, m = { l: 34, r: 10, t: 8, b: 28 }, all = [], i;
    pairs.forEach(function (q) { all.push(q[0], q[1]); });
    var lo = Math.floor(Math.min.apply(null, all)), hi = Math.ceil(Math.max.apply(null, all)); if (hi - lo < 2) hi = lo + 2;
    var X = function (v) { return m.l + (v - lo) / (hi - lo) * (W - m.l - m.r); }, Y = function (v) { return H - m.b - (v - lo) / (hi - lo) * (H - m.t - m.b); };
    var s = '<svg viewBox="0 0 ' + W + ' ' + H + '" width="100%" role="img" aria-label="Station against model ' + unit + '">';
    for (i = 0; i <= 4; i++) { var v = lo + (hi - lo) * i / 4; s += '<line class="axis" x1="' + m.l + '" x2="' + (W - m.r) + '" y1="' + Y(v).toFixed(1) + '" y2="' + Y(v).toFixed(1) + '"/><text x="' + (m.l - 6) + '" y="' + (Y(v) + 3).toFixed(1) + '" text-anchor="end">' + v.toFixed(0) + '</text><text x="' + X(v).toFixed(1) + '" y="' + (H - 10) + '" text-anchor="middle">' + v.toFixed(0) + '</text>'; }
    s += '<line x1="' + X(lo) + '" y1="' + Y(lo) + '" x2="' + X(hi) + '" y2="' + Y(hi) + '" stroke="var(--dot)" stroke-dasharray="4 3" stroke-width="1.5"/>';
    pairs.forEach(function (q) { s += '<circle cx="' + X(q[0]).toFixed(1) + '" cy="' + Y(q[1]).toFixed(1) + '" r="4" fill="var(--dot)" fill-opacity=".7" stroke="var(--sf)" stroke-width="1.5"/>'; });
    return s + '</svg>';
  }
  function vsStationHTML(all) {
    var h = '<div class="card"><h3>Model vs station</h3>', T = [], Wd = [];
    all.forEach(function (l) {
      var o = l.obs, w = l.wx; if (!o || !w) return;
      if (o.obs_t != null && w.t != null) T.push([w.t, o.obs_t]);
      if (o.obs_wind != null && w.wind != null) Wd.push([w.wind, o.obs_wind]);
    });
    function line(a, name, unit) {
      if (a.length < 5) return '<p class="muted small">' + name + ': ' + a.length + ' paired logs so far (needs 5).</p>';
      var d = a.map(function (q) { return q[1] - q[0]; }), mae = L.mean(d.map(Math.abs));
      return '<p class="small"><b>' + name + '</b> · ' + a.length + ' logs · station minus model: mean ' + sgn(L.mean(d), 1) + ' ' + unit + ', typical error ' + mae.toFixed(1) + ' ' + unit + '</p>' + pairSVG(a, unit) +
        '<div class="muted small">x: Open-Meteo model, y: Met Éireann station. Dashed line = perfect agreement.</div>';
    }
    h += line(T, 'Air temperature', '°C') + line(Wd, 'Wind', 'km/h');
    return h + '<div class="muted small">Station temperature is whole degrees, so about ±0.5° of the gap is rounding. The station may be several km away (see the Station column in the export). Wind is only plotted when a station reported it; it may come from a different station than the temperature.</div></div>';
  }
  function renderIns() {
    var el = $('ins'), all = S.logs.filter(function (l) { return l.wx_status === 'ok'; }), out = outcomeFn(), logs = all.filter(function (l) { return out(l) != null; });
    var nE = all.length, nF = all.filter(function (l) { return l.feel != null; }).length, nX = all.filter(function (l) { return l.expect != null; }).length;
    var h = '<div class="seg"><button data-o="feel" class="' + (S.outcome === 'feel' ? 'on' : '') + '">Absolute feel</button><button data-o="expect" class="' + (S.outcome === 'expect' ? 'on' : '') + '">Vs expected</button></div>';
    h += '<p class="muted small">' + S.logs.length + ' logs, ' + nE + ' with weather, ' + nF + ' with absolute feel, ' + nX + ' with vs-expected.</p>';
    if (logs.length < 15) {
      h += '<div class="card"><h3>Not enough data yet</h3><p class="muted">Patterns need at least 15 logged moments with weather for this outcome. Keep tapping; the first look unlocks at 15 and the full model at 50.</p><div class="bar"><i style="width:' + Math.min(100, logs.length / 15 * 100) + '%"></i></div><div class="small muted">' + logs.length + ' / 15</div></div>';
      el.innerHTML = h; bindSeg(); return;
    }
    // per activity
    var by = {}; logs.forEach(function (l) { var k = l.act_label || 'No activity'; (by[k] = by[k] || []).push(out(l)); });
    h += '<div class="card"><h3>By activity</h3><table class="tbl"><tr><th>Activity</th><th class="n">n</th><th class="n">Mean</th></tr>';
    Object.keys(by).sort().forEach(function (k) { h += '<tr><td>' + esc(k) + '</td><td class="n">' + by[k].length + '</td><td class="n">' + sgn(L.mean(by[k]), 2) + '</td></tr>'; });
    h += '</table><div class="muted small">Mean of the vote: below 0 = colder than expected / cool, above 0 = warmer / warm. Small groups are noisy.</div></div>';
    // correlations
    var rows = corrRows(logs), days = {}; logs.forEach(function (l) { days[L.DAY(l)] = 1; });
    h += '<div class="card"><h3>Which conditions track your votes?</h3><table class="tbl"><tr><th>Variable</th><th class="n">ρ</th><th class="n">95% range</th><th class="n">n</th></tr>';
    rows.forEach(function (r) { h += '<tr' + (r.sig ? ' class="sig"' : '') + '><td>' + (r.sig ? '● ' : '') + esc(r.p.label) + '</td><td class="n">' + sgn(r.r, 2) + '</td><td class="n">' + sgn(r.lo, 2) + ' to ' + sgn(r.hi, 2) + '</td><td class="n">' + r.n + '</td></tr>'; });
    h += '</table><div class="muted small">ρ = Spearman rank correlation with your ' + esc(outLabel()) + ', across ' + Object.keys(days).length + ' different days. Range = bootstrap that resamples whole days, because logs on one day are not independent. ● = range excludes 0. About 20 variables are tested here, so one or two can look “significant” by chance alone: treat ● as a lead, not a finding. Many variables also move together (feels-like, air temp, dew point), so a high ρ does not mean that variable is the cause.' +
      (S.outcome === 'expect' ? ' Expectation votes also reflect what you expected, which depends on the season and the forecast you saw, so absolute feel is the cleaner signal.' : '') + '</div></div>';
    var opts = PARAMS.map(function (p) { return '<option value="' + p.key + '"' + (p.key === S.param ? ' selected' : '') + '>' + esc(p.label) + '</option>'; }).join('');
    h += '<div class="card"><h3>Scatter</h3><select id="parsel">' + opts + '</select>' + scatterSVG(logs, PARAMS.filter(function (p) { return p.key === S.param; })[0]) + '</div>';
    h += vsStationHTML(all);
    // model
    h += '<div class="card" id="modelcard"><h3>Full model</h3>';
    if (logs.length < 50) h += '<p class="muted">Unlocks at 50 logs with this outcome.</p><div class="bar"><i style="width:' + logs.length / 50 * 100 + '%"></i></div><div class="small muted">' + logs.length + ' / 50</div>';
    else h += '<p class="muted small">Fits a ridge-regularised ordinal (proportional-odds) model of your votes on several conditions together, checks it on days it has not seen, and compares it with feels-like alone.</p><button class="btn" id="fit">Fit model</button><div id="fitout"></div>';
    el.innerHTML = h + '</div>'; bindSeg();
    if ($('parsel')) $('parsel').onchange = function () { S.param = this.value; renderIns(); };
    if ($('fit')) $('fit').onclick = runModel;
  }
  function bindSeg() { Array.prototype.forEach.call($('ins').querySelectorAll('.seg button'), function (b) { b.onclick = function () { S.outcome = b.dataset.o; renderIns(); }; }); }
  function runModel() {
    var out = $('fitout'); out.innerHTML = '<p class="muted">Fitting…</p>'; $('fit').disabled = true;
    setTimeout(function () {
      var specs = PARAMS.filter(function (p) { return MODEL_KEYS.indexOf(p.key) >= 0; }), logs = S.logs.filter(function (l) { return l.wx_status === 'ok'; });
      var rep = L.ordinalReport(logs, specs, outcomeFn(), 'at', { B: 200, lambda: 1, min: 40 });
      $('fit').disabled = false;
      if (!rep.ok) { out.innerHTML = '<p class="muted">' + esc(rep.reason || 'Not enough complete rows (' + rep.n + ') for the chosen variables.') + '</p>'; return; }
      var h = '<p class="small muted">Used ' + rep.n + ' logs and ' + rep.cols.length + ' variables.' + (rep.skipped.length ? ' Left out for sparse data: ' + esc(rep.skipped.join(', ')) + '.' : '') + '</p>';
      h += '<table class="tbl"><tr><th>Per</th><th class="n">Odds of a warmer vote</th></tr>';
      rep.cols.forEach(function (c, i) {
        var b = rep.fit.beta[i] * c.per / c.sd, lo = rep.boot[i][0] * c.per / c.sd, hi = rep.boot[i][1] * c.per / c.sd, ex = isFinite(lo) && (lo > 0 || hi < 0);
        h += '<tr' + (ex ? ' class="sig"' : '') + '><td>' + (ex ? '● ' : '') + '+' + c.per + ' ' + esc(c.unit) + ' ' + esc(c.label) + '</td><td class="n">×' + Math.exp(b).toFixed(2) + ' <span class="muted small">(' + Math.exp(lo).toFixed(2) + '–' + Math.exp(hi).toFixed(2) + ')</span></td></tr>';
      });
      h += '</table><div class="muted small">Other variables held equal. Ranges are 90% bootstrap intervals over days (' + rep.bootN + ' resamples). ● = excludes ×1.00 (no effect).</div>';
      if (rep.cv) {
        var gain = rep.cv.baseline == null ? null : rep.cv.baseline - rep.cv.full, skill = 1 - rep.cv.full / rep.cv.nullModel;
        h += '<h3 style="margin-top:12px">Does it predict new days?</h3><p class="small">Held-out log-loss (lower is better): all variables ' + rep.cv.full.toFixed(3) + ', feels-like alone ' + f(rep.cv.baseline, 3) + ', no information ' + rep.cv.nullModel.toFixed(3) + '. ';
        if (gain != null) h += gain > 0.02 ? 'The extra variables help beyond feels-like alone.' : 'The extra variables do <b>not</b> clearly beat feels-like alone yet, so don’t read much into the individual effects above.';
        h += ' Feels-like alone explains about ' + Math.round((1 - (rep.cv.baseline == null ? rep.cv.full : rep.cv.baseline) / rep.cv.nullModel) * 100) + '% of the uncertainty versus guessing.</p>';
      }
      if (rep.neutral != null && S.outcome === 'feel') h += '<h3 style="margin-top:12px">Your neutral point</h3><p>Predicted neutral (0) at feels-like ≈ <b>' + rep.neutral.toFixed(1) + '°C</b>, other conditions at their average in your logs.</p>';
      if (rep.neutral != null && S.outcome === 'expect') h += '<p class="small muted">Feels-like where votes average “as expected”: ≈ ' + rep.neutral.toFixed(1) + '°C. This mostly reflects what you expect for the season, not body comfort.</p>';
      h += '<p class="small muted">Limits: logs are your subjective choices at moments you chose to log; model data is not a sensor at your exact spot; clothing and activity are not in the model. Treat results as hypotheses.</p>';
      out.innerHTML = h;
    }, 40);
  }

  /* ---------- Settings ---------- */
  function renderLoc() {
    var c = S.cfg, p = S.place;
    $('locinfo').textContent = c.manual ? 'Pinned: ' + c.manual.name : p ? (p.src === 'gps' ? 'Using GPS' : p.src === 'last-gps' ? 'GPS unavailable, using last known position' : 'Using default (Dublin). Allow location access or pin a city.') : 'Locating…';
  }
  function renderActEdit() {
    var h = ''; S.cfg.activities.forEach(function (a, i) {
      h += '<div class="ae" data-i="' + i + '"><button data-up="1" aria-label="Move up">↑</button><button data-dn="1" aria-label="Move down">↓</button><input type="text" value="' + esc(a.label) + '" maxlength="40"><button data-rm="1" aria-label="Remove">✕</button></div>';
    });
    var el = $('actedit'); el.innerHTML = h;
    Array.prototype.forEach.call(el.querySelectorAll('.ae'), function (row) {
      var i = +row.dataset.i, a = S.cfg.activities;
      row.querySelector('input').onchange = function () { var v = this.value.trim(); if (v) { a[i].label = v; saveCfg(); renderActs(); } else this.value = a[i].label; };
      row.querySelector('[data-up]').onclick = function () { if (i > 0) { var t = a[i]; a[i] = a[i - 1]; a[i - 1] = t; saveCfg(); renderActEdit(); renderActs(); } };
      row.querySelector('[data-dn]').onclick = function () { if (i < a.length - 1) { var t = a[i]; a[i] = a[i + 1]; a[i + 1] = t; saveCfg(); renderActEdit(); renderActs(); } };
      row.querySelector('[data-rm]').onclick = function () { if (confirm('Remove “' + a[i].label + '”? Past logs keep it.')) { if (S.cfg.act === a[i].id) S.cfg.act = null; a.splice(i, 1); saveCfg(); renderActEdit(); renderActs(); } };
    });
  }
  function renderData() {
    var n = S.logs.length, c = S.cfg;
    $('datainfo').textContent = n + ' logs on this phone. Last backup: ' + (c.lastBackup ? new Date(c.lastBackup).toLocaleDateString('en-GB') : 'never') + '. Persistent storage: ' + (S.persist === 'granted' ? 'yes' : S.persist === 'denied' ? 'not granted' : 'not requested yet') + '.';
  }
  function renderObsInfo() {
    var el = $('obsinfo'); if (!el) return;
    el.textContent = OBSST.ok == null ? 'Met Éireann: not tried yet.' : OBSST.ok ? 'Met Éireann: OK' + (HDR.obs ? ' (' + HDR.obs.obs_station + (HDR.obs.obs_wind_station ? ', wind from ' + HDR.obs.obs_wind_station : HDR.obs.obs_wind == null ? ', no wind reported' : '') + ', ' + HDR.obs.obs_age_min + ' min old)' : '') + '.' : 'Met Éireann failed: ' + OBSST.msg + '.';
  }
  function markBackup() { S.cfg.lastBackup = Date.now(); S.cfg.logsAtBackup = S.logs.length; saveCfg(); renderData(); renderBanner(); }
  function showModal(title, text) { $('mtitle').textContent = title; $('mtext').value = text; $('modal').hidden = false; $('mtext').focus(); $('mtext').select(); }
  function copyText(t) { return (navigator.clipboard && navigator.clipboard.writeText ? navigator.clipboard.writeText(t) : Promise.reject()).then(function () { return true; }, function () { return false; }); }
  function stamp() { return new Date().toISOString().slice(0, 10); }
  function shareFiles(list) {
    var files; try { files = list.map(function (x) { return new File([x.text], x.name, { type: x.type }); }); } catch (e) { return Promise.resolve(false); }
    function go(fs) { return navigator.share({ files: fs, title: fs[0].name }).then(function () { return true; }, function (e) { return e && e.name === 'AbortError' ? 'abort' : false; }); }
    if (navigator.canShare && navigator.canShare({ files: files })) return go(files);
    if (files.length > 1 && navigator.canShare && navigator.canShare({ files: [files[0]] })) return go([files[0]]);
    return Promise.resolve(false);
  }
  function backupJSON() { var cfg = JSON.parse(JSON.stringify(S.cfg)); delete cfg.lastGps; return JSON.stringify({ app: 'felt', version: 2, exported: new Date().toISOString(), cfg: cfg, logs: S.logs }); }
  function doExport(list, fallbackTitle, fallbackText) {
    if (!S.logs.length) return toast('Nothing to export yet');
    shareFiles(list).then(function (r) { if (r === true) { markBackup(); toast('Exported'); } else if (r !== 'abort') { showModal(fallbackTitle, fallbackText); markBackup(); } });
  }
  function renderPlaces() {
    var pl = S.cfg.places || [], h = '';
    pl.forEach(function (p, i) { h += '<div class="pl"><span>' + esc(p.name) + '</span><button data-i="' + i + '">Remove</button></div>'; });
    $('placelist').innerHTML = h;
    Array.prototype.forEach.call($('placelist').querySelectorAll('button'), function (b) { b.onclick = function () { var p = pl[+b.dataset.i]; if (confirm('Remove “' + p.name + '”? Past logs keep the name.')) { pl.splice(+b.dataset.i, 1); saveCfg(); placeAt = 0; updatePlace(); renderPlaces(); } }; });
    var pi = S.place; $('placeinfo').textContent = pi && pi.saved ? 'You are at: ' + pi.name : pi && pi.src === 'gps' ? 'Not at a saved place right now.' : 'Location not available (allow location access to use saved places).';
  }
  function bindSettings() {
    $('citygo').onclick = function () {
      var q = $('cityq').value.trim(); if (!q) return; $('cityres').innerHTML = '<div class="res muted">Searching…</div>';
      fetchJSON('https://geocoding-api.open-meteo.com/v1/search?count=6&language=en&name=' + encodeURIComponent(q), 8000).then(function (j) {
        var r = j.results || []; if (!r.length) { $('cityres').innerHTML = '<div class="res muted">No matches.</div>'; return; }
        $('cityres').innerHTML = r.map(function (x, i) { return '<div class="res" data-i="' + i + '"><b>' + esc(x.name) + '</b> <span class="muted">' + esc([x.admin1, x.country].filter(Boolean).join(', ')) + '</span></div>'; }).join('');
        Array.prototype.forEach.call($('cityres').children, function (d) { d.onclick = function () { var x = r[+d.dataset.i]; S.cfg.manual = { name: x.name + (x.country_code ? ', ' + x.country_code : ''), lat: r3(x.latitude), lon: r3(x.longitude) }; saveCfg(); $('cityres').innerHTML = ''; HDR.at = 0; HDR.om = null; refreshWx(true); toast('Pinned ' + x.name); }; });
      }).catch(function () { $('cityres').innerHTML = '<div class="res muted">Search failed (offline?).</div>'; });
    };
    $('usegps').onclick = function () { delete S.cfg.manual; saveCfg(); HDR.at = 0; HDR.om = null; refreshWx(true); };
    $('addact').onclick = function () { var v = $('newact').value.trim(); if (!v) return; S.cfg.activities.push({ id: 'a' + uid(), label: v }); $('newact').value = ''; saveCfg(); renderActEdit(); renderActs(); };
    $('bk-all').onclick = function () { if (!S.logs.length) return toast('Nothing to back up yet'); var js = backupJSON(); doExport([{ name: 'felt-backup-' + stamp() + '.json', text: js, type: 'application/json' }, { name: 'felt-data-' + stamp() + '.csv', text: L.logsToCSV(S.logs), type: 'text/csv' }], 'Backup JSON (copy and save this)', js); };
    $('exp-ai').onclick = function () { var t = L.aiExport(S.logs); doExport([{ name: 'felt-ai-' + stamp() + '.txt', text: t, type: 'text/plain' }], 'AI export (copy this)', t); };
    $('exp-ai-copy').onclick = function () { if (!S.logs.length) return toast('Nothing to export yet'); var t = L.aiExport(S.logs); copyText(t).then(function (ok) { if (ok) toast('Copied. Paste it into your AI chat.'); else showModal('AI export (copy this)', t); }); };
    $('exp-csv').onclick = function () { var c = L.logsToCSV(S.logs); doExport([{ name: 'felt-data-' + stamp() + '.csv', text: c, type: 'text/csv' }], 'CSV (copy this)', c); };
    $('exp-copy').onclick = function () { if (!S.logs.length) return toast('Nothing to export yet'); var c = L.logsToCSV(S.logs); copyText(c).then(function (ok) { if (ok) toast('CSV copied'); else showModal('CSV (copy this)', c); }); };
    $('saveplace').onclick = function () {
      var name = $('pname').value.trim(); if (!name) return toast('Give this spot a name first');
      geo().then(function (g) {
        if (!g) return toast('Location unavailable. Allow location access.');
        var pl = S.cfg.places = (S.cfg.places || []).filter(function (p) { return p.name.toLowerCase() !== name.toLowerCase(); });
        pl.push({ id: 'p' + uid(), name: name, lat: Math.round(g.lat * 1e5) / 1e5, lon: Math.round(g.lon * 1e5) / 1e5 }); saveCfg(); $('pname').value = '';
        placeAt = 0; updatePlace().then(renderPlaces); toast('Saved “' + name + '” here');
      });
    };
    Array.prototype.forEach.call($('placechips').children, function (b) { b.onclick = function () { $('pname').value = b.dataset.n; }; });
    $('restore').onchange = function () {
      var file = this.files && this.files[0]; if (!file) return; var rd = new FileReader();
      rd.onload = function () {
        try {
          var j = JSON.parse(rd.result); if (j.app !== 'felt' || !Array.isArray(j.logs)) throw new Error('bad');
          var have = {}; S.logs.forEach(function (l) { have[l.id] = 1; }); var add = j.logs.filter(function (l) { return l && l.id && !have[l.id]; });
          add.forEach(function (l) { S.logs.push(l); putLog(l); });
          if (j.cfg && Array.isArray(j.cfg.places)) { var have2 = {}; (S.cfg.places = S.cfg.places || []).forEach(function (p) { have2[p.name.toLowerCase()] = 1; }); j.cfg.places.forEach(function (p) { if (p && p.name && !have2[p.name.toLowerCase()]) S.cfg.places.push(p); }); saveCfg(); renderPlaces(); }
          if (j.cfg && j.cfg.activities && confirm('Also restore your activity list from the backup?')) { S.cfg.activities = j.cfg.activities; saveCfg(); renderActEdit(); renderActs(); }
          renderHist(); renderData(); toast('Restored ' + add.length + ' new logs');
        } catch (e) { toast('That file is not a Felt backup'); }
      };
      rd.readAsText(file); this.value = '';
    };
    $('retry').onclick = function () { backfill(true).then(function (k) { toast(k ? 'Filled ' + k + ' logs' : 'Nothing to fill, or still offline'); }); };
    $('obstest').onclick = function () {
      var p = S.place; if (!p) { toast('No location yet'); return; }
      C.obs = null; $('obsinfo').textContent = 'Testing…';
      getObs(p.lat, p.lon, Date.now()).catch(function () { return null; }).then(function (o) { HDR.obs = o || HDR.obs; renderObsInfo(); renderWx(); });
    };
    $('wipe').onclick = function () { if (confirm('Delete ALL logs on this phone? Export first if you want to keep them.') && confirm('Really delete everything?')) { S.logs = []; S.lastLog = null; clearLogs(); renderHist(); renderFeel(); renderData(); renderBanner(); toast('All logs deleted'); } };
    $('mclose').onclick = function () { $('modal').hidden = true; };
    $('mcopy').onclick = function () { copyText($('mtext').value).then(function (ok) { toast(ok ? 'Copied' : 'Select the text and copy it manually'); }); };
  }

  /* ---------- tabs ---------- */
  function showTab(t) {
    S.tab = t; renderFeel();
    Array.prototype.forEach.call(document.querySelectorAll('.view'), function (v) { v.classList.toggle('active', v.id === 'v-' + t); });
    Array.prototype.forEach.call(document.querySelectorAll('#tabs button'), function (b) { b.classList.toggle('on', b.dataset.tab === t); });
    if (t === 'hist') renderHist(); if (t === 'ins') renderIns(); if (t === 'set') { renderData(); renderObsInfo(); renderLoc(); renderPlaces(); }
    window.scrollTo(0, 0);
  }

  /* ---------- boot ---------- */
  function boot() {
    loadCfg(); renderActs(); renderExpo(); renderFeelBtns(); renderActEdit(); renderPlaces(); bindSettings();
    Array.prototype.forEach.call(document.querySelectorAll('#tabs button'), function (b) { b.onclick = function () { showTab(b.dataset.tab); }; });
    openDB().then(function (ok) { if (!ok) { S.memOnly = true; return []; } return allLogs(); }).then(function (logs) {
      S.logs = logs || []; renderBanner(); renderData();
      return refreshWx(true);
    }).then(function () { backfill(false); });
    document.addEventListener('visibilitychange', function () { if (!document.hidden) { refreshWx(false); renderFeel(); backfill(false); } });
    window.addEventListener('online', function () { refreshWx(true); backfill(false); });
    if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) navigator.serviceWorker.register('sw.js').catch(function () { });
  }
  window.__felt = { S: S, L: L };
  boot();
})();
