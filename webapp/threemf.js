// ---------------------------------------------------------------------------
//  threemf.js -- 3MF output, one file per print plate.
//
//  A 3MF is an OPC package: a zip holding [Content_Types].xml, _rels/.rels and
//  3D/3dmodel.model. The model is XML, so geometry is text and about four times
//  the size of binary STL -- which is why entries are deflated rather than
//  stored, and why vertices are welded first.
//
//  Plates are not part of the 3MF spec. Two outputs, then:
//
//    build3mf()      a plain 3MF -- one per plate, parts arranged in the bed.
//                    Only uses what the spec defines, so any slicer takes it.
//    bambuProject()  every plate in one file, via Metadata/model_settings.config.
//                    That schema was read off a project Bambu Studio saved from
//                    these files rather than guessed at.
//
//  Runs in node (module.exports) and in the browser (window.BikeRamp3MF).
// ---------------------------------------------------------------------------
(function (root) {
  'use strict';

  // Weld identical vertices. A closed mesh shares each vertex about six ways,
  // so this is most of the file size.
  function weld(tris) {
    var map = Object.create(null), verts = [], idx = [], i, k;
    for (i = 0; i < tris.length; i += 3) {
      var x = tris[i], y = tris[i + 1], z = tris[i + 2];
      var key = Math.round(x * 1e4) + ',' + Math.round(y * 1e4) + ',' +
                Math.round(z * 1e4);
      k = map[key];
      if (k === undefined) { k = verts.length / 3; map[key] = k; verts.push(x, y, z); }
      idx.push(k);
    }
    return { verts: verts, idx: idx };
  }

  function num(v) {
    var s = v.toFixed(4);
    if (s.indexOf('.') >= 0) s = s.replace(/0+$/, '').replace(/\.$/, '');
    return s === '-0' ? '0' : s;
  }
  function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
                    .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  // objects: [{ name, tris, at:[x,y,z] }]
  function modelXml(objects) {
    var out = ['<?xml version="1.0" encoding="UTF-8"?>\n' +
      '<model unit="millimeter" xml:lang="en-US" ' +
      'xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">\n' +
      ' <resources>\n'];
    objects.forEach(function (o, n) {
      var w = weld(o.tris), i;
      out.push('  <object id="' + (n + 1) + '" type="model" name="' +
               esc(o.name) + '">\n   <mesh>\n    <vertices>\n');
      for (i = 0; i < w.verts.length; i += 3)
        out.push('     <vertex x="' + num(w.verts[i]) + '" y="' +
                 num(w.verts[i + 1]) + '" z="' + num(w.verts[i + 2]) + '"/>\n');
      out.push('    </vertices>\n    <triangles>\n');
      for (i = 0; i < w.idx.length; i += 3)
        out.push('     <triangle v1="' + w.idx[i] + '" v2="' + w.idx[i + 1] +
                 '" v3="' + w.idx[i + 2] + '"/>\n');
      out.push('    </triangles>\n   </mesh>\n  </object>\n');
    });
    out.push(' </resources>\n <build>\n');
    objects.forEach(function (o, n) {
      var a = o.at || [0, 0, 0];
      // 3MF applies [x y z 1] * M, so the basis goes in row-major and the
      // translation last. A quarter turn about z maps x->-y, y->x, which is why
      // a rotated part needs its own height added back to land in the bed.
      var m = o.rot ? '0 1 0 -1 0 0 0 0 1' : '1 0 0 0 1 0 0 0 1';
      out.push('  <item objectid="' + (n + 1) + '" transform="' + m + ' ' +
               num(a[0]) + ' ' + num(a[1]) + ' ' + num(a[2]) + '"/>\n');
    });
    out.push(' </build>\n</model>\n');
    return out.join('');
  }

  var CONTENT_TYPES =
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">\n' +
    ' <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>\n' +
    ' <Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/>\n' +
    ' <Default Extension="png" ContentType="image/png"/>\n' +
    ' <Default Extension="gcode" ContentType="text/x.gcode"/>\n' +
    '</Types>\n';

  // Studio writes these alongside the model. plate_N.json and the thumbnails
  // are slicing output and cannot be needed to open a file, but these are
  // static and cost nothing, so they go in rather than being another variable.
  // Must start with "BambuStudio-" -- see rootModel.
  var BBL_APP = 'BambuStudio-02.08.02.60';

  var SLICE_INFO =
    '<?xml version="1.0" encoding="UTF-8"?>\n<config>\n  <header>\n' +
    '    <header_item key="X-BBL-Client-Type" value="slicer"/>\n' +
    '    <header_item key="X-BBL-Client-Version" value="02.08.02.60"/>\n' +
    '  </header>\n</config>\n';

  function cutInformation(n) {
    var out = ['<?xml version="1.0" encoding="utf-8"?>\n<objects>\n'], i;
    for (i = 1; i <= n; i++)
      out.push(' <object id="' + i + '">\n' +
               '  <cut_id id="0" check_sum="1" connectors_cnt="0"/>\n </object>\n');
    out.push('</objects>\n');
    return out.join('');
  }

  var RELS =
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">\n' +
    ' <Relationship Target="/3D/3dmodel.model" Id="rel0" ' +
    'Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/>\n' +
    '</Relationships>\n';

  // ------------------------------------------------------------- packing ---
  // Shelf packing, tallest first, with a 90-degree turn allowed. Good enough
  // for parts that are mostly long thin bars, and it never overlaps.
  // `avoid` is a list of [x0,y0,x1,y1] keep-outs in bed coordinates: the X1C's
  // 18 x 28 mm front-left exclusion, and the prime tower if one is reserved.
  function pack(parts, bedX, bedY, gap, avoid) {
    var g = gap == null ? 6 : gap, keep = avoid || [];
    function clashes(x, y, w, h) {
      for (var i = 0; i < keep.length; i++) {
        var k = keep[i];
        if (x < k[2] && k[0] < x + w && y < k[3] && k[1] < y + h) return k;
      }
      return null;
    }
    // Leftmost x at a given y that clears every keep-out, or null. Sliding
    // right is not always possible -- a 242 mm part cannot get past an 18 mm
    // corner on a 250 mm bed -- so callers step the row up instead.
    function slotAt(y, w, h) {
      var x = 0, k = clashes(x, y, w, h), guard = 0;
      while (k && guard++ < 8) { x = k[2] + g; k = clashes(x, y, w, h); }
      return (k || x + w > bedX + 1e-9) ? null : x;
    }
    // Row heights a keep-out pushes us above, lowest first.
    function ledges(from) {
      var ys = [from], i;
      for (i = 0; i < keep.length; i++)
        if (keep[i][3] + g > from) ys.push(keep[i][3] + g);
      ys.sort(function (a, b) { return a - b; });
      return ys;
    }
    // bedX/bedY are the usable area already, so a part only has to fit the bed
    // itself -- the gap goes BETWEEN parts, not around the outside.
    var items = parts.map(function (p, i) {
      return { i: i, w: p.size[0], h: p.size[1], part: p };
    }).sort(function (a, b) { return Math.max(b.w, b.h) - Math.max(a.w, a.h); });

    var plates = [];
    function turns(it) {
      var t = [[it.w, it.h, false]];
      if (Math.abs(it.w - it.h) > 1e-6) t.push([it.h, it.w, true]);
      return t;
    }
    // A row's height is fixed when it is created, because the next row is
    // stacked on it immediately. Growing it here would push later parts into
    // the row above -- which is exactly what it did.
    function put(it, pl, row, w, h, rot) {
      it.at = [row.x, row.y]; it.rot = rot;
      it.pw = w; it.ph = h;                    // footprint as actually placed
      it.row = row;                            // for centring rows on each other
      row.x += w + g;
      pl.items.push(it);
    }

    items.forEach(function (it) {
      var tries = turns(it), placed = false, pi, ri, t;

      for (pi = 0; pi < plates.length && !placed; pi++)
        for (ri = 0; ri < plates[pi].rows.length && !placed; ri++)
          for (t = 0; t < tries.length && !placed; t++) {
            var row = plates[pi].rows[ri], w = tries[t][0], h = tries[t][1];
            if (h > row.h + 1e-9) continue;          // must fit the row as built
            var x = row.x, k = clashes(x, row.y, w, h), guard = 0;
            while (k && guard++ < 8) { x = k[2] + g; k = clashes(x, row.y, w, h); }
            if (k || x + w > bedX + 1e-9) continue;
            row.x = x;
            put(it, plates[pi], row, w, h, tries[t][2]);
            placed = true;
          }

      for (pi = 0; pi < plates.length && !placed; pi++)
        for (t = 0; t < tries.length && !placed; t++) {
          var pl = plates[pi], w2 = tries[t][0], h2 = tries[t][1];
          if (w2 > bedX + 1e-9) continue;
          var ys = ledges(pl.y), yi, y2 = null, x2 = null;
          for (yi = 0; yi < ys.length && x2 === null; yi++) {
            if (ys[yi] + h2 > bedY + 1e-9) continue;
            x2 = slotAt(ys[yi], w2, h2);
            if (x2 !== null) y2 = ys[yi];
          }
          if (x2 === null) continue;
          var nr = { x: x2, y: y2, h: h2 };
          pl.rows.push(nr);
          put(it, pl, nr, w2, h2, tries[t][2]);
          pl.y = y2 + h2 + g;
          placed = true;
        }

      for (t = 0; t < tries.length && !placed; t++) {
        var w3 = tries[t][0], h3 = tries[t][1];
        if (w3 > bedX + 1e-9 || h3 > bedY + 1e-9) continue;
        var ys3 = ledges(0), yj, y3 = null, x3 = null;
        for (yj = 0; yj < ys3.length && x3 === null; yj++) {
          if (ys3[yj] + h3 > bedY + 1e-9) continue;
          x3 = slotAt(ys3[yj], w3, h3);
          if (x3 !== null) y3 = ys3[yj];
        }
        if (x3 === null) continue;
        var np = { rows: [], y: 0, items: [] };
        var r0 = { x: x3, y: y3, h: h3 };
        np.rows.push(r0); plates.push(np);
        put(it, np, r0, w3, h3, tries[t][2]);
        np.y = y3 + h3 + g;
        placed = true;
      }

      if (!placed) {
        // Nowhere legal: either bigger than the bed in both orientations, or
        // boxed in by keep-outs. It lands at 0,0 -- which is INSIDE the
        // keep-outs -- so this has to be visible rather than silently shipped.
        // pack() reports it on the returned array; callers must check.
        it.oversize = true; it.at = [0, 0]; it.rot = false;
        var op = { rows: [], y: 0, items: [it], oversize: true };
        plates.push(op);
      }
    });
    // The packer fills from the front-left corner, so a plate that is not full
    // leaves everything hugging two edges, and short rows stay left-aligned
    // under long ones. Prints are more consistent nearer the middle of the bed,
    // and a tight cluster is less travel between parts, so:
    //
    //   1. slide the whole plate down/up so the stack of rows is centred, then
    //   2. centre each row across the bed, so the rows line up on each other.
    //
    // Each move is rigid over a whole row or the whole plate, so the gaps the
    // packer left are preserved and no new overlap can appear -- rows never
    // overlap in y, and shifting one in x cannot change that.
    //
    // Both shifts are clamped rather than assumed: centring can walk a part
    // into a keep-out (the prime tower sits at the back, so centring in y moves
    // toward it). Zero shift is known good, so binary-search the largest
    // fraction of the ideal shift that is still legal.
    function boxOf(it, dx, dy) {
      return [it.at[0] + dx, it.at[1] + dy,
              it.at[0] + dx + it.pw, it.at[1] + dy + it.ph];
    }
    function legal(list, dx, dy) {
      for (var i = 0; i < list.length; i++) {
        var b = boxOf(list[i], dx, dy);
        if (b[0] < -1e-9 || b[1] < -1e-9) return false;
        if (b[2] > bedX + 1e-9 || b[3] > bedY + 1e-9) return false;
        // Keep the packing gap off a keep-out as well as off it: the packer
        // does, and centring used to slide a part back until it touched.
        // Studio then refuses to slice -- "too close to exclusion area".
        if (clashes(b[0] - g, b[1] - g, b[2] - b[0] + 2 * g, b[3] - b[1] + 2 * g))
          return false;
      }
      return true;
    }
    // Largest fraction of `want` that keeps `list` legal, moving along one axis.
    function most(list, want, isY) {
      function ok(v) { return isY ? legal(list, 0, v) : legal(list, v, 0); }
      if (Math.abs(want) < 1e-9) return 0;
      if (ok(want)) return want;
      var lo = 0, hi = 1, k, mid;
      for (k = 0; k < 24; k++) {
        mid = (lo + hi) / 2;
        if (ok(want * mid)) lo = mid; else hi = mid;
      }
      return want * lo;
    }
    function span(list) {
      var a = Infinity, b = -Infinity;
      list.forEach(function (it) {
        var q = boxOf(it, 0, 0);
        if (q[0] < a) a = q[0];
        if (q[2] > b) b = q[2];
      });
      return [a, b];
    }
    function spanY(list) {
      var a = Infinity, b = -Infinity;
      list.forEach(function (it) {
        var q = boxOf(it, 0, 0);
        if (q[1] < a) a = q[1];
        if (q[3] > b) b = q[3];
      });
      return [a, b];
    }
    function shift(list, dx, dy) {
      list.forEach(function (it) { it.at = [it.at[0] + dx, it.at[1] + dy]; });
    }
    plates.forEach(function (pl) {
      if (pl.oversize || !pl.items.length) return;
      // 1. the stack of rows, vertically
      var vy = spanY(pl.items);
      shift(pl.items, 0, most(pl.items, (bedY - (vy[1] - vy[0])) / 2 - vy[0], true));
      // 2. each row, horizontally, at its final y
      var byRow = [];
      pl.items.forEach(function (it) {
        var r = byRow.filter(function (q) { return q.row === it.row; })[0];
        if (!r) { r = { row: it.row, list: [] }; byRow.push(r); }
        r.list.push(it);
      });
      byRow.forEach(function (r) {
        var vx = span(r.list);
        shift(r.list, most(r.list, (bedX - (vx[1] - vx[0])) / 2 - vx[0], false), 0);
      });
    });

    plates.unplaceable = [];
    plates.forEach(function (pl) {
      pl.items.forEach(function (it) {
        if (it.oversize) plates.unplaceable.push(it.part.name);
      });
    });
    return plates;
  }

  // ---------------------------------------------------------------- zip ----
  var CRCT = (function () {
    var t = new Uint32Array(256), c, n, k;
    for (n = 0; n < 256; n++) {
      c = n;
      for (k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
      t[n] = c >>> 0;
    }
    return t;
  })();
  function crc32(u8) {
    var c = 0xFFFFFFFF;
    for (var i = 0; i < u8.length; i++) c = CRCT[(c ^ u8[i]) & 0xFF] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
  }

  function deflate(u8) {
    if (typeof module === 'object' && module.exports)
      return Promise.resolve(new Uint8Array(require('zlib').deflateRawSync(u8)));
    if (typeof CompressionStream === 'undefined') return Promise.resolve(null);
    var cs = new CompressionStream('deflate-raw');
    var w = cs.writable.getWriter();
    w.write(u8); w.close();
    return new Response(cs.readable).arrayBuffer().then(function (b) {
      return new Uint8Array(b);
    });
  }

  // files: [{ name, data: Uint8Array }] -> Promise<Uint8Array>
  function zipDeflated(files) {
    return Promise.all(files.map(function (f) { return deflate(f.data); }))
      .then(function (comp) {
        var enc = new TextEncoder(), parts = [], central = [], offset = 0;
        files.forEach(function (f, i) {
          var raw = f.data, packed = comp[i], method = 8;
          if (!packed || packed.length >= raw.length) { packed = raw; method = 0; }
          var name = enc.encode(f.name), crc = crc32(raw);
          var h = new Uint8Array(30 + name.length), d = new DataView(h.buffer);
          d.setUint32(0, 0x04034b50, true); d.setUint16(4, 20, true);
          d.setUint16(8, method, true);
          d.setUint32(14, crc, true);
          d.setUint32(18, packed.length, true); d.setUint32(22, raw.length, true);
          d.setUint16(26, name.length, true);
          h.set(name, 30);
          parts.push(h, packed);

          var cd = new Uint8Array(46 + name.length), c = new DataView(cd.buffer);
          c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true);
          c.setUint16(6, 20, true); c.setUint16(10, method, true);
          c.setUint32(16, crc, true);
          c.setUint32(20, packed.length, true); c.setUint32(24, raw.length, true);
          c.setUint16(28, name.length, true); c.setUint32(42, offset, true);
          cd.set(name, 46);
          central.push(cd);
          offset += h.length + packed.length;
        });
        var csize = central.reduce(function (s, c) { return s + c.length; }, 0);
        var end = new Uint8Array(22), e = new DataView(end.buffer);
        e.setUint32(0, 0x06054b50, true);
        e.setUint16(8, files.length, true); e.setUint16(10, files.length, true);
        e.setUint32(12, csize, true); e.setUint32(16, offset, true);

        var total = 0, all = parts.concat(central, [end]);
        all.forEach(function (a) { total += a.length; });
        var out = new Uint8Array(total), at = 0;
        all.forEach(function (a) { out.set(a, at); at += a.length; });
        return out;
      });
  }

  function build3mf(objects) {
    var enc = new TextEncoder();
    return zipDeflated([
      { name: '[Content_Types].xml', data: enc.encode(CONTENT_TYPES) },
      { name: '_rels/.rels', data: enc.encode(RELS) },
      { name: '3D/3dmodel.model', data: enc.encode(modelXml(objects)) }
    ]);
  }


  // ------------------------------------------------- Bambu project (3mf) ---
  // A Bambu project is a 3MF plus Metadata/model_settings.config, which names
  // the objects and says which plate each one belongs to. The schema here was
  // read off a project Bambu Studio saved from these files, not guessed.
  //
  // Studio lays plates out in a grid in world coordinates -- measured at a
  // 307 mm stride, three across, rows running in -y, on a 256 mm bed. That
  // stride is the one empirical constant; the plate assignment below is
  // explicit, so it is what Studio actually reads.
  // Studio decides the plate grid itself, and an object is on plate N only if
  // it sits inside where Studio put plate N. Both halves are lifted from its
  // source rather than measured off one saved project:
  //
  //   PartPlate.hpp  compute_colum_count()  -- columns from sqrt(plate count)
  //   PartPlate.cpp  plate_stride_x/y()     -- plate size * (1 + 1/5)
  //
  // A fixed 3 columns and a stride of bed+57 agreed with this for 6 plates by
  // coincidence and for very little else; a 24-plate kit landed three columns
  // wide against Studio's five, so two thirds of it fell off the grid.
  function plateCols(n) {
    var v = Math.sqrt(n), r = Math.round(v);
    return v > r ? r + 1 : r;
  }
  var PLATE_GAP = 1 / 5;                     // LOGICAL_PART_PLATE_GAP
  function plateOrigin(n, cols, bedW, bedD) {
    var col = n % cols, row = Math.floor(n / cols);
    return [col * bedW * (1 + PLATE_GAP), -row * bedD * (1 + PLATE_GAP)];
  }

  // Which of the profile's filaments the parts are assigned to. The saved
  // profile lists ABS, PLA Basic, PLA Matte in that order, and a project that
  // opens with every part on slot 1 opens set up to print ABS. Reordering the
  // list is not safe to do by hand -- nozzle temperature and a few dozen other
  // settings are stored per filament AND per nozzle variant, at different
  // lengths -- so the profile stays exactly as Studio wrote it and the parts
  // point at the PLA slot instead.
  var DEFAULT_FILAMENT = 2;

  // Settings one part needs that differ from the project's. Studio reads these
  // off the object, the same place its own Objects tab keeps them.
  function partSettings(s) {
    if (!s) return '';
    function row(k, v) {
      return '    <metadata key="' + k + '" value="' + v + '"/>\n';
    }
    return row('wall_loops', s.wallLoops) +
           row('sparse_infill_density', Math.round(s.infill * 100) + '%') +
           row('top_shell_layers', s.topLayers);
  }

  function modelSettings(plates) {
    var out = ['<?xml version="1.0" encoding="UTF-8"?>\n<config>\n'], id = 2;
    var ids = [];
    plates.forEach(function (pl) {
      var row = [];
      pl.forEach(function (o) {
        out.push('  <object id="' + id + '">\n' +
                 '    <metadata key="name" value="' + esc(o.name) + '"/>\n' +
                 '    <metadata key="extruder" value="' + DEFAULT_FILAMENT + '"/>\n' +
                 partSettings(o.print) +
                 '    <part id="' + (id - 1) + '" subtype="normal_part">\n' +
                 '      <metadata key="name" value="' + esc(o.name) + '"/>\n' +
                 '      <metadata key="matrix" value="1 0 0 0 0 1 0 0 0 0 1 0 0 0 0 1"/>\n' +
                 '    </part>\n  </object>\n');
        row.push(id); id += 2;
      });
      ids.push(row);
    });
    ids.forEach(function (row, n) {
      out.push('  <plate>\n    <metadata key="plater_id" value="' + (n + 1) + '"/>\n' +
               '    <metadata key="plater_name" value=""/>\n' +
               '    <metadata key="locked" value="false"/>\n');
      row.forEach(function (oid) {
        out.push('    <model_instance>\n' +
                 '      <metadata key="object_id" value="' + oid + '"/>\n' +
                 '      <metadata key="instance_id" value="0"/>\n' +
                 '    </model_instance>\n');
      });
      out.push('  </plate>\n');
    });
    out.push('</config>\n');
    return out.join('');
  }

  // Print settings Bambu Studio will pick up. Deliberately a small set: the
  // process values worth carrying, plus print_settings_id naming a stock
  // profile for Studio to resolve the rest from. Writing all 581 keys would
  // bake one person's printer and filaments into every download.
  function projectSettings(s) {
    // Studio rejected a 14-key config outright -- "invalid config, load
    // geometry data only" -- and that took model_settings.config with it, so
    // the plates went too. It wants a complete config, so start from one Studio
    // itself wrote and override only what the generator controls.
    var base = (typeof module === 'object' && module.exports)
      ? require('./bambu_profile.json')
      : (root.BAMBU_PROFILE || {});
    var d = {}, k;
    for (k in base) if (Object.prototype.hasOwnProperty.call(base, k)) d[k] = base[k];
    d.layer_height = String(s.layerHeight);
    d.initial_layer_print_height = String(s.layerHeight);
    d.wall_loops = String(s.wallLoops);
    d.top_shell_layers = String(s.topLayers);
    d.bottom_shell_layers = String(s.bottomLayers || 3);
    d.sparse_infill_density = Math.round(s.infill * 100) + '%';
    d.sparse_infill_pattern = s.infillPattern || 'adaptivecubic';
    // Sparse infill every second layer at double height: same pattern and
    // spacing under the skin, about a third less time in it.
    d.infill_combination = s.combineInfill === false ? '0' : '1';
    // The saved profile has tree supports on. Nothing here needs them, they
    // would fill the deck's plywood grooves, and on a plate of deck parts the
    // trees from one part reach into the next and Studio refuses to slice --
    // "gcode path conflicts".
    d.enable_support = '0';
    if (s.material === 'PETG') usePetg(d);
    d.ensure_vertical_shell_thickness = 'enabled';
    d.from = 'project';
    d.name = 'project_settings';
    return JSON.stringify(d);
  }

  // Load the slot the parts use with Studio's own PETG preset. Each list holds
  // one value a filament, or two (one per nozzle type), so replace only this
  // slot's share. See pack_petg.py.
  function usePetg(d) {
    var petg = (typeof module === 'object' && module.exports)
      ? require('./bambu_petg.json') : (root.BAMBU_PETG || {});
    Object.keys(petg).forEach(function (k) {
      var list = d[k].slice(), n = petg[k].length, i;
      for (i = 0; i < n; i++) list[(DEFAULT_FILAMENT - 1) * n + i] = petg[k][i];
      d[k] = list;
    });
  }

  // plates: [[{name, tris, at:[x,y], rot, print}], ...]
  //
  // Studio would not accept a plain core-spec 3MF with inline meshes: it loads
  // the geometry and throws the config away ("invalid config, load geometry
  // data only"), taking the plate assignment with it. Its own projects use the
  // production extension -- each mesh in its own 3D/Objects/object_N.model,
  // referenced from 3dmodel.model as a component, everything carrying a UUID.
  // The config loader evidently needs that to correlate object ids, so this
  // mirrors the structure of a project Studio wrote.
  var NS = 'unit="millimeter" xml:lang="en-US" ' +
    'xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02" ' +
    'xmlns:BambuStudio="http://schemas.bambulab.com/package/2021" ' +
    'xmlns:p="http://schemas.microsoft.com/3dmanufacturing/production/2015/06" ' +
    'requiredextensions="p"';

  function uuid(a, b) {
    function hex(v, n) {
      var t = (v >>> 0).toString(16);
      while (t.length < n) t = '0' + t;
      return t.slice(-n);
    }
    return hex(a, 8) + '-' + hex(b, 4) + '-4' + hex(a * 7 + b, 3) + '-8' +
           hex(a * 13 + b * 3, 3) + '-' + hex(a * 131 + b, 12);
  }

  function objectFile(o, id) {
    var w = weld(o.tris), out = [], i;
    out.push('<?xml version="1.0" encoding="UTF-8"?>\n<model ' + NS + '>\n' +
      ' <metadata name="BambuStudio:3mfVersion">1</metadata>\n <resources>\n' +
      '  <object id="' + id + '" p:UUID="' + uuid(id, 1) + '" type="model">\n' +
      '   <mesh>\n    <vertices>\n');
    for (i = 0; i < w.verts.length; i += 3)
      out.push('     <vertex x="' + num(w.verts[i]) + '" y="' +
               num(w.verts[i + 1]) + '" z="' + num(w.verts[i + 2]) + '"/>\n');
    out.push('    </vertices>\n    <triangles>\n');
    for (i = 0; i < w.idx.length; i += 3)
      out.push('     <triangle v1="' + w.idx[i] + '" v2="' + w.idx[i + 1] +
               '" v3="' + w.idx[i + 2] + '"/>\n');
    out.push('    </triangles>\n   </mesh>\n  </object>\n </resources>\n' +
             ' <build/>\n</model>\n');
    return out.join('');
  }

  // Studio only reads the config files if it decides the package is its own,
  // and bbs_3mf.cpp makes that call on one string: the Application metadata has
  // to start with "BambuStudio-". Anything else takes the "3mf from other
  // vendor" path, where model_settings and project_settings are both dropped --
  // which is exactly the "invalid config, load geometry data only" banner.
  // So the generator has to sign as Studio here; the real generator name goes
  // in Title, where it does not change how the file is parsed.
  function rootModel(objs) {
    var out = ['<?xml version="1.0" encoding="UTF-8"?>\n<model ' + NS + '>\n' +
      ' <metadata name="Application">' + BBL_APP + '</metadata>\n' +
      ' <metadata name="Title">LittleRipper</metadata>\n' +
      ' <metadata name="BambuStudio:3mfVersion">1</metadata>\n' +
      ' <resources>\n'];
    objs.forEach(function (o, n) {
      var inner = 2 * n + 1, outer = 2 * n + 2;
      out.push('  <object id="' + outer + '" p:UUID="' + uuid(outer, 2) +
        '" type="model">\n   <components>\n' +
        '    <component p:path="/3D/Objects/object_' + (n + 1) + '.model" ' +
        'objectid="' + inner + '" p:UUID="' + uuid(inner, 3) +
        '" transform="1 0 0 0 1 0 0 0 1 0 0 0"/>\n' +
        '   </components>\n  </object>\n');
    });
    out.push(' </resources>\n <build p:UUID="' + uuid(9, 9) + '">\n');
    objs.forEach(function (o, n) {
      var outer = 2 * n + 2, a = o.at || [0, 0, 0];
      var m = o.rot ? '0 1 0 -1 0 0 0 0 1' : '1 0 0 0 1 0 0 0 1';
      out.push('  <item objectid="' + outer + '" p:UUID="' + uuid(outer, 4) +
        '" transform="' + m + ' ' + num(a[0]) + ' ' + num(a[1]) + ' ' +
        num(a[2]) + '" printable="1"/>\n');
    });
    out.push(' </build>\n</model>\n');
    return out.join('');
  }

  // bedW/bedD are the printer's NOMINAL plate size -- what Studio draws and
  // strides by -- not the reduced area the packer arranges parts inside.
  function bambuProject(plates, bedW, bedD, settings) {
    var flat = [], cols = plateCols(plates.length);
    plates.forEach(function (pl, pi) {
      var org = plateOrigin(pi, cols, bedW, bedD);
      pl.forEach(function (o) {
        flat.push({ name: o.name, tris: o.tris, rot: o.rot, print: o.print,
                    at: [org[0] + o.at[0], org[1] + o.at[1], 0] });
      });
    });
    var enc = new TextEncoder();
    // model_settings refers to the OUTER component object ids, which is what
    // the build items use too.
    var files = [
      { name: '[Content_Types].xml', data: enc.encode(CONTENT_TYPES) },
      { name: '_rels/.rels', data: enc.encode(RELS) },
      { name: '3D/3dmodel.model', data: enc.encode(rootModel(flat)) },
      { name: 'Metadata/model_settings.config',
        data: enc.encode(modelSettings(plates)) }
    ];
    var rels = ['<?xml version="1.0" encoding="UTF-8"?>\n' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">\n'];
    flat.forEach(function (o, n) {
      files.push({ name: '3D/Objects/object_' + (n + 1) + '.model',
                   data: enc.encode(objectFile(o, 2 * n + 1)) });
      rels.push(' <Relationship Target="/3D/Objects/object_' + (n + 1) +
        '.model" Id="rel-' + (n + 1) +
        '" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/>\n');
    });
    rels.push('</Relationships>\n');
    files.push({ name: '3D/_rels/3dmodel.model.rels', data: enc.encode(rels.join('')) });
    files.push({ name: 'Metadata/slice_info.config', data: enc.encode(SLICE_INFO) });
    files.push({ name: 'Metadata/cut_information.xml',
                 data: enc.encode(cutInformation(flat.length)) });
    if (settings) files.push({ name: 'Metadata/project_settings.config',
                               data: enc.encode(projectSettings(settings)) });
    return zipDeflated(files);
  }

  var api = { build3mf: build3mf, modelXml: modelXml, pack: pack, weld: weld,
              bambuProject: bambuProject, projectSettings: projectSettings,
              _modelSettings: modelSettings, _zip: zipDeflated,
              _contentTypes: CONTENT_TYPES, _rels: RELS, _modelXml: modelXml };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.BikeRamp3MF = api;
})(this);
