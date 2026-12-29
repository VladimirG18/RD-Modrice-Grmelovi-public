# CLAUDE.md — pracovní kontext pro AI asistenta

Tento soubor si Claude Code načítá automaticky na začátku každé session. Shrnuje,
**jak se v tomhle projektu pracuje a nasazuje**, ať může kdokoli (i levnější model,
např. Sonnet) navázat bez ztráty dosud zjištěných informací.

> Uživatel je česky mluvící (rodina Grmelových). **Odpovídej česky.** Web je statický,
> na GitHub Pages. Cíl: úpravy dělat rovnou „na ostro" a hned viditelné.

---

## 1) Jak se nasazuje na produkci (DŮLEŽITÉ)

### Pravidlo (platí vždy)

Každá hotová a **ověřená** úprava se **rovnou nasazuje na `main`** – bez ptaní
„mám to nasadit?". Po dokončení práce proveď kroky níže (ověření → PR → merge do `main`
→ kontrola deploye) a na konci stručně napiš, že je změna na produkci.
**Výjimka:** když ověření selže nebo si nejsi jistý, že je změna bezpečná, nenasazuj
a napiš proč.

Web je **statický** a běží na **GitHub Pages**. Nasazení = **merge do větve `main`**:

1. Pracuj na své feature větvi (název dostaneš v zadání session, typicky
   `claude/...`). Commituj s jasnými zprávami.
2. Otevři PR do `main` a **smerguj** ho (merge commit). Po mergi se automaticky spustí
   workflow **„pages build and deployment"** (event `dynamic`, id `295816194`) a web
   se nasadí na `https://vladimirg18.github.io/RD-Modrice-Grmelovi-public/`.
3. **Ověř deploy**: přes GitHub MCP `actions_list` / `actions_get` (workflow
   `295816194`, filtr `branch:main, event:dynamic`) zkontroluj, že poslední běh má
   `conclusion: success`. Deploy trvá ~40–60 s.
4. **Pokud byl PR pro tvou větev už smergován**, začni další práci nad čerstvým
   `origin/main`: `git fetch origin main && git checkout -B <tvá-větev> origin/main`
   (rozdělané změny předtím ulož `git stash -u`, po přepnutí `git stash pop`).

GitHub operace dělej přes **GitHub MCP nástroje** (`mcp__github__*`), ne přes `gh`.
Repo: `VladimirG18/RD-Modrice-Grmelovi-public`. PR body zakonči footerem
`🤖 Generated with [Claude Code](https://claude.com/claude-code)`.

Před pushem lokálně ověř (nejlépe v prohlížeči přes Playwright, viz §5).

---

## 2) Struktura webu

