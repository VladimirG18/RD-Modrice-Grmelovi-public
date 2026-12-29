#!/usr/bin/env python3
"""Vygeneruje výchozí rozmístění elektra pro stránku elektro.html.

    pip install numpy
    python3 tools/elektro_navrh.py <vykresy.json>

<vykresy.json> = odpověď Firestore REST kolekce `vykresy` (pole name, objs).
Skript převede značky z obou sdílených výkresů (1:100, 4000 px = 42 m) do
souřadnic modelu RDModrice.glb, přichytí je na nejbližší stěnu / strop, doplní
výchozí výšky a přidá vlastní návrhy (stav `navrh`). Výstup:
`assets/elektro-navrh.json` = místnosti + prvky, které se jednou založí
do databáze (kolekce `elektro`). Pozdější úpravy na webu skript nemění.

Souřadnice: three.js (x = západ→východ, z = −11 sever … 0 jih, y = výška).
`h` = výška nad podlahou místnosti (venku nad terénem).
"""
import json, math, pathlib, re, struct, sys
import numpy as np

ROOT = pathlib.Path(__file__).resolve().parent.parent

# ---------- místnosti (rozměry z výkresu, m) ----------
ROOMS = [  # id, patro, název, podlaha y, strop y (None = podkroví se šikminou), obdélníky x0,z0,x1,z1
    ("101", 1, "Zádveří / vstupní hala", 0, 2.65, [[5.5, -8.95, 7.45, -6.55], [3.65, -7.95, 7.45, -6.55]]),
    ("102", 1, "WC + sprcha", 0, 2.65, [[5.6, -10.55, 7.45, -9.05]]),
    ("103", 1, "Pracovna", 0, 2.65, [[.45, -10.55, 3.55, -6.55]]),
    ("105", 1, "Spíž", 0, 2.65, [[.45, -6.3, 2.55, -5.3]]),
    ("104", 1, "Obývací pokoj + kuchyň", 0, 2.65, [[.45, -5.2, 7.45, -.45], [3.25, -6.3, 7.45, -5.2]]),
    ("106", 1, "Schodiště", 0, 2.65, [[3.65, -10.55, 5.5, -7.95]]),
    ("107", 1, "Garáž", -.1, 2.65, [[7.9, -7.55, 10.98, -.45]]),
    ("ZAV", 1, "Závětří u vchodu", -.15, 2.4, [[7.9, -11, 10.98, -7.8]]),
    ("202", 2, "Technická místnost", 2.95, None, [[5.6, -10.55, 7.65, -7.75], [4.7, -8.85, 7.65, -7.75]]),
    ("203", 2, "Koupelna", 2.95, None, [[.45, -10.55, 3.55, -7.55]]),
    ("204", 2, "Dětský pokoj (sever)", 2.95, None, [[7.9, -10.55, 10.78, -5.85]]),
    ("205", 2, "Dětský pokoj (jih)", 2.95, None, [[7.9, -5.75, 10.78, -.45]]),
    ("206", 2, "WC", 2.95, None, [[.45, -7.45, 2.11, -6.45]]),
    ("207", 2, "Ložnice", 2.95, None, [[.45, -6.3, 4.85, -2.75], [.45, -2.75, 1.8, -.45]]),
    ("208", 2, "Šatna", 2.95, None, [[4.95, -6.3, 6.45, -2.75]]),
    ("SCH", 2, "Schodiště nahoře", 2.95, None, [[3.65, -10.55, 5.5, -8.95], [3.65, -8.95, 4.6, -7.6]]),
    ("201", 2, "Chodba", 2.95, None, [[2.11, -7.65, 7.65, -6.45], [6.55, -6.45, 7.65, -2.75]]),
    ("TER", 2, "Terasa v podkroví", 3.3, None, [[2.25, -2.3, 7.45, .6]]),
]


def room_of(f, x, z):
    for r in ROOMS:
        if r[1] == f and any(a <= x <= c and b <= z <= d for a, b, c, d in r[5]):
            return r
    return None


def ceil_y(f, x, z):
    r = room_of(f, x, z)
    if f == 1:
        return r[4] if r else 2.4
    k = 1.24 / 1.73                       # sklon podhledu podle modelu (koupelna 203)
    return 5.55 - max(0, -8.82 - z, z + 2.18) * k


# ---------- geometrie ----------
glb = (ROOT / "RDModrice.glb").read_bytes()
n = struct.unpack("<I", glb[12:16])[0]
G, BIN = json.loads(glb[20:20 + n]), glb[28 + n:]
CT = {5121: "u1", 5123: "<u2", 5125: "<u4", 5126: "<f4"}


