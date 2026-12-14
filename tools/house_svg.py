#!/usr/bin/env python3
"""Silueta domu pro stránku Poptávky (poptavky.html).

Kreslí stylizovaný dům ve dvou pohledech – vlevo pohled ze zahrady (jih),
vpravo řez domem (sever = ulice vlevo, jih = zahrada vpravo). Každý díl je
skupina `<g class="hz" data-z="<zóna>">`; zóny (id) odpovídají `ZONES`
v poptavky.html – podle nich stránka díly zvýrazňuje a filtruje.

Spuštění přepíše blok mezi značkami <!--HOUSE-SVG--> … <!--/HOUSE-SVG-->
v poptavky.html:

    python3 tools/house_svg.py
"""
import pathlib
import re

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = []


def r(x, y, w, h, cls, extra=''):
    return f'<rect x="{x:g}" y="{y:g}" width="{w:g}" height="{h:g}" class="{cls}"{extra}/>'


def poly(pts, cls, extra=''):
    p = ' '.join(f'{x:g},{y:g}' for x, y in pts)
    return f'<polygon points="{p}" class="{cls}"{extra}/>'


def line(x1, y1, x2, y2, cls, extra=''):
    return f'<line x1="{x1:g}" y1="{y1:g}" x2="{x2:g}" y2="{y2:g}" class="{cls}"{extra}/>'


def path(d, cls, extra=''):
    return f'<path d="{d}" class="{cls}"{extra}/>'


def z(zone, *parts):
    """Jedna klikací zóna (může se v obrázku objevit víckrát)."""
    OUT.append(f'<g class="hz" data-z="{zone}">' + ''.join(parts) + '</g>')


def plain(*parts):
    OUT.append(''.join(parts))


# ============================================================
#  VLEVO – pohled ze zahrady (jih)
# ============================================================
G = 380  # terén
plain('<text x="270" y="22" class="h-title" text-anchor="middle">Pohled ze zahrady</text>')

# zahrada (trávník před domem)
z('zahrada', r(0, G, 540, 14, 'h-grass'),
  *[path(f'M{x},{G} q3,-7 6,0 q3,-9 7,0', 'h-grassline') for x in range(6, 530, 26)])

# oplocení po stranách
z('plot', *[r(x, 334, 9, 46, 'h-fence') for x in (6, 17, 28)], r(4, 340, 36, 4, 'h-fence2'),
  *[r(x, 334, 9, 46, 'h-fence') for x in (500, 511, 522)], r(498, 340, 36, 4, 'h-fence2'))

# fasáda + sokl
z('fasada', r(80, 226, 400, 154, 'h-wall'), r(80, 364, 400, 16, 'h-sokl'))

# střecha (rovina od okapu k hřebeni) s řadami tašek
z('strecha', poly([(64, 232), (496, 232), (488, 90), (72, 90)], 'h-roof'),
  *[line(66 + (i * 0.4), y, 494 - (i * 0.4), y, 'h-tile') for i, y in enumerate(range(102, 230, 12))])

# hromosvod na hřebeni + svod
z('hromosvod', line(74, 88, 486, 88, 'h-lightning'), line(476, 90, 488, 232, 'h-lightning'),
  *[line(x, 88, x, 78, 'h-lightning') for x in (110, 270, 450)],
  line(74, 88, 486, 88, 'h-hit'))

# komín
z('komin', r(330, 56, 22, 38, 'h-chimney'), r(326, 52, 30, 6, 'h-chimcap'))

# fotovoltaika nad lodžií
fve = [r(196 + c * 25, 100 + rr * 24, 23, 22, 'h-pv') for rr in range(2) for c in range(6)]
z('fve', r(194, 98, 152, 50, 'h-hitbox'), *fve, *[line(196 + c * 25 + 11.5, 100 + rr * 24, 196 + c * 25 + 11.5, 122 + rr * 24, 'h-pvline')
                 for rr in range(2) for c in range(6)])

# zalomená (střešní + fasádní) okna vlevo a vpravo
for x0 in (114, 370):
    z('stresni_okna', r(x0, 166, 56, 88, 'h-frame'), r(x0 + 5, 171, 46, 78, 'h-glass'),
      line(x0, 232, x0 + 56, 232, 'h-frameline'))

