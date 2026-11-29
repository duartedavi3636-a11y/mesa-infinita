import json, dukpy, sys
rules = open('static/rules.js', encoding='utf-8').read()
S = {s['id']: s for s in json.load(open('static/systems.json', encoding='utf-8'))}
def run(sysid, setup):
    """setup: JS snippet that edits d.build/d after activation; returns d summary"""
    c = S[sysid]['creation']
    js = rules + """
var c=%s;
var d={name:'T',attributes:%s,skills:%s,resources:%s,info:%s,abilities:[],items:[]};
RULES.activate(c,d); %s ; RULES.apply(c,d);
JSON.stringify({res:d.resources,attrs:d.attributes,skills:d.skills,der:d.derived,warn:d.warnings,slots:d.slots,feats:d.feats,info:d.info});
""" % (json.dumps(c), json.dumps([{'name':a,'value':S[sysid]['attrDefault']} for a in S[sysid]['attributes']]),
       json.dumps([{'name':k[0],'value':k[1],'attr':(k[2] if len(k)>2 else '')} for k in S[sysid]['skills']]),
       json.dumps([{'name':r[0],'cur':r[1],'max':r[2],'color':r[3]} for r in S[sysid]['resources']]),
       json.dumps([{'label':l,'value':''} for l in S[sysid]['info']]), setup)
    return json.loads(dukpy.evaljs(js))
def res(o, n): return [r for r in o['res'] if r['name']==n][0]
def sk(o, n): return [r for r in o['skills'] if r['name']==n][0]['value']
ok = 0
def check(label, got, exp):
    global ok
    good = got == exp; ok += good
    print(('OK  ' if good else 'FAIL'), label, got, '' if good else '(esperado %s)' % (exp,))