def acc(i, c):
    a = G["accessors"][i]; b = G["bufferViews"][a["bufferView"]]
    return np.frombuffer(BIN, CT[a["componentType"]], a["count"] * c, b.get("byteOffset", 0) + a.get("byteOffset", 0)).reshape(-1, c)


def tris(rx):
    out = [acc(p["attributes"]["POSITION"], 3)[acc(p["indices"], 1).reshape(-1, 3)]
           for x in G["nodes"] if "mesh" in x and re.search(rx, x["name"]) for p in G["meshes"][x["mesh"]]["primitives"]]
    return np.concatenate(out).astype(float)


WALLS = {1: tris(r"^int_1NP_steny|^RD_Obvod_Steny_1NP|^int_1NP_krb_obestavba"),
         2: tris(r"^int_2NP_steny|^RD_Obvod_Steny_podkrovi|^RD_Obvod_Komin_Schiedel_Aomitka")}
STAIRS = tris(r"^int_1NP_schodiste_Schodiste")


def segs(f, y):
    y += .0007
    for t in WALLS[f]:
        s = t[:, 1] - y
        if not s.min() < 0 < s.max():
            continue
        q = [t[a] + (t[b] - t[a]) * (s[a] / (s[a] - s[b])) for a, b in ((0, 1), (1, 2), (2, 0)) if (s[a] < 0) != (s[b] < 0)]
        nn = np.cross(t[1] - t[0], t[2] - t[0]); nn = nn[[0, 2]] / (np.hypot(nn[0], nn[2]) or 1)
        yield q[0][[0, 2]], q[1][[0, 2]], nn


def faces(f, y):
    """Svislé plochy stěn sloučené do úseků: (osa kolmá, poloha, normála, od, do)."""
    g = {}
    for a, b, nn in segs(f, y):
        ax = 0 if abs(nn[0]) > .9 else 1 if abs(nn[1]) > .9 else None
        if ax is None: continue
        g.setdefault((ax, round(float(a[ax]), 2), int(np.sign(nn[ax]))), []).append(sorted((float(a[1 - ax]), float(b[1 - ax]))))
    for (ax, v, s), iv in g.items():
        iv.sort(); m = []
        for i in iv:
            if m and i[0] <= m[-1][1] + .01: m[-1][1] = max(m[-1][1], i[1])
            else: m.append(list(i))
        for a, b in m: yield ax, v, s, a, b


def snap(f, x, z, y, edge=.08, out=False):
    best = None
    for ax, v, s, a, b in faces(f, y):
        if b - a < .2: continue
        p, t = (x, z) if ax == 0 else (z, x)
        t2 = min(max(t, a + edge), b - edge)
        d = math.hypot(p - v, t2 - t)
        if (p - v) * s < -.12: continue          # bod je za stěnou (na druhé straně)
        px, pz = (v, t2) if ax == 0 else (t2, v)
        nx, nz = (s, 0) if ax == 0 else (0, s)
        r = room_of(f, px + nx * .15, pz + nz * .15)
        if out != (r is None or r[0] in ("ZAV", "TER")): continue
        if best is None or d < best[0]: best = (d, px, pz, nx, nz)
    return best


def stair_y(x, z):
    y = 0
    for t in STAIRS:
        a, b, c = t[:, [0, 2]]
        d = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1])
        if abs(d) < 1e-9: continue
        u = ((b[1] - c[1]) * (x - c[0]) + (c[0] - b[0]) * (z - c[1])) / d
        w = ((c[1] - a[1]) * (x - c[0]) + (a[0] - c[0]) * (z - c[1])) / d
        if u >= 0 and w >= 0 and u + w <= 1: y = max(y, u * t[0][1] + w * t[1][1] + (1 - u - w) * t[2][1])
    return y


# ---------- prvky ----------
H = dict(light=0, pend=0, spot=0, ap=0, smoke=0, wall=1.9, outdoor=2.2, strip=1.45, ambient=2.2, orient=.3, sw=1.1, sw2=1.1, zalsw=1.1,
         sock=.3, sock2=.3, sock400=1.1, rd=1.5, appl=.5, data=.3, tv=1.1, pir=2.3, cam=2.6, wallbox=1.2, ac=2.2, bell=1.45, zal=2.4,
         umy=.55, drez=.5, wc=.4, sprcha=1.1, vana=.6, pracka=.6, mycka=.5, kohout=.6, huv=.6, rozd=.6, zebrik=.6, vin=0, vout=0, acc=0, mag=1.2, alarm=1.6)
CEIL = {"acc", "vin", "vout", "light", "pend", "spot", "ap", "smoke"}
items = []


