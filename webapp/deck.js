// ---------------------------------------------------------------------------
//  deck.js -- the plywood ramp: a printed, bolted frame with a bent deck.
//
//  One size only, 920 x 330 x 90 mm. The parts were designed and stress tested
//  in CAD at that size, so their exact shapes ship in deck_parts.js and this
//  file only places them, lays them out for printing and says what to cut.
//  Stretching them would give a ramp nobody has checked, so nothing here takes
//  a length, width or height.
//
//  CAD coordinates: x along the ramp from the crest, y across from the middle,
//  z up. The generator's own run from a corner, so placed parts are shifted.
//
//  Runs in node (module.exports) and in the browser (window.BikeRampDeck).
// ---------------------------------------------------------------------------
(function (root) {
  'use strict';

  var node = typeof module === 'object' && module.exports;
  var DATA = node ? require('./deck_parts.js') : root.BikeRampDeckParts;

  var SIZE = {
    hillLength: 920, hillWidth: 330, hillHeight: 90, humps: 1, shape: 'roller',
    sheet: 3.175,          // mm, the plywood the groove was drawn for
    groove: 3.675,         // mm, groove height
    sheetWidth: 308,       // mm, across, 9 mm into the wall side of each groove
    between: 298,          // mm between the rail caps -- the width to ride on
    kerb: 4                // mm the rail caps stand over the plywood
  };
  var HALF = SIZE.hillLength / 2;
  var SHEET_FROM = 140.5;  // mm from the toe to the end of the plywood
  var SCREW_AT = 160;      // mm from the toe to the row of deck screws
  var SCREW_Y = [40, 120]; // mm either side of the centreline

  // The riding surface, s mm from a toe: it curves up over 110 mm, runs
  // straight, then rounds over from 205 mm to the crest. The long round is what
  // keeps the plywood from being bent too hard.
  var STEEP = 0.32, TOE = 110, CREST = 255;
  function fold(s) { return Math.min(s, SIZE.hillLength - s); }
  function slope(s) {
    var u = fold(s);
    return STEEP * Math.max(0, Math.min(u / TOE, 1, (HALF - u) / CREST));
  }
  function top(s) {
    var u = fold(s), a = Math.min(u, TOE), v = Math.max(u - HALF + CREST, 0);
    return 1.2 + STEEP * (a * a / (2 * TOE) + (u - a) - v * v / (2 * CREST));
  }
  function under(s) { return top(s) - SIZE.sheet * Math.hypot(1, slope(s)); }
  // Length along the surface, for cutting the sheet flat.
  function arc(s0, s1) {
    var n = 4000, d = (s1 - s0) / n, sum = 0, i;
    for (i = 0; i < n; i++) sum += Math.hypot(1, slope(s0 + (i + 0.5) * d)) * d;
    return sum;
  }

  // ------------------------------------------------------------- shapes ---
  function bytes(b64) {
    if (node) return new Uint8Array(Buffer.from(b64, 'base64'));
    var s = atob(b64), u = new Uint8Array(s.length), i;
    for (i = 0; i < s.length; i++) u[i] = s.charCodeAt(i);
    return u;
  }
  function u16(b64) {
    var u = bytes(b64), a = new Array(u.length / 2), i;
    for (i = 0; i < a.length; i++) a[i] = u[2 * i] | (u[2 * i + 1] << 8);
    return a;
  }
  function unpack(d) {
    var v = u16(d.v), ix = u16(d.i), t = new Array(ix.length * 3), i, c;
    for (i = 0; i < ix.length; i++)
      for (c = 0; c < 3; c++) t[3 * i + c] = v[3 * ix[i] + c] / 100 + d.o[c];
    return t;
  }
  function map(t, f) {
    var out = new Array(t.length), i, q;
    for (i = 0; i < t.length; i += 3) {
      q = f(t[i], t[i + 1], t[i + 2]);
      out[i] = q[0]; out[i + 1] = q[1]; out[i + 2] = q[2];
    }
    return out;
  }
  // Mirroring turns a mesh inside out, so swap two corners of each triangle.
  function mirrorX(t) {
    var m = map(t, function (x, y, z) { return [-x, y, z]; }), i, c, k;
    for (i = 0; i < m.length; i += 9)
      for (c = 0; c < 3; c++) {
        k = m[i + 3 + c]; m[i + 3 + c] = m[i + 6 + c]; m[i + 6 + c] = k;
      }
    return m;
  }

  // How each kind lies on the bed. All of these are turns, not mirrors, and
  // each puts a flat face down with nothing hanging in the air.
  var LAY = {
    ramp:   function (x, y, z) { return [x, y, z]; },
    rail:   function (x, y, z) { return [x, -z, y]; },      // on its outer wall
    rib:    function (x, y, z) { return [y, z, x]; },       // flat on its side
    splice: function (x, y, z) { return [x, z, -y]; }       // on its inner face
  };
  // The settings the stress tests assumed. They are part of the strength, so
  // they travel with each part instead of being left to a slider.
  var PRINT = {
    ramp:   { wallLoops: 4, infill: 0.15, topLayers: 10 },
    rail:   { wallLoops: 5, infill: 0.40, topLayers: 6 },
    rib:    { wallLoops: 5, infill: 0.40, topLayers: 6 },
    splice: { wallLoops: 4, infill: 0.40, topLayers: 6 }
  };
  // Not adaptive cubic, which thins out in the middle of a part, and not
  // combined layers: 40% here has to mean 40% everywhere. Plain cubic does that
  // in straight moves; gyroid is as even but far slower to print.
  var SETTINGS = { layerHeight: 0.2, wallLoops: 5, topLayers: 6, bottomLayers: 4,
                   infill: 0.40, infillPattern: 'cubic', combineInfill: false,
                   material: 'PETG' };

  // [name, kind, what it is, copies, placings]. A placing is the x of the
  // part's own spot and whether it stands on the far side, turned half round.
  var LIST = [
    ['end_ramp_A',   'ramp',   'end ramp, half',      [[0, 0], [0, 1]]],
    ['end_ramp_B',   'ramp',   'end ramp, half',      [[0, 0], [0, 1]]],
    ['end_rail_A',   'rail',   'end side rail',       [[0, 0], [0, 1]]],
    ['end_rail_B',   'rail',   'end side rail',       [[0, 0], [0, 1]]],
    ['middle_rail',  'rail',   'middle side rail',    [[0, 0], [0, 1]]],
    ['rib_short_A',  'rib',    'short rib, half',     [[-214.3, 0], [214.3, 1]]],
    ['rib_short_B',  'rib',    'short rib, half',     [[214.3, 0], [-214.3, 1]]],
    ['rib_middle_A', 'rib',    'middle rib, half',    [[-128.6, 0], [128.6, 1]]],
    ['rib_middle_B', 'rib',    'middle rib, half',    [[128.6, 0], [-128.6, 1]]],
    ['rib_tall_A',   'rib',    'tall rib, half',      [[-42.9, 0], [42.9, 1]]],
    ['rib_tall_B',   'rib',    'tall rib, half',      [[42.9, 0], [-42.9, 1]]],
    ['splice',       'splice', 'splice plate',        [[-90, 0], [90, 0], [-90, 1], [90, 1]]]
  ];

  // The sheet as it lies once bent. Drawn, never printed.
  function sheetMesh() {
    var t = [], n = 80, i, y0 = (SIZE.hillWidth - SIZE.sheetWidth) / 2;
    var y1 = SIZE.hillWidth - y0, s1 = SIZE.hillLength - SHEET_FROM;
    function quad(a, b, c, d) {
      [a, b, c, a, c, d].forEach(function (p) { t.push(p[0], p[1], p[2]); });
    }
    for (i = 0; i < n; i++) {
      var a = SHEET_FROM + (s1 - SHEET_FROM) * i / n;
      var b = SHEET_FROM + (s1 - SHEET_FROM) * (i + 1) / n;
      var ta = top(a), tb = top(b), ba = under(a), bb = under(b);
      quad([a,y0,ta], [b,y0,tb], [b,y1,tb], [a,y1,ta]);
      quad([a,y0,ba], [a,y1,ba], [b,y1,bb], [b,y0,bb]);
      quad([a,y0,ba], [b,y0,bb], [b,y0,tb], [a,y0,ta]);
      quad([a,y1,ba], [a,y1,ta], [b,y1,tb], [b,y1,bb]);
    }
    var L = SHEET_FROM;
    quad([L,y0,under(L)], [L,y0,top(L)], [L,y1,top(L)], [L,y1,under(L)]);
    quad([s1,y0,under(s1)], [s1,y1,under(s1)], [s1,y1,top(s1)], [s1,y0,top(s1)]);
    return t;
  }

  var built = null;
  function build() {
    if (built) return built;
    var shape = {};
    Object.keys(DATA).forEach(function (k) { shape[k] = unpack(DATA[k]); });
    shape.end_ramp_B = mirrorX(shape.end_ramp_A);
    shape.end_rail_B = mirrorX(shape.end_rail_A);
    var parts = LIST.map(function (l) {
      var own = shape[l[0]];
      return {
        name: l[0], kind: l[1], what: l[2], qty: l[3].length, print: PRINT[l[1]],
        tris: map(own, LAY[l[1]]),
        placed: l[3].map(function (p) {
          return { side: p[1], tris: map(own, function (x, y, z) {
            return p[1] ? [HALF + p[0] - x, SIZE.hillWidth / 2 - y, z]
                        : [HALF + p[0] + x, SIZE.hillWidth / 2 + y, z];
          }) };
        })
      };
    });
    built = {
      params: Object.assign({}, SIZE), parts: parts, sheetTris: sheetMesh(),
      count: parts.reduce(function (n, q) { return n + q.qty; }, 0),
      sheet: { length: Math.round(arc(SHEET_FROM, SIZE.hillLength - SHEET_FROM)),
               width: SIZE.sheetWidth, thick: SIZE.sheet,
               screwFromEnd: arc(SHEET_FROM, SCREW_AT), screwY: SCREW_Y.slice() },
      hardware: { button: 60, flat: 8, inserts: 68 }
    };
    return built;
  }

  // Everything the viewport draws. `out` is the way a part moves when exploded.
  function parts(r) {
    var list = [];
    r.parts.forEach(function (q) {
      q.placed.forEach(function (pl, n) {
        var side = pl.side ? 1 : -1, x = 0, i, away;
        for (i = 0; i < pl.tris.length; i += 3) x += pl.tris[i];
        x = x / (pl.tris.length / 3) < HALF ? -1 : 1;
        away = q.kind === 'ramp' ? [x * 110, side * 20, 0]
             : q.kind === 'rail' ? [q.name === 'middle_rail' ? 0 : x * 30, side * 110, 0]
             : q.kind === 'splice' ? [0, side * 45, 0]
             : [0, side * 12, 70];
        list.push({ name: q.name + (q.qty > 1 ? ' ' + (n + 1) : ''), tris: pl.tris,
                    ci: q.kind === 'rail' ? 3 : q.kind === 'splice' ? 2 : 0,
                    kind: q.kind, out: away });
      });
    });
    list.push({ name: 'plywood deck', tris: r.sheetTris, ci: 1, sheet: true });
    return list;
  }

  // Measured by slicing the finished project in Bambu Studio for an X1 Carbon,
  // since the parts and their settings never change.
  var MEASURED = { grams: 2892, hours: 74.7, flow: 11 };
  function estimate(flow) {
    return { grams: MEASURED.grams,
             hours: MEASURED.hours * MEASURED.flow / Math.max(1, flow || MEASURED.flow) };
  }

  var api = { SIZE: SIZE, SETTINGS: SETTINGS, build: build, parts: parts,
              estimate: estimate, top: top, under: under, slope: slope };

  if (node) module.exports = api;
  else root.BikeRampDeck = api;
})(this);
