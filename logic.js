/* Felt: pure logic (derived indices, solar position, statistics, ordinal model, CSV). No DOM. */
(function (root) {
  'use strict';

  var EXPECT = [
    { v: -2, label: 'Much colder than expected', short: 'Much colder' },
    { v: -1, label: 'Colder than expected', short: 'Colder' },
    { v: 0, label: 'As expected', short: 'As expected' },
    { v: 1, label: 'Warmer than expected', short: 'Warmer' },
    { v: 2, label: 'Much warmer than expected', short: 'Much warmer' }
  ];
  var FEEL = [
    { v: -3, label: 'Cold' }, { v: -2, label: 'Cool' }, { v: -1, label: 'Slightly cool' }, { v: 0, label: 'Neutral' },
    { v: 1, label: 'Slightly warm' }, { v: 2, label: 'Warm' }, { v: 3, label: 'Hot' }
  ];
  var EXPOSURE = [{ k: 'just', label: 'Just out', ord: 0 }, { k: 'mid', label: '5-15 min', ord: 1 }, { k: 'long', label: '15+ min', ord: 2 }];
  function label(list, v, key) { for (var i = 0; i < list.length; i++) if (list[i].v === v) return list[i][key || 'label']; return ''; }

  /* ---------- psychrometrics and derived indices ---------- */
  function num(x) { return typeof x === 'number' && isFinite(x) ? x : null; }
  function r1(x) { return x == null ? null : Math.round(x * 10) / 10; }
  function r2(x) { return x == null ? null : Math.round(x * 100) / 100; }
  function satVP(t) { return 6.112 * Math.exp(17.62 * t / (243.12 + t)); }                      // hPa, Magnus
  function windChill(t, kmh) {                                                                      // Environment Canada; null outside validity
    if (num(t) == null || num(kmh) == null || t > 10 || kmh < 4.8) return null;
    var p = Math.pow(kmh, 0.16);
    return 13.12 + 0.6215 * t - 11.37 * p + 0.3965 * t * p;
  }
  function humidex(t, td) {
    if (num(t) == null || num(td) == null) return null;
    var e = 6.11 * Math.exp(5417.7530 * (1 / 273.16 - 1 / (273.15 + td)));
    return t + 0.5555 * (e - 10);
  }
  function wetBulb(t, rh) {                                                                         // Stull (2011), valid roughly RH 5-99%, T -20..50
    if (num(t) == null || num(rh) == null) return null;
    return t * Math.atan(0.151977 * Math.sqrt(rh + 8.313659)) + Math.atan(t + rh) - Math.atan(rh - 1.676331) +
      0.00391838 * Math.pow(rh, 1.5) * Math.atan(0.023101 * rh) - 4.686035;
  }
  function absHumidity(t, rh) {                                                                      // g/m3
    if (num(t) == null || num(rh) == null) return null;
    return 216.7 * (rh / 100 * satVP(t)) / (273.15 + t);
  }
  function beaufort(kmh) {
    var lim = [1, 6, 12, 20, 29, 39, 50, 62, 75, 89, 103, 118];
    if (num(kmh) == null) return null;
    for (var i = 0; i < lim.length; i++) if (kmh < lim[i]) return i;
    return 12;
  }
  function sunElevation(lat, lon, date) {                                                           // degrees; NOAA-style low-precision solar position
    var rad = Math.PI / 180, n = date.getTime() / 86400000 + 2440587.5 - 2451545.0;
    var L = (((280.460 + 0.9856474 * n) % 360) + 360) % 360, g = ((((357.528 + 0.9856003 * n) % 360) + 360) % 360) * rad;
    var lam = (L + 1.915 * Math.sin(g) + 0.020 * Math.sin(2 * g)) * rad, eps = (23.439 - 0.0000004 * n) * rad;
    var ra = Math.atan2(Math.cos(eps) * Math.sin(lam), Math.cos(lam)), dec = Math.asin(Math.sin(eps) * Math.sin(lam));
    var gmst = (((280.46061837 + 360.98564736629 * n) % 360) + 360) % 360, ha = (gmst + lon) * rad - ra;
    return Math.asin(Math.sin(lat * rad) * Math.sin(dec) + Math.cos(lat * rad) * Math.cos(dec) * Math.cos(ha)) / rad;
  }
  function derive(w, lat, lon, tsMs) {
    var d = {};
    d.windchill = r1(windChill(w.t, w.wind));
    d.humidex = r1(humidex(w.t, w.td));
    d.wetbulb = r1(wetBulb(w.t, w.rh));
    d.dpd = w.t != null && w.td != null ? r1(w.t - w.td) : null;
    d.abs_hum = r1(absHumidity(w.t, w.rh));
    d.beaufort = beaufort(w.wind);
    d.wind_ms = w.wind != null ? r1(w.wind / 3.6) : null;
    d.sun_el = (lat != null && lon != null) ? r1(sunElevation(lat, lon, new Date(tsMs))) : null;
    d.t_trend3 = w.t != null && w.t_m3 != null ? r1(w.t - w.t_m3) : null;
    d.p_trend3 = w.pmsl != null && w.p_m3 != null ? r1(w.pmsl - w.p_m3) : null;
    d.at_minus_t = w.at != null && w.t != null ? r1(w.at - w.t) : null;
    return d;
  }

  /* ---------- Open-Meteo parsing ---------- */
  var OM_VARS = ['temperature_2m', 'apparent_temperature', 'relative_humidity_2m', 'dew_point_2m', 'wind_speed_10m', 'wind_gusts_10m', 'wind_direction_10m',
    'pressure_msl', 'surface_pressure', 'cloud_cover', 'precipitation', 'rain', 'weather_code', 'is_day', 'shortwave_radiation', 'direct_radiation', 'diffuse_radiation',
    'uv_index', 'visibility'];
  var OM_REDUCED = OM_VARS.filter(function (v) { return v !== 'uv_index' && v !== 'visibility' && v !== 'direct_radiation' && v !== 'diffuse_radiation'; });
  var OM_MIN = ['temperature_2m', 'apparent_temperature', 'relative_humidity_2m', 'dew_point_2m', 'wind_speed_10m', 'wind_gusts_10m', 'precipitation', 'weather_code', 'is_day'];
  var MAP = { t: 'temperature_2m', at: 'apparent_temperature', rh: 'relative_humidity_2m', td: 'dew_point_2m', wind: 'wind_speed_10m', gust: 'wind_gusts_10m', wdir: 'wind_direction_10m',
    pmsl: 'pressure_msl', psurf: 'surface_pressure', cloud: 'cloud_cover', precip: 'precipitation', rain: 'rain', code: 'weather_code', is_day: 'is_day',
    sw: 'shortwave_radiation', dir: 'direct_radiation', dif: 'diffuse_radiation', uv: 'uv_index', vis: 'visibility' };

  function localStamp(tsMs, tz) {                                                                    // "YYYY-MM-DDTHH:MM" in tz
    try { return new Date(tsMs).toLocaleString('sv-SE', { timeZone: tz || 'UTC', hour12: false }).replace(' ', 'T').slice(0, 16); }
    catch (e) { return new Date(tsMs).toISOString().slice(0, 16); }
  }
  function hourKey(stamp) { return stamp.slice(0, 13) + ':00'; }

  /* Pick values for time tsMs. Uses `current` when the log is fresh (<= 20 min), else the hourly slice at that local hour. */
  function parseOM(j, tsMs, nowMs) {
    var tz = j.timezone || 'UTC', out = { source: null }, w = {}, k;
    var hour = hourKey(localStamp(tsMs, tz)), idx = j.hourly && j.hourly.time ? j.hourly.time.indexOf(hour) : -1;
    var fresh = j.current && Math.abs((nowMs == null ? tsMs : nowMs) - tsMs) <= 20 * 60000;
    for (k in MAP) {
      var v = null;
      if (fresh && j.current && j.current[MAP[k]] != null) v = j.current[MAP[k]];
      else if (idx >= 0 && j.hourly[MAP[k]]) v = j.hourly[MAP[k]][idx];
      w[k] = num(v);
    }
    out.source = fresh ? 'current' : (idx >= 0 ? 'hourly' : null);
    if (idx >= 3) {
      w.t_m3 = num(j.hourly.temperature_2m && j.hourly.temperature_2m[idx - 3]);
      w.p_m3 = num(j.hourly.pressure_msl && j.hourly.pressure_msl[idx - 3]);
    } else { w.t_m3 = null; w.p_m3 = null; }
    out.w = w; out.tz = tz; out.hour = hour; out.elev = j.elevation == null ? null : j.elevation;
    return out;
  }
  function parsePrev(j, tsMs) {                                                                      // previous-runs API: forecast issued ~24 h earlier
    if (!j || !j.hourly || !j.hourly.time) return null;
    var tz = j.timezone || 'UTC', idx = j.hourly.time.indexOf(hourKey(localStamp(tsMs, tz)));
    if (idx < 0) return null;
    var g = function (n) { return j.hourly[n] ? num(j.hourly[n][idx]) : null; };
    var o = { fc1_t: g('temperature_2m_previous_day1'), fc1_at: g('apparent_temperature_previous_day1'), fc1_wind: g('wind_speed_10m_previous_day1'),
      fc1_precip: g('precipitation_previous_day1'), fc1_cloud: g('cloud_cover_previous_day1') };
    return o.fc1_t == null && o.fc1_at == null ? null : o;
  }

  /* ---------- Met Eireann observations (best effort) ---------- */
  var STATIONS = [
    ['dublin', 'Dublin Airport', 53.4215, -6.2979], ['phoenix-park', 'Phoenix Park', 53.3637, -6.3496], ['casement', 'Casement', 53.3053, -6.4412], ['dunsany', 'Dunsany', 53.5161, -6.6606],
    ['mt-dillon', 'Mt Dillon', 53.39, -8.00], ['gurteen', 'Gurteen', 53.05, -8.05], ['oak-park', 'Oak Park', 52.86, -6.91], ['johnstown-castle', 'Johnstown Castle', 52.29, -6.51],
    ['moore-park', 'Moore Park', 52.16, -8.27], ['roches-point', 'Roches Point', 51.79, -8.25], ['cork', 'Cork Airport', 51.85, -8.49], ['valentia', 'Valentia', 51.94, -10.24],
    ['shannon', 'Shannon Airport', 52.70, -8.92], ['athenry', 'Athenry', 53.29, -8.79], ['knock', 'Knock Airport', 53.91, -8.82], ['newport-furnace', 'Newport', 53.92, -9.55],
    ['belmullet', 'Belmullet', 54.23, -10.01], ['Markree-Castle', 'Markree', 54.18, -8.46], ['ballyhaise', 'Ballyhaise', 54.05, -7.30]
  ];
  function distKm(a, b, c, d) {
    var R = 6371, p = Math.PI / 180, dl = (c - a) * p, dn = (d - b) * p;
    var x = Math.sin(dl / 2) * Math.sin(dl / 2) + Math.cos(a * p) * Math.cos(c * p) * Math.sin(dn / 2) * Math.sin(dn / 2);
    return 2 * R * Math.asin(Math.sqrt(x));
  }
  function nearestStations(lat, lon, maxKm, n) {
    return STATIONS.map(function (q) { return { slug: q[0], name: q[1], km: distKm(lat, lon, q[2], q[3]) }; })
      .filter(function (q) { return q.km <= (maxKm || 45); }).sort(function (a, b) { return a.km - b.km; }).slice(0, n || 2);
  }
  function nearestStation(lat, lon, maxKm) { return nearestStations(lat, lon, maxKm, 1)[0] || null; }
  function toNum(s) { if (s == null) return null; var x = parseFloat(String(s).trim()); return isFinite(x) ? x : null; }
  /* Met Eireann publishes these as "Local times" (data.gov.ie); unverified for the live API, so raw records are kept. */
  var OBS_TZ = 'Europe/Dublin';
  function obsKey(r) {
    var d = String(r.date).split('-');
    if (d.length !== 3) return null;
    var day = d[0].length === 4 ? d[0] + '-' + d[1] + '-' + d[2] : d[2] + '-' + d[1] + '-' + d[0];
    return day + 'T' + String(r.reportTime).slice(0, 5);
  }
  function zonedToUtc(stamp, tz) {                                                                   // wall-clock "YYYY-MM-DDTHH:MM" in tz -> UTC ms
    var g = Date.parse(stamp + ':00Z'); if (isNaN(g)) return NaN;
    var u = g + (g - Date.parse(localStamp(g, tz) + ':00Z'));
    return g + (u - Date.parse(localStamp(u, tz) + ':00Z'));
  }
  var RAW_KEYS = ['name', 'date', 'reportTime', 'temperature', 'windSpeed', 'windGust', 'windDirection', 'cardinalWindDirection', 'humidity', 'rainfall', 'pressure'];
  function parseObs(arr, tsMs, tz, st) {
    if (!Array.isArray(arr) || !arr.length) return null;
    tz = tz || OBS_TZ;
    var tsMin = Math.floor(tsMs / 60000) * 60000, best = null, bestU = -Infinity, i, r, key, u;
    for (i = 0; i < arr.length; i++) {
      r = arr[i]; if (!r || !r.date || !r.reportTime) continue;
      key = obsKey(r); if (!key) continue;
      u = zonedToUtc(key, tz); if (isNaN(u)) continue;
      if (u <= tsMin && u > bestU) { best = r; bestU = u; }
    }
    if (!best) return null;
    var kt = function (x) { var v = toNum(x); return v == null ? null : r1(v * 1.852); };
    var wind = kt(best.windSpeed), noDir = String(best.cardinalWindDirection) === '-99' || wind == null, raw = {};
    RAW_KEYS.forEach(function (k) { if (best[k] != null) raw[k] = best[k]; });
    return { obs_station: st ? st.name : best.name, obs_km: st ? r1(st.km) : null, obs_age_min: Math.round((tsMin - bestU) / 60000), obs_time: new Date(bestU).toISOString().slice(0, 16) + 'Z',
      obs_t: toNum(best.temperature), obs_wind: wind, obs_gust: kt(best.windGust), obs_wdir: noDir ? null : toNum(best.windDirection), obs_rh: toNum(best.humidity), obs_rain: toNum(best.rainfall), obs_p: toNum(best.pressure),
      obs_wind_station: null, obs_raw: raw };
  }
  /* list is ordered nearest first. Take the first with a temperature; fill missing wind from the next station that has one. */
  function mergeObs(list) {
    var ok = (list || []).filter(function (o) { return o && o.obs_t != null; });
    if (!ok.length) return null;
    var o = Object.assign({}, ok[0]), w = null, i;
    if (o.obs_wind == null) {
      for (i = 1; i < ok.length; i++) if (ok[i].obs_wind != null) { w = ok[i]; break; }
      if (w) { o.obs_wind = w.obs_wind; o.obs_gust = w.obs_gust; o.obs_wdir = w.obs_wdir; o.obs_wind_station = w.obs_station; o.obs_wind_km = w.obs_km; o.obs_wind_age_min = w.obs_age_min; }
    }
    return o;
  }

  /* ---------- statistics ---------- */
  function mean(a) { var s = 0, i; for (i = 0; i < a.length; i++) s += a[i]; return a.length ? s / a.length : NaN; }
  function sd(a) { var m = mean(a), s = 0, i; if (a.length < 2) return 0; for (i = 0; i < a.length; i++) s += (a[i] - m) * (a[i] - m); return Math.sqrt(s / (a.length - 1)); }
  function quantile(sorted, q) { if (!sorted.length) return NaN; var p = (sorted.length - 1) * q, lo = Math.floor(p), hi = Math.ceil(p); return sorted[lo] + (sorted[hi] - sorted[lo]) * (p - lo); }
  function ranks(a) {
    var idx = a.map(function (v, i) { return [v, i]; }).sort(function (x, y) { return x[0] - y[0]; }), r = new Array(a.length), i = 0, j, avg;
    while (i < idx.length) { j = i; while (j + 1 < idx.length && idx[j + 1][0] === idx[i][0]) j++; avg = (i + j) / 2 + 1; for (var k = i; k <= j; k++) r[idx[k][1]] = avg; i = j + 1; }
    return r;
  }
  function pearson(x, y) {
    var mx = mean(x), my = mean(y), sxy = 0, sxx = 0, syy = 0, i;
    for (i = 0; i < x.length; i++) { sxy += (x[i] - mx) * (y[i] - my); sxx += (x[i] - mx) * (x[i] - mx); syy += (y[i] - my) * (y[i] - my); }
    return sxx > 0 && syy > 0 ? sxy / Math.sqrt(sxx * syy) : NaN;
  }
  function spearman(x, y) { return pearson(ranks(x), ranks(y)); }
  function rng(seed) { var s = seed >>> 0 || 1; return function () { s = (s + 0x6D2B79F5) >>> 0; var t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  /* resample whole days (clusters) with replacement: logs on the same day are not independent */
  function clusterResample(rows, dayOf, rand) {
    var days = {}, keys = [], i, out = [];
    for (i = 0; i < rows.length; i++) { var d = dayOf(rows[i]); if (!days[d]) { days[d] = []; keys.push(d); } days[d].push(rows[i]); }
    for (i = 0; i < keys.length; i++) { var pick = days[keys[Math.floor(rand() * keys.length)]]; out = out.concat(pick); }
    return out;
  }
  function spearmanCI(x, y, days, B, seed) {
    var rows = x.map(function (v, i) { return { x: v, y: y[i], d: days[i] }; }), rand = rng(seed || 7), rs = [], b, s, r;
    for (b = 0; b < (B || 200); b++) { s = clusterResample(rows, function (q) { return q.d; }, rand); r = spearman(s.map(function (q) { return q.x; }), s.map(function (q) { return q.y; })); if (isFinite(r)) rs.push(r); }
    rs.sort(function (a, c) { return a - c; });
    return rs.length > 20 ? [quantile(rs, 0.025), quantile(rs, 0.975)] : [NaN, NaN];
  }

  /* ---------- ordinal (cumulative-logit) model with ridge, fitted by gradient descent ---------- */
  function sig(z) { return z >= 0 ? 1 / (1 + Math.exp(-z)) : Math.exp(z) / (1 + Math.exp(z)); }
  /* X: n x p (standardised), y: 0..K-1. params = [beta(p), theta1, a2..a_{K-1}] where theta_j = theta_{j-1} + exp(a_j). */
  function ordFit(X, y, K, lambda, opts) {
    var n = X.length, p = n ? X[0].length : 0, np = p + (K - 1), par = new Array(np).fill(0), i, j, it;
    opts = opts || {};
    // init thresholds from marginal cumulative proportions
    var cnt = new Array(K).fill(0); for (i = 0; i < n; i++) cnt[y[i]]++;
    var cum = 0, th = [];
    for (j = 0; j < K - 1; j++) { cum += cnt[j]; var q = Math.min(Math.max((cum + 0.5) / (n + 1), 0.02), 0.98); th.push(Math.log(q / (1 - q))); }
    par[p] = th[0]; for (j = 1; j < K - 1; j++) par[p + j] = Math.log(Math.max(th[j] - th[j - 1], 0.1));
    function unpack(pr) { var t = [pr[p]], m; for (m = 1; m < K - 1; m++) t.push(t[m - 1] + Math.exp(pr[p + m])); return t; }
    var lastGrad = null;
    function nll(pr, grad) {
      var t = unpack(pr), L = 0, g = grad ? new Array(np).fill(0) : null, gt = grad ? new Array(K - 1).fill(0) : null, r, k, eta, s1, s0, d1, d0, pk, b;
      for (r = 0; r < n; r++) {
        eta = 0; for (b = 0; b < p; b++) eta += pr[b] * X[r][b];
        k = y[r];
        s1 = k < K - 1 ? sig(t[k] - eta) : 1; s0 = k > 0 ? sig(t[k - 1] - eta) : 0;
        pk = Math.max(s1 - s0, 1e-12); L -= Math.log(pk);
        if (grad) {
          d1 = k < K - 1 ? s1 * (1 - s1) : 0; d0 = k > 0 ? s0 * (1 - s0) : 0;
          for (b = 0; b < p; b++) g[b] += (d1 - d0) / pk * X[r][b];                                   // d(-log p)/d beta = (d1-d0)/p * x
          if (k < K - 1) gt[k] -= d1 / pk;
          if (k > 0) gt[k - 1] += d0 / pk;
        }
      }
      for (b = 0; b < p; b++) { L += 0.5 * lambda * pr[b] * pr[b]; if (grad) g[b] += lambda * pr[b]; }
      if (grad) {
        for (var m = 0; m < K - 1; m++) {                                                             // chain rule through theta construction
          if (m === 0) { var s = 0; for (var q2 = 0; q2 < K - 1; q2++) s += gt[q2]; g[p] = s; }
          else { var s2 = 0; for (var q3 = m; q3 < K - 1; q3++) s2 += gt[q3]; g[p + m] = s2 * Math.exp(pr[p + m]); }
        }
      }
      lastGrad = g;
      return L;
    }
    var step = 0.5, cur, g, trial, tl, gn, maxIt = opts.maxIt || 400;
    for (it = 0; it < maxIt; it++) {
      cur = nll(par, true); g = lastGrad;
      gn = 0; for (j = 0; j < np; j++) gn += g[j] * g[j];
      if (Math.sqrt(gn) < 1e-6 * Math.max(1, n)) break;
      var ok = false, s = step * 2;
      for (var ls = 0; ls < 30; ls++) {
        trial = par.map(function (v, idx) { return v - s * g[idx]; });
        tl = nll(trial, null);
        if (tl <= cur - 1e-4 * s * gn) { ok = true; break; }
        s *= 0.5;
      }
      if (!ok) break;
      par = trial; step = s;
      if (Math.abs(cur - tl) < 1e-9 * Math.max(1, Math.abs(cur))) break;
    }
    var t = unpack(par);
    return { beta: par.slice(0, p), theta: t, K: K, nll: nll(par, null), n: n, lambda: lambda };
  }
  function ordProbs(fit, x) {
    var eta = 0, b, K = fit.K, out = [], k, s0 = 0, s1;
    for (b = 0; b < fit.beta.length; b++) eta += fit.beta[b] * x[b];
    for (k = 0; k < K; k++) { s1 = k < K - 1 ? sig(fit.theta[k] - eta) : 1; out.push(Math.max(s1 - s0, 0)); s0 = s1; }
    return out;
  }
  function ordLogLoss(fit, X, y) { var s = 0, i, p; for (i = 0; i < X.length; i++) { p = ordProbs(fit, X[i])[y[i]]; s -= Math.log(Math.max(p, 1e-9)); } return X.length ? s / X.length : NaN; }

  /* ---------- design matrix ---------- */
  /* spec: [{key,label,unit,get(log)->number|null, scale (display unit size)}], returns standardised matrix over complete rows */
  function design(logs, specs, outcome, minCover) {
    var cover = {}, used = [], rows, i, j;
    for (j = 0; j < specs.length; j++) { var c = 0; for (i = 0; i < logs.length; i++) if (num(specs[j].get(logs[i])) != null) c++; cover[specs[j].key] = logs.length ? c / logs.length : 0; }
    for (j = 0; j < specs.length; j++) if (cover[specs[j].key] >= (minCover || 0.8)) used.push(specs[j]);
    rows = logs.filter(function (l) { return num(outcome(l)) != null && used.every(function (s) { return num(s.get(l)) != null; }); });
    var cols = used.map(function (s) { var v = rows.map(function (l) { return s.get(l); }), m = mean(v), sdv = sd(v); return { spec: s, mean: m, sd: sdv, v: v }; }).filter(function (c) { return c.sd > 1e-9; });
    used = cols.map(function (c) { return c.spec; });
    var X = rows.map(function (l) { return cols.map(function (c) { return (c.spec.get(l) - c.mean) / c.sd; }); });
    return { rows: rows, cols: cols, X: X, skipped: specs.filter(function (s) { return used.indexOf(s) < 0; }).map(function (s) { return s.key; }), cover: cover };
  }
  function levelsOf(vals) { var u = {}, i; vals.forEach(function (v) { u[v] = 1; }); return Object.keys(u).map(Number).sort(function (a, b) { return a - b; }); }

  var DAY = function (l) { return (l.local || l.ts || '').slice(0, 10); };

  /* Fit, cross-validate (by day) against null and a single-predictor baseline, bootstrap intervals. */
  function ordinalReport(logs, specs, outcome, baselineKey, opts) {
    opts = opts || {};
    var B = opts.B || 100, lambda = opts.lambda == null ? 1 : opts.lambda, seed = opts.seed || 11;
    var D = design(logs, specs, outcome), n = D.rows.length;
    var out = { n: n, skipped: D.skipped, cols: D.cols.map(function (c) { return { key: c.spec.key, label: c.spec.label, unit: c.spec.unit || '', per: c.spec.per || 1, sd: c.sd, mean: c.mean }; }) };
    if (n < (opts.min || 30) || !D.cols.length) { out.ok = false; return out; }
    var yraw = D.rows.map(outcome), lv = levelsOf(yraw), K = lv.length;
    if (K < 3) { out.ok = false; out.reason = 'Fewer than three different answers so far.'; return out; }
    var y = yraw.map(function (v) { return lv.indexOf(v); });
    var fit = ordFit(D.X, y, K, lambda); out.fit = fit; out.levels = lv; out.ok = true;
    // bootstrap by day
    var rows = D.rows.map(function (l, i) { return { x: D.X[i], y: y[i], d: DAY(l) }; }), rand = rng(seed), betas = D.cols.map(function () { return []; }), b, s, f, j;
    for (b = 0; b < B; b++) {
      s = clusterResample(rows, function (q) { return q.d; }, rand);
      if (levelsOf(s.map(function (q) { return q.y; })).length < K) continue;                          // keep category structure comparable
      f = ordFit(s.map(function (q) { return q.x; }), s.map(function (q) { return q.y; }), K, lambda, { maxIt: 200 });
      for (j = 0; j < f.beta.length; j++) betas[j].push(f.beta[j]);
    }
    out.boot = betas.map(function (a) { a.sort(function (p, q) { return p - q; }); return a.length >= 20 ? [quantile(a, 0.05), quantile(a, 0.95)] : [NaN, NaN]; });
    out.bootN = betas[0] ? betas[0].length : 0;
    // cross-validation by day: full vs baseline predictor only vs null
    var days = []; rows.forEach(function (r) { if (days.indexOf(r.d) < 0) days.push(r.d); });
    var r2 = rng(seed + 1); days.sort(function () { return r2() - 0.5; });
    var folds = Math.min(5, days.length), llF = 0, llB = 0, llN = 0, cntT = 0, fi, bi = D.cols.map(function (c) { return c.spec.key; }).indexOf(baselineKey);
    for (fi = 0; fi < folds; fi++) {
      var testDays = days.filter(function (d, i) { return i % folds === fi; });
      var tr = rows.filter(function (r) { return testDays.indexOf(r.d) < 0; }), te = rows.filter(function (r) { return testDays.indexOf(r.d) >= 0; });
      if (!tr.length || !te.length || levelsOf(tr.map(function (q) { return q.y; })).length < K) continue;
      var fa = ordFit(tr.map(function (q) { return q.x; }), tr.map(function (q) { return q.y; }), K, lambda, { maxIt: 200 });
      var fn = ordFit(tr.map(function () { return []; }), tr.map(function (q) { return q.y; }), K, lambda, { maxIt: 100 });
      var fb = bi >= 0 ? ordFit(tr.map(function (q) { return [q.x[bi]]; }), tr.map(function (q) { return q.y; }), K, lambda, { maxIt: 200 }) : null;
      te.forEach(function (q) {
        llF -= Math.log(Math.max(ordProbs(fa, q.x)[q.y], 1e-9)); llN -= Math.log(Math.max(ordProbs(fn, [])[q.y], 1e-9));
        if (fb) llB -= Math.log(Math.max(ordProbs(fb, [q.x[bi]])[q.y], 1e-9)); cntT++;
      });
    }
    out.cv = cntT ? { full: llF / cntT, baseline: bi >= 0 ? llB / cntT : null, nullModel: llN / cntT, n: cntT, folds: folds } : null;
    out.baselineKey = baselineKey;
    out.expectedAt = function (znew) { var pr = ordProbs(fit, znew), e = 0, k; for (k = 0; k < K; k++) e += lv[k] * pr[k]; return e; };
    // neutral point on the baseline predictor, others at their mean (z = 0)
    if (bi >= 0 && Math.abs(fit.beta[bi]) > 1e-6) {
      var c = D.cols[bi], zeros = D.cols.map(function () { return 0; }), lo = -4, hi = 4, flo, fhi, mid, fm, t;
      var E = function (z) { var zz = zeros.slice(); zz[bi] = z; return out.expectedAt(zz); };
      flo = E(lo); fhi = E(hi);
      if ((flo - 0) * (fhi - 0) < 0) { for (t = 0; t < 50; t++) { mid = (lo + hi) / 2; fm = E(mid); if ((fm > 0) === (fhi > 0)) { hi = mid; fhi = fm; } else { lo = mid; flo = fm; } } out.neutral = (lo + hi) / 2 * c.sd + c.mean; }
      else out.neutral = null;
    } else out.neutral = null;
    return out;
  }

  /* ---------- CSV (wide, analysis-ready) and AI export ---------- */
  var CLOTHING = [{ k: 'light', ord: -1, label: 'Lighter' }, { k: 'usual', ord: 0, label: 'Usual' }, { k: 'heavy', ord: 1, label: 'Heavier' }];
  var CSV_WX = ['t', 'at', 'rh', 'td', 'wind', 'gust', 'wdir', 'pmsl', 'psurf', 'cloud', 'precip', 'rain', 'code', 'is_day', 'sw', 'dir', 'dif', 'uv', 'vis', 't_m3', 'p_m3'];
  var CSV_DER = ['windchill', 'humidex', 'wetbulb', 'dpd', 'abs_hum', 'beaufort', 'wind_ms', 'sun_el', 't_trend3', 'p_trend3', 'at_minus_t'];
  var CSV_FC = ['fc1_t', 'fc1_at', 'fc1_wind', 'fc1_precip', 'fc1_cloud'];
  var CSV_OBS = ['obs_station', 'obs_km', 'obs_age_min', 'obs_time', 'obs_t', 'obs_wind', 'obs_wind_station', 'obs_gust', 'obs_wdir', 'obs_rh', 'obs_rain', 'obs_p'];
  var HEAD_A = ['id', 'ts_utc', 'local_time', 'date', 'year', 'month', 'doy', 'weekday', 'hour', 'tz', 'place', 'place_saved', 'lat', 'lon', 'loc_source', 'activity'];
  var HEAD_B = ['exposure_ord', 'exposure', 'clothing', 'clothing_ord', 'rain_gear', 'feel', 'feel_label', 'expect', 'expect_label', 'wx_status', 'om_source'];
  var FULL_WX = CSV_WX.map(function (k) { return 'om_' + k; }).concat(CSV_DER.map(function (k) { return 'd_' + k; }), CSV_FC, CSV_OBS);
  var COMPACT_WX = ['om_t', 'om_at', 'om_rh', 'om_td', 'om_wind', 'om_gust', 'om_wdir', 'om_pmsl', 'om_cloud', 'om_sw', 'om_uv', 'om_precip', 'd_windchill', 'd_humidex', 'd_wetbulb', 'd_dpd',
    'd_abs_hum', 'd_sun_el', 'd_t_trend3', 'd_p_trend3', 'fc1_t', 'fc1_at', 'obs_station', 'obs_t', 'obs_wind', 'obs_rh', 'obs_rain'];
  var COMPACT_B = ['exposure_ord', 'clothing_ord', 'rain_gear', 'feel', 'expect'];
  var COMPACT_A = ['local_time', 'date', 'month', 'weekday', 'hour', 'place', 'activity'];
  function slug(s) { return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'x'; }
  function timeFeatures(local) {
    if (!local) return {};
    var d = local.slice(0, 10), p = d.split('-'), t = Date.UTC(+p[0], +p[1] - 1, +p[2]);
    return { date: d, year: +p[0], month: +p[1], doy: Math.round((t - Date.UTC(+p[0], 0, 1)) / 86400000) + 1, weekday: ((new Date(t).getUTCDay() + 6) % 7) + 1, hour: parseInt(local.slice(11, 13), 10) };
  }
  function actSlugs(logs) {
    var seen = {}, out = [];
    logs.slice().sort(function (a, b) { return a.ts < b.ts ? -1 : 1; }).forEach(function (l) { if (l.act_label) { var k = 'act_' + slug(l.act_label); if (!seen[k]) { seen[k] = l.act_label; out.push(k); } } });
    return out;
  }
  function flatten(l, acts) {
    var w = l.wx || {}, d = l.der || {}, f = l.fc || {}, o = l.obs || {}, t = timeFeatures(l.local), r = {}, clo = null, i;
    for (i = 0; i < CLOTHING.length; i++) if (CLOTHING[i].k === l.clothing) clo = CLOTHING[i];
    r.id = l.id; r.ts_utc = l.ts; r.local_time = l.local; r.date = t.date; r.year = t.year; r.month = t.month; r.doy = t.doy; r.weekday = t.weekday; r.hour = t.hour; r.tz = l.tz;
    r.place = l.place && l.place.name; r.place_saved = l.place ? (l.place.saved ? 1 : 0) : null; r.lat = l.place && l.place.lat; r.lon = l.place && l.place.lon; r.loc_source = l.loc_source; r.activity = l.act_label;
    acts.forEach(function (k) { r[k] = l.act_label && 'act_' + slug(l.act_label) === k ? 1 : 0; });
    r.exposure_ord = l.exposure; r.exposure = l.exposure == null ? null : EXPOSURE[l.exposure].label; r.clothing = clo ? clo.label : null; r.clothing_ord = clo ? clo.ord : null;
    r.rain_gear = l.rain_gear ? 1 : null; r.feel = l.feel; r.feel_label = l.feel == null ? null : label(FEEL, l.feel); r.expect = l.expect; r.expect_label = l.expect == null ? null : label(EXPECT, l.expect);
    r.wx_status = l.wx_status; r.om_source = l.om_source;
    CSV_WX.forEach(function (k) { r['om_' + k] = w[k]; }); CSV_DER.forEach(function (k) { r['d_' + k] = d[k]; }); CSV_FC.forEach(function (k) { r[k] = f[k]; }); CSV_OBS.forEach(function (k) { r[k] = o[k]; });
    return r;
  }
  function q(v) { if (v == null) return ''; var s = String(v); return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }
  function csvKeys(acts, compact) {
    return compact ? COMPACT_A.concat(acts, COMPACT_B, COMPACT_WX) : HEAD_A.concat(acts, HEAD_B, FULL_WX);
  }
  function logsToCSV(logs, opts) {
    opts = opts || {};
    var acts = actSlugs(logs), keys = csvKeys(acts, !!opts.compact), lines = [keys.join(',')];
    logs.slice().sort(function (a, b) { return a.ts < b.ts ? -1 : 1; }).forEach(function (l) { var r = flatten(l, acts); lines.push(keys.map(function (k) { return q(r[k]); }).join(',')); });
    return lines.join('\n') + '\n';
  }
  var DOC = {
    local_time: 'Local clock time of the log (Europe/Dublin or the place timezone), YYYY-MM-DD HH:MM', date: 'Local date', year: 'Year', month: 'Month 1-12', doy: 'Day of year 1-366', weekday: 'ISO weekday, 1=Monday ... 7=Sunday',
    hour: 'Local hour 0-23', place: 'Named place if inside 150 m of a saved place, else "Current location" or the pinned city', place_saved: '1 if matched to a saved place',
    activity: 'Activity chip selected at the time (blank = none)', exposure_ord: 'Time outside before the log: 0 = just out, 1 = 5-15 min, 2 = 15+ min (blank = not given)',
    clothing_ord: 'Clothing vs usual: -1 lighter, 0 usual, 1 heavier (blank = not given; probably usual)', rain_gear: '1 = rain jacket or umbrella in use (blank = not tapped)',
    feel: 'PRIMARY OUTCOME. Absolute thermal sensation, ASHRAE-style: -3 cold, -2 cool, -1 slightly cool, 0 neutral, 1 slightly warm, 2 warm, 3 hot',
    expect: 'Optional second outcome: felt vs what I expected when stepping out: -2 much colder, -1 colder, 0 as expected, 1 warmer, 2 much warmer (blank = not answered)',
    om_t: 'Air temperature at 2 m, deg C (Open-Meteo model)', om_at: 'Apparent ("feels-like") temperature, deg C (Open-Meteo model)', om_rh: 'Relative humidity, %', om_td: 'Dew point, deg C',
    om_wind: 'Wind speed at 10 m, km/h', om_gust: 'Wind gust, km/h', om_wdir: 'Wind direction, degrees from north', om_pmsl: 'Sea-level pressure, hPa', om_cloud: 'Cloud cover, %',
    om_sw: 'Shortwave (solar) radiation, W/m2', om_uv: 'UV index', om_precip: 'Precipitation in the hour, mm', d_windchill: 'Wind chill, deg C (Environment Canada formula; blank unless T<=10 C and wind>=4.8 km/h)',
    d_humidex: 'Humidex', d_wetbulb: 'Wet-bulb temperature, deg C (Stull approximation)', d_dpd: 'Air temp minus dew point, deg C', d_abs_hum: 'Absolute humidity, g/m3', d_sun_el: 'Sun elevation, degrees (negative = night)',
    d_t_trend3: 'Air temp now minus 3 h earlier, deg C', d_p_trend3: 'Pressure now minus 3 h earlier, hPa', fc1_t: 'Air temp forecast issued about a day earlier for this hour (Open-Meteo previous runs), deg C',
    fc1_at: 'Same, feels-like', obs_t: 'Nearest Met Eireann station air temp, whole deg C, if reachable', obs_wind: 'Station wind, km/h (converted from knots, assumed). Phoenix Park reports no wind, so it is taken from the next-nearest station (see obs_wind_station)', obs_wind_station: 'Station the wind came from if different from obs_station, else blank'
  };
  function aiExport(logs, meta) {
    meta = meta || {};
    var acts = actSlugs(logs), keys = csvKeys(acts, true), sorted = logs.slice().sort(function (a, b) { return a.ts < b.ts ? -1 : 1; });
    var nF = logs.filter(function (l) { return l.feel != null; }).length, nE = logs.filter(function (l) { return l.expect != null; }).length, nW = logs.filter(function (l) { return l.wx_status === 'ok'; }).length;
    var days = {}; logs.forEach(function (l) { days[(l.local || '').slice(0, 10)] = 1; });
    var counts = {}; logs.forEach(function (l) { var k = l.act_label || '(none)'; counts[k] = (counts[k] || 0) + 1; });
    var t = '# Felt data export for analysis\n\n';
    t += 'One person (Dublin, Ireland) logged how the weather felt outdoors, by tapping a button in a phone app, and the app recorded the weather at that moment. The goal is to relate the person\'s subjective sensation to objective weather over time.\n\n';
    t += '## Summary\n- Logs: ' + logs.length + ' over ' + Object.keys(days).length + ' different days' + (sorted.length ? ' (' + sorted[0].local.slice(0, 10) + ' to ' + sorted[sorted.length - 1].local.slice(0, 10) + ')' : '') + '\n';
    t += '- With absolute feel: ' + nF + '; with expected-vs-actual: ' + nE + '; with weather attached: ' + nW + '\n- Activities: ' + Object.keys(counts).map(function (k) { return k + ' ' + counts[k]; }).join(', ') + '\n\n';
    t += '## How the data were collected (read before analysing)\n';
    t += '- Logs happen when the person chooses to tap, so they are not a random sample of moments. Remarkable weather is probably over-represented.\n';
    t += '- Several logs on one day, or on one commute, are strongly correlated. Treat the DAY (column date) as a cluster; prefer mixed models with a random intercept for date, or cluster-robust / day-level bootstrap.\n';
    t += '- feel is ordinal (7 levels). Use ordinal models (cumulative link / proportional odds), not plain linear regression, unless as a sensitivity check.\n';
    t += '- Weather is gridded model data (Open-Meteo), not a sensor at the person\'s exact spot. Station values (obs_*) are in whole degrees and unchecked.\n';
    t += '- Many weather variables are strongly collinear (om_t, om_at, om_td, d_wetbulb, d_humidex). Do not read individual coefficients without checking this.\n';
    t += '- Season shifts what feels neutral (acclimatisation and expectation). Consider month or day-of-year, or a smooth seasonal term.\n';
    t += '- Blank cells mean not available or not tapped, not zero. rain_gear and clothing_ord are optional tags and mostly blank.\n';
    t += '- With fewer than about 100 logs, report uncertainty and avoid strong claims.\n\n';
    t += '## Suggested questions\n1. Which weather variables best predict feel, and does a single feels-like temperature explain it as well as several variables?\n2. At what feels-like temperature is the person neutral (feel = 0), and does that shift by month?\n3. Do activity (commuting vs dog walk vs gym) or time outside change feel at the same weather?\n4. Is expect (vs expected) explained by forecast error (om_at minus fc1_at) or by season?\n5. Any non-linear effects (wind x temperature, humidity at low temperature, sun)?\n\n';
    t += '## Columns\n' + keys.map(function (k) { var d = DOC[k] || (k.indexOf('act_') === 0 ? '1 if the activity was "' + k.slice(4).replace(/_/g, ' ') + '", else 0' : ''); return '- ' + k + (d ? ': ' + d : ''); }).join('\n') + '\n\n';
    t += '## Data (CSV)\n```csv\n' + logsToCSV(logs, { compact: true }) + '```\n';
    return t;
  }

  var api = {
    CLOTHING: CLOTHING, slug: slug, timeFeatures: timeFeatures, aiExport: aiExport, flatten: flatten, actSlugs: actSlugs, EXPECT: EXPECT, FEEL: FEEL, EXPOSURE: EXPOSURE, label: label, OM_VARS: OM_VARS, OM_REDUCED: OM_REDUCED, OM_MIN: OM_MIN, STATIONS: STATIONS,
    windChill: windChill, humidex: humidex, wetBulb: wetBulb, absHumidity: absHumidity, beaufort: beaufort, sunElevation: sunElevation, derive: derive,
    localStamp: localStamp, parseOM: parseOM, parsePrev: parsePrev, nearestStation: nearestStation, nearestStations: nearestStations, mergeObs: mergeObs, zonedToUtc: zonedToUtc, parseObs: parseObs, distKm: distKm,
    mean: mean, sd: sd, quantile: quantile, ranks: ranks, pearson: pearson, spearman: spearman, spearmanCI: spearmanCI, rng: rng, clusterResample: clusterResample,
    ordFit: ordFit, ordProbs: ordProbs, ordLogLoss: ordLogLoss, design: design, ordinalReport: ordinalReport, logsToCSV: logsToCSV, DAY: DAY
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.FeltLogic = api;
})(typeof window !== 'undefined' ? window : globalThis);