def add(key, k, f, x, z, st, name="", note="", h=None, m=None, w=None, src="", ctl=None, n=None, out=None):
    r = room_of(f, x, z)
    y0 = r[3] if r else -.15
    if out is None: out = k in ("outdoor", "cam") or r is None or r[0] in ("ZAV", "TER")
    hh = H.get(k, .3) if h is None else h
    it = dict(key=key, k=k, f=f, st=st, name=name, note=note, src=src, ctl=ctl or [])
    if m is None: m = "ceil" if k in CEIL else "wall"
    if m == "wall" and n is None:
        hh = min(hh, ceil_y(f, x, z) - y0 - .1)
        s = snap(f, x, z, y0 + hh, out=out)
        if s and s[0] <= .62:
            _, x, z, nx, nz = s; n = (nx, nz)
        else:
            m = "ceil" if k in ("ambient", "strip", "outdoor", "pir") else "free"
    if m == "ceil": hh = ceil_y(f, x, z) - y0 if h is None or k in CEIL or k in ("ambient", "outdoor", "pir") else h
    it.update(m=m, x=round(float(x), 3), z=round(float(z), 3), h=round(float(hh), 3), n=list(map(int, n)) if n else None)
    if w: it["w"] = w
    r = room_of(f, x + (n[0] * .15 if n else 0), z + (n[1] * .15 if n else 0))
    it["_room"] = r[0] if r else "VEN"
    items.append(it)


# jméno, poznámka, výška, vazby pro značky z výkresů (index značky ve výkresu)
V1 = {
    27: dict(name="Hala – bodovky", ctl=[79, 80, 81]), 28: dict(name="Závětří – světlo", x=7.42, z=-8.84, ctl=[4]),
    32: dict(name="WC + sprcha", ctl=[2, 20]), 29: dict(name="Schodiště (dole)", ctl=[6, 21, 22, "v2-0", "v2-4"]),
    30: dict(name="Obývák – hlavní", ctl=[0, 18, 82, 83, 84, 85]), 31: dict(name="Terasa – světla", ctl=[74, 75]),
    33: dict(name="Pracovna", ctl=[1]), 34: dict(name="Spíž", ctl=[5]),
    35: dict(name="Garáž u dveří do domu", ctl=[3, 26], note="Aby fungoval s přepínačem u zadních vrat, musí být také střídavý (č. 6)."),
    36: dict(name="Garáž u zadních vrat", ctl=[3, 26]),
    23: dict(name="Čidlo hala", ctl=[25, 15]), 24: dict(name="Čidlo závětří", ctl=[4]),
    37: dict(name="Varná deska", h=.5, note="Výkres neříká, který spotřebič to je – odhad podle modelu."),
    40: dict(name="Trouby (vysoká skříň)", h=1.0, note="Odhad podle modelu."),
    63: dict(name="Spotřebič – upřesnit", note="Ve výkresu bez popisu."), 53: dict(name="Pračka", note="V projektu je pračka tady, v 3D modelu v technické místnosti – rozhodnout."),
    38: dict(name="Nad linkou", h=1.15), 39: dict(name="Nad linkou", h=1.15), 41: dict(name="Lednice", h=1.9, note="Nad / za lednicí – podle zvoleného typu."),
    42: dict(name="Ostrůvek", h=.6), 44: dict(name="Data u TV", h=.5), 45: dict(name="TV obývák", h=1.1, note="Anténní kabel nebude, stačí datový (e-mail 29. 11.)."),
    50: dict(name="Hlavní rozvaděč", x=7.45, z=-7.66, h=1.5, note="Rozhodnuto: skříň bude u vchodu, vedou z ní všechny dráty. Mezi vchodem a dveřmi do garáže je asi 43 cm zdi – rozměr skříně ověřit."), 54: dict(h=1.2, note="Koupelnové zóny potvrdí elektrikář."), 60: dict(h=1.1), 62: dict(h=1.1), 59: dict(name="Venkovní zásuvka", h=.6),
    76: dict(h=2.4), 77: dict(h=2.4), 78: dict(h=2.4), 20: dict(name="U zrcadla"), 21: dict(name="LED schodiště", note="Výška není ve výkresu – upřesnit."), 22: dict(name="LED schodiště", note="Výška není ve výkresu – upřesnit."),
    16: dict(name="Pod horní skříňky"), 17: dict(name="Pod horní skříňky"), 8: dict(name="Kamera ulice"), 7: dict(name="Kamera vchod", h=2.3), 9: dict(name="Kamera zahrada"),
    57: dict(name="Data pracovna"),
}
V2 = {
    20: dict(name="Koupelna", ctl=[1, 2, 49, 50]), 21: dict(name="WC", ctl=[3, 73]), 22: dict(name="Ložnice", ctl=[14, 67, 63]), 23: dict(name="Šatna", ctl=[18, 19]),
    24: dict(name="Dětský sever (z chodby)", ctl=[6, 59, 60], note="Zakresleno na chodbě – viz návrh vypínače uvnitř pokoje."),
    25: dict(name="Dětský jih (z chodby)", ctl=[7, 57, 58], note="Značka ve výkresu ležela ve dveřích, posunuto na nejbližší zeď. Viz návrh uvnitř pokoje."),
    26: dict(name="Technická místnost", ctl=[5]), 27: dict(name="Schodiště (nahoře)", ctl=[0, 4, "v1-6", "v1-21", "v1-22"]), 28: dict(name="Terasa – světla", ctl=[61, 62]),
    44: dict(name="TV ložnice", z=-5.6, h=1.3, note="Značka ve výkresu ležela ve dveřích do šatny, posunuto na zeď, kde je TV v modelu."),
    29: dict(name="U umyvadel", h=1.15, note="Koupelnové zóny potvrdí elektrikář."), 30: dict(name="U umyvadel", h=1.15, note="Koupelnové zóny potvrdí elektrikář."),
    2: dict(name="U zrcadla", x=3.45), 4: dict(h=1.3, note="Možná totéž světlo jako na výkresu 1. NP – ověřit."),
    15: dict(name="Lampička u postele", h=1.2), 16: dict(name="Lampička u postele", h=1.2), 64: dict(h=1.2, name="Nepřímé světlo za postelí"),
    41: dict(name="U postele", h=.7), 42: dict(name="U postele", h=.7), 32: dict(h=1.1), 34: dict(name="U postele"), 38: dict(name="U postele"),
}

