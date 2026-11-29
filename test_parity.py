"""O servidor (Python) e a ficha (JavaScript) precisam calcular exatamente o mesmo."""
import json, random, sys, dukpy
from testlib import boot, check, summary
server, C = boot("/tmp/par.db")
S = {s['id']: s for s in json.load(open('static/systems.json', encoding='utf-8'))}
RULES = open('static/rules.js', encoding='utf-8').read(); random.seed(7)
def js_build(sysid, setup):
    c = S[sysid]['creation']; sy = S[sysid]
    js = RULES + "var c=%s;var d={name:'H',attributes:%s,skills:%s,resources:%s,info:%s,abilities:[],items:[]};RULES.activate(c,d);%s;RULES.apply(c,d);JSON.stringify(d)" % (
        json.dumps(c), json.dumps([{'name': a, 'value': sy['attrDefault']} for a in sy['attributes']]), json.dumps([{'name': k[0], 'value': k[1], 'attr': (k[2] if len(k) > 2 else '')} for k in sy['skills']]),
        json.dumps([{'name': r[0], 'cur': r[1], 'max': r[2], 'color': r[3]} for r in sy['resources']]), json.dumps([{'label': l, 'value': ''} for l in sy['info']]), setup)
    return json.loads(dukpy.evaljs(js))
bad = 0; n = 0
def cmp(sysid, setup, label):
    global bad, n
    d = js_build(sysid, setup); jsres = {r['name']: r['max'] for r in d['resources']}; jsattr = {a['name']: a['value'] for a in d['attributes']}
    r = server.derive(sysid, json.loads(json.dumps(d))); n += 1
    if r is None: bad += 1; print("sem derive", label); return
    attrs, maxes = r
    for k, v in maxes.items():
        if jsres.get(k) != v: bad += 1; print("DIFERE", sysid, label, k, "js", jsres.get(k), "py", v)
    if S[sysid]['creation']['kind'] in ('ordem', 'dnd'):
        for k, v in attrs.items():
            if jsattr.get(k) != v: bad += 1; print("DIFERE attr", sysid, label, k, jsattr.get(k), v)
for _ in range(60):
    cls = random.choice(['Combatente', 'Especialista', 'Ocultista']); nex = random.choice(S['ordem']['creation']['nex']); vals = [random.randint(0, 3) for _ in range(5)]
    tr = random.choice([0, 0, 1]); setup = "d.build.cls='%s';d.build.nex=%d;" % (cls, nex) + "".join(f"d.build.base['{a}']={v};" for a, v in zip(['Agilidade', 'Força', 'Intelecto', 'Presença', 'Vigor'], vals)) + ("d.build.powers=['Transcender'];" if tr and cls == 'Combatente' else "") + "d.build.inc={'Vigor':%d};" % random.choice([0, 1])
    cmp('ordem', setup, f"{cls} {nex} {vals}")
for _ in range(60):
    cls = random.choice(list(S['dnd5e']['creation']['classes'])); race = random.choice(['Anão', 'Elfo', 'Humano', 'Meio-Elfo', 'Draconato', 'Tiefling']); L = random.randint(1, 20)
    setup = "d.build.cls='%s';d.build.race='%s';d.build.level=%d;d.build.method='free';" % (cls, race, L) + "".join(f"d.build.base['{a}']={random.randint(6, 18)};" for a in ['Força', 'Destreza', 'Constituição', 'Inteligência', 'Sabedoria', 'Carisma']) + ("d.build.extra=['Força','Sabedoria'];" if race == 'Meio-Elfo' else "") + "d.build.asi={'Constituição':%d};" % random.choice([0, 1, 2])
    cmp('dnd5e', setup, f"{cls} {race} {L}")
for _ in range(40):
    cls = random.choice(list(S['t20']['creation']['classes'])); L = random.randint(1, 20)
    cmp('t20', "d.build.cls='%s';d.build.level=%d;d.attributes[2].value=%d;" % (cls, L, random.randint(-1, 4)), f"{cls} {L}")
for _ in range(40):
    cmp('cthulhu', "".join(f"d.attributes[{i}].value={random.choice(range(15, 95, 5))};" for i in range(8)) + "d.skills.filter(function(k){return k.name=='Mitos de Cthulhu'})[0].value=%d;" % random.choice([0, 0, 5, 12]), "coc")
check(f"servidor = navegador em {n} fichas aleatórias (Ordem, D&D, T20, Cthulhu)", bad, 0)
sys.exit(1 if summary() else 0)