# lodžie (zapuštěná terasa v podkroví) – terasa, dveře, zábradlí
z('terasa', poly([(206, 232), (334, 232), (334, 152), (270, 138), (206, 152)], 'h-loggia'),
  r(206, 226, 128, 6, 'h-deck'))
z('okna', r(248, 166, 44, 62, 'h-frame'), r(252, 170, 36, 56, 'h-glass'))
z('zabradli', r(206, 198, 128, 34, 'h-rail'), line(206, 198, 334, 198, 'h-railtop'))

# okap a svody
z('klempir', r(62, 229, 436, 7, 'h-gutter'), r(86, 236, 6, 128, 'h-gutter'), r(468, 236, 6, 128, 'h-gutter'))

# okna a terasové (HS) dveře v přízemí
z('okna', r(110, 284, 52, 56, 'h-frame'), r(115, 289, 42, 46, 'h-glass'),
  r(238, 284, 94, 80, 'h-frame'), r(243, 289, 42, 75, 'h-glass'), r(285, 289, 42, 75, 'h-glass'))
# stínění – boxy venkovních žaluzií nad okny
z('stineni', r(108, 276, 56, 8, 'h-blind'), r(236, 276, 98, 8, 'h-blind'),
  *[line(117, y, 155, y, 'h-blindline') for y in range(289, 300, 4)])

# garážová vrata do zahrady
z('vrata', r(358, 276, 104, 88, 'h-gate'), *[line(360, y, 460, y, 'h-gateline') for y in range(292, 364, 16)])

# pergola + zahradní terasa (vlevo před domem)
z('pergola', r(28, 374, 206, 6, 'h-wood2'),
  r(44, 270, 8, 104, 'h-wood'), r(140, 270, 8, 104, 'h-wood'), r(224, 270, 8, 104, 'h-wood'),
  r(26, 262, 212, 10, 'h-wood'), *[r(x, 256, 6, 8, 'h-wood2') for x in range(34, 232, 22)])

# ============================================================
#  VPRAVO – řez domem (sever / ulice vlevo – jih / zahrada vpravo)
# ============================================================
plain('<text x="800" y="22" class="h-title" text-anchor="middle">Řez domem</text>')
plain('<text x="604" y="366" class="h-small" text-anchor="middle">ulice</text>',
      '<text x="1000" y="300" class="h-small" text-anchor="middle">zahrada</text>')


def f0(x):
    """Vnější líc střechy (sklon ~33°, okap 4,3 m, hřeben 8,2 m)."""
    return 264 - 0.693 * (x - 650) if x <= 800 else 160 + 0.693 * (x - 800)


def roof_band(x_pts, off_a, off_b):
    top = [(x, f0(x) + off_a) for x in x_pts]
    bot = [(x, f0(x) + off_b) for x in reversed(x_pts)]
    return top + bot


plain(r(556, G, 484, 70, 'h-soil'))

# zahrada na jihu, vjezd na severu
z('zahrada', r(954, G - 6, 86, 6, 'h-grass'))
z('vjezd', r(556, G - 6, 90, 6, 'h-paving'), *[line(x, G - 6, x, G, 'h-pavline') for x in range(566, 646, 12)])
z('plot', r(1030, 334, 8, 46, 'h-fence'))

# přípojky v zemi (voda, plyn, elektro) od ulice k domu
z('pripojky', line(556, 396, 646, 396, 'h-pipe-w'), line(556, 403, 646, 403, 'h-pipe-g'),
  line(556, 410, 646, 410, 'h-pipe-e'), r(562, 352, 12, 22, 'h-box'))
# jímka
z('jimka', r(572, 418, 58, 28, 'h-tank'), line(572, 426, 630, 426, 'h-tankline'))
# retenční nádrž a vsak
z('retence', r(978, 404, 54, 34, 'h-tank2'), *[line(x, 404, x, 438, 'h-tankline') for x in (992, 1005, 1018)])

# základy (deska + pasy)
z('zaklady', r(646, 381, 308, 11, 'h-concrete'), r(646, 392, 24, 24, 'h-concrete'),
  r(930, 392, 24, 24, 'h-concrete'), r(788, 392, 22, 20, 'h-concrete'))

