/* ============================================================
   RD Modřice – Grmelovi · stránka Rozpočet (rozpocet.html)
   Limity financování (hypotéka + vlastní + rezerva v %), pohledy
   Tabulka / Souhrn / Grafy / Historie, detail položky (platby se zdrojem,
   stav ceny, plán platby, napojení na Výběry, historie), export CSV a tisk.
   Data: assets/rozpocet.js (Firestore realtime → fallback localStorage).
   ============================================================ */
import { createBudgetStore, esc, fmtMoney, itemOfficialTotal, itemEstimateTotal, fetchPriceFromLink,
  inBudget, STAGES, PAY_SRC, paymentsOf, paidOf, paidExtraOf, paymentsPatch } from './rozpocet.js?v=20261129f';
import { AUTHORS, myName, setMyName, fold, fmtDate, todayISO } from './store.js';
import { online, listDocs, localList } from './data.js';

const $ = id => document.getElementById(id);
const statusEl = $('status'), footEl = $('footnote'), statsEl = $('stats'), rootEl = $('root');
const VIEWS = ['tabulka', 'souhrn', 'grafy', 'vychozi', 'fakturace', 'penize', 'historie'];
const VIEW_KEY = 'rdmodrice-rozpocet-pohled';

let items = [], categories = [], limits = null, logs = [], choices = [], invoices = [], moves = [], plans = [], backend = null;
let view = 'tabulka', filter = 'vse', query = '';
let openItemId = null;

function setStatus(kind, html){ statusEl.className = 'statusbar' + (kind ? ' ' + kind : ''); statusEl.innerHTML = html; }

const hasPrice = it => itemOfficialTotal(it) != null || itemEstimateTotal(it) != null;
const num = v => (v != null && v !== '' && isFinite(v)) ? Number(v) : null;
const pctTxt = (a, b) => { if(!b) return '–'; const p = a / b * 100; return (Math.abs(p) < 10 ? p.toFixed(1) : p.toFixed(0)).replace('.', ',') + ' %'; };
function shortMoney(n){
  const a = Math.abs(n), sg = n < 0 ? '−' : '';
  if(a >= 1e6) return sg + (a / 1e6).toFixed(a >= 1e7 ? 1 : 2).replace('.', ',') + ' mil.';
  if(a >= 1e3) return sg + Math.round(a / 1e3) + ' tis.';
  return sg + Math.round(a) + ' Kč';
}
const catOf = id => categories.find(c => c.id === id);
const stageInfo = id => STAGES.find(s => s.id === id) || STAGES[0];
const srcInfo = id => PAY_SRC.find(s => s.id === (id || '')) || PAY_SRC[2];
const isPaidFull = it => { if(it.paidAll) return true; const e = itemEstimateTotal(it); return e != null && e > 0 && paidOf(it) >= e; };
const remainingOf = it => it.paidAll ? 0 : Math.max(0, (itemEstimateTotal(it) || 0) - paidOf(it));
const monthKey = iso => String(iso || '').slice(0, 7);
const MON_SHORT = ['led', 'úno', 'bře', 'dub', 'kvě', 'čvn', 'čvc', 'srp', 'zář', 'říj', 'lis', 'pro'];
const monthLbl = ym => { const [y, m] = ym.split('-'); return `${MON_SHORT[Number(m) - 1]} ${y.slice(2)}`; };

/* ---------- součty ---------- */
/* zaplaceno podle zdroje: { hypo, vlastni, '' } – zapsané platby + část „zaplaceno celé" bez rozpisu */
function srcSums(it){
  const s = { hypo:0, vlastni:0, '':0 };
  paymentsOf(it).forEach(p => { const a = Number(p.amount) || 0; s[p.src === 'hypo' || p.src === 'vlastni' ? p.src : ''] += a; });
  const x = paidExtraOf(it);
  if(x > 0) s[it.paidAllSrc === 'hypo' || it.paidAllSrc === 'vlastni' ? it.paidAllSrc : ''] += x;
  return s;
}
/* jednotný zdroj položky ('hypo' / 'vlastni' / ''), 'mix' = víc zdrojů, null = nic nezaplaceno */
function srcStateOf(it){
  const s = srcSums(it), used = Object.keys(s).filter(k => s[k] > 0);
  if(!used.length) return it.paidAll ? (it.paidAllSrc || '') : null;
  return used.length === 1 ? used[0] : 'mix';
}
const srcBreakdown = s => PAY_SRC.map(x => s[x.id] > 0 ? `${x.icon} ${fmtMoney(s[x.id])}` : '').filter(Boolean).join(' · ');
function grandTotals(){
  let off = 0, est = 0, paid = 0, noPrice = 0, hypo = 0, own = 0, unk = 0, unkN = 0;
  const ex = items.filter(it => !inBudget(it));
  items.filter(inBudget).forEach(it => {
    off += itemOfficialTotal(it) || 0; est += itemEstimateTotal(it) || 0; paid += paidOf(it);
    if(!hasPrice(it)) noPrice++;
    const s = srcSums(it);
    hypo += s.hypo; own += s.vlastni; unk += s[''];
    unkN += paymentsOf(it).filter(p => (Number(p.amount) || 0) > 0 && p.src !== 'hypo' && p.src !== 'vlastni').length
      + (paidExtraOf(it) > 0 && it.paidAllSrc !== 'hypo' && it.paidAllSrc !== 'vlastni' ? 1 : 0);
  });
  const L = lim();
  const reserve = est * (L.reservePct || 0) / 100;
  return { off, est, paid, noPrice, hypo, own, unk, unkN, reserve, need: est + reserve,
    exN: ex.length, exEst: ex.reduce((s, it) => s + (itemEstimateTotal(it) || 0), 0) };
}
function catTotals(cat){
  const list = items.filter(i => i.category === cat.id);
  const counted = list.filter(inBudget);
  let off = 0, est = 0, paid = 0, noPrice = 0;
  const src = { hypo:0, vlastni:0, '':0 };
  counted.forEach(it => { off += itemOfficialTotal(it) || 0; est += itemEstimateTotal(it) || 0; paid += paidOf(it); if(!hasPrice(it)) noPrice++;
    const s = srcSums(it); for(const k in s) src[k] += s[k]; });
  return { cat, list, counted, exN: list.length - counted.length, off, est, paid, src, noPrice, rest: Math.max(0, est - paid) };
}
function lim(){
  const mortgage = num(limits && limits.mortgage), own = num(limits && limits.own), reservePct = num(limits && limits.reservePct);
  const total = (mortgage || 0) + (own || 0);
  return { mortgage, own, total, reservePct, set: total > 0 };
}

/* ---------- historie změn ---------- */
const FIELD_LBL = { name:'název', qty:'množství', unit:'jednotka', priceOff:'Kč/j. oficiální', priceUnoff:'Kč/j. odhad',
  category:'kategorie', excluded:'počítání do rozpočtu', paidAll:'zaplaceno celé (bez rozpisu)', paidAllSrc:'zdroj „zaplaceno celé"', stage:'stav ceny', planDate:'plánovaná platba', choice:'napojený výběr',
  link:'odkaz', note:'poznámka', payments:'platby', item:'položka', limits:'limity', invoice:'fakturace', money:'peníze', plan:'plán' };
function fmtVal(field, v){
  if(field === 'stage') return stageInfo(v).label;
  if(field === 'paidAll') return v ? 'ano' : 'ne';
  if(v == null || v === '') return '–';
  if(field === 'priceOff' || field === 'priceUnoff') return fmtMoney(v);
  if(field === 'category'){ const c = catOf(v); return c ? c.icon + ' ' + c.name : v; }
  if(field === 'excluded') return v ? 'mimo rozpočet' : 'v rozpočtu';
  if(field === 'paidAllSrc') return srcInfo(v).label;
  if(field === 'stage') return stageInfo(v).label;
  if(field === 'planDate') return fmtDate(v, { year:true });
  if(field === 'choice'){ const c = choices.find(x => x.id === v); return c ? c.title : 'výběr'; }
  const s = String(v); return s.length > 80 ? s.slice(0, 77) + '…' : s;
}
const same = (a, b) => (a == null || a === '' ? null : a) === (b == null || b === '' ? null : b) || (a === undefined && b === false) || (a === false && b === undefined);
function log(entry){
  if(!backend) return;
  backend.addLog({ by: myName() || '', ts: Date.now(), from:'', to:'', ...entry }).catch(err => console.warn('historie:', err));
}
/* uložení změny položky + záznam do historie */
async function updateItem(id, patch, payText){
  const it = items.find(i => i.id === id); if(!it) return;
  const entries = [];
  for(const f in patch){
    if(!(f in FIELD_LBL) || f === 'payments') continue;
    if(same(it[f], patch[f])) continue;
    entries.push({ field:f, from: fmtVal(f, it[f]), to: fmtVal(f, patch[f]) });
  }
  if(payText) entries.push({ field:'payments', from:'', to: payText });
  try { await backend.updateItem(id, patch); }
  catch(err){ console.error(err); alert('Uložení se nepodařilo.'); return; }
  entries.forEach(e => log({ item:id, name: patch.name || it.name, ...e }));
}

/* ---------- tooltip (grafy, měřák) ---------- */
const tipEl = $('rzTip');
let tips = [];
const tip = html => { tips.push(html); return ` data-tip="${tips.length - 1}"`; };
function showTip(el, x, y){
  const html = tips[Number(el.dataset.tip)]; if(html == null) return;
  tipEl.innerHTML = html; tipEl.hidden = false;
  const r = tipEl.getBoundingClientRect(), pad = 12;
  let left = x + 14, top = y + 14;
  if(left + r.width > innerWidth - pad) left = x - r.width - 14;
  if(top + r.height > innerHeight - pad) top = y - r.height - 14;
  tipEl.style.left = Math.max(pad, left) + 'px'; tipEl.style.top = Math.max(pad, top) + 'px';
}
document.addEventListener('pointermove', e => {
  const el = e.target.closest && e.target.closest('[data-tip]');
  if(el) showTip(el, e.clientX, e.clientY); else if(e.pointerType === 'mouse') tipEl.hidden = true;
});
document.addEventListener('click', e => {
  const el = e.target.closest && e.target.closest('[data-tip]');
  if(el) showTip(el, e.clientX, e.clientY); else tipEl.hidden = true;
});
addEventListener('scroll', () => { tipEl.hidden = true; }, { passive:true });

/* ---------- kdo upravuje ---------- */
function renderWho(){
  const me = myName();
  $('who').innerHTML = `<option value="">kdo jsi?</option>` + AUTHORS.map(a => `<option${a === me ? ' selected' : ''}>${esc(a)}</option>`).join('');
}
$('who').addEventListener('change', e => setMyName(e.target.value));

/* ---------- limity financování ---------- */
const limInputs = { mortgage: $('limMortgage'), own: $('limOwn'), total: $('limTotal'), reservePct: $('limReserve') };
const parseKc = v => { const d = String(v || '').replace(/[^\d]/g, ''); return d ? Number(d) : null; };
const parsePct = v => { const d = String(v || '').replace(',', '.').replace(/[^\d.]/g, ''); return d ? Math.min(100, Number(d)) : null; };
const fmtIn = n => n == null ? '' : Math.round(n).toLocaleString('cs-CZ');
const fmtPct = n => n == null ? '' : String(n).replace('.', ',');

function syncLimitInputs(){
  const L = lim();
  const vals = { mortgage: fmtIn(L.mortgage), own: fmtIn(L.own), total: L.set ? fmtIn(L.total) : '', reservePct: fmtPct(L.reservePct) };
  for(const k in limInputs){ if(document.activeElement !== limInputs[k]) limInputs[k].value = vals[k]; }
  const by = limits && limits.by, ts = limits && limits.ts;
  $('limBy').textContent = ts ? `Naposledy upraveno ${fmtDate(new Date(ts).toLocaleDateString('sv-SE'), { year:true })}${by ? ' · ' + by : ''}` : '';
}
for(const k in limInputs){
  const el = limInputs[k];
  el.addEventListener('focus', () => { if(k !== 'reservePct') el.value = el.value.replace(/\s/g, ''); el.select(); });
  el.addEventListener('blur', () => { el.value = k === 'reservePct' ? fmtPct(parsePct(el.value)) : fmtIn(parseKc(el.value)); });
  el.addEventListener('keydown', e => { if(e.key === 'Enter') el.blur(); });
  el.addEventListener('change', () => {
    const L = lim();
    const patch = { by: myName() || '', ts: Date.now() };
    let lbl, before, after;
    if(k === 'reservePct'){ patch.reservePct = parsePct(el.value); lbl = 'rezerva'; before = L.reservePct == null ? '–' : fmtPct(L.reservePct) + ' %'; after = patch.reservePct == null ? '–' : fmtPct(patch.reservePct) + ' %'; }
    else {
      const v = parseKc(el.value);
      if(k === 'mortgage'){ patch.mortgage = v; lbl = 'hypotéka'; before = fmtMoney(L.mortgage); after = fmtMoney(v); }
      else if(k === 'own'){ patch.own = v; lbl = 'vlastní prostředky'; before = fmtMoney(L.own); after = fmtMoney(v); }
      else { patch.own = v == null ? null : Math.max(0, v - (L.mortgage || 0)); lbl = 'vlastní prostředky (z celkového limitu)'; before = fmtMoney(L.own); after = fmtMoney(patch.own); }
    }
    backend.saveLimits(patch).then(() => log({ item:'', name:'Limity financování', field:'limits', from: lbl + ': ' + before, to: after }))
      .catch(err => { console.error(err); alert('Uložení limitu se nepodařilo.'); });
  });
}

function renderMeter(){
  const G = grandTotals(), L = lim();
  const el = $('finMeter');
  if(!L.set){
    el.innerHTML = `<div class="rz-meter-empty">Zadej vlevo <b>výši hypotéky</b> a&nbsp;<b>vlastní (volné) prostředky</b> –
      tady pak uvidíš, kolik z&nbsp;limitu rozpočet spotřebuje, jaká zbývá rezerva a&nbsp;kolik bude potřeba doplatit z&nbsp;vlastního.
      <div class="rz-meter-now">Aktuální odhad rozpočtu: <b>${fmtMoney(G.est)}</b></div></div>`;
    return;
  }
  const max = Math.max(L.total, G.need, L.mortgage || 0) * 1.04 || 1;
  const w = v => (Math.max(0, v) / max * 100).toFixed(2) + '%';
  const paidIn = Math.min(G.paid, G.est), rest = Math.max(0, G.est - paidIn);
  const free = L.total - G.need, over = free < 0;
  const fromOwn = Math.max(0, G.need - (L.mortgage || 0));
  const segs = [];
  if(paidIn > 0) segs.push(`<i class="rz-s-paid" style="width:${w(paidIn)}"${tip(`<b>Zaplaceno</b><br>${fmtMoney(G.paid)}`)}></i>`);
  if(rest > 0) segs.push(`<i class="rz-s-rest" style="width:${w(rest)}"${tip(`<b>Zbývá zaplatit (dle odhadu)</b><br>${fmtMoney(rest)}`)}></i>`);
  if(G.reserve > 0) segs.push(`<i class="rz-s-res" style="width:${w(G.reserve)}"${tip(`<b>Rezerva ${fmtPct(L.reservePct)} %</b><br>${fmtMoney(G.reserve)}`)}></i>`);
  const marks = [];
  if(L.mortgage) marks.push(`<span class="rz-mark rz-mark-low" style="left:${w(L.mortgage)}"${tip(`<b>Hypotéka</b><br>${fmtMoney(L.mortgage)}`)}><em>Hypotéka ${shortMoney(L.mortgage)}</em></span>`);
  marks.push(`<span class="rz-mark rz-mark-top" style="left:${w(L.total)}"${tip(`<b>Celkový limit</b><br>${fmtMoney(L.total)}`)}><em>Limit ${shortMoney(L.total)}</em></span>`);
  const hypoLeft = Math.max(0, (L.mortgage || 0) - G.hypo);
  el.innerHTML = `
    <div class="rz-meter-head">
      <div><b class="rz-meter-big">${pctTxt(G.need, L.total)}</b> celkového limitu spotřebuje odhad <b>${fmtMoney(G.est)}</b>${G.reserve > 0 ? ` + rezerva <b>${fmtMoney(G.reserve)}</b>` : ''}</div>
      <div class="rz-legend"><span><i class="rz-s-paid"></i>Zaplaceno</span><span><i class="rz-s-rest"></i>Zbývá zaplatit</span>${G.reserve > 0 ? '<span><i class="rz-s-res"></i>Rezerva</span>' : ''}<span><i class="rz-lg-mark"></i>Limity</span></div>
    </div>
    <div class="rz-meter${over ? ' is-over' : ''}" role="img" aria-label="Odhad s rezervou ${fmtMoney(G.need)} z limitu ${fmtMoney(L.total)}">
      <div class="rz-meter-track">${segs.join('')}</div>${marks.join('')}
    </div>
    <div class="rz-meter-figs">
      <div class="${over ? 'bad' : 'good'}"><span>${over ? '⚠️ Přes limit o' : '✅ Volné do limitu'}</span><b>${fmtMoney(Math.abs(free))}</b>
        <small>${over ? 'odhad' + (G.reserve ? ' s rezervou' : '') + ' je vyšší než hypotéka + vlastní' : pctTxt(free, L.total) + ' limitu zůstává' + (G.reserve ? ' (po odečtení rezervy)' : '')}</small></div>
      ${(() => { const M = moneyTotals(); const drawn = M.draws.length ? M.drawn : G.hypo;
        return `<div class="${M.draws.length && M.paidHypo > M.drawn + 1 ? 'bad' : ''}"><span>🏦 ${M.draws.length ? 'Vyčerpáno z hypotéky (banka)' : 'Čerpání hypotéky'}</span><b>${fmtMoney(drawn)}</b>
        <small>${L.mortgage ? `z ${fmtMoney(L.mortgage)} · zbývá vyčerpat ${fmtMoney(Math.max(0, L.mortgage - drawn))}` : 'hypotéka není zadaná'}${
          M.draws.length ? ` · placeno z hypotéky ${fmtMoney(M.paidHypo)}` : ''}</small>
        ${L.mortgage ? `<div class="rz-mini"><i style="width:${Math.min(100, drawn / L.mortgage * 100).toFixed(1)}%"></i></div>` : ''}</div>`; })()}
      <div class="${L.own != null && fromOwn > L.own ? 'bad' : ''}"><span>💶 Potřeba z vlastních</span><b>${fmtMoney(fromOwn)}</b>
        <small>${L.own ? `${pctTxt(fromOwn, L.own)} z ${fmtMoney(L.own)} · zaplaceno z vlastních ${fmtMoney(G.own)}` : 'vlastní prostředky nejsou zadané'}</small></div>
    </div>
    ${G.noPrice ? `<p class="rz-meter-warn">ℹ️ ${G.noPrice} ${G.noPrice === 1 ? 'položka ještě nemá' : (G.noPrice < 5 ? 'položky ještě nemají' : 'položek ještě nemá')} cenu – odhad
      bude ještě růst. <button type="button" class="rz-linkbtn" data-goto-filter="bezceny">Ukázat je →</button></p>` : ''}
    ${G.unkN ? `<p class="rz-meter-warn">❔ ${G.unkN} ${G.unkN === 1 ? 'platba nemá' : 'plateb nemá'} určený zdroj (${fmtMoney(G.unk)}) – doplň v&nbsp;detailu položky, ať sedí čerpání hypotéky.</p>` : ''}`;
}

function renderStats(){
  const { off, est, paid, noPrice, exN, exEst } = grandTotals();
  const pct = est > 0 ? Math.min(100, paid / est * 100) : 0;
  const diff = est - off;
  const diffCls = diff > 0 ? 'rz-over' : (diff < 0 ? 'rz-under' : '');
  statsEl.innerHTML = `
    <div class="stat"><b>${fmtMoney(off)}</b><span>Oficiální rozpočet celkem</span></div>
    <div class="stat"><b>${fmtMoney(est)}</b><span>Aktuální odhad celkem</span></div>
    <div class="stat"><b class="${diffCls}">${(diff > 0 ? '+' : '') + fmtMoney(diff)}</b><span>Rozdíl odhad − oficiální</span></div>
    <div class="stat"><b class="rz-paid">${fmtMoney(paid)}</b><span>Zaplaceno${est > 0 && paid > 0 ? ` · ${pctTxt(paid, est)} odhadu` : ''}</span>
      <div class="rz-paidbar" aria-hidden="true"><i style="width:${pct.toFixed(1)}%"></i></div></div>
    <div class="stat"><b>${fmtMoney(Math.max(0, est - paid))}</b><span>Zbývá zaplatit (dle odhadu)</span></div>
    <div class="stat"><b>${items.length - exN}</b><span>položek v rozpočtu (${categories.length} kategorií)${noPrice ? ` · <span class="rz-over">${noPrice} bez ceny</span>` : ''}${
      exN ? ` · <button type="button" class="rz-linkbtn" data-goto-filter="mimo" title="Položky vypnuté z rozpočtu${exEst ? ' – dohromady ' + fmtMoney(exEst) : ''}">${exN} mimo rozpočet</button>` : ''}</span></div>`;
}

/* ---------- pohled: tabulka ---------- */
function matches(it){
  if(filter === 'mimo') { if(inBudget(it)) return false; }
  else if(filter !== 'vse' && !inBudget(it)) return false;
  if(filter === 'bezceny' && hasPrice(it)) return false;
  if(filter === 'nezaplaceno'){ const e = itemEstimateTotal(it); if(!(e > 0) || paidOf(it) >= e) return false; }
  if(filter === 'zaplaceno' && !(paidOf(it) > 0)) return false;
  if(query && !fold([it.name, it.note, it.unit].join(' ')).includes(query)) return false;
  return true;
}
const filtering = () => filter !== 'vse' || !!query;

function catOptionsHTML(selectedId){
  return categories.map(c => `<option value="${esc(c.id)}"${c.id===selectedId?' selected':''}>${c.icon} ${esc(c.name)}</option>`).join('');
}
function stageSelectHTML(it, cls){
  return `<select class="${cls}" data-id="${esc(it.id)}" data-field="stage" title="Jak jistá je cena">${STAGES.map(s =>
    `<option value="${s.id}"${(it.stage || 'odhad') === s.id ? ' selected' : ''}>${s.icon} ${s.label}</option>`).join('')}</select>`;
}
function choiceOf(it){ return it.choice ? choices.find(c => c.id === it.choice) || null : null; }
function chosenVariant(c){ return c && c.chosen && Array.isArray(c.variants) ? c.variants.find(v => v.id === c.chosen) || null : null; }

