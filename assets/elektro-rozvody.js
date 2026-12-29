/* ============================================================
   RD Modřice – Rozvody 3D: dráty a trubky.
   Trasy se neukládají – počítají se z polohy prvků, takže se po
   posunutí prvku samy překreslí. Jsou schematické: ukazují odkud kam
   a přibližně kudy, ne přesný průběh ve zdi.
   Výjimka: ležatá kanalizace pod deskou (LEZ) je odečtená z fotek
   ze stavby 16.–18. 9. 2026 a dešťovka podle rozhodnutí rodiny a situačního výkresu.
   Souřadnice three.js: x západ→východ, z −11 sever … 0 jih, y výška.
   ============================================================ */
export const LINES = {
  e_svetla:{ n:'Dráty ke světlům', c:'#e8890c', w:1.7, g:'e' },
  e_zas:   { n:'Dráty k zásuvkám', c:'#dc2626', w:1.7, g:'e' },
  e_sil:   { n:'Silné kabely', c:'#7c3aed', w:2.4, g:'e' },
  e_slabo: { n:'Datové kabely', c:'#15803d', w:1.7, g:'e' },
  e_zal:   { n:'Dráty k žaluziím', c:'#0797a6', w:1.7, g:'e' },
  sv:      { n:'Studená voda', c:'#1d6fe0', w:3.4, g:'t' },
  tv:      { n:'Teplá voda', c:'#e11d48', w:3.4, g:'t' },
  cirk:    { n:'Cirkulace teplé vody', c:'#f472b6', w:2.4, g:'t', dash:1 },
  odpad:   { n:'Odpad', c:'#8a4b1f', w:5.5, g:'t' },
  kli:     { n:'Klimatizace – trubka', c:'#0ea5e9', w:5, g:'t' },
  kond:    { n:'Odvod vody z klimatizace', c:'#0e7490', w:2.6, g:'t', dash:1 },
  top:     { n:'Topení', c:'#ea580c', w:3, g:'t' },
  podl:    { n:'Podlahovka', c:'#fb923c', w:1.3, g:'t' },
  vzt:     { n:'Větrání', c:'#64748b', w:5, g:'t' },
  plyn:    { n:'Plyn – příprava', c:'#ca8a04', w:3, g:'t', dash:1 },
  dest:    { n:'Dešťová voda', c:'#0f766e', w:4.5, g:'t' },
  kanal:   { n:'Odvod z garáže', c:'#65a30d', w:4, g:'t' },
};
const WIRE = { svetla:'e_svetla', vyp:'e_svetla', zas:'e_zas', sil:'e_sil', slabo:'e_slabo', zal:'e_zal' };
const NEEDS = { umy:'sto', drez:'sto', sprcha:'sto', vana:'sto', wc:'so', pracka:'so', mycka:'so', kohout:'s' };

