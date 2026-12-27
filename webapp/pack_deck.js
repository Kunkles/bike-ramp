// Packs the plywood ramp's printed parts into deck_parts.js.
//
//   node webapp/pack_deck.js DIR
//
// DIR holds one STL per part, exported from the CAD design in assembly
// coordinates. The parts have tilted tops, sunk screw heads and insert holes,
// and it is these exact shapes that were stress tested, so the generator
// carries them as they are rather than redrawing them.
const fs = require('fs'), path = require('path');
const DIR = process.argv[2], Q = 0.01;                    // mm per step

// file in DIR -> name in deck.js. The B end ramp and end rail are mirror
// images of A, so deck.js makes them.
const PARTS = {
  ramp_near_right: 'end_ramp_A', rail_near_right: 'end_rail_A',
  rail_mid_right: 'middle_rail', splice_near_right: 'splice',
  rib_1_right: 'rib_short_A', rib_6_right: 'rib_short_B',
  rib_2_right: 'rib_middle_A', rib_5_right: 'rib_middle_B',
  rib_3_right: 'rib_tall_A', rib_4_right: 'rib_tall_B'
};

function readSTL(file) {
  const raw = fs.readFileSync(file), n = raw.readUInt32LE(80), t = [];
  for (let k = 0; k < n; k++)
    for (let v = 0; v < 9; v++) t.push(raw.readFloatLE(84 + 50 * k + 12 + v * 4));
  return t;
}
const b64 = (a) => Buffer.from(a.buffer, a.byteOffset, a.byteLength).toString('base64');

const out = {};
for (const [file, name] of Object.entries(PARTS)) {
  const t = readSTL(path.join(DIR, file + '.stl'));
  const lo = [Infinity, Infinity, Infinity];
  t.forEach((v, i) => { lo[i % 3] = Math.min(lo[i % 3], v); });
  const o = lo.map((v) => +v.toFixed(2));
  const seen = new Map(), v = [], ix = [];
  for (let i = 0; i < t.length; i += 9) {
    const tri = [0, 3, 6].map((d) => {
      const p = [0, 1, 2].map((c) => Math.round((t[i + d + c] - o[c]) / Q));
      const k = p.join();
      if (!seen.has(k)) { seen.set(k, v.length / 3); v.push(...p); }
      return seen.get(k);
    });
    if (tri[0] !== tri[1] && tri[1] !== tri[2] && tri[0] !== tri[2]) ix.push(...tri);
  }
  if (Math.max(...v) > 65535 || v.length / 3 > 65535) throw new Error(name + ' too big');
  out[name] = { o, v: b64(Uint16Array.from(v)), i: b64(Uint16Array.from(ix)) };
}
fs.writeFileSync(path.join(__dirname, 'deck_parts.js'),
  '// Written by pack_deck.js from the CAD design. Do not edit by hand.\n' +
  '(function (root) {\n  var parts = ' + JSON.stringify(out).replace(/"\},"/g, '"},\n"') +
  ';\n  if (typeof module === \'object\' && module.exports) module.exports = parts;\n' +
  '  else root.BikeRampDeckParts = parts;\n})(this);\n');
console.log(Object.keys(out).length + ' parts packed');