docs = json.loads(pathlib.Path(sys.argv[1]).read_text())["documents"]
val = lambda v: next(iter(v.values()))
for f, over in ((1, V1), (2, V2)):
    d = next(d for d in docs if ("1. NP" if f == 1 else "2. NP") in val(d["fields"]["name"]))
    for i, q in enumerate(json.loads(val(d["fields"]["objs"]))):
        o = dict(over.get(i, {}))
        x, z = (q["x"] - 841.5) / 95.24, -11 + (q["y"] - 470.4) / 95.24
        x, z = o.pop("x", x), o.pop("z", z)
        ctl = [c if isinstance(c, str) else f"v{f}-{c}" for c in o.pop("ctl", [])]
        if q["k"] == "orient" and f == 1 and 3.65 <= x <= 5.5 and z < -8: o["h"] = round(stair_y(x, z) + .25, 2)
        if q["k"] == "strip" and 3.65 < x < 5.5: o.update(m="ceil", h=2.6)
        add(f"v{f}-{i}", q["k"], f, x, z, "pred", src="vykres", ctl=ctl, **o)

P = lambda key, k, f, x, z, name, note="", **kw: add("n-" + key, k, f, x, z, "navrh", name, note, src="navrh", **kw)
v1, v2 = (lambda *a: [f"v1-{i}" for i in a]), (lambda *a: [f"v2-{i}" for i in a])
# --- 1. NP
P("kuch-sw", "sw", 1, 5.65, -6.25, "Kuchyň – bodovky a závěsná světla", "Kuchyňská světla neměla ve výkresu vypínač.", ctl=v1(64, 65, 66, 67, 68, 69, 70))
P("amb-sw", "sw", 1, 5.73, -6.25, "Obývák – nepřímé světlo", ctl=v1(71, 72, 73, 19))
P("linka-sw", "sw", 1, .5, -4.75, "LED pod skříňkami", "Vypínač přímo nad linkou.", h=1.15, ctl=v1(16, 17))
P("obyv-sw2", "sw2", 1, 6.75, -.5, "Obývák – hlavní (u terasy)", "Druhý ze dvojice střídavých – první je u dveří z haly.", ctl=v1(0, 18, 82, 83, 84, 85))
P("prac-amb", "sw", 1, 3.5, -7.86, "Pracovna – nepřímé světlo", ctl=v1(76, 77, 78))
P("tv-sock1", "sock2", 1, 6.7, -6.25, "Za TV", "U TV stěny nebyla ve výkresu žádná zásuvka 230 V.", h=1.1)
P("tv-sock2", "sock2", 1, 6.9, -6.25, "U TV – přehrávač, konzole", h=.3)
P("smoke1", "smoke", 1, 5.6, -7.2, "Hlásič kouře", "Umístění a počet ověřit podle požárně bezpečnostního řešení.")
P("ap1", "ap", 1, 4.6, -7.1, "Wi-Fi 1. NP", "Datový kabel z rozvaděče.")
P("bell", "bell", 1, 7.95, -8.85, "Zvonek / videotelefon", out=True)
P("re", "rd", 1, 7.95, -9.3, "Elektroměrový rozvaděč", "Vedle vchodových dveří podle zadání elektrikáři z 29. 11.; přesné místo je návrh.", h=1.3, out=True)
P("wallbox", "wallbox", 1, 7.95, -5.6, "Wallbox", "V garáži podle zadání z 29. 11.; přesné místo je návrh.")
P("vrata1", "sock", 1, 9.4, -4.9, "Pohon vrat – ulice", "Jen pokud budou vrata na pohon.", m="ceil")
P("vrata2", "sock", 1, 9.4, -3.0, "Pohon vrat – zahrada", "Jen pokud budou vrata na pohon.", m="ceil")
P("ter-sock", "sock2", 1, 2.35, .1, "Venkovní zásuvka terasa", h=.6)
P("tc", "appl", 1, 4.5, -11.1, "Tepelné čerpadlo – venkovní jednotka", "Podle polohy jednotky v modelu.")
P("ac104", "acc", 1, 5.2, -3.35, "Klimatizace obývák", "Do budoucna. Stropní (kazetová) jednotka podle schůzky s JM Klima 1. 12.; přesné místo je odhad.")
P("ac103", "ac", 1, 3.5, -9.2, "Klimatizace pracovna", "Do budoucna. Nástěnná jednotka podle schůzky s JM Klima 1. 12.; přesné místo je odhad.")
# --- 2. NP
P("chodba-a", "sw2", 2, 3.7, -7.56, "Chodba – bodovky (u schodů)", "Chodba neměla ve výkresu vypínač.", ctl=v2(8, 9, 10, 11, 12, 13))
P("chodba-b", "sw2", 2, 7.6, -3.0, "Chodba – bodovky (u terasy)", ctl=v2(8, 9, 10, 11, 12, 13))
P("204-sw", "sw", 2, 7.95, -7.52, "Dětský sever – uvnitř", "Hned za dveřmi na straně kliky. Když vyhovuje, vypínač z chodby smažte.", ctl=v2(6, 59, 60))
P("205-sw", "sw", 2, 7.95, -5.2, "Dětský jih – uvnitř", "Hned za dveřmi na straně kliky. Když vyhovuje, vypínač z chodby smažte.", ctl=v2(7, 57, 58))
P("post-a", "sw2", 2, .5, -5.56, "Ložnice – u postele", "Ovládání hlavního světla z postele. U dveří pak musí být také střídavý.", h=.85, ctl=v2(14, 15))
P("post-b", "sw2", 2, .5, -3.46, "Ložnice – u postele", "Ovládání hlavního světla z postele. Tři místa ovládání = doplnit křížový přepínač.", h=.85, ctl=v2(14, 16))
P("loz-amb", "sw", 2, 3.59, -6.25, "Ložnice – nepřímé světlo", "Nepřímá světla v ložnici neměla ve výkresu vypínač.", ctl=v2(17, 64, 65, 66))
P("smoke2", "smoke", 2, 4.9, -7.1, "Hlásič kouře", "Umístění a počet ověřit podle požárně bezpečnostního řešení.")
P("ap2", "ap", 2, 6.1, -6.9, "Wi-Fi podkroví", "Datový kabel z rozvaděče.")
P("tcin", "appl", 2, 7.6, -8.8, "Tepelné čerpadlo – vnitřní jednotka", "Podle polohy v modelu.", h=1.6)
P("pracka", "sock2", 2, .5, -7.68, "Pračka + sušička", "Vedle věže s pračkou, co nejdál od vany. Zóny v koupelně a chránič určí elektrikář.", h=1.1)
P("fve", "appl", 2, 7.6, -9.55, "FVE – střídač a baterie", "Podle polohy v modelu.", h=1.1)
P("rekup", "appl", 2, 5.1, -7.8, "Rekuperace", "Podle polohy v modelu.", h=1.6)
P("vir", "appl", 2, 7.4, -.6, "Vířivka / sauna", "Zatím nerozhodnuto, jen příprava. Chránič a zóny určí elektrikář.", h=.5)
P("ter2-sock", "sock2", 2, 5.7, -2.25, "Venkovní zásuvka terasa", h=.5)
P("ac207", "ac", 2, 2.9, -2.8, "Klimatizace ložnice", "Do budoucna. Nástěnná jednotka podle schůzky s JM Klima 1. 12.; přesné místo je odhad.", h=2.0)
P("ac204", "ac", 2, 8.0, -8.2, "Klimatizace dětský sever", "Do budoucna. Nástěnná jednotka podle schůzky s JM Klima 1. 12.; přesné místo je odhad.")
P("ac205", "ac", 2, 8.0, -3.6, "Klimatizace dětský jih", "Do budoucna. Nástěnná jednotka podle schůzky s JM Klima 1. 12.; přesné místo je odhad.")
# --- stínění (typ zatím nerozhodnut)
Z = "Typ (žaluzie / roleta / screen) není rozhodnutý. Potřeba je přívod k motoru do boxu nad oknem."
L = " Zalomené okno do střechy – možnosti stínění ověřit u dodavatele."
def zal(key, f, x, z, nz, y, w, name, note=Z):
    r = room_of(f, x, z + nz * .15); y0 = r[3] if r else -.15
    P("zal-" + key, "zal", f, x, z, name, note, h=y - y0, m="wall", n=(0, nz), w=w, out=True)
