/* ============================================================
   RD Modřice – Rozvody 3D: rozmístění světel, vypínačů, zásuvek,
   slaboproudu, stínění, vody, odpadu, klimatizace, topení a větrání
   v černobílém modelu domu (elektro.html). Dráty a trubky počítá
   assets/elektro-rozvody.js z polohy prvků, neukládají se.

   • Geometrie stěn se bere přímo z RDModrice.glb (vodorovné řezy
     trojúhelníků → svislé plochy stěn). Podle nich se prvky drží
     stěn a počítají se kóty.
   • Data: kolekce Firestore `elektro` (assets/store.js). Výchozí
     prvky a místnosti jsou v assets/elektro-navrh.json (generuje
     tools/elektro_navrh.py).
   Souřadnice three.js: x západ→východ, z −11 sever … 0 jih, y výška.
   ============================================================ */
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { createStore, setStatusEl, esc, uid, myName, fold, fmtDate, todayISO } from './store.js?v=3';
import { PICT } from './elektro-ikony.js?v=3';
import { LINES, buildLines, clipSeg } from './elektro-rozvody.js?v=3';

const $ = id => document.getElementById(id);
const READONLY = new URLSearchParams(location.search).has('prohlizeni');

/* ---------- druhy prvků ---------- */
export const CATS = {
  svetla: { n:'Světla', c:'#e8890c' },
  vyp:    { n:'Vypínače', c:'#2563eb' },
  zas:    { n:'Zásuvky 230 V', c:'#dc2626' },
  sil:    { n:'400 V a spotřebiče', c:'#7c3aed' },
  slabo:  { n:'Data, kamery, čidla', c:'#15803d' },
  zal:    { n:'Žaluzie / stínění', c:'#0797a6' },
  voda:   { n:'Voda a odpad', c:'#1d6fe0' },
  klima:  { n:'Klimatizace (do budoucna)', c:'#0284c7' },
  topeni: { n:'Topení, plyn, krb', c:'#c2410c' },
  vzduch: { n:'Větrání', c:'#64748b' },
  dest:   { n:'Dešťovka a kanálek', c:'#0f766e' },
};
export const KINDS = {
  light:  { n:'Stropní světlo', cat:'svetla', g:'x', m:'ceil' },
  pend:   { n:'Závěsné světlo', cat:'svetla', g:'ring', m:'ceil' },
  spot:   { n:'Bodovka', cat:'svetla', g:'dot', m:'ceil' },
  wall:   { n:'Nástěnné světlo', cat:'svetla', g:'half', m:'wall', h:1.9 },
  outdoor:{ n:'Venkovní světlo', cat:'svetla', g:'V', m:'wall', h:2.2 },
  strip:  { n:'LED pásek', cat:'svetla', g:'bar', m:'wall', h:1.45 },
  ambient:{ n:'Nepřímé světlo', cat:'svetla', g:'sun', m:'wall', h:2.2 },
  orient: { n:'Orientační (noční) světlo', cat:'svetla', g:'O', m:'wall', h:.3 },
  sw:     { n:'Vypínač', cat:'vyp', g:'1', m:'wall', h:1.1 },
  sw2:    { n:'Střídavý přepínač (č. 6)', cat:'vyp', g:'6', m:'wall', h:1.1 },
  sock:   { n:'Zásuvka 230 V', cat:'zas', g:'Z', m:'wall', h:.3 },
  sock2:  { n:'Zásuvka dvojitá', cat:'zas', g:'2Z', m:'wall', h:.3 },
  sock400:{ n:'Zásuvka 400 V', cat:'sil', g:'400', m:'wall', h:1.1 },
  appl:   { n:'Vývod pro spotřebič', cat:'sil', g:'bolt', m:'wall', h:.5 },
  rd:     { n:'Rozvaděč', cat:'sil', g:'R', m:'wall', h:1.5 },
  wallbox:{ n:'Wallbox', cat:'sil', g:'W', m:'wall', h:1.2 },
  ac:     { n:'Klimatizace (vnitřní jednotka)', cat:'klima', g:'K', m:'wall', h:2.2 },
  data:   { n:'Datová zásuvka', cat:'slabo', g:'D', m:'wall', h:.3 },
  tv:     { n:'TV', cat:'slabo', g:'TV', m:'wall', h:1.1 },
  ap:     { n:'Wi-Fi vysílač', cat:'slabo', g:'Wi', m:'ceil' },
  cam:    { n:'Kamera', cat:'slabo', g:'cam', m:'wall', h:2.4 },
  pir:    { n:'Čidlo pohybu', cat:'slabo', g:'P', m:'wall', h:2.3 },
  smoke:  { n:'Hlásič kouře', cat:'slabo', g:'H', m:'ceil' },
  bell:   { n:'Zvonek / videotelefon', cat:'slabo', g:'B', m:'wall', h:1.45 },
  zal:    { n:'Žaluzie – přívod k motoru', cat:'zal', g:'lines', m:'wall', h:2.4, w:1 },
  zalsw:  { n:'Ovladač žaluzií', cat:'zal', g:'ud', m:'wall', h:1.1 },
  ss300:  { n:'Přípojková skříň', cat:'sil', g:'SS', m:'free', h:.8 },
  fvep:   { n:'Solární panely – vývod', cat:'sil', g:'FV', m:'free', h:4 },
  mag:    { n:'Kontakt okna / dveří (alarm)', cat:'slabo', g:'MK', m:'wall', h:2.15 },
  alarm:  { n:'Ústředna zabezpečení', cat:'slabo', g:'Ú', m:'wall', h:1.6 },
  umy:    { n:'Umyvadlo', cat:'voda', g:'U', m:'wall', h:.55 },
  drez:   { n:'Dřez', cat:'voda', g:'DR', m:'wall', h:.5 },
  wc:     { n:'WC', cat:'voda', g:'WC', m:'wall', h:.4 },
  sprcha: { n:'Sprcha', cat:'voda', g:'S', m:'wall', h:1.1 },
  vana:   { n:'Vana', cat:'voda', g:'VA', m:'wall', h:.6 },
  pracka: { n:'Pračka', cat:'voda', g:'AP', m:'wall', h:.6 },
  mycka:  { n:'Myčka', cat:'voda', g:'MY', m:'wall', h:.5 },
  kohout: { n:'Kohout / výtok', cat:'voda', g:'V', m:'wall', h:.6 },
  huv:    { n:'Hlavní uzávěr vody', cat:'voda', g:'HUV', m:'wall', h:.6 },
  vs:     { n:'Vodoměrná šachta', cat:'voda', g:'VŠ', m:'free', h:.05 },
  jimka:  { n:'Jímka', cat:'voda', g:'J', m:'free', h:.05 },
  stup:   { n:'Odpad – svislé potrubí', cat:'voda', g:'ST', m:'free', h:0 },
  kanal:  { n:'Podlahový kanálek', cat:'dest', g:'VP', m:'free', h:0 },
  acc:    { n:'Klimatizace – stropní jednotka', cat:'klima', g:'KS', m:'ceil' },
  acout:  { n:'Klimatizace – venkovní jednotka', cat:'klima', g:'KV', m:'free', h:4.4 },
  rozd:   { n:'Rozdělovač podlahovky', cat:'topeni', g:'RP', m:'wall', h:.6 },
  zebrik: { n:'Žebřík na ručníky', cat:'topeni', g:'OT', m:'wall', h:.6 },
  hup:    { n:'Hlavní uzávěr plynu', cat:'topeni', g:'HUP', m:'free', h:.6 },
  krbv:   { n:'Vzduch ke krbu', cat:'topeni', g:'KR', m:'free', h:0 },
  vin:    { n:'Přívod čerstvého vzduchu', cat:'vzduch', g:'P', m:'ceil' },
  vout:   { n:'Odtah vzduchu', cat:'vzduch', g:'O', m:'ceil' },
  svod:   { n:'Okapový svod', cat:'dest', g:'DS', m:'free', h:.4 },
  nadrz:  { n:'Nádrž na dešťovku', cat:'dest', g:'N', m:'free', h:.05 },
  vsak:   { n:'Vsak dešťovky', cat:'dest', g:'VS', m:'free', h:.05 },
};
const ST = { pred:'Předrozhodnuto', navrh:'Návrh', ok:'Potvrzeno' };
const ORDER = Object.keys(KINDS);
const kd = it => KINDS[it.k] || { n:'Jiný prvek', cat:'sil', g:'?', m:'wall', h:.3 };
const isLight = it => kd(it).cat === 'svetla' || it.k === 'zal';
const isSwitch = it => it.k === 'sw' || it.k === 'sw2' || it.k === 'zalsw' || it.k === 'pir';
const fm = v => (Math.round(v * 100) / 100).toFixed(2).replace('.', ',');
const r3 = v => Math.round(v * 1000) / 1000;

/* ---------- stav ---------- */
let ROOMS = [], SEED = [], WAVES = [];
let items = [], byKey = new Map(), codes = new Map();
let store = null, sel = null, adding = null, linking = false;
let undo = [];
const ELE = ['svetla', 'vyp', 'zas', 'sil', 'slabo', 'zal'], ELL = Object.keys(LINES).filter(l => LINES[l].g === 'e');
/* rychlé volby: [název, značky, dráty/trubky] */
const PRESETS = {
  ele:  ['Elektro', ELE, ELL],
  voda: ['Voda a odpad', ['voda'], ['sv', 'tv', 'cirk', 'odpad']],
  kli:  ['Klimatizace', ['klima'], ['kli', 'kond']],
  top:  ['Topení a větrání', ['topeni', 'vzduch'], ['top', 'podl', 'plyn', 'vzt']],
  dest: ['Dešťovka a kanálek', ['dest'], ['dest', 'kanal']],
  vse:  ['Vše', Object.keys(CATS), Object.keys(LINES)],
  nic:  ['Nic', [], []],
};
const offOf = k => ({ off:Object.keys(CATS).filter(c => !PRESETS[k][1].includes(c)), offL:Object.keys(LINES).filter(l => !PRESETS[k][2].includes(l)) });
const DEF = offOf('ele');
const pref = Object.assign({ view:'3d', floor:1, room:'', wall:'S', solid:false, furn:false, koty:false, names:false, sym:'pict', size:1.4, off:DEF.off, offL:DEF.offL }, (() => {
  try { return JSON.parse(localStorage.getItem('rdmodrice-elektro-pref')) || {}; } catch(e){ return {}; }
})());
if(!pref.ver){ pref.ver = 3; if(pref.offL.includes('dest') && !pref.offL.includes('kanal')) pref.offL = [...pref.offL, 'kanal']; }   // nová vrstva se u starého nastavení chová jako dešťovka
const hiddenCats = new Set(pref.off), hiddenLines = new Set(pref.offL);
const savePref = () => { pref.off = [...hiddenCats]; pref.offL = [...hiddenLines]; try { localStorage.setItem('rdmodrice-elektro-pref', JSON.stringify(pref)); } catch(e){} };

/* ============================================================ místnosti */
const inRect = (r, x, z) => x >= r[0] && x <= r[2] && z >= r[1] && z <= r[3];
const roomAt = (f, x, z) => ROOMS.find(r => r.f === f && r.r.some(q => inRect(q, x, z))) || null;
const roomById = id => ROOMS.find(r => r.id === id) || null;
const OUT = new Set(['ZAV', 'TER']);
const VEN = { id:'VEN', name:'Venku – fasáda', y:-.15 };
const itemRoom = it => (it.n ? roomAt(it.f, it.x + it.n[0] * .15, it.z + it.n[1] * .15) : roomAt(it.f, it.x, it.z)) || VEN;
const floorY = it => itemRoom(it).y;
const roomLabel = r => (/^\d/.test(r.id) ? r.id + ' ' : '') + r.name;
function ceilY(f, x, z){
  const r = roomAt(f, x, z);
  if(f === 1) return r ? r.c : 2.4;
  return 5.55 - Math.max(0, -8.82 - z, z + 2.18) * (1.24 / 1.73);
}
const inView = f => pref.floor === 0 || pref.floor === f;
function wallName(n, room){
  if(!n) return '';
  const out = room === VEN;
  // severní stěna místnosti má normálu k jihu, severní fasáda k severu
  const d = out ? n : [-n[0], -n[1]];
  return (d[1] < 0 ? 'severní' : d[1] > 0 ? 'jižní' : d[0] > 0 ? 'východní' : 'západní') + (out ? ' fasáda' : ' stěna');
}

