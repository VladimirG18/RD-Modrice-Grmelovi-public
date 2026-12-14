/* ============================================================
   RD Modřice – Grmelovi · Poptávky (poptavky.html)
   Číselníky (stavy, skupiny, části domu, kdo řeší) a výchozí seznam
   věcí k poptání. Sdílená data jsou v kolekci `poptavky`:
   { title, group, zones:[id části domu], status, who, due (poptat do),
     phase (id fáze harmonogramu), lead (dodací lhůta v týdnech),
     budgetItem (id položky rozpočtu), spec (zadání), link,
     offers:[{id,supplier,name,price (s DPH),date,valid,state,link,note}],
     chosen (id nabídky), decidedBy, decidedAt, notes:[{id,text,by,ts}],
     createdBy, order, ts }
   Úkoly navázané na poptávku mají v kolekci `ukoly` pole `popt`.
   ============================================================ */

export const STATES = [
  { id:'pripravit', name:'K poptání',          icon:'📝' },
  { id:'poptano',   name:'Poptáno',            icon:'📨' },
  { id:'nabidky',   name:'Nabídky k porovnání', icon:'⚖️' },
  { id:'vybrano',   name:'Vybráno',            icon:'✅' },
  { id:'objednano', name:'Objednáno',          icon:'📦' },
  { id:'hotovo',    name:'Hotovo',             icon:'🏁' },
  { id:'neresime',  name:'Neřešíme',           icon:'⏸️' },
];
/* rozpracované = ještě není vybráno */
export const isOpenState = s => ['pripravit', 'poptano', 'nabidky'].includes(s || 'pripravit');

export const GROUPS = [
  { id:'hruba',    name:'Hrubá stavba',            icon:'🧱' },
  { id:'strecha',  name:'Střecha',                 icon:'🏠' },
  { id:'obalka',   name:'Okna, dveře a fasáda',    icon:'🪟' },
  { id:'tzb',      name:'Technika (TZB)',          icon:'⚡' },
  { id:'interier', name:'Interiér',                icon:'🛋️' },
  { id:'venek',    name:'Sítě, venek a zahrada',   icon:'🌳' },
  { id:'ostatni',  name:'Služby a ostatní',        icon:'🧾' },
];