zal("hs", 1, 4.925, 0, 1, 2.32, 3.25, "Stínění HS portál")
zal("kuch", 1, 1.55, 0, 1, 2.32, 1.0, "Stínění okno kuchyň")
zal("prac", 1, 2.2, -11, -1, 2.32, 1.5, "Stínění okno pracovna")
zal("loz", 2, 4.075, -2.3, 1, 5.5, 1.55, "Stínění balkonové dveře ložnice")
zal("chod", 2, 7.0, -2.3, 1, 5.5, .9, "Stínění dveře chodba–terasa")
zal("loz2", 2, 1.125, 0, 1, 4.5, 1.15, "Stínění zalomené okno ložnice", Z + L)
zal("205", 2, 9.23, 0, 1, 4.5, 1.5, "Stínění zalomené okno dětský jih", Z + L)
P("zs-hs", "zalsw", 1, 6.83, -.5, "Žaluzie obývák + kuchyň", ctl=["n-zal-hs", "n-zal-kuch"])
P("zs-prac", "zalsw", 1, 3.5, -7.94, "Žaluzie pracovna", ctl=["n-zal-prac"])
P("zs-loz", "zalsw", 2, 3.12, -2.8, "Žaluzie ložnice", ctl=["n-zal-loz", "n-zal-loz2"])
P("zs-205", "zalsw", 2, 7.95, -5.28, "Žaluzie dětský jih", ctl=["n-zal-205"])
P("zs-chod", "zalsw", 2, 7.6, -3.08, "Žaluzie chodba", ctl=["n-zal-chod"])

