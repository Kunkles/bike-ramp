// Verify the JS mesher against the OpenSCAD STLs, and check it is watertight.
//   node webapp/test.js
const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFileSync } = require('child_process');
const BR = require('./geom.js');

// Render straight from the OpenSCAD model so the two implementations are
// compared on the same parameters, not on stale reference files.
function scad(args) {
  const out = path.join(os.tmpdir(), 'bikeramp-check-' + process.pid + '.stl');
  execFileSync('openscad', ['-o', out, ...args,
                            path.join(__dirname, '..', 'bikeramp.scad')],
               { stdio: 'ignore' });
  const tris = readSTL(out);
  fs.unlinkSync(out);
  return BR.measure(tris);
}
function haveOpenSCAD() {
  try { execFileSync('openscad', ['--version'], { stdio: 'ignore' }); return true; }
  catch (e) { return false; }
}

const STL_DIR = path.join(__dirname, '..', 'stl');

function readSTL(file) {
  const raw = fs.readFileSync(file);
  const tris = [];
  if (raw.slice(0, 5).toString() === 'solid' && raw.slice(0, 2048).includes('facet normal')) {
    for (const ln of raw.toString().split('\n')) {
      const t = ln.trim();
      if (t.startsWith('vertex')) tris.push(...t.split(/\s+/).slice(1, 4).map(Number));
    }
  } else {
    const n = raw.readUInt32LE(80);
    for (let k = 0; k < n; k++) {
      const o = 84 + 50 * k;
      for (let v = 0; v < 3; v++)
        for (let c = 0; c < 3; c++) tris.push(raw.readFloatLE(o + 12 + v * 12 + c * 4));
    }
  }
  return tris;
}

// Stricter than watertight: every undirected edge must be shared by exactly two
// faces. Edge cancellation alone passes meshes where four faces meet on one
// edge -- which is what zero-area triangles and corner-touching blocks produce.
function nonManifold(tris) {
  const Q = 1e4, m = new Map();
  const key = (i) => [0, 1, 2].map((c) => Math.round(tris[i + c] * Q)).join(',');
  for (let i = 0; i < tris.length; i += 9) {
    const v = [key(i), key(i + 3), key(i + 6)];
    for (let e = 0; e < 3; e++) {
      const a = v[e], b = v[(e + 1) % 3];
      if (a === b) continue;
      const u = a < b ? a + '|' + b : b + '|' + a;
      m.set(u, (m.get(u) || 0) + 1);
    }
  }
  let bad = 0;
  m.forEach((n) => { if (n !== 2) bad++; });
  return bad;
}

// Every directed edge must be matched by exactly one opposite directed edge.
function watertight(tris) {
  const Q = 1e4, edges = new Map();
  const key = (i) => [0, 1, 2].map((c) => Math.round(tris[i + c] * Q)).join(',');
  let bad = 0;
  for (let i = 0; i < tris.length; i += 9) {
    const v = [key(i), key(i + 3), key(i + 6)];
    for (let e = 0; e < 3; e++) {
      const a = v[e], b = v[(e + 1) % 3];
      if (a === b) continue;
      const rev = b + '|' + a;
      if (edges.has(rev) && edges.get(rev) > 0) edges.set(rev, edges.get(rev) - 1);
      else edges.set(a + '|' + b, (edges.get(a + '|' + b) || 0) + 1);
    }
  }
  edges.forEach((n) => { bad += n; });
  return bad;
}

let fail = 0;
const ok = (cond, msg) => { if (!cond) { fail++; console.log('  FAIL ' + msg); } };

console.log('\n1. per-tile agreement with OpenSCAD (stl/)\n');
const r = BR.build({});
console.log(`   ${r.tiling.nx} x ${r.tiling.ny} tiles, slope ${r.slope.toFixed(2)} deg\n`);
console.log('   tile    JS volume   SCAD volume     delta     bbox (js)              leaks');
for (const t of r.tiles) {
  const f = path.join(STL_DIR, t.name + '.stl');
  const ref = fs.existsSync(f) ? BR.measure(readSTL(f)) : null;
  const d = ref ? (t.m.volume - ref.volume) / ref.volume * 100 : NaN;
  const leaks = watertight(t.tris);
  console.log(
    `   ${t.name}  ${(t.m.volume / 1000).toFixed(1).padStart(9)}  ` +
    `${ref ? (ref.volume / 1000).toFixed(1).padStart(11) : '          -'}  ` +
    `${ref ? (d >= 0 ? '+' : '') + d.toFixed(3) + '%' : '     -'}`.padStart(10) + '   ' +
    t.m.size.map((v) => v.toFixed(1).padStart(6)).join(' x ') + '     ' +
    String(leaks).padStart(3));
  if (ref) {
    ok(Math.abs(d) < 0.25, `${t.name} volume differs from OpenSCAD by ${d.toFixed(3)}%`);
    for (let k = 0; k < 3; k++)
      ok(Math.abs(t.m.size[k] - ref.size[k]) < 0.05,
         `${t.name} bbox axis ${k}: ${t.m.size[k].toFixed(2)} vs ${ref.size[k].toFixed(2)}`);
  }
  ok(leaks === 0, `${t.name} is not watertight (${leaks} unmatched edges)`);
}

