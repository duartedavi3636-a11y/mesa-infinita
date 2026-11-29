import json, sys, dukpy
from testlib import boot, check, summary
server, C = boot("/tmp/tp.db")
S = {s['id']: s for s in json.load(open('static/systems.json', encoding='utf-8'))}
RULES = open('static/rules.js', encoding='utf-8').read()
def build(sysid, setup):
    c = S[sysid]['creation']; sy = S[sysid]
    js = RULES + "var c=%s;var d={name:'Heroi',attributes:%s,skills:%s,resources:%s,info:%s,abilities:[],items:[],notes:''};RULES.activate(c,d);%s;RULES.apply(c,d);JSON.stringify(d)" % (
        json.dumps(c), json.dumps([{'name': a, 'value': sy['attrDefault']} for a in sy['attributes']]), json.dumps([{'name': k[0], 'value': k[1], 'attr': (k[2] if len(k) > 2 else '')} for k in sy['skills']]),
        json.dumps([{'name': r[0], 'cur': r[1], 'max': r[2], 'color': r[3]} for r in sy['resources']]), json.dumps([{'label': l, 'value': ''} for l in sy['info']]), setup)
    return json.loads(dukpy.evaljs(js))
res = lambda d, n: next(r for r in d['resources'] if r['name'] == n)

mestre, ana, bia = C(), C(), C()
for n, c in (("mestre", mestre), ("ana", ana), ("bia", bia)): c("POST", "register", {"email": n + "@t.com", "name": n, "password": "secret1"})

# ---------- 1. criação livre, travar valida e corrige
d = build('ordem', "d.build.cls='Combatente';d.build.nex=35;d.build.base['Vigor']=2;d.build.base['Presença']=1;d.build.origin='Militar';d.build.powers=[];")
s, ch = ana("POST", "characters", {"system": "ordem", "name": "Agente", "data": d}); cid = ch["id"]
check("ficha nasce destravada", ch["locked"], False)
d2 = json.loads(json.dumps(d)); res(d2, 'Pontos de Vida')['max'] = 9999; res(d2, 'Pontos de Vida')['cur'] = 9999
check("PUT livre antes de travar", ana("PUT", f"characters/{cid}", {"name": "Agente 2", "data": d2})[0], 200)
s, lk = ana("POST", f"characters/{cid}/lock", {"locked": True})
pv = res(lk['data'], 'Pontos de Vida'); check("travar recalcula PV máx (58) e corrige o 9999", (pv['max'], pv['cur']), (58, 58))
check("travar recalcula PE (2+1 + 6*(2+1)=21)", res(lk['data'], 'Pontos de Esforço')['max'], 21)
check("travar recalcula SAN (12+6*3=30)", res(lk['data'], 'Sanidade')['max'], 30)
check("ficha ficou travada", lk["locked"], True)
bad = build('ordem', "d.build.cls='Combatente';d.build.base['Força']=3;d.build.base['Vigor']=3;")
s, ch2 = ana("POST", "characters", {"system": "ordem", "name": "Trapaceiro", "data": bad})
check("travar com atributos fora da regra é recusado (400)", ana("POST", f"characters/{ch2['id']}/lock", {"locked": True})[0], 400)

# ---------- 2. proteção no backend: edição direta é ignorada
cur = ana("GET", f"characters/{cid}")[1]["data"]; hack = json.loads(json.dumps(cur))
res(hack, 'Pontos de Vida')['cur'] = 100; res(hack, 'Pontos de Vida')['max'] = 500; hack['attributes'][4]['value'] = 5; hack['build']['cls'] = 'Ocultista'; hack['notes'] = 'anotação livre'
s, r = ana("PUT", f"characters/{cid}", {"name": "Outro Nome", "data": hack})
after = ana("GET", f"characters/{cid}")[1]
check("PUT de ficha travada devolve campos ignorados", set(r['ignored']) >= {'resources', 'attributes', 'build', 'name'}, True)
check("PV continua o do servidor", (res(after['data'], 'Pontos de Vida')['cur'], res(after['data'], 'Pontos de Vida')['max']), (58, 58))
check("nome protegido", after['name'], "Agente 2"); check("classe protegida", after['data']['build']['cls'], 'Combatente')
check("campo livre (notas) é salvo", after['data']['notes'], 'anotação livre')
log = ana("GET", f"characters/{cid}/log")[1]; check("tentativa registrada no histórico", any(l['kind'] == 'bloqueio' for l in log), True)