# --- voda, odpad, klimatizace, topení, větrání, dešťovka (2. vlna, zakládá se zvlášť – v = 2)
FIRST = len(items)
FOTO = "Už zabetonováno. Poloha odečtená z fotek ze 16.–18. 9., přesnost asi ±30 cm."
SAN = "Poloha podle projektu a 3D modelu."
def Q(key, k, f, x, z, name, note="", st="navrh", **kw): add("r-" + key, k, f, x, z, st, name, note, src="rozvody", **kw)
F = lambda y, h: dict(m="free", h=round(h - y, 3))                 # volný bod: výška nad ±0 → nad podlahou / terénem
Q("vs", "vs", 1, 5.97, -12.5, "Vodoměrná šachta", "Vodovodní přípojka je hotová, vodoměr je osazený (27. 10.).", "pred", **F(-.15, -.6))
Q("huv", "huv", 1, 6.45, -10.5, "Vstup vody a hlavní uzávěr", "Podle situačního výkresu vstupuje voda do domu přibližně tady; ověřit na stavbě.")
Q("wc102", "wc", 1, 6.07, -10.5, "WC", SAN, "pred")
Q("umy102", "umy", 1, 5.65, -9.36, "Umyvadlo", SAN, "pred")
Q("spr102", "sprcha", 1, 7.4, -10.1, "Sprcha", SAN, "pred")
Q("drez", "drez", 1, .5, -1.9, "Kuchyňský dřez", SAN + " Podle vybrané linky se může posunout.", "pred")
Q("mycka", "mycka", 1, .5, -2.6, "Myčka", "Vedle dřezu; potvrdí se s kuchyní.")
Q("koh", "kohout", 1, 2.67, .1, "Venkovní dřez / kohout na terase", "Venkovní dřez je v 3D modelu. Přívod nezámrzný nebo s vypouštěním na zimu.")
Q("wc206", "wc", 2, .5, -6.95, "WC", SAN, "pred")
Q("umy206", "umy", 2, 1.4, -7.42, "Umývátko", "Jen drobně v projektu, v 3D modelu není – potvrdit.")
Q("vana", "vana", 2, .5, -9.41, "Vana", SAN, "pred")
Q("umy203a", "umy", 2, 3.5, -9.72, "Umyvadlo 1", SAN, "pred")
Q("umy203b", "umy", 2, 3.5, -9.2, "Umyvadlo 2", SAN, "pred")
Q("koh202", "kohout", 2, 7.6, -7.85, "Výlevka / kohout v technické", "Hodí se na úklid a dopouštění topení.")
Q("jimka", "jimka", 1, 9.35, -9.2, "Jímka na splašky", "Jímka 6,4 m³ je osazená (17. 9.). Odvětrání trubkou po fasádě nahoru dohodnuto 11. 12.", "pred", **F(-.15, -.7))
Q("stupA", "stup", 1, .65, -7.05, "Odpad nahoru pod WC a koupelnu", FOTO, "pred", **F(0, 0))
Q("stupB", "stup", 1, 6.1, -9.95, "Odpad pod WC dole", FOTO, "pred", **F(0, 0))
Q("kanal", "kanal", 1, 9.4, -4.2, "Kanálek v garáži", "Rozhodnuto: ven bokem skrz zeď a kolem domu dozadu do vsakovacího koše. Vsakování vody z garáže a změnu proti povolení probrat s projektantem.", "pred", **F(-.1, -.1))
Q("acout", "acout", 2, 10.4, -6.9, "Klimatizace – venkovní jednotka", "Do budoucna, na střeše přes prostupovou tašku. Místo je odhad: strana mimo solární panely. Hlídat hluk k sousedům.", **F(2.95, 7.4))
Q("rozd1", "rozd", 1, .5, -5.96, "Rozdělovač podlahovky 1. NP", "Místo je návrh – ve spíži se uvolnilo po elektrickém rozvaděči.")
Q("rozd2", "rozd", 2, 5.65, -9.5, "Rozdělovač podlahovky podkroví", "Místo je návrh.")
Q("zebrik", "zebrik", 2, 3.5, -8.35, "Žebřík na ručníky", "Podle poptávky doplňuje v koupelně podlahovku. Místo je návrh.")
Q("hup", "hup", 1, 1.5, -12.9, "Plyn – hlavní uzávěr (HUP)", "Přípojka odložena na začátek roku 2027. Kotel teď nebude, jen příprava trasy.", "pred", **F(-.15, .5))
VZ = "Projekt rekuperace se teprve nechá udělat. Do té doby je to jen představa, kde by ventil byl."
for k, f, x, z, n, kk in (("103", 1, 1.2, -9.6, "Pracovna", "vin"), ("104a", 1, 6.6, -1.2, "Obývák", "vin"), ("104b", 1, 3.6, -1.2, "Obývák", "vin"), ("204", 2, 9.9, -8.6, "Dětský sever", "vin"), ("205", 2, 9.9, -3.0, "Dětský jih", "vin"), ("207", 2, 1.6, -3.6, "Ložnice", "vin"),
                       ("102", 1, 6.2, -9.4, "WC + sprcha", "vout"), ("kuch", 1, 1.2, -4.7, "Kuchyň", "vout"), ("203", 2, 1.4, -8.6, "Koupelna", "vout"), ("206", 2, 1.4, -6.95, "WC", "vout"), ("208", 2, 5.2, -4.5, "Šatna", "vout")):
    Q("vz" + k, kk, f, x, z, ("Čerstvý vzduch – " if kk == "vin" else "Odtah – ") + n, VZ)