console.log('\n2. joints mate with clearance, nowhere overlapping\n');
{
  // Uncut hill volume by direct integration of the height field.
  const p = r.params, N = 4000, M = 2000;
  let vol = 0;
  for (let a = 0; a < N; a++) {
    const x = (a + 0.5) * p.hillLength / N;
    for (let b = 0; b < M; b++) {
      const y = (b + 0.5) * p.hillWidth / M;
      vol += BR.hAt(p, x, y);
    }
  }
  vol *= (p.hillLength / N) * (p.hillWidth / M);
  const sum = r.total.volume;
  const gap = vol - sum;
  console.log(`   uncut hill      ${(vol / 1000).toFixed(1)} cm^3`);
  console.log(`   sum of tiles    ${(sum / 1000).toFixed(1)} cm^3`);
  console.log(`   clearance gap   ${(gap / 1000).toFixed(2)} cm^3`);
  ok(gap > 0, 'tiles overlap (sum exceeds the uncut hill)');
  ok(gap / vol < 0.005, 'clearance gap is implausibly large');
}

console.log('\n3. tiling holds across configurations\n');
for (const cfg of [{}, { hillHeight: 70, hillLength: 800 },
                   { humps: 2, hillLength: 1000, hillHeight: 50 },
                   { hillWidth: 450 }, { bevelRun: 0 }, { maxPrint: 180 },
                   { hillLength: 250, hillWidth: 200, hillHeight: 25 },
                   { shape: 'drop', hillLength: 500, hillHeight: 50, deck: 150 },
                   { shape: 'drop', hillLength: 300, hillHeight: 80, deck: 250,
                     spikeLen: 6 },
                   { shape: 'kicker', hillLength: 350, hillHeight: 40 },
                   { shape: 'kicker', hillLength: 250, hillHeight: 90, spikeLen: 6 },
                   { decal: 'checker' }, { decal: 'text' },
                   { decal: 'text', decalText: "OWEN'S RAMP", hillLength: 800 },
                   { decal: 'both', spikeLen: 6 },
                   { decal: 'both', shape: 'drop', hillLength: 500, hillHeight: 50 }]) {
  const b = BR.build(cfg);
  const leaks = b.tiles.reduce((s, t) => s + watertight(t.tris), 0);
  const bad = b.tiles.reduce((s, t) => s + nonManifold(t.tris), 0);
  ok(bad === 0, `${JSON.stringify(cfg)} has ${bad} non-manifold edges`);
  const big = Math.max(b.biggest.m.size[0], b.biggest.m.size[1]);
  console.log(`   ${JSON.stringify(cfg).padEnd(46)} ${b.tiles.length} tiles  ` +
              `max ${big.toFixed(0).padStart(3)}mm  slope ${b.slope.toFixed(1).padStart(4)}  ` +
              `${b.estimate.grams.toFixed(0).padStart(5)} g  leaks ${leaks}`);
  ok(leaks === 0, `${JSON.stringify(cfg)} not watertight`);
  ok(b.fits, `${JSON.stringify(cfg)} produced a tile larger than the bed`);
}