# ---------- 3. dano e cura por botão: 58 - 12 = 46 ; sem passar do máximo; sem escrever valor
s, r = ana("POST", f"characters/{cid}/resource", {"name": "Pontos de Vida", "delta": -12, "reason": "Golpe de faca"})
check("dano -12 → 46", (s, r['resource']['cur']), (200, 46))
check("cura +100 limitada ao máximo", ana("POST", f"characters/{cid}/resource", {"name": "Pontos de Vida", "delta": 100})[1]['resource']['cur'], 58)
check("dano acima do atual não passa de 0", ana("POST", f"characters/{cid}/resource", {"name": "Pontos de Vida", "delta": -999})[1]['resource']['cur'], 0)
check("jogador não define valor exato (set) em ficha travada", ana("POST", f"characters/{cid}/resource", {"name": "Pontos de Vida", "set": 58})[0], 403)
ana("POST", f"characters/{cid}/resource", {"name": "Sanidade", "delta": -7, "reason": "Viu algo"}); ana("POST", f"characters/{cid}/resource", {"name": "Pontos de Esforço", "delta": -3})
log = ana("GET", f"characters/{cid}/log")[1]; kinds = [l['kind'] for l in log]
check("histórico tem dano, cura, sanidade e recurso", {'dano', 'cura', 'sanidade', 'recurso'} <= set(kinds), True)
check("histórico mostra antes→depois", any('58 → 46' in l['text'] and 'Golpe de faca' in l['text'] for l in log), True)
check("outro usuário não mexe nos recursos", bia("POST", f"characters/{cid}/resource", {"name": "Sanidade", "delta": 5})[0], 403)
check("outro usuário não lê a ficha fora de campanha", bia("GET", f"characters/{cid}")[0], 403)
check("outro usuário não usa habilidade", bia("POST", f"characters/{cid}/use", {"lib": "ordem:ataque-especial"})[0], 403)
check("recurso inexistente → 404", ana("POST", f"characters/{cid}/resource", {"name": "Ouro", "delta": 1})[0], 404)

# ---------- 4. campanha: mestre administra, travas e permissões
s, camp = mestre("POST", "campaigns", {"name": "Mesa", "system": "ordem", "settings": {"join_mode": "open"}}); k = camp['id']
ana("POST", "campaigns/join", {"invite": camp['invite']}); check("anexar ficha trava e fica no mestre", ana("PUT", f"campaigns/{k}/character", {"character_id": cid})[0], 200)
check("dono não destrava ficha em campanha", ana("POST", f"characters/{cid}/lock", {"locked": False})[0], 403)
check("mestre lê a ficha", mestre("GET", f"characters/{cid}")[1]['is_master'], True)
s, r = mestre("POST", f"characters/{cid}/resource", {"name": "Pontos de Vida", "set": 40, "reason": "Mestre ajusta"}); check("mestre define valor exato", r['resource']['cur'], 40)
mestre("PUT", f"campaigns/{k}", {"settings": {"resource_control": "master"}})
check("com controle do mestre, jogador não altera recurso", ana("POST", f"characters/{cid}/resource", {"name": "Pontos de Vida", "delta": 1})[0], 403)
check("com controle do mestre, mestre aplica dano", mestre("POST", f"characters/{cid}/resource", {"name": "Pontos de Vida", "delta": -12})[1]['resource']['cur'], 28)
mestre("PUT", f"campaigns/{k}", {"settings": {"resource_control": "player"}})
check("jogador volta a poder", ana("POST", f"characters/{cid}/resource", {"name": "Pontos de Vida", "delta": 2})[1]['resource']['cur'], 30)
# mestre edita ficha dos jogadores (evolui NEX); recálculo é do servidor
full = mestre("GET", f"characters/{cid}")[1]['data']; ed = json.loads(json.dumps(full)); ed['build']['nex'] = 50; res(ed, 'Pontos de Vida')['max'] = 7777
s, r = mestre("PUT", f"characters/{cid}", {"name": "Agente 2", "data": ed}); nv = mestre("GET", f"characters/{cid}")[1]['data']
check("mestre edita: NEX 50 → PV máx 20+2+9*(4+2)=76 (7777 corrigido)", res(nv, 'Pontos de Vida')['max'], 76)
check("histórico registra edição do mestre", any('Mestre editou' in l['text'] for l in mestre("GET", f"characters/{cid}/log")[1]), True)
check("mestre destrava", mestre("POST", f"characters/{cid}/lock", {"locked": False})[1]['locked'], False)
check("jogador de outra mesa não lê ficha", bia("GET", f"characters/{cid}")[0], 403)

