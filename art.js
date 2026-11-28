/* Original pixel art for Felt, generated in code. No external assets.
   Palette letters: k outline, w white, g light grey, s mid grey, n charcoal coat, y yellow, o orange, b blue, d dark blue, c cyan,
   r red, p pink, e green, m brown, t tan. '.' = empty. */
(function (root) {
  'use strict';
  function mk(w, h) { var g = [], y; for (y = 0; y < h; y++) g.push(new Array(w + 1).join('.').split('')); return g; }
  function put(g, x, y, ch) { if (y >= 0 && y < g.length && x >= 0 && x < g[0].length) g[y][x] = ch; }
  function get(g, x, y) { return (y >= 0 && y < g.length && x >= 0 && x < g[0].length) ? g[y][x] : '.'; }
  function rect(g, x, y, w, h, ch) { for (var j = 0; j < h; j++) for (var i = 0; i < w; i++) put(g, x + i, y + j, ch); }
  function disc(g, cx, cy, r, ch) { for (var y = 0; y < g.length; y++) for (var x = 0; x < g[0].length; x++) { var dx = x + 0.5 - cx, dy = y + 0.5 - cy; if (dx * dx + dy * dy <= r * r) g[y][x] = ch; } }
  function outline(g, ch) {
    var out = g.map(function (r) { return r.slice(); }), x, y;
    for (y = 0; y < g.length; y++) for (x = 0; x < g[0].length; x++) {
      if (g[y][x] !== '.') continue;
      if (get(g, x - 1, y) !== '.' || get(g, x + 1, y) !== '.' || get(g, x, y - 1) !== '.' || get(g, x, y + 1) !== '.') out[y][x] = ch || 'k';
    }
    return out;
  }
  function rows(a) { return a.map(function (r) { return r.split(''); }); }
  function toSVG(g, px, cls, label) {
    var h = g.length, w = g[0].length, paths = {}, x, y, x0, ch, k;
    for (y = 0; y < h; y++) { x = 0; while (x < w) { ch = g[y][x]; if (ch === '.') { x++; continue; } x0 = x; while (x < w && g[y][x] === ch) x++; (paths[ch] = paths[ch] || []).push('M' + x0 + ' ' + y + 'h' + (x - x0) + 'v1h-' + (x - x0) + 'z'); } }
    var out = '<svg class="sp ' + (cls || '') + '" viewBox="0 0 ' + w + ' ' + h + '" width="' + (w * px) + '" height="' + (h * px) + '" shape-rendering="crispEdges" ' + (label ? 'role="img" aria-label="' + label + '"' : 'aria-hidden="true"') + '>';
    for (k in paths) out += '<path class="s-' + k + '" d="' + paths[k].join('') + '"/>';
    return out + '</svg>';
  }

  /* Boston terrier, face on: black coat, white blaze and muzzle, big upright ears. 16x16 */
  function boston() {
    var g = mk(16, 16), i, j;
    for (i = 0; i < 5; i++) { rect(g, 1 + (4 - i) * 0 + 0, 0 + i, 1, 1, '.'); }
    // ears: two upright triangles
    for (i = 0; i < 6; i++) { rect(g, 1, 1 + i, 1 + Math.floor(i / 2) + 1, 1, 'n'); rect(g, 14 - (1 + Math.floor(i / 2)), 1 + i, 1 + Math.floor(i / 2) + 1, 1, 'n'); }
    // head block
    rect(g, 2, 5, 12, 9, 'n'); rect(g, 3, 4, 10, 1, 'n'); rect(g, 3, 14, 10, 1, 'n');
    // inner ears
    put(g, 2, 3, 'p'); put(g, 2, 4, 'p'); put(g, 13, 3, 'p'); put(g, 13, 4, 'p');
    // white blaze and muzzle
    rect(g, 7, 4, 2, 6, 'w'); rect(g, 5, 9, 6, 5, 'w'); rect(g, 6, 14, 4, 1, 'w');
    // eyes: white with dark pupil, set wide
    rect(g, 3, 7, 3, 2, 'w'); rect(g, 10, 7, 3, 2, 'w'); put(g, 5, 7, 'k'); put(g, 5, 8, 'k'); put(g, 10, 7, 'k'); put(g, 10, 8, 'k');
    // nose and mouth
    rect(g, 7, 10, 2, 2, 'k'); put(g, 7, 13, 'k'); put(g, 8, 13, 'k'); put(g, 6, 12, 'k'); put(g, 9, 12, '.');
    put(g, 7, 12, 'w'); put(g, 8, 12, 'w');
    rect(g, 7, 13, 2, 1, 'k');
    // collar and chest
    rect(g, 4, 15, 8, 1, 'r');
    g = g.slice(0, 16);
    g = outline(g, 'k');
    return g.slice(0, 16).map(function (r) { return r.slice(0, 16); });
  }

  /* Double-decker bus, blue and yellow, facing right. No marks or lettering. 28x16 */
  function bus() {
    var g = mk(28, 16), x;
    rect(g, 0, 1, 26, 12, 'b');                       // body
    rect(g, 0, 7, 26, 2, 'y');                        // yellow band
    rect(g, 1, 0, 24, 1, 'b');                        // roof
    for (x = 1; x < 24; x += 5) rect(g, x, 2, 4, 4, 'c');          // upper windows
    for (x = 1; x < 17; x += 5) rect(g, x, 10, 4, 3, 'c');         // lower windows
    rect(g, 18, 9, 3, 5, 'c'); rect(g, 22, 9, 3, 5, 'c');          // doors
    rect(g, 23, 2, 2, 4, 'c');                        // windscreen up
    rect(g, 25, 8, 1, 3, 'y');                        // headlamp
    rect(g, 0, 13, 26, 1, 'd');                       // skirt
    rect(g, 0, 1, 1, 3, 'd');
    g = outline(g, 'k');
    disc(g, 6.5, 13.6, 2.6, 'k'); disc(g, 19.5, 13.6, 2.6, 'k'); put(g, 6, 13, 's'); put(g, 19, 13, 's'); put(g, 6, 14, 's'); put(g, 19, 14, 's');
    return g.map(function (r) { return r.slice(0, 28); });
  }

  /* dumbbell 24x10 */
  function dumbbell() {
    var g = mk(24, 10);
    rect(g, 0, 3, 2, 4, 's'); rect(g, 2, 1, 4, 8, 'd'); rect(g, 6, 4, 12, 2, 's'); rect(g, 18, 1, 4, 8, 'd'); rect(g, 22, 3, 2, 4, 's');
    rect(g, 2, 1, 4, 1, 'b'); rect(g, 18, 1, 4, 1, 'b');
    g = outline(g, 'k');
    return g;
  }
  /* shopping bag 16x16 */
  function bag() {
    var g = mk(16, 16);
    rect(g, 2, 5, 12, 10, 't'); rect(g, 2, 5, 12, 2, 'o'); rect(g, 2, 10, 12, 1, 'r');
    rect(g, 4, 1, 1, 4, 'm'); rect(g, 11, 1, 1, 4, 'm'); rect(g, 5, 1, 6, 1, 'm');
    rect(g, 6, 8, 4, 2, 'w'); put(g, 7, 8, 'k'); put(g, 8, 8, 'k');
    g = outline(g, 'k');
    return g.map(function (r) { return r.slice(0, 16); });
  }
  /* corner glyphs 8x8 */
  var GLYPH = {
    office: rows(['.kkkkkk.', '.kggggk.', '.kgyygk.', '.kggggk.', '.kgyygk.', '.kggggk.', '.kggkgk.', '.kkkkkk.']),
    house: rows(['...kk...', '..krrk..', '.krrrrk.', 'krrrrrrk', '.ktttkk.', '.ktmtyk.', '.ktmttk.', '.kkkkkk.']),
    arrowR: rows(['........', '...k....', '...kk...', 'kkkkkk..', 'kkkkkkk.', 'kkkkkk..', '...kk...', '...k....']),
    arrowL: rows(['........', '....k...', '...kk...', '..kkkkkk', '.kkkkkkk', '..kkkkkk', '...kk...', '....k...'])
  };
  var ACT = { dog: ['boston', 3], work_to: ['bus', 3], work_from: ['bus', 3], gym_to: ['dumbbell', 3], gym_from: ['dumbbell', 3], errands: ['bag', 3] };
  var CORNER = { work_to: 'office', work_from: 'house', gym_to: 'arrowR', gym_from: 'arrowL' };
  var cache = {};
  function grid(name) { if (!cache[name]) cache[name] = { boston: boston, bus: bus, dumbbell: dumbbell, bag: bag }[name](); return cache[name]; }
  function activity(id, px) {
    var a = ACT[id]; if (!a) return '';
    return toSVG(grid(a[0]), px || a[1], 'asp');
  }
  function corner(id, px) { var c = CORNER[id]; return c ? toSVG(GLYPH[c], px || 2, 'csp') : ''; }
  /* generic sprite for a user-added activity: a little pin flag */
  function generic() { return toSVG(outline(rows(['..rrrr..', '..rrrr..', '..rrrr..', '..mm....', '..mm....', '..mm....', '..mm....', '.mmmm...']), 'k'), 3, 'asp'); }
  var api = { activity: activity, corner: corner, generic: generic, toSVG: toSVG, boston: boston, bus: bus, has: function (id) { return !!ACT[id]; }, _grid: grid };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.FeltArt = api;
})(typeof window !== 'undefined' ? window : globalThis);