console.log('\n4. ground spikes\n');
{
  const withSpikes = BR.build({ spikeLen: 6 });
  const plain = BR.build({});
  const socket = BR.SPIKE;

  // The socket is the spike's own form pushed out by the clearance, so the two
  // must differ by exactly that everywhere the thread is full-form. A sign or
  // amplitude slip here would still print, and still be watertight, and simply
  // not screw together.
  {
    let lo = Infinity, hi = -Infinity;
    const z0 = Math.max(socket.threadLead, socket.lead);
    const z1 = socket.socketDepth - socket.threadRelief;
    for (let z = z0 + 1e-6; z < z1; z += 0.02)
      for (let a = 0; a < 360; a += 1) {
        const th = a * Math.PI / 180;
        const gap = BR.socketRadius(th, z) - BR.spikeRadius(th, z);
        lo = Math.min(lo, gap); hi = Math.max(hi, gap);
      }
    console.log(`   thread engagement  ${(z1 - socket.threadLead).toFixed(1)} mm`);
    console.log(`   radial gap         ${lo.toFixed(3)} to ${hi.toFixed(3)} mm ` +
                `(nominal ${socket.clear})`);
    ok(Math.abs(lo - socket.clear) < 1e-9 && Math.abs(hi - socket.clear) < 1e-9,
       `spike and socket forms differ: gap ranges ${lo.toFixed(3)}-${hi.toFixed(3)}`);
    // and the plain ends must be looser, never tighter
    ok(BR.socketRadius(0, 0.5) - BR.spikeRadius(0, 0.5) > socket.clear,
       'the lead-in is not relieved');
  }

  // Bore volume, integrated from the same radius function the loft is built on.
  const bore = (function () {
    const n = socket.gon, k = 0.5 * Math.sin(2 * Math.PI / n), dz = 0.005;
    let v = 0;
    for (let z = dz / 2; z < socket.socketDepth; z += dz) {
      let A = 0;
      for (let i = 0; i < n; i++)
        A += k * BR.socketRadius(2 * Math.PI * i / n, z) *
                 BR.socketRadius(2 * Math.PI * (i + 1) / n, z);
      v += A * dz;
    }
    return v;
  })();

  console.log(`   sockets            ${withSpikes.spikes} (one per tile)`);
  // The bore is lofted in 0.25 mm steps in z, so it sits a fraction proud of
  // the continuous integral no matter how fine the plan grid gets. Check it
  // lands close at every cell size rather than shrinking without limit.
  console.log('   cell   removed    threaded bore   error');
  for (const cell of [8, 3, 1.5]) {
    const a = BR.build({ cell }), b = BR.build({ cell, spikeLen: 6 });
    const removed = a.total.volume - b.total.volume, exp = b.spikes * bore;
    const err = Math.abs(removed - exp) / exp;
    console.log(`   ${String(cell).padStart(4)}   ` +
                `${(removed / 1000).toFixed(3).padStart(7)}   ` +
                `${(exp / 1000).toFixed(3).padStart(13)}   ` +
                `${(err * 100).toFixed(2).padStart(5)}%`);
    // The bore is measured by differencing two whole-model volumes, so the
    // mesh's own convergence error lands on it magnified: at cell 8 the model
    // is within 0.005% of converged, but that is 1.7% of an 11 cm^3 bore.
    // Tolerance follows the method's precision rather than pretending to
    // 0.5% where the measurement cannot deliver it.
    const tol = cell > 5 ? 0.025 : 0.005;
    ok(err < tol, `socket bore is ${(err * 100).toFixed(2)}% off at cell ${cell}mm`);
  }

  for (const t of withSpikes.tiles) {
    const leaks = watertight(t.tris);
    ok(leaks === 0, `${t.name} with a socket is not watertight (${leaks})`);
    // the socket must not break through the riding surface
    for (const q of t.spots)
      ok(BR.hAt(withSpikes.params, q[0], q[1]) >= socket.socketDepth + socket.roof - 1e-9,
         `${t.name} socket sits under only ` +
         `${(BR.hAt(withSpikes.params, q[0], q[1]) - socket.socketDepth).toFixed(1)}mm of deck`);
  }

  for (const L of [6, 13, 25]) {
    const m = BR.measure(BR.spikeMesh({ spikeLen: L }));
    const leaks = watertight(BR.spikeMesh({ spikeLen: L }));
    console.log(`   spike ${String(L).padStart(2)}mm          ` +
                `${m.size.map((v) => v.toFixed(1)).join(' x ')} mm   ` +
                `${(m.volume * 1.24e-3).toFixed(1)} g   ` +
                `${leaks === 0 ? 'sealed' : 'LEAKS ' + leaks}`);
    ok(leaks === 0, `spike ${L}mm is not watertight`);
    ok(m.size[2] > L, `spike ${L}mm is shorter than its own protrusion`);
  }
}