function rowChips(it){
  const out = [];
  const inv = invoicedOf(it.id);
  if(inv.sum) out.push(`<button type="button" class="rz-chip rz-chip-inv" data-open="${esc(it.id)}" data-tab="fakturace" title="Vyfakturováno podle soupisů prací – ${inv.lines.length} řádků">🧾 fakturováno ${fmtMoney(inv.sum)}</button>`);
  const c = choiceOf(it), v = chosenVariant(c);
  if(c) out.push(`<button type="button" class="rz-chip" data-open="${esc(it.id)}" title="Napojený výběr – otevřít detail">🧭 ${esc(c.title)}${v ? ': ' + esc(v.name) + (num(v.price) != null ? ' · ' + fmtMoney(v.price) : '') : ' · vybírá se'}</button>`);
  if(it.planDate && remainingOf(it) > 0){
    const late = it.planDate < todayISO();
    out.push(`<button type="button" class="rz-chip${late ? ' late' : ''}" data-open="${esc(it.id)}" title="Plánovaný termín platby">📅 ${late ? 'po termínu · ' : ''}platba ${fmtDate(it.planDate, { year:true })}</button>`);
  }
  return out.join('');
}

function rowHTML(it){
  const off = itemOfficialTotal(it), est = itemEstimateTotal(it);
  // Celkem: tučně odhad (s ním počítají součty a limit), pod ním na samostatných řádcích oficiální a výchozí plán
  const tot = [];
  if(off == null && est == null) tot.push('<b class="rz-tot-none">–</b>');
  else {
    tot.push(`<b class="${off != null && est > off ? 'rz-over' : (off != null && est < off ? 'rz-under' : '')}">${fmtMoney(est)}</b>`);
    if(off == null) tot.push('<span class="rz-tot-l">oficiálně –</span>');
    else if(est !== off) tot.push(`<span class="rz-tot-l">oficiálně ${fmtMoney(off)} <em class="${est > off ? 'rz-over' : 'rz-under'}">${est > off ? '+' : '−'}${fmtMoney(Math.abs(est - off))}</em></span>`);
  }
  { const b = baselineOf(it.id); if(b.lines.length && Math.round(b.sum) !== Math.round(off ?? -1))
      tot.push(`<span class="rz-tot-l rz-basesub" title="Výchozí plán (${esc(basePlanLabel())}) – řádky: ${esc(b.lines.map(l => l.name).join(', '))}">📜 výchozí ${fmtMoney(b.sum)}</span>`); }
  const link = it.link || '';
  const on = inBudget(it), full = isPaidFull(it);
  const pays = paymentsOf(it), paid = paidOf(it);
  const cls = [full && on ? 'rz-row-paid' : '', on ? '' : 'rz-row-off'].filter(Boolean).join(' ');
  const nPay = pays.length ? `${pays.length} ${pays.length === 1 ? 'platba' : (pays.length < 5 ? 'platby' : 'plateb')}` : '';
  const linkChips = link ? `<a class="rz-chip rz-chip-link" href="${esc(link)}" target="_blank" rel="noopener" title="${esc(link)}">🔗 odkaz</a><button type="button" class="rz-chip rz-chip-link" data-fetch="${esc(it.id)}" title="Zkusit načíst cenu z odkazu (experimentální)">↻ cena</button>` : '';
  return `<tr data-item="${esc(it.id)}" class="${cls}${bulk && bulkSel.has(it.id) ? ' rz-row-sel' : ''}">
    <td class="rz-c-name" data-label="Položka">
      <div class="rz-namerow">
        ${bulk ? `<input type="checkbox" class="rz-bulkchk" data-bulk="${esc(it.id)}"${bulkSel.has(it.id) ? ' checked' : ''} aria-label="Vybrat položku">` : ''}
        <label class="rz-incl" title="${on ? 'Počítá se do rozpočtu – kliknutím vypneš' : 'Nepočítá se do rozpočtu – kliknutím zapneš'}">
          <input type="checkbox" data-id="${esc(it.id)}" data-field="excluded"${on ? ' checked' : ''} aria-label="Počítat do rozpočtu">${on ? '' : '<span>mimo rozpočet</span>'}</label>
        <input type="text" class="rz-name" data-id="${esc(it.id)}" data-field="name" value="${esc(it.name)}" title="${esc(it.name)}" placeholder="Název položky">
      </div>
      <input type="text" class="rz-note-input" data-id="${esc(it.id)}" data-field="note" value="${esc(it.note||'')}" title="${esc(it.note||'')}" placeholder="poznámka…">
      <div class="rz-chips">${full ? '<span class="rz-stage-paid" title="Zaplaceno celé (dle odhadu)">✅ Zaplaceno</span>' : stageSelectHTML(it, 'rz-stage st-' + (it.stage || 'odhad'))}${rowChips(it)}${linkChips}</div>
    </td>
    <td class="num" data-label="Množství">
      <div class="rz-qtycell">
        <input type="number" step="any" class="qty" data-id="${esc(it.id)}" data-field="qty" value="${it.qty==null?'':it.qty}">
        <input type="text" class="unit" data-id="${esc(it.id)}" data-field="unit" value="${esc(it.unit||'')}" placeholder="j.">
      </div>
    </td>
    <td class="num" data-label="Kč/j. oficiální"><input type="number" step="1" min="0" data-id="${esc(it.id)}" data-field="priceOff" value="${it.priceOff==null?'':it.priceOff}" placeholder="–"></td>
    <td class="num" data-label="Kč/j. odhad"><input type="number" step="1" min="0" data-id="${esc(it.id)}" data-field="priceUnoff" value="${it.priceUnoff==null?'':it.priceUnoff}" placeholder="–"></td>
    <td class="num rz-total" data-label="Celkem"><div class="rz-tot">${tot.join('')}</div></td>
    <td class="num rz-paidcell" data-label="Zaplaceno"><div class="rz-paystack">
      <button type="button" class="rz-paybtn${paid || it.paidAll ? ' has' : ''}" data-open="${esc(it.id)}" data-tab="platby" title="Platby – přidat / upravit">
        ${paid || it.paidAll ? `<b>${paid ? fmtMoney(paid) : '✅'}</b><small title="${it.paidAll ? 'Označeno jako zaplacené celé' + (nPay ? '' : ' – bez rozpisu jednotlivých plateb') : ''}">${it.paidAll ? `✅ ${nPay ? 'celé · ' + nPay : 'bez rozpisu'}${paid ? '' : ' · chybí cena'}` : nPay}</small>` : '<span>+ platba</span>'}
      </button>
      ${srcSelHTML(it)}
      ${!it.paidAll && !full ? `<button type="button" class="rz-paidall-btn" data-paidall="${esc(it.id)}" title="Označit jako zaplacené celé – když neznáš konkrétní platby (počítá se celý odhad)">✓ zaplaceno</button>` : ''}
    </div></td>
    <td class="rz-c-cat" data-label="">
      <div class="rz-rowbtns">
        <button type="button" class="rz-detailbtn" data-open="${esc(it.id)}" title="Detail položky: platby, stav, plán, fakturace, výběr, historie">📄 Detail</button>
        <button type="button" class="rz-icon-btn rz-more" data-rowmenu="${esc(it.id)}" title="Další akce: duplikovat, rozdělit, posunout, smazat…" aria-label="Další akce" aria-haspopup="menu">⋯</button>
      </div>
    </td>
  </tr>`;
}

/* výběr „z čeho je zaplaceno" přímo v tabulce – přepne zdroj všech plateb položky najednou */
function srcSelHTML(it){
  const st = srcStateOf(it); if(st == null) return '';
  const s = srcSums(it);
  const title = st === 'mix' ? 'Placeno z více zdrojů: ' + srcBreakdown(s).replace(/&nbsp;/g, ' ') + ' – výběrem převedeš všechny platby na jeden zdroj' : 'Z čeho je zaplaceno – kliknutím změníš';
  return `<select class="rz-srcsel src-${st || 'none'}" data-srcset="${esc(it.id)}" title="${esc(title)}" aria-label="Z čeho je zaplaceno">
    ${st === 'mix' ? `<option value="mix" selected disabled>🔀 smíšeně</option>` : ''}
    ${PAY_SRC.map(x => `<option value="${x.id}"${st === x.id ? ' selected' : ''}>${x.icon} ${x.id ? 'z ' + (x.id === 'hypo' ? 'hypotéky' : 'vlastních') : 'zdroj neurčen'}</option>`).join('')}
  </select>`;
}
async function setSource(id, src){
  const it = items.find(i => i.id === id); if(!it) return;
  const patch = {};
  const pays = paymentsOf(it);
  if(pays.length) Object.assign(patch, paymentsPatch(pays.map(p => ({ ...p, src }))));
  if(it.paidAll || paidExtraOf(it) > 0) patch.paidAllSrc = src;
  if(!Object.keys(patch).length) return;
  await updateItem(id, patch, pays.length ? 'zdroj všech plateb → ' + srcInfo(src).label : null);
}

function catSectionHTML(cat){
  const t = catTotals(cat);
  const shown = t.list.filter(matches);
  if(filtering() && !shown.length) return '';
  const diffCls = t.est > t.off ? 'rz-over' : (t.est < t.off ? 'rz-under' : '');
  return `<section class="rz-cat" id="cat-${esc(cat.id)}" data-cat="${esc(cat.id)}">
    <div class="rz-cat-head">
      <h2>${cat.icon} ${esc(cat.name)} <span class="rz-cat-n">${filtering() ? shown.length + ' / ' : ''}${t.list.length}</span>${
        t.exN ? `<span class="rz-cat-ex" title="Položky vypnuté z rozpočtu se nezapočítávají do součtů">${t.exN} mimo rozpočet</span>` : ''}</h2>
      <div class="rz-cat-sums">
        <span>Oficiálně <b>${fmtMoney(t.off)}</b></span>
        <span>Odhad <b class="${diffCls}">${fmtMoney(t.est)}</b></span>
        ${t.paid ? `<span>Zaplaceno <b class="rz-paid">${fmtMoney(t.paid)}</b></span>` : ''}
      </div>
      <div class="rz-cat-actions">
        <button type="button" class="rz-icon-btn" data-rencat="${esc(cat.id)}" title="Přejmenovat kategorii" aria-label="Přejmenovat kategorii">✎</button>
        <button type="button" class="rz-icon-btn danger" data-delcat="${esc(cat.id)}" title="Smazat kategorii" aria-label="Smazat kategorii">🗑</button>
      </div>
    </div>
    <div class="tablewrap">
      <table class="rz-tbl">
        <colgroup>
          <col><col style="width:112px"><col style="width:112px"><col style="width:112px">
          <col style="width:180px"><col style="width:180px"><col style="width:136px">
        </colgroup>
        <tr><th>Položka</th><th class="num">Množství</th><th class="num">Kč/j. oficiální</th><th class="num">Kč/j. odhad</th><th class="num" title="Tučně aktuální odhad, pod ním oficiální cena a výchozí plán">Celkem</th><th class="num">Zaplaceno</th><th></th></tr>
        ${shown.map(rowHTML).join('')}
        <tr class="rz-addrow"><td colspan="7"><input type="text" data-addcat="${esc(cat.id)}" placeholder="+ Přidat položku do „${esc(cat.name)}“… (Enter)"></td></tr>
      </table>
    </div>
  </section>`;
}

/* zachování fokusu a kurzoru při překreslení (data se mění v reálném čase) */
function keepFocus(host, fn){
  const a = document.activeElement;
  let r = null;
  if(a && host.contains(a) && a.dataset){
    const key = a.dataset.k || (a.dataset.id && a.dataset.field ? a.dataset.id + '|' + a.dataset.field : (a.dataset.addcat ? 'add|' + a.dataset.addcat : null));
    if(key) r = { key, s: a.selectionStart, e: a.selectionEnd, v: a.value, add: !!a.dataset.addcat || !!a.dataset.keepval };
  }
  fn();
  if(!r) return;
  const el = [...host.querySelectorAll('[data-k],[data-id][data-field],[data-addcat]')].find(x =>
    (x.dataset.k || (x.dataset.id && x.dataset.field ? x.dataset.id + '|' + x.dataset.field : (x.dataset.addcat ? 'add|' + x.dataset.addcat : ''))) === r.key);
  if(el){ el.focus(); if(r.add) el.value = r.v; try { el.setSelectionRange(r.s, r.e); } catch(e){} }
}

function renderTable(){
  renderBulkBar();
  keepFocus(rootEl, () => {
    if(!categories.length){ rootEl.innerHTML = '<div class="empty">Zatím tu nejsou žádné kategorie.</div>'; return; }
    const html = categories.map(catSectionHTML).join('');
    rootEl.innerHTML = html || `<div class="empty">Filtru neodpovídá žádná položka. <button type="button" class="rz-linkbtn" data-goto-filter="vse">Zrušit filtr</button></div>`;
  });
}

/* ---------- pohled: souhrn kategorií ---------- */
function renderSummary(){
  const L = lim(), G = grandTotals();
  const rows = categories.map(catTotals);
  const maxEst = Math.max(1, ...rows.map(r => r.est));
  const limCol = L.set;
  const tr = rows.map(r => {
    const diff = r.est - r.off;
    return `<tr>
      <td class="rz-sum-name" data-label="Kategorie"><button type="button" class="rz-linkbtn" data-goto-cat="${esc(r.cat.id)}">${r.cat.icon} ${esc(r.cat.name)}</button></td>
      <td class="num" data-label="Položek">${r.counted.length}${r.noPrice ? `<span class="sub rz-over">${r.noPrice} bez ceny</span>` : ''}${r.exN ? `<span class="sub">+ ${r.exN} mimo rozpočet</span>` : ''}</td>
      <td class="num rz-basecol" data-label="Výchozí plán">${(() => { const v = r.list.reduce((a, it) => a + baselineOf(it.id).sum, 0); return v ? fmtMoney(v) : '–'; })()}</td>
      <td class="num" data-label="Oficiální">${fmtMoney(r.off)}</td>
      <td class="num" data-label="Odhad"><b>${fmtMoney(r.est)}</b></td>
      <td class="num ${diff > 0 ? 'rz-over' : (diff < 0 ? 'rz-under' : '')}" data-label="Rozdíl">${diff ? (diff > 0 ? '+' : '') + fmtMoney(diff) : '–'}</td>
      <td class="num rz-paid" data-label="Zaplaceno">${r.paid ? fmtMoney(r.paid) + `<span class="sub rz-srcsub">${srcBreakdown(r.src)}</span>` : '–'}</td>
      <td class="num" data-label="Fakturováno">${(() => { const s = r.list.reduce((a, it) => a + invoicedOf(it.id).sum, 0); return s ? fmtMoney(s) : '–'; })()}</td>
      <td class="num" data-label="Zbývá zaplatit">${fmtMoney(r.rest)}</td>
      <td class="rz-sharecell" data-label="Podíl na odhadu"><div class="rz-share"><i style="width:${(r.est / maxEst * 100).toFixed(1)}%"></i></div><span>${pctTxt(r.est, G.est)}</span></td>
      ${limCol ? `<td class="num" data-label="% limitu">${pctTxt(r.est, L.total)}</td>` : ''}
    </tr>`;
  }).join('');
  const resRow = G.reserve > 0 ? `<tr class="rz-sum-lim"><td colspan="4">Rezerva na nepředvídané (${fmtPct(L.reservePct)} % z odhadu)</td><td class="num"><b>${fmtMoney(G.reserve)}</b></td>
      <td colspan="${limCol ? 6 : 5}">odhad s rezervou ${fmtMoney(G.need)}</td></tr>` : '';
  $('viewSouhrn').innerHTML = `<div class="tablewrap"><table class="rz-sumtbl">
    <thead><tr><th>Kategorie</th><th class="num">Položek</th><th class="num" title="Výchozí plán před zahájením stavby (pohled 📜 Výchozí plán)">Výchozí plán</th><th class="num">Oficiální</th><th class="num">Odhad</th><th class="num">Rozdíl</th>
      <th class="num">Zaplaceno</th><th class="num" title="Podle soupisů prací / faktur (pohled 🧾 Fakturace)">Fakturováno</th><th class="num">Zbývá zaplatit</th><th>Podíl na odhadu</th>${limCol ? '<th class="num">% limitu</th>' : ''}</tr></thead>
    <tbody>${tr}
    <tr class="sum"><td>Celkem</td><td class="num">${items.length - G.exN}</td><td class="num">${(() => { const p = basePlan(); if(!p) return '–'; const t = planTotals(p); return fmtMoney(t.all) + (t.unassigned ? `<span class="sub">z toho nenapojeno ${fmtMoney(t.unassigned)}</span>` : ''); })()}</td><td class="num">${fmtMoney(G.off)}</td><td class="num">${fmtMoney(G.est)}</td>
      <td class="num ${G.est > G.off ? 'rz-over' : (G.est < G.off ? 'rz-under' : '')}">${G.est !== G.off ? (G.est > G.off ? '+' : '') + fmtMoney(G.est - G.off) : '–'}</td>
      <td class="num rz-paid">${fmtMoney(G.paid)}${G.paid ? `<span class="sub rz-srcsub">${srcBreakdown({ hypo:G.hypo, vlastni:G.own, '':G.unk })}</span>` : ''}</td><td class="num">${(() => { const t = invTotals(); return t.assigned ? fmtMoney(t.assigned) + (t.unassigned ? `<span class="sub">+ nepřiřazeno ${fmtMoney(t.unassigned)}</span>` : '') : '–'; })()}</td><td class="num">${fmtMoney(Math.max(0, G.est - G.paid))}</td><td>100 %</td>
      ${limCol ? `<td class="num">${pctTxt(G.est, L.total)}</td>` : ''}</tr>
    ${resRow}
    ${limCol ? `<tr class="rz-sum-lim"><td colspan="4">Celkový limit (hypotéka ${fmtMoney(L.mortgage || 0)} + vlastní ${fmtMoney(L.own || 0)})</td>
      <td class="num"><b>${fmtMoney(L.total)}</b></td><td class="num ${L.total - G.need < 0 ? 'rz-over' : 'rz-under'}">${L.total - G.need < 0 ? '−' : '+'}${fmtMoney(Math.abs(L.total - G.need))}</td>
      <td colspan="5">${L.total - G.need < 0 ? '⚠️ přes limit' : 'volné do limitu'}${G.reserve > 0 ? ' (s rezervou)' : ''}</td></tr>` : ''}
    </tbody></table></div>
    <p class="note">Klikni na kategorii – otevře se v&nbsp;tabulce k&nbsp;úpravám.</p>`;
}

/* ---------- pohled: grafy ---------- */
function chartCard(title, sub, body, legend){
  return `<section class="rz-chart"><header><h3>${title}</h3>${sub ? `<p>${sub}</p>` : ''}${legend || ''}</header>${body}</section>`;
}
const legendPaid = `<div class="rz-legend"><span><i class="rz-s-paid"></i>Zaplaceno</span><span><i class="rz-s-rest"></i>Zbývá zaplatit</span></div>`;

function chartCategories(){
  const rows = categories.map(catTotals).sort((a, b) => b.est - a.est);
  const max = Math.max(1, ...rows.map(r => r.est)) * 1.16;   // místo pro popisek hodnoty za pruhem
  const body = rows.map(r => {
    const paidIn = Math.min(r.paid, r.est);
    const t = tip(`<b>${r.cat.icon} ${esc(r.cat.name)}</b><br>Odhad: ${fmtMoney(r.est)}<br>Oficiálně: ${fmtMoney(r.off)}<br>Zaplaceno: ${fmtMoney(r.paid)}<br>Zbývá: ${fmtMoney(r.rest)}${r.noPrice ? `<br><span class="rz-tip-warn">${r.noPrice} položek bez ceny</span>` : ''}`);
    return `<div class="rz-hbar"${t} data-goto-cat="${esc(r.cat.id)}">
      <span class="rz-hbar-lbl">${r.cat.icon} ${esc(r.cat.name)}</span>
      <span class="rz-hbar-track">${r.est > 0 ? `${paidIn > 0 ? `<i class="rz-s-paid" style="width:${(paidIn / max * 100).toFixed(2)}%"></i>` : ''}<i class="rz-s-rest" style="width:${((r.est - paidIn) / max * 100).toFixed(2)}%"></i>` : ''}
        <em>${r.est > 0 ? shortMoney(r.est) : 'bez ceny'}</em></span>
    </div>`;
  }).join('');
  return chartCard('Odhad podle kategorií', 'Seřazeno od nejdražší. Klik otevře kategorii v tabulce.', `<div class="rz-hbars">${body}</div>`, legendPaid);
}

function chartConfidence(){
  const groups = [
    { id:'paid',    label:'✅ Zaplaceno',             cls:'rz-s-paid', sum:0, n:0 },
    { id:'smlouva', label:'✍️ Smlouva / objednáno',   cls:'rz-s-c3',   sum:0, n:0 },
    { id:'nabidka', label:'📨 Nabídka',               cls:'rz-s-c2',   sum:0, n:0 },
    { id:'odhad',   label:'💭 Jen odhad',             cls:'rz-s-c1',   sum:0, n:0 },
  ];
  let noPrice = 0, total = 0;
  items.filter(inBudget).forEach(it => {
    const est = itemEstimateTotal(it) || 0;
    if(!hasPrice(it)){ noPrice++; return; }
    const paid = Math.min(paidOf(it), est), rest = est - paid;
    if(paid > 0){ groups[0].sum += paid; groups[0].n++; }
    if(rest > 0){ const g = groups.find(x => x.id === (it.stage || 'odhad')) || groups[3]; g.sum += rest; g.n++; }
    total += est;
  });
  if(!total) return chartCard('Jak jistý je rozpočet', '', '<p class="rz-chart-empty">Zatím žádná položka s&nbsp;cenou.</p>');
  const segs = groups.filter(g => g.sum > 0).map(g => `<i class="${g.cls}" style="width:${(g.sum / total * 100).toFixed(2)}%"${tip(`<b>${g.label}</b><br>${fmtMoney(g.sum)} · ${pctTxt(g.sum, total)}`)}></i>`).join('');
  const rows = groups.map(g => `<div class="rz-conf-row"><i class="${g.cls}"></i><span>${g.label}</span><b>${fmtMoney(g.sum)}</b><em>${pctTxt(g.sum, total)}</em></div>`).join('');
  return chartCard('Jak jistý je rozpočet', 'Rozdělení odhadu podle stavu ceny (stav nastavíš u položky). Čím víc „jen odhad", tím víc se může celková částka ještě pohnout.',
    `<div class="rz-conf-bar">${segs}</div><div class="rz-conf-rows">${rows}</div>${noPrice ? `<p class="rz-chart-foot">+ ${noPrice} položek zatím bez ceny.</p>` : ''}`);
}

