#!/usr/bin/env python3
"""Obousměrná synchronizace Poptávek: Notion ⇄ web (Firestore kolekce `poptavky`).

Notion je hlavní zdroj pravdy. Skript pouští GitHub Action každých ~10 minut
(.github/workflows/notion-sync.yml), jde spustit i ručně:

    NOTION_TOKEN=secret_… python3 tools/notion_sync.py          # synchronizace
    NOTION_TOKEN=secret_… python3 tools/notion_sync.py --dry    # jen vypíše, co by udělal

Co se synchronizuje (databáze „Poptávky“ v Notionu ↔ dokument v `poptavky`):
  Poptávka ↔ title, Stav ↔ status, Kdo řeší ↔ who, Poptat do ↔ due, Skupina ↔ group,
  Část domu ↔ zones (+ zonesExtra pro hodnoty, které silueta nezná),
  Pozice v siluetě ↔ pin, Dodací lhůta ↔ lead, Zadání ↔ spec, Odkaz ↔ link,
  Fáze (relace na Harmonogram v Notionu) ↔ phase (fáze harmonogramu webu, mapování
  `phaseMap` v assets/poptavky-zony.json), Nabídky (databáze Cenové nabídky,
  vazba Poptávka) ↔ offers + chosen, komentáře stránky ↔ notes.

Jak se řeší změny na obou stranách: u každé položky si skript pamatuje (pole `nsync`
v dokumentu na webu), jak pole vypadalo při minulé synchronizaci – zvlášť na webu
a zvlášť v Notionu. Změnilo-li se pole jen na jedné straně, přenese se na druhou;
změnilo-li se na obou, vyhrává Notion.

Mazání: smazání na webu = stránka v Notionu se archivuje (web nejdřív jen označí
`deleted:true`). Archivace / smazání v Notionu = položka zmizí z webu. Nabídky se
v Notionu nemažou (pravidlo „starší záznam se nemaže“) – odebrání na webu jen zruší vazbu.
Komentáře v Notionu jde přes API jen přidávat, smazání poznámky na webu se nepropíše.
"""
import json
import os
import pathlib
import re
import sys
import time
import unicodedata
import urllib.error
import urllib.parse
import urllib.request

ROOT = pathlib.Path(__file__).resolve().parent.parent
CFG = json.loads((ROOT / 'assets' / 'poptavky-zony.json').read_text(encoding='utf-8'))

NOTION_DB = os.environ.get('NOTION_DB_POPTAVKY', '4368236270d18175a33cd981a9115ae8')
OFFERS_DB = os.environ.get('NOTION_DB_NABIDKY', '82addb9d78a34d5d9275d172a5001df6')
PHASES_DB = os.environ.get('NOTION_DB_FAZE', 'ea5b16a48e4f475b9fe02779a1a2d5c7')
SUPPLIERS_DB = os.environ.get('NOTION_DB_DODAVATELE', '16b434f8a4eb4a9f88528d300b648ab7')
COLL = 'poptavky'

# ---------- číselníky ----------
STATE_N2W = {s['notion']: s['id'] for s in CFG['states']}
STATE_W2N = {s['id']: s['notion'] for s in CFG['states']}
GROUP_N2W = {g['name']: g['id'] for g in CFG['groups']}
GROUP_W2N = {g['id']: g['name'] for g in CFG['groups']}
WHO_N2W = {w['name']: w['id'] for w in CFG['who']}
WHO_W2N = {w['id']: w['name'] for w in CFG['who']}
ZONE_ID2NAME = {z['id']: z['name'] for z in CFG['zones']}
ZONE_NAME2ID = {z['name']: z['id'] for z in CFG['zones']}
OSTATE_N2W = {'poptáno': 'ceka', 'nová': 'prisla', 'zvažuje se': 'prisla', 'přijata': 'prijata',
              'zamítnuta': 'zamitnuta', 'nahrazena': 'nahrazena'}
OSTATE_W2N = {'ceka': 'poptáno', 'prisla': 'zvažuje se', 'prijata': 'přijata', 'zamitnuta': 'zamítnuta',
              'nahrazena': 'nahrazena'}
OFFER_CAT = [('okna', 'okna a dveře'), ('dvere', 'okna a dveře'), ('stresni_okna', 'okna a dveře'),
             ('vrata', 'garážová vrata'), ('stineni', 'stínění a rolety'), ('klima', 'klimatizace'),
             ('fve', 'FVE'), ('tc', 'tepelné čerpadlo'), ('krb', 'krb')]

FIELDS = ['title', 'status', 'who', 'due', 'group', 'zones', 'pin', 'lead', 'spec', 'link', 'phase']
OFIELDS = ['supplier', 'name', 'price', 'date', 'valid', 'state', 'link', 'note']
MISSING = object()