console.log('\n5. the riding surface follows the height field\n');
{
  // h is min(profX, profY) and folds where the two cross. A flat facet cannot
  // span that fold, so cells straddling it are split. Before that was done the
  // fold came out visibly serrated -- over a millimetre out on a 45mm hill --
  // which is what this guards.
  const cases = [
    ['default hill', {}],
    ['default + spikes', { spikeLen: 6 }],
    ['small + steep taper', { hillLength: 180, hillWidth: 160, hillHeight: 30,
                              bevelRun: 60, spikeLen: 6 }],
    ['kicker', { shape: 'kicker', hillLength: 350, hillHeight: 40 }],
    ['drop', { shape: 'drop', hillLength: 500, hillHeight: 50, deck: 150 }],
    ['tall and short', { hillHeight: 150, hillLength: 250, hillWidth: 200 }],
    ['no side taper', { bevelRun: 0 }],
    ['camel back', { humps: 2, hillLength: 1000, hillHeight: 50 }]
  ];
  for (const [label, cfg] of cases) {
    const b = BR.build(cfg), p = b.params;
    let worst = 0;
    for (const t of b.tiles) {
      const T = t.tris;
      for (let i = 0; i < T.length; i += 9) {
        const a = [T[i], T[i+1], T[i+2]], q = [T[i+3], T[i+4], T[i+5]],
              c = [T[i+6], T[i+7], T[i+8]];
        const u = [q[0]-a[0], q[1]-a[1], q[2]-a[2]], v = [c[0]-a[0], c[1]-a[1], c[2]-a[2]];
        const n = [u[1]*v[2]-u[2]*v[1], u[2]*v[0]-u[0]*v[2], u[0]*v[1]-u[1]*v[0]];
        const m = Math.hypot(n[0], n[1], n[2]) || 1;
        if (n[2] / m < 0.5) continue;                          // riding surface only
        const cx = (a[0]+q[0]+c[0])/3, cy = (a[1]+q[1]+c[1])/3;
        if (t.spots.some((sp) => Math.hypot(cx-sp[0], cy-sp[1]) < BR.SPIKE.socketR + 1))
          continue;                                            // socket, not surface
        for (const w of [[1/3,1/3,1/3],[0.5,0.5,0],[0,0.5,0.5],[0.5,0,0.5]]) {
          const x = a[0]*w[0]+q[0]*w[1]+c[0]*w[2];
          const y = a[1]*w[0]+q[1]*w[1]+c[1]*w[2];
          const z = a[2]*w[0]+q[2]*w[1]+c[2]*w[2];
          worst = Math.max(worst, Math.abs(z - BR.hAt(p, x, y)));
        }
      }
    }
    console.log(`   ${label.padEnd(22)} cell ${p.cell.toFixed(1).padStart(4)} mm   ` +
                `worst ${worst.toFixed(4)} mm`);
    ok(worst < 0.08, `${label}: surface is ${worst.toFixed(3)}mm off the height field`);
  }
}

if (!haveOpenSCAD()) {
  console.log('\n6. OpenSCAD cross-check  -- SKIPPED (openscad not on PATH)\n');
} else {
  console.log('\n6. OpenSCAD agrees on the spiked model\n');
  const cases = [
    ['tile 1,0 with socket', ['-D', 'part="tile"', '-D', 'tile_i=1', '-D', 'tile_j=0',
                              '-D', 'spike_len=6'],
     () => BR.build({ spikeLen: 6 }).tiles.find((t) => t.name === 'tile_10').m],
    ['tile 0,0 with socket', ['-D', 'part="tile"', '-D', 'tile_i=0', '-D', 'tile_j=0',
                              '-D', 'spike_len=6'],
     () => BR.build({ spikeLen: 6 }).tiles.find((t) => t.name === 'tile_00').m],
    ['spike, 13mm',          ['-D', 'part="spike"', '-D', 'spike_len=13'],
     () => BR.measure(BR.spikeMesh({ spikeLen: 13 }))],
    ['drop, tile 2,0',       ['-D', 'part="tile"', '-D', 'tile_i=2', '-D', 'tile_j=0',
                              '-D', 'shape="drop"', '-D', 'hill_length=500',
                              '-D', 'hill_height=50', '-D', 'deck=150'],
     () => BR.build({ shape: 'drop', hillLength: 500, hillHeight: 50, deck: 150 })
             .tiles.find((t) => t.name === 'tile_20').m],
    ['kicker, tile 1,0',     ['-D', 'part="tile"', '-D', 'tile_i=1', '-D', 'tile_j=0',
                              '-D', 'shape="kicker"', '-D', 'hill_length=350',
                              '-D', 'hill_height=40'],
     () => BR.build({ shape: 'kicker', hillLength: 350, hillHeight: 40 })
             .tiles.find((t) => t.name === 'tile_10').m],
    ['decal, tile 1,0',      ['-D', 'part="tile"', '-D', 'tile_i=1', '-D', 'tile_j=0',
                              '-D', 'decal="both"'],
     () => BR.build({ decal: 'both' }).tiles.find((t) => t.name === 'tile_10').m]
  ];
  for (const [label, args, jsFn] of cases) {
    const ref = scad(args), js = jsFn();
    const d = (js.volume - ref.volume) / ref.volume * 100;
    console.log(`   ${label.padEnd(22)} js ${(js.volume / 1000).toFixed(2).padStart(8)}  ` +
                `scad ${(ref.volume / 1000).toFixed(2).padStart(8)} cm^3   ` +
                `${(d >= 0 ? '+' : '') + d.toFixed(3)}%   ` +
                `bbox ${js.size.map((v) => v.toFixed(1)).join('x')}`);
    ok(Math.abs(d) < 0.6, `${label}: JS and OpenSCAD differ by ${d.toFixed(2)}%`);
    for (let k = 0; k < 3; k++)
      ok(Math.abs(js.size[k] - ref.size[k]) < 0.4,
         `${label}: bbox axis ${k} ${js.size[k].toFixed(2)} vs ${ref.size[k].toFixed(2)}`);
  }
}

