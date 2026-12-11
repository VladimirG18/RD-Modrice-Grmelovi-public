#!/usr/bin/env python
"""
Technická místnost 202 (podkroví) – srovnání techniky.

Místnost: tvar L, podlaha Z 2.95, rovný strop Z 5.50 do Y≈8.85, pak šikmina
(výška nad podlahou ≈ 2.55 − 0.705·(Y − 8.83)). Stěny: jih Y 7.75 (dveře
X 5.60–6.40, pant u X 5.60, otevírají dovnitř), východ X 7.65, západ X 4.70
pro Y < 8.95 a X 5.60 pro Y ≥ 8.95, sever pod šikminou Y 10.55. Nad severní
částí je střešní okno X 5.9–6.5.

Nové uspořádání (rozměry výrobků = katalog / odhad):
  * východní stěna od dveří: sloupec pračka + sušička (0.60 × 0.62, v. 1.70),
    vnitřní jednotka TČ Daikin Altherma 4 H F s integrovaným zásobníkem 180 l
    (š 0.595 × hl 0.625 × v 1.65 m – katalog Daikin) a FV baterie
    (věž modulů š 0.67 × hl 0.15 × v ≈ 1.0 m – odhad, typ Huawei LUNA / BYD HVS),
  * jižní stěna vlevo od dveří: nástěnná rekuperační jednotka
    (š 0.72 × hl 0.57 × v 0.85 m – odhad dle Zehnder ComfoAir Q / Atrea Duplex),
    4 potrubí Ø160 do stropu,
  * samostatný zásobník TV se ruší (TČ ho má v sobě), stará rekuperace na
    podlaze pod oknem a staré rozmístění spotřebičů se mažou.
Volný zůstává střed místnosti a prostor pod střešním oknem.

Objekty: `int_2NP_furn_<kus>202_<Materiál>` (vrstva „2. patro“). Skript je
idempotentní – nejdřív smaže všechny `int_2NP_furn_*202*`.

Použití:  python tech_room_202.py [VSTUP.glb] [VYSTUP.glb]   (výchozí ../../RDModrice.glb)
Export bez Draco (model.html nemá DRACOLoader).
"""
import bpy, bmesh, json, math, os, re, struct, sys

_here = os.path.dirname(os.path.abspath(__file__))
_default = os.path.normpath(os.path.join(_here, "..", "..", "RDModrice.glb"))
argv = sys.argv[sys.argv.index("--")+1:] if "--" in sys.argv else sys.argv[1:]
GLB_IN  = argv[0] if len(argv) > 0 else _default
GLB_OUT = argv[1] if len(argv) > 1 else _default

FLOOR = 2.95
CEIL = 5.50
EAST = 7.65

# materiály: existující v modelu se použijí, chybějící se založí
MATS = {
    "Spotrebic_bily": ((0.92, 0.92, 0.90, 1), 0.0, 0.45),
    "Okno_tmave":     ((0.06, 0.07, 0.08, 1), 0.0, 0.35),
    "G_ocel":         ((0.55, 0.57, 0.60, 1), 0.6, 0.40),
    "Tech_seda":      ((0.36, 0.38, 0.40, 1), 0.0, 0.55),   # šedé panely baterie / rekuperace
    "Tech_izolace":   ((0.05, 0.05, 0.05, 1), 0.0, 0.85),   # černá izolace trubek
    "Tech_LED":       ((0.20, 0.85, 0.45, 1), 0.0, 0.30),   # stavová LED / displej
    "Tech_potrubi":   ((0.78, 0.79, 0.80, 1), 0.0, 0.50),   # pozinkované / bílé potrubí VZT
}


def get_mat(name):
    m = bpy.data.materials.get(name)
    if m is not None:
        return m
    col, met, rough = MATS[name]
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes.get("Principled BSDF")
    b.inputs["Base Color"].default_value = col
    b.inputs["Metallic"].default_value = met
    b.inputs["Roughness"].default_value = rough
    if name == "Tech_LED":
        b.inputs["Emission Color"].default_value = col
        b.inputs["Emission Strength"].default_value = 2.0
    m.diffuse_color = col
    return m


