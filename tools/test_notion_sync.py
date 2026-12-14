#!/usr/bin/env python3
"""Testy synchronizace Notion ⇄ web proti simulovanému Notionu a Firestore (bez sítě).

    python3 tools/test_notion_sync.py
"""
import copy
import itertools
import pathlib
import sys
import uuid

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import notion_sync as ns  # noqa: E402

DUAL = {(ns.NOTION_DB, 'Nabídky'): (ns.OFFERS_DB, 'Poptávka'), (ns.OFFERS_DB, 'Poptávka'): (ns.NOTION_DB, 'Nabídky')}
TYPES = {'Poptávka': 'title', 'Nabídka': 'title', 'Fáze': 'title', 'Firma / jméno': 'title'}


def to_read(name, v):
    """zápisový tvar vlastnosti → čtecí tvar (jako vrací API)"""
    k = next(iter(v))
    val = v[k]
    if k in ('title', 'rich_text'):
        val = [{'plain_text': x['text']['content'], 'text': x['text']} for x in val]
    if k == 'relation':
        val = [{'id': ns.nid(x['id'])} for x in val]
    return {'type': k, k: val}


class FakeNotion:
    def __init__(self):
        self.pages, self.cmts, self.calls = {}, {}, []
        self.bot = 'bot-1'

    def mk(self, db, props):
        pid = uuid.uuid4().hex
        pg = {'id': pid, 'url': f'https://www.notion.so/{pid}', 'db': db, 'archived': False,
              'properties': {k: to_read(k, v) for k, v in props.items()}}
        self.pages[pid] = pg
        for k, v in props.items():
            if 'relation' in v:
                self._dual(pg, k, [])
        return pg

    def _dual(self, pg, k, old):
        d = DUAL.get((pg['db'], k))
        if not d:
            return
        new = {x['id'] for x in pg['properties'][k]['relation']}
        for oid in set(old) | new:
            o = self.pages.get(oid)
            if not o:
                continue
            rel = {x['id'] for x in o['properties'].get(d[1], {}).get('relation', [])}
            rel = rel | {pg['id']} if oid in new else rel - {pg['id']}
            o['properties'][d[1]] = {'type': 'relation', 'relation': [{'id': x} for x in sorted(rel)]}

    def query(self, db):
        return [copy.deepcopy(p) for p in self.pages.values() if p['db'] == db and not p['archived']]

    def page(self, pid):
        return copy.deepcopy(self.pages[pid])

    def create(self, db, props):
        self.calls.append(('create', db))
        return copy.deepcopy(self.mk(db, props))

    def update(self, pid, props=None, archived=None):
        self.calls.append(('update', pid, tuple(props or ()), archived))
        pg = self.pages[pid]
        for k, v in (props or {}).items():
            old = [x['id'] for x in pg['properties'].get(k, {}).get('relation', [])]
            pg['properties'][k] = to_read(k, v)
            if 'relation' in v:
                self._dual(pg, k, old)
        if archived is not None:
            pg['archived'] = archived
        return copy.deepcopy(pg)

    def comments(self, pid):
        return copy.deepcopy(self.cmts.get(pid, []))

    def add_comment(self, pid, text, by=None):
        c = {'id': str(uuid.uuid4()), 'created_time': '2026-12-14T10:00:00.000Z',
             'created_by': {'id': by or self.bot}, 'rich_text': [{'plain_text': text}]}
        self.cmts.setdefault(pid, []).append(c)
        self.calls.append(('comment', pid))
        return c

    def user_name(self, uid):
        return 'Lucie Grmelová'

    def me(self):
        return self.bot


class FakeFS:
    def __init__(self):
        self.c = {'poptavky': {}, 'harmonogram_faze': {}, 'poptavky_meta': {}}
        self.ids = itertools.count(1)

    def list(self, coll):
        return [copy.deepcopy({**v, 'id': k}) for k, v in self.c.get(coll, {}).items()]

    def get(self, coll, did):
        v = self.c.get(coll, {}).get(did)
        return copy.deepcopy({**v, 'id': did}) if v is not None else None

    def create(self, coll, data):
        did = f'w{next(self.ids)}'
        self.c.setdefault(coll, {})[did] = copy.deepcopy(data)
        return did

    def patch(self, coll, did, data):
        self.c.setdefault(coll, {}).setdefault(did, {}).update(copy.deepcopy(data))

    def delete(self, coll, did):
        self.c[coll].pop(did, None)


def T(s):
    return {'title': [{'text': {'content': s}}]}


def R(s):
    return {'rich_text': [{'text': {'content': s}}]}


def SEL(s):
    return {'select': {'name': s}}