def fold(s):
    s = unicodedata.normalize('NFD', str(s or ''))
    return ''.join(c for c in s if unicodedata.category(c) != 'Mn').lower()


def nid(x):
    """Notion id bez pomlček (32 hex) – z id i z URL."""
    m = re.search(r'([0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12})(?![0-9a-f])', str(x or '').lower())
    return m.group(1).replace('-', '') if m else ''


def infer_zones(title, spec):
    """Stejný odhad části domu jako inferZones() v assets/poptavky.js."""
    pairs = sorted(((h, z['id']) for z in CFG['zones'] for h in z.get('hints', [])), key=lambda p: -len(p[0]))

    def run(txt):
        t = ' ' + fold(txt) + ' '
        out = []
        for h, zid in pairs:
            i = t.find(h)
            if i < 0:
                continue
            t = t[:i] + ' ' * len(h) + t[i + len(h):]
            if zid not in out:
                out.append(zid)
        return out
    a = run(title)
    return a if a else run(spec)


def norm(v):
    if v is None or v == '' or v == []:
        return None
    if isinstance(v, float) and v.is_integer():
        return int(v)
    if isinstance(v, list):
        return [norm(x) for x in v]
    if isinstance(v, dict):
        return {k: norm(x) for k, x in sorted(v.items())}
    return v


def same(a, b):
    return norm(a) == norm(b)


# ============================================================
#  HTTP klienti
# ============================================================
class HttpError(Exception):
    def __init__(self, code, body):
        super().__init__(f'HTTP {code}: {body[:300]}')
        self.code = code


def http(method, url, headers=None, body=None, retries=4):
    data = json.dumps(body).encode() if body is not None else None
    for attempt in range(retries + 1):
        req = urllib.request.Request(url, data=data, method=method, headers={'Content-Type': 'application/json', **(headers or {})})
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                raw = r.read()
                return json.loads(raw) if raw else {}
        except urllib.error.HTTPError as e:
            txt = e.read().decode('utf-8', 'replace')
            if e.code in (429, 500, 502, 503, 504) and attempt < retries:
                time.sleep(float(e.headers.get('Retry-After') or 2 ** attempt))
                continue
            raise HttpError(e.code, txt)
        except urllib.error.URLError:
            if attempt < retries:
                time.sleep(2 ** attempt)
                continue
            raise


class Notion:
    def __init__(self, token):
        self.h = {'Authorization': f'Bearer {token}', 'Notion-Version': '2022-06-28'}
        self.users = {}

    def _r(self, method, path, body=None):
        time.sleep(0.34)   # limit API ~3 požadavky/s
        return http(method, 'https://api.notion.com/v1' + path, self.h, body)

    def query(self, db):
        out, cur = [], None
        while True:
            body = {'page_size': 100}
            if cur:
                body['start_cursor'] = cur
            j = self._r('POST', f'/databases/{db}/query', body)
            out += j.get('results', [])
            if not j.get('has_more'):
                return out
            cur = j.get('next_cursor')

    def page(self, pid):
        return self._r('GET', f'/pages/{pid}')

    def create(self, db, props):
        return self._r('POST', '/pages', {'parent': {'database_id': db}, 'properties': props})

    def update(self, pid, props=None, archived=None):
        body = {}
        if props:
            body['properties'] = props
        if archived is not None:
            body['archived'] = archived
        return self._r('PATCH', f'/pages/{pid}', body)

    def comments(self, pid):
        out, cur = [], None
        while True:
            q = {'block_id': pid, 'page_size': 100}
            if cur:
                q['start_cursor'] = cur
            j = self._r('GET', '/comments?' + urllib.parse.urlencode(q))
            out += j.get('results', [])
            if not j.get('has_more'):
                return out
            cur = j.get('next_cursor')

    def add_comment(self, pid, text):
        return self._r('POST', '/comments', {'parent': {'page_id': pid}, 'rich_text': rt(text)})

    def user_name(self, uid):
        if uid not in self.users:
            try:
                self.users[uid] = self._r('GET', f'/users/{uid}').get('name') or 'Notion'
            except Exception:
                self.users[uid] = 'Notion'
        return self.users[uid]

    def me(self):
        try:
            return self._r('GET', '/users/me').get('id')
        except Exception:
            return None


def fs_enc(v):
    if v is None:
        return {'nullValue': None}
    if isinstance(v, bool):
        return {'booleanValue': v}
    if isinstance(v, int):
        return {'integerValue': str(v)}
    if isinstance(v, float):
        return {'doubleValue': v}
    if isinstance(v, str):
        return {'stringValue': v}
    if isinstance(v, (list, tuple)):
        return {'arrayValue': {'values': [fs_enc(x) for x in v]}}
    if isinstance(v, dict):
        return {'mapValue': {'fields': {k: fs_enc(x) for k, x in v.items()}}}
    raise TypeError(type(v))