# ---------- 5. usar habilidade (servidor rola, cobra recurso, aplica efeito)
mestre("POST", f"characters/{cid}/lock", {"locked": True})
check("habilidade não aprendida é recusada", ana("POST", f"characters/{cid}/use", {"lib": "ordem:tiro-de-cobertura"})[0], 400)
d3 = ana("GET", f"characters/{cid}")[1]['data']; d3['known'] = ['ordem:tiro-de-cobertura']
check("jogador não consegue se dar habilidades (known protegido)", (ana("PUT", f"characters/{cid}", {"name": "Agente 2", "data": d3})[1]['ignored'], ana("POST", f"characters/{cid}/use", {"lib": "ordem:tiro-de-cobertura"})[0]), (['known'], 400))
mestre("POST", f"characters/{cid}/lock", {"locked": False}); d3 = ana("GET", f"characters/{cid}")[1]['data']; d3['known'] = ['ordem:tiro-de-cobertura', 'ordem:armamento-pesado']
ana("PUT", f"characters/{cid}", {"name": "Agente 2", "data": d3}); mestre("POST", f"characters/{cid}/lock", {"locked": True})
pe0 = res(ana("GET", f"characters/{cid}")[1]['data'], 'Pontos de Esforço')['cur']
s, r = ana("POST", f"characters/{cid}/use", {"lib": "ordem:tiro-de-cobertura", "campaign_id": k})
check("usar Tiro de Cobertura: cobra 1 PE e faz teste de Pontaria", (s, r['cost']['amount'], r['cost']['after'], r['test']['label'].startswith('Teste: Pontaria')), (200, 1, pe0 - 1, True))
check("Armamento Pesado exige Força 2 (requisito verificado no servidor)", ana("POST", f"characters/{cid}/use", {"lib": "ordem:armamento-pesado"})[0], 400)
check("Ataque Especial é automático do Combatente e cobra 3 PE em NEX 50", (lambda r: (r['cost']['amount']))(ana("POST", f"characters/{cid}/use", {"lib": "ordem:ataque-especial"})[1]), 3)
pe = res(ana("GET", f"characters/{cid}")[1]['data'], 'Pontos de Esforço')['cur']
while pe >= 3: ana("POST", f"characters/{cid}/use", {"lib": "ordem:ataque-especial"}); pe -= 3
s, r = ana("POST", f"characters/{cid}/use", {"lib": "ordem:ataque-especial"}); check("PE insuficiente bloqueia e não cobra", (s, 'insuficientes' in r['error'], res(ana("GET", f"characters/{cid}")[1]['data'], 'Pontos de Esforço')['cur']), (400, True, pe))
mrolls = mestre("GET", f"campaigns/{k}/rolls")[1]; check("rolagem de habilidade aparece pro mestre", any('Tiro de Cobertura' in x['label'] for x in mrolls), True)
# D&D
dd = build('dnd5e', "d.build.cls='Clérigo';d.build.race='Anão';d.build.level=5;d.build.base['Sabedoria']=15;d.build.base['Constituição']=13;d.build.picks=['Medicina'];")
s, dc = ana("POST", "characters", {"system": "dnd5e", "name": "Irmã", "data": dd}); did = dc['id']; ana("POST", f"characters/{did}/lock", {"locked": True})
check("D&D: PV de Clérigo L5 (8+Con+2 ... ) calculado pelo servidor", res(ana("GET", f"characters/{did}")[1]['data'], 'Pontos de Vida')['max'], 8 + 2 + 4 * (5 + 2))
mestre2 = C(); mestre2("POST", "register", {"email": "m2@t.com", "name": "m2", "password": "secret1"}); s, cp2 = mestre2("POST", "campaigns", {"name": "D", "system": "dnd5e"})
ana("POST", "campaigns/join", {"invite": cp2['invite']}); ana("PUT", f"campaigns/{cp2['id']}/character", {"character_id": did}); mestre2("POST", f"characters/{did}/lock", {"locked": False})
dk = ana("GET", f"characters/{did}")[1]['data']; dk['known'] = ['dnd:cure-wounds', 'dnd:sacred-flame', 'dnd:fireball']; ana("PUT", f"characters/{did}", {"name": "Irmã", "data": dk}); mestre2("POST", f"characters/{did}/lock", {"locked": True})
ana("POST", f"characters/{did}/resource", {"name": "Pontos de Vida", "delta": -20})
s, r = ana("POST", f"characters/{did}/use", {"lib": "dnd:cure-wounds"})
check("Curar Ferimentos: 1d8+Sab(+2) cura e é limitada ao máximo", (s, r['applied']['after'] - r['applied']['before'] == min(r['effect']['total'], 20), r['effect']['modifier']), (200, True, 2))
s, r = ana("POST", f"characters/{did}/use", {"lib": "dnd:sacred-flame"}); check("Chama Sagrada no nível 1+: 1d8 (nível 5 → 2d8)", len(r['effect']['dice'][0]['values']), 2)
check("Bola de Fogo não é de Clérigo → recusada", ana("POST", f"characters/{did}/use", {"lib": "dnd:fireball"})[0], 400)
# manual
dm = ana("GET", f"characters/{did}")[1]['data']; dm['abilities'] = [{"name": "Golpe", "kind": "Ataque", "dice": "3d8", "effectType": "damage", "costRes": "Pontos de Vida", "costAmt": 1}]; ana("PUT", f"characters/{did}", {"name": "Irmã", "data": dm})
s, r = ana("POST", f"characters/{did}/use", {"index": 0}); check("habilidade manual 3d8: 3 dados, total=soma, custo cobrado", (len(r['effect']['dice'][0]['values']), r['effect']['total'] == sum(r['effect']['dice'][0]['values']), r['cost']['amount']), (3, True, 1))
dm['abilities'][0]['dice'] = 'xyz'; ana("PUT", f"characters/{did}", {"name": "Irmã", "data": dm}); pv1 = res(ana("GET", f"characters/{did}")[1]['data'], 'Pontos de Vida')['cur']
s, r = ana("POST", f"characters/{did}/use", {"index": 0}); check("fórmula inválida não cobra recurso", (s, res(ana("GET", f"characters/{did}")[1]['data'], 'Pontos de Vida')['cur']), (400, pv1))