/* části domu – id odpovídají `data-z` v siluetě (tools/house_svg.py) */
export const ZONES = [
  { id:'zaklady',     name:'Základy',                 icon:'⬛' },
  { id:'zdivo',       name:'Zdivo a příčky',          icon:'🧱' },
  { id:'strop',       name:'Strop',                   icon:'▬' },
  { id:'schody',      name:'Schodiště',               icon:'🪜' },
  { id:'krov',        name:'Krov',                    icon:'🪵' },
  { id:'strecha',     name:'Střešní krytina',         icon:'🏠' },
  { id:'klempir',     name:'Okapy a svody',           icon:'🌧️' },
  { id:'hromosvod',   name:'Hromosvod',               icon:'⚡' },
  { id:'komin',       name:'Komín',                   icon:'🏭' },
  { id:'stresni_okna',name:'Střešní okna',            icon:'🔲' },
  { id:'izolace',     name:'Izolace a SDK podkroví',  icon:'🧶' },
  { id:'okna',        name:'Okna a balkonové dveře',  icon:'🪟' },
  { id:'dvere',       name:'Vchodové dveře',          icon:'🚪' },
  { id:'vrata',       name:'Garážová vrata',          icon:'🚗' },
  { id:'stineni',     name:'Stínění',                 icon:'🕶️' },
  { id:'fasada',      name:'Fasáda a sokl',           icon:'🎨' },
  { id:'zabradli',    name:'Zábradlí',                icon:'🛡️' },
  { id:'terasa',      name:'Terasa v podkroví',       icon:'☀️' },
  { id:'fve',         name:'Fotovoltaika',            icon:'🔆' },
  { id:'tc',          name:'Tepelné čerpadlo',        icon:'♨️' },
  { id:'kotel',       name:'Kotel / zdroj tepla',     icon:'🔥' },
  { id:'krb',         name:'Krb',                     icon:'🪵' },
  { id:'rekuperace',  name:'Rekuperace',              icon:'🌬️' },
  { id:'klima',       name:'Klimatizace',             icon:'❄️' },
  { id:'podlahovka',  name:'Podlahové topení a potěry', icon:'〰️' },
  { id:'voda',        name:'Rozvody vody',            icon:'💧' },
  { id:'kanalizace',  name:'Vnitřní kanalizace',      icon:'🚽' },
  { id:'elektro',     name:'Elektro a slaboproud',    icon:'🔌' },
  { id:'svetla',      name:'Svítidla',                icon:'💡' },
  { id:'omitky',      name:'Omítky a malby',          icon:'🖌️' },
  { id:'podlahy',     name:'Podlahy',                 icon:'🟫' },
  { id:'koupelna',    name:'Koupelny a WC',           icon:'🛁' },
  { id:'kuchyn',      name:'Kuchyň',                  icon:'🍳' },
  { id:'dvere_in',    name:'Vnitřní dveře',           icon:'🚪' },
  { id:'nabytek',     name:'Nábytek a vestavby',      icon:'🛏️' },
  { id:'pripojky',    name:'Přípojky',                icon:'🔗' },
  { id:'jimka',       name:'Jímka',                   icon:'🛢️' },
  { id:'retence',     name:'Retence a vsak',          icon:'🌊' },
  { id:'vjezd',       name:'Vjezd a zpevněné plochy', icon:'🛣️' },
  { id:'pergola',     name:'Pergola a zahradní terasa', icon:'⛱️' },
  { id:'plot',        name:'Oplocení a brána',        icon:'🚧' },
  { id:'zahrada',     name:'Zahrada',                 icon:'🌳' },
  { id:'dum',         name:'Celý dům',                icon:'🏡' },
];

/* kdo to řeší – předvolby; cokoli jiného je volně napsané jméno */
export const WHO = [
  { id:'Vladimír', name:'Vladimír',          icon:'🧔' },
  { id:'Lucka',    name:'Lucka',             icon:'👩' },
  { id:'oba',      name:'Vladimír + Lucka',  icon:'👫' },
  { id:'Jirka',    name:'Jirka (tchán)',     icon:'👷' },
];
export const whoLabel = w => { const p = WHO.find(x => x.id === w); return p ? p.name : (w || ''); };

/* termíny podle fáze: objednat = začátek fáze − dodací lhůta, poptat = o 3 týdny dřív */
export function phaseDeadline(phase, lead){
  if(!phase || !/^\d{4}-\d{2}/.test(phase.start || '')) return null;
  const start = new Date(phase.start.slice(0, 7) + '-01T12:00:00');
  const wk = lead == null || lead === '' ? 4 : Number(lead) || 0;
  const order = new Date(start.getTime() - wk * 7 * 86400000);
  const ask = new Date(order.getTime() - 21 * 86400000);
  const iso = d => d.toLocaleDateString('sv-SE');
  return { order: iso(order), ask: iso(ask) };
}

/* ---------- výchozí seznam ----------
   ph = regulární výraz názvu fáze v harmonogramu, bi = názvu položky rozpočtu
   (přeloží se na id při založení). Nabídky jsou přenesené z Notionu
   (databáze Cenové nabídky, stav k 14. 12. 2026). */
const N = id => 'https://app.notion.com/p/' + id;
const MAK = (name, nid) => ({ id:'mak', supplier:'Vít Makovský (p. Rambousek)', name, price:null, date:'2026-12-01', valid:'', state:'ceka',
  link:N(nid), note:'Poptáno e-mailem 1. 12. 2026 po schůzce 30. 11. – TZB po částech, každá s vlastní cenou.' });