def fs_dec(v):
    if not isinstance(v, dict):
        return None
    if 'stringValue' in v:
        return v['stringValue']
    if 'integerValue' in v:
        return int(v['integerValue'])
    if 'doubleValue' in v:
        return v['doubleValue']
    if 'booleanValue' in v:
        return v['booleanValue']
    if 'timestampValue' in v:
        return v['timestampValue']
    if 'arrayValue' in v:
        return [fs_dec(x) for x in v['arrayValue'].get('values', [])]
    if 'mapValue' in v:
        return {k: fs_dec(x) for k, x in v['mapValue'].get('fields', {}).items()}
    return None


class Firestore:
    def __init__(self):
        cfg = (ROOT / 'assets' / 'firebase-config.js').read_text(encoding='utf-8')
        self.key = re.search(r'apiKey:\s*"([^"]+)"', cfg).group(1)
        proj = re.search(r'projectId:\s*"([^"]+)"', cfg).group(1)
        self.base = f'https://firestore.googleapis.com/v1/projects/{proj}/databases/(default)/documents'

    def _u(self, path, extra=None):
        q = [('key', self.key)] + list(extra or [])
        return f'{self.base}/{path}?' + urllib.parse.urlencode(q)

    def list(self, coll):
        out, tok = [], ''
        while True:
            extra = [('pageSize', '300')] + ([('pageToken', tok)] if tok else [])
            j = http('GET', self._u(coll, extra))
            for d in j.get('documents', []):
                o = {k: fs_dec(v) for k, v in d.get('fields', {}).items()}
                o['id'] = d['name'].rsplit('/', 1)[1]
                out.append(o)
            tok = j.get('nextPageToken', '')
            if not tok:
                return out

    def get(self, coll, did):
        try:
            d = http('GET', self._u(f'{coll}/{did}'))
        except HttpError as e:
            if e.code == 404:
                return None
            raise
        o = {k: fs_dec(v) for k, v in d.get('fields', {}).items()}
        o['id'] = did
        return o

    def create(self, coll, data):
        d = http('POST', self._u(coll), body={'fields': {k: fs_enc(v) for k, v in data.items()}})
        return d['name'].rsplit('/', 1)[1]

    def patch(self, coll, did, data):
        extra = [('updateMask.fieldPaths', k) for k in data]
        http('PATCH', self._u(f'{coll}/{did}', extra), body={'fields': {k: fs_enc(v) for k, v in data.items()}})

    def delete(self, coll, did):
        http('DELETE', self._u(f'{coll}/{did}'))


# ============================================================
#  Notion – čtení a zápis vlastností
# ============================================================
def rt(text):
    text = str(text or '')
    return [{'type': 'text', 'text': {'content': text[i:i + 1900]}} for i in range(0, len(text), 1900)] if text else []


def p_text(p):
    if not p:
        return ''
    arr = p.get('title') if p.get('type') == 'title' else p.get('rich_text')
    return ''.join(x.get('plain_text') or x.get('text', {}).get('content', '') for x in (arr or []))


def p_select(p):
    s = (p or {}).get('select')
    return s.get('name') if s else ''


def p_multi(p):
    return [x['name'] for x in (p or {}).get('multi_select') or []]


def p_date(p):
    d = (p or {}).get('date')
    return (d.get('start') or '')[:10] if d else None


def p_num(p):
    return (p or {}).get('number')


def p_url(p):
    return (p or {}).get('url') or ''


def p_rel(p):
    return [nid(x['id']) for x in (p or {}).get('relation') or []]


def page_title(pg):
    for p in pg.get('properties', {}).values():
        if p.get('type') == 'title':
            return p_text(p)
    return ''