console.log('\n7. decals sit on the flanks, never the riding surface\n');
{
  const b = BR.build({ decal: 'both' }), p = b.params;
  console.log(`   blocks             ${p._decal.length}`);
  // nothing raised may reach the part of the surface a wheel runs on
  let worst = 0, onDeck = 0;
  for (const r of p._decal) {
    for (let x = r[0]; x <= r[2]; x += 2)
      for (let d = r[1]; d <= r[3]; d += 2) {
        const plain = Math.min(BR.profX(p, x), BR.profY(p, d));
        const withDecal = BR.hAt(p, x, d);
        worst = Math.max(worst, withDecal - plain);
        if (BR.profY(p, d) > BR.profX(p, x)) onDeck++;      // on the profX branch
      }
  }
  console.log(`   max rise           ${worst.toFixed(2)} mm (relief is ${p.decalRelief})`);
  ok(worst <= p.decalRelief + 1e-9,
     `a decal rises ${worst.toFixed(2)}mm, more than the relief`);

  // Sunk squares must not cut the flank through to the ground.
  let lowest = Infinity;
  for (const r of p._decal) {
    if (r[4] >= 0) continue;
    for (let x = r[0]; x <= r[2]; x += 2)
      for (let d = r[1]; d <= r[3]; d += 1)
        lowest = Math.min(lowest, BR.hAt(p, x, d));
  }
  console.log(`   deepest recess     ${lowest.toFixed(2)} mm above the ground`);
  ok(lowest > 0.5, `a recess cuts the flank to ${lowest.toFixed(2)}mm`);

  // Both flanks must read the right way round from their own side.
  {
    const mid = p.hillLength / 2, probe = [];
    for (let x = mid - 40; x <= mid + 40; x += 2)
      for (let d = p.bevelRun * 0.4; d < p.bevelRun * 0.75; d += 2)
        probe.push(BR.reliefAt(p, x, d) > 0 ? 1 : 0);
    let mirrored = 0, same = 0, k = 0;
    for (let x = mid - 40; x <= mid + 40; x += 2)
      for (let d = p.bevelRun * 0.4; d < p.bevelRun * 0.75; d += 2) {
        const far = BR.reliefAt(p, p.hillLength - x, p.hillWidth - d) > 0 ? 1 : 0;
        if (far === probe[k]) same++; else mirrored++;
        k++;
      }
    console.log(`   far flank matches  ${same}/${same + mirrored} samples`);
    ok(mirrored === 0, `the far flank does not read the same way round`);
  }

  // and none of it may land on a dovetail, where it would foul the fit
  const t = BR.tiling(p);
  let onJoint = 0;
  for (const r of p._decal)
    for (let i = 1; i < t.nx; i++)
      if (r[0] < i * t.px + p.tabDepth && r[2] > i * t.px - p.tabDepth) onJoint++;
  console.log(`   blocks on a joint  ${onJoint}`);
  ok(onJoint === 0, `${onJoint} decal blocks overlap a dovetail`);
}