def setup():
    n, fs = FakeNotion(), FakeFS()
    ph = n.mk(ns.PHASES_DB, {'Fáze': T('Krov a střecha')})
    n.mk(ns.PHASES_DB, {'Fáze': T('Okna, dveře a stínění')})
    fs.c['harmonogram_faze'] = {'hP1': {'name': 'Krov a střešní krytina', 'start': '2027-01'},
                                'hP2': {'name': 'Okna, dveře a vrata', 'start': '2027-02'},
                                'hP3': {'name': 'Fasáda, izolace a vnitřní povrchy', 'start': '2027-04'}}
    sup = n.mk(ns.SUPPLIERS_DB, {'Firma / jméno': T('VELUX')})
    off = n.mk(ns.OFFERS_DB, {'Nabídka': T('GLU + VIU'), 'Cena (Kč)': {'number': 237370}, 'Stav': SEL('nová'),
                              'Dodavatel': {'relation': [{'id': sup['id']}]}})
    a = n.mk(ns.NOTION_DB, {'Poptávka': T('Střešní okna'), 'Stav': SEL('nabídky k porovnání'), 'Kdo řeší': SEL('Jirka (tchán)'),
                            'Skupina': SEL('Střecha'), 'Část domu': {'multi_select': [{'name': 'Střešní okna'}]},
                            'Fáze': {'relation': [{'id': ph['id']}]}, 'Nabídky': {'relation': [{'id': off['id']}]},
                            'Dodací lhůta (týdny)': {'number': 4}})
    b = n.mk(ns.NOTION_DB, {'Poptávka': T('Venkovní žaluzie'), 'Stav': SEL('k poptání'), 'Kdo řeší': SEL('Pepa elektrikář'),
                            'Skupina': SEL('Okna/dveře/fasáda')})
    c = n.mk(ns.NOTION_DB, {'Poptávka': T('Sauna'), 'Stav': SEL('k poptání'), 'Část domu': {'multi_select': [{'name': 'Wellness'}]}})
    n.add_comment(a['id'], 'Jirka slíbil zavolat Veluxu', by='user-lucka')
    return n, fs, a, b, c, off


def run(n, fs):
    s = ns.Sync(n, fs, log=lambda *_: None)
    s.run()
    return s


def doc(fs, title):
    return next(({**v, 'id': k} for k, v in fs.c['poptavky'].items() if v.get('title') == title), None)


