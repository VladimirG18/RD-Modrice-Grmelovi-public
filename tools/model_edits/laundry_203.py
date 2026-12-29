#!/usr/bin/env python3
"""
Koupelna 203 (podkroví): sprchový kout pryč, vedle vany pračka a na ní sušička
(přesun z technické místnosti 202). Rozhodnutí rodiny z prosince 2026.

Bez Blenderu – mění jen popis uzlů v .glb (poloha a název), geometrie zůstává.
Idempotentní. Spouští se PO tech_room_202.py (ten věž vždy znovu založí v 202).
Použití:  python3 laundry_203.py [SOUBOR.glb]
"""
import json, os, struct, sys
P = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "RDModrice.glb")
d = open(P, "rb").read()
n = struct.unpack("<I", d[12:16])[0]
g = json.loads(d[20:20 + n]); rest = d[20 + n:]
gone, moved = set(), 0
for i, x in enumerate(g["nodes"]):
    name = x.get("name", "")
    if "furn_sprcha203" in name:
        gone.add(i); x.pop("mesh", None); x["name"] = f"zruseno_{i}"
    elif "furn_pracka_susicka202" in name:
        # otočit o 180° (dvířka do místnosti) a postavit k západní stěně vedle vany: x .46–1.09, z −8.4…−7.8
        x["rotation"] = [0, 1, 0, 0]; x["translation"] = [8.10, 0, -16.2]
        x["name"] = name.replace("202", "203"); moved += 1
for s in g["scenes"]: s["nodes"] = [i for i in s["nodes"] if i not in gone]
for x in g["nodes"]:
    if "children" in x:
        x["children"] = [i for i in x["children"] if i not in gone]
        if not x["children"]: del x["children"]
j = json.dumps(g, separators=(",", ":"), ensure_ascii=False).encode(); j += b" " * (-len(j) % 4)
open(P, "wb").write(d[:8] + struct.pack("<I", 20 + len(j) + len(rest)) + struct.pack("<I", len(j)) + b"JSON" + j + rest)
print("sprcha: smazáno dílů", len(gone), "· pračka+sušička: přesunuto dílů", moved)