/* ============================================================ geometrie stěn */
const TRI = { 1:[], 2:[] };                 // [ax,ay,az,bx,…,nx,nz]
const faceCache = new Map();
function faces(f, y){
  const yk = Math.round(y * 100), key = f + ':' + yk;
  if(faceCache.has(key)) return faceCache.get(key);
  const Y = yk / 100 + .0007, g = new Map();
  for(const t of TRI[f]){
    const s = [t[1] - Y, t[4] - Y, t[7] - Y];
    if(Math.min(...s) >= 0 || Math.max(...s) <= 0) continue;
    const ax = Math.abs(t[9]) > .9 ? 0 : Math.abs(t[10]) > .9 ? 2 : -1;
    if(ax < 0) continue;
    const q = [];
    for(const [a, b] of [[0, 1], [1, 2], [2, 0]]) if((s[a] < 0) !== (s[b] < 0)){
      const k = s[a] / (s[a] - s[b]), o = 2 - ax;
      q.push(t[a * 3 + o] + (t[b * 3 + o] - t[a * 3 + o]) * k);
    }
    const sg = Math.sign(ax ? t[10] : t[9]), v = Math.round(t[ax] * 100) / 100, id = ax + '|' + v + '|' + sg;
    if(!g.has(id)) g.set(id, { ax, v, s:sg, iv:[] });
    g.get(id).iv.push(q[0] < q[1] ? q : [q[1], q[0]]);
  }
  const out = [];
  for(const e of g.values()){
    e.iv.sort((a, b) => a[0] - b[0]);
    let m = null;
    for(const i of e.iv){
      if(m && i[0] <= m.b + .012) m.b = Math.max(m.b, i[1]);
      else out.push(m = { ax:e.ax, v:e.v, s:e.s, a:i[0], b:i[1] });
    }
  }
  if(faceCache.size > 400) faceCache.clear();
  faceCache.set(key, out);
  return out;
}
const faceN = fc => fc.ax === 0 ? [fc.s, 0] : [0, fc.s];
const tOf = (it, ax) => ax === 0 ? it.z : it.x;       // souřadnice podél stěny kolmé k ose ax

/* nejbližší plocha stěny k bodu */
function snapWall(f, x, z, y, max = 1.2){
  let best = null;
  for(const fc of faces(f, y)){
    if(fc.b - fc.a < .12) continue;
    const p = fc.ax === 0 ? x : z, t = fc.ax === 0 ? z : x;
    if((p - fc.v) * fc.s < -.15) continue;
    const e = Math.min(.04, (fc.b - fc.a) / 2), t2 = Math.min(Math.max(t, fc.a + e), fc.b - e);
    const d = Math.hypot(p - fc.v, t2 - t);
    if(d <= max && (!best || d < best.d)) best = { d, fc, t:t2 };
  }
  return best;
}
/* okraje, od kterých se kótuje podél stěny: {lo:{v,t}, hi:{v,t}} v ose stěny */
function wallRefs(it){
  if(!it.n) return null;
  const y = floorY(it) + it.h, ax = it.n[0] ? 0 : 2, v = ax === 0 ? it.x : it.z, s = it.n[0] || it.n[1], t = tOf(it, ax);
  const all = faces(it.f, y);
  const own = all.find(f => f.ax === ax && f.s === s && Math.abs(f.v - v) < .03 && t >= f.a - .03 && t <= f.b + .03);
  if(!own) return null;
  let lo = { v:own.a, c:false }, hi = { v:own.b, c:false };
  const off = v + s * .03;
  for(const f of all){
    if(f.ax === ax || off < f.a || off > f.b) continue;
    if(f.v <= t + .001 && f.v >= lo.v - .02 && f.s > 0) lo = { v:f.v, c:true };
    if(f.v >= t - .001 && f.v <= hi.v + .02 && f.s < 0) hi = { v:f.v, c:true };
  }
  return { ax, lo, hi };
}
/* vzdálenosti stropního / volného prvku k nejbližším stěnám v obou osách */
function ceilRefs(it){
  const y0 = floorY(it), res = {};
  for(const dh of [.3, 1, 2]) for(const f of faces(it.f, y0 + dh)){
    const c = f.ax === 0 ? it.z : it.x, p = f.ax === 0 ? it.x : it.z;
    if(c < f.a || c > f.b) continue;
    const d = p - f.v;
    if(d * f.s <= 0) continue;
    const k = f.ax + (d > 0 ? '-' : '+');
    if(!(k in res) || Math.abs(d) < Math.abs(res[k].d)) res[k] = { d, v:f.v };
  }
  const pick = ax => { const a = res[ax + '-'], b = res[ax + '+']; return !a ? b : !b ? a : Math.abs(a.d) <= Math.abs(b.d) ? a : b; };
  return { x:pick(0), z:pick(2) };
}
/* kóty prvku v lidské podobě */
function dims(it){
  if(it.m === 'wall' && it.n){
    const r = wallRefs(it), o = { h:it.h };
    if(r){
      const t = tOf(it, r.ax);
      // vpravo při pohledu na stěnu = vektor (n.z, −n.x)
      const right = r.ax === 0 ? -it.n[0] : it.n[1];
      const lo = { d:t - r.lo.v, c:r.lo.c, at:r.lo.v }, hi = { d:r.hi.v - t, c:r.hi.c, at:r.hi.v };
      o.l = right > 0 ? lo : hi; o.r = right > 0 ? hi : lo; o.right = right; o.ax = r.ax;
    }
    return o;
  }
  const c = ceilRefs(it);
  return { h:it.h, x:c.x && { d:Math.abs(c.x.d), at:c.x.v, n:c.x.d > 0 ? 'západní' : 'východní' },
                   z:c.z && { d:Math.abs(c.z.d), at:c.z.v, n:c.z.d > 0 ? 'severní' : 'jižní' } };
}
const refTxt = (e, side) => (e.c ? 'od rohu ' : 'od hrany ') + side;
const hTxt = it => itemRoom(it) === VEN || itemRoom(it).id === 'ZAV' ? 'nad terénem' : 'nad podlahou';
function dimText(it){
  const d = dims(it), out = [];
  if(d.l){ const near = d.l.d <= d.r.d; out.push(`${fm(near ? d.l.d : d.r.d)} m ${refTxt(near ? d.l : d.r, near ? 'vlevo' : 'vpravo')}`); }
  if(d.x) out.push(`${fm(d.x.d)} m od ${d.x.n === 'západní' ? 'západní' : 'východní'} stěny`);
  if(d.z) out.push(`${fm(d.z.d)} m od ${d.z.n} stěny`);
  out.push(it.m === 'ceil' ? `strop ${fm(it.h)} m` : it.h < 0 ? `${fm(-it.h)} m ${hTxt(it).replace('nad', 'pod')}` : `${fm(it.h)} m ${hTxt(it)}`);
  return out.join(' · ');
}

/* ============================================================ ikony */
const ICON = 96, iconCache = new Map();
function drawIcon(k, st){
  const c = document.createElement('canvas'); c.width = c.height = ICON;
  const x = c.getContext('2d'), kk = KINDS[k] || { g:'?', cat:'sil' }, col = CATS[kk.cat].c, R = ICON / 2, r = R - 8;
  const solid = st !== 'navrh', ink = solid ? '#fff' : col;
  x.lineJoin = x.lineCap = 'round';
  const shape = rr => { x.beginPath(); if(kk.cat === 'vyp' || k === 'zalsw') x.roundRect(R - rr, R - rr, rr * 2, rr * 2, 16); else x.arc(R, R, rr, 0, 7); };
  shape(r + 5); x.fillStyle = '#fff'; x.fill();
  shape(r); x.fillStyle = solid ? col : '#fff'; x.fill();
  if(!solid){ x.lineWidth = 9; x.strokeStyle = col; x.setLineDash([16, 13]); shape(r - 3); x.stroke(); x.setLineDash([]); }
  x.strokeStyle = x.fillStyle = ink; x.lineWidth = 8;
  const L = (...p) => { x.beginPath(); p.forEach(([a, b], i) => i ? x.lineTo(R + a, R + b) : x.moveTo(R + a, R + b)); x.stroke(); };
  if(pref.sym === 'pict' && PICT[k]){
    const q = 2.45; x.save(); x.translate(R - 12 * q, R - 12 * q); x.scale(q, q); x.lineWidth = 2.5; x.stroke(new Path2D(PICT[k])); x.restore();
  } else switch(kk.g){
    case 'x': L([-17, -17], [17, 17]); L([17, -17], [-17, 17]); break;
    case 'ring': x.beginPath(); x.arc(R, R + 6, 14, 0, 7); x.stroke(); L([0, -26], [0, -9]); break;
    case 'dot': x.beginPath(); x.arc(R, R, 12, 0, 7); x.fill(); break;
    case 'half': x.beginPath(); x.arc(R, R + 8, 20, Math.PI, 0); x.closePath(); x.fill(); break;
    case 'bar': L([-22, 0], [22, 0]); break;
    case 'sun': x.beginPath(); x.arc(R, R, 8, 0, 7); x.fill(); for(let i = 0; i < 8; i++){ const a = i * Math.PI / 4; L([Math.cos(a) * 17, Math.sin(a) * 17], [Math.cos(a) * 25, Math.sin(a) * 25]); } break;
    case 'bolt': x.beginPath(); [[6, -26], [-15, 5], [-1, 5], [-6, 26], [15, -6], [1, -6]].forEach(([a, b], i) => i ? x.lineTo(R + a, R + b) : x.moveTo(R + a, R + b)); x.closePath(); x.fill(); break;
    case 'cam': x.beginPath(); x.moveTo(R - 16, R - 18); x.lineTo(R + 22, R); x.lineTo(R - 16, R + 18); x.closePath(); x.fill(); break;
    case 'lines': [-16, -5, 6, 17].forEach(y => L([-20, y], [20, y])); break;
    case 'ud': L([-10, -8], [0, -20], [10, -8]); L([-10, 8], [0, 20], [10, 8]); break;
    default: x.font = `800 ${kk.g.length > 2 ? 32 : kk.g.length > 1 ? 38 : 50}px Inter,Arial,sans-serif`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(kk.g, R, R + 3);
  }
  if(st === 'ok'){ x.beginPath(); x.arc(ICON - 18, 18, 17, 0, 7); x.fillStyle = '#111'; x.fill(); x.strokeStyle = '#fff'; x.lineWidth = 6; x.beginPath(); x.moveTo(ICON - 26, 18); x.lineTo(ICON - 20, 24); x.lineTo(ICON - 10, 11); x.stroke(); }
  return c;
}
function icon(k, st){
  const id = pref.sym + '|' + k + '|' + st;
  if(!iconCache.has(id)){ const c = drawIcon(k, st); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; iconCache.set(id, { url:c.toDataURL(), tex:t }); }
  return iconCache.get(id);
}
const icoImg = (k, st = 'pred') => `<img class="el-ico" src="${icon(k, st).url}" alt="">`;