function chartPlan(){
  const today = todayISO(), curM = monthKey(today);
  const planned = items.filter(it => inBudget(it) && it.planDate && remainingOf(it) > 0);
  const unplanned = items.filter(it => inBudget(it) && !it.planDate && remainingOf(it) > 0);
  const unSum = unplanned.reduce((s, it) => s + remainingOf(it), 0);
  const sub = 'Zbývající částky položek podle plánovaného termínu platby (nastavíš v detailu položky).';
  if(!planned.length) return chartCard('Plán plateb', sub, `<p class="rz-chart-empty">Zatím žádná položka nemá plánovaný termín platby. Otevři u&nbsp;položky
    <b>📄 Detail</b> a&nbsp;vyplň „Kdy se bude platit" – tady pak uvidíš, kolik peněz bude potřeba v&nbsp;kterém měsíci.</p>${unplanned.length ? `<p class="rz-chart-foot">Nezaplaceno bez termínu: ${unplanned.length} položek · ${fmtMoney(unSum)}</p>` : ''}`);
  const buckets = new Map();
  const late = planned.filter(it => it.planDate < today);
  planned.filter(it => it.planDate >= today).forEach(it => { const k = monthKey(it.planDate); if(!buckets.has(k)) buckets.set(k, []); buckets.get(k).push(it); });
  const lastM = [...buckets.keys()].sort().pop() || curM;
  const cols = [];
  if(late.length) cols.push({ key:'late', label:'po termínu', list:late, late:true });
  for(let d = new Date(curM + '-01T00:00'); monthKey(d.toLocaleDateString('sv-SE')) <= lastM && cols.length < 30; d.setMonth(d.getMonth() + 1)){
    const k = monthKey(d.toLocaleDateString('sv-SE'));
    cols.push({ key:k, label:monthLbl(k), list: buckets.get(k) || [] });
  }
  cols.forEach(c => { c.sum = c.list.reduce((s, it) => s + remainingOf(it), 0); });
  const max = Math.max(1, ...cols.map(c => c.sum)) * 1.18;
  const body = cols.map(c => {
    const t = c.list.length ? tip(`<b>${c.late ? 'Po plánovaném termínu' : c.label}</b> · ${fmtMoney(c.sum)}<br>${c.list.map(it => `${esc(it.name)}: ${fmtMoney(remainingOf(it))}`).join('<br>')}`) : '';
    return `<div class="rz-vcol${c.late ? ' late' : ''}"${t}><span class="rz-vbar-wrap">${c.sum ? `<em>${shortMoney(c.sum)}</em>` : ''}<i style="height:${(c.sum / max * 100).toFixed(1)}%"></i></span><small>${c.label}</small></div>`;
  }).join('');
  const sumPlanned = cols.reduce((s, c) => s + c.sum, 0);
  return chartCard('Plán plateb', sub, `<div class="rz-vbars" style="--n:${cols.length}">${body}</div>
    <p class="rz-chart-foot">Naplánováno ${fmtMoney(sumPlanned)}${late.length ? ` · <span class="rz-over">${late.length} po termínu</span>` : ''}${unplanned.length ? ` · bez termínu ${unplanned.length} položek (${fmtMoney(unSum)})` : ''}</p>`);
}

function chartDiff(){
  const rows = categories.map(catTotals).map(r => ({ ...r, diff: r.est - r.off })).filter(r => Math.round(r.diff) !== 0)
    .sort((a, b) => b.diff - a.diff);
  if(!rows.length) return chartCard('Odhad proti oficiálnímu rozpočtu', '', `<p class="rz-chart-empty">Odhady zatím přesně odpovídají oficiálnímu rozpočtu. Jakmile u&nbsp;položky doplníš
    cenu do sloupce <b>Kč/j. odhad</b>, uvidíš tady, kde se rozpočet prodražuje a&nbsp;kde šetří.</p>`);
  const max = Math.max(...rows.map(r => Math.abs(r.diff)));
  const body = rows.map(r => {
    const w = (Math.abs(r.diff) / max * 40).toFixed(2);   // max 40 % z poloviny – zbude místo na popisek
    const up = r.diff > 0;
    const t = tip(`<b>${r.cat.icon} ${esc(r.cat.name)}</b><br>Oficiálně: ${fmtMoney(r.off)}<br>Odhad: ${fmtMoney(r.est)}<br>${up ? 'Dražší o' : 'Levnější o'} ${fmtMoney(Math.abs(r.diff))}`);
    return `<div class="rz-dbar"${t}><span class="rz-hbar-lbl">${r.cat.icon} ${esc(r.cat.name)}</span>
      <span class="rz-dbar-track"><i class="${up ? 'rz-s-over' : 'rz-s-under'}" style="${up ? 'left:50%' : 'right:50%'};width:${w}%"></i>
      <em style="${up ? `left:calc(50% + ${w}% + 6px)` : `right:calc(50% + ${w}% + 6px)`}">${up ? '▲ +' : '▼ '}${shortMoney(r.diff)}</em></span></div>`;
  }).join('');
  return chartCard('Odhad proti oficiálnímu rozpočtu', '▲ dražší než v&nbsp;rozpočtu k&nbsp;hypotéce · ▼ levnější', `<div class="rz-hbars">${body}</div>`);
}

function chartTop(){
  const list = items.filter(inBudget).map(it => ({ it, est: itemEstimateTotal(it) || 0 })).filter(x => x.est > 0).sort((a, b) => b.est - a.est).slice(0, 10);
  if(!list.length) return chartCard('Nejdražší položky', '', '<p class="rz-chart-empty">Zatím žádná položka s&nbsp;cenou.</p>');
  const max = list[0].est * 1.16;
  const body = list.map(({ it, est }) => {
    const c = catOf(it.category), paidIn = Math.min(paidOf(it), est);
    const t = tip(`<b>${esc(it.name)}</b><br>${c ? c.icon + ' ' + esc(c.name) + '<br>' : ''}Odhad: ${fmtMoney(est)}<br>Zaplaceno: ${fmtMoney(paidOf(it))}`);
    return `<div class="rz-hbar"${t} data-open="${esc(it.id)}"><span class="rz-hbar-lbl">${c ? c.icon + ' ' : ''}${esc(it.name)}</span>
      <span class="rz-hbar-track">${paidIn > 0 ? `<i class="rz-s-paid" style="width:${(paidIn / max * 100).toFixed(2)}%"></i>` : ''}<i class="rz-s-rest" style="width:${((est - paidIn) / max * 100).toFixed(2)}%"></i><em>${shortMoney(est)}</em></span></div>`;
  }).join('');
  return chartCard('10 nejdražších položek', 'Podle aktuálního odhadu. Klik otevře detail položky.', `<div class="rz-hbars">${body}</div>`, legendPaid);
}

function allPayments(){
  const out = [];
  items.filter(inBudget).forEach(it => paymentsOf(it).forEach(p => out.push({ it, p, amount: Number(p.amount) || 0 })));
  return out.filter(x => x.amount > 0);
}

function chartPayments(width){
  const pays = allPayments();
  const dated = pays.filter(x => /^\d{4}-\d{2}-\d{2}$/.test(x.p.date || '')).sort((a, b) => a.p.date.localeCompare(b.p.date));
  const undated = pays.length - dated.length;
  const extras = items.filter(it => inBudget(it) && paidExtraOf(it) > 0);
  const extraNote = extras.length ? ` ${extras.length} ${extras.length === 1 ? 'položka je označená' : (extras.length < 5 ? 'položky jsou označené' : 'položek je označených')} „zaplaceno" bez rozpisu (${fmtMoney(extras.reduce((s, it) => s + paidExtraOf(it), 0))}) – v&nbsp;grafu chybí.` : '';
  const sub = 'Kumulativně podle data platby – celkem a z toho z hypotéky.' + extraNote;
  if(!dated.length) return chartCard('Platby v čase', sub, `<p class="rz-chart-empty">Zatím žádná platba s&nbsp;datem. Klikni v&nbsp;tabulce na
    <b>+ platba</b> u&nbsp;položky a&nbsp;zapiš, kolik a&nbsp;kdy odešlo.</p>`);
  const H = 250, padL = 64, padR = 18, padT = 18, padB = 30, W = Math.max(300, width);
  const t0 = new Date(dated[0].p.date).getTime() - 864e5 * 7;
  const t1 = Math.max(Date.now(), new Date(dated[dated.length - 1].p.date).getTime()) + 864e5 * 3;
  let cum = 0, cumH = 0;
  const pts = dated.map(x => { cum += x.amount; if(x.p.src === 'hypo') cumH += x.amount; return { ...x, t: new Date(x.p.date).getTime(), cum, cumH }; });
  const yMax = cum * 1.12 || 1;
  const x = t => padL + (t - t0) / (t1 - t0) * (W - padL - padR);
  const y = v => padT + (1 - v / yMax) * (H - padT - padB);
  const stepPath = key => {
    let d = `M${x(t0).toFixed(1)},${y(0).toFixed(1)}`, prev = 0;
    pts.forEach(p => { d += ` L${x(p.t).toFixed(1)},${y(prev).toFixed(1)} L${x(p.t).toFixed(1)},${y(p[key]).toFixed(1)}`; prev = p[key]; });
    return { d: d + ` L${x(t1).toFixed(1)},${y(prev).toFixed(1)}`, last: prev };
  };
  const all = stepPath('cum'), hyp = stepPath('cumH');
  const area = all.d + ` L${x(t1).toFixed(1)},${y(0).toFixed(1)} Z`;
  const ticks = [0, .25, .5, .75, 1].map(f => yMax / 1.12 * f);
  const grid = ticks.map(v => `<line x1="${padL}" x2="${W - padR}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}" class="rz-grid"/>
    <text x="${padL - 8}" y="${(y(v) + 4).toFixed(1)}" text-anchor="end" class="rz-axis">${shortMoney(v)}</text>`).join('');
  const months = [];
  const dm = new Date(t0); dm.setDate(1); dm.setMonth(dm.getMonth() + 1);
  const span = (t1 - t0) / 864e5, step = span > 900 ? 6 : (span > 420 ? 3 : (span > 160 ? 2 : 1));
  for(; dm.getTime() < t1; dm.setMonth(dm.getMonth() + step)){
    months.push(`<text x="${x(dm.getTime()).toFixed(1)}" y="${H - 8}" text-anchor="middle" class="rz-axis">${dm.getMonth() + 1}/${String(dm.getFullYear()).slice(2)}</text>`);
  }
  const dots = pts.map(p => `<g${tip(`<b>${esc(p.it.name)}</b><br>${fmtDate(p.p.date, { year:true })}: ${fmtMoney(p.amount)} · ${srcInfo(p.p.src).icon} ${srcInfo(p.p.src).label}${p.p.note ? '<br>' + esc(p.p.note) : ''}<br>Celkem zaplaceno: ${fmtMoney(p.cum)}`)} data-open="${esc(p.it.id)}" data-tab="platby">
    <circle cx="${x(p.t).toFixed(1)}" cy="${y(p.cum).toFixed(1)}" r="14" class="rz-hit"/>
    <circle cx="${x(p.t).toFixed(1)}" cy="${y(p.cum).toFixed(1)}" r="4.5" class="rz-dot"/></g>`).join('');
  const last = pts[pts.length - 1];
  const svg = `<svg class="rz-svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="Kumulativní platby, celkem ${fmtMoney(last.cum)}, z hypotéky ${fmtMoney(hyp.last)}">
    ${grid}<line x1="${padL}" x2="${W - padR}" y1="${y(0)}" y2="${y(0)}" class="rz-base"/>${months.join('')}
    <path d="${area}" class="rz-area"/>${hyp.last > 0 ? `<path d="${hyp.d}" class="rz-line2"/>` : ''}<path d="${all.d}" class="rz-line"/>${dots}
    <text x="${Math.min(W - padR, x(last.t) + 8).toFixed(1)}" y="${(y(last.cum) - 10).toFixed(1)}" text-anchor="${x(last.t) > W - 140 ? 'end' : 'start'}" class="rz-endlbl">${fmtMoney(last.cum)}</text>
  </svg>`;
  const legend = `<div class="rz-legend"><span><i class="rz-s-paid"></i>Celkem zaplaceno</span>${hyp.last > 0 ? '<span><i class="rz-s-rest"></i>Z hypotéky</span>' : ''}</div>`;
  return chartCard('Platby v čase', sub + (undated ? ` ${undated} ${undated === 1 ? 'platba nemá' : 'plateb nemá'} datum a&nbsp;v&nbsp;grafu chybí.` : ''), `<div class="rz-svgwrap">${svg}</div>`, legend);
}

function chartMissing(){
  const rows = categories.map(catTotals).filter(r => r.noPrice);
  if(!rows.length) return chartCard('Kde chybí cena', '', '<p class="rz-chart-empty">✅ Všechny položky mají cenu.</p>');
  const body = rows.map(r => `<div class="rz-miss"><button type="button" class="rz-linkbtn" data-goto-cat="${esc(r.cat.id)}" data-goto-filter="bezceny">${r.cat.icon} ${esc(r.cat.name)}</button>
    <div>${r.counted.filter(it => !hasPrice(it)).map(it => `<button type="button" class="chip" data-open="${esc(it.id)}">${esc(it.name)}</button>`).join(' ')}</div></div>`).join('');
  return chartCard('Kde chybí cena', 'Dokud tyhle položky nemají cenu, je celkový odhad podhodnocený.', `<div class="rz-misslist">${body}</div>`);
}

function renderCharts(){
  const host = $('viewGrafy');
  host.innerHTML = `<div class="rz-charts">${chartCategories()}${chartConfidence()}<div class="rz-chart-ph" id="payPh"></div>${chartPlan()}${chartDiff()}${chartTop()}${chartMissing()}</div>`;
  const ph = $('payPh');
  const w = ph.getBoundingClientRect().width - 34;
  ph.outerHTML = chartPayments(w);
}

/* ---------- fakturace: soupisy prací / faktury od zhotovitele ----------
   Další úroveň evidence pod položkami rozpočtu: soupis (doklad) má řádky a každý řádek jde přiřadit
   k položce rozpočtu (`line.item`). `suggest` + `why` = návrh přiřazení (přijme se jedním klikem). */
const lineAmount = l => { const a = Number(l.amount); return isFinite(a) && l.amount !== null && l.amount !== '' ? a : 0; };
const isHzs = l => /^h(zs|od)/i.test(String(l.unit || '').trim());
const lineItem = l => (l.item && items.some(i => i.id === l.item)) ? l.item : '';   // přiřazení k už smazané položce se bere jako nepřiřazené
function invoicedOf(itemId){
  const out = { sum:0, lines:[] };
  invoices.forEach(s => (s.lines || []).forEach(l => { if(l.item === itemId){ out.sum += lineAmount(l); out.lines.push({ inv:s, line:l }); } }));
  return out;
}
function invTotals(){
  let total = 0, assigned = 0, unassigned = 0, hzsH = 0, hzsKc = 0, docs = 0;
  invoices.forEach(s => { docs += Number(s.total) || 0; (s.lines || []).forEach(l => {
    const a = lineAmount(l); total += a; if(lineItem(l)) assigned += a; else unassigned += a;
    if(isHzs(l)){ hzsH += Number(l.qty) || 0; hzsKc += a; } }); });
  return { total, assigned, unassigned, hzsH, hzsKc, docs };
}
const invSel = new Map();          // id soupisu → Set vybraných řádků (pro hromadné přiřazení)
const invOpen = new Set();         // které soupisy jsou rozbalené (pamatuje si prohlížeč)
const INV_OPEN_KEY = 'rdmodrice-rozpocet-soupisy-otevrene';
try { (JSON.parse(localStorage.getItem(INV_OPEN_KEY)) || []).forEach(x => invOpen.add(x)); } catch(e){}
let invOnlyFree = false;
const itemName = id => { const it = items.find(i => i.id === id); return it ? it.name : ''; };
function itemOptionsHTML(selected, { empty = '— nepřiřazeno —' } = {}){
  return `<option value="">${empty}</option>` + categories.map(c => {
    const list = items.filter(i => i.category === c.id); if(!list.length) return '';
    return `<optgroup label="${esc(c.icon + ' ' + c.name)}">${list.map(i => `<option value="${esc(i.id)}"${i.id === selected ? ' selected' : ''}>${esc(i.name)}${inBudget(i) ? '' : ' (mimo rozpočet)'}</option>`).join('')}</optgroup>`;
  }).join('');
}
const numIn = v => (v == null || v === '') ? '' : String(v);

function invLineRow(s, l){
  const sel = invSel.get(s.id) || new Set();
  const sug = !lineItem(l) && l.suggest && items.some(i => i.id === l.suggest);
  const k = f => `data-k="inv|${esc(s.id)}|${esc(l.id)}|${f}"`;
  const a = l.amount === null || l.amount === '' || l.amount === undefined ? null : Number(l.amount);
  return `<tr class="${lineItem(l) ? 'is-set' : 'is-free'}${isHzs(l) ? ' is-hzs' : ''}">
    <td class="rz-inv-chk"><input type="checkbox" data-invsel="${esc(s.id)}" data-line="${esc(l.id)}"${sel.has(l.id) ? ' checked' : ''} aria-label="Vybrat řádek"></td>
    <td><input type="text" ${k('when')} data-inv="${esc(s.id)}" data-line="${esc(l.id)}" data-lf="when" value="${esc(l.when || '')}" placeholder="kdy"></td>
    <td><input type="text" ${k('text')} data-inv="${esc(s.id)}" data-line="${esc(l.id)}" data-lf="text" value="${esc(l.text || '')}" placeholder="popis práce / materiálu" title="${esc(l.text || '')}">
      ${l.note || l.why ? `<span class="rz-inv-why" title="${esc(l.why || '')}">${l.note ? esc(l.note) : ''}${l.note && l.why && !sug ? ' · ' : ''}${l.why && !sug ? 'ℹ️ ' + esc(l.why) : ''}</span>` : ''}</td>
    <td><input type="text" ${k('unit')} data-inv="${esc(s.id)}" data-line="${esc(l.id)}" data-lf="unit" value="${esc(l.unit || '')}" placeholder="MJ" class="rz-inv-unit"></td>
    <td class="num"><input type="number" step="any" ${k('qty')} data-inv="${esc(s.id)}" data-line="${esc(l.id)}" data-lf="qty" value="${numIn(l.qty)}" placeholder="–"></td>
    <td class="num"><input type="number" step="any" ${k('price')} data-inv="${esc(s.id)}" data-line="${esc(l.id)}" data-lf="price" value="${numIn(l.price)}" placeholder="–"></td>
    <td class="num"><input type="number" step="any" ${k('amount')} data-inv="${esc(s.id)}" data-line="${esc(l.id)}" data-lf="amount" value="${a == null ? '' : a}" placeholder="–" title="Částka (bez částky se řádek nepočítá)" class="rz-inv-amt"></td>
    <td class="rz-inv-item">
      <select ${k('item')} data-inv="${esc(s.id)}" data-line="${esc(l.id)}" data-lf="item" title="Ke které části stavby (položce rozpočtu) řádek patří">${itemOptionsHTML(lineItem(l))}</select>
      ${sug ? `<button type="button" class="rz-inv-sug" data-invsug="${esc(s.id)}" data-line="${esc(l.id)}" title="${esc(l.why || 'Návrh přiřazení')}">💡 ${esc(itemName(l.suggest))} <b>✓</b></button>` : ''}
    </td>
    <td class="rz-inv-act">
      <button type="button" class="rz-icon-btn" data-invsplit="${esc(s.id)}" data-line="${esc(l.id)}" title="Rozdělit řádek (např. fakturu materiálu na víc částí stavby)">✂</button>
      <button type="button" class="rz-icon-btn danger" data-invdelline="${esc(s.id)}" data-line="${esc(l.id)}" title="Smazat řádek" aria-label="Smazat řádek">🗑</button>
    </td>
  </tr>`;
}