const PH = { hruba:/hrubá/i, krov:/krov/i, okna:/okna, dveře/i, tzb:/TZB/i, fasada:/fasáda/i, podlahy:/^podlahy/i,
  kuchyn:/kuchyň/i, nabytek:/nábytek/i, venek:/venkovní/i, kolaudace:/kolaudace/i, pripojky:/přípojky/i };

export const SEED = [
  // ---------- Hrubá stavba ----------
  { group:'hruba', title:'Zdicí materiál – cihelné bloky a příčky', zones:['zdivo'], ph:PH.hruba, bi:/nosné zdivo 1/i, lead:2, who:'Jirka',
    spec:'Obvodové cihelné bloky tl. 450 mm (bez zateplení), vnitřní nosné 250 mm, příčky 100/150 mm (pórobeton nebo SDK). Ověřit, co zajišťuje stavitel a co se kupuje zvlášť.' },
  { group:'hruba', title:'Strop nad 1. NP – beton, výztuž, bednění', zones:['strop'], ph:PH.hruba, bi:/stropní deska/i, lead:2, who:'Jirka',
    spec:'Monolitická ŽB deska tl. 200 mm, věnec v. 250 mm. Prostupy pro TZB (voda, kanalizace, VZT, komín) dořešit před betonáží.' },
  { group:'hruba', title:'Komín Schiedel', zones:['komin'], ph:PH.hruba, bi:/krbová vložka a komín/i, lead:3, who:'Jirka',
    spec:'Systémový komín s vymetacím a vybíracím otvorem, koruna +8,845 m. Průměr a přívod vzduchu sladit s vybranou krbovou vložkou.' },
  { group:'hruba', title:'Schodiště – konstrukce, obklad stupňů a zábradlí', zones:['schody'], ph:PH.podlahy, lead:6,
    spec:'16 stupňů 184/260 mm, zábradlí v. 900 mm. Rozhodnout materiál stupňů (dřevo / dlažba) a typ zábradlí.' },

  // ---------- Střecha ----------
  { group:'strecha', title:'Krov – tesařské práce a řezivo', zones:['krov'], ph:PH.krov, bi:/krov s krytinou/i, lead:4, who:'Jirka',
    spec:'Hambálkový krov, krokve 100/180 mm, ocelová + dřevěné vaznice, sklon 33°. Vyměny pro střešní okna, lodžii a komín.' },
  { group:'strecha', title:'Střešní krytina Bramac Turmalin + pokrývač', zones:['strecha'], ph:PH.krov, bi:/krov s krytinou/i, lead:4,
    spec:'Taška Bramac Turmalin tmavě šedá, pojistná difuzní fólie, laťování. Prostupy (komín, odvětrání, kotvy FVE) sladit s dodavatelem FVE.' },
  { group:'strecha', title:'Klempířské prvky, okapy a svody', zones:['klempir'], ph:PH.krov, lead:3,
    spec:'Tmavě šedé; svody po fasádě, dešťová voda do retenční nádrže a vsaku.' },
  { group:'strecha', title:'Střešní okna a zalomená okna', zones:['stresni_okna'], ph:PH.krov, bi:/okna a střešní okna/i, lead:4, status:'nabidky', who:'Jirka',
    spec:'GLU + doplňková VIU s lemováním (zalomená okna na jižní straně). Poptával Jiří Dobšák 1. 12. 2026.',
    offers:[{ id:'o1', supplier:'VELUX', name:'Specifikace 26564478 – GLU + VIU s lemováním', price:237370, date:'2026-12-04', valid:'2027-01-04',
      state:'prisla', link:N('42d8236270d181818950e336e4cd6f37'), note:'Doporučené ceníkové ceny, jen dodávka bez montáže (poslala Pavla Vokálová).' }] },
  { group:'strecha', title:'Hromosvod', zones:['hromosvod'], ph:PH.krov, bi:/hromosvod/i, lead:2,
    spec:'Jímací soustava na hřebeni a svody; počítat s FVE na střeše.' },
  { group:'strecha', title:'Izolace podkroví a sádrokartony', zones:['izolace'], ph:PH.fasada, bi:/tepelná izolace/i, lead:3,
    spec:'Minerální vlna 350 mm mezi a pod krokve, parozábrana, SDK podhled. Až po rozvodech TZB v podkroví (VZT, elektro, klima).' },

  // ---------- Okna, dveře a fasáda ----------
  { group:'obalka', title:'Okna, vchodové a balkonové dveře', zones:['okna', 'dvere'], ph:PH.okna, bi:/^okna a střešní/i, lead:8, status:'objednano', who:'oba',
    chosen:'n1067', decidedBy:'Vladimír', due:null,
    spec:'Plastová okna Schüco LivIng 82 MD, antracit, trojsklo; HS portál + balkonové dveře 1550 × 2250, vchodové dveře Rosalie ET. Objednáno u NOVOK (N1067).',
    offers:[
      { id:'n1067', supplier:'NOVOK', name:'N1067 – Schüco LivIng, vchodové dveře Rosalie ET, HS portál + balkonové dveře 1550 (finální)', price:340193, date:'2026-12-09', valid:'2027-01-06', state:'prisla', link:N('4338236270d181d3a4acf9f4cd09f68b'), note:'Objednaná nabídka.' },
      { id:'n1064', supplier:'NOVOK', name:'N1064 – vchodové dveře Aneta VZ, HS + balkonové dveře 1550', price:340858, date:'2026-12-07', valid:'2027-01-06', state:'nahrazena', link:N('42f8236270d181b8b2e7f45c66ac1524'), note:'' },
      { id:'n1057', supplier:'NOVOK', name:'N1057 – HS portál + francouzské dveře', price:334769, date:'2026-12-04', valid:'2027-01-03', state:'nahrazena', link:N('42c8236270d18148bc09ed4cece6d5a1'), note:'' },
      { id:'n1050', supplier:'NOVOK', name:'N1050 – 2× HS portál Schüco LivIng', price:383415, date:'2026-12-03', valid:'', state:'zamitnuta', link:N('42b8236270d18138947dd1e060d9fd47'), note:'' },
      { id:'pr-b', supplier:'PRAMOS', name:'BP261532B – plast Horizont PS SPACE 8, 2× HS', price:365363, date:'2026-11-30', valid:'2026-12-15', state:'zamitnuta', link:N('4298236270d181c0b44ac46f5cd502df'), note:'' },
      { id:'pr-al1', supplier:'PRAMOS', name:'BP261532AL1 – hliník Procural, RAL 7016, 2× HS', price:482480, date:'2026-11-30', valid:'2026-12-30', state:'zamitnuta', link:N('4298236270d18162931cddfd4992ec43'), note:'' },
      { id:'pr-al2', supplier:'PRAMOS', name:'BP261532AL2 – hliník Procural, barevná varianta', price:514028, date:'2026-12-01', valid:'2026-12-31', state:'zamitnuta', link:N('4298236270d181bd8a93fa43dfb2d24f'), note:'' },
      { id:'vpo', supplier:'VPO', name:'N 0233-26 – hliník Procural, 2× HS portál', price:502314, date:'2026-12-01', valid:'2026-12-08', state:'zamitnuta', link:N('4298236270d1810d9bb2d62db5554d53'), note:'' },
    ] },
  { group:'obalka', title:'Garážová vrata (do ulice i do zahrady)', zones:['vrata'], ph:PH.okna, bi:/garážová vrata/i, lead:6, status:'nabidky', who:'oba',
    spec:'2 ks sekční vrata, tmavě šedá, pohon; vrata do zahrady s integrovanými dvířky? Porovnat stejný rozsah (2 ks) – PRAMOS a gromathic jsou za 1 ks.',
    offers:[
      { id:'lm-mar', supplier:'VPO (Lomax)', name:'2× DELTA 2580×2400, RAL 7012, jedna s dvířky – pohon Marantec', price:119777, date:'2026-11-27', valid:'', state:'prisla', link:N('4258236270d181f9b5f2c8341bf4aa0c'), note:'Za 2 ks.' },
      { id:'lm-som', supplier:'VPO (Lomax)', name:'Totéž – chytrý pohon Somfy Dexxo Smart', price:133167, date:'2026-11-27', valid:'', state:'prisla', link:N('4258236270d1811aa3ccc148c64072f6'), note:'Za 2 ks.' },
      { id:'kruzik', supplier:'PRAMOS', name:'Kružík 350 FLAT, 3250×2250, anthrazit, pohon Doormax', price:55686, date:'2026-11-26', valid:'', state:'prisla', link:N('4258236270d18147a198df41a9d63c3e'), note:'Jen 1 ks.' },
      { id:'trido1', supplier:'gromathic', name:'TRIDO Style 2600×2400 bez dvířek, pohon Aperto', price:49923, date:'2026-12-03', valid:'', state:'prisla', link:N('42b8236270d1814a9088fd1d31807ac2'), note:'Orientační, 1 ks.' },
      { id:'trido2', supplier:'gromathic', name:'TRIDO Style 2600×2400 s dvířky', price:69658, date:'2026-12-03', valid:'', state:'prisla', link:N('42b8236270d1819b8e8ac022153f420c'), note:'Orientační, 1 ks.' },
    ] },
  { group:'obalka', title:'Venkovní stínění – žaluzie / screeny', zones:['stineni'], ph:PH.okna, bi:/žaluzie/i, lead:6,
    spec:'Rozhodnout ještě před omítkami – předokenní boxy a kabely k motorům. Prioritně jižní okna a HS portál.' },
  { group:'obalka', title:'Parapety vnitřní a venkovní', zones:['okna'], ph:PH.fasada, lead:3,
    spec:'Venkovní hliníkové (antracit) – osazují se před fasádou; vnitřní podle podlah/interiéru.' },
  { group:'obalka', title:'Fasádní omítka, sokl a obklad', zones:['fasada'], ph:PH.fasada, bi:/omítky/i, lead:3,
    spec:'Silikátová omítka velmi světle šedá/bílá, omyvatelný sokl tmavě šedý, keramický obklad závětří a terasy. Počítat s lešením.' },
  { group:'obalka', title:'Zábradlí terasy a francouzských oken', zones:['zabradli'], ph:PH.fasada, lead:6,
    spec:'Skleněné v. 1 m na terase (lodžii); u oken podkroví nerezové síťky v ocelovém rámu.' },
  { group:'obalka', title:'Terasa v podkroví – hydroizolace a dlažba na terčích', zones:['terasa'], ph:PH.fasada, lead:3,
    spec:'Spádová tepelná izolace 250–350 mm, mPVC fólie, betonová dlažba na terčích. Šířka 5,2 m.' },

  // ---------- Technika (TZB) ----------
  { group:'tzb', title:'Tepelné čerpadlo', zones:['tc'], ph:PH.tzb, bi:/tepelné čerpadlo/i, lead:6, status:'nabidky', who:'Vladimír',
    spec:'Vzduch–voda cca 6 kW (A2/W35), s podlahovým topením. Ing. Vala doporučil plynový kotel + akumulaci a TČ zatím ne – rozhodnout zdroj tepla.',
    offers:[
      { id:'enado', supplier:'ENADO', name:'NIBE AMS 20-6 + DSU 200/6', price:310121, date:'', valid:'2026-12-08', state:'prisla', link:N('4078236270d181fe9933e169180574de'), note:'Indikativní, s DPH 12 %, ref. OP-26-1057.' },
      MAK('Tepelné čerpadlo (část 1 ze 6)', '4298236270d1813d8d1dcb1344a4b17e'),
    ] },
  { group:'tzb', title:'Plynový kotel a akumulační nádoba', zones:['kotel'], ph:PH.tzb, bi:/ZTI \+ ústřední topení/i, lead:4,
    spec:'Podle projektu kondenzační kotel 18 kW v technické místnosti 202, souosé odkouření nad střechu. Doporučení Ing. Valy: kotel + akumulační nádoba.' },
  { group:'tzb', title:'Fotovoltaika a baterie', zones:['fve'], ph:PH.krov, bi:/fotovoltaika/i, lead:6, status:'nabidky', who:'Vladimír',
    spec:'Kotvy panelů řešit už při pokládce krytiny. Porovnat výkon (5,4 vs 9,9 kWp), baterii a možnost V2H.',
    offers:[
      { id:'3m1', supplier:'3M Energy', name:'Varianta 1 – 9,9 kWp, Deye 10 kW, baterie UFO 10 kWh', price:313087, date:'2026-09-22', valid:'', state:'prisla', link:N('4078236270d181a7b040e869f31fffc2'), note:'S DPH 12 %, bez statiky střechy.' },
      { id:'3m2', supplier:'3M Energy', name:'Varianta 2 – 9,9 kWp, Sigenergy 10 kWh (rozšiřitelné o V2H)', price:361047, date:'2026-09-22', valid:'', state:'prisla', link:N('4078236270d181d1a0fdd24208e693f5'), note:'' },
      { id:'enado', supplier:'ENADO', name:'5,4 kWp, GoodWe GW10K, Pylontech 10,24 kWh', price:265620, date:'', valid:'2026-10-08', state:'prisla', link:N('4078236270d181d3ac73e203ff470316'), note:'Platnost už vypršela.' },
      MAK('FVE (část 2 ze 6)', '4298236270d1813b9331cbb2615cbd30'),
    ] },
  { group:'tzb', title:'Rekuperace a rozvody VZT', zones:['rekuperace'], ph:PH.tzb, lead:4, status:'poptano', who:'Vladimír', due:'2026-12-01',
    spec:'Centrální rekuperační jednotka min. 150 m³/h; rozvody před stropy a podlahami.', offers:[MAK('Rekuperace vč. rozvodů (část 3 ze 6)', '4298236270d18127b9b8cd308c8936e0')] },
  { group:'tzb', title:'Podlahové vytápění', zones:['podlahovka'], ph:PH.tzb, bi:/ZTI \+ ústřední topení/i, lead:3, status:'poptano', who:'Vladimír', due:'2026-12-01',
    spec:'Teplovodní v celém domě, v koupelně doplněné žebříkem.', offers:[MAK('Podlahové vytápění (část 4 ze 6)', '4298236270d1817590b1cc6a6fe76493')] },
  { group:'tzb', title:'Vnitřní rozvody vody', zones:['voda'], ph:PH.tzb, bi:/ZTI \+ ústřední topení/i, lead:3, status:'poptano', who:'Vladimír', due:'2026-12-01',
    offers:[MAK('Vnitřní rozvody vody (část 5 ze 6)', '4298236270d1817db8e2c065913540fa')] },
  { group:'tzb', title:'Vnitřní kanalizace', zones:['kanalizace'], ph:PH.tzb, lead:3, status:'poptano', who:'Vladimír', due:'2026-12-01',
    offers:[MAK('Vnitřní rozvody kanalizace (část 6 ze 6)', '4298236270d1818dbbaad39e301d4ffe')] },
  { group:'tzb', title:'Klimatizace (5 vnitřních jednotek)', zones:['klima'], ph:PH.tzb, bi:/klimatizace/i, lead:4, status:'poptano', who:'Vladimír', due:'2026-11-16',
    spec:'Jedna venkovní jednotka; 2 varianty – kazetové i nástěnné. Chráničky a odvod kondenzátu natáhnout před omítkami.',
    offers:[
      { id:'jm', supplier:'JM Klima (p. Škrob)', name:'5 jednotek – kazetové i nástěnné', price:null, date:'2026-11-16', valid:'', state:'ceka', link:N('4258236270d181cb97abf1e18aafbc0e'), note:'23. 11. poslány výkresy PDF, 26. 11. DWG.' },
      { id:'ph', supplier:'PH Trade', name:'Orientační ceny vnitřních jednotek Samsung WindFree', price:null, date:'2026-11-24', valid:'', state:'prisla', link:N('4258236270d18120adfdd35522b7f52e'), note:'Bez DPH: nástěnná 9 310 Kč, 1-way kazeta 17 174 Kč, 4-way 20 162 Kč; bez venkovní jednotky a montáže.' },
      { id:'81', supplier:'81 klima', name:'Vzorová kalkulace Syen / Samsung (ceník)', price:null, date:'2026-11-19', valid:'', state:'prisla', link:N('4258236270d181c5b28cd8e2e2543050'), note:'Multisplit Syen Bora 3+1 = 83 900 Kč bez DPH.' },
    ] },
  { group:'tzb', title:'Krbová vložka a obezdívka', zones:['krb'], ph:PH.tzb, bi:/krbová vložka/i, lead:4, status:'nabidky', who:'oba', due:'2026-12-20',
    spec:'Krbová vložka cca 6 kW v obýváku, vlastní přívod vzduchu, odkouření komínem Schiedel.',
    offers:[{ id:'perfekt', supplier:'PERFEKT KRBY (M. Haasová)', name:'Romotop Heat 4G S 60.44.33.24 + obezdívka', price:88397, date:'2026-11-20', valid:'2026-12-20',
      state:'prisla', link:N('41e8236270d181b4a411e479fbf63fa0'), note:'Po slevě 3 500 Kč – sleva platí jen při objednání do 20. 12. 2026.' }] },
  { group:'tzb', title:'Elektroinstalace (silnoproud, rozvaděč)', zones:['elektro'], ph:PH.tzb, bi:/elektroinstalace/i, lead:4,
    spec:'Projekt elektro, rozvaděč, přívody pro TČ, FVE, klimatizace, venkovní žaluzie, wallbox. Pozice světel a zásuvek (Editor výkresů).' },
  { group:'tzb', title:'Slaboproud – data, Wi-Fi, zvonek, zabezpečení', zones:['elektro'], ph:PH.tzb, lead:3,
    spec:'Datové zásuvky, AP na strop, zvonek/videotelefon, příprava pro alarm a kamery.' },
  { group:'tzb', title:'Wallbox pro elektromobil (příprava)', zones:['elektro', 'vrata'], ph:PH.tzb, lead:4,
    spec:'Aspoň kabel do garáže s rezervou; FVE varianta Sigenergy umí V2H.' },

  // ---------- Interiér ----------
  { group:'interier', title:'Vnitřní omítky a malby', zones:['omitky'], ph:PH.fasada, bi:/omítky/i, lead:3 },
  { group:'interier', title:'Lité potěry (anhydrit / cementové)', zones:['podlahovka'], ph:PH.podlahy, bi:/podlahové konstrukce/i, lead:2,
    spec:'Na podlahové topení; harmonogram vysychání a zátopové zkoušky před pokládkou podlah.' },
  { group:'interier', title:'Podlahy – vinyl / dřevo', zones:['podlahy'], ph:PH.podlahy, bi:/podlahové konstrukce/i, lead:3, who:'Lucka',
    spec:'Obytné místnosti a podkroví (cca 120 m²), vhodné na podlahové topení.' },
  { group:'interier', title:'Dlažba a obklady (koupelny, WC, zádveří, garáž)', zones:['koupelna', 'podlahy'], ph:PH.podlahy, bi:/obklady/i, lead:3, who:'Lucka' },
  { group:'interier', title:'Sanita a baterie', zones:['koupelna'], ph:PH.kuchyn, bi:/koupelny a WC/i, lead:3, who:'Lucka',
    spec:'Koupelna 203, WC 206, WC+sprcha 102. Podomítkové moduly a baterie vybrat už k rozvodům vody.' },
  { group:'interier', title:'Kuchyňská linka a spotřebiče', zones:['kuchyn'], ph:PH.kuchyn, bi:/kuchyně/i, lead:8, who:'Lucka',
    spec:'Podle vizualizace (ostrůvek). Zaměření po omítkách, ale vývody vody a elektra navrhnout dřív.' },
  { group:'interier', title:'Vnitřní dveře a zárubně', zones:['dvere_in'], ph:PH.podlahy, bi:/dveře vnitřní/i, lead:6, who:'oba',
    spec:'14 ks dle rozpočtu. Zárubně (pokud ne obložkové) osadit před podlahami.' },
  { group:'interier', title:'Vestavěné skříně a šatna', zones:['nabytek'], ph:PH.nabytek, bi:/předsíň, chodby a šatny/i, lead:8, who:'Lucka' },
  { group:'interier', title:'Svítidla', zones:['svetla'], ph:PH.nabytek, bi:/svítidla/i, lead:4, who:'Lucka',
    spec:'Pozice vývodů hlídat už u elektroinstalace (v Editoru výkresů jsou značky světel).' },

  // ---------- Sítě, venek a zahrada ----------
  { group:'venek', title:'Realizace přípojek vody a plynu', zones:['pripojky'], ph:PH.pripojky, bi:/voda – přípojka/i, lead:4, who:'Vladimír',
    spec:'BVK (PE 32, 4,1 m, vodoměrná šachta) a GasNet (PE 40, HUP na hranici) – podrobnosti na stránce Přípojky.' },
  { group:'venek', title:'Jímka na vyvážení 6,4 m³', zones:['jimka'], ph:PH.pripojky, bi:/jímka/i, lead:3 },
  { group:'venek', title:'Retenční nádrž a vsakovací bloky', zones:['retence'], ph:PH.venek, lead:3,
    spec:'Dešťovka ze střechy do retence a vsaku 4× AS-KRECHT v zahradě (2,2 m od domu).' },
  { group:'venek', title:'Vjezd a zpevněné plochy', zones:['vjezd'], ph:PH.venek, bi:/zpevněné plochy/i, lead:3,
    spec:'Sjezd š. 3 m (sklon 8,7 %), závětří s betonovou dlažbou.' },
  { group:'venek', title:'Pergola a zahradní terasa', zones:['pergola'], ph:PH.venek, lead:6, who:'oba',
    spec:'Podle vizualizace – dřevěná pergola s venkovní kuchyňkou.' },
  { group:'venek', title:'Oplocení a vjezdová brána', zones:['plot'], ph:PH.venek, bi:/oplocení/i, lead:6 },
  { group:'venek', title:'Zahrada – trávník, výsadba, závlaha', zones:['zahrada'], ph:PH.venek, bi:/sadové/i, lead:2, who:'Lucka' },
  { group:'venek', title:'Venkovní osvětlení a zásuvky', zones:['zahrada', 'elektro'], ph:PH.venek, bi:/venkovní osvětlení/i, lead:3 },

  // ---------- Služby a ostatní ----------
  { group:'ostatni', title:'Lešení (pronájem)', zones:['fasada', 'dum'], ph:PH.krov, lead:2, who:'Jirka',
    spec:'Na krov, střechu, klempířinu a později fasádu – porovnat pronájem na celé období.' },
  { group:'ostatni', title:'Pojištění rozestavěné stavby', zones:['dum'], bi:/pojištění/i, who:'Vladimír', due:'2026-12-31',
    spec:'Stavba už běží – ověřit, že je sjednané (i odpovědnost), případně porovnat nabídky.' },
  { group:'ostatni', title:'Revize (elektro, plyn, komín, hromosvod)', zones:['elektro', 'komin'], ph:PH.kolaudace, bi:/revize/i, lead:3 },
  { group:'ostatni', title:'Geodet – zaměření ke kolaudaci', zones:['dum'], ph:PH.kolaudace, bi:/geodet/i, lead:3 },
];
