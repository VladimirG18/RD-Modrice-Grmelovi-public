# Úpravy 3D modelu (`RDModrice.glb`)

Skripty, které **editují přímo hotový `RDModrice.glb`** pomocí Blenderu
(balík `bpy`). Používají se, když je potřeba lokální zásah do geometrie a
původní parametrický generátor detailního modelu není po ruce.

> ⚠️ `model.html` načítá glTF **bez DRACOLoaderu**, takže export musí být
> **bez Draco komprese** (skripty to tak mají nastavené).

## `add_gable_window.py`
Vytvoří **zalomená okna** na jižní straně: každé spojí původní střešní a fasádní
okno do jednoho okna, které přechází ze stěny přes okap na střechu (svislá +
šikmá tabule s rámem). Dělá se to na dvou místech:

* **západní štít** – střešní `S0` + fasádní `S2_0` → jedno okno (X 0.55–1.70),
* **východní strana** – 2 střešní `S1`,`S2` + fasádní `S2_1` → jedno okno
  (X 8.65–9.80), stejných rozměrů.

Pod oknem i po jeho stranách se doplní omítka (parapet + špalety), aby
neprosvítal interiér; dlouhý okap na východě se jen nařízne, krátký na západě
smaže celý.

```bash
pip install bpy          # Blender jako Python modul
python add_gable_window.py            # upraví ../../RDModrice.glb na místě
# nebo: python add_gable_window.py vstup.glb vystup.glb
```

Pojmenování nových objektů drží konvence modelu (`vypln_*` = výplně oken,
`RD_Obvod_*` / `RD_strecha_*` = vrstvy stěny / střechy), takže vrstvy i
konfigurátor barev na webu fungují automaticky.

## `blend_to_web_glb.py`
Převede detailní Blender model (`RD_Modrice_model.blend`, výstup privátního generátoru)
na webový `RDModrice.glb`: zruší natočení pozemku, odstraní kamery/světla/stromy,
rozdělí objekty po materiálech, pojmenuje je podle konvence vrstev (`RD_Obvod_*`,
`RD_strecha_*`, `RD_teren_*`, `RD_teren_soused_*`, `vypln_*`, `int_1NP_*`, `int_2NP_*`),
přemapuje materiály na názvy z konfigurátoru a exportuje bez Draco.
**Textury se nepřenášejí** (v .blend jsou jen odkazy `//textures/…`) – barva materiálu
= odstín × odhad průměru textury (`TEX_AVG`), takže barvy jsou přibližné.

```bash
pip install bpy
python blend_to_web_glb.py RD_Modrice_model.blend ../../RDModrice.glb
```
Sestava modelu už nevychází z `add_gable_window.py` + `furnish_interior.py`, ale z .blend.

## `tech_room_202.py`
Srovná techniku v **technické místnosti 202** (podkroví) – navazuje na hotový
`RDModrice.glb` (z `blend_to_web_glb.py`), skript je idempotentní (smaže všechny
`int_2NP_furn_*202*` a vytvoří je znovu):

* **východní stěna od dveří:** sloupec pračka + sušička, **vnitřní jednotka TČ**
  Daikin Altherma 4 H F s integrovaným zásobníkem 180 l (595 × 625 × 1650 mm dle
  katalogu Daikin; samostatný zásobník TV se proto zrušil) s přípoji do stropu a
  **FV baterie** (věž 3 modulů + řídicí modul, ~670 × 150 × 1000 mm – odhad),
* **jižní stěna vlevo od dveří:** nástěnná **rekuperační jednotka**
  (~720 × 570 × 850 mm – odhad) se 4 potrubími Ø160 do stropu a odvodem kondenzátu,
* střed místnosti a místo pod střešním oknem zůstávají volné.

```bash
python tech_room_202.py            # upraví ../../RDModrice.glb na místě
```
Blender při importu přejmenuje duplicitní názvy materiálů na `.001` – skript je po
exportu v JSONu GLB vrátí (`fix_material_names`), ať je konfigurátor barev najde.