function invCardHTML(s){
  const lines = s.lines || [];
  const sum = lines.reduce((a, l) => a + lineAmount(l), 0);
  const asg = lines.filter(l => lineItem(l)).reduce((a, l) => a + lineAmount(l), 0);
  const nFree = lines.filter(l => !lineItem(l) && lineAmount(l)).length;
  const nSug = lines.filter(l => !lineItem(l) && l.suggest && items.some(i => i.id === l.suggest)).length;
  const doc = Number(s.total) || 0, diff = doc ? sum - doc : 0;
  const hz = lines.filter(isHzs), hzH = hz.reduce((a, l) => a + (Number(l.qty) || 0), 0), hzK = hz.reduce((a, l) => a + lineAmount(l), 0);
  const open = invOpen.has(s.id);
  const sel = invSel.get(s.id) || new Set();
  const shown = invOnlyFree ? lines.filter(l => !lineItem(l)) : lines;
  // součty po položkách rozpočtu
  const byItem = new Map(); lines.forEach(l => { if(!lineItem(l)) return; byItem.set(l.item, (byItem.get(l.item) || 0) + lineAmount(l)); });
  return `<section class="rz-inv${open ? ' open' : ''}" id="inv-${esc(s.id)}">
    <header class="rz-inv-head" data-invtoggle="${esc(s.id)}">
      <span class="rz-inv-caret" aria-hidden="true">${open ? '▾' : '▸'}</span>
      <div class="rz-inv-title"><b>${esc(s.title || 'Soupis')}</b><small>${s.date ? fmtDate(s.date, { year:true }) : ''}${s.supplier ? ' · ' + esc(s.supplier) : ''} · ${lines.length} řádků</small></div>
      <div class="rz-inv-sums">
        <span>Celkem <b>${fmtMoney(sum)}</b></span>
        ${(() => { const pd = paidToInv(s.id), due = (doc || sum) - pd; return `<span class="${pd && due <= 0.5 ? 'rz-under' : (pd ? 'rz-over' : '')}" title="Podle odchozích převodů v pohledu 💸 Peníze">💸 ${pd ? (due > 0.5 ? `uhrazeno ${fmtMoney(pd)} · zbývá ${fmtMoney(due)}` : (due < -0.5 ? `přeplaceno o ${fmtMoney(-due)}` : '✓ uhrazeno')) : 'zatím neuhrazeno'}</span>`; })()}
        <span class="${nFree ? 'rz-over' : 'rz-under'}">${nFree ? `nepřiřazeno ${fmtMoney(sum - asg)} (${nFree} ř.)` : '✅ vše přiřazeno'}</span>
        ${doc && Math.abs(diff) >= 1 ? `<span class="rz-over" title="Součet řádků se liší od částky na dokladu">⚠️ proti dokladu ${diff > 0 ? '+' : '−'}${fmtMoney(Math.abs(diff))}</span>` : (doc ? '<span class="rz-under" title="Součet řádků sedí s dokladem">✓ sedí s dokladem</span>' : '')}
      </div>
    </header>
    ${open ? `<div class="rz-inv-body">
      <div class="rz-inv-meta">
        <label>Název <input type="text" data-k="invh|${esc(s.id)}|title" data-invh="${esc(s.id)}" data-if="title" value="${esc(s.title || '')}"></label>
        <label>Datum <input type="date" data-k="invh|${esc(s.id)}|date" data-invh="${esc(s.id)}" data-if="date" value="${esc(s.date || '')}"></label>
        <label>Zhotovitel <input type="text" data-k="invh|${esc(s.id)}|supplier" data-invh="${esc(s.id)}" data-if="supplier" value="${esc(s.supplier || '')}"></label>
        <label>Celkem dle dokladu (Kč) <input type="number" step="any" data-k="invh|${esc(s.id)}|total" data-invh="${esc(s.id)}" data-if="total" value="${numIn(s.total)}"></label>
        <label class="rz-inv-wide">Odkaz na sken / fakturu <input type="url" data-k="invh|${esc(s.id)}|link" data-invh="${esc(s.id)}" data-if="link" value="${esc(s.link || '')}" placeholder="odkaz na fotku nebo PDF (Drive)…">${s.link ? ` <a href="${esc(s.link)}" target="_blank" rel="noopener">🔗</a>` : ''}</label>
        <label class="rz-inv-wide">Poznámka <input type="text" data-k="invh|${esc(s.id)}|note" data-invh="${esc(s.id)}" data-if="note" value="${esc(s.note || '')}"></label>
      </div>
      ${hz.length ? `<p class="rz-inv-hzs">⏱ Práce v hodinové sazbě (HZS): <b>${String(hzH).replace('.', ',')} h</b> = <b>${fmtMoney(hzK)}</b> (${pctTxt(hzK, sum)} soupisu)${hzH ? ` · průměr ${fmtMoney(hzK / hzH)}/h` : ''}</p>` : ''}
      <div class="rz-inv-bulk">
        ${sel.size ? `<b>${sel.size} vybráno</b> → přiřadit k: <select data-invbulk="${esc(s.id)}">${itemOptionsHTML('', { empty:'— vyber položku —' })}</select>
          <button type="button" class="btn" data-invbulkgo="${esc(s.id)}">Přiřadit</button> <button type="button" class="rz-linkbtn" data-invselnone="${esc(s.id)}">zrušit výběr</button>`
        : `<span class="rz-muted">Zaškrtni víc řádků a přiřaď je najednou.</span>`}
        ${nSug ? `<button type="button" class="btn" data-invsugall="${esc(s.id)}" title="Přijmout všechny návrhy přiřazení (💡) v tomto soupisu">💡 Přijmout návrhy (${nSug})</button>` : ''}
      </div>
      <div class="tablewrap"><table class="rz-invtbl">
        <colgroup><col style="width:34px"><col style="width:134px"><col><col style="width:64px"><col style="width:84px"><col style="width:96px"><col style="width:112px"><col style="width:300px"><col style="width:64px"></colgroup>
        <thead><tr><th><input type="checkbox" data-invselall="${esc(s.id)}" aria-label="Vybrat vše"${sel.size && sel.size === shown.length ? ' checked' : ''}></th><th>Kdy</th><th>Popis</th><th>MJ</th><th class="num">Množství</th><th class="num">Kč/MJ</th><th class="num">Částka</th><th>Část stavby (položka rozpočtu)</th><th></th></tr></thead>
        <tbody>${shown.map(l => invLineRow(s, l)).join('') || `<tr><td colspan="9" class="rz-chart-empty">${invOnlyFree ? 'Všechny řádky jsou přiřazené. ✅' : 'Zatím žádné řádky.'}</td></tr>`}</tbody>
        <tfoot><tr class="rz-inv-add"><td></td><td colspan="8"><input type="text" data-invadd="${esc(s.id)}" placeholder="+ Přidat řádek (popis, Enter)…" data-k="invadd|${esc(s.id)}" data-keepval="1"></td></tr>
          <tr class="sum"><td></td><td colspan="5">Součet řádků${doc ? ` · doklad ${fmtMoney(doc)}` : ''}</td><td class="num">${fmtMoney(sum)}</td><td colspan="2">přiřazeno ${fmtMoney(asg)} · nepřiřazeno ${fmtMoney(sum - asg)}</td></tr></tfoot>
      </table></div>
      ${byItem.size ? `<div class="rz-inv-byitem"><b>Rozpad podle částí stavby:</b> ${[...byItem].sort((a, b) => b[1] - a[1]).map(([id, v]) => `<button type="button" class="chip" data-open="${esc(id)}" data-tab="fakturace">${esc(itemName(id) || '?')} · ${fmtMoney(v)}</button>`).join(' ')}</div>` : ''}
      <div class="rz-inv-foot"><button type="button" class="rz-icon-btn danger" data-invdel="${esc(s.id)}">🗑 Smazat celý soupis</button></div>
    </div>` : ''}
  </section>`;
}

function renderInvoices(){
  const host = $('viewFakturace');
  const t = invTotals();
  keepFocus(host, () => {
    host.innerHTML = `
    <div class="rz-inv-top">
      <div class="stats rz-inv-stats">
        <div class="stat"><b>${fmtMoney(t.total)}</b><span>Vyfakturováno celkem (${invoices.length} ${invoices.length === 1 ? 'soupis' : (invoices.length > 1 && invoices.length < 5 ? 'soupisy' : 'soupisů')})</span></div>
        <div class="stat"><b class="rz-under">${fmtMoney(t.assigned)}</b><span>Přiřazeno k položkám rozpočtu</span></div>
        <div class="stat"><b class="${t.unassigned ? 'rz-over' : ''}">${fmtMoney(t.unassigned)}</b><span>Nepřiřazeno</span></div>
        <div class="stat"><b>${String(Math.round(t.hzsH * 10) / 10).replace('.', ',')} h</b><span>Práce v HZS · ${fmtMoney(t.hzsKc)}</span></div>
      </div>
      <details class="helpbox"><summary>💡 K čemu je Fakturace</summary><p>Sem patří soupisy prací a faktury od zhotovitele (stavitele) – řádek po řádku, jak jsou na dokladu.
        Každý řádek přiřadíš ke konkrétní <b>položce rozpočtu</b> (části stavby) a u položky pak uvidíš, kolik na ni bylo opravdu vyfakturováno
        (štítek 🧾 v tabulce, záložka Fakturace v Detailu, sloupec ve Souhrnu). Víc řádků přiřadíš najednou zaškrtnutím. Souhrnnou fakturu materiálu
        (např. Stavmat) můžeš tlačítkem ✂ rozdělit na víc částí. 💡 u řádku je návrh přiřazení – přijmeš ho klikem na ✓.
        Fakturace je evidence <b>toho, co zhotovitel účtoval</b>; samotné úhrady dál zapisuj u položek jako platby.</p></details>
    </div>
    <div class="rz-inv-tools">
      <form class="rz-inv-new" id="invNew">
        <b>+ Nový soupis / faktura</b>
        <input type="text" name="title" placeholder="název (např. Soupis prací 3)" required>
        <input type="date" name="date" value="${todayISO()}">
        <input type="text" name="supplier" placeholder="zhotovitel" value="${esc((invoices[invoices.length - 1] || {}).supplier || '')}">
        <input type="number" step="any" name="total" placeholder="celkem dle dokladu Kč">
        <button class="btn primary" type="submit">Založit</button>
      </form>
      <label class="rz-inv-onlyfree"><input type="checkbox" id="invOnlyFree"${invOnlyFree ? ' checked' : ''}> jen nepřiřazené řádky</label>
    </div>
    ${invoices.length ? invoices.slice().reverse().map(invCardHTML).join('') : '<p class="rz-chart-empty">Zatím žádný soupis. Založ první formulářem výše.</p>'}`;
  });
}

const newLineId = () => 'r' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
async function saveLines(s, lines, logEntries){
  try { await backend.updateInvoice(s.id, { lines }); }
  catch(err){ console.error(err); alert('Uložení soupisu se nepodařilo.'); return; }
  (logEntries || []).forEach(e => log(e));
}
const lineDesc = (s, l) => `„${l.text || 'řádek'}“${lineAmount(l) ? ' (' + fmtMoney(lineAmount(l)) + ')' : ''} ze soupisu „${s.title || ''}“`;
function assignLog(s, l, from, to){
  const out = [];
  if(from) out.push({ item:from, name:itemName(from), field:'invoice', to:'odebrán řádek ' + lineDesc(s, l) });
  if(to) out.push({ item:to, name:itemName(to), field:'invoice', to:'přiřazen řádek ' + lineDesc(s, l) });
  return out;
}
async function assignLines(s, ids, itemId){
  const logsOut = [];
  const lines = (s.lines || []).map(l => {
    if(!ids.has(l.id) || (l.item || '') === (itemId || '')) return l;
    logsOut.push(...assignLog(s, l, l.item, itemId));
    return { ...l, item: itemId || '' };
  });
  await saveLines(s, lines, logsOut);
}

const invHost = $('viewFakturace');
invHost.addEventListener('submit', async e => {
  if(e.target.id !== 'invNew') return;
  e.preventDefault();
  const f = e.target;
  const o = { title: f.title.value.trim(), date: f.date.value || todayISO(), supplier: f.supplier.value.trim(), total: f.total.value === '' ? null : Number(f.total.value),
    note:'', link:'', lines:[], ts: Date.now(), by: myName() || '' };
  if(!o.title) return;
  try {
    const ref = await backend.addInvoice(o);
    const id = (ref && ref.id) || o.id; if(id){ invOpen.add(id); try { localStorage.setItem(INV_OPEN_KEY, JSON.stringify([...invOpen])); } catch(err){} }
    log({ item:'', name:o.title, field:'invoice', to:'založen soupis' + (o.total ? ' (' + fmtMoney(o.total) + ')' : '') });
    render();
  } catch(err){ console.error(err); alert('Založení soupisu se nepodařilo.'); }
});
invHost.addEventListener('click', async e => {
  const tg = e.target.closest('[data-invtoggle]');
  if(tg && !e.target.closest('input, select, button, a')){
    const id = tg.dataset.invtoggle; if(invOpen.has(id)) invOpen.delete(id); else invOpen.add(id);
    try { localStorage.setItem(INV_OPEN_KEY, JSON.stringify([...invOpen])); } catch(err){}
    render(); return;
  }
  const S = id => invoices.find(x => x.id === id);
  let b;
  if((b = e.target.closest('[data-invsug]'))){
    const s = S(b.dataset.invsug), l = s && (s.lines || []).find(x => x.id === b.dataset.line); if(!l) return;
    await assignLines(s, new Set([l.id]), l.suggest); return;
  }
  if((b = e.target.closest('[data-invsugall]'))){
    const s = S(b.dataset.invsugall); if(!s) return;
    const logsOut = [];
    const lines = (s.lines || []).map(l => { if(lineItem(l) || !l.suggest || !items.some(i => i.id === l.suggest)) return l; logsOut.push(...assignLog(s, l, '', l.suggest)); return { ...l, item:l.suggest }; });
    await saveLines(s, lines, logsOut); return;
  }
  if((b = e.target.closest('[data-invbulkgo]'))){
    const s = S(b.dataset.invbulkgo); const sel = invSel.get(s.id); const to = invHost.querySelector(`[data-invbulk="${CSS.escape(s.id)}"]`).value;
    if(!sel || !sel.size) return; if(!to && !confirm('Zrušit přiřazení vybraných řádků?')) return;
    await assignLines(s, sel, to); invSel.delete(s.id); render(); return;
  }
  if((b = e.target.closest('[data-invselnone]'))){ invSel.delete(b.dataset.invselnone); render(); return; }
  if((b = e.target.closest('[data-invsplit]'))){
    const s = S(b.dataset.invsplit); const lines = (s.lines || []).slice(); const i = lines.findIndex(x => x.id === b.dataset.line); if(i < 0) return;
    const l = lines[i], a = lineAmount(l);
    const v = prompt(`Kolik Kč z řádku „${l.text}“ (${fmtMoney(a)}) oddělit do nového řádku? Původní řádek se o tuto částku sníží.`, a ? String(Math.round(a / 2)) : '');
    if(v == null) return; const part = Number(String(v).replace(/\s/g, '').replace(',', '.')); if(!isFinite(part) || part <= 0) return;
    lines[i] = { ...l, amount: Math.round((a - part) * 100) / 100, qty: l.qty, price: null };
    lines.splice(i + 1, 0, { ...l, id:newLineId(), amount: part, price: null, item:'', suggest: l.item || l.suggest || '', note: (l.note ? l.note + ' · ' : '') + 'část rozděleného řádku' });
    await saveLines(s, lines); return;
  }
  if((b = e.target.closest('[data-invdelline]'))){
    const s = S(b.dataset.invdelline); const l = (s.lines || []).find(x => x.id === b.dataset.line); if(!l) return;
    if(!confirm('Smazat řádek „' + (l.text || '') + '“?')) return;
    await saveLines(s, s.lines.filter(x => x.id !== l.id), l.item ? assignLog(s, l, l.item, '') : []); return;
  }
  if((b = e.target.closest('[data-invdel]'))){
    const s = S(b.dataset.invdel); if(!s) return;
    if(!confirm(`Smazat celý soupis „${s.title}“ (${(s.lines || []).length} řádků)? Přiřazení k položkám se tím zruší.`)) return;
    try { await backend.removeInvoice(s.id); log({ item:'', name:s.title, field:'invoice', to:'smazán soupis' }); } catch(err){ console.error(err); alert('Smazání se nepodařilo.'); }
  }
});
invHost.addEventListener('change', async e => {
  const el = e.target;
  if(el.id === 'invOnlyFree'){ invOnlyFree = el.checked; render(); return; }
  if(el.dataset.invsel){
    const set = invSel.get(el.dataset.invsel) || new Set(); if(el.checked) set.add(el.dataset.line); else set.delete(el.dataset.line);
    invSel.set(el.dataset.invsel, set); render(); return;
  }
  if(el.dataset.invselall){
    const s = invoices.find(x => x.id === el.dataset.invselall); const shown = invOnlyFree ? (s.lines || []).filter(l => !lineItem(l)) : (s.lines || []);
    invSel.set(s.id, el.checked ? new Set(shown.map(l => l.id)) : new Set()); render(); return;
  }
  if(el.dataset.invbulk) return;
  if(el.dataset.invh){
    const s = invoices.find(x => x.id === el.dataset.invh); if(!s) return;
    const f = el.dataset.if; let v = el.value.trim();
    if(f === 'total') v = v === '' ? null : Number(v);
    try { await backend.updateInvoice(s.id, { [f]: v }); } catch(err){ console.error(err); alert('Uložení se nepodařilo.'); }
    return;
  }
  if(el.dataset.inv && el.dataset.line){
    const s = invoices.find(x => x.id === el.dataset.inv); if(!s) return;
    const f = el.dataset.lf;
    const lines = (s.lines || []).map(l => ({ ...l }));
    const l = lines.find(x => x.id === el.dataset.line); if(!l) return;
    const before = l.item || '';
    if(f === 'qty' || f === 'price' || f === 'amount'){
      const v = el.value === '' ? null : Number(el.value); l[f] = v != null && isFinite(v) ? v : null;
      if(f !== 'amount' && l.qty != null && l.price != null) l.amount = Math.round(l.qty * l.price * 100) / 100;
    } else l[f] = el.value.trim();
    await saveLines(s, lines, f === 'item' ? assignLog(s, l, before, l.item) : []);
  }
});
invHost.addEventListener('keydown', async e => {
  const el = e.target;
  if(e.key === 'Enter' && el.dataset.invadd){
    e.preventDefault();
    const text = el.value.trim(); if(!text) return;
    const s = invoices.find(x => x.id === el.dataset.invadd); if(!s) return;
    el.value = '';
    await saveLines(s, [...(s.lines || []), { id:newLineId(), when:'', text, unit:'', qty:null, price:null, amount:null, item:'', suggest:'', why:'', note:'' }]);
  } else if(e.key === 'Enter' && el.matches('input[data-inv], input[data-invh]')) el.blur();
});

/* ---------- peníze: čerpání hypotéky a odchozí převody ----------
   `moves` (kolekce rozpocet_pohyby): kind 'cerpani' = čerpání hypotéky z banky, 'prevod' = odchozí platba.
   Převod se přiřazuje (i rozděleně) k soupisu prací (`inv:<id>`) nebo k položce rozpočtu (`item:<id>`).
   Kontroly porovnávají čerpání ↔ převody z hypotéky, soupisy ↔ úhrady a položky ↔ doložené převody. */
const isDraw = m => m.kind === 'cerpani', isTr = m => m.kind === 'prevod';
const allocOf = m => Array.isArray(m.alloc) ? m.alloc : [];
const allocSum = m => allocOf(m).reduce((a, x) => a + (Number(x.amount) || 0), 0);
function paidToInv(invId){ let s = 0; moves.filter(isTr).forEach(m => allocOf(m).forEach(x => { if(x.to === 'inv:' + invId) s += Number(x.amount) || 0; })); return s; }
function evidencedOf(itemId){
  let direct = 0; moves.filter(isTr).forEach(m => allocOf(m).forEach(x => { if(x.to === 'item:' + itemId) direct += Number(x.amount) || 0; }));
  let share = 0;
  invoices.forEach(s => {
    const pd = paidToInv(s.id); if(!pd) return;
    const lines = s.lines || [], tot = lines.reduce((a, l) => a + lineAmount(l), 0); if(!tot) return;
    const mine = lines.filter(l => l.item === itemId).reduce((a, l) => a + lineAmount(l), 0);
    share += pd * mine / tot;
  });
  return { direct, share, total: direct + share };
}
function moneyTotals(){
  const draws = moves.filter(isDraw), trs = moves.filter(isTr);
  const drawn = draws.reduce((a, m) => a + (Number(m.amount) || 0), 0);
  let paid = 0, paidHypo = 0, paidOwn = 0, paidUnk = 0, free = 0;
  trs.forEach(m => { const a = Number(m.amount) || 0; paid += a;
    if(m.src === 'hypo') paidHypo += a; else if(m.src === 'vlastni') paidOwn += a; else paidUnk += a;
    free += Math.max(0, a - allocSum(m)); });
  return { draws, trs, drawn, paid, paidHypo, paidOwn, paidUnk, free };
}
function targetLabel(to){
  if(!to) return '';
  const [k, id] = to.split(':');
  if(k === 'inv'){ const s = invoices.find(x => x.id === id); return s ? '🧾 ' + (s.title || 'soupis') : '🧾 (smazaný soupis)'; }
  const it = items.find(x => x.id === id); return it ? it.name : '(smazaná položka)';
}
function targetOptionsHTML(sel){
  return `<option value="">— nepřiřazeno —</option>` +
    (invoices.length ? `<optgroup label="🧾 Soupisy prací / faktury">${invoices.map(s => `<option value="inv:${esc(s.id)}"${sel === 'inv:' + s.id ? ' selected' : ''}>${esc(s.title || 'soupis')} (${fmtMoney(Number(s.total) || (s.lines || []).reduce((a, l) => a + lineAmount(l), 0))})</option>`).join('')}</optgroup>` : '') +
    categories.map(c => { const list = items.filter(i => i.category === c.id); if(!list.length) return '';
      return `<optgroup label="${esc(c.icon + ' ' + c.name)}">${list.map(i => `<option value="item:${esc(i.id)}"${sel === 'item:' + i.id ? ' selected' : ''}>${esc(i.name)}</option>`).join('')}</optgroup>`; }).join('');
}
const srcSel = (m) => `<select data-mv="${esc(m.id)}" data-mf="src" data-k="mv|${esc(m.id)}|src" class="rz-mv-src src-${m.src || 'none'}">${PAY_SRC.map(x => `<option value="${x.id}"${(m.src || '') === x.id ? ' selected' : ''}>${x.icon} ${x.id ? (x.id === 'hypo' ? 'z hypotéky' : 'z vlastních') : 'neurčeno'}</option>`).join('')}</select>`;