/* C = { pos(it)→[x,y,z], room(it), cat(it), ceilY(f,x,z), ROOMS } */
export function buildLines(items, C){
  const out = [], by = new Map(items.map(i => [i.key, i]));
  const add = (l, pts, keys = []) => out.push({ l, pts:pts.filter((p, i) => !i || Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1], p[2] - pts[i - 1][2]) > .001), keys });
  const TR = { 1:-7.1, 2:-7.0 };                          // páteř rozvodů: hala dole, chodba nahoře
  const top = (f, x, z) => f === 1 ? 2.72 : C.ceilY(2, x, z) + .07;
  /* vodorovný běh v úrovni stropu (hi) nebo podlahy (lo); v podkroví kopíruje šikminu */
  function run(f, low, pts, o){
    const y = (x, z) => low ? (f === 1 ? -.07 : 2.9) + o * .08 : top(f, x, z) + o * (f === 1 ? .2 : .4), r = [];
    pts.forEach((p, i) => {
      if(i && f === 2 && !low){
        const q = pts[i - 1], cut = [-8.82, -2.18].filter(z => (z - q[1]) * (z - p[1]) < 0).sort((a, b) => (a - b) * Math.sign(p[1] - q[1]));
        cut.forEach(z => { const k = (z - q[1]) / (p[1] - q[1]), x = q[0] + (p[0] - q[0]) * k; r.push([x, y(x, z), z]); });
      }
      r.push([p[0], y(p[0], p[1]), p[1]]);
    });
    return r;
  }
  /* A, B = {f, p:[x,y,z], r:místnost}; o = odsazení, ať se souběžné trasy nekryjí */
  function route(A, B, { low = false, o = 0, riser = null } = {}){
    if(A.f !== B.f && riser){
      const R = f => ({ f, p:[riser[0], f === 1 ? (low ? 2.72 : top(1)) : 2.9, riser[1]], r:'~' });
      const a = route(A, R(A.f), { low:low && A.f === 2, o }), b = route(R(B.f), B, { low, o });
      return a.concat(b);
    }
    const a = A.p, b = B.p, t = TR[A.f] + o;
    const mid = A.r === B.r ? [[a[0], a[2]], [b[0], a[2]], [b[0], b[2]]] : [[a[0], a[2]], [a[0], t], [b[0], t], [b[0], b[2]]];
    return [a, ...run(A.f, low, mid, o), b];
  }
  const N = it => ({ f:it.f, p:C.pos(it), r:C.room(it).id });
  const near = (from, list) => {                          // pořadí „nejbližší soused"
    const L = list.slice(), r = []; let c = C.pos(from);
    const d = i => { const p = C.pos(i); return Math.abs(p[0] - c[0]) + Math.abs(p[2] - c[2]) + (i.f !== from.f ? 5 : 0); };
    while(L.length){ L.sort((x, y) => d(x) - d(y)); const n = L.shift(); r.push(n); c = C.pos(n); }
    return r;
  };

  /* ---------- elektro: všechno vychází ze skříně u vchodu ---------- */
  const isH = i => i.k === 'rd' && !['VEN', 'ZAV'].includes(C.room(i).id);
  const B = isH(by.get('v1-50') || {}) ? by.get('v1-50') : items.find(isH);
  if(B){
    const bp = C.pos(B), R1 = [bp[0] + (B.n ? -B.n[0] * .05 : 0), bp[2] + (B.n ? -B.n[1] * .05 : 0)], R2 = [3.6, -7.55];
    const bn = N(B); let n = 0;
    const off = () => ((n++ % 13) - 6) * .035;
    const chain = (layer, list, opt = {}) => {            // skříň → 1. prvek → 2. prvek …
      const o = off(), keys = list.map(i => i.key); let a = bn;
      list.forEach((i, j) => {
        const b = N(i), stairs = j && a.f !== b.f && ['106', 'SCH', '101', '201'].includes(a.r);
        const low = opt.low ? opt.low(i, j) : false;
        add(typeof layer === 'function' ? layer(i) : layer, route(a, b, { low, o, riser:stairs ? R2 : R1 }), keys); a = b;
      });
    };
    const lowEnd = i => i.f === 2 && i.h < 1.6;
    // světla a žaluzie: spojí se vše, co ovládá stejný vypínač
    const par = new Map(), find = k => { while(par.get(k) !== k) k = par.get(k); return k; };
    const wired = items.filter(i => ['svetla', 'vyp', 'zal'].includes(C.cat(i)) || i.k === 'pir');
    wired.forEach(i => par.set(i.key, i.key));
    wired.forEach(i => (i.ctl || []).forEach(k => { if(par.has(k)) par.set(find(k), find(i.key)); }));
    const comp = new Map();
    wired.forEach(i => { let r = find(i.key); if(i.k === 'orient' && r === i.key) r = 'o' + C.room(i).id; if(!comp.has(r)) comp.set(r, []); comp.get(r).push(i); });
    const sw = i => ['sw', 'sw2', 'zalsw', 'pir'].includes(i.k);
    for(const g of comp.values()){
      const s = near(B, g.filter(sw)), l = near(s[s.length - 1] || B, g.filter(i => !sw(i)));
      const zal = g.some(i => C.cat(i) === 'zal');
      chain(zal ? 'e_zal' : 'e_svetla', [...s, ...l]);
    }
    // zásuvky: jeden okruh na místnost, mezi zásuvkami vede drát dole
    const rooms = new Map();
    items.filter(i => C.cat(i) === 'zas').forEach(i => { const r = C.room(i).id + i.f; if(!rooms.has(r)) rooms.set(r, []); rooms.get(r).push(i); });
    for(const l of rooms.values()) chain('e_zas', near(B, l), { low:(i, j) => i.m !== 'ceil' && (j > 0 || lowEnd(i)) });
    // co má vlastní přívod
    items.filter(i => i !== B && ((C.cat(i) === 'sil' && i.k !== 'ss300' && i.k !== 'fvep') || i.k === 'acout')).forEach(i => chain('e_sil', [i], { low:lowEnd }));
    items.filter(i => C.cat(i) === 'slabo' && i.k !== 'pir' && i.k !== 'mag').forEach(i => chain('e_slabo', [i], { low:lowEnd }));
    const al = items.find(i => i.k === 'alarm');
    items.filter(i => i.k === 'mag').forEach(i => add('e_slabo', route(N(al || B), N(i), { o:off(), riser:R1 }), [i.key, al ? al.key : B.key]));
    // přípojka: SS300 → elektroměrový rozvaděč venku
    const re = items.find(i => i.k === 'rd' && i !== B && ['VEN', 'ZAV'].includes(C.room(i).id));
    items.filter(i => i.k === 'ss300').forEach(i => { const a = C.pos(i), b = C.pos(re || B); add('e_sil', [a, [a[0], -.75, a[2]], [a[0], -.75, -11.4], [b[0] + .12, -.75, -11.4], [b[0] + .12, -.75, b[2]], [b[0] + .02, -.2, b[2]], b], [i.key]); });
    // panely → střídač
    const inv = by.get('n-fve');
    if(inv) items.filter(i => i.k === 'fvep').forEach(i => { const a = C.pos(i), b = C.pos(inv); add('e_sil', [a, [a[0], 5.75, a[2]], ...run(2, false, [[a[0], a[2]], [b[0], a[2]], [b[0], b[2]]], .2), b], [i.key, inv.key]); });
  }

  /* ---------- voda ---------- */
  const huv = items.find(i => i.k === 'huv'), heat = by.get('n-tcin') || items.find(i => i.k === 'ohr');
  const wet = items.filter(i => NEEDS[i.k]);
  if(huv){
    const h = C.pos(huv), W = [h[0], h[2] + .03];
    items.filter(i => i.k === 'vs').forEach(i => { const a = C.pos(i); add('sv', [a, [a[0], -1.1, a[2]], [a[0], -1.1, -11.3], [h[0], -1.1, -11.3], [h[0], -1.1, h[2]], h], [i.key, huv.key]); });
    wet.filter(i => NEEDS[i.k].includes('s')).forEach(i => add('sv', route(N(huv), N(i), { low:i.f === 2, o:.3, riser:W }), [i.key]));
    if(heat){
      const T = N(heat); add('sv', route(N(huv), T, { low:true, o:.3, riser:W }), [heat.key]);
      const W2 = [W[0] + .08, W[1]], W3 = [W[0] + .16, W[1]];
      wet.filter(i => NEEDS[i.k].includes('t')).forEach(i => add('tv', shift(route(T, N(i), { low:i.f === 2, o:.38, riser:W2 }), .06), [i.key, heat.key]));
      // cirkulace k nejvzdálenějším místům: kuchyň a koupelna
      const far = (f, kinds) => wet.filter(i => i.f === f && kinds.includes(i.k)).sort((a, b) => dist(b, heat) - dist(a, heat))[0];
      [far(1, ['drez']), far(2, ['umy', 'vana', 'sprcha'])].filter(Boolean).forEach(i => add('cirk', shift(route(T, N(i), { low:i.f === 2, o:.46, riser:W3 }), .12), [i.key, heat.key]));
    }
  }
  function dist(a, b){ const p = C.pos(a), q = C.pos(b); return Math.abs(p[0] - q[0]) + Math.abs(p[2] - q[2]); }
  /* posune konec trasy o kousek podél stěny, ať teplá a studená nevedou v jednom bodě */
  function shift(pts, d){
    const e = pts[pts.length - 1], q = pts[pts.length - 2]; if(!q || Math.hypot(e[0] - q[0], e[2] - q[2]) > .001) return pts;
    return [...pts.slice(0, -2), [q[0], q[1], q[2] + d], [e[0], e[1], e[2] + d]];
  }

  /* ---------- odpad ---------- */
  const A = by.get('r-stupA'), S2 = by.get('r-stupB'), jim = items.find(i => i.k === 'jimka');
  if(jim && (A || S2)){                                   // pod deskou – podle fotek
    const j = C.pos(jim), Z = -7.05;
    if(A){ const a = C.pos(A); add('odpad', [a, [a[0], -.35, a[2]], [7.6, -.5, Z], [8.35, -.53, -7.3], [8.35, -.55, -8.1], [j[0], -.6, j[2]]], [A.key, jim.key]); }
    if(S2){ const b = C.pos(S2); add('odpad', [b, [b[0], -.36, b[2]], [6.75, -.48, Z]], [S2.key, jim.key]); }
  }
  const drain = i => {
    const p = C.pos(i), r = C.room(i).id, fl = i.f === 1 ? -.08 : 2.92, big = i.k === 'wc';
    const useB = S2 && (!A || p[0] > 4.6), s = C.pos(useB ? S2 : A);
    if(useB && i.f === 1) return [p, [p[0], fl, p[2]], [s[0], fl, p[2]], [s[0], fl - .03, s[2]], [s[0], -.2, s[2]]];
    if(useB){ const sx = 6.52, sz = -10.47; return [p, [p[0], fl, p[2]], [p[0], fl, sz], [sx, fl - .06, sz], [sx, .1, sz], [sx, -.1, sz], [s[0], -.15, s[2]]]; }
    if(i.f === 1) return [p, [p[0], .22, p[2]], [s[0] - .13, .06, p[2]], [s[0] - .13, .02, s[2]], [s[0], -.05, s[2]]];
    const via = r === '203' ? [[p[0], fl, p[2]], [p[0] < 1.5 ? .55 : p[0], fl, p[0] < 1.5 ? p[2] : -7.65], [p[0] < 1.5 ? .55 : s[0], fl, -7.65]] : [[p[0], big ? fl + .1 : fl, p[2]]];
    return [p, ...via, [s[0], fl - .03, s[2]], [s[0], 0, s[2]]];
  };
  if(A || S2) wet.filter(i => NEEDS[i.k].includes('o') || (i.k === 'kohout' && C.room(i).id === '202')).forEach(i => add('odpad', drain(i), [i.key]));
  if(A){ const a = C.pos(A); add('odpad', [[a[0], 2.8, a[2]], [a[0], 7.5, a[2]]], [A.key]); }         // odvětrání nad střechu
  if(jim) add('odpad', [[8.35, -.5, -8.1], [8.02, -.3, -7.95], [8.02, 5.9, -7.95]].map(p => p[1] > 5 ? [8.02, 2.6, -7.95] : p).concat([[8.02, 2.6, -11.08], [8.02, 5.4, -11.08]]), [jim.key]);

  /* ---------- klimatizace: střecha → půda → podhled chodby → kolem komína dolů ---------- */
  const ao = items.find(i => i.k === 'acout'), K = [3.38, -6.2], ATT = 5.78;
  if(ao){
    const a = C.pos(ao);
    items.filter(i => i.k === 'ac' || i.k === 'acc').forEach(i => {
      const p = C.pos(i), up = [a, [a[0], ATT, a[2]]];
      if(i.f === 2) add('kli', [...up, [p[0], ATT, a[2]], [p[0], ATT, p[2]], p], [i.key, ao.key]);
      else add('kli', [...up, [K[0], ATT, a[2]], [K[0], ATT, K[1]], [K[0], 2.72, K[1]], ...(p[2] < -6.4 ? [[p[0], 2.72, K[1]]] : [[K[0], 2.72, p[2]]]), [p[0], 2.72, p[2]], p], [i.key, ao.key]);
    });
  }
  const sink = items.find(i => i.k === 'drez'), wash = items.find(i => ['pracka', 'kohout'].includes(i.k) && C.room(i).id === '202');
  items.filter(i => i.k === 'ac' || i.k === 'acc').forEach(i => {
    const p = C.pos(i);
    if(i.f === 1 && p[2] > -6.4 && sink){ const s = C.pos(sink); add('kond', [p, [p[0], 2.69, p[2]], [s[0], 2.62, p[2]], [s[0], 2.6, s[2] - .2], [s[0], .3, s[2] - .2]], [i.key, sink.key]); }
    else if(p[0] > 6 && wash){ const s = C.pos(wash); add('kond', [p, [p[0] - .12, p[1] - .06, p[2]], [p[0] - .12, p[1] - .2, s[2] - .1], [s[0], p[1] - .22, s[2] - .1], [s[0], s[1], s[2] - .1]], [i.key]); }
    else if(A){ const s = C.pos(A), y = i.f === 1 ? .1 : 2.95; add('kond', [p, [p[0], y, p[2]], ...(i.f === 1 ? [[p[0], y - .02, s[2]]] : [[.5, y - .02, p[2]]]), [i.f === 1 ? s[0] : .5, y - .06, s[2]], [s[0], y - .06, s[2]]], [i.key]); }
  });

  /* ---------- topení ---------- */
  const tco = by.get('n-tc');
  if(heat){
    const T = N(heat);
    if(tco) [0, .1].forEach(d => { const a = C.pos(tco); add('top', [a, [a[0], a[1] - d, -11.12 - d], [5.75 + d, a[1] - d, -11.12 - d], [5.75 + d, 2.7, -11.12 - d], [5.75 + d, 2.7, -10.6], [5.75 + d, 2.88, -10.6], [5.75 + d, 2.88, T.p[2] + d], [T.p[0], 2.88, T.p[2] + d], T.p], [tco.key, heat.key]); });
    items.filter(i => i.k === 'rozd' || i.k === 'zebrik').forEach(i => [0, .08].forEach(d => add('top', shift(route(T, N(i), { low:i.f === 2, o:-.3 - d, riser:[5.75 + d, -10.45] }), d), [i.key, heat.key])));
  }
  for(const r of C.ROOMS){                                // podlahovka: jen naznačené smyčky
    if(['105', '106', '107', 'ZAV', 'TER', 'SCH'].includes(r.id)) continue;
    const R = r.id === '101' ? [[5.5, -8.95, 7.45, -7.95], [3.65, -7.95, 7.45, -6.55]] : r.id === '202' ? [[5.6, -10.55, 7.65, -8.85], [4.7, -8.85, 7.65, -7.75]] : r.r;
    R.forEach(q => {
      const [x0, z0, x1, z1] = [q[0] + .18, q[1] + .18, q[2] - .18, q[3] - .18]; if(x1 - x0 < .3 || z1 - z0 < .3) return;
      const al = x1 - x0 >= z1 - z0, a0 = al ? z0 : x0, a1 = al ? z1 : x1, b0 = al ? x0 : z0, b1 = al ? x1 : z1, k = Math.max(1, Math.round((a1 - a0) / .3)), pts = [];
      for(let i = 0; i <= k; i++){ const a = a0 + (a1 - a0) * i / k, e = i % 2 ? [b1, b0] : [b0, b1]; e.forEach(b => pts.push(al ? [b, r.y + .012, a] : [a, r.y + .012, b])); }
      add('podl', pts);
    });
  }

  /* ---------- větrání ---------- */
  const rek = by.get('n-rekup');
  if(rek){
    const p = C.pos(rek), U = { f:rek.f, p:[p[0], p[1] + .4, p[2]], r:'~' };
    items.filter(i => i.k === 'vin' || i.k === 'vout').forEach(i => add('vzt', route(U, N(i), { o:i.k === 'vin' ? -.12 : .18, riser:[p[0] + (i.k === 'vin' ? -.1 : .15), p[2] + .1] }), [i.key, rek.key]));
    [-.12, .12].forEach(d => add('vzt', [[p[0] + d, p[1] + .4, p[2]], [p[0] + d, 7.1, p[2]]], [rek.key]));
  }

  /* ---------- plyn a dešťovka ---------- */
  items.filter(i => i.k === 'hup').forEach(i => { const a = C.pos(i); add('plyn', [a, [a[0], -.8, a[2]], [a[0], -.8, -11.25], [5.45, -.8, -11.25], [5.45, .2, -11.06], [5.45, 3.6, -11.06], [5.7, 3.6, -11.06], [5.7, 3.6, -10.5]], [i.key]); });
  const sv = items.filter(i => i.k === 'svod'), vs = items.find(i => i.k === 'vsak');
  const dn = i => { const a = C.pos(i); return [a[0], -.7, a[2]]; };
  sv.forEach(i => { const a = C.pos(i); add('dest', [[a[0], 4.2, a[2]], dn(i)], [i.key]); });
  const no = sv.filter(i => i.z < -9).sort((a, b) => a.x - b.x), so = sv.filter(i => i.z > -2).sort((a, b) => a.x - b.x);
  // rozhodnutí rodiny: voda zepředu jde podél východního boku dozadu, tam se přidají zadní svody → nádrž → přepad do vsaku
  const nd = items.find(i => i.k === 'nadrz') || vs, E = 11.6;
  if(nd){
    const t = C.pos(nd), T = [t[0], -.85, t[2]];
    if(no.length) add('dest', [...no.map(dn), [E, -.72, no[0].z], [E, -.8, t[2]], T], [...no.map(i => i.key), nd.key]);
    so.forEach(i => { const a = dn(i); add('dest', i.x > 8 ? [a, [E, -.78, a[2]]] : [a, [a[0], -.72, .7], [t[0], -.78, .7], T], [i.key, nd.key]); });
    if(vs && nd !== vs){ const v = C.pos(vs); add('dest', [T, [v[0] + 2.5, -.85, t[2]]], [nd.key, vs.key]); }
  }
  // kanálek v garáži: bokem ven a samostatně do vsaku
  if(vs) items.filter(i => i.k === 'kanal').forEach(i => { const a = C.pos(i), v = C.pos(vs), z = v[2] - 1.75; add('kanal', [a, [a[0], -.45, a[2]], [11.36, -.5, a[2]], [11.36, -.62, z], [v[0] + 1.2, -.75, z], [v[0] + 1.2, -.8, v[2] - 1.15]], [i.key, vs.key]); });
  if(vs){ const v = C.pos(vs), a = v[0] - 2.5, b = v[0] + 2.5, c = v[2] - 1.15, d = v[2] + 1.15; add('dest', [[a, -.8, c], [b, -.8, c], [b, -.8, d], [a, -.8, d], [a, -.8, c]], [vs.key]); add('dest', [[a, -.8, v[2]], [b, -.8, v[2]]], [vs.key]); }
  return out;
}

/* ořízne úsečku kvádrem [x0,y0,z0,x1,y1,z1]; vrací [a, b] nebo null */
export function clipSeg(a, b, B){
  let t0 = 0, t1 = 1;
  for(let i = 0; i < 3; i++){
    const d = b[i] - a[i];
    if(Math.abs(d) < 1e-9){ if(a[i] < B[i] || a[i] > B[i + 3]) return null; continue; }
    let u = (B[i] - a[i]) / d, v = (B[i + 3] - a[i]) / d; if(u > v) [u, v] = [v, u];
    t0 = Math.max(t0, u); t1 = Math.min(t1, v); if(t0 >= t1) return null;
  }
  const at = t => a.map((v, i) => v + (b[i] - v) * t);
  return [at(t0), at(t1)];
}