def main():
    n, fs, a, b, c, off = setup()
    run(n, fs)
    A, B, C = doc(fs, 'Střešní okna'), doc(fs, 'Venkovní žaluzie'), doc(fs, 'Sauna')
    assert A and B and C, 'dokumenty z Notionu se nezaložily'
    assert A['status'] == 'nabidky' and A['who'] == 'Jirka' and A['zones'] == ['stresni_okna'] and A['phase'] == 'hP1', A
    assert A['offers'][0]['supplier'] == 'VELUX' and A['offers'][0]['price'] == 237370, A['offers']
    assert A['notes'][0]['by'] == 'Lucie Grmelová' and 'Veluxu' in A['notes'][0]['text'], A['notes']
    assert B['who'] == 'Pepa elektrikář' and B['zones'] == ['stineni'] and B['zonesAuto'], B   # odhad části domu
    assert C['zones'] == [] and C['zonesExtra'] == ['Wellness'], C                          # neznámá část domu → nezařazeno
    assert n.pages[b['id']]['properties']['Část domu']['multi_select'] == [{'name': 'Stínění'}], 'odhad se má zapsat i do Notionu'
    assert ns.p_text(n.pages[a['id']]['properties']['Web ID']) == A['id']

    # 2) opakovaný běh beze změn = žádné zápisy
    n.calls.clear()
    s = run(n, fs)
    assert not [x for x in n.calls if x[0] != 'comment'], n.calls
    assert not any(s.stats.values()), s.stats

    # 3) změny na obou stranách (různá pole) + konflikt (stejné pole → vyhrává Notion)
    fs.c['poptavky'][A['id']].update({'spec': 'Z webu', 'due': '2027-01-10', 'pin': {'x': 120, 'y': 200}})
    n.update(a['id'], {'Poptávka': T('Střešní okna VELUX'), 'Poptat do': {'date': {'start': '2027-01-20'}}})
    run(n, fs)
    A = fs.get('poptavky', A['id'])
    P = n.pages[a['id']]['properties']
    assert A['title'] == 'Střešní okna VELUX' and A['spec'] == 'Z webu' and A['due'] == '2027-01-20', A
    assert ns.p_text(P['Zadání']) == 'Z webu' and ns.p_date(P['Poptat do']) == '2027-01-20' and ns.p_text(P['Pozice v siluetě']) == '120,200'

    # 4) výběr nabídky na webu → v Notionu „přijata“; nová nabídka + poznámka z webu
    A = fs.get('poptavky', A['id'])
    offers = A['offers'] + [{'id': 'x1', 'supplier': 'Roto', 'name': 'Designo R8', 'price': 199000, 'state': 'prisla'}]
    fs.c['poptavky'][A['id']].update({'chosen': A['offers'][0]['id'], 'status': 'vybrano', 'offers': offers,
                                      'notes': A['notes'] + [{'id': 'm1', 'text': 'Bereme Velux', 'by': 'Vladimír', 'ts': 1}]})
    run(n, fs)
    assert ns.p_select(n.pages[off['id']]['properties']['Stav']) == 'přijata'
    assert ns.p_select(n.pages[a['id']]['properties']['Stav']) == 'vybráno'
    roto = [p for p in n.pages.values() if p['db'] == ns.OFFERS_DB and ns.page_title(p) == 'Designo R8']
    assert roto and ns.p_rel(roto[0]['properties']['Poptávka']) == [a['id']], 'nová nabídka se nezaložila / nepropojila'
    assert any(ns.page_title(p) == 'Roto' for p in n.pages.values() if p['db'] == ns.SUPPLIERS_DB), 'dodavatel se nezaložil'
    assert any('Vladimír: Bereme Velux' in x['rich_text'][0]['plain_text'] for x in n.cmts[a['id']])
    A = fs.get('poptavky', A['id'])
    assert A['chosen'] == A['offers'][0]['id'] and all(o.get('nid') for o in A['offers']), A['offers']
    n.calls.clear(); run(n, fs)
    assert not [x for x in n.calls if x[0] != 'comment'], ('nemá se nic měnit', n.calls)
    assert len([x for x in fs.get('poptavky', A['id'])['notes']]) == 2, 'poznámka se nesmí zdvojit'

    # 5) výběr nabídky v Notionu → na webu se přepne chosen
    n.update(roto[0]['id'], {'Stav': SEL('přijata')})
    n.update(off['id'], {'Stav': SEL('zamítnuta')})
    run(n, fs)
    A = fs.get('poptavky', A['id'])
    assert next(o for o in A['offers'] if o['id'] == A['chosen'])['name'] == 'Designo R8', A

    # 6) nová položka na webu → stránka v Notionu
    fs.c['poptavky']['w99'] = {'title': 'Kamerový systém', 'status': 'pripravit', 'who': 'oba', 'group': 'tzb',
                               'zones': ['elektro'], 'phase': 'hP3', 'offers': [], 'notes': []}
    run(n, fs)
    W = fs.get('poptavky', 'w99')
    assert W['notionId'] and ns.p_select(n.pages[W['notionId']]['properties']['Kdo řeší']) == 'Vladimír + Lucka'
    assert W['phase'] == 'hP3', 'fáze webu bez obdoby v Notionu se nemá smazat'

    # 7) mazání: na webu (tombstone) → archiv v Notionu; archiv v Notionu → pryč z webu
    fs.c['poptavky']['w99']['deleted'] = True
    n.update(b['id'], archived=True)
    run(n, fs)
    assert 'w99' not in fs.c['poptavky'] and n.pages[W['notionId']]['archived']
    assert doc(fs, 'Venkovní žaluzie') is None

    # 8) neznámá hodnota „Kdo řeší“ z webu jde do Notionu jako nová volba
    C = doc(fs, 'Sauna')
    fs.c['poptavky'][C['id']].update({'who': 'Soused Karel', 'pin': {'x': 990, 'y': 360}})
    run(n, fs)
    assert ns.p_select(n.pages[c['id']]['properties']['Kdo řeší']) == 'Soused Karel'
    # 9) web založený dřív než synchronizace: propojení podle názvu, nabídka podle odkazu na Notion – bez duplikátů
    n, fs, a, b, c, off = setup()
    fs.c['poptavky']['s1'] = {'title': 'Střešní okna', 'status': 'nabidky', 'zones': ['stresni_okna'], 'group': 'strecha',
                              'offers': [{'id': 'o1', 'supplier': 'VELUX', 'name': 'GLU + VIU', 'price': 237370, 'state': 'prisla',
                                          'link': off['url']}], 'notes': []}
    run(n, fs)
    assert len([p for p in n.pages.values() if p['db'] == ns.NOTION_DB]) == 3, 'nesmí vzniknout duplicitní stránka'
    assert len([p for p in n.pages.values() if p['db'] == ns.OFFERS_DB]) == 1, 'nesmí vzniknout duplicitní nabídka'
    S1 = fs.get('poptavky', 's1')
    assert S1['notionId'] == a['id'] and len(S1['offers']) == 1 and S1['offers'][0]['nid'] == off['id'], S1
    assert len(fs.c['poptavky']) == 3
    print('OK – všechny scénáře synchronizace prošly')


if __name__ == '__main__':
    main()