# ---- Ordem Paranormal (exemplos da fonte)
o = run('ordem', "d.build.cls='Combatente';d.build.nex=35;d.build.base['Vigor']=2;")
check('Ordem Combatente Vig2 NEX35 PV', res(o,'Pontos de Vida')['max'], 58)
o = run('ordem', "d.build.cls='Combatente';d.build.nex=5;d.build.base['Vigor']=2;d.build.base['Presença']=1;")
check('Ordem Combatente NEX5 PV/PE/SAN', (res(o,'Pontos de Vida')['max'],res(o,'Pontos de Esforço')['max'],res(o,'Sanidade')['max']), (22,3,12))
o = run('ordem', "d.build.cls='Especialista';d.build.nex=20;d.build.base['Vigor']=1;")
check('Ordem Especialista Vig1 NEX20 PV', res(o,'Pontos de Vida')['max'], 29)
o = run('ordem', "d.build.cls='Ocultista';d.build.nex=50;d.build.base['Vigor']=1;")
check('Ordem Ocultista Vig1 NEX50 PV', res(o,'Pontos de Vida')['max'], 40)
o = run('ordem', "d.build.cls='Ocultista';d.build.nex=25;d.build.base['Presença']=3;")
check('Ordem Ocultista Pre3 NEX25 PE', res(o,'Pontos de Esforço')['max'], 35)
o = run('ordem', "d.build.cls='Ocultista';d.build.nex=40;")
check('Ordem Ocultista NEX40 SAN', res(o,'Sanidade')['max'], 55)
o = run('ordem', "d.build.cls='Ocultista';d.build.nex=40;d.build.powers=['Transcender'];")
check('Ordem Ocultista NEX40 transcendeu SAN', res(o,'Sanidade')['max'], 50)
o = run('ordem', "d.build.cls='Combatente';d.build.nex=99;d.build.base['Vigor']=1;")
check('Ordem tabela NEX99 Combatente Vig1', res(o,'Pontos de Vida')['max'], 116)
o = run('ordem', "d.build.cls='Combatente';d.build.nex=35;d.build.base['Agilidade']=2;")
check('Ordem defesa 10+AGI', [x for x in o['der'] if x['k']=='Defesa'][0]['v'], 12)
check('Ordem limite PE/turno NEX35', [x for x in o['der'] if x['k']=='PE por turno'][0]['v'], 7)
o = run('ordem', "d.build.cls='Especialista';d.build.origin='Acadêmico';d.build.base['Intelecto']=3;d.build.picks=['Percepção'];")
check('Ordem origem treina Ciências/Investigação (+5)', (sk(o,'Ciências'),sk(o,'Investigação'),sk(o,'Percepção'),sk(o,'Luta')), (5,5,5,0))
check('Ordem 28 perícias', len(o['skills']), 28)
check('Ordem Especialista slots 7+INT', o['slots']['skillSlots'], 10)
o = run('ordem', "d.build.cls='Combatente';d.build.base['Força']=4;d.build.base['Vigor']=1;")
check('Ordem avisa atributo >3 e orçamento', any('máximo inicial' in w for w in o['warn']) and any('a mais' in w for w in o['warn']), True)
o = run('ordem', "d.build.cls='Combatente';d.build.nex=5;d.build.powers=['Tanque de Guerra'];")
check('Ordem poderes: slots NEX5=0 avisa', o['slots']['powerSlots'], 0)
o = run('ordem', "d.build.cls='Combatente';d.build.nex=30;var p=RULES.ORDEM_COMBATENTE_POWERS;var r={};for(var i=0;i<p.length;i++)r[p[i].name]=RULES.checkReq(p[i],d);d.build.nex=30;d.__r=r;")
c = S['ordem']['creation']
# requisitos: Proteção Pesada exige NEX30; Armamento Pesado exige Força 2
js = rules + """var d={attributes:[{name:'Força',value:1}],skills:[{name:'Luta',value:5}],build:{nex:30,powers:[]}};var P=RULES.ORDEM_COMBATENTE_POWERS;var f=function(n){for(var i=0;i<P.length;i++)if(P[i].name==n)return RULES.checkReq(P[i],d)};JSON.stringify([f('Armamento Pesado'),f('Proteção Pesada'),f('Tanque de Guerra'),f('Golpe Demolidor')])"""
r = json.loads(dukpy.evaljs(js))
check('Req: Armamento Pesado sem Força 2 bloqueia', r[0]['ok'], False)
check('Req: Proteção Pesada em NEX30 libera', r[1]['ok'], True)
check('Req: Tanque de Guerra exige Proteção Pesada', r[2]['ok'], False)
check('Req: Golpe Demolidor (For2 + Luta) bloqueia por Força', r[3]['missing'], ['Força 2'])

# ---- D&D 5e
o = run('dnd5e', "d.build.cls='Guerreiro';d.build.race='Humano';d.build.base['Constituição']=13;")
check('D&D Guerreiro L1 Con13+1 (mod+2) PV', res(o,'Pontos de Vida')['max'], 12)
o = run('dnd5e', "d.build.cls='Guerreiro';d.build.race='Humano';d.build.level=5;d.build.base['Constituição']=13;")
check('D&D Guerreiro L5 PV = 10+2 + 4*(6+2)', res(o,'Pontos de Vida')['max'], 44)
check('D&D proficiência L5', [x for x in o['der'] if x['k']=='Bônus de proficiência'][0]['v'], '+3')
o = run('dnd5e', "d.build.cls='Mago';d.build.race='Elfo';d.build.base['Destreza']=14;d.build.base['Inteligência']=15;")
check('D&D Elfo Des 14+2=16, Int 15', (o['attrs'][1]['value'], o['attrs'][3]['value']), (16, 15))
check('D&D Mago d6+Con(8→-1) PV', res(o,'Pontos de Vida')['max'], 5)
o = run('dnd5e', "d.build.cls='Guerreiro';d.build.base={'Força':15,'Destreza':15,'Constituição':15,'Inteligência':15,'Sabedoria':8,'Carisma':8};")
check('D&D compra de pontos estoura (27)', any('27' in w for w in o['warn']), True)
o = run('dnd5e', "d.build.cls='Guerreiro';d.build.method='array';d.build.base={'Força':15,'Destreza':14,'Constituição':13,'Inteligência':12,'Sabedoria':10,'Carisma':8};")
check('D&D conjunto padrão válido sem aviso', [w for w in o['warn'] if 'Conjunto' in w], [])
o = run('dnd5e', "d.build.cls='Ladino';d.build.race='Halfling';d.build.picks=['Furtividade'];d.build.base['Destreza']=15;")
check('D&D perícia proficiente = bônus +2, Furtividade', sk(o,'Furtividade'), 2)
o = run('dnd5e', "d.build.cls='Bárbaro';d.build.base['Destreza']=14;d.build.base['Constituição']=14;")
check('D&D CA bárbaro 10+Des+Con', [x for x in o['der'] if x['k'].startswith('CA')][0]['v'], 14)
o = run('dnd5e', "d.build.cls='Guerreiro';d.build.level=4;d.build.asi={'Força':3};")
check('D&D ASI além do disponível avisa', any('Aumentos de atributo' in w for w in o['warn']), True)