// ------------------------------------------------------- the plywood ramp --
{
  console.log('\nplywood ramp');
  const DK = require('./deck.js'), TMF = require('./threemf.js');
  const d = DK.build();
  ok(d.count === 26, `${d.count} printed parts, expected 26`);
  const box = {};
  for (const q of d.parts) {
    const m = BR.measure(q.tris), bad = nonManifold(q.tris);
    ok(bad === 0, `${q.name} has ${bad} bad edges`);
    // signed, so a part turned inside out by its mirror or its turn shows up
    let v = 0;
    const t = q.tris;
    for (let i = 0; i < t.length; i += 9)
      v += t[i] * (t[i+4] * t[i+8] - t[i+7] * t[i+5]) -
           t[i+1] * (t[i+3] * t[i+8] - t[i+6] * t[i+5]) +
           t[i+2] * (t[i+3] * t[i+7] - t[i+6] * t[i+4]);
    ok(v > 0, `${q.name} is inside out`);
    // flat side down: a real face on the bed, not an edge or a corner
    let area = 0;
    for (let i = 0; i < t.length; i += 9)
      if ([2, 5, 8].every((k) => Math.abs(t[i + k] - m.min[2]) < 0.011))
        area += Math.abs((t[i+3]-t[i]) * (t[i+7]-t[i+1]) - (t[i+6]-t[i]) * (t[i+4]-t[i+1])) / 2;
    ok(area > 2000, `${q.name} has only ${area.toFixed(0)} mm2 on the bed`);
    for (const pl of q.placed) {
      const b = BR.measure(pl.tris);
      for (let c = 0; c < 3; c++) {
        const lim = [920, 330, 100][c];
        ok(b.min[c] > -0.02 && b.min[c] + b.size[c] < lim + 0.02,
           `${q.name} sticks out of the ramp`);
      }
    }
    box[q.name] = m;
  }
  ok(d.sheet.length === 654 && d.sheet.width === 308,
     `plywood is ${d.sheet.length} x ${d.sheet.width}`);
  ok(Math.abs(DK.top(460) - 90) < 0.5, `crest is ${DK.top(460).toFixed(1)} mm`);
  // the ribs hold the sheet: each top is 0.2 mm under it, never into it
  for (const [n, s] of [['rib_short_A', 245.7], ['rib_middle_A', 331.4], ['rib_tall_A', 417.1]]) {
    let gap = 1e9;
    const p = d.parts.find((q) => q.name === n).placed[0].tris;
    for (let i = 0; i < p.length; i += 3) gap = Math.min(gap, DK.under(p[i]) - p[i + 2]);
    ok(gap > 0 && gap < 0.4, `${n} is ${gap.toFixed(2)} mm from the sheet`);
  }
  // PETG goes in the slot the parts use, and nowhere else
  const c = JSON.parse(TMF.projectSettings(DK.SETTINGS));
  const pla = JSON.parse(TMF.projectSettings(Object.assign({}, DK.SETTINGS, { material: '' })));
  ok(c.filament_type.join() === 'ABS,PETG,PLA', `filaments ${c.filament_type}`);
  ok(c.nozzle_temperature.join() === '270,270,255,255,220,220', `temps ${c.nozzle_temperature}`);
  ok(Object.keys(c).every((k) => !Array.isArray(c[k]) || c[k].length === pla[k].length),
     'a filament list changed length');
  ok(pla.filament_type.join() === 'ABS,PLA,PLA', 'PETG leaked into the PLA project');
  // each part keeps the walls and infill it was tested with
  const xml = TMF._modelSettings([d.parts.map((q) => ({ name: q.name, print: q.print }))]);
  const cfg = (n, k) => new RegExp('value="' + n + '"/>[^]*?key="' + k + '" value="([^"]*)"').exec(xml)[1];
  ok(cfg('end_ramp_A', 'wall_loops') === '4' && cfg('end_ramp_A', 'sparse_infill_density') === '15%',
     'end ramp settings');
  ok(cfg('rib_tall_A', 'wall_loops') === '5' && cfg('rib_tall_A', 'sparse_infill_density') === '40%',
     'rib settings');
  console.log(`   ${d.count} parts sealed, seated and carrying their own settings`);
}

console.log(fail ? `\n${fail} FAILURES\n` : '\nall checks passed\n');
process.exit(fail ? 1 : 0);