function trRow(m){
  const al = allocOf(m), a = Number(m.amount) || 0, rest = a - allocSum(m);
  return `<tr class="${al.length && Math.abs(rest) < 0.5 ? 'is-set' : 'is-free'}">
    <td><input type="date" data-mv="${esc(m.id)}" data-mf="date" data-k="mv|${esc(m.id)}|date" value="${esc(m.date || '')}"></td>
    <td><input type="text" data-mv="${esc(m.id)}" data-mf="who" data-k="mv|${esc(m.id)}|who" value="${esc(m.who || '')}" placeholder="příjemce"></td>
    <td class="num"><input type="number" step="any" data-mv="${esc(m.id)}" data-mf="amount" data-k="mv|${esc(m.id)}|amount" value="${numIn(m.amount)}" class="rz-inv-amt"></td>
    <td>${srcSel(m)}</td>
    <td class="rz-mv-alloc">
      ${(al.length ? al : [{ to:'', amount:a }]).map((x, i) => `<div class="rz-mv-arow">
        <select data-mv="${esc(m.id)}" data-ai="${i}" data-af="to" data-k="mv|${esc(m.id)}|a${i}to">${targetOptionsHTML(x.to || '')}</select>
        ${al.length > 1 ? `<input type="number" step="any" data-mv="${esc(m.id)}" data-ai="${i}" data-af="amount" data-k="mv|${esc(m.id)}|a${i}am" value="${numIn(x.amount)}" title="Kolik z převodu jde na tento účel">
          <button type="button" class="rz-icon-btn" data-mvadel="${esc(m.id)}" data-ai="${i}" title="Odebrat účel">✕</button>` : ''}
      </div>`).join('')}
      <div class="rz-mv-afoot">${al.length ? `<button type="button" class="rz-linkbtn" data-mvaadd="${esc(m.id)}">＋ rozdělit na další účel</button>` : ''}
        ${al.length > 1 && Math.abs(rest) >= 0.5 ? `<span class="rz-over">${rest > 0 ? 'nerozděleno ' + fmtMoney(rest) : 'rozděleno o ' + fmtMoney(-rest) + ' víc'}</span>` : ''}</div>
    </td>
    <td><input type="text" data-mv="${esc(m.id)}" data-mf="note" data-k="mv|${esc(m.id)}|note" value="${esc(m.note || '')}" placeholder="poznámka"></td>
    <td><button type="button" class="rz-icon-btn danger" data-mvdel="${esc(m.id)}" title="Smazat převod" aria-label="Smazat">🗑</button></td>
  </tr>`;
}

function renderMoney(){
  const host = $('viewPenize'); const M = moneyTotals(), L = lim(), G = grandTotals();
  const check = (ok, title, body) => `<div class="rz-chk ${ok === null ? 'info' : (ok ? 'ok' : 'warn')}"><b>${ok === null ? 'ℹ️' : (ok ? '✅' : '⚠️')} ${title}</b><p>${body}</p></div>`;
  const checks = [];
  // 1) hypotéka: čerpání ↔ převody z hypotéky ↔ položky
  if(M.draws.length || M.paidHypo){
    const d = M.drawn - M.paidHypo;
    const itemsOver = G.hypo - M.drawn;
    checks.push(check((Math.abs(d) < 1 || d > 0) && itemsOver < 1, 'Hypotéka: čerpání × převody z hypotéky',
      `Z banky vyčerpáno <b>${fmtMoney(M.drawn)}</b>, převody označené „z hypotéky“ <b>${fmtMoney(M.paidHypo)}</b>. ` +
      (Math.abs(d) < 1 ? 'Sedí.' : (d > 0 ? `Z čerpání zbývá na účtu ${fmtMoney(d)}.` : `Z hypotéky je zaplaceno o <b>${fmtMoney(-d)}</b> víc, než se vyčerpalo – buď chybí zapsané čerpání, nebo část šla z vlastních peněz (změň zdroj u převodu).`)) +
      (M.paidUnk ? ` U převodů za ${fmtMoney(M.paidUnk)} není určený zdroj.` : '') +
      ` V rozpočtu (u položek) je jako zaplaceno z hypotéky ${fmtMoney(G.hypo)}` +
      (itemsOver >= 1 ? ` – <b>o ${fmtMoney(itemsOver)} víc, než se z hypotéky vyčerpalo</b>; část položek byla asi placena z vlastních (přepni zdroj ve sloupci Zaplaceno).` : '.')));
  }
  // 2) převody ↔ rozpočet celkem
  if(M.trs.length){
    const d = G.paid - M.paid;
    checks.push(check(Math.abs(d) < 1, 'Převody × „zaplaceno“ v rozpočtu',
      `Odchozí převody celkem <b>${fmtMoney(M.paid)}</b>, v rozpočtu zapsáno jako zaplacené <b>${fmtMoney(G.paid)}</b>. ` +
      (Math.abs(d) < 1 ? 'Sedí.' : (d > 0 ? `V rozpočtu je o ${fmtMoney(d)} víc – chybí převod, nebo bylo placeno jinak (hotově, kartou…).` : `Převodů je o ${fmtMoney(-d)} víc – část plateb v rozpočtu ještě není zapsaná.`))));
    checks.push(check(M.free < 1, 'Nepřiřazené převody', M.free < 1 ? 'Všechny převody mají účel (soupis nebo položku).' : `Bez účelu je <b>${fmtMoney(M.free)}</b> – přiřaď je k soupisu prací nebo položce rozpočtu.`));
  }
  // 3) soupisy ↔ úhrady
  invoices.forEach(s => {
    const tot = Number(s.total) || (s.lines || []).reduce((a, l) => a + lineAmount(l), 0), pd = paidToInv(s.id), d = tot - pd;
    checks.push(check(Math.abs(d) < 1 ? true : (pd ? false : null), `Soupis „${esc(s.title || '')}“`,
      `Fakturováno <b>${fmtMoney(tot)}</b>, uhrazeno převody <b>${fmtMoney(pd)}</b> – ` + (Math.abs(d) < 1 ? 'uhrazeno celé.' : (d > 0 ? `zbývá doplatit ${fmtMoney(d)}.` : `přeplaceno o ${fmtMoney(-d)}.`))));
  });
  // 4) položky: zaplaceno × doloženo převody
  const rows = items.filter(inBudget).map(it => ({ it, paid: paidOf(it), ev: evidencedOf(it.id) })).filter(r => r.paid > 0 || r.ev.total > 0)
    .sort((a, b) => Math.abs(b.paid - b.ev.total) - Math.abs(a.paid - a.ev.total));
  const itemTbl = rows.length ? `<div class="tablewrap"><table class="rz-mvchk"><thead><tr><th>Položka</th><th class="num">Zaplaceno v rozpočtu</th><th class="num">Doloženo převody</th><th class="num">Rozdíl</th><th></th></tr></thead><tbody>
    ${rows.map(r => { const d = r.paid - r.ev.total, ok = Math.abs(d) < 1;
      return `<tr class="${ok ? 'ok' : 'warn'}"><td><button type="button" class="rz-linkbtn" data-open="${esc(r.it.id)}" data-tab="platby">${esc(r.it.name)}</button></td>
        <td class="num">${fmtMoney(r.paid)}</td><td class="num">${fmtMoney(r.ev.total)}${r.ev.share ? `<span class="sub">z toho ze soupisů ${fmtMoney(r.ev.share)}</span>` : ''}</td>
        <td class="num ${ok ? 'rz-under' : 'rz-over'}">${ok ? '✓' : (d > 0 ? '+' : '−') + fmtMoney(Math.abs(d))}</td>
        <td>${!ok && r.ev.total > 0 ? `<button type="button" class="btn rz-mv-take" data-mvtake="${esc(r.it.id)}" title="Nastavit „zaplaceno“ u položky podle doložených převodů">↧ převzít</button>` : ''}</td></tr>`; }).join('')}
    </tbody></table></div>
    <p class="note">„Doloženo převody“ = převody přiřazené přímo k položce + podíl z uhrazených soupisů podle toho, jak jsou řádky soupisu přiřazené k položkám. „↧ převzít“ nastaví zaplaceno u položky přesně podle převodů.</p>` : '';

  keepFocus(host, () => {
    host.innerHTML = `
    <div class="stats rz-inv-stats">
      <div class="stat"><b>${fmtMoney(M.drawn)}</b><span>Vyčerpáno z hypotéky${L.mortgage ? ` z ${fmtMoney(L.mortgage)} (${pctTxt(M.drawn, L.mortgage)})` : ''}</span>
        ${L.mortgage ? `<div class="rz-paidbar"><i style="width:${Math.min(100, M.drawn / L.mortgage * 100).toFixed(1)}%;background:var(--rz-c-rest)"></i></div>` : ''}</div>
      <div class="stat"><b>${fmtMoney(M.paid)}</b><span>Odchozí převody celkem (${M.trs.length})</span></div>
      <div class="stat"><b>${fmtMoney(M.paidHypo)}</b><span>z toho z hypotéky · z vlastních ${fmtMoney(M.paidOwn)}${M.paidUnk ? ` · neurčeno ${fmtMoney(M.paidUnk)}` : ''}</span></div>
      <div class="stat"><b class="${M.free ? 'rz-over' : 'rz-under'}">${fmtMoney(M.free)}</b><span>Převody bez přiřazení</span></div>
    </div>
    <details class="helpbox"><summary>💡 Jak to funguje</summary><p><b>Čerpání hypotéky</b> = co banka uvolnila z úvěru (podle výpisu / oznámení banky).
      <b>Odchozí převody</b> = co jste skutečně poslali z účtu (stavebníkovi, dodavatelům). U převodu vyber zdroj (z hypotéky / z vlastních)
      a za co byl – <b>soupis prací</b> (faktura stavebníka) nebo <b>položka rozpočtu</b>; jeden převod jde rozdělit na víc účelů.
      Dole se pak hlídá, jestli sedí čerpání s převody, soupisy s úhradami a „zaplaceno“ v rozpočtu s tím, co je doloženo převody.</p></details>

    <section class="rz-mv-sec">
      <h3>🏦 Čerpání hypotéky</h3>
      <div class="tablewrap"><table class="rz-mvtbl rz-mvdraw"><thead><tr><th>Datum</th><th class="num">Částka</th><th>Poznámka</th><th></th></tr></thead><tbody>
        ${M.draws.slice().sort((a, b) => String(b.date || '').localeCompare(String(a.date || ''))).map(m => `<tr>
          <td><input type="date" data-mv="${esc(m.id)}" data-mf="date" data-k="mv|${esc(m.id)}|date" value="${esc(m.date || '')}"></td>
          <td class="num"><input type="number" step="any" data-mv="${esc(m.id)}" data-mf="amount" data-k="mv|${esc(m.id)}|amount" value="${numIn(m.amount)}" class="rz-inv-amt"></td>
          <td><input type="text" data-mv="${esc(m.id)}" data-mf="note" data-k="mv|${esc(m.id)}|note" value="${esc(m.note || '')}" placeholder="poznámka (např. 1. čerpání – hrubá stavba)"></td>
          <td><button type="button" class="rz-icon-btn danger" data-mvdel="${esc(m.id)}" title="Smazat" aria-label="Smazat">🗑</button></td></tr>`).join('') || '<tr><td colspan="4" class="rz-chart-empty">Zatím žádné čerpání.</td></tr>'}
        </tbody><tfoot><tr class="sum"><td>Celkem</td><td class="num">${fmtMoney(M.drawn)}</td><td colspan="2">${L.mortgage ? `zbývá vyčerpat ${fmtMoney(Math.max(0, L.mortgage - M.drawn))}` : ''}</td></tr></tfoot></table></div>
      <form class="rz-inv-new rz-mv-new" data-mvnew="cerpani"><b>+ Čerpání</b>
        <input type="date" name="date" value="${todayISO()}"><input type="number" step="any" name="amount" placeholder="částka Kč" required>
        <input type="text" name="note" placeholder="poznámka"><button class="btn primary" type="submit">Přidat</button></form>
    </section>

    <section class="rz-mv-sec">
      <h3>💸 Odchozí převody (platby ze stavby)</h3>
      <div class="tablewrap"><table class="rz-mvtbl rz-mvtr">
        <colgroup><col style="width:150px"><col style="width:180px"><col style="width:130px"><col style="width:150px"><col><col style="width:220px"><col style="width:44px"></colgroup>
        <thead><tr><th>Datum</th><th>Příjemce</th><th class="num">Částka</th><th>Zdroj</th><th>Za co (soupis / položka rozpočtu)</th><th>Poznámka</th><th></th></tr></thead>
        <tbody>${M.trs.slice().sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')) || (b.ts || 0) - (a.ts || 0)).map(trRow).join('') || '<tr><td colspan="7" class="rz-chart-empty">Zatím žádné převody.</td></tr>'}</tbody>
        <tfoot><tr class="sum"><td colspan="2">Celkem</td><td class="num">${fmtMoney(M.paid)}</td><td colspan="4">🏦 ${fmtMoney(M.paidHypo)} · 💶 ${fmtMoney(M.paidOwn)}${M.paidUnk ? ' · ❔ ' + fmtMoney(M.paidUnk) : ''}</td></tr></tfoot>
      </table></div>
      <form class="rz-inv-new rz-mv-new" data-mvnew="prevod"><b>+ Převod</b>
        <input type="date" name="date" value="${todayISO()}"><input type="text" name="who" placeholder="příjemce" value="${esc((M.trs[M.trs.length - 1] || {}).who || '')}">
        <input type="number" step="any" name="amount" placeholder="částka Kč" required>
        <select name="src">${PAY_SRC.map(x => `<option value="${x.id}">${x.icon} ${x.id ? (x.id === 'hypo' ? 'z hypotéky' : 'z vlastních') : 'neurčeno'}</option>`).join('')}</select>
        <select name="to" class="rz-mv-newto">${targetOptionsHTML('')}</select>
        <input type="text" name="note" placeholder="poznámka"><button class="btn primary" type="submit">Přidat</button></form>
    </section>

    <section class="rz-mv-sec">
      <h3>🔎 Kontroly</h3>
      ${checks.length ? `<div class="rz-chks">${checks.join('')}</div>` : '<p class="rz-chart-empty">Kontroly se ukážou, jakmile zapíšeš čerpání nebo převody.</p>'}
      ${itemTbl ? `<h4>Položky: zaplaceno v rozpočtu × doloženo převody</h4>${itemTbl}` : ''}
    </section>`;
  });
}

const mvHost = $('viewPenize');
const mvLog = (m, text) => log({ item:'', name: m.kind === 'cerpani' ? 'Čerpání hypotéky' : 'Převod ' + (m.who || ''), field:'money', to:text });
mvHost.addEventListener('submit', async e => {
  const f = e.target.closest('[data-mvnew]'); if(!f) return;
  e.preventDefault();
  const kind = f.dataset.mvnew, amount = Number(f.amount.value); if(!(amount > 0)) return;
  const o = { kind, date: f.date.value || '', amount, note: f.note.value.trim(), ts: Date.now(), by: myName() || '' };
  if(kind === 'prevod'){ o.who = f.who.value.trim(); o.src = f.src.value; o.alloc = f.to.value ? [{ to: f.to.value, amount }] : []; }
  try { await backend.addMove(o); mvLog(o, (kind === 'cerpani' ? 'čerpání ' : 'převod ') + fmtMoney(amount) + (o.alloc && o.alloc[0] ? ' → ' + targetLabel(o.alloc[0].to) : '')); }
  catch(err){ console.error(err); alert('Uložení se nepodařilo.'); }
});
mvHost.addEventListener('change', async e => {
  const el = e.target; const m = moves.find(x => x.id === el.dataset.mv); if(!m) return;
  try {
    if(el.dataset.mf){
      const f = el.dataset.mf; let v = el.value.trim();
      if(f === 'amount'){ v = v === '' ? 0 : Number(v);
        const patch = { amount: v }; const al = allocOf(m);
        if(al.length === 1) patch.alloc = [{ ...al[0], amount: v }];   // jediný účel = celá částka
        await backend.updateMove(m.id, patch); return; }
      await backend.updateMove(m.id, { [f]: v });
      if(f === 'src') mvLog(m, `zdroj ${fmtMoney(m.amount)} → ${srcInfo(v).label}`);
      return;
    }
    if(el.dataset.af){
      const i = Number(el.dataset.ai); let al = allocOf(m).map(x => ({ ...x }));
      if(!al.length) al = [{ to:'', amount: Number(m.amount) || 0 }];
      if(el.dataset.af === 'to') al[i].to = el.value; else al[i].amount = Number(el.value) || 0;
      al = al.filter((x, j) => x.to || j !== i || al.length > 1);
      await backend.updateMove(m.id, { alloc: al.filter(x => x.to) });
      if(el.dataset.af === 'to') mvLog(m, `${fmtMoney(al[i] ? al[i].amount : m.amount)} → ${el.value ? targetLabel(el.value) : 'nepřiřazeno'}`);
    }
  } catch(err){ console.error(err); alert('Uložení se nepodařilo.'); }
});
mvHost.addEventListener('click', async e => {
  let b;
  if((b = e.target.closest('[data-mvdel]'))){
    const m = moves.find(x => x.id === b.dataset.mvdel); if(!m) return;
    if(!confirm(`Smazat ${m.kind === 'cerpani' ? 'čerpání' : 'převod'} ${fmtMoney(m.amount)}${m.date ? ' z ' + fmtDate(m.date, { year:true }) : ''}?`)) return;
    try { await backend.removeMove(m.id); mvLog(m, 'smazáno ' + fmtMoney(m.amount)); } catch(err){ console.error(err); alert('Smazání se nepodařilo.'); }
    return;
  }
  if((b = e.target.closest('[data-mvaadd]'))){
    const m = moves.find(x => x.id === b.dataset.mvaadd); const al = allocOf(m).map(x => ({ ...x }));
    const rest = (Number(m.amount) || 0) - allocSum(m);
    const half = rest > 0.5 ? rest : Math.round((Number(al[al.length - 1].amount) || 0) / 2);
    if(rest <= 0.5) al[al.length - 1].amount = (Number(al[al.length - 1].amount) || 0) - half;
    al.push({ to: al[al.length - 1].to, amount: half });
    await backend.updateMove(m.id, { alloc: al }); return;
  }
  if((b = e.target.closest('[data-mvadel]'))){
    const m = moves.find(x => x.id === b.dataset.mvadel); const al = allocOf(m).filter((x, i) => i !== Number(b.dataset.ai));
    if(al.length === 1) al[0].amount = Number(m.amount) || 0;
    await backend.updateMove(m.id, { alloc: al }); return;
  }
  if((b = e.target.closest('[data-mvtake]'))){
    const it = items.find(i => i.id === b.dataset.mvtake); if(!it) return;
    const ev = evidencedOf(it.id);
    // zdroj a datum podle převodů, které položku dokládají
    const rel = moves.filter(isTr).filter(m => allocOf(m).some(x => x.to === 'item:' + it.id || (x.to.startsWith('inv:') && invoices.some(s => 'inv:' + s.id === x.to && (s.lines || []).some(l => l.item === it.id)))));
    const srcs = [...new Set(rel.map(m => m.src || ''))], date = rel.map(m => m.date).filter(Boolean).sort().pop() || '';
    if(!confirm(`Nastavit u položky „${it.name}“ zaplaceno ${fmtMoney(ev.total)} podle převodů? Dosavadní platby (${fmtMoney(paidOf(it))}) se nahradí jednou platbou.`)) return;
    const patch = { ...paymentsPatch([{ id:'', date, amount: Math.round(ev.total * 100) / 100, src: srcs.length === 1 ? srcs[0] : '', note:'podle bankovních převodů', link:'' }]), paidAll:false };
    await updateItem(it.id, patch, `nahrazeno podle převodů: ${fmtMoney(ev.total)}`);
  }
});

/* ---------- práce s položkami: menu ⋯, duplikace, rozdělení, pořadí, mazání s „Vrátit", hromadné úpravy ---------- */
let bulk = false;
const bulkSel = new Set();
const menuEl = $('rowMenu'), toastEl = $('toast');
let menuOpenedAt = 0;
const catItemsSorted = catId => items.filter(i => i.category === catId).sort((a, b) => (a.ts || 0) - (b.ts || 0));
// ts pro vložení hned za položku (pořadí v kategorii je podle ts)
function tsAfter(it){
  const list = catItemsSorted(it.category), i = list.findIndex(x => x.id === it.id), next = list[i + 1];
  const t = Number(it.ts) || Date.now();
  return next ? t + ((Number(next.ts) || t + 1) - t) / 2 : t + 1;
}
const copyFields = it => { const o = { ...it }; delete o.id; return o; };

let toastT = null;
function toast(html, undo){
  toastEl.innerHTML = `<span>${html}</span>${undo ? '<button type="button" class="btn" data-undo>↶ Vrátit</button>' : ''}<button type="button" class="rz-icon-btn" data-toastx aria-label="Zavřít">×</button>`;
  toastEl.hidden = false; toastEl._undo = undo || null;
  clearTimeout(toastT); toastT = setTimeout(() => { toastEl.hidden = true; toastEl._undo = null; }, undo ? 15000 : 5000);
}
toastEl.addEventListener('click', async e => {
  if(e.target.closest('[data-undo]') && toastEl._undo){ const f = toastEl._undo; toastEl._undo = null; toastEl.hidden = true; await f(); }
  else if(e.target.closest('[data-toastx]')) toastEl.hidden = true;
});