# zabezpečení a elektro venku
MG = "Skrytý kontakt je v objednaných oknech a dveřích (NOVOK N1067). Kabel k ústředně natáhnout už v hrubé stavbě."
for k, f, x, z, nx, nz, n in (("vchod", 1, 7.45, -8.36, -1, 0, "vchodové dveře"), ("prac", 1, 2.2, -10.55, 0, 1, "okno pracovna"), ("hs", 1, 4.925, -.45, 0, -1, "HS portál"), ("kuch", 1, 1.55, -.45, 0, -1, "okno kuchyň"), ("207", 2, 4.075, -2.75, 0, -1, "dveře ložnice – terasa"), ("201", 2, 7.0, -2.75, 0, -1, "dveře chodba – terasa")):
    Q("mg-" + k, "mag", f, x, z, "Kontakt – " + n, MG, "pred", m="wall", n=(nx, nz), h=2.15)
Q("alarm", "alarm", 1, 6.72, -8.95, "Ústředna zabezpečení", "Místo pro budoucí ústřednu, sem se svedou kabely od kontaktů. Místo je návrh.")
Q("ss300", "ss300", 1, 11.7, -13.2, "Přípojková skříň SS300", "Společná se sousedem, potvrdilo EG.D 11. 9. Poloha je přibližná.", "pred", **F(-.15, .6))
Q("fvep", "fvep", 2, 5.6, -7.4, "Solární panely – začátek kabelů", "Dodavatel ani počet panelů nejsou rozhodnuté; jde o trasu ze střechy do technické místnosti.", **F(2.95, 7.05))
Q("svodsz", "svod", 1, .05, -11.35, "Okapový svod", "Podle situačního výkresu.", "pred", **F(-.15, .4))
Q("svodsv", "svod", 1, 11.2, -11.35, "Okapový svod", "Voda zepředu povede podél boku domu dozadu do nádrže.", "pred", **F(-.15, .4))
Q("svodjz", "svod", 1, .05, .35, "Okapový svod", "Podle situačního výkresu.", "pred", **F(-.15, .4))
Q("svodjv", "svod", 1, 11.2, .35, "Okapový svod", "Podle situačního výkresu.", "pred", **F(-.15, .4))
Q("vsak", "vsak", 1, 4.7, 3.35, "Vsak dešťové vody", "4× AS-KRECHT podle situačního výkresu.", "pred", **F(-.15, -.6))
for i in items[FIRST:]: i["v"] = 2
# 3. vlna: rozhodnutí rodiny (pračka v koupelně, nádrž na dešťovku)
THIRD = len(items)
Q("pr203", "pracka", 2, .5, -8.1, "Pračka, na ní sušička", "Rozhodnuto: v koupelně vedle vany místo sprchového koutu.", "pred")
Q("nadrz", "nadrz", 1, 9.2, 3.3, "Nádrž na dešťovou vodu", "Rozhodnuto: dešťovka ze střechy půjde do podzemní nádrže. Místo, velikost a přepad do vsaku jsou můj návrh.", **F(-.15, -.6))
for i in items[THIRD:]: i["v"] = 3