# ============================================================
#  Synchronizace
# ============================================================
class Sync:
    def __init__(self, notion, fs, dry=False, log=print):
        self.n, self.fs, self.dry, self.log = notion, fs, dry, log
        self.stats = {'z Notionu': 0, 'do Notionu': 0, 'nové na webu': 0, 'nové v Notionu': 0, 'smazáno': 0, 'nabídky': 0, 'poznámky': 0}

    # ---------- fáze ----------
    def phase_n2w(self, nids, zones):
        for pid in nids:
            name = self.nphases.get(pid, '')
            for e in CFG['phaseMap']:
                if re.search(e['notion'], name, re.I) and (not e.get('zones') or set(e['zones']) & set(zones)):
                    w = next((p for p in self.wphases if re.search(e['web'], p.get('name', ''), re.I)), None)
                    if w:
                        return w['id']
        return None

    def phase_w2n(self, wid, zones):
        w = next((p for p in self.wphases if p['id'] == wid), None)
        if not w:
            return []
        for e in CFG['phaseMap']:
            if re.search(e['web'], w.get('name', ''), re.I) and (not e.get('zones') or set(e['zones']) & set(zones)):
                hit = [pid for pid, name in self.nphases.items() if re.search(e['notion'], name, re.I)]
                if hit:
                    return [hit[0]]
        return []

    # ---------- kanonické hodnoty ----------
    def W(self, d):
        zones = sorted([ZONE_ID2NAME[z] for z in d.get('zones') or [] if z in ZONE_ID2NAME] + list(d.get('zonesExtra') or []))
        pin = d.get('pin')
        return {
            'title': d.get('title') or '', 'status': d.get('status') or 'pripravit', 'who': d.get('who') or '',
            'due': d.get('due') or None, 'group': d.get('group') or 'ostatni', 'zones': zones,
            'pin': f"{round(pin['x'])},{round(pin['y'])}" if isinstance(pin, dict) and 'x' in pin else '',
            'lead': d.get('lead'), 'spec': d.get('spec') or '', 'link': d.get('link') or '', 'phase': d.get('phase') or None,
        }

    def N(self, pg):
        P = pg.get('properties', {})
        st, who, grp = p_select(P.get('Stav')), p_select(P.get('Kdo řeší')), p_select(P.get('Skupina'))
        return {
            'title': p_text(P.get('Poptávka')), 'status': STATE_N2W.get(st, 'pripravit'), 'who': WHO_N2W.get(who, who),
            'due': p_date(P.get('Poptat do')), 'group': GROUP_N2W.get(grp, 'ostatni'), 'zones': sorted(p_multi(P.get('Část domu'))),
            'pin': p_text(P.get('Pozice v siluetě')).strip(), 'lead': p_num(P.get('Dodací lhůta (týdny)')),
            'spec': p_text(P.get('Zadání')), 'link': p_url(P.get('Odkaz')), 'phase': sorted(p_rel(P.get('Fáze'))),
        }

    def n2w(self, f, v, ctx):
        """hodnota z Notionu → pole dokumentu na webu (dict)"""
        if f == 'zones':
            return {'zones': [ZONE_NAME2ID[x] for x in v if x in ZONE_NAME2ID], 'zonesExtra': [x for x in v if x not in ZONE_NAME2ID], 'zonesAuto': False}
        if f == 'pin':
            m = re.match(r'^\s*(-?\d+(?:\.\d+)?)\s*[,;]\s*(-?\d+(?:\.\d+)?)\s*$', v or '')
            return {'pin': {'x': float(m.group(1)), 'y': float(m.group(2))} if m else None}
        if f == 'phase':
            return {'phase': self.phase_n2w(v, ctx['zones'])}
        return {f: v}

    def w_of(self, f, patch, ctx):
        """kanonická webová hodnota z n2w patche"""
        if f == 'zones':
            return sorted([ZONE_ID2NAME[z] for z in patch['zones']] + patch['zonesExtra'])
        if f == 'pin':
            p = patch['pin']
            return f"{round(p['x'])},{round(p['y'])}" if p else ''
        return patch[f]

    def w2n_prop(self, f, v, ctx):
        """kanonická webová hodnota → (vlastnost Notionu, kanonická hodnota Notionu)"""
        if f == 'title':
            return {'Poptávka': {'title': rt(v)}}, v
        if f == 'status':
            return {'Stav': {'select': {'name': STATE_W2N.get(v, 'k poptání')}}}, v
        if f == 'who':
            return {'Kdo řeší': {'select': {'name': WHO_W2N.get(v, v)} if v else None}}, v
        if f == 'due':
            return {'Poptat do': {'date': {'start': v} if v else None}}, v
        if f == 'group':
            return {'Skupina': {'select': {'name': GROUP_W2N.get(v, 'Služby a ostatní')}}}, v
        if f == 'zones':
            return {'Část domu': {'multi_select': [{'name': x} for x in v]}}, v
        if f == 'pin':
            return {'Pozice v siluetě': {'rich_text': rt(v)}}, v
        if f == 'lead':
            return {'Dodací lhůta (týdny)': {'number': v}}, v
        if f == 'spec':
            return {'Zadání': {'rich_text': rt(v)}}, v
        if f == 'link':
            return {'Odkaz': {'url': v or None}}, v
        if f == 'phase':
            ids = self.phase_w2n(v, ctx['zones']) if v else []
            return {'Fáze': {'relation': [{'id': x} for x in ids]}}, sorted(ids)
        raise KeyError(f)

    # ---------- nabídky ----------
    def ON(self, pg):
        P = pg.get('properties', {})
        sup = p_rel(P.get('Dodavatel'))
        return {
            'supplier': self.suppliers.get(sup[0], '') if sup else '', 'name': p_text(P.get('Nabídka')),
            'price': p_num(P.get('Cena (Kč)')), 'date': p_date(P.get('Datum nabídky')) or '', 'valid': p_date(P.get('Platnost do')) or '',
            'state': OSTATE_N2W.get(p_select(P.get('Stav')), 'prisla'), 'link': p_url(P.get('Zdroj')), 'note': p_text(P.get('Poznámka')),
        }

    @staticmethod
    def OW(o, chosen):
        return {'supplier': o.get('supplier') or '', 'name': o.get('name') or '', 'price': o.get('price'),
                'date': o.get('date') or '', 'valid': o.get('valid') or '',
                'state': 'prijata' if chosen and chosen == o.get('id') else (o.get('state') or 'prisla'),
                'link': o.get('link') or '', 'note': o.get('note') or ''}

    def supplier_id(self, name):
        if not name:
            return None
        f = fold(name)
        for sid, sname in self.suppliers.items():
            fs_ = fold(sname)
            if fs_ and (fs_ == f or fs_ in f or f in fs_):
                return sid
        if self.dry:
            return None
        pg = self.n.create(SUPPLIERS_DB, {'Firma / jméno': {'title': rt(name)}, 'Stav': {'select': {'name': 'nabídka'}}})
        sid = nid(pg['id'])
        self.suppliers[sid] = name
        return sid

    def o_prop(self, f, v):
        if f == 'supplier':
            sid = self.supplier_id(v)
            return {'Dodavatel': {'relation': [{'id': sid}] if sid else []}}
        if f == 'name':
            return {'Nabídka': {'title': rt(v or 'Nabídka')}}
        if f == 'price':
            return {'Cena (Kč)': {'number': v}}
        if f == 'date':
            return {'Datum nabídky': {'date': {'start': v} if v else None}}
        if f == 'valid':
            return {'Platnost do': {'date': {'start': v} if v else None}}
        if f == 'state':
            return {'Stav': {'select': {'name': OSTATE_W2N.get(v, 'zvažuje se')}}}
        if f == 'link':
            return {'Zdroj': {'url': v or None}}
        if f == 'note':
            return {'Poznámka': {'rich_text': rt(v)}}
        raise KeyError(f)

    def sync_offers(self, d, pid, base, zones):
        """Vrací (nový seznam nabídek na webu, chosen, nová báze nabídek)."""
        chosen = d.get('chosen')
        web = list(d.get('offers') or [])
        obase = dict(base.get('offers') or {})
        rel = set(self.offers_by_item.get(pid, set()))
        out, nbase, seen = [], {}, set()
        # 1) nabídky z webu
        for o in web:
            onid = o.get('nid') or ''
            if not onid and o.get('link'):            # výchozí nabídky mají odkaz na stránku v Notionu
                cand = nid(o['link'])
                if cand in self.offers and cand not in seen:
                    onid = cand
            wv = self.OW(o, chosen)
            if onid and onid in self.offers:
                if onid not in rel:
                    if onid in obase:                  # vazba v Notionu zrušena → z webu pryč
                        self.stats['nabídky'] += 1
                        continue
                    if not self.dry:                   # web nabídku spojil s existující stránkou
                        cur = p_rel(self.offers[onid]['properties'].get('Poptávka'))
                        self.n.update(onid, {'Poptávka': {'relation': [{'id': x} for x in sorted(set(cur) | {pid})]}})
                nv = self.ON(self.offers[onid])
                b = obase.get(onid) or {}
                bw, bn = b.get('w') or {}, b.get('n') or {}
                props, new_w = {}, dict(wv)
                for f in OFIELDS:
                    wch = f not in bw or not same(wv[f], bw[f])
                    nch = f not in bn or not same(nv[f], bn[f])
                    if nch or not b:
                        new_w[f] = nv[f]
                    elif wch and not same(wv[f], nv[f]):
                        props.update(self.o_prop(f, wv[f]))
                        nv[f] = wv[f]
                if props:
                    self.stats['nabídky'] += 1
                    if not self.dry:
                        self.n.update(onid, props)
                seen.add(onid)
                nbase[onid] = {'w': new_w, 'n': nv}
                out.append({**o, **new_w, 'nid': onid})
            elif onid and onid in obase:               # stránka nabídky zmizela z Notionu
                self.stats['nabídky'] += 1
                continue
            else:                                       # nová nabídka z webu → do Notionu
                props = {}
                for f in OFIELDS:
                    if f == 'supplier' or wv[f] not in (None, ''):
                        props.update(self.o_prop(f, wv[f]))
                if 'Nabídka' not in props:
                    props.update(self.o_prop('name', wv['supplier'] or 'Nabídka'))
                props['Poptávka'] = {'relation': [{'id': pid}]}
                props['Typ nabídky'] = {'select': {'name': 'čeká se na nabídku' if wv['state'] == 'ceka'
                                                   else 'konkrétní nabídka' if wv['price'] else 'orientační / ceník'}}
                cat = next((c for z, c in OFFER_CAT if z in zones), 'ostatní')
                props['Kategorie'] = {'select': {'name': cat}}
                self.stats['nabídky'] += 1
                if self.dry:
                    out.append(o)
                    continue
                pg = self.n.create(OFFERS_DB, props)
                onid = nid(pg['id'])
                self.offers[onid] = pg
                seen.add(onid)
                nbase[onid] = {'w': wv, 'n': wv}
                out.append({**o, 'nid': onid})
        # 2) nabídky, které jsou jen v Notionu
        for onid in sorted(rel - seen):
            if onid in obase:                           # na webu ji smazali → zrušit vazbu (záznam zůstává)
                self.stats['nabídky'] += 1
                if not self.dry:
                    cur = p_rel(self.offers[onid]['properties'].get('Poptávka'))
                    self.n.update(onid, {'Poptávka': {'relation': [{'id': x} for x in cur if x != pid]}})
                continue
            nv = self.ON(self.offers[onid])
            self.stats['nabídky'] += 1
            nbase[onid] = {'w': nv, 'n': nv}
            out.append({'id': 'n' + onid[:10], 'nid': onid, **nv, 'by': 'Notion', 'ts': int(time.time() * 1000)})
        # 3) vybraná nabídka = ta se stavem „přijata“
        new_chosen = None
        for o in out:
            if o.get('state') == 'prijata':
                new_chosen = new_chosen or o['id']
                o['state'] = 'prisla'
        return out, new_chosen, nbase

    # ---------- poznámky ↔ komentáře ----------
    def sync_notes(self, d, pid, base):
        notes = list(d.get('notes') or [])
        known = set(base.get('cids') or [])
        try:
            comments = self.n.comments(pid)
        except HttpError as e:
            self.log(f'  ! komentáře nejdou načíst ({e.code}) – zkontroluj oprávnění integrace „Read comments“')
            return notes, sorted(known), False
        have = {x.get('cid') for x in notes if x.get('cid')}
        changed = False
        for c in comments:
            cid = c['id']
            if cid in have or cid in known:
                known.add(cid)
                continue
            text = ''.join(x.get('plain_text', '') for x in c.get('rich_text', []))
            by = 'Notion'
            uid = (c.get('created_by') or {}).get('id')
            m = re.match(r'^([^:\n]{1,40}):\s+', text)
            if uid and uid == self.bot and m:
                by, text = m.group(1), text[m.end():]
            elif uid:
                by = self.n.user_name(uid)
            ts = c.get('created_time') or ''
            try:
                ms = int(time.mktime(time.strptime(ts[:19], '%Y-%m-%dT%H:%M:%S')) * 1000)
            except ValueError:
                ms = int(time.time() * 1000)
            notes.append({'id': 'c' + cid.replace('-', '')[:10], 'cid': cid, 'text': text, 'by': by, 'ts': ms})
            known.add(cid)
            changed = True
            self.stats['poznámky'] += 1
        for x in notes:
            if x.get('cid'):
                continue
            self.stats['poznámky'] += 1
            changed = True
            if self.dry:
                continue
            c = self.n.add_comment(pid, f"{x.get('by') or 'Web'}: {x.get('text') or ''}")
            x['cid'] = c['id']
            known.add(c['id'])
        return notes, sorted(known), changed

    # ---------- hlavní běh ----------
    def run(self):
        L = self.log
        self.bot = self.n.me()
        pages = self.n.query(NOTION_DB)
        self.offers = {nid(p['id']): p for p in self.n.query(OFFERS_DB)}
        self.offers_by_item = {}
        for oid, p in self.offers.items():
            for pid in p_rel(p['properties'].get('Poptávka')):
                self.offers_by_item.setdefault(pid, set()).add(oid)
        for p in pages:
            for oid in p_rel(p['properties'].get('Nabídky')):
                if oid in self.offers:
                    self.offers_by_item.setdefault(nid(p['id']), set()).add(oid)
        self.nphases = {nid(p['id']): page_title(p) for p in self.n.query(PHASES_DB)}
        self.suppliers = {nid(p['id']): page_title(p) for p in self.n.query(SUPPLIERS_DB)}
        self.wphases = self.fs.list('harmonogram_faze')
        docs = self.fs.list(COLL)
        L(f'Notion: {len(pages)} poptávek, {len(self.offers)} nabídek · web: {len(docs)} dokumentů')

        npages = {nid(p['id']): p for p in pages}
        by_notion = {d['notionId']: d for d in docs if d.get('notionId')}
        # první propojení: dokument bez notionId ↔ stránka se stejným Web ID nebo názvem
        for d in docs:
            if d.get('notionId') or d.get('deleted'):
                continue
            hit = next((pid for pid, p in npages.items() if p_text(p['properties'].get('Web ID')) == d['id'] and pid not in by_notion), None) \
                or next((pid for pid, p in npages.items() if pid not in by_notion and fold(p_text(p['properties'].get('Poptávka'))).strip() == fold(d.get('title')).strip()), None)
            if hit:
                d['notionId'] = hit
                d['_linked'] = True                    # notionId se zapíše v sync_pair
                by_notion[hit] = d
                L(f'  ↔ propojeno podle názvu: {d.get("title")}')

        # smazané na webu → archivovat v Notionu
        for d in docs:
            if not d.get('deleted'):
                continue
            pid = d.get('notionId')
            L(f'  🗑 smazáno na webu: {d.get("title")}')
            self.stats['smazáno'] += 1
            if not self.dry:
                if pid and pid in npages:
                    self.n.update(pid, archived=True)
                self.fs.delete(COLL, d['id'])
            npages.pop(pid, None)
            by_notion.pop(pid, None)

        # propojené dvojice a nové z Notionu
        for pid, pg in npages.items():
            d = by_notion.get(pid)
            if d:
                self.sync_pair(d, pid, pg)
            else:
                self.from_notion(pid, pg)

        # propojené dokumenty, jejichž stránka v dotazu chybí
        for d in docs:
            pid = d.get('notionId')
            if d.get('deleted') or not pid or pid in npages:
                continue
            gone = False
            try:
                pg = self.n.page(pid)
                gone = pg.get('archived') or pg.get('in_trash')
            except HttpError as e:
                gone = e.code in (404, 400)
            if gone:
                L(f'  🗑 v Notionu smazáno: {d.get("title")}')
                self.stats['smazáno'] += 1
                if not self.dry:
                    self.fs.delete(COLL, d['id'])

        # nové na webu → do Notionu
        for d in docs:
            if d.get('deleted') or d.get('notionId'):
                continue
            self.to_notion(d)

        if not self.dry:
            self.fs.patch(COLL + '_meta', 'seed', {'done': True, 'ts': int(time.time() * 1000)})
            self.fs.patch(COLL + '_meta', 'sync', {'ts': int(time.time() * 1000), 'ok': True,
                                                    'msg': ', '.join(f'{k}: {v}' for k, v in self.stats.items() if v) or 'beze změn'})
        L('Hotovo – ' + (', '.join(f'{k}: {v}' for k, v in self.stats.items() if v) or 'beze změn'))

    def ctx(self, d):
        return {'zones': list(d.get('zones') or [])}

    def sync_pair(self, d, pid, pg):
        base = d.get('nsync') or {}
        bw, bn = base.get('w') or {}, base.get('n') or {}
        W, N = self.W(d), self.N(pg)
        web_patch, props = {}, {}
        new_bw, new_bn = dict(bw), dict(bn)
        first = not bw
        for f in FIELDS:
            wch = f not in bw or not same(W[f], bw[f])
            nch = f not in bn or not same(N[f], bn[f])
            if nch or first:
                patch = self.n2w(f, N[f], self.ctx(d))
                wv = self.w_of(f, patch, self.ctx(d))
                if f == 'zones' and first:
                    patch.pop('zonesAuto', None)      # odhad části domu zůstává odhadem, dokud ho někdo nezmění
                if f == 'phase' and first and wv is None and W[f]:
                    # fáze webu, která v Notionu nemá obdobu, se při prvním propojení nemaže
                    wv = W[f]
                    patch = {'phase': W[f]}
                if not same(wv, W[f]) or (f == 'zones' and not first and d.get('zonesAuto')):
                    web_patch.update(patch)
                    if f == 'zones':
                        d.update(patch)
                new_bw[f], new_bn[f] = wv, N[f]
            elif wch:
                p, nv = self.w2n_prop(f, W[f], self.ctx(d))
                if not same(nv, N[f]):
                    props.update(p)
                new_bw[f], new_bn[f] = W[f], nv
        offers, chosen, obase = self.sync_offers({**d, **web_patch}, pid, base, self.ctx(d)['zones'])
        if not same(offers, d.get('offers') or []):
            web_patch['offers'] = offers
        if (chosen or None) != (d.get('chosen') or None):
            web_patch['chosen'] = chosen
            if chosen:
                web_patch['decidedBy'] = d.get('decidedBy') or 'Notion'
        notes, cids, nchanged = self.sync_notes(d, pid, base)
        if nchanged:
            web_patch['notes'] = notes
        if p_text(pg['properties'].get('Web ID')) != d['id']:
            props['Web ID'] = {'rich_text': rt(d['id'])}
        nurl = pg.get('url') or ''
        if nurl and d.get('notionUrl') != nurl:
            web_patch['notionUrl'] = nurl
        if d.get('notionId') != pid or d.get('_linked'):
            web_patch['notionId'] = pid
        nsync = {'w': new_bw, 'n': new_bn, 'offers': obase, 'cids': cids}
        if not same(nsync, base):
            web_patch['nsync'] = nsync
        if props:
            self.stats['do Notionu'] += 1
            self.log(f'  → Notion: {W["title"]} ({", ".join(props)})')
            if not self.dry:
                self.n.update(pid, props)
        if web_patch:
            vis = [k for k in web_patch if k not in ('nsync', 'notionUrl', 'notionId')]
            if vis:
                self.stats['z Notionu'] += 1
                self.log(f'  ← web: {N["title"]} ({", ".join(vis)})')
            if not self.dry:
                # pojistka: když mezitím někdo na webu upravil nabídky / poznámky, počkat na další běh
                cur = self.fs.get(COLL, d['id'])
                if cur is None:
                    return
                for k in ('offers', 'notes'):
                    if k in web_patch and not same(cur.get(k) or [], d.get(k) or []):
                        self.log(f'  … {N["title"]}: {k} se právě mění na webu, dořeší se příště')
                        web_patch.pop(k)
                        web_patch.pop('nsync', None)
                self.fs.patch(COLL, d['id'], web_patch)

    def from_notion(self, pid, pg):
        N = self.N(pg)
        zones = [ZONE_NAME2ID[x] for x in N['zones'] if x in ZONE_NAME2ID]
        extra = [x for x in N['zones'] if x not in ZONE_NAME2ID]
        auto = False
        if not N['zones']:
            zones = infer_zones(N['title'], N['spec'])
            auto = bool(zones)
        pin = self.n2w('pin', N['pin'], {})['pin']
        doc = {'title': N['title'], 'status': N['status'], 'who': N['who'], 'due': N['due'], 'group': N['group'],
               'zones': zones, 'zonesExtra': extra, 'zonesAuto': auto, 'pin': pin, 'lead': N['lead'], 'spec': N['spec'],
               'link': N['link'], 'phase': self.phase_n2w(N['phase'], zones), 'offers': [], 'chosen': None, 'notes': [],
               'createdBy': 'Notion', 'order': int(time.time() * 1000), 'ts': int(time.time() * 1000),
               'notionId': pid, 'notionUrl': pg.get('url') or ''}
        self.stats['nové na webu'] += 1
        self.log(f'  ＋ web: {N["title"]}{" (část domu odhadnuta: " + ", ".join(zones) + ")" if auto else ""}')
        if self.dry:
            return
        did = self.fs.create(COLL, doc)
        doc['id'] = did
        props = {'Web ID': {'rich_text': rt(did)}}
        if auto:
            props['Část domu'] = {'multi_select': [{'name': ZONE_ID2NAME[z]} for z in zones]}
        self.n.update(pid, props)
        pg['properties']['Web ID'] = {'type': 'rich_text', 'rich_text': [{'plain_text': did}]}
        pg['properties']['Část domu'] = {'multi_select': [{'name': ZONE_ID2NAME[z]} for z in zones]} if auto else pg['properties'].get('Část domu')
        self.sync_pair(doc, pid, pg)

    def to_notion(self, d):
        W = self.W(d)
        props = {}
        for f in FIELDS:
            p, _ = self.w2n_prop(f, W[f], self.ctx(d))
            props.update(p)
        props['Web ID'] = {'rich_text': rt(d['id'])}
        self.stats['nové v Notionu'] += 1
        self.log(f'  ＋ Notion: {W["title"]}')
        if self.dry:
            return
        pg = self.n.create(NOTION_DB, props)
        pid = nid(pg['id'])
        d['notionId'] = pid
        self.fs.patch(COLL, d['id'], {'notionId': pid, 'notionUrl': pg.get('url') or ''})
        self.offers_by_item.setdefault(pid, set())
        self.sync_pair(d, pid, pg)


def main():
    token = os.environ.get('NOTION_TOKEN', '').strip()
    if not token:
        print('NOTION_TOKEN není nastavený – synchronizace s Notionem se přeskakuje.')
        return 0
    dry = '--dry' in sys.argv
    fs = Firestore()
    try:
        Sync(Notion(token), fs, dry=dry).run()
    except Exception as e:      # stav chyby uložit, ať ho web ukáže
        print('CHYBA:', e)
        if not dry:
            try:
                fs.patch(COLL + '_meta', 'sync', {'ts': int(time.time() * 1000), 'ok': False, 'msg': str(e)[:300]})
            except Exception:
                pass
        return 1
    return 0


if __name__ == '__main__':
    sys.exit(main())