/* odkazy na položku jinde (soupisy, převody) – jen pro upozornění; po „Vrátit" se obnoví stejné id a vazby zase platí */
function refsOf(id){
  let lines = 0, al = 0;
  invoices.forEach(s => (s.lines || []).forEach(l => { if(l.item === id) lines++; }));
  moves.forEach(m => allocOf(m).forEach(x => { if(x.to === 'item:' + id) al++; }));
  return { lines, al };
}
async function deleteItems(ids){
  const list = ids.map(id => items.find(i => i.id === id)).filter(Boolean); if(!list.length) return;
  const paid = list.reduce((a, it) => a + paidOf(it), 0);
  const refs = list.reduce((a, it) => { const r = refsOf(it.id); a.lines += r.lines; a.al += r.al; return a; }, { lines:0, al:0 });
  const msg = (list.length === 1 ? `Smazat položku „${list[0].name}“?` : `Smazat ${list.length} položek?`) +
    (paid ? `\nPozor: mají zapsané platby ${fmtMoney(paid)}.` : '') +
    (refs.lines ? `\nJe k nim přiřazeno ${refs.lines} řádků soupisů prací (budou nepřiřazené).` : '') +
    (refs.al ? `\nJe k nim přiřazeno ${refs.al} převodů (budou bez účelu).` : '') + '\n\nSmazání jde hned vrátit.';
  if(!confirm(msg)) return;
  const saved = list.map(it => ({ id: it.id, data: copyFields(it) }));
  try {
    for(const it of list){ await backend.removeItem(it.id); log({ item:'', name:it.name, field:'item', to:'smazána položka (odhad ' + fmtMoney(itemEstimateTotal(it)) + ')' }); bulkSel.delete(it.id); }
  } catch(err){ console.error(err); alert('Smazání se nepodařilo.'); return; }
  toast(list.length === 1 ? `Položka „${esc(list[0].name)}“ smazána.` : `Smazáno ${list.length} položek.`, async () => {
    try { for(const s of saved){ await backend.putItem(s.id, s.data); log({ item:s.id, name:s.data.name, field:'item', to:'obnovena smazaná položka' }); } toast('Obnoveno.'); }
    catch(err){ console.error(err); alert('Obnovení se nepodařilo.'); }
  });
}
async function duplicateItems(ids){
  const made = [];
  for(const id of ids){
    const it = items.find(i => i.id === id); if(!it) continue;
    const o = copyFields(it);
    // kopie bez plateb a vazeb – je to nová položka
    Object.assign(o, { name: it.name + ' (kopie)', ts: tsAfter(it), payments: [], paid: null, paidDate: null, paidAll: false, paidAllSrc: '', choice: null });
    try { await backend.addItem(o); made.push(o.name); log({ item:'', name:o.name, field:'item', to:'duplikována z „' + it.name + '“' }); }
    catch(err){ console.error(err); alert('Duplikace se nepodařila.'); return; }
  }
  if(made.length) toast(made.length === 1 ? `Vytvořena kopie „${esc(made[0])}“ – přejmenuj ji v tabulce.` : `Vytvořeno ${made.length} kopií.`);
}
async function splitItem(id){
  const it = items.find(i => i.id === id); if(!it) return;
  const q = Number(it.qty) || 1, unitTxt = it.unit ? ' ' + it.unit : '';
  const v = prompt(`Rozdělit „${it.name}“ na dvě položky.\nKolik z množství ${String(q).replace('.', ',')}${unitTxt} přesunout do nové položky?\n(U „1 kpl“ zadej podíl, např. 0,4 = 40 %.)`, String(Math.round(q / 2 * 100) / 100).replace('.', ','));
  if(v == null) return;
  const part = Number(String(v).replace(/\s/g, '').replace(',', '.'));
  if(!(part > 0) || part >= q){ alert('Zadej číslo větší než 0 a menší než ' + q + '.'); return; }
  const name2 = prompt('Název nové položky:', it.name + ' – část 2'); if(name2 == null) return;
  const name1 = prompt('Název původní položky (zbytek):', it.name); if(name1 == null) return;
  const o = copyFields(it);
  Object.assign(o, { name: name2.trim() || it.name + ' – část 2', qty: Math.round(part * 1000) / 1000, ts: tsAfter(it), payments: [], paid: null, paidDate: null, paidAll: false, paidAllSrc: '', choice: null,
    note: (it.note ? it.note + ' ' : '') + `Odděleno z „${it.name}“ (${String(part).replace('.', ',')}${unitTxt} z ${String(q).replace('.', ',')}${unitTxt}).` });
  try {
    await updateItem(it.id, { qty: Math.round((q - part) * 1000) / 1000, name: name1.trim() || it.name });
    await backend.addItem(o); log({ item:'', name:o.name, field:'item', to:`oddělena z „${it.name}“` });
    toast(`Rozděleno: „${esc(name1.trim() || it.name)}“ + „${esc(o.name)}“. Platby zůstaly u původní položky.`);
  } catch(err){ console.error(err); alert('Rozdělení se nepodařilo.'); }
}
async function moveItem(id, dir){
  const it = items.find(i => i.id === id); if(!it) return;
  const list = catItemsSorted(it.category), i = list.findIndex(x => x.id === id), j = i + dir;
  if(j < 0 || j >= list.length) return;
  const other = list[j];
  let a = Number(it.ts) || 0, b = Number(other.ts) || 0;
  if(a === b) b = a + dir;     // stejné ts – rozlišit
  try { await backend.updateItem(it.id, { ts: b }); await backend.updateItem(other.id, { ts: a }); }
  catch(err){ console.error(err); alert('Přesun se nepodařil.'); }
}
async function moveToCategory(ids, catId){
  const cat = categories.find(c => c.id === catId); if(!cat) return;
  for(const id of ids){ const it = items.find(i => i.id === id); if(it && it.category !== catId) await updateItem(id, { category: catId, ts: Date.now() + Math.random() }); }
  toast(`Přesunuto do „${esc(cat.icon + ' ' + cat.name)}“.`);
}
async function setExcluded(ids, ex){ for(const id of ids){ const it = items.find(i => i.id === id); if(it && !!it.excluded !== ex) await updateItem(id, { excluded: ex }); } }

function openRowMenu(id, btn){
  const it = items.find(i => i.id === id); if(!it) return;
  const list = catItemsSorted(it.category), i = list.findIndex(x => x.id === id);
  menuEl.innerHTML = `<div class="rz-menu-title">${esc(it.name)}</div>
    <button type="button" data-mact="open">📄 Detail položky</button>
    <button type="button" data-mact="link">🔗 ${it.link ? 'Upravit odkaz na produkt…' : 'Přidat odkaz na produkt…'}</button>
    <button type="button" data-mact="dup">⧉ Duplikovat</button>
    <button type="button" data-mact="split">✂ Rozdělit na dvě…</button>
    <button type="button" data-mact="up"${i <= 0 ? ' disabled' : ''}>↑ Posunout výš</button>
    <button type="button" data-mact="down"${i >= list.length - 1 ? ' disabled' : ''}>↓ Posunout níž</button>
    <button type="button" data-mact="excl">${inBudget(it) ? '⊘ Vypnout z rozpočtu' : '✓ Zapnout do rozpočtu'}</button>
    <label class="rz-menu-cat">↪ Přesunout do: <select data-mact="cat">${categories.map(c => `<option value="${esc(c.id)}"${c.id === it.category ? ' selected' : ''}>${c.icon} ${esc(c.name)}</option>`).join('')}</select></label>
    <button type="button" data-mact="del" class="danger">🗑 Smazat</button>`;
  menuEl.dataset.id = id; menuEl.hidden = false; menuOpenedAt = Date.now();
  const r = btn.getBoundingClientRect(), mr = menuEl.getBoundingClientRect();
  let left = r.right - mr.width, top = r.bottom + 6;
  if(top + mr.height > innerHeight - 8) top = r.top - mr.height - 6;
  menuEl.style.left = Math.max(8, left) + 'px'; menuEl.style.top = Math.max(8, top) + 'px';
  const first = menuEl.querySelector('button:not([disabled])'); if(first) first.focus({ preventScroll:true });
}
const closeMenu = () => { menuEl.hidden = true; };
menuEl.addEventListener('click', async e => {
  const b = e.target.closest('button[data-mact]'); if(!b) return;
  const id = menuEl.dataset.id; closeMenu();
  const a = b.dataset.mact;
  if(a === 'open') openItem(id);
  else if(a === 'dup') duplicateItems([id]);
  else if(a === 'link'){ const it = items.find(i => i.id === id); if(!it) return;
    const v = prompt('Odkaz na produkt / nabídku (prázdné = smazat):', it.link || ''); if(v == null) return;
    updateItem(id, { link: v.trim() || null }); }
  else if(a === 'split') splitItem(id);
  else if(a === 'up') moveItem(id, -1);
  else if(a === 'down') moveItem(id, 1);
  else if(a === 'excl'){ const it = items.find(i => i.id === id); if(it) setExcluded([id], inBudget(it)); }
  else if(a === 'del') deleteItems([id]);
});
menuEl.addEventListener('change', e => { if(e.target.dataset.mact === 'cat'){ const id = menuEl.dataset.id; closeMenu(); moveToCategory([id], e.target.value); } });
document.addEventListener('click', e => { if(!menuEl.hidden && !menuEl.contains(e.target) && !e.target.closest('[data-rowmenu]')) closeMenu(); });
document.addEventListener('keydown', e => { if(e.key === 'Escape') closeMenu(); });
addEventListener('scroll', () => { if(Date.now() - menuOpenedAt > 500) closeMenu(); }, { passive:true });

/* hromadné úpravy */
function renderBulkBar(){
  const bar = $('bulkBar'), btn = $('bulkBtn');
  btn.classList.toggle('on', bulk); btn.textContent = bulk ? '✕ Ukončit hromadné úpravy' : '☑ Hromadné úpravy';
  bar.hidden = !bulk; if(!bulk) return;
  const shownIds = items.filter(matches).map(i => i.id);
  const n = bulkSel.size, sum = [...bulkSel].reduce((a, id) => { const it = items.find(i => i.id === id); return a + (it ? itemEstimateTotal(it) || 0 : 0); }, 0);
  bar.innerHTML = `<b>${n ? `Vybráno ${n} ${n === 1 ? 'položka' : (n < 5 ? 'položky' : 'položek')} · odhad ${fmtMoney(sum)}` : 'Zaškrtni položky v tabulce'}</b>
    <button type="button" class="rz-linkbtn" data-bact="all">vybrat vše zobrazené (${shownIds.length})</button>
    ${n ? `<button type="button" class="rz-linkbtn" data-bact="none">zrušit výběr</button>
    <span class="rz-bulk-acts">
      <label>↪ do kategorie <select data-bact="cat"><option value="">—</option>${categories.map(c => `<option value="${esc(c.id)}">${c.icon} ${esc(c.name)}</option>`).join('')}</select></label>
      <button type="button" class="btn" data-bact="off">⊘ Vypnout z rozpočtu</button>
      <button type="button" class="btn" data-bact="on">✓ Zapnout</button>
      <button type="button" class="btn" data-bact="dup">⧉ Duplikovat</button>
      <button type="button" class="btn rz-danger-btn" data-bact="del">🗑 Smazat</button>
    </span>` : ''}`;
}
$('bulkBtn').addEventListener('click', () => { bulk = !bulk; if(!bulk) bulkSel.clear(); render(); });
$('bulkBar').addEventListener('click', async e => {
  const b = e.target.closest('[data-bact]'); if(!b || b.tagName === 'SELECT') return;
  const ids = [...bulkSel], a = b.dataset.bact;
  if(a === 'all'){ items.filter(matches).forEach(i => bulkSel.add(i.id)); render(); }
  else if(a === 'none'){ bulkSel.clear(); render(); }
  else if(a === 'off') await setExcluded(ids, true);
  else if(a === 'on') await setExcluded(ids, false);
  else if(a === 'dup') await duplicateItems(ids);
  else if(a === 'del') await deleteItems(ids);
});
$('bulkBar').addEventListener('change', async e => { if(e.target.dataset.bact === 'cat' && e.target.value){ await moveToCategory([...bulkSel], e.target.value); } });

/* ---------- verze plánu: výchozí plán (realizační rozpočet před stavbou) a další verze ----------
   Kolekce rozpocet_plany. Výchozí verze (`isBase`, jinak nejstarší) je nejstarší úroveň plánování:
   výchozí plán → oficiální (rozpočet k hypotéce) → aktuální odhad → fakturováno → zaplaceno.
   Řádek plánu se napojí na položku rozpočtu (`item`), tak jde porovnat vývoj ceny po položkách i celkem. */
let planSel = null;
const planLineTotal = l => { const t = Number(l.total); if(l.total !== null && l.total !== undefined && l.total !== '' && isFinite(t)) return t; const q = Number(l.qty), p = Number(l.price); return isFinite(q) && isFinite(p) ? q * p : 0; };
const basePlan = () => plans.find(p => p.isBase) || plans[0] || null;
const basePlanLabel = () => { const p = basePlan(); return p ? (p.title || 'výchozí plán') + (p.date ? ', ' + fmtDate(p.date, { year:true }) : '') : ''; };
const planLineItem = l => (l.item && items.some(i => i.id === l.item)) ? l.item : '';
function baselineOf(itemId){
  const p = basePlan(); const out = { sum:0, lines:[] }; if(!p) return out;
  (p.lines || []).forEach(l => { if(l.item === itemId){ out.sum += planLineTotal(l); out.lines.push(l); } });
  return out;
}
function planTotals(p){
  let inSum = 0, all = 0, assigned = 0, unassigned = 0;
  (p.lines || []).forEach(l => { const t = planLineTotal(l); all += t; if(l.inSum !== false) inSum += t; if(planLineItem(l)) assigned += t; else unassigned += t; });
  return { inSum, all, outSum: all - inSum, assigned, unassigned, doc: Number(p.total) || 0 };
}

function planLineRow(p, l){
  const k = f => `data-k="pl|${esc(p.id)}|${esc(l.id)}|${f}"`, d = f => `data-plan="${esc(p.id)}" data-line="${esc(l.id)}" data-pf="${f}" ${k(f)}`;
  const it = items.find(i => i.id === planLineItem(l)), t = planLineTotal(l);
  let cmp = '';
  if(it){ const e = itemEstimateTotal(it) || 0, b = baselineOf(it.id), isB = basePlan() && basePlan().id === p.id;
    cmp = `<span title="Dnešní odhad položky „${esc(it.name)}“${b.lines.length > 1 ? ` – ve výchozím plánu ji tvoří ${b.lines.length} řádky (${fmtMoney(b.sum)})` : ''}">${fmtMoney(e)}</span>` +
      (isB ? `<span class="sub ${e > b.sum ? 'rz-over' : (e < b.sum ? 'rz-under' : '')}">${b.lines.length > 1 ? 'za ' + b.lines.length + ' řádky ' : ''}${e === b.sum ? '=' : (e > b.sum ? '+' : '−') + fmtMoney(Math.abs(e - b.sum))}</span>` : ''); }
  return `<tr class="${it ? 'is-set' : 'is-free'}${l.inSum === false ? ' is-out' : ''}">
    <td><input type="text" ${d('name')} value="${esc(l.name || '')}" title="${esc(l.name || '')}">${l.note ? `<span class="rz-inv-why">${esc(l.note)}</span>` : ''}</td>
    <td class="num"><input type="number" step="any" ${d('qty')} value="${numIn(l.qty)}" placeholder="–"></td>
    <td><input type="text" ${d('unit')} value="${esc(l.unit || '')}" placeholder="MJ" class="rz-inv-unit"></td>
    <td class="num"><input type="number" step="any" ${d('price')} value="${numIn(l.price)}" placeholder="–"></td>
    <td class="num"><b>${fmtMoney(t)}</b></td>
    <td class="rz-pl-in"><input type="checkbox" ${d('inSum')}${l.inSum === false ? '' : ' checked'} title="Počítá se do součtu dokladu (některé položky byly v plánu vedené mimo součet)"></td>
    <td class="rz-inv-item"><select ${d('item')} title="Položka dnešního rozpočtu, které řádek odpovídá">${itemOptionsHTML(planLineItem(l))}</select></td>
    <td class="num rz-pl-cmp">${cmp}</td>
    <td class="rz-inv-act"><button type="button" class="rz-icon-btn" data-plsplit="${esc(p.id)}" data-line="${esc(l.id)}" title="Rozdělit řádek (např. zdivo na 1. a 2. NP)">✂</button>
      <button type="button" class="rz-icon-btn danger" data-pldelline="${esc(p.id)}" data-line="${esc(l.id)}" title="Smazat řádek" aria-label="Smazat řádek">🗑</button></td>
  </tr>`;
}
const planNewForm = () => `<form class="rz-inv-new" id="planNew"><b>+ Nová verze plánu</b><input type="text" name="title" placeholder="název (např. Rozpočet II)" required>
  <input type="date" name="date"><input type="text" name="author" placeholder="autor"><button class="btn" type="submit">Založit</button></form>`;

function renderPlans(){
  const host = $('viewVychozi');
  const levels = `<div class="rz-levels" title="Úrovně plánování rozpočtu – od nejstarší">
      <span class="on">📜 Výchozí plán<small>před stavbou</small></span><i>→</i><span>🏦 Oficiální<small>rozpočet k hypotéce</small></span><i>→</i><span>💭 Aktuální odhad<small>nabídky a odhady</small></span><i>→</i><span>🧾 Fakturováno<small>soupisy prací</small></span><i>→</i><span>💸 Zaplaceno<small>platby a převody</small></span></div>`;
  if(!plans.length){ host.innerHTML = levels + `<p class="rz-chart-empty">Zatím tu není žádná verze plánu. Založ ji formulářem (např. realizační rozpočet od stavitele před zahájením stavby).</p>${planNewForm()}`; return; }
  if(!plans.some(p => p.id === planSel)) planSel = (basePlan() || plans[0]).id;
  const p = plans.find(x => x.id === planSel), t = planTotals(p), G = grandTotals(), isBase = basePlan() && basePlan().id === p.id;
  const byItem = new Map(); (p.lines || []).forEach(l => { const id = planLineItem(l); if(!id) return; byItem.set(id, (byItem.get(id) || 0) + planLineTotal(l)); });
  const cmpRows = [...byItem].map(([id, b]) => { const it = items.find(i => i.id === id); return { it, b, off: itemOfficialTotal(it), e: itemEstimateTotal(it) || 0 }; })
    .sort((a, b) => Math.abs(b.e - b.b) - Math.abs(a.e - a.b));
  const cmpE = cmpRows.reduce((a, r) => a + r.e, 0), cmpB = cmpRows.reduce((a, r) => a + r.b, 0);
  const notIn = items.filter(it => inBudget(it) && !byItem.has(it.id) && (itemEstimateTotal(it) || 0) > 0);
  const notInSum = notIn.reduce((a, it) => a + (itemEstimateTotal(it) || 0), 0);
  keepFocus(host, () => {
    host.innerHTML = `
    ${plans.length > 1 ? `<div class="rz-seg rz-seg-sm rz-pl-tabs">${plans.map(x => `<button type="button" data-plsel="${esc(x.id)}" class="${x.id === p.id ? 'on' : ''}">${x === basePlan() ? '📜 ' : ''}${esc(x.title || 'plán')}${x.date ? ' · ' + fmtDate(x.date, { year:true }) : ''}</button>`).join('')}</div>` : ''}
    ${levels}
    <div class="stats rz-inv-stats">
      <div class="stat"><b>${fmtMoney(t.inSum)}</b><span>Součet ${isBase ? 'výchozího plánu' : 'plánu'} (jak je na dokladu)</span></div>
      <div class="stat"><b>${fmtMoney(t.all)}</b><span>včetně položek vedených mimo součet (+${fmtMoney(t.outSum)})</span></div>
      <div class="stat"><b>${fmtMoney(G.off)}</b><span>Dnes oficiální rozpočet · ${G.off >= t.all ? '+' : '−'}${fmtMoney(Math.abs(G.off - t.all))}</span></div>
      <div class="stat"><b class="${G.est > t.all ? 'rz-over' : 'rz-under'}">${fmtMoney(G.est)}</b><span>Dnes aktuální odhad · ${G.est >= t.all ? '+' : '−'}${fmtMoney(Math.abs(G.est - t.all))} (${pctTxt(G.est - t.all, t.all)})</span></div>
    </div>
    <section class="rz-inv open"><div class="rz-inv-body">
      <div class="rz-inv-meta">
        <label>Název <input type="text" data-k="plh|${esc(p.id)}|title" data-planh="${esc(p.id)}" data-hf="title" value="${esc(p.title || '')}"></label>
        <label>Datum <input type="date" data-k="plh|${esc(p.id)}|date" data-planh="${esc(p.id)}" data-hf="date" value="${esc(p.date || '')}"></label>
        <label>Autor <input type="text" data-k="plh|${esc(p.id)}|author" data-planh="${esc(p.id)}" data-hf="author" value="${esc(p.author || '')}"></label>
        <label>Součet dle dokladu (Kč) <input type="number" step="any" data-k="plh|${esc(p.id)}|total" data-planh="${esc(p.id)}" data-hf="total" value="${numIn(p.total)}"></label>
        <label class="rz-inv-wide">Poznámka <input type="text" data-k="plh|${esc(p.id)}|note" data-planh="${esc(p.id)}" data-hf="note" value="${esc(p.note || '')}"></label>
        <label class="rz-inv-wide">Odkaz na zdroj <input type="url" data-k="plh|${esc(p.id)}|link" data-planh="${esc(p.id)}" data-hf="link" value="${esc(p.link || '')}" placeholder="odkaz na tabulku / e-mail…">${p.link ? ` <a href="${esc(p.link)}" target="_blank" rel="noopener">🔗</a>` : ''}</label>
      </div>
      <p class="rz-inv-hzs">${isBase ? '📜 Tato verze je <b>výchozí plán</b> – porovnává se s ní tabulka, Souhrn i Detail položek.' : `<button type="button" class="btn" data-plbase="${esc(p.id)}">📜 Nastavit jako výchozí plán</button>`}
        ${t.doc && Math.abs(t.doc - t.inSum) >= 1 ? ` · <span class="rz-over">⚠️ součet řádků ${fmtMoney(t.inSum)} se liší od dokladu ${fmtMoney(t.doc)}</span>` : (t.doc ? ' · <span class="rz-under">✓ součet sedí s dokladem</span>' : '')}
        ${t.unassigned ? ` · <span class="rz-over">nenapojeno na položky rozpočtu ${fmtMoney(t.unassigned)}</span>` : ' · <span class="rz-under">✓ vše napojeno na položky</span>'}</p>
      <div class="tablewrap"><table class="rz-invtbl rz-pltbl">
        <colgroup><col><col style="width:84px"><col style="width:64px"><col style="width:104px"><col style="width:120px"><col style="width:66px"><col style="width:270px"><col style="width:140px"><col style="width:64px"></colgroup>
        <thead><tr><th>Položka plánu</th><th class="num">Množství</th><th>MJ</th><th class="num">Jedn. cena</th><th class="num">Celkem</th><th title="Počítá se do součtu dokladu">V součtu</th><th>Položka dnešního rozpočtu</th><th class="num" title="Dnešní odhad napojené položky a rozdíl proti plánu">Dnes odhad</th><th></th></tr></thead>
        <tbody>${(p.lines || []).map(l => planLineRow(p, l)).join('')}</tbody>
        <tfoot><tr class="rz-inv-add"><td colspan="9"><input type="text" data-pladd="${esc(p.id)}" data-k="pladd|${esc(p.id)}" data-keepval="1" placeholder="+ Přidat řádek plánu (název, Enter)…"></td></tr>
          <tr class="sum"><td colspan="4">Součet (v součtu dokladu)</td><td class="num">${fmtMoney(t.inSum)}</td><td colspan="4">${t.outSum ? `+ mimo součet ${fmtMoney(t.outSum)} = <b>${fmtMoney(t.all)}</b>` : ''}</td></tr></tfoot>
      </table></div>
    </div></section>
    ${cmpRows.length ? `<h3 class="rz-pl-h">Vývoj po položkách: ${isBase ? 'výchozí plán' : 'plán'} → dnes</h3>
      <div class="tablewrap"><table class="rz-mvchk rz-plcmp"><thead><tr><th>Položka rozpočtu</th><th class="num">${isBase ? 'Výchozí plán' : 'Plán'}</th><th class="num">Oficiální</th><th class="num">Aktuální odhad</th><th class="num">Změna</th></tr></thead><tbody>
      ${cmpRows.map(r => `<tr><td><button type="button" class="rz-linkbtn" data-open="${esc(r.it.id)}" data-tab="stav">${esc(r.it.name)}</button></td><td class="num">${fmtMoney(r.b)}</td><td class="num">${fmtMoney(r.off)}</td><td class="num">${fmtMoney(r.e)}</td>
        <td class="num ${r.e > r.b ? 'rz-over' : (r.e < r.b ? 'rz-under' : '')}">${r.e === r.b ? '=' : (r.e > r.b ? '+' : '−') + fmtMoney(Math.abs(r.e - r.b))}</td></tr>`).join('')}
      </tbody><tfoot><tr class="sum"><td>Napojené položky celkem</td><td class="num">${fmtMoney(cmpB)}</td><td></td><td class="num">${fmtMoney(cmpE)}</td><td class="num ${cmpE > cmpB ? 'rz-over' : 'rz-under'}">${(cmpE >= cmpB ? '+' : '−') + fmtMoney(Math.abs(cmpE - cmpB))}</td></tr>
      ${notIn.length ? `<tr><td colspan="3">Položky, které v plánu nebyly (${notIn.length}: ${esc(notIn.slice(0, 6).map(i => i.name).join(', '))}${notIn.length > 6 ? '…' : ''})</td><td class="num">${fmtMoney(notInSum)}</td><td class="num rz-over">+${fmtMoney(notInSum)}</td></tr>` : ''}
      </tfoot></table></div>` : ''}
    <div class="rz-pl-foot">${planNewForm()}<button type="button" class="rz-icon-btn danger" data-pldel="${esc(p.id)}">🗑 Smazat tuto verzi plánu</button></div>`;
  });
}