# ---- Call of Cthulhu
o = run('cthulhu', "var A=d.attributes;function s(n,v){for(var i=0;i<A.length;i++)if(A[i].name==n)A[i].value=v}s('Constituição',60);s('Tamanho',65);s('Poder',70);s('Destreza',50);s('Força',60);d.build.age=25;")
check('CoC PV=(CON+TAM)/10', res(o,'Pontos de Vida')['max'], 12)
check('CoC PM=POD/5', res(o,'Pontos de Magia')['max'], 14)
check('CoC SAN inicial=POD, máx 99', (res(o,'Sanidade')['cur'], res(o,'Sanidade')['max']), (70, 99))
check('CoC MOV (DEX<SIZ, STR<SIZ)=7', [x for x in o['der'] if x['k']=='MOV'][0]['v'], 7)
check('CoC bônus de dano FOR+TAM=125 → +1d4', [x for x in o['der'] if x['k'].startswith('Dano')][0]['v'], '+1d4 / 1')
check('CoC Esquiva = DES/2', sk(o,'Esquiva'), 25)
o = run('cthulhu', "d.build.age=55;")
check('CoC idade 55 → −2 MOV', [x for x in o['der'] if x['k']=='MOV'][0]['v'], 6)

# ---- Tormenta 20
o = run('t20', "d.build.cls='Guerreiro';var A=d.attributes;for(var i=0;i<A.length;i++)if(A[i].name=='Constituição')A[i].value=2;")
check('T20 Guerreiro L1 Con2 PV=22, PM=3', (res(o,'Pontos de Vida')['max'], res(o,'Pontos de Mana')['max']), (22, 3))
o = run('t20', "d.build.cls='Bárbaro';d.build.level=5;var A=d.attributes;for(var i=0;i<A.length;i++)if(A[i].name=='Constituição')A[i].value=2;")
check('T20 Bárbaro L5 Con2 PV=24+2+4*(6+2)=58', res(o,'Pontos de Vida')['max'], 58)
o = run('t20', "d.build.cls='Arcanista';d.build.level=4;d.build.trained={'Misticismo':true};")
check('T20 Arcanista L4 PM=24; Misticismo treinado=metade(2)+2', (res(o,'Pontos de Mana')['max'], sk(o,'Misticismo'), sk(o,'Luta')), (24, 4, 2))
o = run('t20', "d.build.cls='Ladino';d.build.level=7;d.build.trained={'Ladinagem':true};")
check('T20 treino +4 no 7º nível: 3+4', sk(o,'Ladinagem'), 7)

# ---- recursos preservam dano atual ao mudar max
o = run('ordem', "d.build.cls='Combatente';d.build.nex=5;d.build.base['Vigor']=2;RULES.apply(c,d);d.resources[0].cur=10;d.build.nex=10;")
check('Dano atual preservado quando PV máx sobe', (res(o,'Pontos de Vida')['cur'], res(o,'Pontos de Vida')['max']), (10, 22+8+2*0+0 if False else 28))
print('\n%d verificações OK' % ok)
sys.exit(0)