/* ============================================================ scéna */
const stage = $('stage'), overlay = $('overlay');
const renderer = new THREE.WebGLRenderer({ antialias:true, preserveDrawingBuffer:false });
renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
renderer.localClippingEnabled = true;
stage.prepend(renderer.domElement);
const cv = renderer.domElement;
const scene = new THREE.Scene(); scene.background = new THREE.Color(0xeef0f3);
scene.add(new THREE.HemisphereLight(0xffffff, 0xc9ced6, 2.4));
const dl = new THREE.DirectionalLight(0xffffff, 1.1); dl.position.set(-4, 9, 6); scene.add(dl);
const clip = new THREE.Plane(new THREE.Vector3(0, -1, 0), 3);
const CL = [clip];
const M = {
  ghost: new THREE.MeshBasicMaterial({ color:0xffffff, transparent:true, opacity:.38, side:THREE.DoubleSide, depthWrite:false, clippingPlanes:CL }),
  front: new THREE.MeshLambertMaterial({ color:0xffffff, clippingPlanes:CL, polygonOffset:true, polygonOffsetFactor:1, polygonOffsetUnits:1 }),
  back:  new THREE.MeshBasicMaterial({ color:0x22262d, side:THREE.BackSide, clippingPlanes:CL }),
  edge:  new THREE.LineBasicMaterial({ color:0x15181d, clippingPlanes:CL }),
  edge2: new THREE.LineBasicMaterial({ color:0x9aa2ad, clippingPlanes:CL }),
  furn:  new THREE.MeshLambertMaterial({ color:0xc3c9d1, transparent:true, opacity:.55, depthWrite:false, clippingPlanes:CL }),
  door:  new THREE.MeshLambertMaterial({ color:0xd3d8df, transparent:true, opacity:.6, depthWrite:false, clippingPlanes:CL }),
  floor: new THREE.MeshBasicMaterial({ color:0xffffff, polygonOffset:true, polygonOffsetFactor:2, polygonOffsetUnits:2 }),
};
const G = { 1:{}, 2:{} };
for(const f of [1, 2]) for(const k of ['walls', 'furn', 'doors', 'floor', 'cut']){ G[f][k] = new THREE.Group(); scene.add(G[f][k]); }
const markers = new THREE.Group(), helpers = new THREE.Group(), pipes = new THREE.Group(); scene.add(pipes, markers, helpers);

function addWall(f, geo){
  const g = G[f].walls;
  const ghost = new THREE.Mesh(geo, M.ghost); ghost.userData.ghost = 1; ghost.renderOrder = 1;
  const front = new THREE.Mesh(geo, M.front), back = new THREE.Mesh(geo, M.back); front.userData.solid = back.userData.solid = 1;
  g.add(ghost, front, back);
  const p = geo.index ? geo.toNonIndexed().attributes.position : geo.attributes.position;
  const A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3(), n = new THREE.Vector3();
  for(let i = 0; i < p.count; i += 3){
    A.fromBufferAttribute(p, i); B.fromBufferAttribute(p, i + 1); C.fromBufferAttribute(p, i + 2);
    n.crossVectors(B.clone().sub(A), C.clone().sub(A)).normalize();
    TRI[f].push([A.x, A.y, A.z, B.x, B.y, B.z, C.x, C.y, C.z, n.x, n.z]);
  }
}
/* Hrany stěn: vlastní výpočet místo EdgesGeometry – booleovské řezy v modelu nechávají na rovných
   plochách zbytečné švy. Hrana se kreslí jen tam, kde se skutečně láme povrch: body těsně vedle ní
   v rovině plochy už stěnou nejsou. */
function cleanEdges(geo){
  const g = geo.index ? geo.toNonIndexed() : geo, p = g.attributes.position, planes = new Map(), pts = [];
  const V = i => [p.getX(i), p.getY(i), p.getZ(i)];
  for(let i = 0; i < p.count; i += 3){
    const a = V(i), b = V(i + 1), c = V(i + 2);
    const u = b.map((q, k) => q - a[k]), w = c.map((q, k) => q - a[k]);
    const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], l = Math.hypot(...n);
    if(l < 1e-7) continue;
    const m = n.map(q => q / l), d = m[0] * a[0] + m[1] * a[1] + m[2] * a[2];
    const key = m.map(q => Math.round(q * 50)).join() + '|' + Math.round(d * 100);
    if(!planes.has(key)) planes.set(key, { m, t:[] });
    planes.get(key).t.push([a, b, c]);
  }
  for(const { m, t } of planes.values()){
    const k = [0, 1, 2].sort((a, b) => Math.abs(m[b]) - Math.abs(m[a]))[0], i0 = (k + 1) % 3, i1 = (k + 2) % 3;
    const tt = t.map(q => q.map(v => [v[i0], v[i1]]));
    const inside = (x, y) => tt.some(([a, b, c]) => {
      const s = (p1, p2) => (x - p2[0]) * (p1[1] - p2[1]) - (p1[0] - p2[0]) * (y - p2[1]);
      const d1 = s(a, b), d2 = s(b, c), d3 = s(c, a), e = 1e-6;
      return !((d1 < -e || d2 < -e || d3 < -e) && (d1 > e || d2 > e || d3 > e));
    });
    for(const q of t) for(let j = 0; j < 3; j++){
      const A = q[j], B = q[(j + 1) % 3], dx = B[i0] - A[i0], dy = B[i1] - A[i1], len = Math.hypot(dx, dy);
      if(len < .012) continue;
      const nx = -dy / len * .006, ny = dx / len * .006, steps = Math.max(1, Math.min(40, Math.round(len / .15)));
      let from = null;
      for(let s = 0; s <= steps; s++){
        let edge = false;
        if(s < steps){ const f = (s + .5) / steps, x = A[i0] + dx * f, y = A[i1] + dy * f; edge = !(inside(x + nx, y + ny) && inside(x - nx, y - ny)); }
        if(edge && from === null) from = s;
        if(!edge && from !== null){ for(const f of [from / steps, s / steps]) pts.push(A[0] + (B[0] - A[0]) * f, A[1] + (B[1] - A[1]) * f, A[2] + (B[2] - A[2]) * f); from = null; }
      }
    }
  }
  const out = new THREE.BufferGeometry(); out.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  return out;
}
function textSprite(txt, size = .26, color = '#7d8693'){
  const c = document.createElement('canvas'), x = c.getContext('2d'), F = '600 44px Inter,Arial,sans-serif';
  x.font = F; c.width = Math.ceil(x.measureText(txt).width) + 16; c.height = 60;
  x.font = F; x.fillStyle = color; x.textBaseline = 'middle'; x.fillText(txt, 8, 32);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map:t, depthTest:false, transparent:true }));
  s.scale.set(size * c.width / c.height, size, 1); s.renderOrder = 5;
  return s;
}
const lineGeo = pts => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3)); return g; };

function buildModel(root){
  root.updateMatrixWorld(true);
  root.traverse(o => {
    if(!o.isMesh) return;
    const n = o.name, geo = () => { const g = o.geometry.clone(); g.applyMatrix4(o.matrixWorld); return g; };
    if(/^int_1NP_steny|^RD_Obvod_Steny_1NP|^int_1NP_krb_obestavba/.test(n)) addWall(1, geo());
    else if(/^int_2NP_steny|^RD_Obvod_Steny_podkrovi|^RD_Obvod_Komin_Schiedel_Aomitka/.test(n)) addWall(2, geo());
    else if(/^int_([12])NP_dvere|^int_1NP_schodiste_Schodiste|^RD_Obvod_dvere_vstup|^RD_Obvod_Vrata/.test(n)){
      const f = /2NP/.test(n) ? 2 : 1, g = geo();
      G[f].doors.add(new THREE.Mesh(g, M.door), new THREE.LineSegments(new THREE.EdgesGeometry(g, 30), M.edge2));
    }
    else if(/^int_([12])NP_furn/.test(n)){
      const f = /2NP/.test(n) ? 2 : 1, g = geo();
      G[f].furn.add(new THREE.Mesh(g, M.furn), new THREE.LineSegments(new THREE.EdgesGeometry(g, 40), M.edge2));
    }
  });
  for(const f of [1, 2]) G[f].walls.children.filter(m => m.userData.ghost).forEach(m => {
    const l = new THREE.LineSegments(cleanEdges(m.geometry), M.edge); l.renderOrder = 2; G[f].walls.add(l);
  });
  // podlahy místností + názvy
  for(const r of ROOMS){
    let big = r.r[0];
    r.r.forEach(q => {
      const g = new THREE.PlaneGeometry(q[2] - q[0], q[3] - q[1]); g.rotateX(-Math.PI / 2); g.translate((q[0] + q[2]) / 2, r.y - .004, (q[1] + q[3]) / 2);
      G[r.f].floor.add(new THREE.Mesh(g, M.floor));
      if((q[2] - q[0]) * (q[3] - q[1]) > (big[2] - big[0]) * (big[3] - big[1])) big = q;
    });
    if(r.id === 'SCH') continue;
    const s = textSprite(/^\d/.test(r.id) ? r.id + ' ' + r.name.split(' (')[0].split(' / ')[0] : r.name, Math.min(.24, (big[2] - big[0]) / 9));
    s.position.set((big[0] + big[2]) / 2, r.y + .02, (big[1] + big[3]) / 2 + .35); G[r.f].floor.add(s);
  }
}
/* obrys řezu stěn v dané výšce */
function buildCut(){
  for(const f of [1, 2]){
    G[f].cut.clear();
    if(!inView(f) || clip.constant > 6) continue;
    const top = clip.constant - .02;
    if(top < (f === 1 ? -.1 : 2.96) || top > (f === 1 ? 2.94 : 7.8)) continue;
    const pts = [];
    for(const e of faces(f, top)) e.ax === 0 ? pts.push(e.v, top, e.a, e.v, top, e.b) : pts.push(e.a, top, e.v, e.b, top, e.v);
    const l = new THREE.LineSegments(lineGeo(pts), new THREE.LineBasicMaterial({ color:0x15181d })); l.renderOrder = 3; G[f].cut.add(l);
  }
}