class Part:
    """Sbírá geometrii jednoho objektu (jeden materiál)."""
    def __init__(self):
        self.bm = bmesh.new()

    def box(self, x0, x1, y0, y1, z0, z1):
        bm = self.bm
        vs = [bm.verts.new(p) for p in (
            (x0, y0, z0), (x1, y0, z0), (x1, y1, z0), (x0, y1, z0),
            (x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1))]
        for f in ((0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)):
            bm.faces.new([vs[i] for i in f])

    def cyl(self, cx, cy, cz, r, h, axis="z", seg=20):
        """Válec; axis z = svisle (cz = spodek), x = vodorovně podél X (cx = začátek)."""
        bm = self.bm
        ring0, ring1 = [], []
        for i in range(seg):
            a = 2 * math.pi * i / seg
            u, v = r * math.cos(a), r * math.sin(a)
            if axis == "z":
                ring0.append(bm.verts.new((cx + u, cy + v, cz)))
                ring1.append(bm.verts.new((cx + u, cy + v, cz + h)))
            else:  # podél X
                ring0.append(bm.verts.new((cx, cy + u, cz + v)))
                ring1.append(bm.verts.new((cx + h, cy + u, cz + v)))
        bm.faces.new(list(reversed(ring0)))
        bm.faces.new(ring1)
        for i in range(seg):
            j = (i + 1) % seg
            bm.faces.new((ring0[i], ring0[j], ring1[j], ring1[i]))

    def build(self, name, mat, coll):
        me = bpy.data.meshes.new(name)
        bmesh.ops.recalc_face_normals(self.bm, faces=self.bm.faces)
        self.bm.to_mesh(me)
        self.bm.free()
        me.materials.append(get_mat(mat))
        ob = bpy.data.objects.new(name, me)
        coll.objects.link(ob)
        return ob


def make(kus, parts, coll):
    for mat, part in parts.items():
        part.build(f"int_2NP_furn_{kus}202_{mat.replace('_', '')}", mat, coll)


def pracka_susicka(coll):
    """Sloupec pračka + sušička u východní stěny hned vedle dveří, čelem na západ."""
    W, D = 0.60, 0.62
    y0, y1 = 7.80, 7.80 + W
    x0 = EAST - D
    body, ocel, tm = Part(), Part(), Part()
    body.box(x0, EAST - 0.005, y0, y1, FLOOR, FLOOR + 0.85)          # pračka
    body.box(x0, EAST - 0.005, y0, y1, FLOOR + 0.87, FLOOR + 1.72)   # sušička (na propojovací sadě)
    tm.box(x0 + 0.01, EAST - 0.01, y0 + 0.01, y1 - 0.01, FLOOR + 0.85, FLOOR + 0.87)  # propojovací sada
    yc = (y0 + y1) / 2
    for zc in (FLOOR + 0.45, FLOOR + 1.27):                           # okénka dvířek
        ocel.cyl(x0 - 0.02, yc, zc, 0.20, 0.02, axis="x", seg=28)
        tm.cyl(x0 - 0.025, yc, zc, 0.15, 0.01, axis="x", seg=28)
    for zc in (FLOOR + 0.78, FLOOR + 1.65):                           # ovládací panel
        tm.box(x0 - 0.006, x0, y0 + 0.05, y1 - 0.05, zc - 0.04, zc + 0.04)
    make("pracka_susicka", {"Spotrebic_bily": body, "G_ocel": ocel, "Okno_tmave": tm}, coll)


def tepelne_cerpadlo(coll):
    """Daikin Altherma 4 H F (180 l): š 595 × hl 625 × v 1650 mm, čelem na západ."""
    W, D, H = 0.595, 0.625, 1.65
    y0, y1 = 8.50, 8.50 + W
    x0 = EAST - D
    body, tm, led, izol = Part(), Part(), Part(), Part()
    body.box(x0, EAST - 0.005, y0, y1, FLOOR, FLOOR + H)
    tm.box(x0 - 0.008, x0, y0 + 0.02, y1 - 0.02, FLOOR + H - 0.30, FLOOR + H - 0.02)  # tmavý horní panel
    tm.box(x0 - 0.008, x0, y0 + 0.02, y1 - 0.02, FLOOR + 0.03, FLOOR + 0.09)          # sokl
    led.box(x0 - 0.012, x0 - 0.008, y0 + 0.20, y1 - 0.20, FLOOR + H - 0.19, FLOOR + H - 0.12)  # displej
    # přípoje topení / TV nahoru do stropu (izolované trubky)
    for yy in (y0 + 0.08, y0 + 0.18, y0 + 0.28, y0 + 0.38):
        izol.cyl(EAST - 0.12, yy, FLOOR + H, 0.025, 5.42 - (FLOOR + H), seg=12)
    make("TC_vnitrni_jednotka", {"Spotrebic_bily": body, "Okno_tmave": tm,
                                 "Tech_LED": led, "Tech_izolace": izol}, coll)