# ---------- 6. dados: d2, 100 dados, limites
for faces in (2, 4, 6, 8, 10, 12, 20, 100):
    s, r = ana("POST", "rolls", {"dice": [{"n": 1, "faces": faces}], "label": "t"}); check(f"d{faces} rola", (s, 1 <= r['dice'][0]['values'][0] <= faces), (200, True))
s, r = ana("POST", "rolls", {"dice": [{"n": 100, "faces": 100}], "modifier": 0}); check("100d100 aceito", (s, len(r['dice'][0]['values'])), (200, 100))
check("101 dados recusado", ana("POST", "rolls", {"dice": [{"n": 101, "faces": 6}]})[0], 400)
check("40d6 + 61d8 recusado (total > 100)", ana("POST", "rolls", {"dice": [{"n": 40, "faces": 6}, {"n": 61, "faces": 8}]})[0], 400)
s, r = ana("POST", "rolls", {"dice": [{"n": 3, "faces": 12}], "modifier": 5}); check("3d12+5: total = soma + 5", r['total'], sum(r['dice'][0]['values']) + 5)
s, r = ana("POST", "rolls", {"dice": [{"n": 3, "faces": 10}], "modifier": -2}); check("3d10-2: total = soma − 2", r['total'], sum(r['dice'][0]['values']) - 2)

# ---------- 6b. brechas
dm = ana("GET", f"characters/{did}")[1]['data']; dm['abilities'] = [{"name": "Cura Falsa", "dice": "50d100", "effectType": "heal"}]; ana("PUT", f"characters/{did}", {"name": "Irmã", "data": dm})
pvb = res(ana("GET", f"characters/{did}")[1]['data'], 'Pontos de Vida')['cur']; s, r = ana("POST", f"characters/{did}/use", {"index": 0})
check("cura manual em ficha travada não é aplicada", (s, r['applied'], res(ana("GET", f"characters/{did}")[1]['data'], 'Pontos de Vida')['cur']), (200, None, pvb))
ana("POST", f"characters/{did}/resource", {"name": "Pontos de Vida", "delta": -10}); pvb = res(ana("GET", f"characters/{did}")[1]['data'], 'Pontos de Vida')['cur']
s, rr = ana("POST", "rolls", {"dice": [{"n": 1, "faces": 4}], "character_id": did, "label": "Poção"})
check("cura por rolagem em ficha travada: jogador não aplica", ana("POST", f"characters/{did}/resource", {"name": "Pontos de Vida", "roll_id": rr['id'], "sign": 1})[0], 403)
s, rm = mestre2("POST", "rolls", {"dice": [{"n": 1, "faces": 4}], "character_id": did, "label": "Poção"}); mx = res(ana("GET", f"characters/{did}")[1]['data'], 'Pontos de Vida')['max']
s2, r2 = mestre2("POST", f"characters/{did}/resource", {"name": "Pontos de Vida", "roll_id": rm['id'], "sign": 1}); check("mestre aplica o total de uma rolagem real", (s2, r2['resource']['cur']), (200, min(pvb + rm['total'], mx)))
check("mesma rolagem não vale duas vezes", mestre2("POST", f"characters/{did}/resource", {"name": "Pontos de Vida", "roll_id": rm['id'], "sign": 1})[0], 400)
check("rolagem de outra ficha/jogador não vale", bia("POST", f"characters/{did}/resource", {"name": "Pontos de Vida", "roll_id": rm['id']})[0], 403)

# ---------- 7. limite de 20 por sistema continua
for i in range(20): bia("POST", "characters", {"system": "t20", "name": f"x{i}", "data": {}})
check("21ª ficha T20 recusada", bia("POST", "characters", {"system": "t20", "name": "z", "data": {}})[0], 400); check("limite é por sistema (D&D ok)", bia("POST", "characters", {"system": "dnd5e", "name": "d", "data": {}})[0], 200)
sys.exit(1 if summary() else 0)