- `index.html` – **Přehled** (hero + „Co se děje na stavbě" + dlaždice ve skupinách Stavba/Plánování/Dům/Nápady).
  Blok „Co se děje" plní `assets/prehled.js`: probíhající fáze a otevřené kroky (z harmonogramu), posledních
  6 fotek a 6 dlaždic (rozpočet, úkoly, výběry, deník, požadavky, vady a nedodělky). Jen čte, přes `assets/data.js`.
- `assets/data.js` – **lehké čtení sdílených dat přes Firestore REST** (bez Firebase SDK): `listDocs`
  (s `mask.fieldPaths`), `queryDocs` (`:runQuery`, např. nejnovější fotky), `getDocsById` (`:batchGet`,
  náhledy jen zobrazených fotek), `loadTimeline` (harmonogram → fallback localStorage → `DEFAULT_PHASES`).
  Je tu i sdílená logika fází fotek: `phaseForDate` a `effectivePhase` (uložená fáze, jinak podle data;
  ručně zvolené „bez fáze" = `phaseManual:true`). `fotky.js` je odsud re-exportuje.
- `stavba.html` – **Postup stavby**, generuje ho `assets/stavba.js` živě z harmonogramu (fáze, kroky, postup),
  k fázím přiřadí fotky (`effectivePhase`) a součet navázané kategorie rozpočtu. Klik na fázi = detail
  v modálu (odkaz `stavba.html#faze=<id>`). Ručně psaná historie a odkazy, které v harmonogramu nejsou
  (data povolení, průběh základů, odkazy na přípojky…), jsou v poli `EXTRA` v `stavba.js` (párují se
  regexem podle názvu fáze). Stav stavby se tedy **mění jen v Harmonogramu**.
- `model.html` – **interaktivní 3D model** (three.js r0.160 přes importmap z unpkg):
  otáčení/procházka/vrstvy (vč. sousedních domů), **konfigurátor barev** (fasáda,
  střecha, okna, dveře, vrata, klempířské, sokl, obklad, ocel, vjezd, interiér, podlahy,
  sklo) + **sdílení podoby odkazem** a **denní doba** (osvětlení), a **„✏️ Navrhnout úpravu"**
  (nástěnka požadavků – zachytí pohled kamery + screenshot, do kterého jde kreslit;
  dále **📍 špendlík** = klik do náhledu → raycast → přesný bod + název dílu,
  **rychlé volby typu** úpravy, **diktování hlasem** cs-CZ a **kontext scény** = barvy+vrstvy);
  **🔧 Posunout prvek** (TransformControls) = táhni nábytek (živě) / okna+dveře (průhledný „duch" = návrh),
  posun jde uložit jako požadavek (`move`) i nasdílet odkazem (`#move=`, jen nábytek).
- `informace.html`, `material.html`, `dokumentace.html` – obsahové stránky.
- `harmonogram.html` – sdílený harmonogram (`assets/harmonogram.js`). Fáze jdou sbalit (stav si pamatuje
  prohlížeč v `rdmodrice-harmonogram-sbalene`; hotové fáze jsou ve výchozím stavu sbalené), nad seznamem
  „Rozbalit vše / Sbalit hotové / Sbalit vše". Na mobilu je krok kompaktní (grid), tažení ⠿ se na dotykových
  displejích skrývá (HTML5 drag&drop tam nefunguje) – zůstávají šipky ▲▼.
- `checklist.html` – **Úkoly** (adresa zůstala kvůli starým odkazům): jeden sdílený seznam úkolů rodiny
  (`assets/ukoly.js`, kolekce `ukoly` + `ukoly_meta/seed`). Úkol: `text, group, who, due (YYYY-MM-DD),
  phase (id fáze harmonogramu), done, doneBy, doneAt, note, urgent, key, order, ts`. Při prvním otevření se
  založí výchozí úkoly (`DEFAULT_TASKS` = dřívější Checklist + checklisty přípojek; skupina „Hrubá stavba"
  vypadla – to jsou kroky harmonogramu). `key` = id položky ze starého checklistu: když má prohlížeč
  ve starém localStorage (`rdmodrice-checklist-v1`, `rdmodrice-stavba-checklist-v1`) odškrtnuté položky,
  stránka nabídne jejich převzetí (jen online). Filtry stav/osoba, po termínu červeně, po odškrtnutí lišta
  „Vrátit". `?skupina=<název>` skočí na skupinu. Stránky `pripojky-*.html` ukazují svou skupinu živě přes
  `mountGroupTasks` (statické položky v HTML jsou jen záloha a pro vyhledávání; pevné pořadí, ať odškrtnutý
  úkol neuskočí). Úkoly s `phase` se ukazují i v detailu fáze na Postupu stavby, souhrn na úvodní stránce.
- `rozpocet.html` – sdílený rozpočet; data `assets/rozpocet.js`, logika stránky `assets/rozpocet-page.js`.
  Položka má **platby** `payments:[{id,date,amount,src:'hypo'|'vlastni'|'',note,link}]` (víc záloh, zdroj hypotéka/vlastní);
  `paid` + `paidDate` se z nich dopočítávají (`paymentsPatch`) kvůli Přehledu a starším datům – starší položka jen s `paid`
  se tváří jako jedna platba (`paymentsOf`) a při první úpravě se převede. **„Zaplaceno celé" bez rozpisu**: `paidAll:true`
  (+ `paidAllSrc` = zdroj té části) – `paidOf` pak počítá celý odhad (min. součet plateb), `paidExtraOf` = část bez
  rozpisu; v tabulce tlačítko „✓ zaplaceno", v detailu zaškrtávátko. Pole `paid` zůstává = součet zapsaných plateb.
  Ve sloupci Zaplaceno je výběr zdroje (`srcSelHTML`/`setSource`: přepne `src` všech plateb + `paidAllSrc`; víc zdrojů = „🔀 smíšeně"),
  rozpad podle zdroje (`srcSums`) je i v Souhrnu kategorií. Dále `stage` (`odhad`/`nabidka`/`smlouva`,
  „zaplaceno" se odvodí z plateb), `planDate` (kdy se bude platit zbytek → graf Plán plateb) a `choice` (id z kolekce
  `vybery`; v detailu „↧ převzít cenu" vybrané varianty do Kč/j. odhad). Detail položky = modál se záložkami Platby /
  Stav a plán / Výběr / Historie. **Historie změn** v kolekci `rozpocet_log` `{item,name,field,from,to,by,ts}` (posledních 400;
  zapisuje `updateItem` v rozpocet-page.js, jméno z 👤 výběru = `rdmodrice-board-author`), pohled 🕘 Historie.
  **Fakturace (soupisy prací / faktury zhotovitele)** = další úroveň pod položkami: kolekce `rozpocet_soupisy`
  `{title,date,supplier,total (dle dokladu),note,link,ts,by,lines:[{id,when (volný text),text,unit,qty,price,amount,item,suggest,why,note}]}`.
  Pohled `?pohled=fakturace`: řádek → `item` (položka rozpočtu), hromadné přiřazení zaškrtnutím, 💡 `suggest`+`why` = návrh
  (✓ / „Přijmout návrhy“), ✂ rozdělí řádek (např. souhrnnou fakturu materiálu), kontrola součtu proti dokladu, HZS (unit `hzs`)
  se sčítá v hodinách. Řádek bez `amount` se nepočítá (např. vratná kauce). U položky štítek „🧾 fakturováno“, záložka
  Fakturace v Detailu a sloupec Fakturováno v Souhrnu (`invoicedOf`). Fakturace = co zhotovitel účtoval; úhrady jsou dál platby.
  **Peníze** (`?pohled=penize`, kolekce `rozpocet_pohyby`): `kind:'cerpani'` = čerpání hypotéky z banky, `kind:'prevod'` = odchozí
  převod `{date,who,amount,src,alloc:[{to:'inv:<soupis>'|'item:<položka>',amount}],note}` (jeden převod jde rozdělit na víc účelů).
  Kontroly: čerpání × převody z hypotéky × „z hypotéky“ u položek, převody × zaplaceno v rozpočtu, nepřiřazené převody, soupis ×
  úhrady (`paidToInv`, i štítek 💸 na kartě soupisu), položka: zaplaceno × doloženo převody (`evidencedOf` = přímo + podíl
  z uhrazených soupisů podle přiřazených řádků; „↧ převzít“ nastaví platby položky podle převodů). Panel limitů ukazuje čerpání z banky.
  **Řádek tabulky:** sloupce Položka | Množství | Kč/j. oficiální | Kč/j. odhad | Celkem (tučně odhad, pod ním „oficiálně“ a
  „📜 výchozí“ – `.rz-tot`) | Zaplaceno (částka, zdroj, „✓ zaplaceno“ pod sebou – `.rz-paystack`) | Detail + ⋯. Sloupce Odkaz
  a Kategorie v řádku nejsou: odkaz je štítek 🔗/↻ cena u názvu a nastavuje se v menu ⋯, kategorie se mění v menu ⋯ / hromadně.
  **Práce s položkami:** menu ⋯ u řádku (`openRowMenu`): detail, 🔗 odkaz, ⧉ duplikovat (kopie bez plateb/vazeb hned pod originál),
  ✂ rozdělit (část množství do nové položky, platby zůstávají u původní), ↑↓ pořadí (prohození `ts`; pořadí v kategorii = `ts`,
  stránka řadí i lokální zálohu), přesun do kategorie, vypnout z rozpočtu, smazat. Smazání ukáže lištu „↶ Vrátit“ (obnoví
  stejné `id` přes `putItem` → vazby ze soupisů a převodů zase platí; řádek soupisu u smazané položky se bere jako nepřiřazený,
  `lineItem`). ☑ Hromadné úpravy: zaškrtávátka u řádků + lišta v plovoucí horní liště (přesun, vypnout/zapnout, duplikovat, smazat).
  **Výchozí plán / verze plánu** (`?pohled=vychozi`, kolekce `rozpocet_plany` `{title,date,author,total,note,link,isBase,
  lines:[{id,name,qty,unit,price,total,inSum,item,note}]}`) = nejstarší úroveň plánování (výchozí plán → oficiální → odhad →
  fakturováno → zaplaceno). Výchozí = `isBase` (jinak nejstarší); dnes „Realizační rozpočet RD“ J. Dobšáka ze 4. 11. 2024.
  Řádek plánu → položka rozpočtu (`item`, ✂ rozdělení řádku), `inSum:false` = v tabulce dokladu, ale mimo součet. `baselineOf`
  dává výchozí částku položky: v tabulce pod Celkem „📜 výchozí“, v Souhrnu sloupec Výchozí plán, v Detailu (Stav a plán) rozpis.
  Limity mají i `reservePct` (rezerva v % z odhadu, počítá se do limitu i na Přehledu). Export: CSV položek, CSV plateb
  (UTF-8 s BOM, středník) a tisk / PDF (`#printArea` + `body.rz-printing`).
  **Cache:** `rozpocet.html` načítá `style.css` a `rozpocet-page.js` s `?v=…` (a ten `rozpocet.js?v=…`) – při každé
  změně těchto souborů verzi zvyš, jinak prohlížeč (GitHub Pages cachuje ~10 min) ukáže starou verzi. Souhrny: zaplaceno, zbývá zaplatit (dle odhadu).
  Na mobilu (≤720 px) se tabulka přestaví na karty čistě v CSS (`td[data-label]`).
  Stránka je přes **celou šířku okna** (`.content.full` + `body.page-full` roztáhne i hlavičku). Nahoře panel
  **Financování a limity**: hypotéka + vlastní (volné) prostředky = celkový limit (zadání celkového limitu dopočte
  vlastní), sdíleně v `rozpocet_meta/limity` `{mortgage, own, by, ts}` (lokálně `rdmodrice-rozpocet-limits-v1`);
  měřák odhad vs. limit, rezerva / přes limit, kolik pokryje hypotéka a kolik jde z vlastních. Přepínač pohledů
  (`?pohled=tabulka|souhrn|grafy|vychozi|fakturace|penize|historie`, pamatuje si `rdmodrice-rozpocet-pohled`): Tabulka (+ hledání a filtr vše/bez ceny/
  nezaplacené/zaplacené), Souhrn kategorií, Grafy (kategorie zaplaceno/zbývá, jistota rozpočtu podle stavu, platby v čase
  celkem + z hypotéky, plán plateb po měsících, odhad vs. oficiální, top 10 položek, kde chybí cena) – vlastní HTML/SVG bez knihovny, tooltipy `data-tip`. Rezerva do limitu je i na Přehledu.
  Položku jde přepínačem u názvu **vypnout z rozpočtu** (`excluded:true`, helper `inBudget` v `rozpocet.js`) – zůstane
  v tabulce (šrafovaná, filtr „Mimo rozpočet"), ale nepočítá se do součtů, limitu, grafů, Přehledu ani součtu fáze na Postupu stavby.
- `assets/store.js` – **obecné sdílené úložiště jedné kolekce** (Firestore realtime + fallback localStorage,
  volitelný `seed` se značkou `<coll>_meta/seed`), plus společné pomocníky (`AUTHORS`, `myName`/`setMyName`,
  `fmtDate`, `dueState`, `fold` = hledání bez diakritiky, `uid`). `putAux/getAux/delAux(coll, …)` ukládá
  pomocné záznamy do jiné kolekce (např. plné fotky), aby se nenačítaly s hlavním seznamem. Používají ho Deník, Kontakty a Výběry –
  pro další jednoduchý nástroj stačí `createStore({ coll, localKey, label, seed, onItems, onStatus })`.
- `denik.html` – **Stavební deník** (kolekce `denik`): zápis = `date, author, text, onsite (kdo byl na stavbě),
  weather, deal (dohody), phase, ts`. Výpis po měsících/dnech, fotky z daného dne se připojí samy (REST
  náhledy jen zobrazených dnů), dny s fotkami bez zápisu nabízí „＋ Doplnit zápis". `?den=YYYY-MM-DD`
  předvyplní datum (odkaz „📒 deník" u každého dne ve Fotkách). Hledání, filtr „jen dny s dohodami".
  Zápisy se ukazují i v detailu fáze na Postupu stavby a poslední na úvodní stránce.
- `kontakty.html` – **Kontakty** (kolekce `kontakty`, seed = EG.D, GasNet, BVK, projektant – jen údaje
  z webu, telefony doplňuje rodina): `name, company, role, cat, phone, email, web, note`. Zavolat (`tel:`),
  WhatsApp (`wa.me`, 9místné číslo dostane 420), e-mail, „📇" = stažení vizitky `.vcf` (název souboru
  bez diakritiky – jinak ho Chrome přejmenuje na „download"). Hledání bez diakritiky, filtr kategorií.
- `vybery.html` – **Výběry a rozhodnutí** (kolekce `vybery`): `title, due, who, budgetCat, phase, note,
  status (vybirame/rozhodnuto/objednano), variants:[{id,name,price,link,note}], chosen, decidedBy, decidedAt`.
  „Vybrat" u varianty = rozhodnuto (znovu = zrušit), nejlevnější varianta se označí, typické výběry
  (`SUGG`) jako rychlá volba. Souhrn na úvodní stránce.
- `poptavky.html` – **Poptávky** – soupis všeho, co je potřeba poptat a vybrat. **Hlavní zdroj pravdy je Notion**
  (databáze „Poptávky“ pod stránkou RD Modřice, id `4368236270d18175a33cd981a9115ae8`, vazby na Cenové nabídky
  (`Nabídky` ↔ `Poptávka`) a Harmonogram / fáze). Web drží kopii v kolekci `poptavky`; obousměrně je spojuje
  **`tools/notion_sync.py`** (GitHub Action `.github/workflows/notion-sync.yml` každých 10 min + ruční „Run workflow“,
  tajný klíč `NOTION_TOKEN` v GitHub Secrets; bez klíče se tiše přeskočí). Testy: `python3 tools/test_notion_sync.py`
  (simulovaný Notion + Firestore). Princip: dokument má `nsync` = stav polí při minulé synchronizaci zvlášť pro web
  a pro Notion; pole změněné jen na jedné straně se přenese, při změně na obou vyhrává Notion. Smazání na webu =
  `deleted:true` (skript archivuje stránku v Notionu a dokument smaže), archiv v Notionu = zmizí z webu. Nabídky
  ↔ řádky Cenových nabídek (`nid`; Stav „přijata“ ↔ `chosen`; dodavatel ↔ databáze Dodavatelé, nový se založí),
  poznámky ↔ komentáře stránky (`cid`; komentáře z webu mají tvar „Jméno: text“). Stav běhu zapisuje do
  `poptavky_meta/sync` (web ho ukazuje nad seznamem), `poptavky_meta/seed` brání založení výchozího seznamu na webu.
  Pole dokumentu: `title, group, zones, zonesExtra (části domu, které silueta nezná), zonesAuto (odhad), pin {x,y}
  (špendlík v souřadnicích SVG), status, who, due, phase (fáze webu), lead, budgetItem (jen web), spec, link, offers
  [{id,nid,supplier,name,price,date,valid,state,link,note}], chosen, notes [{id,cid,text,by,ts}], notionId, notionUrl, nsync`.
  **Číselníky** (stavy, skupiny, kdo řeší, části domu + klíčová slova `hints`, mapování fází `phaseMap`) jsou
  v `assets/poptavky-zony.json` – čte je web (`assets/poptavky.js`) i synchronizace; názvy částí domu = hodnoty
  „Část domu“ v Notionu (přidáš-li část, doplň ji i jako volbu v Notionu a do siluety). **Nové věci a silueta:**
  bez vyplněné části domu se ta odhadne z názvu (`inferZones` / `infer_zones`, štítek „🤖 odhad“, zapíše se i do
  Notionu); co se nedá odhadnout nebo má neznámou část, je v přihrádce „❓ Mimo siluetu“ a umístí se klikem –
  na díl domu (přidá zónu) nebo na prázdné místo (špendlík `pin`, v Notionu „Pozice v siluetě“ = „x,y“).
  **Silueta** = inline SVG (pohled ze zahrady + řez) z `tools/house_svg.py` (přepíše blok `<!--HOUSE-SVG-->`);
  díly `<g class="hz" data-z="<zóna>">`. Silueta jde **zvětšit** (⛶ = celá obrazovka, Esc zavře) a přibližovat
  (＋/−, kolečko ve zvětšeném okně nebo s Ctrl, dvojklik, dva prsty) a posouvat tažením – mění se `viewBox` (`applyVB`).
  **Zobrazení seznamu** (`pref.view`): ☰ Seznam (po skupinách), ▦ Kanban (všechny stavy, přetažení karty mezi sloupci
  = změna stavu, na mobilu výběr na kartě) a 🧠 Mapa (`mindHTML` – myšlenková mapa: dům → skupiny → věci, SVG).
  Propojení na webu: „↧ Převzít do rozpočtu“ (`priceUnoff` + `rozpocet_log`),
  „＋ Úkol“ (úkol skupiny „Poptávky“ s `popt`), 📇 Kontakty, dlaždice na Přehledu, sekce v detailu fáze, vyhledávání.
- `vady.html` – **Vady a nedodělky** (kolekce `vady`, plné fotky v `vady_foto` – v dokumentu vady je jen
  náhled `photos:[{t: data URL ~480 px, f: id v vady_foto}]`, plná fotka se stáhne až v lightboxu).
  Vada: `title, desc, place, contractor (text – páruje se s Kontakty podle firmy/jména), severity
  (drobna/stredni/zavazna), status (zjisteno → nahlaseno → opraveno → uzavreno), due, foundAt, foundBy,
  phase, fixPhotos, reportedAt, fixedAt, closedAt, closedBy`. „📤 Poslat firmě" = e-mail / WhatsApp /
  sdílet / kopírovat text (a stav se posune na nahlášeno), „📷 Opraveno" = fotka opravy → ke kontrole,
  „✅ Zkontrolováno" = uzavřít. „📄 Soupis k předání" vytiskne / uloží do PDF otevřené vady podle zhotovitele
  (`#printArea` + `body.vd-printing` v `@media print`). Otevřené vady fáze jsou v detailu na Postupu stavby,
  souhrn na úvodní stránce (dlaždice nahradila poslední poznámku).
- `fotky-stavby.html` – **sdílená fotodokumentace stavby** (`assets/fotky.js`): fotky přidává
  rodina přímo na stránce (mobil i počítač), řadí se po dnech. Datum focení se zjišťuje samo
  (`detectDate`) v pořadí: **EXIF** (průchod JPEG segmenty, u ostatních formátů sken značky
  `Exif\0\0` – zabere i na HEIC) → **datum v názvu souboru** (`IMG-20260902-WA0007` apod.,
  fotky přeposlané přes WhatsApp o EXIF přijdou) → **datum souboru** (jen když je ve formuláři
  necháno dnešní datum) → **formulář**. Výsledky filtruje `plausible()` (nic z budoucnosti,
  nic před 2015, reálné datum). Odkud se datum vzalo, se ukládá do pole `dateSrc` a ukazuje
  se u fotky; ruční úprava data ho přepíše na `rucne`. Popisek i datum jdou upravit, fotka smazat.
  Do výpisu se ukládá jen zmenšený náhled (`thumb`, ~50 kB, kolekce `fotky`), plná velikost
  je zvlášť v `fotky_plne` a stahuje se až po kliknutí – proto stránka nebobtná s počtem fotek.
  **Štítek fáze stavby**: fotka má pole `phase` (id fáze) + `phaseName` (název pro jistotu, kdyby
  se fáze přejmenovala/smazala). Fáze se **jen čtou** z kolekce `harmonogram_faze` (`watchPhases`,
  realtime; fallback na lokální zálohu harmonogramu) – upravují se pořád jen na stránce Harmonogram.
  Fotka bez uložené fáze se do fáze zařadí sama podle data (`effectivePhase` → `phaseForDate`: vyhrává
  fáze, která začala nejpozději před datem a ještě neskončila – fáze se překrývají); nic se kvůli tomu
  nezapisuje, takže se to přizpůsobí změnám harmonogramu. Fázi jde vybrat ručně i změnit v úpravách
  (ručně „bez fáze" → `phaseManual:true`). Nad výpisem jsou filtry podle fáze (odkaz
  `fotky-stavby.html?faze=<id>` otevře rovnou konkrétní fázi).
  Zmenšování obrázků je sdílené s nástěnkami (`compressFile`/`compressForInline` z `board.js`).
- `vykresy.html` – **editor výkresů** (samostatná stránka, vše v inline skriptu, bez Firebase):
  otevře PDF z `dokumentace/` (pdf.js z cdnjs → PNG ~4000 px) nebo vlastní PDF/obrázek/zálohu `.json`.
  Nedestruktivní objekty (`cover` zakrytí kót, `erase` guma, `line` vedení po kategoriích, `sym` značky
  elektro (světla: stropní, závěsné, bodovka, nástěnné, venkovní, LED pásek, ambientní = nepřímé, orientační = noční; `SYMS` v `vykresy.html`; výchozí velikost podle druhu = `SYMZ`, stropní světlo = 1), `text`, `blob` = „🎯 Smazat prvek“: klik → souvislá oblast pixelů stejné třídy barvy (šedá kóta × černá zeď), RLE v `runs`), výběr/posun, duplikace (⧉ tlačítko / Ctrl+⌘+D / ⌘ nebo Alt + tažení – kopie zachová otočení; `cloneObj`/`dupSel`), undo/redo, měřítko (kalibrace → délky vedení v m), soupis, export PNG
  s legendou, záloha `.json`, „📑 Uložit jako…“ (nová kopie, originál se nepřepisuje). Lokálně se ukládá do
  IndexedDB (`rdmodrice-vykresy`). „🌐 Sdílet do Dokumentace“ zapíše do Firestore: `vykresy/<id>` (name, ts, w, h, mm,
  symScale, `src` = slug PDF z `dokumentace/` nebo '', `objs` = JSON string, `thumb`), `vykresy_plne/<id>` (`img` = hotový
  JPEG s legendou, ~850 kB max) a `vykresy_bg/<id>` (`bg` jen pro nahrané výkresy bez `src`). `dokumentace.html` je přes REST
  (`mask.fieldPaths`) přidá jako čárkované záložky (zobrazení = vlastní zoom prohlížeč `#docZoom` nad `img`; PDF se skládá
  v prohlížeči `jpegToPdf` jen pro Otevřít/Stáhnout – blob PDF ve vloženém iframe některé prohlížeče nezobrazí); `vykresy.html?s=<id>` je otevře k úpravám. Otevřená sdílená kopie (`doc.shared`) se tlačítkem „💾 Uložit do Dokumentace“ uloží zpět pod stejné `id`
  (● = neuložené změny); „Uložit jako…“ udělá novou kopii. V Dokumentaci jde sdílená kopie smazat tlačítkem 🗑 (smaže `vykresy`, `vykresy_plne`, `vykresy_bg`). ✏️ Přejmenovat = PATCH `vykresy/<id>` `updateMask.fieldPaths=name` (v Dokumentaci i v seznamu sdílených v editoru).
  Původní PDF z `dokumentace/` se nikdy nemažou ani nepřepisují – v databázi nejsou.
- `elektro.html` – **Rozvody 3D** (dříve Elektro 3D, adresa zůstala; `assets/elektro.js`, kolekce `elektro`): rozmístění světel, vypínačů, zásuvek, kamer a stínění
  v černobílém modelu. **Platná verze je tady**, značky ve sdílených výkresech jsou archiv. Pohledy 3D / Půdorys / Stěna
  (kolmý pohled na stěnu místnosti nebo fasádu). Stěny se berou přímo z `RDModrice.glb`: `faces(patro, y)` = vodorovný řez → svislé
  plochy; podle nich se prvky drží stěn (`snapWall`, `wallPose`, krok 5 cm) a počítají kóty (`dims`: od rohu / hrany, výška).
  Ve 3D a půdorysu tažení nemění výšku, ta se mění v pohledu Stěna nebo číslem v panelu. Prvek: `key` (stálé id, **ne** `id` dokumentu),
  `k` (druh = `KINDS`), `f` (patro 1/2), `x, z, h` (h = nad podlahou místnosti, venku nad terénem −0,15), `m` (wall/ceil/free), `n` (normála stěny
  `[nx,nz]`), `st` (`pred` předrozhodnuto / `navrh` / `ok` potvrzeno = zamčeno), `name, note, ctl` (klíče toho, co vypínač ovládá), `w` (šířka stínění).
  Záložka Kontrola hlásí světla bez vypínače, vypínače bez světla a nespárované střídavé. Tisk / PDF = počty, půdorysy (SVG) a tabulky
  po místnostech. `?prohlizeni=1` = jen k prohlížení (pro elektrikáře; není to zabezpečení). Výchozí prvky a **obdélníky místností** jsou
  v `assets/elektro-navrh.json`, generuje `tools/elektro_navrh.py`; do databáze se založí jen jednou (`elektro_meta/seed`), pozdější změna JSON
  už prvky v databázi nemění. Po změně skriptu zvyš `?v=` v `elektro.html` (a u JSON v `elektro.js`).
  **Rozvody:** značky vody, odpadu, klimatizace, topení, větrání a dešťovky jsou další druhy v `KINDS` (kategorie `voda/klima/topeni/vzduch/dest`).
  Dráty a trubky (`LINES`) se **neukládají**, počítá je `assets/elektro-rozvody.js` (`buildLines`) z polohy prvků – po posunu se překreslí samy.
  Dráty vedou ze skříně `v1-50` u vchodu (zadání rodiny; ve výkresu byla ve spíži). Ležatý odpad pod deskou je odečtený z fotek 16.–18. 9. 2026
  (±30 cm), dešťovka ze situačního výkresu, ostatní trasy jsou návrh. Některé trasy hledají prvek podle klíče (`n-tcin`, `n-fve`, `n-rekup`, `n-tc`,
  `r-stupA`, `r-stupB`). Značky: `pref.sym` `pict` (obrázky `assets/elektro-ikony.js`, Lucide) / `odb` (odborné), velikost `pref.size`; zapnuté vrstvy
  `pref.off`/`pref.offL`, rychlé volby `PRESETS`. **Doplnění prvků do existující databáze:** `upgrade` v `store.js` (značka `elektro_meta/v2`):
  přidá prvky s `v:2` a staré změní jen tam, kde se shodují s `old` v JSON (nikdo je mezitím neupravil). Vlna `v3` (rozhodnutí rodiny: `old3` = úpravy, `gone3` = smazané prvky) je hotová; pro další použij `v4` (pole `WAVES`).
  Rozhodnuto: pračka+sušička v koupelně 203 vedle vany (bez sprchového koutu), dešťovka zepředu po východním boku → nádrž → vsak, kanálek z garáže
  samostatně do vsaku (vrstva `kanal`), krb bere vzduch z místnosti, projekt rekuperace se teprve zadá.
- `vizualizace.html`, `inspirace.html` – sdílené nástěnky obrázků/odkazů
  (`assets/board.js`). Automatické názvy souborů (WhatsApp Image…, IMG_…, PXL_…) se jako popisek
  nezobrazují ani neukládají (`niceTitle`).
- `poznamky.html` – sdílené poznámky.
- `pozadavky.html` – **nástěnka požadavků na úpravy modelu** (`assets/pozadavky.js`).
- `assets/style.css` – design systém (světlý/tmavý režim), `assets/site.js` – přepínač
  vzhledu + navigace. Dlouhé nápovědy dávej do sbalitelného `<details class="helpbox"><summary>…</summary><p>…</p></details>`.
  Jméno autora si celý web pamatuje pod jedním klíčem `rdmodrice-board-author`.
- `assets/search.js` – **fulltextové vyhledávání** (lupa v liště, `Ctrl/⌘+K`, `/`). Index
  se staví v prohlížeči: stáhne HTML stránek ze seznamu `PAGES` (+ odkazy z `.navlinks`),
  rozdělí je podle nadpisů, přidá text schovaný v inline `<script>` (tak má obsah třeba
  `material.html`) a sdílená data z Firestore přes REST (`SOURCES`; `mask.fieldPaths`,
  ať se netahají náhledy obrázků; fallback na `localStorage`). Popisky kategorií/stavů
  si bere dynamickým `import()` z `pozadavky.js`/`board.js`/`rozpocet.js`/`harmonogram.js`.
  Proklik vede na `stranka.html?q=…`, kde se výskyty zvýrazní (i obsah dorenderovaný
  z databáze – hlídá `MutationObserver`). Styl okna je uvnitř `search.js`, aby fungoval
  i na `model.html` (nemá `style.css`); v `style.css` je jen tlačítko `.search-btn`. `assets/annotate.js` – kreslení + zoom/posun + „📍 špendlík"
  (přes callback `onPick` volá raycast v `model.html`) do náhledu požadavku.
- `RDModrice.glb` – 3D model (glTF binární), viz §4.

**Navigace** má 4 skupiny (Dům · Stavba · Nápady · Plánování) s rozbalovací nabídkou; na mobilu (≤720 px)
je celá v panelu za tlačítkem ☰. HTML hlavičky je na všech stránkách stejné a **generuje ho
`tools/update_nav.py`** (seznam stránek `GROUPS`) – při přidání stránky ji dopiš tam, spusť
`python3 tools/update_nav.py` (přepíše `<header class="site-header">` ve všech `*.html`) a přidej
dlaždici `.card` do `index.html`. Chování (aktivní položka, rozbalování, Esc, panel na mobilu) je
v `assets/site.js`; podstránky `x-y.html` se zvýrazní pod `x.html`. Na stránku patří i
`<script type="module" src="assets/search.js">`.
Stránka v navigaci se do vyhledávání přidá sama; podstránky mimo nav (např. `pripojky-*.html`)
dopiš do `PAGES` v `assets/search.js`.

---

## 3) Firebase (sdílená data, realtime)

- Config: `assets/firebase-config.js` (projekt `rd-modrice-e9477`). apiKey je
  **veřejný** (běžné pro web SDK; bezpečnost řeší pravidla Firestore, ne skrývání).
- Kolekce Firestore: `poznamky`, `vizualizace`, `inspirace`, **`pozadavky`**, `rozpocet`,
  `rozpocet_meta` (`kategorie`, `limity`), `rozpocet_log` (historie změn rozpočtu), `rozpocet_soupisy` (soupisy prací / faktury), `rozpocet_pohyby` (čerpání hypotéky a odchozí převody), `rozpocet_plany` (výchozí plán a verze plánu), `harmonogram_faze`, `harmonogram_kroky`, **`ukoly`** (+ `ukoly_meta/seed`), `denik`, `kontakty`
  (+ `kontakty_meta/seed`), `vybery`, `elektro` (+ `elektro_meta/seed`), `poptavky` (+ `poptavky_meta/seed`), `vady` (+ `vady_foto`), **`fotky`** (+ `fotky_plne` s plnými fotkami
  a `fotky_meta/seed` jako značka, že se úvodní fotky ze složky v repu už založily).
  Pozor při čtení přes REST: pole `thumb`/`img`/`images` jsou obrázky – vybírej pole
  přes `mask.fieldPaths`, ať se netahají megabajty.
- Pravidla musí povolit čtení i zápis těchto kolekcí (funguje bez přihlášení – jako
  test mode). Když je DB nedostupná, stránky spadnou na `localStorage`.

---

## 4) Úpravy 3D modelu (`RDModrice.glb`)

Model se generuje parametricky v **privátním** repu (není zde k dispozici). Lokální
zásahy do geometrie se dělají **přímo do hotového `.glb`** Blenderem jako Python modul:

```bash
pip install bpy          # Blender jako modul (Blender 5.0.x); v této session je venv ve scratchpadu
python tools/model_edits/add_gable_window.py [VSTUP.glb] [VYSTUP.glb]
```

Zásady (osvědčené, nešlapat vedle):
- **Export MUSÍ být bez Draco komprese** – `model.html` načítá glTF **bez
  DRACOLoaderu**. (`export_draco_mesh_compression_enable=False`.)
- Souřadnice po importu glTF: **X = západ→východ, Y = jih(≈0)→sever, Z = výška.**
- Boolean modifier: solver **`FLOAT`** (ne `FAST` – v Blenderu 5.0 neexistuje).
  Tenké profily (lišty/žlaby) **NEbooleanovat** – FLOAT jim „nafoukne" bbox a vzniknou
  kvádry navíc; místo toho je maž celé nebo řež rekonstrukcí z **původního** bboxu
  (viz `notch_trim` v tom skriptu).
- Klíčové materiály (barví je konfigurátor podle názvu, `CFG_ITEMS` v `model.html`):
  `A_omitka_svetle_seda` (fasáda), `B_krytina_tmave_seda` (střecha),
  `D_ramy_oken` (rámy oken – odštěpené z `D_okna_antracit`),
  `D_okna_antracit` (vstupní/terasové dveře – zbytek po odštěpení rámů),
  `C_lista_tmava_seda` (klempířské), `E_sokl_tmavy`, `F_obklad_tmavy`, `G_ocel`,
  `H_vrata_tmava`, `beton_dlazba`+`asfalt`+`kacirek` (zpevněné plochy/vjezd),
  `interier_bily` (interiér – stěny), `podlaha_drevo`+`podlaha_dlazba` (podlahy),
  `sklo_okna`+`sklo_zabradli` (sklo/zasklení, průhledné). Prvek může mířit na víc
  materiálů – původní barvy se ukládají po materiálech (`origColors`) kvůli přesnému
  resetu. Pořadí barev pro odkaz `#scene=` je `SCENE_COLORS` v `assets/pozadavky.js`
  (přidání ovladače = doplnit i tam, dekodér je zpětně kompatibilní).
- Vrstvy v `model.html` se třídí podle názvu objektu: `RD_strecha*`→střecha,
  `RD_Obvod*`→obvodové stěny, `vypln*`→výplně oken, `txt_*`→popisky, `RD_teren*`→terén,
  název s `soused`→sousední domy (`RD_teren_soused_*`, vlastní přepínač, nezávislé na terénu).
  Nové objekty proto pojmenovávej touto konvencí, ať fungují vrstvy i barvení.
  „Denní doba" (ráno/poledne/večer) jen mění směr/barvu slunce a pozadí (`LIGHT_PRESETS`),
  nepatří do `#scene=`.
- Vrstvy patra: objekty s `1NP`/`2NP` (nebo `_1xx_`/`_2xx_`) v názvu spadají do
  přepínačů „1. patro"/„2. patro". Interiérové doplňky proto pojmenovávej s `1NP`.
- Hotové úpravy modelu (skripty v `tools/model_edits/`, detaily v `README.md`):
  - `add_gable_window.py` – zalomená (spojená střešní+fasádní) okna na jižní straně
    (západní štít + východní strana), plné/prosklené plochy zadní stěny terasy,
    zkrácení vnitřních příček prostrkávajících do lodžie, levé terasové okno.
  - `furnish_interior.py` – zjednodušené zařízení obýváku s kuchyní (místnost 104)
    dle uložených vizualizací (kuchyň, ostrůvek, spotřebiče, sedačka, stoly, TV,
    police, lamely, dubová podlaha). Nábytek má prefix `int_1NP_furn_` a vlastní
    materiály (konfigurátor je nebarví). Skript je idempotentní.
  - `tech_room_202.py` – technická místnost 202 (podkroví): pračka+sušička, vnitřní jednotka TČ
    s integrovaným zásobníkem, FV baterie u východní stěny, nástěnná rekuperace vedle dveří.
    Spouští se nad hotovým `RDModrice.glb` (idempotentní, in-place).
  - `laundry_203.py` – koupelna 203: bez sprchového koutu, pračka+sušička vedle vany (přesun z 202). Bez Blenderu,
    jen poloha uzlů; spouštět vždy po `tech_room_202.py`.
- **Celá sestava modelu = dva kroky** (druhý navazuje na výstup prvního):
  `add_gable_window.py <orig.glb> RDModrice.glb` → `furnish_interior.py` (in‑place).

Po úpravě modelu: zkopíruj výsledek do `RDModrice.glb`, ověř v prohlížeči (§5),
commitni a nasaď (§1).

---

## 5) Ověření v prohlížeči (Playwright)

Model i stránky se ověřují headless Chromiem (je předinstalované na
`/opt/pw-browsers/...`, `playwright-core`). Osvědčený postup: malý http server, který
servíruje repo, přepíše `unpkg` URL na lokální kopii three.js a servíruje `RDModrice.glb`.
Pro testy nástěnek, úkolů a rozpočtu servíruj **prázdný** `firebase-config.js` (apiKey ""), ať se
nezapisuje do reálné databáze (spadne to na `localStorage`). Pozor hlavně u úkolů: první otevření
s živou konfigurací by do databáze založilo výchozí úkoly. Pro jistotu v testu propouštěj k Firestore
jen čtení (GET `/documents`, `:runQuery`, `:batchGet`, `Listen/channel`) a zápisy blokuj.

3D snímek: `renderer.render(scene,camera)` a hned `canvas.toDataURL(...)` (buffer se
jinak nezachytí). Kamera je v modulu `model.html` jako `camera`/`orbit`.

---

## 6) Nástěnka požadavků – jak číst a odbavovat

Rodina zadává požadavky na úpravy modelu na `pozadavky.html` nebo přímo v modelu
(tlačítko „Navrhnout úpravu"). Ukládají se do Firestore kolekce `pozadavky` s poli:
`text`, `author`, `area`, `status` (`novy`/`probiha`/`hotovo`), `ts`, volitelně
`view` (pohled kamery `{p:[x,y,z], t:[x,y,z]}`), `thumb` (JPEG data URL – screenshot,
případně s ruční kresbou; při kreslení jde náhled přiblížit) a volitelně `images`
(pole JPEG data URL – doplňující obrázky přiložené z PC/internetu, zmenšené).
Dále volitelně (nová vylepšení navrhovače, zpřesňují zadání):
- `kind` – druh úpravy (rychlá volba): `barva`/`pridat`/`odebrat`/`rozmer`/`material`/`jine`
  (definice `KINDS` v `assets/pozadavky.js`).
- `pin` – **špendlík**: přesné místo úpravy z raycastu v modelu
  `{ p:[x,y,z] (three.js, Y=výška), obj:"<název meshe z GLB>", label:"<lidský název dílu>" }`.
  `obj` je přímo název objektu v `.glb` – nejrychlejší způsob, jak najít, čeho se to týká.
- `scene` – **kontext scény**: `{ colors:{<id konfigurátoru>:hex}, layers:{roof,walls,np2,np1,glass,terrain,labels:bool}, colorsChanged:bool }`.
  Řekne, jaké barvy a které vrstvy měl uživatel zapnuté, když požadavek psal.
  Na nástěnce se z něj skládá odkaz `model.html#view=…&scene=…`, který obnoví i barvy/vrstvy
  (kódování `sceneToHash`/`hashToScene`).
- `move` – **posun prvku** (nástroj „🔧 Posunout prvek" v modelu):
  `{ obj:"<mesh z GLB>", key:"<klíč prvku>", label, elkind:"furn"|"window"|"door", delta:[dx,dy,dz], from:[x,y,z], to:[x,y,z] }`
  – vše ve three.js (Y=výška, do bpy §4 přepočítej Z=výška). `elkind:"furn"` = nábytek (posun živě),
  `window`/`door` = okno/dveře (otvor je vyříznutý napevno → přesunout musíš i otvor ve zdi + rám + sklo).
  Posun nábytku se přenáší i odkazem `…&move=<key>:dx,dy,dz` (v cm; jen nábytek).

**Přečíst požadavky odsud** (bez appky, veřejné čtení – jako web) přes Firestore REST:

```bash
KEY="$(grep -oE 'AIza[0-9A-Za-z_-]+' assets/firebase-config.js | head -1)"
curl -sS "https://firestore.googleapis.com/v1/projects/rd-modrice-e9477/databases/(default)/documents/pozadavky?key=$KEY&pageSize=50" -o /tmp/pozadavky.json
# JSON má „typed values" (stringValue/integerValue/mapValue/arrayValue) – rozparsuj v pythonu;
# pole `thumb` je data URL: base64 část ulož jako .jpg a otevři (uvidíš i kresbu uživatele).
# pole `images` (je-li) = arrayValue data URL příloh – ulož a projdi stejně jako thumb.
# pole `view` → otevři pohled v modelu jako model.html#view=px,py,pz,tx,ty,tz
# pole `pin` (je-li) = mapValue: `obj` (stringValue) je název meshe v GLB → přímo víš, čeho se to týká;
#   `p` (arrayValue 3× doubleValue) je bod ve three.js (Y=výška; do bpy §4 přepočítej Z=výška).
# pole `kind` (je-li) = stringValue druhu úpravy; `scene` (je-li) = mapValue s `colors`/`layers`/`colorsChanged`.
# pole `move` (je-li) = mapValue posunu prvku: `obj`/`key`/`label`/`elkind` (string), `delta`/`from`/`to`
#   (arrayValue 3× doubleValue, three.js; do bpy §4 přepočítej Z=výška). U elkind window/door posuň i otvor ve zdi.
```

**Označit jako hotové** (nepovinné, mění sdílená data – až po nasazení úpravy):
`PATCH https://firestore.googleapis.com/v1/projects/rd-modrice-e9477/databases/(default)/documents/pozadavky/<ID>?key=$KEY&updateMask.fieldPaths=status`
s tělem `{"fields":{"status":{"stringValue":"hotovo"}}}`. (Nebo to udělá rodina ručně
tlačítky ve stavu na `pozadavky.html`.)

Pohled `view`/`thumb` bere souřadnice three.js (Y = výška), kdežto úpravy modelu v bpy
jsou v soustavě z §4 (Z = výška) – při hledání místa v modelu podle pohledu na to mysli.

---

## 7) Konvence

- Odpovídej **česky**, stručně a k věci.
- Commituj a nasazuj až po ověření; po nasazení napiš, že je to na produkci
  (a případně ať dá uživatel Ctrl+F5, u modelu se cachuje `.glb`).
- Do commitů/PR **nepiš** název modelu ani interní identifikátory.
- Těžké úpravy geometrie modelu mají vyšší „setup" cenu (instalace bpy, mapování
  geometrie). Lehčí věci (obsah stránek, texty, drobné úpravy, triage požadavků) jsou
  levné i v čerstvé session.