/* ============================================================ pohledy */
let cam = null, ctl = null, elev = null;
const size = () => ({ w:stage.clientWidth || 1, h:stage.clientHeight || 1 });
function bboxRoom(r){
  const b = [1e9, 1e9, -1e9, -1e9];
  r.r.forEach(q => { b[0] = Math.min(b[0], q[0]); b[1] = Math.min(b[1], q[1]); b[2] = Math.max(b[2], q[2]); b[3] = Math.max(b[3], q[3]); });
  return b;
}
const WALLN = { S:[0, 1], J:[0, -1], V:[-1, 0], Z:[1, 0] };          // normála stěny dovnitř místnosti
const OUTN = { S:[0, -1], J:[0, 1], V:[1, 0], Z:[-1, 0] };
const fullBox = [-.4, -11.6, 11.6, .8];
function setOrtho(w0, h0){                                            // vejde se w0 × h0 metrů
  const { w, h } = size(), a = w / h, hh = Math.max(h0, w0 / a) / 2;
  cam.left = -hh * a; cam.right = hh * a; cam.top = hh; cam.bottom = -hh; cam.zoom = 1; cam.updateProjectionMatrix();
}
function setupView(){
  const { w, h } = size(); renderer.setSize(w, h);
  const room = roomById(pref.room);
  if(room && pref.floor !== 0) pref.floor = room.f;
  const b = room ? bboxRoom(room) : fullBox.slice();
  if(!room && pref.view !== 'stena') items.forEach(i => { if(inView(i.f) && !hiddenCats.has(kd(i).cat)){ b[0] = Math.min(b[0], i.x - .4); b[1] = Math.min(b[1], i.z - .4); b[2] = Math.max(b[2], i.x + .4); b[3] = Math.max(b[3], i.z + .6); } });
  if(ctl) ctl.dispose();
  elev = null;
  const cx = (b[0] + b[2]) / 2, cz = (b[1] + b[3]) / 2, base = pref.floor === 2 ? 2.95 : 0;
  if(pref.view === '3d'){
    cam = new THREE.PerspectiveCamera(40, w / h, .1, 200);
    const d = Math.max(b[2] - b[0], (b[3] - b[1]) * 1.05, 3) * (w / h < 1 ? 1.2 / Math.sqrt(w / h) : 1) + (pref.floor === 0 ? 6 : 2.6);
    cam.position.set(cx + d * .1, base + d * .98, cz + d * .68);
    ctl = new OrbitControls(cam, cv); ctl.target.set(cx, base + .6, cz); ctl.screenSpacePanning = true; ctl.maxDistance = 45;
    clip.constant = pref.floor === 1 ? 2.66 : 5.56;
  } else if(pref.view === 'plan'){
    if(pref.floor === 0) pref.floor = 1;
    const by = pref.floor === 2 ? 2.95 : 0;
    cam = new THREE.OrthographicCamera(-1, 1, 1, -1, .1, 60); cam.up.set(0, 0, -1); cam.position.set(cx, 30, cz);
    setOrtho(b[2] - b[0] + .9, b[3] - b[1] + .9);
    ctl = new OrbitControls(cam, cv); ctl.enableRotate = false; ctl.target.set(cx, 0, cz); ctl.screenSpacePanning = true;
    ctl.mouseButtons.LEFT = THREE.MOUSE.PAN; ctl.touches.ONE = THREE.TOUCH.PAN; ctl.touches.TWO = THREE.TOUCH.DOLLY_PAN;
    clip.constant = by + 1.0;
  } else {
    const out = !room, n = (out ? OUTN : WALLN)[pref.wall], ax = n[0] ? 0 : 2;
    const f = room ? room.f : pref.floor || 1;
    const y0 = room ? room.y : -.15, y1 = room ? (room.c || 5.55) : 5.9;
    const eb = out ? [-.1, -11, 11.33, 0] : b;
    const lo = ax === 0 ? eb[0] : eb[1], hi = ax === 0 ? eb[2] : eb[3], s = n[0] || n[1];
    const big = room && room.r.slice().sort((p, q) => (q[2] - q[0]) * (q[3] - q[1]) - (p[2] - p[0]) * (p[3] - p[1]))[0];   // kamera stojí v největší části místnosti
    const from = out ? (s > 0 ? hi + 8 : lo - 8) : (s > 0 ? big[ax === 0 ? 2 : 3] - .02 : big[ax === 0 ? 0 : 1] + .02), to = out ? (s > 0 ? hi : lo) : (s > 0 ? lo : hi);
    const mid = ax === 0 ? (eb[1] + eb[3]) / 2 : (eb[0] + eb[2]) / 2, cy = (y0 + y1) / 2;
    cam = new THREE.OrthographicCamera(-1, 1, 1, -1, .001, Math.abs(from - to) + (out ? 3 : .6));
    const P = v => ax === 0 ? new THREE.Vector3(v, cy, mid) : new THREE.Vector3(mid, cy, v);
    cam.position.copy(P(from));
    setOrtho((ax === 0 ? eb[3] - eb[1] : eb[2] - eb[0]) + .7, y1 - y0 + .6);
    ctl = new OrbitControls(cam, cv); ctl.enableRotate = false; ctl.target.copy(P(to)); ctl.screenSpacePanning = true;
    ctl.mouseButtons.LEFT = THREE.MOUSE.PAN; ctl.touches.ONE = THREE.TOUCH.PAN; ctl.touches.TWO = THREE.TOUCH.DOLLY_PAN;
    clip.constant = 50; elev = { n, ax, room:room || VEN, f, out };
  }
  ctl.addEventListener('change', draw); ctl.update();
  buildCut(); syncVis(); drawLines(); draw();
}
function syncVis(){
  const solid = pref.view !== '3d' || pref.solid;
  for(const f of [1, 2]){
    const on = elev ? (elev.out || elev.f === f) : inView(f);
    G[f].walls.visible = G[f].doors.visible = on; G[f].floor.visible = on && !elev; G[f].furn.visible = on && pref.furn; G[f].cut.visible = on && !elev;
    G[f].walls.children.forEach(m => { if(m.userData.ghost) m.visible = !solid; if(m.userData.solid) m.visible = solid; });
  }
}
function shown(it){
  if(hiddenCats.has(kd(it).cat)) return false;
  const r = itemRoom(it);
  if(elev){
    if(elev.room.id !== r.id && !(elev.out && OUT.has(r.id))) return false;
    return !it.n || (it.n[0] === elev.n[0] && it.n[1] === elev.n[1]);
  }
  return inView(it.f) && (!pref.room || r.id === pref.room);
}

/* ============================================================ značky */
const mk = new Map();                                   // key → {s:sprite, p:plate}
const plateGeo = new THREE.BoxGeometry(1, 1, 1);
const plateMat = {}; for(const c in CATS) plateMat[c] = new THREE.MeshBasicMaterial({ color:CATS[c].c });
const posOf = it => new THREE.Vector3(it.x, floorY(it) + it.h, it.z);
function syncMarkers(){
  for(const [k, m] of mk) if(!byKey.has(k)){ markers.remove(m.s, m.p); m.s.material.dispose(); mk.delete(k); }
  for(const it of items){
    let m = mk.get(it.key);
    if(!m){
      m = { s:new THREE.Sprite(new THREE.SpriteMaterial({ depthTest:false, transparent:true })), p:new THREE.Mesh(plateGeo, plateMat.sil) };
      m.s.renderOrder = 20; markers.add(m.p, m.s); mk.set(it.key, m);
    }
    const tex = icon(it.k, it.st).tex;
    if(m.s.material.map !== tex){ m.s.material.map = tex; m.s.material.needsUpdate = true; }
    m.p.material = plateMat[kd(it).cat]; placeMarker(it);
  }
}
function placeMarker(it){
  const m = mk.get(it.key); if(!m) return;
  const p = posOf(it), long = it.k === 'zal' ? (it.w || 1) : it.k === 'strip' ? .6 : .08, th = it.k === 'zal' ? .1 : .02;
  m.p.position.copy(p);
  if(it.n){ m.p.position.x += it.n[0] * th / 2; m.p.position.z += it.n[1] * th / 2; m.p.scale.set(it.n[0] ? th : long, it.k === 'zal' ? .14 : it.k === 'strip' ? .03 : .08, it.n[0] ? long : th); }
  else m.p.scale.set(it.k === 'strip' ? .6 : .1, .03, .1);
  m.pos = p;
}
const tmp = new THREE.Vector3();
let pxMin = 15, pxMax = 30;
function layoutMarkers(){
  const { h } = size();
  const k = pref.size * (pref.sym === 'pict' ? 1.35 : 1);
  pxMin = (elev ? 15 : pref.view === 'plan' ? 13 : 14) * k; pxMax = 30 * k;
  for(const it of items){
    const m = mk.get(it.key); if(!m) continue;
    const vis = shown(it); m.s.visible = m.p.visible = vis; if(!vis) continue;
    const perPx = cam.isPerspectiveCamera ? 2 * Math.tan(cam.fov * Math.PI / 360) * cam.position.distanceTo(m.pos) / h : (cam.top - cam.bottom) / cam.zoom / h;
    let px = Math.min(pxMax, Math.max(pxMin, .17 * k / perPx));
    if(it.k === 'spot' || it.k === 'orient') px *= .82;
    if(it === sel) px *= 1.35; m.px = px;
    const sz = px * perPx; m.s.scale.set(sz, sz, 1); m.s.renderOrder = it === sel ? 40 : 20;
    m.s.position.copy(m.pos);
    if(it.n && !elev){ m.s.position.x += it.n[0] * sz * .5; m.s.position.z += it.n[1] * sz * .5; }
  }
}
const toScreen = v => { const { w, h } = size(); tmp.copy(v).project(cam); return { x:(tmp.x + 1) / 2 * w, y:(1 - tmp.y) / 2 * h, ok:tmp.z < 1 }; };

/* ============================================================ dráty a trubky */
let lines = [];
const lineMat = {};
for(const l in LINES) for(const v of ['', '+', '-']) lineMat[l + v] = new LineMaterial({ color:LINES[l].c, linewidth:LINES[l].w * (v === '+' ? 2 : 1), transparent:true, opacity:v === '-' ? .16 : l === 'podl' ? .55 : .92, depthTest:false, dashed:!!LINES[l].dash, dashSize:.18, gapSize:.1 });
function calcLines(){ lines = buildLines(items, { pos:i => { const p = posOf(i); return [p.x, p.y, p.z]; }, room:itemRoom, cat:i => kd(i).cat, ceilY, ROOMS }); }
/* co z tras je v aktuálním pohledu vidět: seznam kvádrů, null = všechno */
function lineBoxes(){
  const M = .14, r = roomById(pref.room);
  if(elev){
    const s = elev.n[0] || elev.n[1], R = elev.out ? [[-.02, -11.02, 11.25, .02]] : r.r;
    return R.map(q => {
      const b = [q[0] - M, r ? r.y - .3 : -1.5, q[1] - M, q[2] + M, r ? (r.c ? r.y + r.c + .3 : 8) : 8, q[3] + M], a = elev.ax, w = s > 0 ? q[a ? 1 : 0] : q[a ? 3 : 2];
      // jen pás u té stěny, na kterou se díváme (u fasády pás před ní)
      if(elev.out){ const W = s > 0 ? q[a ? 3 : 2] : q[a ? 1 : 0]; b[a] = W - (s > 0 ? .03 : 1.2); b[a + 3] = W + (s > 0 ? 1.2 : .03); }
      else { b[a] = w - (s > 0 ? M : .35); b[a + 3] = w + (s > 0 ? .35 : M); }
      return b;
    });
  }
  if(r) return r.r.map(q => [q[0] - M, r.f === 1 ? -3 : 2.855, q[1] - M, q[2] + M, r.f === 1 ? 2.85 : 9, q[3] + M]);
  return pref.floor === 0 ? null : [pref.floor === 1 ? [-99, -9, -99, 99, 2.85, 99] : [-99, 2.855, -99, 99, 99, 99]];
}
const segsOf = (L, boxes) => {
  const out = [];
  for(let i = 1; i < L.pts.length; i++){ const a = L.pts[i - 1], b = L.pts[i]; if(!boxes) out.push([a, b]); else boxes.forEach(B => { const s = clipSeg(a, b, B); if(s) out.push(s); }); }
  return out;
};
let vseg = [];                                          // viditelné úseky pro klikání: {l, L, a, b}
function drawLines(){
  pipes.children.forEach(o => o.geometry.dispose()); pipes.clear(); vseg = [];
  if(!cam || !lines.length) return;
  const { w, h } = size(), boxes = lineBoxes(), g = {}, hot = sel && lines.some(L => !hiddenLines.has(L.l) && L.keys.includes(sel.key));
  for(const L of lines){
    if(hiddenLines.has(L.l)) continue;
    const id = L.l + (hot ? (L.keys.includes(sel.key) ? '+' : '-') : '');
    segsOf(L, boxes).forEach(([a, b]) => { (g[id] = g[id] || []).push(...a, ...b); vseg.push({ L, a, b }); });
  }
  for(const id in g){
    const geo = new LineSegmentsGeometry(); geo.setPositions(g[id]);
    const m = lineMat[id]; m.resolution.set(w, h);
    const o = new LineSegments2(geo, m); if(m.dashed) o.computeLineDistances();
    o.frustumCulled = false; o.renderOrder = id.endsWith('+') ? 12 : 10; pipes.add(o);
  }
}
function pickLine(p){
  let best = null; const V = new THREE.Vector3();
  for(const s of vseg){
    const a = toScreen(V.set(...s.a)), b = toScreen(V.set(...s.b)); if(!a.ok || !b.ok) continue;
    const dx = b.x - a.x, dy = b.y - a.y, k = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
    const d = Math.hypot(a.x + dx * k - p.x, a.y + dy * k - p.y);
    if(d < 8 && (!best || d < best.d)) best = { d, L:s.L };
  }
  return best && best.L;
}
function lineText(L){
  const n = [...new Set(L.keys.map(k => byKey.get(k)).filter(Boolean).map(i => title(i)))];
  return LINES[L.l].n + (n.length ? ': ' + n.slice(0, 4).join(', ') + (n.length > 4 ? ` a další (${n.length - 4})` : '') : '');
}

