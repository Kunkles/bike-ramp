# Plywood ramp

A 920 × 330 × 90 mm ramp: a bolted, printed frame with a 1/8 in birch plywood
deck bent over it. It replaces an earlier frame with loose parts, flat rib tops
and a sharp corner in the groove, which failed when it was stress tested.

**One size only.** The parts were designed and tested in CAD at this size, so
the generator carries their exact shapes and has nothing to resize.

|  | filament | time, X1 Carbon |
|---|---|---|
| this frame, PETG | 2.89 kg | 74.7 h, 12 plates |
| the solid Medium ramp, PLA | 3.28 kg | 65.5 h, 8 plates |

Both sliced in Bambu Studio. The frame comes apart; it does not save much
plastic, and it takes longer.

## How strong it is

Computer estimates, not physical tests. The factor is how many times the load it
should take: 600 N for a child landing on the bike, 1960 N for an adult stomping.

| part | child, wanted 3 | adult, wanted 2 |
|---|---|---|
| side edge | 3.1 (rough) | 2.7 (rough) |
| tallest rib | 4.4 | 2.1 (rough) |
| shortest rib | 5.2 | 2.6 |
| end ramp | 5.1 | 2.3 |

**The plywood is the weak point**, at about 1.9 under a hard bump. That is a
beam calculation assuming good birch, not a stress test. Screw pull-out,
repeated use and real grip have not been checked at all. Have someone qualified
check the ramp before a child rides it.

## Parts, 26 in total

| file | what | qty |
|---|---|---|
| `end_ramp_A`, `end_ramp_B` | end ramp halves, one of each an end | 2 + 2 |
| `end_rail_A`, `end_rail_B` | end side rails, one of each a side | 2 + 2 |
| `middle_rail` | middle side rail | 2 |
| `rib_short_A/B`, `rib_middle_A/B`, `rib_tall_A/B` | rib halves, an A and a B make a rib | 2 of each |
| `splice` | joins two rails on the inside | 4 |

The STLs lie as they should be printed. The generator's project download adds
the settings each part was tested with: 4 walls and 15% for the end ramps, 5
walls and 40% for rails and ribs, 4 walls and 40% for splices, all plain cubic,
0.2 mm layers, PETG, no supports. They are part of the strength. PLA is out: it
creeps and softens in the sun.

Cubic rather than gyroid because it prints in straight moves: 74.7 h against
91.5 h. Not adaptive cubic, which thins out in the middle of a part.

Needs a bed that takes 230 mm one way. A 220 mm bed is too small.

## Plywood, hardware and assembly

The generator's parts download has the cutting list and the assembly steps in
full. In short: one piece **654 × 308 mm**, birch, exterior glue, no voids,
3.0 to 3.3 mm, **face grain along the 654 mm**; 60 M4×16 button-head and 8 M4×12
flat-head screws; 68 M4 heat-set inserts; 2 mm rubber underneath; grip tape on
top.

## Changing it

The shapes come from a CAD design, not from code here. After changing that,
export the parts in assembly position as STL, then:

```bash
node webapp/pack_deck.js DIR    # shapes into webapp/deck_parts.js
node webapp/deck_stl.js         # the STLs in this folder
python3 webapp/build.py         # the page
```

Slice the project again too, and put the new weight and time in `MEASURED` in
`webapp/deck.js`. `webapp/pack_petg.py` reads Bambu Studio's PETG preset.
