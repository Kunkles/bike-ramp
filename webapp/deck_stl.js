// Writes the plywood ramp's printed parts to deck/, laid out for the bed.
//   node webapp/deck_stl.js
const fs = require('fs'), path = require('path');
const BR = require('./geom.js'), DK = require('./deck.js');
DK.build().parts.forEach((q) => {
  const f = path.join(__dirname, '..', 'deck', `${q.name}_x${q.qty}.stl`);
  fs.writeFileSync(f, Buffer.from(BR.stlBinary(q.tris, BR.measure(q.tris).min)));
  console.log(path.basename(f));
});