/* ============================================================ kóty v modelu */
const dimMat = new THREE.LineBasicMaterial({ color:0x111111, depthTest:false }), linkMat = new THREE.LineBasicMaterial({ color:0xe8890c, depthTest:false });
let labels = [];                                        // {pos, html, cls}
function buildHelpers(){
  helpers.children.forEach(c => c.geometry.dispose()); helpers.clear(); labels = [];
  const seg = (a, b, mat = dimMat) => { const l = new THREE.LineSegments(lineGeo([a.x, a.y, a.z, b.x, b.y, b.z]), mat); l.renderOrder = 30; helpers.add(l); };
  if(sel && shown(sel)){
    const it = sel, d = dims(it), p = posOf(it), off = it.n ? .02 : 0, q = p.clone();
    if(it.n){ q.x += it.n[0] * off; q.z += it.n[1] * off; }
    const lab = (a, t) => labels.push({ pos:q.clone().lerp(a, .5), html:t, cls:'dim' });
    const at = (ax, v) => { const e = q.clone(); if(ax === 0) e.x = v; else e.z = v; return e; };
    if(d.l) for(const e of [d.l, d.r]) if(e.d > .02){ const a = at(d.ax === 0 ? 2 : 0, e.at); seg(q, a); lab(a, fm(e.d)); }
    if(d.x){ const a = at(0, d.x.at); seg(q, a); lab(a, fm(d.x.d)); }
    if(d.z){ const a = at(2, d.z.at); seg(q, a); lab(a, fm(d.z.d)); }
    if(pref.view !== 'plan'){ const a = q.clone(); a.y = floorY(it); seg(q, a); lab(a, '↕ ' + fm(it.h)); }
    else labels.push({ pos:q.clone(), html:(it.m === 'ceil' ? 'strop ' : 'výška ') + fm(it.h), cls:'dim hh' });
    const rel = isSwitch(it) ? (it.ctl || []).map(k => byKey.get(k)).filter(Boolean) : items.filter(s => (s.ctl || []).includes(it.key));
    rel.filter(shown).forEach(o => seg(p, posOf(o), linkMat));
  }
  if((pref.koty || pref.names) && (elev || pref.room)) for(const it of items) if(it !== sel && shown(it)){
    const d = dims(it), near = d.l && (d.l.d <= d.r.d ? '⇤' + fm(d.l.d) : fm(d.r.d) + '⇥');
    labels.push({ pos:posOf(it), it, html:[pref.names && esc(title(it)), pref.koty && (near ? near + ' ' : d.x && d.z ? `${fm(d.x.d)}×${fm(d.z.d)} ` : '') + '↕' + fm(it.h)].filter(Boolean).join('<br>'), cls:'chip' });
  }
  overlay.innerHTML = labels.map(l => `<span class="el-lab ${l.cls}">${l.html}</span>`).join('');
}
function layoutLabels(){
  labels.forEach((l, i) => {
    const el = overlay.children[i], s = toScreen(l.pos); let dy = 0;
    if(l.cls === 'chip') dy = (mk.get(l.it.key)?.px || 16) / 2 + (pref.koty && pref.names ? 14 : 8); else if(l.cls === 'dim hh') dy = -26;
    el.style.transform = `translate(-50%,-50%) translate(${s.x}px,${s.y + dy}px)`; el.style.display = s.ok ? '' : 'none';
  });
}
let dirty = false;
function draw(){ if(dirty) return; dirty = true; requestAnimationFrame(() => { dirty = false; if(!cam) return; layoutMarkers(); renderer.render(scene, cam); layoutLabels(); }); }

/* ============================================================ výběr a tažení */
const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
const evPt = e => { const r = cv.getBoundingClientRect(); return { x:e.clientX - r.left, y:e.clientY - r.top }; };
function setRay(p){ const { w, h } = size(); ndc.set(p.x / w * 2 - 1, 1 - p.y / h * 2); ray.setFromCamera(ndc, cam); return ray.ray; }
function pick(p, touch){
  let best = null;
  for(const it of items){
    const m = mk.get(it.key); if(!m || !m.s.visible) continue;
    const s = toScreen(m.s.position); if(!s.ok) continue;
    const d = Math.hypot(s.x - p.x, s.y - p.y), lim = Math.max(m.px / 2 + 2, touch ? 20 : 9);
    if(d <= lim){ const q = d - (it === sel ? 4 : 0); if(!best || q < best.q) best = { q, it }; }
  }
  return best && best.it;
}
const hitPlane = (r, ax, v) => { const o = 'xyz'[ax], d = r.direction[o]; if(Math.abs(d) < 1e-6) return null; const t = (v - r.origin[o]) / d; return t > 0 ? r.at(t, new THREE.Vector3()) : null; };
const step5 = v => Math.round(v * 20) / 20;

function wallPose(f, fc, t, h){                          // zaokrouhlí na 5 cm od bližšího rohu / hrany
  const it = { f, m:'wall', n:faceN(fc), h, x:fc.ax === 0 ? fc.v : t, z:fc.ax === 0 ? t : fc.v };
  const r = wallRefs(it);
  if(r){
    const lo = t - r.lo.v, hi = r.hi.v - t;
    let q = lo <= hi ? r.lo.v + step5(lo) : r.hi.v - step5(hi);
    q = Math.min(Math.max(q, r.lo.v + .04), r.hi.v - .04);
    if(fc.ax === 0) it.z = r3(q); else it.x = r3(q);
  }
  return { n:it.n, m:'wall', x:r3(it.x), z:r3(it.z), h };
}
const clampH = (f, x, z, n, h) => {
  const px = x + (n ? n[0] * .15 : 0), pz = z + (n ? n[1] * .15 : 0), r = roomAt(f, px, pz), y0 = r ? r.y : -.15;
  const top = r && r.id !== 'TER' ? ceilY(f, px, pz) - y0 : 6;
  return Math.max(.05, Math.min(h, top - .05));
};
/* nová poloha prvku podle kurzoru */
function poseFrom(it, p){
  const r = setRay(p), y0 = floorY(it), m = it.m;
  if(m === 'wall'){
    if(!elev && it.k !== 'zal'){                         // půdorys i 3D: výška zůstává, mění se jen místo
      const q = hitPlane(r, 1, pref.view === 'plan' ? y0 : y0 + it.h); if(!q) return null;
      if(it.n){                                          // drobná nepřesnost u stěny nesmí prvek přehodit na její druhou stranu
        const ax = it.n[0] ? 0 : 2, sg = it.n[0] || it.n[1], v = ax === 0 ? it.x : it.z, t = ax === 0 ? q.z : q.x, d = ((ax === 0 ? q.x : q.z) - v) * sg;
        const own = d > -.6 && d < .35 && faces(it.f, y0 + it.h).find(fc => fc.ax === ax && fc.s === sg && Math.abs(fc.v - v) < .03 && t >= fc.a && t <= fc.b);
        if(own) return wallPose(it.f, own, t, it.h);
      }
      const s = snapWall(it.f, q.x, q.z, y0 + it.h, 3); return s && wallPose(it.f, s.fc, s.t, it.h);
    }
    const tryPlane = (n, x, z) => {                      // pohyb v rovině stěny
      const ax = n[0] ? 0 : 2, v = ax === 0 ? x : z, q = hitPlane(r, ax, v); if(!q) return null;
      const h = clampH(it.f, ax === 0 ? v : q.x, ax === 0 ? q.z : v, n, step5(q.y - y0)), t = ax === 0 ? q.z : q.x;
      const fc = faces(it.f, y0 + h).find(f => f.ax === ax && Math.abs(f.v - v) < .03 && f.s === (n[0] || n[1]) && t >= f.a - .05 && t <= f.b + .05);
      return fc && Math.abs(q.y - y0 - h) < .4 ? wallPose(it.f, fc, t, h) : null;
    };
    if(it.k === 'zal' && it.n){                          // stínění jezdí jen po své fasádě
      const ax = it.n[0] ? 0 : 2, q = elev ? hitPlane(r, ax, ax === 0 ? it.x : it.z) : hitPlane(r, 1, y0 + it.h); if(!q) return null;
      return { h:elev ? Math.max(.2, step5(q.y - y0)) : it.h, ...(ax === 0 ? { z:step5(q.z) } : { x:step5(q.x) }) };
    }
    return it.n ? tryPlane(it.n, it.x, it.z) : null;
  }
  // strop / volně
  let x, z, h = it.h;
  if(elev){
    const q = hitPlane(r, elev.ax, elev.ax === 0 ? it.x : it.z); if(!q) return null;
    x = elev.ax === 0 ? it.x : q.x; z = elev.ax === 0 ? q.z : it.z; if(m === 'free') h = Math.max(-2.5, step5(q.y - y0));
  } else {
    const q = hitPlane(r, 1, pref.view === 'plan' ? y0 : y0 + it.h); if(!q) return null; x = q.x; z = q.z;
  }
  x = Math.min(14, Math.max(-3, x)); z = Math.min(8, Math.max(-16, z));
  const o = { ...it, n:null, x, z }, c = ceilRefs(o);
  if(c.x) x = c.x.v + step5(c.x.d); if(c.z) z = c.z.v + step5(c.z.d);
  if(m === 'ceil'){ const rm = roomAt(it.f, x, z); if(rm) h = r3(ceilY(it.f, x, z) - rm.y); }
  return { x:r3(x), z:r3(z), h:r3(h), n:null };
}

