(function () {
  'use strict';
  var BR = window.BikeRamp;
  var DK = window.BikeRampDeck;
  var TMF = window.BikeRamp3MF;

  // ------------------------------------------------------------------ state --
  var state = null, result = null;

  var PRESETS = {
    'First hill':  { shape:'roller', hillLength:600, hillWidth:300, hillHeight:45,
                     humps:1, bevelRun:40 },
    'Taller':      { shape:'roller', hillLength:800, hillWidth:340, hillHeight:70,
                     humps:1, bevelRun:40 },
    'Camel back':  { shape:'roller', hillLength:1000, hillWidth:300, hillHeight:50,
                     humps:2, bevelRun:40 },
    'Medium':      { shape:'roller', hillLength:920, hillWidth:330, hillHeight:90,
                     humps:1, crestFlat:30, bevelRun:40 },
    'Up (med)':    { shape:'rise', hillLength:445, hillWidth:330, hillHeight:90,
                     bevelRun:40 },
    'Flat (med)':  { shape:'flat', hillLength:400, hillWidth:330, hillHeight:90,
                     bevelRun:40 },
    'Down (med)':  { shape:'fall', hillLength:445, hillWidth:330, hillHeight:90,
                     bevelRun:40 },
    'Wide & low':  { shape:'roller', hillLength:700, hillWidth:480, hillHeight:35,
                     humps:1, bevelRun:40 },
    'Step drop':   { shape:'drop', hillLength:500, hillWidth:300, hillHeight:50,
                     deck:150, bevelRun:40 },
    'Little jump': { shape:'kicker', hillLength:350, hillWidth:300, hillHeight:40,
                     bevelRun:40 }
  };

  var SHAPES = [
    { v:'roller', label:'Roller',
      hint:'Up and back down. Nothing to catch a wheel at either end.' },
    { v:'drop',   label:'Step drop',
      hint:'Rises, runs flat, then stops at a vertical edge. Height is the drop.' },
    { v:'kicker', label:'Curved jump',
      hint:'Curved launch, steepest at the lip, vertical behind it.' },
    { v:'rise',   label:'Module: up',
      hint:'Ground to full height, joined at the top so a flat or a down ramp ' +
           'goes straight on. A module climbs the whole height on its own, so ' +
           'use HALF the length of the roller you are matching \u2014 a 920 mm ' +
           'roller is up 445 + down 445, same slope and the same total cost.' },
    { v:'flat',   label:'Module: flat',
      hint:'A level table at full height, dovetailed both ends. Add one between ' +
           'an up and a down to make a longer table top.' },
    { v:'fall',   label:'Module: down',
      hint:'Full height back to the ground, joined at the top end. Same length ' +
           'rule as the up ramp: half the roller you are matching.' }
  ];

  // Nominal bed sizes; BED_MARGIN comes off each axis for clearance at the edge.
  // `flow` is a rough throughput class in mm^3/s -- it is what makes the time
  // estimate differ between machines, and it is meant to be corrected from a
  // real slice.
  var BED_MARGIN = 6;
  // Bambu machines keep an 18 x 28 mm patch at the front-left corner for the
  // nozzle wipe, and reserve a square for the purge / prime tower. Both read
  // from a project Bambu Studio saved, not estimated -- the tower is
  // wipe_tower_x/y with prime_tower_width.
  var BAMBU_EXCLUDE = [[0, 0, 18, 28]];
  // wipe_tower_x/y + prime_tower_width from the saved project. Reserved only
  // for a multi-filament plate -- see keepOuts.
  var TOWER = [165, 211.6, 200, 246.6];
  // Flow dynamics calibration is a separate thing from the tower: the printer
  // draws it across the FRONT EDGE before the print starts, not at the tower.
  // Read off machine_start_gcode, where the cali block runs X 18..240 at
  // Y 1..12; reserved full width with a little margin, since a part sitting in
  // it gets a set of calibration lines welded to its first layer.
  var CALI_DEPTH = 14;
  var PACK_GAP = 6;                  // between parts on a plate, and off a keep-out
  // Bambu figures are printable_area / bed_exclude_area /
  // extruder_printable_area from Bambu Studio's own machine profiles
  // (resources/profiles/BBL/machine), not spec sheets -- marketing build
  // volumes disagree with each other and with the slicer.
  //
  //   x, y     the area a part can be placed in -- what the tiling sizes to
  //   plate    the plate Studio draws and strides by, when that is bigger
  //   offX     where x starts on that plate
  //   exclude  keep-outs in plate coordinates
  //
  // Only the X1 and P1 families exclude the 18 x 28 wipe patch; every other
  // Bambu profile sets bed_exclude_area to empty.
  //
  // On the dual-nozzle machines each nozzle reaches a different strip of the
  // plate. x is where BOTH reach, so a part prints whichever nozzle holds the
  // filament -- narrower than the headline width, never out of reach.
  var DUAL = 'Width is where both nozzles reach, so a part prints whichever ' +
             'nozzle holds the filament.';
  var PRINTERS = [
    { name:'Bambu Lab X1C / X1E / X1 / P1S / P1P', bambu:true, exclude:BAMBU_EXCLUDE,
      x:256, y:256, flow:11 },
    { name:'Bambu Lab P2S',       bambu:true, x:256, y:256, flow:12 },
    { name:'Bambu Lab X2D',       bambu:true, x:235, y:256, plate:[256, 256], offX:21,
      flow:12, note:DUAL },
    { name:'Bambu Lab A1',        bambu:true, x:256, y:256, flow:9 },
    { name:'Bambu Lab A1 mini',   bambu:true, x:180, y:180, flow:9 },
    { name:'Bambu Lab A2L',       bambu:true, x:330, y:320, flow:9 },
    { name:'Bambu Lab H2S',       bambu:true, x:340, y:320, flow:12 },
    { name:'Bambu Lab H2C',       bambu:true, x:300, y:320, plate:[330, 320], offX:25,
      flow:12, note:DUAL },
    { name:'Bambu Lab H2D / H2D Pro', bambu:true, x:300, y:320, plate:[350, 320], offX:25,
      flow:12, note:DUAL },
    { name:'Bambu Lab H3C',       bambu:true, x:330, y:320, flow:12 },
    { name:'Prusa MK4S / MK4 / MK3S+',        x:250, y:210, flow:8 },
    { name:'Prusa MINI+',                     x:180, y:180, flow:5 },
    { name:'Prusa XL',                        x:360, y:360, flow:8 },
    { name:'Creality Ender 3 / V2 / S1',      x:220, y:220, flow:4 },
    { name:'Creality K1 / K1C',               x:220, y:220, flow:10 },
    { name:'Creality K1 Max',                 x:300, y:300, flow:10 },
    { name:'Voron 2.4 / Trident (350)',       x:350, y:350, flow:11 }
  ];

  // Start on the first machine in the list, so the dropdown, the bed and the
  // throughput all agree on load.
  state = Object.assign({}, BR.DEFAULTS, {
    bedX: PRINTERS[0].x - BED_MARGIN,
    bedY: PRINTERS[0].y - BED_MARGIN,
    flow: PRINTERS[0].flow,
    // Which machine, by index -- null for a custom bed. Tracked explicitly
    // because several machines share a bed size and differ in what they keep
    // clear, so the size alone cannot say which one you meant.
    printer: 0,
    spikeLen: 6, infill: 0.15, ams: false, mode: 'assembled', isolate: null,
    // Baked into the 3MF so the slicer opens with them already set.
    layerHeight: 0.2, wallLoops: 6, topLayers: 10, infillPattern: 'adaptivecubic',
    build: 'solid',                 // 'solid' | 'deck'
    bike: true,                     // scale reference in the viewport
    reserveTower: true,             // leave purge tower + cali strip free
    colours: ['#FF2E88', '#25E3D8', '#FFE14D', '#1A1728'],
    paint: 0
  });

  // Which colour a point on the surface takes, matching the bodies the download
  // splits out: body, letters, proud squares, sunk squares.
  var REGIONS = [
    { i:0, label:'Body' },
    { i:1, label:'Letters', needs:['text', 'both'] },
    { i:2, label:'Checker A', needs:['checker', 'both'] },
    { i:3, label:'Checker B', needs:['checker', 'both'] }
  ];
  function regionAt(p, x, y) {
    if (!p._decal || !p._decal.length) return 0;
    var r = BR.reliefAt(p, x, y);
    if (Math.abs(r) < 1e-9) return 0;
    if (r > p.decalRelief * 0.75) return 1;
    return r > 0 ? 2 : 3;
  }

  var DECAL_OPTS = [
    { label:'None',    v:'none' },
    { label:'Checker', v:'checker' },
    { label:'Text',    v:'text' },
    { label:'Both',    v:'both' }
  ];

  var SPIKE_OPTS = [
    { label:'None',    v:0 },
    { label:'1/4 in',  v:6 },
    { label:'1/2 in',  v:13 },
    { label:'1 in',    v:25 }
  ];

  // Haro teal, hot magenta, acid yellow -- 1988 in a spool.
  var FILAMENTS = ['#FF2E88','#25E3D8','#FFE14D','#7A45E8','#39C85B','#FF6B1A',
                   '#F2EFE4','#1A1728'];

  var CONTROLS = [
    { group:'Hill', custom:'shape', items:[
      { k:'hillLength', label:'Length',     min:120, max:2000, step:10, unit:'mm',
        hint:'Toe to toe. Longer is gentler.' },
      { k:'deck',       label:'Deck',       min:30,  max:400,  step:10, unit:'mm',
        hint:'Flat run between the top of the rise and the edge.',
        show:function () { return state.shape === 'drop'; } },
      { k:'hillWidth',  label:'Width',      min:150, max:900,  step:10, unit:'mm' },
      { k:'hillHeight', label:'Height',     min:15,  max:150,  step:1,  unit:'mm' },
      { k:'humps',      label:'Humps',      min:1,   max:4,    step:1,  unit:'',
        hint:'More than one? Add length to match, or it gets steep.',
        show:function () { return state.shape === 'roller'; } },
      { k:'crestFlat',  label:'Flat top',   min:0,   max:400,  step:10, unit:'mm',
        hint:'A level run held at each crest. The curve is squeezed into what ' +
             'is left, so a long flat makes the approach steeper \u2014 watch ' +
             'the max slope.',
        show:function () { return state.shape === 'roller'; } },
      { k:'bevelRun',   label:'Side taper', min:0,   max:250,  step:5,  unit:'mm',
        hint:'How far the sides slope down to the floor. It comes straight off ' +
             'the platform \u2014 twice this is width he cannot ride on. On a ' +
             'tall ramp the taper is steep however you set it, so it buys ' +
             'little; on a low one it is a genuinely gentle run-off.' },
      { k:'edgeLip',    label:'Toe thickness', min:1.2, max:5, step:0.2, unit:'mm',
        hint:'How thick the ramp is at its very edge. Sturdier when raised, but ' +
             'it also shrinks the fully-solid zone near the toe \u2014 so raise ' +
             'top layers with it.' }
    ]},
    { group:'Printer', custom:'printer', items:[
      { k:'fit', label:'Joint clearance', min:0.05, max:0.8, step:0.01, unit:'mm',
        hint:'Cut into each socket, per side, so twice this is the gap across a ' +
             'dovetail. 0.12 leaves a 0.24 mm bond line \u2014 enough for glue ' +
             'to wick in, tight enough that the seam mostly closes. Go below ' +
             '0.10 only if your printer is well dialled in.' }
    ]},
    { group:'Print settings', custom:'pattern', items:[
      { k:'layerHeight', label:'Layer height', min:0.08, max:0.32, step:0.02, unit:'mm',
        hint:'Baked into the 3MF.' },
      { k:'wallLoops', label:'Walls', min:2, max:8, step:1, unit:'',
        hint:'Anything he stands on wants at least 3.' },
      { k:'topLayers', label:'Top layers', min:3, max:16, step:1, unit:'',
        hint:'The pinhole fix. The low end of a solid ramp is nearly flat over ' +
             'sparse infill and needs about 10.' },
      { k:'infill', label:'Infill', min:0.05, max:0.4, step:0.01, unit:'%', pct:true }
    ]},
    { group:'Estimate', items:[
      { k:'flow', label:'Average flow', min:2, max:25, step:0.5, unit:'mm\u00b3/s',
        hint:'Set from your printer, roughly. Slice one plate and nudge this ' +
             'until the time matches \u2014 everything else then follows.' }
    ]}
  ];

  var $ = function (s, r) { return (r || document).querySelector(s); };
  var el = function (t, cls, txt) {
    var n = document.createElement(t);
    if (cls) n.className = cls;
    if (txt != null) n.textContent = txt;
    return n;
  };

  // ------------------------------------------------------------------ bike --
  // A Strider 12 Comp, to scale, so the ramp is read against the thing that has
  // to ride it. Real numbers: 12 in wheels (305 mm), 550 mm wheelbase. It is
  // posed on the ramp itself, wheels riding the surface envelope, because that
  // is what shows how little of a short hump the bike actually feels.
  var BIKE = { wheelR: 152.5, wheelW: 34, base: 550, hub: 0 };

  function bikeBox(m, a, b, w, half) {
    // a and b are [x,z] in the bike's own side view; w is the tube width in y
    var dx = b[0]-a[0], dz = b[1]-a[1], L = Math.hypot(dx,dz) || 1;
    var nx = -dz/L*half, nz = dx/L*half;
    var c = [[a[0]-nx,a[1]-nz],[b[0]-nx,b[1]-nz],[b[0]+nx,b[1]+nz],[a[0]+nx,a[1]+nz]];
    var y0 = -w/2, y1 = w/2, i;
    for (i = 1; i + 1 < 4; i++) {
      m.tri([c[0][0],y0,c[0][1]], [c[i+1][0],y0,c[i+1][1]], [c[i][0],y0,c[i][1]]);
      m.tri([c[0][0],y1,c[0][1]], [c[i][0],y1,c[i][1]], [c[i+1][0],y1,c[i+1][1]]);
    }
    for (i = 0; i < 4; i++) {
      var j = (i+1)%4;
      m.quad([c[i][0],y0,c[i][1]], [c[j][0],y0,c[j][1]],
             [c[j][0],y1,c[j][1]], [c[i][0],y1,c[i][1]]);
    }
  }
  function bikeWheel(m, cx, cz, r, w) {
    var N = 28, i, y0 = -w/2, y1 = w/2;
    for (i = 0; i < N; i++) {
      var a = i/N*Math.PI*2, b = (i+1)/N*Math.PI*2;
      var p0 = [cx+Math.cos(a)*r, cz+Math.sin(a)*r];
      var p1 = [cx+Math.cos(b)*r, cz+Math.sin(b)*r];
      m.tri([cx,y0,cz], [p1[0],y0,p1[1]], [p0[0],y0,p0[1]]);
      m.tri([cx,y1,cz], [p0[0],y1,p0[1]], [p1[0],y1,p1[1]]);
      m.quad([p0[0],y0,p0[1]], [p1[0],y0,p1[1]], [p1[0],y1,p1[1]], [p0[0],y1,p0[1]]);
    }
  }
  function meshOf() {
    var t = [];
    return { tris:t,
      tri:function(a,b,c){ t.push(a[0],a[1],a[2],b[0],b[1],b[2],c[0],c[1],c[2]); },
      quad:function(a,b,c,d){ this.tri(a,b,c); this.tri(a,c,d); } };
  }

  // "STRIDER 12 COMP" along the top tube, as raised pixels off the same 5x7
  // font the ramp decals use -- so it is legible about which bike this is.
  function bikeLabel(m, a, b, w) {
    var txt = 'STRIDER 12 COMP', F = BR.FONT;
    var chars = txt.split('').filter(function (c) { return c === ' ' || F[c]; });
    var units = chars.length * 6 - 1;
    var dx = b[0]-a[0], dz = b[1]-a[1], L = Math.hypot(dx,dz) || 1;
    var ux = dx/L, uz = dz/L;               // along the tube
    var px = Math.min(L * 0.92 / units, 3.4);
    var run = units * px, x0 = a[0] + ux*(L-run)/2, z0 = a[1] + uz*(L-run)/2;
    var lift = 9;                            // sit the cap height on the tube
    chars.forEach(function (ch, k) {
      if (ch === ' ') return;
      var rows = F[ch];
      for (var r = 0; r < 7; r++) for (var c = 0; c < 5; c++) {
        if (rows[6-r].charAt(c) !== '#') continue;
        var d = (k*6 + c) * px;
        var cx = x0 + ux*d - uz*(lift + r*px);
        var cz = z0 + uz*d + ux*(lift + r*px);
        var ex = ux*px, ez = uz*px;
        var fx = -uz*px, fz = ux*px;
        var q = [[cx,cz],[cx+ex,cz+ez],[cx+ex+fx,cz+ez+fz],[cx+fx,cz+fz]];
        var y0v = w/2, y1v = w/2 + 1.2, i;
        for (i = 1; i+1 < 4; i++) {
          m.tri([q[0][0],y0v,q[0][1]], [q[i+1][0],y0v,q[i+1][1]], [q[i][0],y0v,q[i][1]]);
          m.tri([q[0][0],y1v,q[0][1]], [q[i][0],y1v,q[i][1]], [q[i+1][0],y1v,q[i+1][1]]);
        }
        for (i = 0; i < 4; i++) {
          var j = (i+1)%4;
          m.quad([q[i][0],y0v,q[i][1]], [q[j][0],y0v,q[j][1]],
                 [q[j][0],y1v,q[j][1]], [q[i][0],y1v,q[i][1]]);
        }
      }
    });
  }

  // Highest the wheel can sit without cutting into the surface -- the same
  // envelope a real wheel rolls on, so it bridges crests instead of dipping in.
  function surfaceAt(x) {
    if (state.build === 'deck')
      return x < 0 || x > DK.SIZE.hillLength ? 0 : DK.top(x);
    var p = result.params;
    if (x < 0 || x > p.hillLength) return 0;
    return BR.profX(p, x);
  }
  function wheelCentre(xc) {
    var r = BIKE.wheelR, best = r, d;
    for (d = -r; d <= r; d += 4) {
      var z = surfaceAt(xc + d) + Math.sqrt(Math.max(0, r*r - d*d));
      if (z > best) best = z;
    }
    return best;
  }

  function bikeMesh() {
    var m = meshOf(), lm = meshOf();
    var L = result.params.hillLength;
    var xr = Math.max(0, L * 0.5 - BIKE.base * 0.5);      // straddling the middle
    var zr = wheelCentre(xr), zf = wheelCentre(xr + BIKE.base);
    var ang = Math.atan2(zf - zr, BIKE.base);
    var ca = Math.cos(ang), sa = Math.sin(ang);
    var R = BIKE.wheelR;
    // side view in bike-local coords: rear axle at origin
    var rear = [0, 0], front = [BIKE.base, 0];
    var seat = [150, 150], head = [455, 205], bar = [470, 300], sadd = [140, 235];
    var frame = meshOf();
    bikeWheel(frame, rear[0], rear[1], R, BIKE.wheelW);
    bikeWheel(frame, front[0], front[1], R, BIKE.wheelW);
    bikeBox(frame, rear, seat, 22, 11);                    // rear stay
    bikeBox(frame, seat, head, 30, 15);                    // top tube -- the label
    bikeBox(frame, head, front, 22, 11);                   // fork
    bikeBox(frame, head, bar, 20, 10);                     // steerer
    bikeBox(frame, seat, sadd, 20, 10);                    // seat post
    bikeBox(frame, [sadd[0]-80, sadd[1]], [sadd[0]+70, sadd[1]+8], 60, 12); // saddle
    var handle = meshOf();
    bikeBox(handle, [bar[0], bar[1]], [bar[0], bar[1]+6], 300, 14);         // bars
    bikeLabel(lm, seat, head, 30);

    function place(src, out) {
      for (var i = 0; i < src.length; i += 3) {
        var x = src[i], y = src[i+1], z = src[i+2];
        out.push(xr + x*ca - z*sa, y + result.params.hillWidth/2, zr + x*sa + z*ca);
      }
    }
    var body = [], label = [];
    place(frame.tris, body); place(handle.tris, body);
    place(lm.tris, label);
    return [{ name:'strider 12 comp', tris:body, ci:4, flat:true, ghost:true },
            { name:'bike label', tris:label, ci:5, flat:true, ghost:true }];
  }

  // ------------------------------------------------------------- geometry ---
  // The plywood ramp. One tested size, so only the printer matters here. The
  // plywood is drawn so the ramp reads as the finished thing.
  function rebuildDeck() {
    var d = DK.build();
    var tiles = DK.parts(d).map(function (q, i) {
      return { name: q.name, tris: q.tris, i: i, j: 0, ci: q.ci, flat: true,
               kind: q.kind, out: q.out, sheet: !!q.sheet, m: BR.measure(q.tris) };
    });
    result = {
      params: Object.assign({}, state, d.params), deck: d, tiles: tiles,
      tiling: { nx: tiles.length, ny: 1, px: d.params.hillLength, py: d.params.hillWidth },
      spikes: 0, estimate: DK.estimate(state.flow)
    };
  }

  function rebuild() {
    if (state.build === 'deck') {
      rebuildDeck();
    } else {
      result = BR.build(tileState());
      result.estimate = BR.estimate(result.total, {
        infill: state.infill, flow: state.flow, plates: result.tiles.length,
        topLayers: state.topLayers
      });
    }
    applyVisibility();
    syncShape();
    if (paintSync) paintSync();
    renderReadouts();
    renderTiles();
    gl.upload(buildBuffers());
    draw();
  }

  function tileOffset(t) {
    if (state.mode !== 'exploded' || t.ghost) return [0, 0, 0];
    // The frame comes apart the way it goes together: sides and end ramps
    // slide out, ribs lift clear.
    if (t.out) return t.out;
    var g = 55, tl = result.tiling;
    return [(t.i - (tl.nx - 1) / 2) * g, (t.j - (tl.ny - 1) / 2) * g, 0];
  }

  function visibleTiles() {
    var base = state.isolate == null ? result.tiles
      : result.tiles.filter(function (t) { return t.name === state.isolate; });
    // Exploded is for seeing the printed frame. The plywood is not printed and
    // only hides it, so drop it there.
    if (state.mode === 'exploded')
      base = base.filter(function (t) { return !t.sheet; });
    return (state.bike && state.mode !== 'exploded')
      ? base.concat(bikeMesh()) : base;
  }

  // Analytic surface normal, so the riding face shades smoothly while the cut
  // faces and the underside stay crisp. h is min(profX, profY): differencing it
  // across the fold would average the two branches and round off an edge that
  // is genuinely sharp, so pick the branch from the facet's own centre first.
  function topNormal(p, x, y, cx, cy, out) {
    var e = 0.05, gx = 0, gy = 0;
    if (BR.profX(p, cx) <= BR.profY(p, cy))
      gx = (BR.profX(p, x + e) - BR.profX(p, x - e)) / (2 * e);
    else
      gy = (BR.profY(p, y + e) - BR.profY(p, y - e)) / (2 * e);
    var m = Math.hypot(gx, gy, 1);
    out[0] = -gx / m; out[1] = -gy / m; out[2] = 1 / m;
  }

  function buildBuffers() {
    var tiles = visibleTiles(), p = result.params;
    var n = 0, i;
    for (i = 0; i < tiles.length; i++) n += tiles[i].tris.length / 3;
    var data = new Float32Array(n * 8), w = 0, nrm = [0, 0, 0];

    tiles.forEach(function (t) {
      var off = tileOffset(t);
      // The bike is a reference object: no checkerboard shading, and it stays
      // put when the parts explode.
      var shade = t.ghost ? 1
        : 1 - ((t.i + t.j) % 2) * (state.mode === 'exploded' ? 0.07 : 0.025);
      var tr = t.tris;
      for (var k = 0; k < tr.length; k += 9) {
        var ax=tr[k],ay=tr[k+1],az=tr[k+2],bx=tr[k+3],by=tr[k+4],bz=tr[k+5],
            cx=tr[k+6],cy=tr[k+7],cz=tr[k+8];
        var ux=bx-ax,uy=by-ay,uz=bz-az,vx=cx-ax,vy=cy-ay,vz=cz-az;
        var fx=uy*vz-uz*vy, fy=uz*vx-ux*vz, fz=ux*vy-uy*vx;
        var m = Math.hypot(fx,fy,fz) || 1;
        var smooth = fz / m > 0.15 && !t.flat;
        var mx = (ax + bx + cx) / 3, my = (ay + by + cy) / 3;
        // By plan position, so a raised letter carries its own colour down its
        // sides as well as across its face. Downward faces are excluded: the
        // lookup has no z, so without this the flat underside picks up the
        // pattern of whatever decal happens to sit above it.
        var ci = t.ci != null ? t.ci
               : fz / m < -0.15 ? 0 : regionAt(p, mx, my);
        for (var v = 0; v < 3; v++) {
          var x=tr[k+v*3], y=tr[k+v*3+1], z=tr[k+v*3+2];
          if (smooth) topNormal(p, x, y, mx, my, nrm);
          else { nrm[0]=fx/m; nrm[1]=fy/m; nrm[2]=fz/m; }
          data[w++]=x+off[0]; data[w++]=y+off[1]; data[w++]=z+off[2];
          data[w++]=nrm[0]; data[w++]=nrm[1]; data[w++]=nrm[2];
          data[w++]=shade; data[w++]=ci;
        }
      }
    });

    var bb = [Infinity,Infinity,Infinity,-Infinity,-Infinity,-Infinity];
    for (i = 0; i < w; i += 8)
      for (var d = 0; d < 3; d++) {
        if (data[i+d] < bb[d]) bb[d] = data[i+d];
        if (data[i+d] > bb[3+d]) bb[3+d] = data[i+d];
      }
    return { data: data, count: n, bbox: bb };
  }

  function gridLines() {
    var p = state, pad = 150, s = 100;
    var x0 = Math.floor(-pad / s) * s, x1 = Math.ceil((p.hillLength + pad) / s) * s;
    var y0 = Math.floor(-pad / s) * s, y1 = Math.ceil((p.hillWidth + pad) / s) * s;
    var v = [], x, y;
    for (x = x0; x <= x1; x += s) v.push(x, y0, -0.5, x, y1, -0.5);
    for (y = y0; y <= y1; y += s) v.push(x0, y, -0.5, x1, y, -0.5);
    return new Float32Array(v);
  }

  // ---------------------------------------------------------------- webgl ---
  var gl = (function () {
    var canvas = null, g = null, prog = null, gprog = null;
    var vbo = null, gvbo = null, count = 0, gcount = 0, bbox = null;
    var cam = { yaw: -0.86, pitch: 0.42, zoom: 1 };

    var VS = '#version 300 es\n' +
      'in vec3 aPos; in vec3 aNrm; in float aShade; in float aCi;\n' +
      'uniform mat4 uMVP;\n' +
      'out vec3 vN; out float vS; flat out int vCi;\n' +
      'void main(){ vN=aNrm; vS=aShade; vCi=int(aCi+0.5);\n' +
      '  gl_Position=uMVP*vec4(aPos,1.0); }';
    var FS = '#version 300 es\nprecision highp float;\n' +
      'in vec3 vN; in float vS; flat in int vCi;\n' +
      'uniform vec3 uColor[6];\n' +
      'out vec4 o;\n' +
      'void main(){\n' +
      '  vec3 n=normalize(vN);\n' +
      '  float key=max(dot(n,normalize(vec3(-0.35,-0.75,0.78))),0.0);\n' +
      '  float rim=max(dot(n,normalize(vec3(0.75,0.5,0.15))),0.0);\n' +
      '  float sky=0.5+0.5*n.z;\n' +
      '  float fill=max(-n.z,0.0);\n' +
      '  vec3 base=uColor[vCi];\n' +
      '  vec3 c=base*(0.26+0.62*key+0.20*sky+0.20*fill)+vec3(0.10)*rim*0.5;\n' +
      '  o=vec4(clamp(c*vS,0.0,1.0),1.0);\n' +
      '}';
    var GVS = '#version 300 es\nin vec3 aPos; uniform mat4 uMVP;\n' +
      'void main(){ gl_Position=uMVP*vec4(aPos,1.0); }';
    var GFS = '#version 300 es\nprecision mediump float; uniform vec4 uC; out vec4 o;\n' +
      'void main(){ o=uC; }';

    function shader(src, type) {
      var s = g.createShader(type);
      g.shaderSource(s, src); g.compileShader(s);
      if (!g.getShaderParameter(s, g.COMPILE_STATUS)) throw new Error(g.getShaderInfoLog(s));
      return s;
    }
    function program(vs, fs) {
      var p = g.createProgram();
      g.attachShader(p, shader(vs, g.VERTEX_SHADER));
      g.attachShader(p, shader(fs, g.FRAGMENT_SHADER));
      g.linkProgram(p);
      if (!g.getProgramParameter(p, g.LINK_STATUS)) throw new Error(g.getProgramInfoLog(p));
      return p;
    }

    function mul(a, b) {
      var o = new Float32Array(16);
      for (var i = 0; i < 4; i++) for (var j = 0; j < 4; j++) {
        var s = 0;
        for (var k = 0; k < 4; k++) s += a[k * 4 + j] * b[i * 4 + k];
        o[i * 4 + j] = s;
      }
      return o;
    }
    function perspective(fov, asp, n, f) {
      var t = 1 / Math.tan(fov / 2);
      return new Float32Array([t/asp,0,0,0, 0,t,0,0, 0,0,(f+n)/(n-f),-1, 0,0,2*f*n/(n-f),0]);
    }
    function lookAt(e, c, u) {
      var z = [e[0]-c[0], e[1]-c[1], e[2]-c[2]];
      var zl = Math.hypot(z[0],z[1],z[2]); z = z.map(function (v) { return v/zl; });
      var x = [u[1]*z[2]-u[2]*z[1], u[2]*z[0]-u[0]*z[2], u[0]*z[1]-u[1]*z[0]];
      var xl = Math.hypot(x[0],x[1],x[2]) || 1; x = x.map(function (v) { return v/xl; });
      var y = [z[1]*x[2]-z[2]*x[1], z[2]*x[0]-z[0]*x[2], z[0]*x[1]-z[1]*x[0]];
      return new Float32Array([
        x[0],y[0],z[0],0, x[1],y[1],z[1],0, x[2],y[2],z[2],0,
        -(x[0]*e[0]+x[1]*e[1]+x[2]*e[2]),
        -(y[0]*e[0]+y[1]*e[1]+y[2]*e[2]),
        -(z[0]*e[0]+z[1]*e[1]+z[2]*e[2]), 1]);
    }

    function mvp() {
      var c = [(bbox[0]+bbox[3])/2, (bbox[1]+bbox[4])/2, (bbox[2]+bbox[5])/2];
      var r = Math.max(bbox[3]-bbox[0], bbox[4]-bbox[1], bbox[5]-bbox[2]) * 0.62 + 40;
      var d = r * 2.9 * cam.zoom;
      var cp = Math.cos(cam.pitch);
      var e = [c[0]+d*cp*Math.cos(cam.yaw), c[1]+d*cp*Math.sin(cam.yaw), c[2]+d*Math.sin(cam.pitch)];
      var asp = canvas.width / Math.max(1, canvas.height);
      // Tight frustum: the joints are 0.35mm apart and need the depth precision.
      var near = Math.max(r * 0.04, d - r * 2.2), far = d + r * 2.2;
      return mul(perspective(0.72, asp, near, far), lookAt(e, c, [0,0,1]));
    }

    function css(v) {
      var s = getComputedStyle(document.documentElement).getPropertyValue(v).trim();
      var m = /^#([0-9a-f]{6})$/i.exec(s);
      if (!m) return [0.5,0.5,0.5];
      var n = parseInt(m[1], 16);
      return [(n>>16&255)/255, (n>>8&255)/255, (n&255)/255];
    }

    function resize() {
      if (!canvas) return;
      var dpr = Math.min(window.devicePixelRatio || 1, 2);
      var w = Math.round(canvas.clientWidth * dpr), h = Math.round(canvas.clientHeight * dpr);
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    }

    return {
      init: function (cv) {
        canvas = cv;
        g = cv.getContext('webgl2', { antialias: true, alpha: false });
        if (!g) return false;
        prog = program(VS, FS); gprog = program(GVS, GFS);
        vbo = g.createBuffer(); gvbo = g.createBuffer();
        g.enable(g.DEPTH_TEST);
        g.enable(g.CULL_FACE);
        this.bindPointer();
        return true;
      },
      upload: function (b) {
        bbox = b.bbox; count = b.count;
        g.bindBuffer(g.ARRAY_BUFFER, vbo);
        g.bufferData(g.ARRAY_BUFFER, b.data, g.DYNAMIC_DRAW);
        var gd = gridLines(); gcount = gd.length / 3;
        g.bindBuffer(g.ARRAY_BUFFER, gvbo);
        g.bufferData(g.ARRAY_BUFFER, gd, g.STATIC_DRAW);
      },
      draw: function () {
        if (!g || !bbox) return;
        resize();
        var bg = css('--vp-2');
        g.viewport(0, 0, canvas.width, canvas.height);
        g.clearColor(bg[0], bg[1], bg[2], 1);
        g.clear(g.COLOR_BUFFER_BIT | g.DEPTH_BUFFER_BIT);
        var m = mvp();

        g.useProgram(gprog);
        g.uniformMatrix4fv(g.getUniformLocation(gprog, 'uMVP'), false, m);
        var gc = css('--grid');
        g.uniform4f(g.getUniformLocation(gprog, 'uC'), gc[0], gc[1], gc[2], 0.5);
        g.bindBuffer(g.ARRAY_BUFFER, gvbo);
        var gp = g.getAttribLocation(gprog, 'aPos');
        g.enableVertexAttribArray(gp);
        g.vertexAttribPointer(gp, 3, g.FLOAT, false, 12, 0);
        if (cam.pitch > -0.05) g.drawArrays(g.LINES, 0, gcount);

        g.useProgram(prog);
        g.uniformMatrix4fv(g.getUniformLocation(prog, 'uMVP'), false, m);
        var cols = new Float32Array(18);
        // In deck mode index 1 is the plywood, not a decal colour.
        var pal = state.build === 'deck'
          ? [state.colours[0], '#8A5A2E', state.colours[2], '#25E3D8']
          : state.colours;
        pal = pal.concat(['#20202A', '#F2EFE4']);   // bike frame, bike label
        for (var q = 0; q < 6; q++) {
          var n = parseInt(pal[q].slice(1), 16);
          cols[q*3] = (n>>16&255)/255; cols[q*3+1] = (n>>8&255)/255;
          cols[q*3+2] = (n&255)/255;
        }
        g.uniform3fv(g.getUniformLocation(prog, 'uColor'), cols);
        g.bindBuffer(g.ARRAY_BUFFER, vbo);
        var ap = g.getAttribLocation(prog, 'aPos'),
            an = g.getAttribLocation(prog, 'aNrm'),
            as = g.getAttribLocation(prog, 'aShade'),
            ac = g.getAttribLocation(prog, 'aCi');
        [ap, an, as, ac].forEach(function (a) { g.enableVertexAttribArray(a); });
        g.vertexAttribPointer(ap, 3, g.FLOAT, false, 32, 0);
        g.vertexAttribPointer(an, 3, g.FLOAT, false, 32, 12);
        g.vertexAttribPointer(as, 1, g.FLOAT, false, 32, 24);
        g.vertexAttribPointer(ac, 1, g.FLOAT, false, 32, 28);
        g.drawArrays(g.TRIANGLES, 0, count);
      },
      setPitch: function (v) { cam.pitch = v; },
      bindPointer: function () {
        var pts = new Map(), last = null, pinch = 0;
        canvas.addEventListener('pointerdown', function (e) {
          canvas.setPointerCapture(e.pointerId);
          pts.set(e.pointerId, [e.clientX, e.clientY]);
          last = [e.clientX, e.clientY];
        });
        canvas.addEventListener('pointermove', function (e) {
          if (!pts.has(e.pointerId)) return;
          pts.set(e.pointerId, [e.clientX, e.clientY]);
          if (pts.size >= 2) {
            var a = Array.from(pts.values());
            var d = Math.hypot(a[0][0]-a[1][0], a[0][1]-a[1][1]);
            if (pinch) cam.zoom = Math.min(3, Math.max(0.35, cam.zoom * pinch / d));
            pinch = d;
          } else if (last) {
            cam.yaw -= (e.clientX - last[0]) * 0.008;
            cam.pitch = Math.min(1.5, Math.max(-1.3, cam.pitch + (e.clientY - last[1]) * 0.006));
            last = [e.clientX, e.clientY];
          }
          draw();
        });
        var end = function (e) { pts.delete(e.pointerId); last = null; pinch = 0; };
        canvas.addEventListener('pointerup', end);
        canvas.addEventListener('pointercancel', end);
        canvas.addEventListener('wheel', function (e) {
          e.preventDefault();
          cam.zoom = Math.min(3, Math.max(0.35, cam.zoom * (1 + Math.sign(e.deltaY) * 0.1)));
          draw();
        }, { passive: false });
      }
    };
  })();

  var pending = false;
  function draw() {
    if (pending) return;
    pending = true;
    requestAnimationFrame(function () { pending = false; gl.draw(); });
  }

  // -------------------------------------------------------------- readouts --
  function slopeWord(d) {
    return d < 9 ? 'very gentle' : d < 15 ? 'gentle' : d < 21 ? 'moderate' : 'steep for a toddler';
  }
  // Parts that cannot lie flat on this bed, either way round.
  function deckTooBig(d) {
    return d.parts.filter(function (q) {
      var a = BR.measure(q.tris).size;
      return !((a[0] <= state.bedX && a[1] <= state.bedY) ||
               (a[1] <= state.bedX && a[0] <= state.bedY));
    });
  }
  function deckReadouts() {
    var d = result.deck, e = result.estimate, p = d.params, sl = 0, x;
    var big = d.parts.map(function (q) { return BR.measure(q.tris).size; })
      .reduce(function (m, a) { return a[0] > m[0] ? a : m; });
    var over = deckTooBig(d).length;
    for (x = 0; x <= p.hillLength; x += 2)
      sl = Math.max(sl, Math.atan(DK.slope(x)) * 180 / Math.PI);
    $('#ro-tiles-label').textContent = 'Printed parts';
    $('#ro-tiles').innerHTML = d.count +
      '<span class="sub">4 ends, 6 rails, 12 rib halves, 4 splices</span>';
    $('#ro-largest-label').textContent = 'Longest part';
    $('#ro-largest').innerHTML =
      big.map(function (v) { return Math.round(v); }).join(' \u00d7 ') +
      ' <span class="tag ' + (over ? 'crit' : 'ok') + '">' +
      (over ? 'too big for this bed' : 'fits') + '</span>';
    $('#ro-slope-label').textContent = 'Max slope';
    $('#ro-slope').innerHTML = sl.toFixed(1) + '\u00b0' +
      '<span class="sub">' + slopeWord(sl) + '</span>';
    $('#ro-flat').innerHTML = p.between +
      '<span class="sub">mm, ' + p.kerb + ' mm lip</span>';
    $('#ro-filament').innerHTML = (e.grams / 1000).toFixed(2) +
      '<span class="sub">kg PETG</span>';
    $('#ro-time').innerHTML = '\u2248' + Math.round(e.hours) + '<span class="sub">h</span>';
    $('#ro-spikes-label').textContent = 'Plywood';
    $('#ro-spikes').innerHTML = d.sheet.length + '\u00d7' + d.sheet.width +
      '<span class="sub">\u00d7 1/8 in</span>';
    $('#vp-dims').textContent = p.hillLength + ' \u00d7 ' + p.hillWidth +
      ' \u00d7 ' + p.hillHeight + ' mm';
  }

  function renderReadouts() {
    if (state.build === 'deck') { deckReadouts(); return; }
    $('#ro-tiles-label').textContent = 'Tiles';
    $('#ro-largest-label').textContent = 'Largest tile';
    $('#ro-spikes-label').textContent = 'Spikes';
    var r = result, b = r.biggest.m.size, e = r.estimate;
    var over = Math.max(b[0], b[1]) - r.params.maxPrint;
    $('#ro-tiles').innerHTML = r.tiles.length +
      '<span class="sub">' + r.tiling.nx + '\u00d7' + r.tiling.ny + ' grid</span>';
    $('#ro-largest').innerHTML =
      b.map(function (v) { return Math.round(v); }).join(' \u00d7 ') +
      ' <span class="tag ' + (r.fits ? 'ok' : 'crit') + '">' +
      (r.fits ? 'fits' : '+' + Math.ceil(over) + 'mm over') + '</span>';
    $('#ro-slope-label').textContent = r.slopeLabel;
    $('#ro-slope').innerHTML = r.slope.toFixed(1) + '\u00b0' +
      '<span class="sub">' + slopeWord(r.slope) + '</span>';
    // What he can actually ride on, which is not the width you set.
    var flat = BR.flatWidth(r.params), flank = BR.flankDeg(r.params);
    $('#ro-flat').innerHTML = Math.round(flat) +
      '<span class="sub">mm, sides ' + Math.round(flank) + '\u00b0</span>';
    $('#ro-filament').innerHTML = (e.grams / 1000).toFixed(2) +
      '<span class="sub">kg</span>';
    $('#ro-time').innerHTML = '\u2248' + Math.round(e.hours) + '<span class="sub">h</span>';
    $('#ro-spikes').innerHTML = state.spikeLen
      ? r.spikes + '<span class="sub">\u00d7 ' + state.spikeLen + 'mm</span>'
      : '<span class="sub" style="margin:0">none</span>';
    $('#vp-dims').textContent = Math.round(state.hillLength) + ' \u00d7 ' +
      Math.round(state.hillWidth) + ' \u00d7 ' + Math.round(state.hillHeight) + ' mm';
  }

  function renderTiles() {
    var box = $('#tiles');
    box.textContent = '';
    result.tiles.filter(function (t) { return !t.ghost; }).forEach(function (t) {
      var b = el('button', 'tile');
      b.type = 'button';
      b.setAttribute('aria-pressed', String(state.isolate === t.name));
      b.appendChild(el('span', 'n', t.name.replace('tile_', '')));
      b.appendChild(el('span', 'd', t.m.size.map(function (v) { return Math.round(v); })
        .join('\u00d7') + '  ' + (t.sheet ? 'plywood' : t.kind ? t.kind
          : Math.round(BR.estimate(t.m, { infill: state.infill }).grams) + 'g')));
      b.addEventListener('click', function () {
        state.isolate = state.isolate === t.name ? null : t.name;
        renderTiles(); gl.upload(buildBuffers()); draw();
      });
      box.appendChild(b);
    });
    $('#plate-note').textContent = state.isolate
      ? 'Showing ' + state.isolate + ' \u2014 click again for the whole hill'
      : 'Click a tile to isolate it';
  }

  // -------------------------------------------------------------- controls --
  var patternChips = null;
  var PATTERNS = [
    { v:'adaptivecubic', label:'Adaptive cubic' },
    { v:'gyroid',    label:'Gyroid' },
    { v:'grid',      label:'Grid' },
    { v:'honeycomb', label:'Honeycomb' },
    { v:'cubic',     label:'Cubic' }
  ];
  // Adaptive cubic keeps the chosen density next to every surface and opens
  // up only deep in the core. Sliced in Bambu Studio on the Medium ramp it is
  // 63 h and 3.3 kg against gyroid's 168 h and 5.5 kg at the old 25% -- gyroid
  // is all short curved moves, so the printer never reaches speed. The others
  // are here because the setting travels into the 3MF.
  function patternPicker() {
    var wrap = el('div', 'ctrl');
    var top = el('div', 'ctrl-top');
    top.appendChild(el('label', null, 'Infill pattern'));
    wrap.appendChild(top);
    var chips = el('div', 'chips');
    patternChips = [];
    PATTERNS.forEach(function (o) {
      var c = el('button', 'chip paint', o.label);
      c.type = 'button';
      c.setAttribute('aria-pressed', String(state.infillPattern === o.v));
      c.addEventListener('click', function () {
        state.infillPattern = o.v;
        patternChips.forEach(function (q) {
          q.el.setAttribute('aria-pressed', String(q.v === o.v));
        });
      });
      patternChips.push({ el: c, v: o.v });
      chips.appendChild(c);
    });
    wrap.appendChild(chips);
    return wrap;
  }

  var bedInputs = null, paintSync = null;

  function printerPicker() {
    var wrap = document.createDocumentFragment();
    var bx = el('input'), by = el('input');

    var pick = el('div', 'ctrl');
    var ptop = el('div', 'ctrl-top');
    var plab = el('label', null, 'Printer');
    plab.htmlFor = 'printer';
    ptop.appendChild(plab);
    var sel = el('select', 'select');
    sel.id = 'printer';
    PRINTERS.forEach(function (pr, i) {
      var o = el('option', null, pr.name + '  \u2014  ' + pr.x + '\u00d7' + pr.y + ' mm');
      o.value = String(i);
      sel.appendChild(o);
    });
    var custom = el('option', null, 'Custom');
    custom.value = 'custom';
    sel.appendChild(custom);
    sel.addEventListener('change', function () {
      if (sel.value === 'custom') return;
      var pr = PRINTERS[Number(sel.value)];
      state.printer = Number(sel.value);
      state.bedX = pr.x - BED_MARGIN;
      state.bedY = pr.y - BED_MARGIN;
      bx.value = state.bedX;
      by.value = state.bedY;
      setControl('flow', pr.flow);
      syncPrinter();
      rebuild();
    });
    pick.appendChild(ptop);
    pick.appendChild(sel);
    wrap.appendChild(pick);

    var bed = el('div', 'ctrl');
    var btop = el('div', 'ctrl-top');
    var blab = el('label', null, 'Usable bed');
    blab.htmlFor = 'bed-x';
    var val = el('div', 'ctrl-val');
    [[bx, 'bed-x', 'along the run'], [by, 'bed-y', 'across the width']]
      .forEach(function (d, i) {
        d[0].type = 'number'; d[0].id = d[1];
        d[0].min = 80; d[0].max = 700; d[0].step = 1;
        d[0].setAttribute('aria-label', 'Usable bed ' + d[2]);
        d[0].addEventListener('change', function () {
          var v = parseFloat(d[0].value);
          if (isNaN(v)) { d[0].value = i ? state.bedY : state.bedX; return; }
          v = Math.min(700, Math.max(80, v));
          d[0].value = v;
          state[i ? 'bedY' : 'bedX'] = v;
          var cur = printer();
          if (cur && (cur.x - BED_MARGIN !== state.bedX ||
                      cur.y - BED_MARGIN !== state.bedY)) state.printer = null;
          syncPrinter();
          rebuild();
        });
        val.appendChild(d[0]);
        if (!i) val.appendChild(el('span', 'x', '\u00d7'));
      });
    val.appendChild(el('span', 'u', 'mm'));
    btop.appendChild(blab); btop.appendChild(val);
    bed.appendChild(btop);
    var bedHint = el('p', 'hint');
    bed.appendChild(bedHint);
    wrap.appendChild(bed);

    bedInputs = { sel: sel, x: bx, y: by, hint: bedHint };
    return wrap;
  }

  function printer() {
    return state.printer == null ? null : PRINTERS[state.printer] || null;
  }
  // The plate Studio draws, and where the usable area starts on it. A custom
  // bed is taken as the plate itself.
  function plateSize() {
    var pr = printer();
    if (pr) return pr.plate || [pr.x, pr.y];
    return [state.bedX + BED_MARGIN, state.bedY + BED_MARGIN];
  }
  function plateOffX() {
    var pr = printer();
    return pr && pr.offX ? pr.offX : 0;
  }
  // The depth tiles are cut to. The calibration strip runs the full width of
  // the plate, so every part has to clear it whatever its size -- cutting tiles
  // to the whole bed made them exactly too deep to fit beside it, and on the
  // A1 mini, H2S and H2D the default ramp had nowhere legal to go. The 18 mm
  // wipe patch is left to the packer: it is a corner, cleared by sliding over.
  function tileBedY() {
    var pr = printer();
    if (!pr || !pr.bambu || !state.reserveTower) return state.bedY;
    return state.bedY - CALI_DEPTH - PACK_GAP;
  }
  function tileState(extra) {
    return Object.assign({}, state, { bedY: tileBedY() }, extra || {});
  }

  function syncPrinter() {
    if (!bedInputs) return;
    var hit = state.printer == null ? -1 : state.printer;
    bedInputs.sel.value = hit < 0 ? 'custom' : String(hit);
    bedInputs.x.value = state.bedX;
    bedInputs.y.value = state.bedY;
    bedInputs.hint.textContent =
      'Bed less ' + BED_MARGIN + ' mm of edge margin, along the run \u00d7 across ' +
      'the width. Tiles get turned on the plate when that saves one.' +
      (hit >= 0 && PRINTERS[hit].note ? ' ' + PRINTERS[hit].note : '');
  }

  function shapePicker() {
    var wrap = document.createDocumentFragment();
    var c = el('div', 'ctrl');
    var chips = el('div', 'chips');
    var hint = el('p', 'hint');
    SHAPES.forEach(function (sh) {
      var b = el('button', 'chip', sh.label);
      b.type = 'button';
      b.setAttribute('aria-pressed', String(state.shape === sh.v));
      b.addEventListener('click', function () {
        state.shape = sh.v;
        Array.prototype.forEach.call(chips.children, function (o) {
          o.setAttribute('aria-pressed', String(o === b));
        });
        syncInputs(); rebuild(); markPreset();
      });
      chips.appendChild(b);
    });
    c.appendChild(chips);
    c.appendChild(hint);
    wrap.appendChild(c);
    shapeChips = { chips: chips, hint: hint };
    return wrap;
  }

  var shapeChips = null;
  function syncShape() {
    if (!shapeChips) return;
    SHAPES.forEach(function (sh, i) {
      shapeChips.chips.children[i]
        .setAttribute('aria-pressed', String(state.shape === sh.v));
      if (state.shape === sh.v) shapeChips.hint.textContent = sh.hint;
    });
  }

  function spikeGroup() {
    var host = document.createDocumentFragment();
    var sg = el('div', 'group');
    sg.id = 'grp-spikes';
    sg.appendChild(el('h2', null, 'Ground spikes'));
    var schips = el('div', 'chips');
    SPIKE_OPTS.forEach(function (o) {
      var c = el('button', 'chip', o.label);
      c.type = 'button';
      c.setAttribute('aria-pressed', String(state.spikeLen === o.v));
      c.addEventListener('click', function () {
        state.spikeLen = o.v;
        Array.prototype.forEach.call(schips.children, function (q) {
          q.setAttribute('aria-pressed', String(q === c));
        });
        rebuild();
      });
      schips.appendChild(c);
    });
    sg.appendChild(schips);
    sg.appendChild(el('p', 'hint',
      'Adds one threaded socket under each tile that is thick enough, plus a ' +
      'matching screw-in spike to print. Grips grass; unscrew them for ' +
      'indoors. The flange holds the hill 3 mm off the ground.'));
    host.appendChild(sg);
    return host;

  }

  function buildControls() {
    var host = $('#controls');

    var pg = el('div', 'group');
    pg.appendChild(el('h2', null, 'Start from'));
    var chips = el('div', 'chips');
    Object.keys(PRESETS).forEach(function (name) {
      var c = el('button', 'chip', name);
      c.type = 'button';
      c.addEventListener('click', function () {
        Object.assign(state, PRESETS[name]);
        syncInputs(); rebuild(); markPreset();
      });
      c.dataset.preset = name;
      chips.appendChild(c);
    });
    pg.appendChild(chips);
    pg.id = 'grp-presets';
    host.appendChild(pg);
    host.appendChild(deckGroup());

    CONTROLS.forEach(function (grp) {
      var g = el('div', 'group');
      g.appendChild(el('h2', null, grp.group));
      if (grp.custom === 'printer') g.appendChild(printerPicker());
      if (grp.custom === 'shape') g.appendChild(shapePicker());
      if (grp.custom === 'pattern') g.appendChild(patternPicker());
      grp.items.forEach(function (it) {
        var c = el('div', 'ctrl');
        var top = el('div', 'ctrl-top');
        var lab = el('label', null, it.label);
        lab.htmlFor = 'n-' + it.k;
        var val = el('div', 'ctrl-val');
        var num = el('input');
        num.type = 'number'; num.id = 'n-' + it.k;
        num.min = it.pct ? it.min * 100 : it.min;
        num.max = it.pct ? it.max * 100 : it.max;
        num.step = it.pct ? 1 : it.step;
        val.appendChild(num);
        val.appendChild(el('span', 'u', it.unit));
        top.appendChild(lab); top.appendChild(val);

        var rng = el('input');
        rng.type = 'range'; rng.min = it.min; rng.max = it.max; rng.step = it.step;
        rng.setAttribute('aria-label', it.label);

        c.appendChild(top); c.appendChild(rng);
        if (it.hint) c.appendChild(el('p', 'hint', it.hint));
        g.appendChild(c);
        it._el = c;

        var set = function (v, from) {
          v = Math.min(it.max, Math.max(it.min, v));
          state[it.k] = v;
          if (from !== 'range') rng.value = v;
          if (from !== 'num') num.value = it.pct ? Math.round(v * 100) : v;
          rng.style.setProperty('--fill', ((v - it.min) / (it.max - it.min) * 100) + '%');
          rebuild(); markPreset();
        };
        rng.addEventListener('input', function () { set(parseFloat(rng.value), 'range'); });
        num.addEventListener('change', function () {
          var v = parseFloat(num.value);
          if (!isNaN(v)) set(it.pct ? v / 100 : v, 'num');
        });
        it._set = set;
      });
      g.id = 'grp-' + grp.group.toLowerCase().replace(/ /g, '-');
      host.appendChild(g);
      if (grp.group === 'Hill') host.appendChild(spikeGroup());
    });

    var dg = el('div', 'group');
    dg.id = 'grp-decal';
    dg.appendChild(el('h2', null, 'Decals'));
    var dchips = el('div', 'chips');
    var trow = el('div', 'ctrl');
    DECAL_OPTS.forEach(function (o) {
      var c = el('button', 'chip', o.label);
      c.type = 'button';
      c.setAttribute('aria-pressed', String(state.decal === o.v));
      c.addEventListener('click', function () {
        state.decal = o.v;
        Array.prototype.forEach.call(dchips.children, function (q) {
          q.setAttribute('aria-pressed', String(q === c));
        });
        trow.style.display = (o.v === 'text' || o.v === 'both') ? '' : 'none';
        rebuild();
      });
      dchips.appendChild(c);
    });
    dg.appendChild(dchips);

    var ttop = el('div', 'ctrl-top');
    var tlab = el('label', null, 'Says');
    tlab.htmlFor = 'decal-text';
    var tin = el('input');
    tin.type = 'text'; tin.id = 'decal-text'; tin.maxLength = 18;
    tin.className = 'text-in'; tin.value = state.decalText;
    tin.addEventListener('input', function () {
      state.decalText = tin.value.toUpperCase();
      if (tin.value !== state.decalText) tin.value = state.decalText;
      rebuild();
    });
    ttop.appendChild(tlab);
    trow.appendChild(ttop);
    trow.appendChild(tin);
    trow.style.display = (state.decal === 'text' || state.decal === 'both') ? '' : 'none';
    dg.appendChild(trow);
    dg.appendChild(el('p', 'hint',
      'Raised on the side flanks, never on the riding surface \u2014 relief under ' +
      'a wheel is a bump. A-Z, 0-9 and a few marks; the rest are dropped. ' +
      'Decals stop short of the joints so a tab still seats.'));
    host.appendChild(dg);

    var ag = el('div', 'ctrl');
    var achip = el('button', 'chip', 'Separate bodies for AMS');
    achip.type = 'button';
    achip.setAttribute('aria-pressed', String(state.ams));
    achip.addEventListener('click', function () {
      state.ams = !state.ams;
      achip.setAttribute('aria-pressed', String(state.ams));
      renderReadouts();
    });
    var awrap = el('div', 'chips');
    awrap.appendChild(achip);
    ag.appendChild(awrap);
    ag.appendChild(el('p', 'hint',
      'Adds a thin body per decal level to the download \u2014 letters, proud ' +
      'squares, sunk squares \u2014 already aligned. Load them as parts in the ' +
      'slicer and assign filaments. Decals span many layers on a slope, so ' +
      'turn on flush into object infill or the purge will cost more than the ramp.'));
    dg.appendChild(ag);

    var fg = el('div', 'group');
    fg.id = 'grp-colour';
    fg.appendChild(el('h2', null, 'Filament colours'));
    var pchips = el('div', 'chips');
    var sw = el('div', 'swatches');

    function ink(hex) {                     // legible label on any swatch
      var n = parseInt(hex.slice(1), 16);
      var l = 0.299 * (n >> 16 & 255) + 0.587 * (n >> 8 & 255) + 0.114 * (n & 255);
      return l > 150 ? '#15121F' : '#FFFFFF';
    }
    function syncPaint() {
      pchips.textContent = '';
      REGIONS.forEach(function (rg) {
        if (rg.needs && rg.needs.indexOf(state.decal) < 0) return;
        var c = el('button', 'chip paint', rg.label);
        c.type = 'button';
        c.style.background = state.colours[rg.i];
        c.style.color = ink(state.colours[rg.i]);
        c.style.borderColor = 'var(--ink)';
        c.setAttribute('aria-pressed', String(state.paint === rg.i));
        c.addEventListener('click', function () {
          state.paint = rg.i;
          syncPaint();
        });
        pchips.appendChild(c);
      });
      Array.prototype.forEach.call(sw.children, function (o) {
        o.setAttribute('aria-pressed', String(o.dataset.hex === state.colours[state.paint]));
      });
    }
    paintSync = syncPaint;

    FILAMENTS.forEach(function (hex) {
      var b = el('button', 'swatch');
      b.type = 'button';
      b.style.background = hex;
      b.dataset.hex = hex;
      b.setAttribute('aria-label', 'Paint in ' + hex);
      b.addEventListener('click', function () {
        state.colours[state.paint] = hex;
        syncPaint();
        draw();
      });
      sw.appendChild(b);
    });
    fg.appendChild(pchips);
    fg.appendChild(sw);
    fg.appendChild(el('p', 'hint',
      'Preview only \u2014 pick a region, then a colour. It matches the bodies ' +
      'the download splits out, so what you see is what you would assign in the ' +
      'slicer.'));
    host.appendChild(fg);

    var ag = el('div', 'actions');
    var d1 = el('button', 'btn primary');
    d1.type = 'button';
    d1.innerHTML = 'Download all parts <span class="k">.zip</span>';
    d1.addEventListener('click', downloadZip);
    var dk = el('button', 'btn primary');
    dk.type = 'button';
    dk.id = 'btn-kit';
    dk.innerHTML = 'Download module kit <span class="k">.3mf</span>';
    dk.title = 'Up, flat and down together in one project';
    dk.addEventListener('click', downloadKit);
    var d0 = el('button', 'btn primary');
    d0.type = 'button';
    d0.innerHTML = 'Download project <span class="k">.3mf</span>';
    d0.title = 'Every plate in one Bambu Studio project';
    d0.addEventListener('click', downloadProject);
    var d3 = el('button', 'btn');
    d3.type = 'button';
    d3.innerHTML = 'Plates separately <span class="k">.zip</span>';
    d3.title = 'One plain 3MF per plate, for other slicers';
    d3.addEventListener('click', downloadPlates);
    var d2 = el('button', 'btn');
    d2.type = 'button';
    d2.id = 'btn-scad';
    d2.innerHTML = 'Download OpenSCAD source <span class="k">.scad</span>';
    d2.addEventListener('click', downloadScad);
    ag.appendChild(dk); ag.appendChild(d0); ag.appendChild(d3);
    ag.appendChild(d1); ag.appendChild(d2);
    host.appendChild(ag);

    var f = el('p', 'foot');
    f.id = 'foot-solid';
    f.innerHTML = 'The project .3mf opens with its settings: PLA, ' +
      '<strong>10 top layers</strong>, <strong>15% adaptive cubic</strong> with ' +
      'combined infill, no supports. Slicing the STLs yourself, match those. ' +
      'The high top shell is not optional: the low end of the ramp is nearly ' +
      'flat over sparse infill and pinholes in the skin at the usual 6 layers. ' +
      'If it still pinholes, raise infill to 25% \u2014 about 5&nbsp;h and ' +
      '0.35&nbsp;kg more on a medium ramp. ' +
      '<strong>PLA indoors only</strong> \u2014 it sags ' +
      'in a hot garage or a sunny car; use PETG or ASA outdoors.';
    host.appendChild(f);

    syncInputs();
    syncPrinter();
  }

  // What the plywood option needs said up front, in place of the size controls.
  function deckGroup() {
    var g = el('div', 'group'), s = DK.build().sheet, h = DK.build().hardware;
    g.id = 'grp-deck';
    g.appendChild(el('h2', null, 'Plywood ramp'));
    [ 'One size: 920 \u00d7 330 \u00d7 90 mm. The frame was stress tested on a ' +
        'computer at this size only, so there is nothing to resize. It has not ' +
        'been tested for real.',
      'Cut one piece of 1/8 in birch plywood, ' + s.length + ' \u00d7 ' + s.width +
        ' mm, face grain along the length. It must be exterior grade with no ' +
        'voids and measure 3.0 to 3.3 mm.',
      'Also needs ' + h.button + ' M4\u00d716 button-head screws, ' + h.flat +
        ' M4\u00d712 flat-head screws, ' + h.inserts + ' M4 heat-set inserts, ' +
        '2 mm rubber sheet and grip tape.',
      'The project .3mf carries the PETG settings each part was tested with. ' +
        'Don\u2019t lower the walls or infill, and don\u2019t use PLA.',
      'The parts .zip has the cutting list and assembly steps. Leave the deck ' +
        'bent overnight and test it with an adult before a child rides, and have ' +
        'someone qualified check it.'
    ].forEach(function (t) {
      var n = el('p', 'hint', t);
      n.style.margin = '0 0 10px';
      g.appendChild(n);
    });
    return g;
  }

  function setControl(key, v) {
    CONTROLS.forEach(function (g) {
      g.items.forEach(function (it) { if (it.k === key && it._set) it._set(v); });
    });
  }

  function syncInputs() {
    CONTROLS.forEach(function (g) {
      g.items.forEach(function (it) { if (it._set) it._set(state[it.k]); });
    });
  }
  // Controls that only mean something for one shape are hidden for the others.
  // The plywood ramp comes in one tested size with its own print settings, so
  // every group but the printer is hidden rather than left to do nothing.
  function applyVisibility() {
    var deck = state.build === 'deck';
    CONTROLS.forEach(function (g) {
      g.items.forEach(function (it) {
        var on = (!it.show || it.show()) && !(deck && it.k === 'fit');
        if (it._el) it._el.style.display = on ? '' : 'none';
      });
    });
    function show(sel, on) {
      var n = document.querySelector(sel);
      if (n) n.style.display = on ? '' : 'none';
    }
    show('#btn-kit', !deck && (state.shape === 'rise' || state.shape === 'flat' ||
                               state.shape === 'fall'));
    ['#grp-presets', '#grp-hill', '#grp-print-settings', '#grp-estimate',
     '#grp-spikes', '#grp-decal', '#grp-colour', '#btn-scad', '#foot-solid']
      .forEach(function (sel) { show(sel, !deck); });
    show('#grp-deck', deck);
  }
  function markPreset() {
    document.querySelectorAll('[data-preset]').forEach(function (c) {
      var p = PRESETS[c.dataset.preset];
      var on = Object.keys(p).every(function (k) {
        return typeof p[k] === 'string' ? state[k] === p[k]
                                        : Math.abs(state[k] - p[k]) < 1e-9;
      });
      c.setAttribute('aria-pressed', String(on));
    });
  }

  // ---------------------------------------------------------------- export --
  function save(blob, name) {
    var a = document.createElement('a'), u = URL.createObjectURL(blob);
    a.href = u; a.download = name; a.click();
    setTimeout(function () { URL.revokeObjectURL(u); }, 4000);
  }

  function slug() {
    if (state.build === 'deck') return 'plywood_ramp_920x330x90';
    return 'hill_' + Math.round(state.hillLength) + 'x' + Math.round(state.hillWidth) +
           'x' + Math.round(state.hillHeight);
  }

  function readme() {
    var r = result, e = r.estimate;
    return [
      'LITTLE RIPPER -- ramp generator', '',
      'Shape       ' + (state.shape === 'drop'
        ? 'step drop -- rise, ' + state.deck + ' mm deck, then a ' +
          Math.round(state.hillHeight) + ' mm vertical edge'
        : state.shape === 'kicker'
        ? 'curved jump -- launch ramp, vertical behind the lip'
        : 'roller -- ' + state.humps + ' hump(s), up and back down'),
      'Size        ' + Math.round(state.hillLength) + ' x ' + Math.round(state.hillWidth) +
        ' x ' + Math.round(state.hillHeight) + ' mm',
      r.slopeLabel.padEnd(11) + ' ' + r.slope.toFixed(1) + ' deg (' + slopeWord(r.slope) + ')',
      'Tiles       ' + r.tiles.length + '  (' + r.tiling.nx + ' along the run x ' +
        r.tiling.ny + ' across)',
      'Largest     ' + r.biggest.m.size.map(function (v) { return Math.round(v); }).join(' x ') +
        ' mm  (bed set to ' + state.bedX + ' x ' + state.bedY + ' mm' +
        (tileBedY() < state.bedY ? ', ' + tileBedY() + ' clear of calibration' : '') + ')' +
        (r.turn ? '  -- turn it on the plate' : ''),
      'Decals      ' + (state.decal === 'none' ? 'none'
        : state.decal + (state.decal === 'checker' ? '' : ' -- "' + state.decalText + '"')),
      'Spikes      ' + (state.spikeLen
        ? r.spikes + ' sockets, ' + state.spikeLen + ' mm spike'
        : 'none'),
      'Filament    ~' + (e.grams / 1000).toFixed(2) + ' kg at ' +
        Math.round(state.infill * 100) + '% infill',
      'Print time  ~' + Math.round(e.hours) + ' h  at ' + state.flow +
        ' mm3/s average, plus 6 min a plate',
      '            (rough -- slice one plate to confirm)', '',
      'Slicing',
      '  The Bambu project (.3mf) opens with these already set:',
      '  ' + state.layerHeight + ' mm layers, ' + state.wallLoops + ' walls, ' +
        state.topLayers + ' top / 3 bottom layers, ' +
        Math.round(state.infill * 100) + '% ' + state.infillPattern +
        ', combined infill, no supports, PLA.',
      '  Slicing the STLs yourself, match them.',
      '',
      '  Adaptive cubic at 15% rather than gyroid at 25%: sliced on a medium',
      '  ramp that is 63 h and 3.3 kg instead of 168 h and 5.5 kg. Gyroid is all',
      '  short curved moves, so the printer never gets up to speed.',
      '',
      '  10 top layers is higher than usual for a reason. The low end of the',
      '  ramp is a nearly flat surface over sparse infill, the classic case for',
      '  pinholes in the top skin -- it sags between infill lines before it',
      '  closes. Print a low tile first and look at the skin. If it pinholes,',
      '  raise infill to 25% (about 5 h and 0.35 kg more on a medium ramp), and',
      '  keep Ensure vertical shell thickness on.',
      '  No supports needed. Add a ~5 mm brim; the footprints are broad and flat.',
      '  PLA indoors only. It softens around 55-60 C, so a hot garage or a sunny',
      '  car will deform it. Use PETG or ASA if it lives outside.', '',
      'Assembly',
      '  tile_IJ: I = position along the run, J = across the width.',
      '  Label each tile as it comes off the plate; they look alike and only one',
      '  arrangement is right.',
      '  Tiles drop straight down into place. The dovetails lock them horizontally,',
      '  so nothing needs sliding and any tile can go in at any time.',
      '  Sockets carry ' + state.fit.toFixed(2) + ' mm clearance per side. If a joint is',
      '  tight, pare the socket walls rather than reprinting.', '',
      'Before he rides it',
    ].concat(state.shape === 'roller' ? [] : [
      state.shape === 'drop'
        ? '  This one ends in a ' + Math.round(state.hillHeight) +
          ' mm vertical edge. Leave clear flat run-out past it,'
        : '  This one launches. Leave clear flat run-out past the lip,',
      '  and note the back of it is a wall if he rides at it the wrong way round.',
    ]).concat([
      '  The dovetails hold tiles to each other but not to the ground. On a hard',
      '  floor the whole hill will skate. Stick rubber pads underneath, run a bead',
      '  of silicone caulk on the undersides, or set it on a rubber-backed rug.',
      '  Check no tile rocks on an uneven floor.',
      '  Helmet.', ''
    ].concat(state.spikeLen ? [
      'Ground spikes',
      '  Print ' + result.spikes + ' of spike_x' + result.spikes + '.stl -- same settings,',
      '  but 4 walls and 40% infill; they are small and take the load.',
      '  Print them stud-down, exactly as oriented. No supports.',
      '  The socket is threaded to match, 3 mm pitch, 0.25 mm clearance, with a',
      '  plain lead-in at the mouth to start the screw. Wind one into each',
      '  socket by the hex flange until the flange meets the tile; they unscrew',
      '  again for indoor use.',
      '  If one binds, work it in and out once to bed the thread -- Joint',
      '  clearance is for the dovetails and will not help here.',
      '  With spikes fitted the hill stands about 3 mm off the ground.', ''
    ] : [])).join('\n');
  }

  // The plywood is the one part you cut rather than print, so it gets its own
  // file with the size in the filename.
  function deckCutSheet() {
    var s = result.deck.sheet;
    var inch = function (v) { return (v / 25.4).toFixed(2); };
    return [
      'PLYWOOD CUT LIST -- Little Ripper plywood ramp',
      '',
      '  ONE PIECE:  ' + s.length + ' x ' + s.width + ' mm',
      '              ' + inch(s.length) + ' x ' + inch(s.width) + ' in',
      '',
      '  Birch, 1/8 in (3 mm), exterior glue, no voids.',
      '  Measure it with calipers: 3.0 to 3.3 mm. Thicker jams in the 3.7 mm',
      '  groove, thinner is weaker.',
      '  Face grain MUST run along the ' + s.length + ' mm length. Across it, the',
      '  sheet will crack when it bends.',
      '',
      '  A 24 x 30 in sheet is enough if the grain runs the 30 in way. Keep the',
      '  offcuts to try in the groove of the first rail you print.',
      '',
      'SCREW HOLES, 4 at each end',
      '  ' + s.screwFromEnd.toFixed(1) + ' mm in from the end, at ' +
        s.screwY.join(' and ') + ' mm each side of the centreline.',
      '  Drill 4.5 mm with scrap wood clamped underneath. Countersink the top',
      '  only until a screw head sits just below the surface.',
      '',
      'FINISH',
      '  Sand every edge smooth. Varnish both faces, all edges and the holes.',
      '  Rub paste wax along the two long edges so it slides in.',
      ''
    ].join('\n');
  }

  function deckReadme() {
    var d = result.deck, e = result.estimate, s = d.sheet, h = d.hardware;
    return [
      'LITTLE RIPPER -- plywood ramp, 920 x 330 x 90 mm',
      '',
      'READ FIRST',
      '  The frame was stress tested on a computer, not for real. The plywood is',
      '  the weak point: a rough estimate gives it about 1.9 times the strength it',
      '  needs under a hard bump. Do the deck test below, and have someone',
      '  qualified check the ramp before a child rides it.',
      '',
      'PRINT  ' + d.count + ' parts, about ' + (e.grams / 1000).toFixed(1) +
        ' kg of PETG',
      '  Open the project .3mf in Bambu Studio and the settings come with it.',
      '  In any other slicer, set them yourself. They are part of the strength:',
      '    end ramps       4 walls, 15% cubic, 10 top layers',
      '    rails and ribs  5 walls, 40% cubic',
      '    splice plates   4 walls, 40% cubic',
      '  0.2 mm layers, no supports, laid as they come. PETG, or ASA. Not PLA.',
      '  Bin any part with splits or gaps between its layers.',
      '',
    ].concat(d.parts.map(function (q) {
      return '    ' + (q.name + '              ').slice(0, 14) + ' x' + q.qty +
             '  ' + q.what;
    })).concat([
      '',
      '  Print ONE end_rail_A first. Try a plywood offcut in its groove, and melt',
      '  a spare insert into one of the 5.6 mm holes of a splice.',
      '',
      'BUY',
      '  ' + h.button + ' M4 x 16 button-head screws',
      '  ' + h.flat + ' M4 x 12 flat-head screws',
      '  ' + h.inserts + ' M4 heat-set inserts, about 8 mm long, for a 5.6 mm hole, and spares',
      '  1/8 in birch plywood, exterior glue, no voids. See the plywood cut list',
      '  2 mm self-adhesive neoprene, 12 in wide, 5 ft',
      '  Outdoor grip tape, 12 in wide, 4 ft',
      '  Plastic-safe screw locking compound that dries on the screw, such as',
      '    Vibra-Tite VC-3. Ordinary liquid threadlocker can crack plastic.',
      '',
      'CUT THE RUBBER (mm)            CUT THE GRIP TAPE (mm)',
      '  2 of 328 x 138, end ramps      1 of 651 x 294, deck',
      '  2 of 306 x 40, their shelves   2 of 137 x 294, end ramps',
      '  6 of 286 x 20, ribs',
      '  4 of 186 x 20, end rails',
      '  2 of 178 x 20, middle rails',
      '',
      'PUT IT TOGETHER',
      '  1. Melt in the inserts: 4 in each end ramp, 3 in each rib half, 4 in',
      '     each splice. Flush and square.',
      '  2. Put locking compound on every screw and let it dry.',
      '  3. Join each A rib half to its B twin with 2 screws. Rubber underneath.',
      '  4. Each side is end_rail_A, middle_rail, end_rail_B in a line. Join them',
      '     with 2 splices on the inside. Rubber underneath.',
      '  5. Screw the ribs to one side, short, middle, tall, tall, middle, short,',
      '     with their tops leaning the way the ramp does. Two screws an end.',
      '  6. Add the other side. Fit every screw loosely, press the frame flat on',
      '     the floor, then snug them. Hard tightening pulls inserts out.',
      '  7. Lay an end_ramp_A and an end_ramp_B side by side, upside down, and',
      '     stick the wide mat across both and the narrow one under the shelf.',
      '     Same for the other end.',
      '  8. Lift one end of the frame and LOWER it over the shelf of an end ramp.',
      '     It cannot slide in from the end. Two screws from each side.',
      '  9. With a helper and eye protection, slide the plywood in from the open',
      '     end, countersinks up, until it meets the ramp. Fit 4 flat-head screws.',
      ' 10. Lower the open end over the other end ramp. Fit the side screws, clamp',
      '     the sheet down, fit the last 4 screws.',
      '',
      'TEST THE DECK',
      '  Leave it bent overnight. Then have an adult hold on to something solid and',
      '  step slowly on the middle of every gap between ribs. A crack, a crease or',
      '  a loud snap means scrap the sheet.',
      '  Stick the grip tape on only after that. Cut 10 mm holes over the screws.',
      '',
      'EVERY RIDE',
      '  Helmet on, an adult within reach: the sides are a 90 mm drop.',
      '  Flat ground, away from roads and slopes.',
      '  Roll the empty bike over first: its frame must not touch.',
      '  Check for cracks, loose screws and lifting tape.',
      '  Loose screws are a choking hazard. Count all ' + (h.button + h.flat) +
        ' when you take it apart.',
      ''
    ]).join('\n');
  }

  // Every part that gets printed, moved to the origin with its footprint, so
  // the packer can lay plates out.
  // Printable parts for any build, normalised to the origin with a footprint so
  // the packer can lay them out. `prefix` tags which module a part belongs to
  // in a kit, where three modules contribute a rib_00 each.
  function partsOf(res, isDeck, prefix, spikes) {
    var out = [], pre = prefix ? prefix + '__' : '';
    function add(name, tris, print) {
      var m = BR.measure(tris), t = tris.slice(), i;
      for (i = 0; i < t.length; i += 3) {
        t[i] -= m.min[0]; t[i + 1] -= m.min[1]; t[i + 2] -= m.min[2];
      }
      out.push({ name: pre + name, tris: t, size: m.size, print: print });
    }
    if (isDeck) {
      res.deck.parts.forEach(function (q) {
        for (var n = 1; n <= q.qty; n++) add(q.name + '_' + n, q.tris, q.print);
      });
    } else {
      res.tiles.forEach(function (t) { add(t.name, t.tris); });
      if (spikes) add('spike_x' + spikes, BR.spikeMesh(res.params));
    }
    return out;
  }

  function printableParts() {
    return partsOf(result, state.build === 'deck', null,
                   state.spikeLen && result.spikes);
  }

  // A whole kit: up, flat and down together, so one file prints the lot. Same
  // width, height and taper as the current ramp -- only the shape changes, and
  // the length applies to each module, so the assembled run is three times it.
  function kitParts() {
    var out = [];
    [['up', 'rise'], ['flat', 'flat'], ['down', 'fall']].forEach(function (m) {
      var r = BR.build(tileState({ shape: m[1] }));
      out = out.concat(partsOf(r, false, m[0], 0));
    });
    return out;
  }

  // One plain 3MF per plate, parts already arranged inside the bed. Multi-plate
  // projects are a Bambu extension with no published schema, so this stays
  // inside the part of the format that is actually specified.
  // A custom bed gets no keep-outs: we do not know what it reserves.
  function printSettings() {
    if (state.build === 'deck') return DK.SETTINGS;
    return { layerHeight: state.layerHeight, wallLoops: state.wallLoops,
             topLayers: state.topLayers, bottomLayers: 3,
             infill: state.infill, infillPattern: state.infillPattern };
  }

  // More than one filament on the plate: AMS mode splits each decal into its
  // own body precisely so you can assign it a different filament.
  function multicolour() {
    return !!(state.build !== 'deck' && state.ams && state.decal && state.decal !== 'none');
  }

  // Returned in packing coordinates, which start offX into the plate.
  // Used to bail out when a machine had no wipe patch -- which also skipped the
  // calibration strip and the prime tower, so the H2D and H2S lost both.
  function keepOuts() {
    var pr = printer();
    if (!pr || !pr.bambu) return [];
    var dx = plateOffX(), out = [];
    function plate(k) { return [k[0] - dx, k[1], k[2] - dx, k[3]]; }
    (pr.exclude || []).forEach(function (k) { out.push(plate(k)); });
    // Measured on the X1 family's start gcode. Other machines calibrate
    // elsewhere or off the plate; keeping the strip clear costs 14 mm and
    // cannot hurt a print.
    if (state.reserveTower) out.push([0, 0, state.bedX, CALI_DEPTH]);
    // The prime tower is only printed on a plate that changes filament, which
    // here means AMS bodies with decals on them. Reserving it unconditionally
    // holds back 35 mm of bed for something that never prints, and it caps the
    // usable depth at 191.6 mm -- a 200 mm tile then has nowhere legal to go,
    // and the packer used to drop it at 0,0, on top of the very areas these
    // keep-outs exist to protect.
    if (multicolour()) out.push(plate(TOWER));
    return out;
  }

  function packedPlates(parts) {
    var packed = TMF.pack(parts || printableParts(), state.bedX, state.bedY, PACK_GAP,
                          keepOuts());
    // A part with nowhere legal to go is placed at 0,0 -- inside the keep-outs.
    // Shipping that silently is worse than saying so, because it looks fine in
    // the file and fails on the plate.
    if (packed.unplaceable.length) {
      window.alert('These parts do not fit the bed with the reserved areas ' +
        'kept clear, so they have been left at the front-left corner and will ' +
        'overlap them:\n\n  ' + packed.unplaceable.join('\n  ') +
        '\n\n' + (state.build === 'deck'
          ? 'The side rails are 230 mm long and this ramp comes in one size, so ' +
            'it needs a bigger printer.'
          : 'Turn off Purge area, or reduce the width, and download again.'));
    }
    var dx = plateOffX();
    return packed.map(function (pl) {
      return pl.items.map(function (it) {
        return { name: it.part.name, tris: it.part.tris, rot: it.rot,
                 print: it.part.print,
                 at: [dx + it.at[0] + (it.rot ? it.part.size[1] : 0), it.at[1]] };
      });
    });
  }

  // Every plate in one Bambu project, which is what you actually want to open.
  function downloadProject() {
    var ps = plateSize();
    TMF.bambuProject(packedPlates(), ps[0], ps[1], printSettings()).then(function (buf) {
      save(new Blob([buf], { type: 'model/3mf' }), slug() + '.3mf');
    });
  }

  // Up, flat and down in one project. Part names carry their module, because
  // all three contribute a rib_00 and you need to know which pile it goes in.
  function downloadKit() {
    var parts = kitParts();
    var ps = plateSize();
    TMF.bambuProject(packedPlates(parts), ps[0], ps[1], printSettings()).then(function (buf) {
      save(new Blob([buf], { type: 'model/3mf' }),
           'little-ripper-module-kit-' + Math.round(state.hillWidth) + 'x' +
           Math.round(state.hillHeight) + '.3mf');
    });
  }

  // One plain 3MF per plate, for slicers that are not Bambu Studio.
  function downloadPlates() {
    var plates = packedPlates();
    var jobs = plates.map(function (objs, n) {
      return TMF.build3mf(objs.map(function (o) {
        return { name: o.name, tris: o.tris, rot: o.rot,
                 at: [o.at[0], o.at[1], 0] };
      })).then(function (buf) {
        return { name: 'plate_' + (n + 1) + '_of_' + plates.length + '.3mf',
                 data: buf };
      });
    });
    Promise.all(jobs).then(function (files) {
      var enc = new TextEncoder();
      files.push({ name: 'README.txt',
                   data: enc.encode(state.build === 'deck' ? deckReadme() : readme()) });
      save(BR.zip(files), slug() + '-plates.zip');
    });
  }

  function downloadZip() {
    var enc = new TextEncoder();
    if (state.build === 'deck') {
      var d = result.deck;
      var df = d.parts.map(function (q) {
        return { name: q.name + '_x' + q.qty + '.stl',
                 data: BR.stlBinary(q.tris, BR.measure(q.tris).min) };
      });
      df.push({ name: 'PLYWOOD-CUT-' + Math.round(d.sheet.length) + 'x' +
                      Math.round(d.sheet.width) + 'mm.txt',
                data: enc.encode(deckCutSheet()) });
      df.push({ name: 'README.txt', data: enc.encode(deckReadme()) });
      save(BR.zip(df), slug() + '.zip');
      return;
    }
    var files = result.tiles.map(function (t) {
      return { name: t.name + '.stl', data: BR.stlBinary(t.tris, t.m.min) };
    });
    if (state.spikeLen && result.spikes)
      files.push({ name: 'spike_x' + result.spikes + '.stl',
                   data: BR.stlBinary(BR.spikeMesh(state), [0, 0, 0]) });
    if (state.ams && state.decal !== 'none') {
      var lv = BR.decalLevels(result.params);
      result.tiles.forEach(function (t) {
        lv.forEach(function (L) {
          var body = BR.decalBody(result.params, result.tiling, t.i, t.j, L.rel, 0.9);
          if (body.length)
            files.push({ name: t.name + '_' + L.name + '.stl',
                         data: BR.stlBinary(body, t.m.min) });
        });
      });
    }
    files.push({ name: 'README.txt', data: enc.encode(readme()) });
    files.push({ name: 'bikeramp.scad', data: enc.encode(scadSource()) });
    save(BR.zip(files), slug() + '.zip');
  }

  function scadSource() {
    var map = {
      shape: '"' + state.shape + '"', deck: state.deck,
      decal: '"' + state.decal + '"',
      decal_text: '"' + String(state.decalText).replace(/"/g, '') + '"',
      hill_length: state.hillLength, hill_width: state.hillWidth,
      hill_height: state.hillHeight, humps: state.humps, bevel_run: state.bevelRun,
      crest_flat: state.crestFlat,
      edge_lip: state.edgeLip, bed_x: state.bedX, bed_y: tileBedY(),
      fit: state.fit, spike_len: state.spikeLen
    };
    var src = window.SCAD_SOURCE;
    Object.keys(map).forEach(function (k) {
      src = src.replace(new RegExp('^(' + k + '\\s*=\\s*)[^;]+;', 'm'), '$1' + map[k] + ';');
    });
    return src;
  }
  function downloadScad() {
    save(new Blob([scadSource()], { type: 'text/plain' }), 'bikeramp.scad');
  }

  // ------------------------------------------------------------------ boot --
  function boot() {
    var cv = $('#vp-canvas');
    if (!gl.init(cv)) {
      $('#vp').innerHTML = '<p style="padding:24px;color:var(--ink-2)">' +
        'This browser has no WebGL2, so the 3D preview is unavailable. ' +
        'The controls and downloads still work.</p>';
      return;
    }
    var tt = $('#tower-toggle');
    if (tt) tt.addEventListener('click', function () {
      state.reserveTower = !state.reserveTower;
      tt.setAttribute('aria-pressed', String(state.reserveTower));
      rebuild();                     // the strip changes how deep tiles can be
    });
    var bt = $('#bike-toggle');
    if (bt) bt.addEventListener('click', function () {
      state.bike = !state.bike;
      bt.setAttribute('aria-pressed', String(state.bike));
      gl.upload(buildBuffers()); draw();
    });
    document.querySelectorAll('[data-build]').forEach(function (b) {
      b.addEventListener('click', function () {
        if (state.build === b.dataset.build) return;
        state.build = b.dataset.build;
        state.isolate = null;
        document.querySelectorAll('[data-build]').forEach(function (o) {
          o.setAttribute('aria-pressed', String(o === b));
        });
        rebuild();
      });
    });
    document.querySelectorAll('[data-mode]').forEach(function (b) {
      b.addEventListener('click', function () {
        var was = state.mode;
        state.mode = b.dataset.mode;
        document.querySelectorAll('[data-mode]').forEach(function (o) {
          o.setAttribute('aria-pressed', String(o === b));
        });
        if (state.mode === 'underside') gl.setPitch(-0.85);
        else if (was === 'underside') gl.setPitch(0.42);
        gl.upload(buildBuffers()); draw();
      });
    });
    buildControls();
    rebuild();
    markPreset();
    window.addEventListener('resize', draw);
    // The canvas also changes size when the rail wraps or the frame is resized,
    // neither of which fires a window resize.
    if (window.ResizeObserver) new ResizeObserver(draw).observe(cv);
    if (window.matchMedia) {
      var mq = window.matchMedia('(prefers-color-scheme: dark)');
      if (mq.addEventListener) mq.addEventListener('change', draw);
    }
    new MutationObserver(draw).observe(document.documentElement,
      { attributes: true, attributeFilter: ['data-theme'] });
  }

  if (document.readyState === 'loading')
    document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
