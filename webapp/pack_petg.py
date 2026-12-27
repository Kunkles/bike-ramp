#!/usr/bin/env python3
"""Reads Bambu Studio's own PETG preset into bambu_petg.json.

bambu_profile.json is a project Studio saved, with three filaments. Values are
stored per filament, or per filament and nozzle type, at different lengths, so
switching a slot to PETG means replacing its share of every such list. This
writes just those values, taken from the preset Studio ships.

    python3 webapp/pack_petg.py
"""
import json
import pathlib

HERE = pathlib.Path(__file__).parent
PRESETS = pathlib.Path("/Applications/BambuStudio.app/Contents/Resources"
                       "/profiles/BBL/filament")
NAME = "Bambu PETG Basic @BBL X1C"


def preset(name):
    own = json.loads((PRESETS / f"{name}.json").read_text())
    full = preset(own["inherits"]) if own.get("inherits") else {}
    for extra in own.get("include", []):
        full.update(preset(extra))
    full.update(own)
    return full


base = json.loads((HERE / "bambu_profile.json").read_text())
petg = preset(NAME)
petg["filament_settings_id"] = [NAME]
petg["filament_ids"] = [petg["filament_id"]]
out = {}
for key, value in petg.items():
    have = base.get(key)
    if not isinstance(have, list):
        continue
    value = value if isinstance(value, list) else [value]
    per = {3: 1, 6: 2}.get(len(have))        # one value a filament, or two
    if per and len(value) == per:
        out[key] = value
(HERE / "bambu_petg.json").write_text(json.dumps(out, sort_keys=True))
print(f"{len(out)} settings from {NAME}")