let drag = null;
const pts = new Set();
stage.addEventListener('pointerdown', e => {
  if(e.target !== cv) return;
  pts.add(e.pointerId);
  const p = evPt(e), touch = e.pointerType === 'touch';
  if(pts.size > 1){ if(drag && drag.it) endDrag(true); drag = null; return; }
  if(e.button) return;
  const it = pick(p, touch);
  drag = { p, it:null, hit:it, moved:false, id:e.pointerId };
  if(adding || linking) return;
  if(it && !READONLY && it.st !== 'ok' && (!touch || it === sel)){
    drag.it = it; drag.prev = poseKeys(it); e.stopPropagation(); cv.setPointerCapture(e.pointerId);
  }
}, true);
const poseKeys = it => ({ x:it.x, z:it.z, h:it.h, n:it.n ? it.n.slice() : null, m:it.m, f:it.f });
stage.addEventListener('pointermove', e => {
  const p = evPt(e);
  if(!drag){ if(e.pointerType !== 'touch' && e.target === cv){ const h = pick(p); cv.style.cursor = adding ? 'crosshair' : h ? 'pointer' : ''; const L = !h && pickLine(p); cv.title = h ? `${codes.get(h.key) || ''} ${h.name || kd(h).n}` : L ? lineText(L) : ''; } return; }
  if(!drag.moved && Math.hypot(p.x - drag.p.x, p.y - drag.p.y) < 5) return;
  if(!drag.moved){ drag.moved = true; if(drag.it) select(drag.it, false); }
  if(!drag.it) return;
  const np = poseFrom(drag.it, p); if(!np) return;
  Object.assign(drag.it, np); placeMarker(drag.it); calcLines(); drawLines(); buildHelpers(); liveDims(); draw();
});
function endDrag(cancel){
  const { it, prev, moved } = drag;
  if(!moved) return;
  if(cancel){ Object.assign(it, prev); placeMarker(it); calcLines(); drawLines(); buildHelpers(); draw(); return; }
  if(JSON.stringify(prev) !== JSON.stringify(poseKeys(it))) save(it, poseKeys(it), prev);
  refresh();
}
addEventListener('pointerup', e => {
  pts.delete(e.pointerId);
  if(!drag || drag.id !== e.pointerId) return;
  const d = drag;
  if(d.it) endDrag(false);
  drag = null;
  if(d.moved) return;
  if(adding) return placeNew(d.p);
  if(linking && sel){
    if(d.hit && d.hit !== sel && isLight(d.hit)){ const c = new Set(sel.ctl || []); c.has(d.hit.key) ? c.delete(d.hit.key) : c.add(d.hit.key); patch(sel, { ctl:[...c] }); }
    return;
  }
  if(d.hit && d.hit.st === 'ok' && d.hit !== sel && !READONLY) toast('Prvek je potvrzený, proto nejde posouvat. Odemkneš ho změnou stavu.');
  if(!d.hit){ const L = pickLine(d.p); if(L) return toast(lineText(L)); }
  select(d.hit || null);
});
addEventListener('pointercancel', e => { pts.delete(e.pointerId); if(drag && drag.it) endDrag(true); drag = null; });
addEventListener('keydown', e => {
  if(/INPUT|TEXTAREA|SELECT/.test(e.target.tagName) || e.target.isContentEditable) return;
  if(e.key === 'Escape'){ if(adding) setAdding(null); else if(linking) setLinking(false); else select(null); }
  if(READONLY) return;
  if((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey){ e.preventDefault(); doUndo(); }
  if(e.key === 'Delete' && sel) removeItem(sel);
});

/* ============================================================ ukládání */
const clean = it => { const { id, fresh, ...d } = it; return d; };
const fail = e => { console.error(e); toast('Uložení se nepovedlo – zkontroluj připojení.'); };
function save(it, p, prev, log = true){
  if(log){ undo.push({ t:'upd', key:it.key, prev }); if(undo.length > 60) undo.shift(); }
  Object.assign(it, p);
  store.update(it.id, { ...p, by:myName(), ets:Date.now() }).catch(fail);
  $('undo').disabled = !undo.length;
}
function patch(it, p){
  const prev = {}; for(const k in p) prev[k] = it[k] === undefined ? null : it[k];
  save(it, p, prev); refresh();
}
function addItem(it, log = true){ if(log) undo.push({ t:'add', key:it.key }); store.add(clean(it)).catch(fail); $('undo').disabled = false; }
function removeItem(it, log = true){
  if(log) undo.push({ t:'del', data:clean(it) });
  if(sel === it) select(null);
  store.remove(it.id).catch(fail); $('undo').disabled = false;
  if(log) toast(`Smazáno: ${it.name || kd(it).n}.`, 'Vrátit', doUndo);
}
function doUndo(){
  const u = undo.pop(); $('undo').disabled = !undo.length; if(!u) return;
  const it = byKey.get(u.key);
  if(u.t === 'upd' && it){ save(it, u.prev, null, false); refresh(); }
  if(u.t === 'add' && it) removeItem(it, false);
  if(u.t === 'del') addItem(u.data, false);
}
let pendingSel = null;
function placeNew(p){
  const K = KINDS[adding], f = pref.floor || (elev ? elev.f : 1);
  const it = { key:'u-' + uid(), k:adding, f, st:'navrh', name:'', note:'', src:'web', ctl:[], m:K.m, x:0, z:0, h:K.h || 2.6, n:null, by:myName(), fresh:true };
  if(K.w) it.w = K.w;
  if(elev){ it.n = K.m === 'wall' ? elev.n.slice() : null; const b = elev.out ? [0, -11, 11.23, 0] : bboxRoom(elev.room); it.x = (b[0] + b[2]) / 2; it.z = (b[1] + b[3]) / 2; }
  let np = null;
  if(elev && K.m === 'wall'){                              // první plocha stěny za kurzorem
    const r = setRay(p), y0 = elev.room.y, q0 = hitPlane(r, elev.ax, 0) || r.origin, h = clampH(f, it.x, it.z, elev.n, step5(q0.y - y0)), t = elev.ax === 0 ? r.origin.z : r.origin.x, s = elev.n[0] || elev.n[1], o = elev.ax === 0 ? r.origin.x : r.origin.z;
    const c = faces(f, y0 + h).filter(fc => fc.ax === elev.ax && fc.s === s && t >= fc.a && t <= fc.b && (o - fc.v) * s > 0).sort((a, b) => (b.v - a.v) * s)[0];
    if(c) np = wallPose(f, c, t, h);
  } else if(adding === 'zal'){
    const y0 = f === 2 ? 2.95 : 0, q = hitPlane(setRay(p), 1, pref.view === 'plan' ? y0 : y0 + it.h), s = q && snapWall(f, q.x, q.z, y0 + (f === 2 ? 1 : it.h), 3); np = s && wallPose(f, s.fc, s.t, it.h);
  } else np = poseFrom(it, p);
  if(!np) return toast(K.m === 'wall' ? 'Klikni na stěnu (nebo blízko ní v půdorysu).' : 'Klikni do místnosti.');
  Object.assign(it, np);
  if(it.m === 'wall') it.h = clampH(f, it.x, it.z, it.n, it.h);
  pendingSel = it.key; setAdding(null); addItem(it);
}

/* ============================================================ panel */
function makeCodes(){
  codes = new Map(); const by = {};
  items.forEach(it => { const r = itemRoom(it).id; (by[r] = by[r] || []).push(it); });
  for(const r in by) by[r].sort((a, b) => ORDER.indexOf(a.k) - ORDER.indexOf(b.k) || a.z - b.z || a.x - b.x || (a.key < b.key ? -1 : 1))
    .forEach((it, i) => codes.set(it.key, `${r}/${i + 1}`));
}
const title = it => it.name || kd(it).n;
function select(it, focusPanel = true){
  if(linking && it !== sel) setLinking(false);
  sel = it; drawLines(); buildHelpers(); renderPanel(); draw();
  if(it && focusPanel && innerWidth < 900) $('panel').scrollTop = 0;
}
function refresh(){ makeCodes(); syncMarkers(); calcLines(); drawLines(); buildHelpers(); renderPanel(); renderChips(); draw(); }
function liveDims(){ const el = $('pDims'); if(el && sel) el.textContent = dimText(sel); }

function renderPanel(){
  const el = $('detail'), it = sel;
  if(!it){ el.innerHTML = `<p class="el-hint">${READONLY ? 'Klikni na prvek a uvidíš jeho kóty a co ovládá.' : 'Klikni na prvek v modelu nebo v seznamu. Pak ho můžeš přetáhnout myší (na mobilu nejdřív ťukni, potom táhni).'}</p>`; renderList(); return; }
  const r = itemRoom(it), d = dims(it), K = kd(it), dis = READONLY || it.st === 'ok' ? 'disabled' : '', ro = READONLY ? 'disabled' : '';
  const num = (id, lab, v) => `<label>${lab}<span class="el-num"><input id="${id}" inputmode="decimal" value="${fm(v)}" ${dis}><i>m</i></span></label>`;
  const rel = isSwitch(it) ? (it.ctl || []).map(k => byKey.get(k)).filter(Boolean) : items.filter(s => (s.ctl || []).includes(it.key));
  el.innerHTML = `<div class="el-dh">${icoImg(it.k, it.st)}<div><b>${esc(title(it))}</b><small>${codes.get(it.key)} · ${esc(roomLabel(r))}${it.n ? ' · ' + wallName(it.n, r) : ''}</small></div><button class="el-x" id="pClose" aria-label="Zavřít">✕</button></div>
    <p class="el-dims" id="pDims">${dimText(it)}</p>
    <div class="el-nums">${d.l ? num('nL', refTxt(d.l, 'vlevo'), d.l.d) + num('nR', refTxt(d.r, 'vpravo'), d.r.d) : ''}${d.x ? num('nX', `od ${d.x.n} stěny`, d.x.d) : ''}${d.z ? num('nZ', `od ${d.z.n} stěny`, d.z.d) : ''}${it.m === 'ceil' ? '' : num('nH', hTxt(it), it.h)}${it.k === 'zal' ? num('nW', 'šířka', it.w || 1) : ''}</div>
    ${it.note ? `<p class="el-note">${esc(it.note)}</p>` : ''}
    <div class="el-st" role="group" aria-label="Stav">${Object.keys(ST).map(s => `<button data-st="${s}" class="${it.st === s ? 'on' : ''}" ${ro}>${s === 'ok' ? '✓ ' : ''}${ST[s]}</button>`).join('')}</div>
    ${isSwitch(it) || isLight(it) ? `<div class="el-rel"><b>${isSwitch(it) ? 'Ovládá' : 'Ovládá se z'}:</b> ${rel.length ? rel.map(o => `<button class="el-tag" data-go="${esc(o.key)}">${icoImg(o.k, o.st)}${esc(title(o))}</button>`).join('') : '<i>zatím nic</i>'}${isSwitch(it) && !READONLY ? `<button class="el-tag act ${linking ? 'on' : ''}" id="pLink">${linking ? '✓ Hotovo' : '＋ upravit'}</button>` : ''}</div>` : ''}
    ${READONLY ? '' : `<details class="el-more" ${renderPanel.open ? 'open' : ''}><summary>Název, druh a poznámka</summary>
      <label>Název<input id="pName" value="${esc(it.name || '')}" placeholder="${esc(K.n)}"></label>
      <label>Druh<select id="pKind">${ORDER.map(k => `<option value="${k}" ${k === it.k ? 'selected' : ''}>${KINDS[k].n}</option>`).join('')}</select></label>
      <label>Poznámka<textarea id="pNote" rows="2">${esc(it.note || '')}</textarea></label></details>`}
    <div class="el-acts">${it.n ? '<button class="btn" id="pWall">▤ Pohled na stěnu</button>' : ''}${READONLY ? '' : '<button class="btn" id="pDup">⧉ Kopie</button><button class="btn el-del" id="pDel">🗑 Smazat</button>'}</div>`;
  const on = (id, ev, f) => { const x = $(id); if(x) x.addEventListener(ev, f); };
  const val = (id, neg) => { const v = parseFloat($(id).value.replace(',', '.').replace('−', '-')); return isFinite(v) && (neg || v >= 0) ? v : null; };
  on('pClose', 'click', () => select(null));
  const along = (t) => patch(it, d.ax === 0 ? { z:r3(t) } : { x:r3(t) });
  const lim = v => v !== null && v <= d.l.d + d.r.d;
  on('nL', 'change', () => { const v = val('nL'); if(lim(v)) along(d.l.at + d.right * v); else renderPanel(); });
  on('nR', 'change', () => { const v = val('nR'); if(lim(v)) along(d.r.at - d.right * v); else renderPanel(); });
  on('nX', 'change', () => { const v = val('nX'); if(v !== null) patch(it, { x:r3(d.x.at + (d.x.n === 'západní' ? v : -v)) }); });
  on('nZ', 'change', () => { const v = val('nZ'); if(v !== null) patch(it, { z:r3(d.z.at + (d.z.n === 'severní' ? v : -v)) }); });
  on('nH', 'change', () => { const v = val('nH', it.m === 'free'); if(v !== null) patch(it, { h:r3(it.m === 'free' ? Math.max(-3, Math.min(8, v)) : it.k === 'zal' ? v : clampH(it.f, it.x, it.z, it.n, v)) }); });
  on('nW', 'change', () => { const v = val('nW'); if(v) patch(it, { w:Math.min(v, 6) }); });
  el.querySelectorAll('[data-st]').forEach(b => b.onclick = () => patch(it, { st:b.dataset.st }));
  el.querySelectorAll('[data-go]').forEach(b => b.onclick = () => goTo(byKey.get(b.dataset.go)));
  on('pLink', 'click', () => setLinking(!linking));
  on('pName', 'change', () => patch(it, { name:$('pName').value.trim().slice(0, 80) }));
  on('pNote', 'change', () => patch(it, { note:$('pNote').value.trim().slice(0, 500) }));
  on('pKind', 'change', () => {
    const k = $('pKind').value, m = KINDS[k].m, p = { k };
    if(KINDS[k].w && !it.w) p.w = KINDS[k].w;
    if(m === 'ceil' && it.m !== 'ceil'){ p.m = 'ceil'; if(it.n){ p.x = r3(it.x + it.n[0] * .5); p.z = r3(it.z + it.n[1] * .5); } p.n = null; p.h = r3(ceilY(it.f, p.x ?? it.x, p.z ?? it.z) - floorY(it)); }
    if(m === 'free' && it.m !== 'free'){ p.m = 'free'; p.n = null; }
    if(m === 'ceil' && it.m === 'free') p.n = null;
    if(m === 'wall' && it.m !== 'wall'){ const s = snapWall(it.f, it.x, it.z, floorY(it) + KINDS[k].h, 6); if(s) Object.assign(p, wallPose(it.f, s.fc, s.t, KINDS[k].h)); }
    patch(it, p);
  });
  const det = el.querySelector('.el-more'); if(det) det.ontoggle = () => { renderPanel.open = det.open; };
  on('pWall', 'click', () => lookAtWall(it));
  on('pDup', 'click', () => {
    const c = { ...clean(it), key:'u-' + uid(), st:'navrh', src:'web', ctl:(it.ctl || []).slice(), by:myName() };
    delete c.ts; if(it.n){ const s = d.r && d.r.d < .15 ? -1 : 1, v = s * (d.right || 1) * .1; if(it.n[0]) c.z = r3(c.z + v); else c.x = r3(c.x + v); } else c.x = r3(c.x + .3);
    pendingSel = c.key; addItem(c);
  });
  on('pDel', 'click', () => removeItem(it));
  renderList();
}
function goTo(it){
  if(!it) return;
  hiddenCats.delete(kd(it).cat);
  if(!shown(it)){
    pref.floor = pref.floor === 0 && pref.view === '3d' ? 0 : it.f; if(pref.room || elev) pref.room = itemRoom(it).id === 'VEN' ? '' : itemRoom(it).id;
    if(elev && it.n) return lookAtWall(it);
    applyPref();
  }
  sel = it; renderChips(); select(it);
}
function lookAtWall(it){
  const r = itemRoom(it); pref.view = 'stena'; pref.room = r === VEN ? '' : r.id; pref.floor = it.f;
  const T = r === VEN ? OUTN : WALLN; pref.wall = Object.keys(T).find(k => T[k][0] === it.n[0] && T[k][1] === it.n[1]) || 'S';
  sel = it; applyPref(); select(it);
}
function setLinking(v){ linking = v; $('mode').hidden = !v && !adding; if(v) $('modeT').textContent = 'Klikej na světla nebo žaluzie, které má prvek ovládat.'; renderPanel(); }
function setAdding(k){
  adding = k; $('mode').hidden = !k && !linking; cv.style.cursor = k ? 'crosshair' : '';
  if(k) $('modeT').textContent = `${KINDS[k].n}: klikni na místo ${KINDS[k].m === 'wall' ? 'na stěně' : 'v místnosti'}.`;
}
$('modeX').onclick = () => { if(adding) setAdding(null); if(linking) setLinking(false); };

/* seznam a kontrola */
function problems(){
  const P = [], ctl = new Set(items.flatMap(s => (s.ctl || [])));
  for(const it of items){
    if(kd(it).cat === 'svetla' && it.k !== 'orient' && !ctl.has(it.key)) P.push([it, 'světlo nemá vypínač']);
    if(it.k === 'zal' && !ctl.has(it.key)) P.push([it, 'žaluzie nemá ovladač']);
    if((it.k === 'sw' || it.k === 'sw2' || it.k === 'zalsw') && !(it.ctl || []).some(k => byKey.has(k))) P.push([it, 'nic neovládá']);
    if(it.k === 'sw2' && (it.ctl || []).length && !items.some(o => o !== it && o.k === 'sw2' && (o.ctl || []).some(k => it.ctl.includes(k)))) P.push([it, 'střídavý přepínač nemá druhý do páru']);
  }
  return P;
}
let listMode = 'seznam';
function renderList(){
  const q = fold($('q').value), el = $('list');
  document.querySelectorAll('[data-list]').forEach(b => b.classList.toggle('on', b.dataset.list === listMode));
  const pr = problems(); $('prN').textContent = pr.length;
  const row = (it, extra) => `<button class="el-row ${it === sel ? 'on' : ''}" data-go="${esc(it.key)}">${icoImg(it.k, it.st)}<span><b>${esc(title(it))}</b><small>${extra || dimText(it)}</small></span><i>${codes.get(it.key) || ''}</i></button>`;
  if(listMode === 'kontrola'){
    const groups = {}; pr.forEach(([it, t]) => { (groups[t] = groups[t] || []).push(it); });
    el.innerHTML = pr.length ? Object.entries(groups).map(([t, l]) => `<h4>${t} <small>${l.length}</small></h4>` + l.map(it => row(it, esc(roomLabel(itemRoom(it))))).join('')).join('') : '<p class="el-hint">Všechna světla mají vypínač a vypínače něco ovládají.</p>';
  } else {
    const L = items.filter(it => !hiddenCats.has(kd(it).cat) && (pref.room ? itemRoom(it).id === pref.room : pref.floor === 0 || it.f === pref.floor)
      && (!q || fold([title(it), kd(it).n, it.note, ST[it.st], codes.get(it.key)].join(' ')).includes(q)));
    el.innerHTML = [...ROOMS, VEN].map(r => {
      const l = L.filter(it => itemRoom(it).id === r.id).sort((a, b) => +codes.get(a.key).split('/')[1] - +codes.get(b.key).split('/')[1]);
      return l.length ? `<h4>${esc(roomLabel(r))} <small>${l.length}</small></h4>` + l.map(it => row(it)).join('') : '';
    }).join('') || '<p class="el-hint">Nic neodpovídá filtru.</p>';
  }
  el.querySelectorAll('[data-go]').forEach(b => b.onclick = () => goTo(byKey.get(b.dataset.go)));
}
function renderChips(){
  const same = (S, L) => S.size === L.length && L.every(k => S.has(k));
  $('presets').innerHTML = Object.keys(PRESETS).map(k => { const o = offOf(k); return `<button data-p="${k}" class="${same(hiddenCats, o.off) && same(hiddenLines, o.offL) ? 'on' : ''}">${PRESETS[k][0]}</button>`; }).join('');
  $('presets').querySelectorAll('button').forEach(b => b.onclick = () => {
    const o = offOf(b.dataset.p); hiddenCats.clear(); hiddenLines.clear(); o.off.forEach(c => hiddenCats.add(c)); o.offL.forEach(l => hiddenLines.add(l)); chipsChanged();
  });
  $('chips').innerHTML = Object.entries(CATS).map(([k, c]) => `<button class="el-chip ${hiddenCats.has(k) ? 'off' : ''}" data-c="${k}" aria-pressed="${!hiddenCats.has(k)}" style="--c:${c.c}"><i></i>${c.n} <b>${items.filter(it => kd(it).cat === k && (pref.floor === 0 || it.f === pref.floor)).length}</b></button>`).join('');
  $('lchips').innerHTML = Object.entries(LINES).map(([k, l]) => `<button class="el-chip ln ${hiddenLines.has(k) ? 'off' : ''}" data-l="${k}" aria-pressed="${!hiddenLines.has(k)}" style="--c:${l.c}"><i class="${l.dash ? 'dash' : ''}"></i>${l.n}</button>`).join('');
  $('chips').querySelectorAll('button').forEach(b => b.onclick = () => { const k = b.dataset.c; hiddenCats.has(k) ? hiddenCats.delete(k) : hiddenCats.add(k); chipsChanged(); });
  $('lchips').querySelectorAll('button').forEach(b => b.onclick = () => { const k = b.dataset.l; hiddenLines.has(k) ? hiddenLines.delete(k) : hiddenLines.add(k); chipsChanged(); });
  const n = s => items.filter(i => i.st === s).length;
  $('sum').innerHTML = `<span><b>${n('ok')}</b> potvrzeno</span><span><b>${n('pred')}</b> předrozhodnuto</span><span><b>${n('navrh')}</b> návrhů</span>`;
}
function chipsChanged(){ if(sel && !shown(sel)) sel = null; savePref(); refresh(); }
$('q').addEventListener('input', renderList);
document.querySelectorAll('[data-list]').forEach(b => b.onclick = () => { listMode = b.dataset.list; renderList(); });

/* ============================================================ ovládání pohledu */
function applyPref(){
  if(pref.view === 'stena' && pref.floor === 0) pref.floor = 1;
  setupView(); syncBar(); savePref(); buildHelpers(); renderChips(); renderPanel(); draw();
}
function syncBar(){
  document.querySelectorAll('[data-view]').forEach(b => b.classList.toggle('on', b.dataset.view === pref.view));
  document.querySelectorAll('[data-floor]').forEach(b => { b.classList.toggle('on', +b.dataset.floor === pref.floor); if(b.dataset.floor === '0') b.hidden = pref.view !== '3d'; });
  $('walls').hidden = pref.view !== 'stena';
  document.querySelectorAll('[data-wall]').forEach(b => { b.classList.toggle('on', b.dataset.wall === pref.wall); });
  $('room').innerHTML = `<option value="">${pref.view === 'stena' ? 'Venku – fasáda' : 'Celé patro'}</option>` + [1, 2].map(f => `<optgroup label="${f === 1 ? '1. NP' : 'Podkroví'}">${ROOMS.filter(r => r.f === f && r.id !== 'SCH').map(r => `<option value="${r.id}">${esc(roomLabel(r))}</option>`).join('')}</optgroup>`).join('');
  $('room').value = pref.room;
  $('tSolid').checked = pref.solid; $('tSolidL').hidden = pref.view !== '3d'; $('tFurn').checked = pref.furn; $('tKoty').checked = pref.koty; $('tNames').checked = pref.names; $('size').value = Math.round(pref.size * 100);
  document.querySelectorAll('[data-sym]').forEach(b => b.classList.toggle('on', b.dataset.sym === pref.sym));
}
document.querySelectorAll('[data-view]').forEach(b => b.onclick = () => {
  if(b.dataset.view === 'stena' && sel && sel.n) return lookAtWall(sel);
  pref.view = b.dataset.view; if(pref.view === 'stena' && !pref.room && pref.floor) pref.room = pref.floor === 1 ? '104' : '207'; applyPref();
});
document.querySelectorAll('[data-floor]').forEach(b => b.onclick = () => { pref.floor = +b.dataset.floor; const r = roomById(pref.room); if(r && r.f !== pref.floor) pref.room = ''; if(sel && !inView(sel.f)) sel = null; applyPref(); });
document.querySelectorAll('[data-wall]').forEach(b => b.onclick = () => { pref.wall = b.dataset.wall; if(sel) sel = null; applyPref(); });
$('room').onchange = () => { pref.room = $('room').value; if(sel && itemRoom(sel).id !== pref.room && pref.room) sel = null; applyPref(); };
$('tSolid').onchange = e => { pref.solid = e.target.checked; savePref(); syncVis(); draw(); };
$('tFurn').onchange = e => { pref.furn = e.target.checked; savePref(); syncVis(); draw(); };
$('tKoty').onchange = e => { pref.koty = e.target.checked; savePref(); if(pref.koty && !elev && !pref.room) toast('Kóty všech prvků se ukážou, když vybereš místnost nebo pohled na stěnu.'); buildHelpers(); draw(); };
$('tNames').onchange = e => { pref.names = e.target.checked; savePref(); if(pref.names && !elev && !pref.room) toast('Názvy se ukážou, když vybereš místnost nebo pohled na stěnu.'); buildHelpers(); draw(); };
document.querySelectorAll('[data-sym]').forEach(b => b.onclick = () => { pref.sym = b.dataset.sym; savePref(); syncBar(); renderPalette(); refresh(); });
$('layers').open = !!pref.layers; $('layers').ontoggle = () => { pref.layers = $('layers').open; savePref(); };
$('size').oninput = e => { pref.size = e.target.value / 100; savePref(); draw(); };
$('fit').onclick = setupView;
$('undo').onclick = doUndo;
const zoom = k => { if(cam.isPerspectiveCamera) cam.position.sub(ctl.target).multiplyScalar(1 / k).add(ctl.target); else { cam.zoom = Math.min(20, Math.max(.4, cam.zoom * k)); cam.updateProjectionMatrix(); } ctl.update(); draw(); };
$('zin').onclick = () => zoom(1.3); $('zout').onclick = () => zoom(1 / 1.3);
new ResizeObserver(() => {
  if(!cam) return; const { w, h } = size(); renderer.setSize(w, h);
  if(cam.isPerspectiveCamera) cam.aspect = w / h; else { const hh = (cam.top - cam.bottom) / 2; cam.left = -hh * w / h; cam.right = hh * w / h; }
  cam.updateProjectionMatrix(); pipes.children.forEach(o => o.material.resolution.set(w, h)); draw();
}).observe(stage);

/* paleta nových prvků */
function renderPalette(){
$('palette').innerHTML = Object.entries(CATS).map(([c, C]) => `<div><h4 style="color:${C.c}">${C.n}</h4>${ORDER.filter(k => KINDS[k].cat === c).map(k => `<button data-add="${k}">${icoImg(k)}${KINDS[k].n}</button>`).join('')}</div>`).join('');
$('palette').querySelectorAll('[data-add]').forEach(b => b.onclick = () => { $('palette').hidden = true; select(null); hiddenCats.delete(KINDS[b.dataset.add].cat); renderChips(); setAdding(b.dataset.add); });
}
renderPalette();
$('addBtn').onclick = e => { e.stopPropagation(); $('palette').hidden = !$('palette').hidden; };
addEventListener('click', e => { if(!e.target.closest('#palette')) $('palette').hidden = true; });

let toastT = 0;
function toast(t, act, fn){
  const el = $('toast'); el.innerHTML = `<span>${esc(t)}</span>${act ? `<button>${act}</button>` : ''}`; el.hidden = false;
  if(act) el.querySelector('button').onclick = () => { el.hidden = true; fn(); };
  clearTimeout(toastT); toastT = setTimeout(() => { el.hidden = true; }, act ? 7000 : 4000);
}

/* ============================================================ tisk pro elektrikáře */
function planSVG(f){
  const y = f === 1 ? 1 : 3.95, out = [];
  for(const e of faces(f, y)) out.push(e.ax === 0 ? `M${e.v} ${r3(e.a)}V${r3(e.b)}` : `M${r3(e.a)} ${e.v}H${r3(e.b)}`);
  const L = items.filter(i => i.f === f && !hiddenCats.has(kd(i).cat)), S = .19 * Math.min(1.8, Math.max(.8, pref.size)), used = [];
  const box = [f === 1 ? [-99, -9, -99, 99, 2.85, 99] : [-99, 2.855, -99, 99, 99, 99]], g = {};
  lines.forEach(l => { if(!hiddenLines.has(l.l)) segsOf(l, box).forEach(([a, b]) => { if(Math.hypot(a[0] - b[0], a[2] - b[2]) > .005) (g[l.l] = g[l.l] || []).push(`M${r3(a[0])} ${r3(a[2])}L${r3(b[0])} ${r3(b[2])}`); }); });
  const lp = Object.entries(g).map(([l, d]) => `<path d="${d.join('')}" fill="none" stroke="${LINES[l].c}" stroke-width="${LINES[l].w * .009}" stroke-opacity=".75" ${LINES[l].dash ? 'stroke-dasharray=".12 .07"' : ''}/>`).join('');
  const vb = [-.7, -11.9, 11.9, 1.2]; L.forEach(i => { vb[0] = Math.min(vb[0], i.x - .5); vb[1] = Math.min(vb[1], i.z - .5); vb[2] = Math.max(vb[2], i.x + .5); vb[3] = Math.max(vb[3], i.z + .5); });
  const marks = L.map(it => {
    let x = it.x + (it.n ? it.n[0] * S * .55 : 0), z = it.z + (it.n ? it.n[1] * S * .55 : 0);
    // prvky nad sebou / vedle sebe rozestoupit směrem do místnosti
    for(let i = 0; i < 8 && used.some(u => Math.hypot(u[0] - x, u[1] - z) < S * .95); i++){ if(it.n){ x += it.n[0] * S; z += it.n[1] * S; } else x += S; }
    used.push([x, z]);
    return `<image href="${icon(it.k, it.st).url}" x="${r3(x - S / 2)}" y="${r3(z - S / 2)}" width="${S}" height="${S}"/><text x="${r3(x + S * .5)}" y="${r3(z - S * .22)}">${codes.get(it.key).split('/')[1]}</text>`;
  }).join('');
  const names = ROOMS.filter(r => r.f === f && r.id !== 'SCH').map(r => { const b = r.r[0]; return `<text class="rn" x="${(b[0] + b[2]) / 2}" y="${(b[1] + b[3]) / 2 + .3}" text-anchor="middle">${esc(/^\d/.test(r.id) ? r.id : r.name)}</text>`; }).join('');
  return `<svg viewBox="${vb[0]} ${vb[1]} ${r3(vb[2] - vb[0])} ${r3(vb[3] - vb[1])}" xmlns="http://www.w3.org/2000/svg"><path d="${out.join('')}" fill="none" stroke="#000" stroke-width=".035" stroke-linecap="square"/>${lp}${names}${marks}</svg>`;
}
$('print').onclick = () => {
  const cats = Object.keys(CATS).filter(c => !hiddenCats.has(c)), L = items.filter(i => !hiddenCats.has(kd(i).cat));
  const kinds = ORDER.filter(k => L.some(i => i.k === k));
  const head = t => `<h2>${t}</h2>`;
  $('printArea').innerHTML = `<h1>RD Modřice – elektro a rozvody</h1>
    <p>Stav k ${fmtDate(todayISO(), { year:true })}${cats.length < Object.keys(CATS).length ? ' · jen: ' + cats.map(c => CATS[c].n).join(', ') : ''}. Kóty jsou přibližné, měřené k hrubým stěnám modelu a k podlaze. Koupelnové zóny, jištění a počty obvodů určí elektrikář. Pořadová čísla platí pro tento výtisk. Dráty a trubky jsou schematické, přesnou trasu určí řemeslník.</p>
    ${hiddenLines.size < Object.keys(LINES).length ? `<p>${Object.entries(LINES).filter(([l]) => !hiddenLines.has(l)).map(([, l]) => `<span style="white-space:nowrap;margin-right:9pt"><span style="display:inline-block;width:16pt;border-top:2.5pt ${l.dash ? 'dashed' : 'solid'} ${l.c};vertical-align:middle"></span> ${l.n}</span>`).join(' ')}</p>` : ''}
    <table class="cnt"><tr><th>Druh</th><th>1. NP</th><th>Podkroví</th><th>Celkem</th></tr>${kinds.map(k => { const a = L.filter(i => i.k === k && i.f === 1).length, b = L.filter(i => i.k === k && i.f === 2).length; return `<tr><td>${icoImg(k)} ${KINDS[k].n}</td><td>${a || '–'}</td><td>${b || '–'}</td><td><b>${a + b}</b></td></tr>`; }).join('')}</table>
    <p>Plná značka = předrozhodnuto, čárkovaná = návrh, s fajfkou = potvrzeno.</p>
    <section>${head('Půdorys 1. NP')}${planSVG(1)}</section><section>${head('Půdorys podkroví')}${planSVG(2)}</section>
    <section>${head('Prvky po místnostech')}${[...ROOMS, VEN].map(r => {
      const l = L.filter(i => itemRoom(i).id === r.id).sort((a, b) => +codes.get(a.key).split('/')[1] - +codes.get(b.key).split('/')[1]);
      return l.length ? `<h3>${esc(roomLabel(r))} (${l.length})</h3><table><tr><th>Č.</th><th>Prvek</th><th>Stěna</th><th>Umístění</th><th>Ovládá / poznámka</th><th>Stav</th></tr>${l.map(i => `<tr><td>${codes.get(i.key).split('/')[1]}</td><td>${icoImg(i.k, i.st)} ${esc(kd(i).n)}${i.name ? `<br><b>${esc(i.name)}</b>` : ''}</td><td>${i.n ? wallName(i.n, r) : i.m === 'ceil' ? 'strop' : '–'}</td><td>${dimText(i)}</td><td>${(i.ctl || []).map(k => codes.get(k)).filter(Boolean).join(', ')}${(i.ctl || []).length && i.note ? '<br>' : ''}${esc(i.note || '')}</td><td>${ST[i.st] || ''}</td></tr>`).join('')}</table>` : '';
    }).join('')}</section>`;
  document.body.classList.add('el-printing');
  setTimeout(() => print(), 150);
};
addEventListener('afterprint', () => document.body.classList.remove('el-printing'));
$('share').onclick = async () => {
  const u = new URL('elektro.html?prohlizeni=1', location.href).href;
  try { if(navigator.share && innerWidth < 900) await navigator.share({ title:'RD Modřice – Rozvody 3D', url:u }); else { await navigator.clipboard.writeText(u); toast('Odkaz k prohlížení je zkopírovaný. Nedá se v něm nic měnit.'); } }
  catch(e){ if(e.name !== 'AbortError') prompt('Odkaz k prohlížení:', u); }
};

/* další vlny prvků (v = 2 voda, klimatizace…; v = 3 rozhodnutí rodiny): doplní nové prvky a posune jen ty staré, na které mezitím nikdo nesáhl */
function upgradeTo(v, old, gone, list){
  const by = new Map(list.map(i => [i.key, i])), eq = (a, b) => JSON.stringify(a ?? '') === JSON.stringify(b ?? ''), update = [];
  for(const [k, o] of Object.entries(old)){
    const cur = by.get(k), neu = SEED.find(i => i.key === k);
    if(!cur || !neu || cur.st === 'ok' || !Object.keys(o).every(q => eq(cur[q], o[q]))) continue;
    const p = {}; [...Object.keys(o), ...('x' in o ? ['m', 'n', 'h'] : [])].forEach(q => { p[q] = neu[q] ?? null; });
    update.push([cur.id, p]);
  }
  return { add:SEED.filter(i => i.v === v && !by.has(i.key)), update, remove:gone.map(k => by.get(k)).filter(Boolean).map(i => i.id) };
}

/* ============================================================ start */
if(READONLY) document.body.classList.add('el-ro');
try {
  const [nav, gltf] = await Promise.all([
    fetch('assets/elektro-navrh.json?v=3').then(r => { if(!r.ok) throw new Error('navrh ' + r.status); return r.json(); }),
    new GLTFLoader().loadAsync('RDModrice.glb', e => { if(e.total) $('fill').style.width = Math.min(100, e.loaded / e.total * 100) + '%'; }),
  ]);
  ROOMS = nav.rooms; WAVES = [{ id:'v2', fn:l => upgradeTo(2, nav.old, [], l) }, { id:'v3', fn:l => upgradeTo(3, nav.old3, nav.gone3, l) }]; SEED = nav.items.map(i => ({ ...i, ts:Date.now() }));
  if(pref.room && !roomById(pref.room)) pref.room = '';
  buildModel(gltf.scene);
  applyPref();
  $('load').remove();
  store = await createStore({ coll:'elektro', localKey:'rdmodrice-elektro-v1', label:'Prvky', seed:READONLY ? null : SEED, upgrade:READONLY ? null : WAVES,
    onStatus:setStatusEl($('status')),
    onItems:list => {
      const cur = drag && drag.it && drag.moved ? drag.it : null, sk = pendingSel || (sel && sel.key);
      if(READONLY && !list.length) list = SEED.map(i => ({ ...i, id:i.key }));
      if(READONLY) for(const [n, w] of WAVES.entries()) if(!list.some(i => i.v === n + 2)){ const u = w.fn(list); u.update.forEach(([id, p]) => Object.assign(list.find(i => i.id === id), p)); list = list.filter(i => !u.remove.includes(i.id)).concat(u.add.map(i => ({ ...i, id:i.key }))); }
      items = list.filter(i => i.key && i.k).map(i => { const o = cur && cur.key === i.key ? cur : i; o.n = o.n || null; return o; });
      byKey = new Map(items.map(i => [i.key, i]));
      const s = byKey.get(sk) || null; if(pendingSel && s) pendingSel = null;
      const typing = document.activeElement && $('detail').contains(document.activeElement) && /INPUT|TEXTAREA/.test(document.activeElement.tagName) && s && sel && s.key === sel.key;
      sel = s; makeCodes(); syncMarkers(); calcLines(); drawLines(); buildHelpers(); renderChips(); typing ? renderList() : renderPanel(); draw();
    } });
} catch(e){
  console.error(e);
  if($('load')) $('load').innerHTML = '<div>Model se nepodařilo načíst. Zkus stránku obnovit.</div>';
}
window.__el = { get items(){ return items; }, get cam(){ return cam; }, toScreen, posOf, dims, dimText, mk, pref, goTo, get lines(){ return lines; }, calcLines, drawLines };