def fv_baterie(coll):
    """FV baterie – věž 3 modulů + řídicí jednotka, š 0.67 × hl 0.15 × v ≈ 1.0 m (odhad)."""
    W, D = 0.67, 0.15
    y0, y1 = 9.22, 9.22 + W
    x0 = EAST - D
    body, sed, led, tm = Part(), Part(), Part(), Part()
    tm.box(x0 + 0.01, EAST - 0.005, y0 + 0.02, y1 - 0.02, FLOOR, FLOOR + 0.08)   # podstavec
    z = FLOOR + 0.08
    for _ in range(3):                                                       # moduly
        body.box(x0, EAST - 0.005, y0, y1, z, z + 0.25)
        sed.box(x0 - 0.004, x0, y0 + 0.03, y1 - 0.03, z + 0.20, z + 0.22)    # drážka
        z += 0.26
    sed.box(x0, EAST - 0.005, y0, y1, z, z + 0.14)                           # řídicí modul
    led.box(x0 - 0.006, x0, (y0 + y1) / 2 - 0.10, (y0 + y1) / 2 + 0.10, z + 0.06, z + 0.075)
    # kabelová lišta k rozvaděči / střídači
    tm.box(EAST - 0.06, EAST - 0.005, y0 + 0.30, y0 + 0.37, z + 0.14, 4.95)   # do šikminy
    make("FV_baterie", {"Spotrebic_bily": body, "Tech_seda": sed, "Tech_LED": led, "Okno_tmave": tm}, coll)


def rekuperace(coll):
    """Nástěnná rekuperační jednotka na jižní stěně vlevo od dveří (vedle dveří jako na inspiraci)."""
    W, D, H = 0.72, 0.57, 0.85
    x0, x1 = 4.80, 4.80 + W
    y0 = 7.755
    y1 = y0 + D
    zb = FLOOR + 0.50
    body, sed, led, pot, tm = Part(), Part(), Part(), Part(), Part()
    body.box(x0, x1, y0, y1, zb, zb + H)
    sed.box(x0 + 0.03, x1 - 0.03, y1, y1 + 0.006, zb + 0.05, zb + H - 0.05)       # čelní panel
    tm.box(x0 + 0.26, x1 - 0.26, y1 + 0.006, y1 + 0.010, zb + H - 0.20, zb + H - 0.12)  # ovládání
    led.box(x0 + 0.33, x1 - 0.33, y1 + 0.010, y1 + 0.013, zb + H - 0.175, zb + H - 0.145)
    tm.cyl(x0 + 0.12, y0 + 0.12, FLOOR + 0.05, 0.02, zb - FLOOR - 0.05, seg=12)    # odvod kondenzátu
    tm.cyl(x0 + 0.12, y0 + 0.12, FLOOR, 0.05, 0.08, seg=16)                       # sifon
    # 4 potrubí Ø160 (přívod, odvod, sání, výfuk) do stropu
    for i in range(4):
        xx = x0 + 0.12 + i * 0.16
        pot.cyl(xx, (y0 + y1) / 2, zb + H, 0.08, CEIL - (zb + H), seg=20)
    make("rekuperace", {"Spotrebic_bily": body, "Tech_seda": sed, "Okno_tmave": tm,
                        "Tech_LED": led, "Tech_potrubi": pot}, coll)


def fix_material_names(path):
    """Blender při importu přejmenuje duplicitní názvy materiálů na `.001`; konfigurátor
    barev na webu ale páruje podle přesného názvu → v JSONu GLB příponu zase odstraníme."""
    data = open(path, "rb").read()
    jlen = struct.unpack("<I", data[12:16])[0]
    js = json.loads(data[20:20 + jlen])
    rest = data[20 + jlen:]
    names = {m.get("name") for m in js.get("materials", [])}
    n = 0
    for m in js.get("materials", []):
        base = re.sub(r"\.\d{3}$", "", m.get("name", ""))
        if base != m.get("name") and base in names:
            m["name"] = base
            n += 1
    out = json.dumps(js, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
    out += b" " * ((4 - len(out) % 4) % 4)
    total = 12 + 8 + len(out) + len(rest)
    with open(path, "wb") as f:
        f.write(data[:8] + struct.pack("<I", total))
        f.write(struct.pack("<I", len(out)) + b"JSON" + out + rest)
    print("materiály bez přípony .001:", n)


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=GLB_IN)
    old = [o for o in bpy.data.objects if o.name.startswith("int_2NP_furn_") and "202" in o.name]
    coll = old[0].users_collection[0] if old else bpy.context.scene.collection
    for o in old:
        print("smazáno:", o.name)
        bpy.data.objects.remove(o, do_unlink=True)
    pracka_susicka(coll)
    tepelne_cerpadlo(coll)
    fv_baterie(coll)
    rekuperace(coll)
    bpy.ops.export_scene.gltf(filepath=GLB_OUT, export_format='GLB', use_selection=False,
                              export_yup=True, export_apply=True,
                              export_draco_mesh_compression_enable=False)
    fix_material_names(GLB_OUT)
    print("OK ->", GLB_OUT)


if __name__ == "__main__":
    main()