keys = {i["key"] for i in items}
for i in items:
    assert all(c in keys for c in i["ctl"]), i
    print(i["key"], i["k"], i.pop("_room"), i["m"], i["x"], i["z"], i["h"], i["n"], i["name"])
# hodnoty z první verze: 2. vlna je na webu změní jen tam, kde je mezitím nikdo neupravil
OLD = {"v1-50": dict(x=.45, z=-5.964, h=1.5, note=""), "v1-53": dict(name="Spotřebič ve sprše – upřesnit", note="Ve výkresu bez popisu (ohřívač, žebřík, pračka?)."),
       "n-tc": dict(x=3.3, z=-11.0), "n-ac104": dict(k="ac", x=7.45, z=-1.6, h=2.2, note="Zadání počítá s 5 vnitřními jednotkami; místnosti a místa jsou odhad."),
       **{f"n-ac{r}": dict(note="Místo je odhad.") for r in (103, 204, 205, 207)}}
OLD3 = {"v1-50": dict(note="Skříň u vstupních dveří podle zadání (29. 12.); vedou z ní všechny dráty. Ve výkresu byla ve spíži. Mezi vchodem a dveřmi do garáže je asi 43 cm zdi – rozměr skříně ověřit."),
        "n-pracka": dict(x=7.65, z=-8.1, h=1.1, note="Podle polohy v modelu."),
        "r-kanal": dict(st="navrh", note="Nerozhodnuto: ven k dešťovce, do jímky, nebo vůbec. Změnu proti povolení probrat s projektantem."),
        "r-svodsv": dict(note="Podle situačního výkresu. Jak pokračuje voda ze severní strany do vsaku, z výkresu není jasné."),
        **{i["key"]: dict(note="Rekuperace je poptaná, rozvody zatím nejsou navržené. Tohle je jen představa, kde by ventil byl.") for i in items if i["key"].startswith("r-vz")}}
GONE3 = ["v1-53", "r-pr102", "r-pr202", "r-spr203", "r-krbv"]      # pračka dole i v 202, sprcha v koupelně, vzduch ke krbu
items = [i for i in items if i["key"] not in GONE3]
rooms = [dict(id=r[0], f=r[1], name=r[2], y=r[3], c=r[4], r=r[5]) for r in ROOMS]
(ROOT / "assets/elektro-navrh.json").write_text(json.dumps(dict(rooms=rooms, items=items, old=OLD, old3=OLD3, gone3=GONE3), ensure_ascii=False, separators=(",", ":")).replace('},{"key"', '},\n{"key"'), encoding="utf-8")
print(len(items), "prvků")