# vnitřní kanalizace (z koupelny dolů a k jímce)
z('kanalizace', path('M733,297 V424 H630', 'h-pipe-k'))
# vnitřní voda (od přípojky nahoru do koupelny)
z('voda', path('M646,396 H724 V286', 'h-pipe-w'))

# podlahové topení + potěr (1. NP a podkroví)
z('podlahovka', r(664, 375, 272, 6, 'h-screed'), path('M666,378 ' + ' '.join(f'q4,-3 8,0 q4,3 8,0' for _ in range(16)), 'h-heat'),
  r(664, 300, 236, 4, 'h-screed'), path('M666,302 ' + ' '.join(f'q4,-2 8,0 q4,2 8,0' for _ in range(14)), 'h-heat'))
# nášlapné vrstvy podlah
z('podlahy', r(664, 372, 272, 3, 'h-floor'), r(664, 297, 236, 3, 'h-floor'))
# strop nad 1. NP
z('strop', r(664, 304, 236, 8, 'h-concrete'), r(900, 305, 36, 7, 'h-concrete'))

# obvodové zdivo, příčky
z('zdivo', r(650, 268, 14, 50, 'h-brick'), r(936, 305, 14, 13, 'h-brick'),
  r(760, 312, 6, 18, 'h-brick'), r(740, f0(740) + 18, 6, 297 - (f0(740) + 18), 'h-brick'),
  r(896, f0(896) - 2, 6, 297 - f0(896) + 2, 'h-brick'))
# fasáda (vnější vrstva) + sokl
z('fasada', r(646, 264, 4, 117, 'h-wall'), r(950, 305, 4, 76, 'h-wall'),
  r(646, 362, 4, 19, 'h-sokl'), r(950, 362, 4, 19, 'h-sokl'))
# vnitřní omítky
z('omitky', r(664, 312, 2, 60, 'h-plaster'), r(934, 312, 2, 6, 'h-plaster'), r(664, f0(664) + 18, 2, 297 - f0(664) - 18, 'h-plaster'))

# vchodové dveře (sever) a terasové HS dveře (jih), balkonové dveře lodžie
z('dvere', r(651, 318, 12, 54, 'h-door'), r(659, 342, 2, 8, 'h-handle'))
z('okna', r(937, 318, 12, 54, 'h-glass'), r(936, 318, 14, 2, 'h-frame'),
  r(897, 236, 4, 58, 'h-glass'))
z('stineni', r(950, 311, 8, 7, 'h-blind'))

# lodžie – terasa na stropě obýváku + skleněné zábradlí
z('terasa', r(902, 293, 52, 12, 'h-deck2'), r(902, 290, 52, 3, 'h-deck'))
z('zabradli', r(948, 262, 5, 28, 'h-rail'))

# krov a izolace s SDK (pás pod krytinou)
xs_l = [636, 664, 700, 740, 780, 800]
xs_r = [800, 840, 880, 896]
z('krov', poly(roof_band(xs_l, 0, 9), 'h-rafter'), poly(roof_band(xs_r, 0, 9), 'h-rafter'),
  *[line(x, f0(x), x, f0(x) + 9, 'h-rafterline') for x in range(650, 800, 14)],
  *[line(x, f0(x), x, f0(x) + 9, 'h-rafterline') for x in range(812, 896, 14)])
z('izolace', poly(roof_band([664, 700, 740, 780, 800], 9, 18), 'h-insul'),
  poly(roof_band([800, 840, 880, 896], 9, 18), 'h-insul'))
# krytina (vnější vrstva)
z('strecha', poly(roof_band([636, 700, 760, 800], -5, 0), 'h-roof'), poly(roof_band([800, 850, 896], -5, 0), 'h-roof'))

# komín + krbová vložka
z('komin', r(808, 141, 14, 193, 'h-chimney'), r(805, 137, 20, 5, 'h-chimcap'))
z('krb', r(790, 334, 40, 38, 'h-stove'), r(798, 344, 24, 18, 'h-fire'),
  path('M804,362 q3,-12 6,-4 q2,-10 6,0 q2,-6 2,4 z', 'h-flame'))

# schodiště v hale
steps = [(670, 372)]
x, y = 670, 372
for _ in range(9):
    y -= 7; steps.append((x, y)); x += 9.5; steps.append((x, y))