const plHost = $('viewVychozi');
const planLog = (p, text) => log({ item:'', name: p.title || 'plán', field:'plan', to:text });
async function savePlanLines(p, lines){ try { await backend.updatePlan(p.id, { lines }); } catch(err){ console.error(err); alert('Uložení se nepodařilo.'); } }
plHost.addEventListener('click', async e => {
  let b;
  if((b = e.target.closest('[data-plsel]'))){ planSel = b.dataset.plsel; render(); return; }
  const P = id => plans.find(x => x.id === id);
  if((b = e.target.closest('[data-plbase]'))){
    const p = P(b.dataset.plbase); for(const x of plans){ if(!!x.isBase !== (x.id === p.id)) await backend.updatePlan(x.id, { isBase: x.id === p.id }); }
    planLog(p, 'nastaven jako výchozí plán'); return;
  }
  if((b = e.target.closest('[data-plsplit]'))){
    const p = P(b.dataset.plsplit); const lines = (p.lines || []).slice(); const i = lines.findIndex(x => x.id === b.dataset.line); if(i < 0) return;
    const l = lines[i], q = Number(l.qty), byQty = isFinite(q) && q > 0 && l.price != null;
    const v = prompt(`Rozdělit „${l.name}“${byQty ? ` (${String(q).replace('.', ',')} ${l.unit || ''})` : ''}. ${byQty ? 'Kolik z množství' : 'Kolik Kč'} oddělit do nového řádku?`, byQty ? String(Math.round(q / 2)) : String(Math.round(planLineTotal(l) / 2)));
    if(v == null) return; const part = Number(String(v).replace(/\s/g, '').replace(',', '.')); if(!(part > 0)) return;
    const n2 = { ...l, id: 'pl' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), item:'', note: (l.note ? l.note + ' · ' : '') + 'část rozděleného řádku' };
    if(byQty){ lines[i] = { ...l, qty: q - part, total: null }; n2.qty = part; n2.total = null; }
    else { const t = planLineTotal(l); lines[i] = { ...l, total: t - part }; n2.total = part; }
    lines.splice(i + 1, 0, n2); await savePlanLines(p, lines); return;
  }
  if((b = e.target.closest('[data-pldelline]'))){
    const p = P(b.dataset.pldelline); const l = (p.lines || []).find(x => x.id === b.dataset.line); if(!l || !confirm('Smazat řádek plánu „' + l.name + '“?')) return;
    await savePlanLines(p, p.lines.filter(x => x.id !== l.id)); return;
  }
  if((b = e.target.closest('[data-pldel]'))){
    const p = P(b.dataset.pldel); if(!p || !confirm(`Smazat celou verzi plánu „${p.title}“ (${(p.lines || []).length} řádků)?`)) return;
    try { await backend.removePlan(p.id); planLog(p, 'smazána verze plánu'); planSel = null; } catch(err){ console.error(err); alert('Smazání se nepodařilo.'); }
  }
});
plHost.addEventListener('change', async e => {
  const el = e.target;
  if(el.dataset.planh){
    const p = plans.find(x => x.id === el.dataset.planh); if(!p) return; let v = el.value.trim(); if(el.dataset.hf === 'total') v = v === '' ? null : Number(v);
    try { await backend.updatePlan(p.id, { [el.dataset.hf]: v }); } catch(err){ console.error(err); alert('Uložení se nepodařilo.'); } return;
  }
  if(el.dataset.plan && el.dataset.line){
    const p = plans.find(x => x.id === el.dataset.plan); if(!p) return;
    const lines = (p.lines || []).map(l => ({ ...l })); const l = lines.find(x => x.id === el.dataset.line); if(!l) return;
    const f = el.dataset.pf;
    if(f === 'inSum') l.inSum = el.checked;
    else if(f === 'qty' || f === 'price'){ const v = el.value === '' ? null : Number(el.value); l[f] = v != null && isFinite(v) ? v : null; l.total = null; }
    else l[f] = el.value.trim();
    await savePlanLines(p, lines);
    if(f === 'item') planLog(p, `řádek „${l.name}“ → ${l.item ? itemName(l.item) : 'nenapojeno'}`);
  }
});
plHost.addEventListener('keydown', async e => {
  const el = e.target;
  if(e.key === 'Enter' && el.dataset.pladd){
    e.preventDefault(); const name = el.value.trim(); if(!name) return;
    const p = plans.find(x => x.id === el.dataset.pladd); if(!p) return; el.value = '';
    await savePlanLines(p, [...(p.lines || []), { id: 'pl' + Date.now().toString(36), name, qty:null, unit:'', price:null, total:null, inSum:true, item:'', note:'' }]);
  } else if(e.key === 'Enter' && el.matches('input[data-plan], input[data-planh]')) el.blur();
});
plHost.addEventListener('submit', async e => {
  if(e.target.id !== 'planNew') return; e.preventDefault();
  const f = e.target; const o = { title: f.title.value.trim(), date: f.date.value || '', author: f.author.value.trim(), note:'', link:'', total:null, isBase: !plans.length, lines:[], ts: Date.now(), by: myName() || '' };
  if(!o.title) return;
  try { const ref = await backend.addPlan(o); planSel = (ref && ref.id) || o.id || null; planLog(o, 'založena verze plánu'); render(); } catch(err){ console.error(err); alert('Založení se nepodařilo.'); }
});

/* ---------- pohled: historie změn ---------- */
function logLine(l, withName){
  const fl = FIELD_LBL[l.field] || l.field || '';
  const it = l.item ? items.find(i => i.id === l.item) : null;
  const name = withName ? (it ? `<button type="button" class="rz-linkbtn" data-open="${esc(it.id)}">${esc(l.name || it.name)}</button>` : `<b>${esc(l.name || '')}</b>`) + ' · ' : '';
  let what;
  if(l.field === 'item') what = esc(l.to);
  else if(l.field === 'payments') what = 'platby: ' + esc(l.to);
  else if(l.field === 'invoice') what = '🧾 ' + esc(l.to);
  else if(l.field === 'money') what = '💸 ' + esc(l.to);
  else if(l.field === 'plan') what = '📜 ' + esc(l.to);
  else if(l.field === 'limits') what = `${esc(l.from)} → <b>${esc(l.to)}</b>`;
  else what = `${esc(fl)}: <s>${esc(l.from)}</s> → <b>${esc(l.to)}</b>`;
  const time = new Date(l.ts).toLocaleTimeString('cs-CZ', { hour:'2-digit', minute:'2-digit' });
  return `<li><time>${time}</time><span>${name}${what}</span><em>${esc(l.by || '?')}</em></li>`;
}
function renderHistory(){
  const host = $('viewHistorie');
  if(!logs.length){ host.innerHTML = `<p class="rz-chart-empty">Zatím žádné zaznamenané změny. Od teď se tu ukáže každá změna ceny, platby, stavu nebo limitu – kdo ji udělal a&nbsp;kdy.
    Nahoře vpravo si vyber, kdo jsi (👤), ať je u&nbsp;změn tvoje jméno.</p>`; return; }
  const days = new Map();
  logs.forEach(l => { const d = new Date(l.ts).toLocaleDateString('sv-SE'); if(!days.has(d)) days.set(d, []); days.get(d).push(l); });
  host.innerHTML = `<div class="rz-history">${[...days].map(([d, list]) => `<section><h3>${fmtDate(d, { year:true, weekday:true })}</h3>
    <ul class="rz-loglist">${list.map(l => logLine(l, true)).join('')}</ul></section>`).join('')}</div>
    <p class="note">Ukazuje se posledních ${logs.length} změn.</p>`;
}

/* ---------- detail položky (modální okno) ---------- */
const itemModal = $('itemModal'), itemBody = $('itemBody');
let lastFocus = null, itemTab = 'platby';

function openItem(id, tab){
  const it = items.find(i => i.id === id); if(!it) return;
  openItemId = id; if(tab) itemTab = tab;
  if(!itemModal.classList.contains('open')) lastFocus = document.activeElement;
  renderItem();
  itemModal.classList.add('open');
  document.body.style.overflow = 'hidden';
  if(online() && !choices.length) loadChoices().then(() => openItemId && renderItem());
}
function closeItem(){
  if(!itemModal.classList.contains('open')) return;
  itemModal.classList.remove('open'); openItemId = null;
  document.body.style.overflow = '';
  if(lastFocus && lastFocus.focus) try { lastFocus.focus(); } catch(e){}
}
$('itemClose').addEventListener('click', closeItem);
itemModal.addEventListener('click', e => { if(e.target === itemModal) closeItem(); });
document.addEventListener('keydown', e => { if(e.key === 'Escape') closeItem(); });

function lastSrc(){
  const all = allPayments().filter(x => x.p.src).sort((a, b) => String(b.p.date).localeCompare(String(a.p.date)));
  return all.length ? all[0].p.src : 'hypo';
}

function renderItem(){
  const it = items.find(i => i.id === openItemId);
  if(!it){ closeItem(); return; }
  const est = itemEstimateTotal(it), paid = paidOf(it), pays = paymentsOf(it);
  const cat = catOf(it.category);
  const c = choiceOf(it), v = chosenVariant(c);
  const sameCat = choices.filter(x => x.budgetCat === it.category);
  const otherCh = choices.filter(x => x.budgetCat !== it.category);
  const chOpt = x => `<option value="${esc(x.id)}"${x.id === it.choice ? ' selected' : ''}>${esc(x.title)}${x.status === 'rozhodnuto' ? ' ✓' : (x.status === 'objednano' ? ' 📦' : '')}</option>`;
  const itemLogs = logs.filter(l => l.item === it.id);
  const payRows = pays.map(p => `<tr>
      <td><input type="date" data-k="pay|${esc(p.id)}|date" data-pay="${esc(p.id)}" data-pf="date" value="${esc(p.date || '')}"></td>
      <td><input type="number" min="0" step="1" data-k="pay|${esc(p.id)}|amount" data-pay="${esc(p.id)}" data-pf="amount" value="${p.amount || ''}" class="num"></td>
      <td><select data-k="pay|${esc(p.id)}|src" data-pay="${esc(p.id)}" data-pf="src">${PAY_SRC.map(s => `<option value="${s.id}"${(p.src || '') === s.id ? ' selected' : ''}>${s.icon} ${s.label}</option>`).join('')}</select></td>
      <td><input type="text" data-k="pay|${esc(p.id)}|note" data-pay="${esc(p.id)}" data-pf="note" value="${esc(p.note || '')}" placeholder="záloha, faktura č.…"></td>
      <td><input type="url" data-k="pay|${esc(p.id)}|link" data-pay="${esc(p.id)}" data-pf="link" value="${esc(p.link || '')}" placeholder="odkaz na fakturu">${p.link ? ` <a href="${esc(p.link)}" target="_blank" rel="noopener" title="Otevřít">🔗</a>` : ''}</td>
      <td><button type="button" class="rz-icon-btn danger" data-paydel="${esc(p.id)}" title="Smazat platbu" aria-label="Smazat platbu">🗑</button></td>
    </tr>`).join('');
  const inv = invoicedOf(it.id);
  const tabs = [['platby', `💳 Platby${pays.length ? ' (' + pays.length + ')' : ''}`], ['stav', '📌 Stav a plán'], ['fakturace', `🧾 Fakturace${inv.lines.length ? ' (' + inv.lines.length + ')' : ''}`], ['vyber', '🧭 Výběr'], ['historie', `🕘 Historie${itemLogs.length ? ' (' + itemLogs.length + ')' : ''}`]];
  keepFocus(itemBody, () => {
    itemBody.innerHTML = `
    <h2 id="itemTitle">${esc(it.name)}</h2>
    <p class="rz-item-meta">${cat ? cat.icon + ' ' + esc(cat.name) + ' · ' : ''}${it.qty ?? 1} ${esc(it.unit || '')} · odhad <b>${fmtMoney(est)}</b>${
      itemOfficialTotal(it) != null && itemOfficialTotal(it) !== est ? ` (oficiálně ${fmtMoney(itemOfficialTotal(it))})` : ''} · zaplaceno <b class="rz-paid">${fmtMoney(paid)}</b>${
      est ? ` · zbývá <b>${fmtMoney(Math.max(0, est - paid))}</b>` : ''}${inBudget(it) ? '' : ' · <span class="rz-over">mimo rozpočet</span>'}</p>
    <div class="rz-seg rz-seg-sm rz-item-tabs" role="tablist">${tabs.map(([id, l]) => `<button type="button" role="tab" data-itab="${id}" class="${itemTab === id ? 'on' : ''}">${l}</button>`).join('')}</div>

    <div class="rz-itab" ${itemTab === 'platby' ? '' : 'hidden'}>
      ${(() => { const ev = evidencedOf(it.id); if(!ev.total) return '';
        const ok = Math.abs(ev.total - paid) < 1;
        return `<p class="rz-evid ${ok ? 'ok' : 'warn'}">💸 Doloženo bankovními převody: <b>${fmtMoney(ev.total)}</b>${ev.share ? ` (přímo ${fmtMoney(ev.direct)} + podíl z uhrazených soupisů ${fmtMoney(ev.share)})` : ''}
          · v rozpočtu zaplaceno ${fmtMoney(paid)} ${ok ? '✓ sedí' : `⚠️ rozdíl ${fmtMoney(paid - ev.total)}`} · <button type="button" class="rz-linkbtn" data-goto-view="penize">Peníze →</button></p>`; })()}
      <div class="rz-paidall${it.paidAll ? ' on' : ''}">
        <label class="rz-item-check"><input type="checkbox" data-id="${esc(it.id)}" data-field="paidAll"${it.paidAll ? ' checked' : ''}>
          <span><b>✅ Zaplaceno celé</b> – konkrétní platby neznám${est ? ` (počítá se celý odhad ${fmtMoney(est)})` : ' (položka zatím nemá cenu)'}</span></label>
        ${it.paidAll && (paidExtraOf(it) > 0 || !pays.length) ? `<label class="rz-paidall-src">Z čeho: <select data-id="${esc(it.id)}" data-field="paidAllSrc">${PAY_SRC.map(s => `<option value="${s.id}"${(it.paidAllSrc || '') === s.id ? ' selected' : ''}>${s.icon} ${s.label}</option>`).join('')}</select></label>
          ${pays.length && paidExtraOf(it) > 0 ? `<small>Rozepsané platby ${fmtMoney(paid - paidExtraOf(it))}, zbytek ${fmtMoney(paidExtraOf(it))} se bere jako zaplacený.</small>` : ''}` : ''}
      </div>
      ${pays.length ? `<div class="tablewrap"><table class="rz-paytbl"><colgroup><col style="width:150px"><col style="width:130px"><col style="width:150px"><col><col style="width:210px"><col style="width:44px"></colgroup><thead><tr><th>Datum</th><th class="num">Částka Kč</th><th>Zdroj</th><th>Poznámka</th><th>Faktura</th><th></th></tr></thead>
        <tbody>${payRows}</tbody>
        <tfoot><tr class="sum"><td>Celkem</td><td class="num">${fmtMoney(paid)}</td><td colspan="4">${PAY_SRC.map(s => { const sm = pays.filter(p => (p.src || '') === s.id).reduce((a, p) => a + (Number(p.amount) || 0), 0); return sm ? `${s.icon} ${fmtMoney(sm)}` : ''; }).filter(Boolean).join(' · ')}</td></tr></tfoot>
        </table></div>` : '<p class="rz-chart-empty">Zatím žádná platba.</p>'}
      <form class="rz-payadd" id="payAdd">
        <b>+ Nová platba</b>
        <input type="date" name="date" value="${todayISO()}" aria-label="Datum platby" required>
        <input type="number" name="amount" min="1" step="1" placeholder="částka Kč" aria-label="Částka" required data-k="payadd|amount" data-keepval="1">
        <select name="src" aria-label="Zdroj platby">${PAY_SRC.map(s => `<option value="${s.id}"${s.id === lastSrc() ? ' selected' : ''}>${s.icon} ${s.label}</option>`).join('')}</select>
        <input type="text" name="note" placeholder="poznámka (záloha, doplatek…)" aria-label="Poznámka" data-k="payadd|note" data-keepval="1">
        <button class="btn primary" type="submit">Přidat platbu</button>
        ${est && paid < est ? `<button class="btn" type="button" data-payrest="${Math.round(est - paid)}" title="Předvyplnit zbývající částku">doplatek ${fmtMoney(est - paid)}</button>` : ''}
      </form>
    </div>

    <div class="rz-itab" ${itemTab === 'stav' ? '' : 'hidden'}>
      <div class="rz-item-grid">
        ${(() => { const b = baselineOf(it.id); if(!b.lines.length) return '';
          return `<div class="rz-item-wide rz-basebox"><b>📜 Výchozí plán (${esc(basePlanLabel())}): ${fmtMoney(b.sum)}</b>
            <small>${b.lines.map(l => `${esc(l.name)}${l.qty != null ? ` (${String(l.qty).replace('.', ',')} ${esc(l.unit || '')} × ${fmtMoney(l.price)})` : ''} = ${fmtMoney(planLineTotal(l))}${l.inSum === false ? ' · mimo součet' : ''}`).join('<br>')}</small>
            <small>Oficiálně ${fmtMoney(itemOfficialTotal(it))} · dnešní odhad ${fmtMoney(est)}${est != null ? ` (${est >= b.sum ? '+' : '−'}${fmtMoney(Math.abs((est || 0) - b.sum))} proti výchozímu plánu)` : ''}</small></div>`; })()}
        <label><span>Stav ceny</span>${stageSelectHTML(it, 'rz-dlg-in')}
          <small>💭 odhad = tip · 📨 nabídka = máme cenovou nabídku · ✍️ smlouva / objednáno = cena je závazná. Celé zaplacené položky se označí ✅ samy.</small></label>
        <label><span>Kdy se bude platit (zbytek)</span><input type="date" class="rz-dlg-in" data-id="${esc(it.id)}" data-field="planDate" value="${esc(it.planDate || '')}">
          <small>Promítne se do grafu „Plán plateb" – uvidíte, kolik peněz bude potřeba v&nbsp;kterém měsíci.</small></label>
        <label class="rz-item-wide"><span>Počítá se do rozpočtu</span>
          <span class="rz-item-check"><input type="checkbox" data-id="${esc(it.id)}" data-field="excluded"${inBudget(it) ? ' checked' : ''}> ${inBudget(it) ? 'ano – je v součtech a limitu' : 'ne – jen pro přehled (varianta, nápad, mimo stavbu)'}</span></label>
      </div>
    </div>

    <div class="rz-itab" ${itemTab === 'fakturace' ? '' : 'hidden'}>
      ${inv.lines.length ? `<p class="rz-item-help">Řádky ze soupisů prací / faktur přiřazené k této položce. Vyfakturováno celkem <b>${fmtMoney(inv.sum)}</b>${
        est ? ` z odhadu ${fmtMoney(est)} (${pctTxt(inv.sum, est)})` : ''}. Přiřazení měníš v pohledu <button type="button" class="rz-linkbtn" data-goto-view="fakturace">🧾 Fakturace</button>.</p>
        <div class="tablewrap"><table class="rz-invlist"><thead><tr><th>Soupis</th><th>Kdy</th><th>Popis</th><th class="num">Množství</th><th class="num">Částka</th></tr></thead><tbody>
        ${inv.lines.map(({ inv: s, line: l }) => `<tr><td>${esc(s.title || 'soupis')}</td><td>${esc(l.when || '')}</td><td>${esc(l.text || '')}${l.note ? `<span class="sub">${esc(l.note)}</span>` : ''}</td>
          <td class="num">${l.qty != null ? esc(String(l.qty).replace('.', ',')) + ' ' + esc(l.unit || '') : ''}</td><td class="num">${fmtMoney(lineAmount(l))}</td></tr>`).join('')}
        </tbody></table></div>`
      : `<p class="rz-chart-empty">K této položce zatím není přiřazený žádný řádek soupisu prací. Soupisy a faktury od zhotovitele evidujete v pohledu
        <button type="button" class="rz-linkbtn" data-goto-view="fakturace">🧾 Fakturace</button> – tam jde každý řádek přiřadit k položce rozpočtu.</p>`}
    </div>

    <div class="rz-itab" ${itemTab === 'vyber' ? '' : 'hidden'}>
      <p class="rz-item-help">Napoj položku na rozhodnutí ze stránky <a href="vybery.html">🧭 Výběry a&nbsp;rozhodnutí</a> (třeba okna, kuchyň, krytina).
        Až bude vybraná varianta, jedním klikem převezmeš její cenu do odhadu.</p>
      <label class="rz-item-wide"><span>Napojený výběr</span>
        <select class="rz-dlg-in" data-id="${esc(it.id)}" data-field="choice"><option value="">— nenapojeno —</option>
          ${sameCat.length ? `<optgroup label="Ze stejné kategorie">${sameCat.map(chOpt).join('')}</optgroup>` : ''}
          ${otherCh.length ? `<optgroup label="Ostatní výběry">${otherCh.map(chOpt).join('')}</optgroup>` : ''}
        </select></label>
      ${!choices.length ? `<p class="rz-chart-empty">${online() ? 'Výběry se načítají… (nebo zatím žádné nejsou)' : 'Výběry jsou dostupné jen online.'}</p>` : ''}
      ${c ? `<div class="rz-choice">
        <b>${esc(c.title)}</b> <span class="chip ${c.status === 'objednano' ? 'ok' : (c.status === 'rozhodnuto' ? 'acc' : 'warn')}">${c.status === 'objednano' ? '📦 objednáno' : (c.status === 'rozhodnuto' ? '✓ rozhodnuto' : '🤔 vybírá se')}</span>
        <ul>${(c.variants || []).map(x => `<li class="${x.id === c.chosen ? 'chosen' : ''}"><span>${x.id === c.chosen ? '✅ ' : ''}${esc(x.name || '')}</span><b>${num(x.price) != null ? fmtMoney(x.price) : '–'}</b>
          ${num(x.price) != null ? `<button type="button" class="btn" data-takeprice="${esc(x.id)}">↧ převzít cenu</button>` : ''}</li>`).join('') || '<li>Zatím žádné varianty.</li>'}</ul>
        ${v && num(v.price) != null ? `<p class="rz-item-help">Převzetí nastaví <b>Kč/j. odhad</b> = ${fmtMoney(v.price)} ÷ množství (${it.qty ?? 1}) a&nbsp;stav na ${c.status === 'objednano' ? '✍️ smlouva / objednáno' : '📨 nabídka'}.</p>` : ''}
      </div>` : ''}
    </div>

    <div class="rz-itab" ${itemTab === 'historie' ? '' : 'hidden'}>
      ${itemLogs.length ? `<ul class="rz-loglist">${itemLogs.map(l => logLine({ ...l, ts:l.ts }, false).replace('<time>', `<time title="${new Date(l.ts).toLocaleString('cs-CZ')}">${fmtDate(new Date(l.ts).toLocaleDateString('sv-SE'))} `)).join('')}</ul>`
        : '<p class="rz-chart-empty">U této položky zatím nejsou zaznamenané změny (historie se zapisuje od nasazení této funkce).</p>'}
    </div>`;
  });
}

function payDesc(p){ return `${fmtMoney(p.amount)}${p.date ? ' (' + fmtDate(p.date, { year:true }) + ')' : ''} · ${srcInfo(p.src).label}`; }
function savePayments(it, list, text){ return updateItem(it.id, paymentsPatch(list), text); }

itemBody.addEventListener('click', async e => {
  const t = e.target.closest('[data-itab]');
  if(t){ itemTab = t.dataset.itab; renderItem(); return; }
  const it = items.find(i => i.id === openItemId); if(!it) return;
  const del = e.target.closest('[data-paydel]');
  if(del){
    const p = paymentsOf(it).find(x => x.id === del.dataset.paydel); if(!p) return;
    if(!confirm('Smazat platbu ' + payDesc(p) + '?')) return;
    await savePayments(it, paymentsOf(it).filter(x => x.id !== p.id), 'smazána ' + payDesc(p));
    return;
  }
  const rest = e.target.closest('[data-payrest]');
  if(rest){ const f = $('payAdd'); f.amount.value = rest.dataset.payrest; f.amount.focus(); return; }
  const tp = e.target.closest('[data-takeprice]');
  if(tp){
    const c = choiceOf(it); const x = c && (c.variants || []).find(v => v.id === tp.dataset.takeprice); if(!x) return;
    const q = Number(it.qty) || 1;
    const patch = { priceUnoff: Math.round(Number(x.price) / q) };
    if((it.stage || 'odhad') === 'odhad' || c.status === 'objednano') patch.stage = c.status === 'objednano' ? 'smlouva' : 'nabidka';
    await updateItem(it.id, patch);
  }
});
itemBody.addEventListener('submit', async e => {
  if(e.target.id !== 'payAdd') return;
  e.preventDefault();
  const it = items.find(i => i.id === openItemId); if(!it) return;
  const f = e.target, amount = Number(f.amount.value);
  if(!(amount > 0)) { f.amount.focus(); return; }
  const p = { id:'', date: f.date.value || todayISO(), amount, src: f.src.value, note: f.note.value.trim(), link:'' };
  f.amount.value = ''; f.note.value = '';
  await savePayments(it, [...paymentsOf(it), p], 'přidána ' + payDesc(p));
});
itemBody.addEventListener('change', async e => {
  const el = e.target;
  const it = items.find(i => i.id === openItemId); if(!it) return;
  if(el.dataset.pay){
    const list = paymentsOf(it).map(p => ({ ...p }));
    const p = list.find(x => x.id === el.dataset.pay); if(!p) return;
    const before = payDesc(p);
    const f = el.dataset.pf;
    p[f] = f === 'amount' ? (Number(el.value) || 0) : el.value.trim();
    await savePayments(it, list, f === 'note' || f === 'link' ? null : `upravena ${before} → ${payDesc(p)}`);
    return;
  }
  if(el.dataset.id && el.dataset.field) handleFieldChange(el);
});

/* ---------- export a tisk ---------- */
function download(name, text, type){
  const blob = new Blob(['﻿' + text], { type });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
}
const csvCell = v => { if(v == null) return ''; if(typeof v === 'number') return String(Math.round(v * 100) / 100).replace('.', ','); const s = String(v); return /[;"\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
const csv = rows => rows.map(r => r.map(csvCell).join(';')).join('\r\n');
function exportItems(){
  const rows = [['Kategorie', 'Položka', 'V rozpočtu', 'Stav ceny', 'Množství', 'Jednotka', 'Kč/j. oficiální', 'Kč/j. odhad', 'Celkem oficiální', 'Celkem odhad',
    'Zaplaceno', 'Z hypotéky', 'Z vlastních', 'Zbývá zaplatit', 'Plánovaná platba', 'Poznámka', 'Odkaz']];
  categories.forEach(cat => items.filter(i => i.category === cat.id).forEach(it => {
    const pays = paymentsOf(it), x = paidExtraOf(it);
    const sm = s => pays.filter(p => p.src === s).reduce((a, p) => a + (Number(p.amount) || 0), 0) + ((it.paidAllSrc || '') === s ? x : 0);
    rows.push([cat.name, it.name, inBudget(it) ? 'ano' : 'ne', isPaidFull(it) ? 'Zaplaceno' : stageInfo(it.stage).label, it.qty ?? 1, it.unit || '',
      it.priceOff, it.priceUnoff, itemOfficialTotal(it), itemEstimateTotal(it), paidOf(it) || null, sm('hypo') || null, sm('vlastni') || null,
      remainingOf(it) || null, it.planDate || '', it.note || '', it.link || '']);
  }));
  download(`rozpocet-${todayISO()}.csv`, csv(rows), 'text/csv;charset=utf-8');
}
function exportPayments(){
  const rows = [['Datum', 'Položka', 'Kategorie', 'Částka Kč', 'Zdroj', 'Poznámka', 'Faktura']];
  const list = [];
  items.forEach(it => paymentsOf(it).forEach(p => list.push({ it, p })));
  list.sort((a, b) => String(a.p.date).localeCompare(String(b.p.date)));
  list.forEach(({ it, p }) => rows.push([p.date || '', it.name, (catOf(it.category) || {}).name || '', Number(p.amount) || 0, srcInfo(p.src).label, p.note || '', p.link || '']));
  download(`rozpocet-platby-${todayISO()}.csv`, csv(rows), 'text/csv;charset=utf-8');
}
function printBudget(){
  const G = grandTotals(), L = lim();
  const pa = $('printArea');
  const catRows = categories.map(catTotals).map(r => `<tr><td>${r.cat.icon} ${esc(r.cat.name)}</td><td class="n">${fmtMoney(r.off)}</td><td class="n">${fmtMoney(r.est)}</td><td class="n">${fmtMoney(r.paid)}</td><td class="n">${fmtMoney(r.rest)}</td></tr>`).join('');
  const itemTables = categories.map(cat => {
    const list = items.filter(i => i.category === cat.id && inBudget(i)); if(!list.length) return '';
    return `<h2>${cat.icon} ${esc(cat.name)}</h2><table><tr><th>Položka</th><th>Množství</th><th>Stav</th><th class="n">Odhad</th><th class="n">Zaplaceno</th><th>Plán platby</th></tr>
      ${list.map(it => `<tr><td>${esc(it.name)}${it.note ? `<br><small>${esc(it.note)}</small>` : ''}</td><td>${it.qty ?? 1} ${esc(it.unit || '')}</td><td>${isPaidFull(it) ? 'zaplaceno' : stageInfo(it.stage).label}</td>
        <td class="n">${fmtMoney(itemEstimateTotal(it))}</td><td class="n">${paidOf(it) ? fmtMoney(paidOf(it)) : '–'}</td><td>${it.planDate ? fmtDate(it.planDate, { year:true }) : ''}</td></tr>`).join('')}</table>`;
  }).join('');
  pa.innerHTML = `<h1>Rozpočet stavby RD Modřice</h1><p>Stav k ${fmtDate(todayISO(), { year:true })}</p>
    <table class="kv"><tr><td>Oficiální rozpočet</td><td class="n">${fmtMoney(G.off)}</td><td>Aktuální odhad</td><td class="n"><b>${fmtMoney(G.est)}</b></td></tr>
      <tr><td>Zaplaceno</td><td class="n">${fmtMoney(G.paid)}</td><td>Zbývá zaplatit</td><td class="n">${fmtMoney(Math.max(0, G.est - G.paid))}</td></tr>
      ${L.set ? `<tr><td>Hypotéka</td><td class="n">${fmtMoney(L.mortgage || 0)} (vyčerpáno ${fmtMoney(G.hypo)})</td><td>Vlastní prostředky</td><td class="n">${fmtMoney(L.own || 0)}</td></tr>
      <tr><td>Celkový limit</td><td class="n">${fmtMoney(L.total)}</td><td>${G.reserve ? 'Odhad s rezervou ' + fmtPct(L.reservePct) + ' %' : 'Volné do limitu'}</td><td class="n">${G.reserve ? fmtMoney(G.need) + ' · ' : ''}${L.total - G.need < 0 ? 'přes limit o ' + fmtMoney(G.need - L.total) : 'volné ' + fmtMoney(L.total - G.need)}</td></tr>` : ''}
    </table>
    <h2>Souhrn kategorií</h2><table><tr><th>Kategorie</th><th class="n">Oficiální</th><th class="n">Odhad</th><th class="n">Zaplaceno</th><th class="n">Zbývá</th></tr>${catRows}</table>
    ${itemTables}`;
  document.body.classList.add('rz-printing');
  const done = () => { document.body.classList.remove('rz-printing'); removeEventListener('afterprint', done); };
  addEventListener('afterprint', done);
  setTimeout(() => { window.print(); setTimeout(done, 1000); }, 50);
}
document.querySelector('.rz-export').addEventListener('click', e => {
  const b = e.target.closest('[data-export]'); if(!b) return;
  e.currentTarget.open = false;
  if(b.dataset.export === 'items') exportItems();
  else if(b.dataset.export === 'payments') exportPayments();
  else printBudget();
});
document.addEventListener('click', e => { const d = document.querySelector('.rz-export'); if(d.open && !d.contains(e.target)) d.open = false; });

/* ---------- výběry (jen čtení, REST) ---------- */
async function loadChoices(){
  try {
    choices = online() ? await listDocs('vybery', ['title', 'status', 'variants', 'chosen', 'budgetCat']) : localList('rdmodrice-vybery-v1');
  } catch(e){ choices = localList('rdmodrice-vybery-v1'); }
  choices.sort((a, b) => String(a.title || '').localeCompare(String(b.title || ''), 'cs'));
}

/* ---------- přepínání pohledů ---------- */
function render(){
  tips = [];
  renderStats();
  renderMeter();
  syncLimitInputs();
  if(view === 'tabulka') renderTable();
  else if(view === 'souhrn') renderSummary();
  else if(view === 'grafy') renderCharts();
  else if(view === 'fakturace') renderInvoices();
  else if(view === 'penize') renderMoney();
  else if(view === 'vychozi') renderPlans();
  else renderHistory();
  if(openItemId) renderItem();
}
function applyViewVisibility(){
  document.querySelectorAll('[data-view]').forEach(b => { const on = b.dataset.view === view; b.classList.toggle('on', on); b.setAttribute('aria-selected', on); });
  $('viewTabulka').hidden = view !== 'tabulka'; $('viewSouhrn').hidden = view !== 'souhrn';
  $('viewGrafy').hidden = view !== 'grafy'; $('viewHistorie').hidden = view !== 'historie'; $('viewFakturace').hidden = view !== 'fakturace'; $('viewPenize').hidden = view !== 'penize'; $('viewVychozi').hidden = view !== 'vychozi';
  $('tableFilters').hidden = view !== 'tabulka';
}
function setView(v){
  if(!VIEWS.includes(v)) v = 'tabulka';
  view = v;
  try { localStorage.setItem(VIEW_KEY, v); } catch(e){}
  const u = new URL(location.href);
  if(v === 'tabulka') u.searchParams.delete('pohled'); else u.searchParams.set('pohled', v);
  history.replaceState(null, '', u.pathname + u.search + u.hash);
  applyViewVisibility();
  tipEl.hidden = true;
  render();
}
function setFilter(f){
  filter = f;
  document.querySelectorAll('#flt [data-f]').forEach(b => b.classList.toggle('on', b.dataset.f === f));
}
document.querySelectorAll('[data-view]').forEach(b => b.addEventListener('click', () => setView(b.dataset.view)));
$('flt').addEventListener('click', e => { const b = e.target.closest('[data-f]'); if(b){ setFilter(b.dataset.f); render(); } });
$('q').addEventListener('input', () => { query = fold($('q').value.trim()); render(); });

// odkazy „otevřít kategorii / ukázat položky / detail položky" ze souhrnu, grafů, měřáku a tabulky
document.addEventListener('click', e => {
  const gv = e.target.closest('[data-goto-view]');
  if(gv){ closeItem(); setView(gv.dataset.gotoView); window.scrollTo({ top: $('viewFakturace').offsetTop - 140, behavior:'smooth' }); return; }
  const o = e.target.closest('[data-open]');
  if(o && !itemBody.contains(o)){ e.preventDefault(); openItem(o.dataset.open, o.dataset.tab || null); return; }
  const g = e.target.closest('[data-goto-cat], [data-goto-filter]');
  if(!g) return;
  if(g.dataset.gotoFilter){ setFilter(g.dataset.gotoFilter); if(g.dataset.gotoFilter === 'vse'){ query = ''; $('q').value = ''; } }
  else if(filtering()){ setFilter('vse'); query = ''; $('q').value = ''; }
  setView('tabulka');
  const target = g.dataset.gotoCat ? document.getElementById('cat-' + g.dataset.gotoCat) : $('tableFilters');
  if(target) target.scrollIntoView({ behavior:'smooth', block:'start' });
});

let rzT = null, lastW = innerWidth;
addEventListener('resize', () => {
  if(view !== 'grafy' || innerWidth === lastW) return;
  lastW = innerWidth; clearTimeout(rzT); rzT = setTimeout(render, 150);
});

{
  let v = new URLSearchParams(location.search).get('pohled');
  if(!VIEWS.includes(v)){ try { v = localStorage.getItem(VIEW_KEY); } catch(e){} }
  view = VIEWS.includes(v) ? v : 'tabulka';
  applyViewVisibility();
  setFilter('vse');
  renderWho();
}

/* --- backend --- */
backend = await createBudgetStore({
  onItems: (list) => { items = list.slice().sort((a, b) => (Number(a.ts) || 0) - (Number(b.ts) || 0)); render(); },   // pořadí = ts (i v lokální záloze)
  onCategories: (list) => { categories = list; render(); },
  onLimits: (obj) => { limits = obj; render(); },
  onLog: (list) => { logs = list; if(view === 'historie' || openItemId) render(); },
  onMoves: (list) => { moves = list.slice(); render(); },
  onPlans: (list) => { plans = list.slice().sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')) || (a.ts || 0) - (b.ts || 0)); render(); },
  onInvoices: (list) => { invoices = list.slice().sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')) || (a.ts || 0) - (b.ts || 0)); render(); },
  onStatus: (kind, html) => {
    setStatus(kind, html);
    footEl.textContent = kind === 'ok'
      ? 'Rozpočet, limity, platby i historie změn se ukládají do sdílené online databáze (Firebase) a aktualizují se všem v reálném čase.'
      : 'Rozpočet se zatím ukládá jen v tomto prohlížeči.';
  }
});
loadChoices().then(() => render());

/* „zaplaceno celé" bez rozpisu – starší položku zároveň převede na pole plateb, ať se `paid` nesčítá dvakrát */
function setPaidAll(id, on){
  const it = items.find(i => i.id === id); if(!it) return;
  const patch = { paidAll: !!on };
  if(on && !Array.isArray(it.payments)) Object.assign(patch, paymentsPatch(paymentsOf(it)));
  if(on && it.paidAllSrc == null) patch.paidAllSrc = '';
  return updateItem(id, patch);
}

/* --- úprava polí (uloží se při opuštění pole / Enter) --- */
function handleFieldChange(el){
  const id = el.dataset.id, field = el.dataset.field;
  let val = el.value;
  if(field === 'excluded') return updateItem(id, { excluded: !el.checked });
  if(field === 'paidAll') return setPaidAll(id, el.checked);
  if(field === 'paidAllSrc') return updateItem(id, { paidAllSrc: val || '' });
  if(field === 'qty'){ val = val === '' ? 1 : Number(val); if(!isFinite(val)) val = 1; }
  else if(field === 'priceOff' || field === 'priceUnoff'){ val = val === '' ? null : Number(val); if(val != null && !isFinite(val)) val = null; }
  else if(field === 'planDate' || field === 'choice'){ val = val || null; }
  else { val = val.trim(); }
  return updateItem(id, { [field]: val });
}
rootEl.addEventListener('change', e => {
  const el = e.target;
  if(el.dataset.bulk){ if(el.checked) bulkSel.add(el.dataset.bulk); else bulkSel.delete(el.dataset.bulk); render(); return; }
  if(el.dataset.srcset){ setSource(el.dataset.srcset, el.value); return; }
  if(!el.matches('input[data-id][data-field], select[data-id][data-field]')) return;
  handleFieldChange(el);
});

rootEl.addEventListener('keydown', e => {
  if(e.key !== 'Enter') return;
  const el = e.target;
  if(el.matches('input[data-addcat]')){
    e.preventDefault();
    const name = el.value.trim(); if(!name) return;
    const catId = el.dataset.addcat;
    backend.addItem({ category:catId, name, qty:1, unit:'', priceOff:null, priceUnoff:null, note:'', link:null, ts:Date.now() })
      .then(() => log({ item:'', name, field:'item', to:'přidána položka do „' + ((catOf(catId) || {}).name || '') + '“' }))
      .catch(err => { console.error(err); alert('Přidání položky se nepodařilo.'); });
    el.value = '';
  } else if(el.matches('input[data-id]')){
    el.blur();
  }
});

/* --- kliknutí: smazat položku, přejmenovat/smazat kategorii, natáhnout cenu --- */
rootEl.addEventListener('click', async e => {
  const pa = e.target.closest('[data-paidall]');
  if(pa){ setPaidAll(pa.dataset.paidall, true); return; }
  const del = e.target.closest('[data-delitem]');
  if(del){ deleteItems([del.dataset.delitem]); return; }
  const rm = e.target.closest('[data-rowmenu]');
  if(rm){ openRowMenu(rm.dataset.rowmenu, rm); return; }
  const ren = e.target.closest('[data-rencat]');
  if(ren){
    const cat = categories.find(c => c.id === ren.dataset.rencat); if(!cat) return;
    const name = prompt('Nový název kategorie:', cat.name);
    if(name && name.trim() && name.trim() !== cat.name){
      const list = categories.map(c => c.id === cat.id ? { ...c, name:name.trim() } : c);
      backend.saveCategories(list).catch(err => { console.error(err); alert('Přejmenování se nepodařilo.'); });
    }
    return;
  }
  const del2 = e.target.closest('[data-delcat]');
  if(del2){
    const catId = del2.dataset.delcat;
    if(items.some(i => i.category === catId)){
      alert('Nejdřív přesuň nebo smaž všechny položky v této kategorii (přesuneš je výběrem jiné kategorie u položky).');
      return;
    }
    if(!confirm('Smazat prázdnou kategorii?')) return;
    backend.saveCategories(categories.filter(c => c.id !== catId)).catch(err => { console.error(err); alert('Smazání se nepodařilo.'); });
    return;
  }
  const fb = e.target.closest('[data-fetch]');
  if(fb){
    const it = items.find(i => i.id === fb.dataset.fetch); if(!it || !it.link) return;
    const orig = fb.textContent;
    fb.disabled = true; fb.textContent = '…';
    try {
      const price = await fetchPriceFromLink(it.link);
      await updateItem(it.id, { priceUnoff:price });
    } catch(err){
      alert('Cenu se nepodařilo načíst automaticky (' + (err && err.message ? err.message : 'chyba') + '). Zadej ji prosím ručně.');
    } finally {
      fb.disabled = false; fb.textContent = orig;
    }
  }
});

/* --- nová kategorie --- */
function addCategory(){
  const input = $('newCatName');
  const name = input.value.trim(); if(!name) return;
  const id = 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  backend.saveCategories([...categories, { id, name, icon:'📦' }])
    .catch(err => { console.error(err); alert('Přidání kategorie se nepodařilo.'); });
  input.value = '';
}
$('addCatBtn').addEventListener('click', addCategory);
$('newCatName').addEventListener('keydown', e => { if(e.key === 'Enter') addCategory(); });