steps += [(x, 372)]
z('schody', poly(steps, 'h-stairs'))

# vnitřní dveře v příčce
z('dvere_in', r(760, 332, 6, 40, 'h-door2'))

# elektro – rozvaděč a vedení
z('elektro', r(668, 316, 11, 16, 'h-panel'), path('M673,316 V314 H930', 'h-wire'), path('M690,314 V304', 'h-wire'),
  path('M673,332 V360 h6', 'h-wire'))

# kuchyň (ostrůvek) a nábytek
z('kuchyn', r(868, 352, 46, 20, 'h-kitchen'), r(866, 349, 50, 4, 'h-counter'), r(878, 356, 10, 6, 'h-kitchen2'))
z('nabytek', path('M836,372 v-14 h4 v6 h22 v-6 h4 v14 z', 'h-sofa'),
  r(830, 286, 48, 11, 'h-bed'), r(830, 280, 8, 17, 'h-bed2'))

# svítidla
z('svetla', line(884, 312, 884, 324, 'h-lampcord'), poly([(878, 330), (890, 330), (887, 324), (881, 324)], 'h-lamp'),
  line(902, 312, 902, 324, 'h-lampcord'), poly([(896, 330), (908, 330), (905, 324), (899, 324)], 'h-lamp'),
  line(706, f0(706) + 18, 706, 262, 'h-lampcord'), poly([(700, 268), (712, 268), (709, 262), (703, 262)], 'h-lamp'))

# klimatizace – kazeta v obýváku, nástěnná v ložnici, venkovní jednotka
z('klima', r(838, 312, 28, 5, 'h-ac'), r(846, 236, 28, 9, 'h-ac'), r(1000, 352, 26, 22, 'h-acout'),
  f'<circle cx="1013" cy="363" r="7" class="h-fan"/>')

# koupelna v podkroví (vana + WC)
z('koupelna', path('M672,297 v-16 h44 v16 z', 'h-bath'), r(670, 279, 48, 3, 'h-bathrim'),
  path('M722,297 v-10 h10 v-8 h4 v18 z', 'h-bath'))

# technická místnost: TČ (vnitřní jednotka se zásobníkem), kotel, rekuperace
z('tc', r(750, 246, 20, 51, 'h-unit'), r(753, 252, 14, 4, 'h-unitline'),
  r(962, 348, 34, 26, 'h-unit'), f'<circle cx="979" cy="361" r="8" class="h-fan"/>')
z('kotel', r(774, 258, 18, 26, 'h-boiler'), r(779, 264, 8, 6, 'h-unitline'))
z('rekuperace', r(772, 232, 24, 14, 'h-recu'), path('M796,238 H806', 'h-duct'), path('M772,238 H756 V230', 'h-duct'),
  path('M680,316 H930', 'h-duct2'))

# celý dům (pojištění, lešení, kolaudace…) – obrys kolem obou pohledů
z('dum', path('M64,232 L72,90 L488,90 L496,232 L480,232 L480,380 L80,380 L80,232 Z', 'h-outline'),
  path('M636,274 L800,160 L896,226 L902,226 L902,290 L954,290 L954,381 L646,381 L646,274 Z', 'h-outline'))

OUT.insert(0, OUT.pop())  # obrys celého domu dospodu, ať nepřekrývá ostatní díly

SVG = ('<svg class="house" id="house" viewBox="0 0 1040 450" role="img" '
       'aria-label="Silueta domu – klikni na část domu a zobrazí se, co k ní je potřeba poptat">'
       + '\n'.join(OUT) + '</svg>')

if __name__ == '__main__':
    f = ROOT / 'poptavky.html'
    html = f.read_text(encoding='utf-8')
    new, n = re.subn(r'<!--HOUSE-SVG-->.*?<!--/HOUSE-SVG-->',
                     lambda m: '<!--HOUSE-SVG-->' + SVG + '<!--/HOUSE-SVG-->', html, flags=re.S)
    if not n:
        raise SystemExit('V poptavky.html chybí značky <!--HOUSE-SVG--> … <!--/HOUSE-SVG-->')
    f.write_text(new, encoding='utf-8')
    print('Silueta domu vložena do poptavky.html')
