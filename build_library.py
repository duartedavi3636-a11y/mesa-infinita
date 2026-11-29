"""Gera static/library.json. Só entra conteúdo conferido em fonte; o resto fica fora e é sinalizado na interface."""
import json, re, sys, glob, os
import dukpy
HERE = os.path.dirname(os.path.abspath(__file__))
lib = {"ordem": [], "dnd5e": [], "t20": [], "cthulhu": [], "kob": []}

# ---- Ordem Paranormal: poderes de Combatente (Livro de Regras), vindos de rules.js
js = open(os.path.join(HERE, "static/rules.js"), encoding="utf-8").read() + "\nJSON.stringify(RULES.ORDEM_COMBATENTE_POWERS)"
costs = {"Ataque de Oportunidade": 1, "Golpe Demolidor": 1, "Incansável": 2, "Presteza Atlética": 1, "Segurar o Gatilho": 2, "Sentido Tático": 2, "Tiro de Cobertura": 1}
tests = {"Tiro de Cobertura": "Pontaria"}
for p in json.loads(dukpy.evaljs(js)):
    e = {"id": "ordem:" + re.sub(r"\W+", "-", p["name"].lower()), "name": p["name"], "cat": "Poder de combatente", "type": "poder", "desc": p["desc"], "req": dict(p.get("req") or {}),
         "cost": p["cost"], "range": "", "duration": "", "effect": p["desc"], "dice": "", "effectType": "none", "source": "Livro de Regras (1ª ed.)"}
    e["req"]["cls"] = ["Combatente"]
    if p["name"] in costs: e["costRes"] = "Pontos de Esforço"; e["costAmt"] = costs[p["name"]]
    if p["name"] in tests: e["test"] = tests[p["name"]]
    if p.get("repeat"): e["repeat"] = True
    lib["ordem"].append(e)
lib["ordem"].insert(0, {"id": "ordem:ataque-especial", "name": "Ataque Especial", "cat": "Habilidade de classe", "type": "habilidade", "autoKnown": ["Combatente"],
    "desc": "Quando faz um ataque, você pode gastar PE para receber um bônus no teste de ataque ou na rolagem de dano. O custo e o bônus crescem com o NEX: 2 PE (+5), 3 PE (+10) a partir de 25%, 4 PE (+15) a partir de 55%, 5 PE (+20) a partir de 85%. Cada +5 pode ir para o ataque ou para o dano.",
    "req": {"cls": ["Combatente"]}, "cost": "2 a 5 PE (conforme o NEX)", "costRes": "Pontos de Esforço", "costByNex": [[5, 2], [25, 3], [55, 4], [85, 5]], "range": "", "duration": "no ataque",
    "effect": "Bônus de +5 por cada incremento, aplicado ao ataque ou ao dano.", "dice": "", "effectType": "none", "note": "Bônus atual: +5 (NEX 5%), +10 (25%), +15 (55%), +20 (85%).", "source": "Livro de Regras (1ª ed.)"})

# ---- D&D 5e (SRD 5.1, 2014). Alcances convertidos: 5 ft = 1,5 m.
CAST = {"fogo": ["Feiticeiro", "Mago"]}
def sp(id, name, level, school, cast, rng, dur, effect, dice="", etype="none", classes=(), save="", scale=None, extra=""):
    e = {"id": "dnd:" + id, "name": name, "cat": "Truque" if level == 0 else f"Magia de {level}º nível", "type": "truque" if level == 0 else "magia", "level": level, "school": school,
         "cast": cast, "range": rng, "duration": dur, "desc": effect, "effect": effect, "dice": dice, "effectType": etype, "req": {"cls": list(classes)} if classes else {},
         "cost": "—" if level == 0 else f"Espaço de magia de {level}º nível (controle em Recursos)", "save": save, "source": "SRD 5.1"}
    e["school"] = school
    if scale: e["scale"] = scale
    if extra: e["note"] = extra
    lib["dnd5e"].append(e)
S4 = lambda d: [[1, f"1{d}"], [5, f"2{d}"], [11, f"3{d}"], [17, f"4{d}"]]
sp("fire-bolt", "Raio de Fogo", 0, "Evocação", "1 ação", "36 m", "Instantânea", "Ataque de magia à distância. Em um acerto causa dano de fogo; objetos inflamáveis não vestidos ou carregados pegam fogo. O dano sobe nos níveis 5, 11 e 17.", "1d10", "damage", ["Feiticeiro", "Mago"], scale=S4("d10"))
sp("ray-of-frost", "Raio de Gelo", 0, "Evocação", "1 ação", "18 m", "Instantânea", "Ataque de magia à distância. Em um acerto causa dano de frio e reduz o deslocamento do alvo em 3 m até o início do seu próximo turno. O dano sobe nos níveis 5, 11 e 17.", "1d8", "damage", ["Feiticeiro", "Mago"], scale=S4("d8"))
sp("sacred-flame", "Chama Sagrada", 0, "Evocação", "1 ação", "18 m", "Instantânea", "Radiância desce sobre uma criatura visível. O alvo faz salvaguarda de Destreza (sem benefício de cobertura) ou sofre dano radiante. O dano sobe nos níveis 5, 11 e 17.", "1d8", "damage", ["Clérigo"], "Salvaguarda de Destreza (anula)", S4("d8"))
sp("eldritch-blast", "Rajada Mística", 0, "Evocação", "1 ação", "36 m", "Instantânea", "Feixe de energia: ataque de magia à distância, dano de energia (força). Nos níveis 5, 11 e 17 cria feixes adicionais, cada um com seu ataque; o total rolado soma todos os feixes.", "1d10", "damage", ["Bruxo"], scale=S4("d10"), extra="O total mostrado soma todos os feixes; cada feixe tem seu próprio ataque.")
sp("vicious-mockery", "Zombaria Viciosa", 0, "Encantamento", "1 ação", "18 m", "Instantânea", "Insulto mágico: o alvo faz salvaguarda de Sabedoria ou sofre dano psíquico e tem desvantagem no próximo ataque antes do fim do seu próximo turno. O dano sobe nos níveis 5, 11 e 17.", "1d4", "damage", ["Bardo"], "Salvaguarda de Sabedoria (anula)", S4("d4"))
sp("magic-missile", "Mísseis Mágicos", 1, "Evocação", "1 ação", "36 m", "Instantânea", "Três dardos de energia, cada um causa 1d4+1 de dano de energia e acerta automaticamente. Com espaço de nível maior, +1 dardo por nível acima do 1º.", "3d4+3", "damage", ["Feiticeiro", "Mago"])
sp("cure-wounds", "Curar Ferimentos", 1, "Evocação", "1 ação", "Toque", "Instantânea", "Uma criatura tocada recupera pontos de vida iguais a 1d8 + o modificador de atributo de conjuração. Não afeta mortos-vivos nem constructos. +1d8 por nível de espaço acima do 1º.", "1d8+@cast", "heal", ["Bardo", "Clérigo", "Druida", "Paladino", "Patrulheiro"], extra="Cura aplicada em você. Para curar outra pessoa, o mestre ou o jogador altera o recurso do alvo.")
sp("healing-word", "Palavra Curativa", 1, "Evocação", "1 ação bônus", "18 m", "Instantânea", "Uma criatura que você veja recupera 1d4 + o modificador de atributo de conjuração em pontos de vida. +1d4 por nível de espaço acima do 1º.", "1d4+@cast", "heal", ["Bardo", "Clérigo", "Druida"], extra="Cura aplicada em você; para outro alvo, ajuste o recurso dele.")
sp("burning-hands", "Mãos Flamejantes", 1, "Evocação", "1 ação", "Cone de 4,5 m", "Instantânea", "Chamas saem das suas mãos. Cada criatura no cone faz salvaguarda de Destreza: sofre dano de fogo, ou metade se passar. +1d6 por nível de espaço acima do 1º.", "3d6", "damage", ["Feiticeiro", "Mago"], "Salvaguarda de Destreza (metade)")
sp("guiding-bolt", "Raio Guia", 1, "Evocação", "1 ação", "36 m", "1 rodada", "Ataque de magia à distância. Em um acerto causa dano radiante, e o próximo ataque contra o alvo antes do fim do seu próximo turno tem vantagem. +1d6 por nível de espaço acima do 1º.", "4d6", "damage", ["Clérigo"])
sp("thunderwave", "Onda Trovejante", 1, "Evocação", "1 ação", "Cubo de 4,5 m (a partir de você)", "Instantânea", "Cada criatura no cubo faz salvaguarda de Constituição: sofre dano trovejante e é empurrada 3 m, ou metade do dano sem empurrão se passar. Ouvida a 90 m. +1d8 por nível acima do 1º.", "2d8", "damage", ["Bardo", "Druida", "Feiticeiro", "Mago"], "Salvaguarda de Constituição (metade)")
sp("sleep", "Sono", 1, "Encantamento", "1 ação", "27 m", "1 minuto", "Rola-se o total de pontos de vida de criaturas afetadas, das de menos PV atuais para as de mais PV, dentro do raio de 6 m. +2d8 por nível acima do 1º.", "5d8", "none", ["Bardo", "Feiticeiro", "Mago"], extra="O total é o de pontos de vida que a magia afeta, não dano.")
sp("inflict-wounds", "Infligir Ferimentos", 1, "Necromancia", "1 ação", "Toque", "Instantânea", "Ataque de magia corpo a corpo. Em um acerto causa dano necrótico. +1d10 por nível acima do 1º.", "3d10", "damage", ["Clérigo"])
sp("chromatic-orb", "Orbe Cromático", 1, "Evocação", "1 ação", "27 m", "Instantânea", "Ataque de magia à distância com uma esfera de energia (ácido, frio, fogo, relâmpago, veneno ou trovão, à escolha). Em um acerto causa dano do tipo escolhido. +1d8 por nível acima do 1º.", "3d8", "damage", ["Feiticeiro", "Mago"])
sp("hellish-rebuke", "Repreensão Infernal", 1, "Evocação", "1 reação (ao sofrer dano de criatura visível a até 18 m)", "18 m", "Instantânea", "A criatura que feriu você faz salvaguarda de Destreza: sofre dano de fogo, ou metade se passar. +1d10 por nível acima do 1º.", "2d10", "damage", ["Bruxo"], "Salvaguarda de Destreza (metade)")
sp("shield", "Escudo Arcano", 1, "Abjuração", "1 reação", "Pessoal", "1 rodada", "Uma barreira invisível dá +5 de CA até o início do seu próximo turno, inclusive contra o ataque que a ativou, e anula Mísseis Mágicos.", "", "none", ["Feiticeiro", "Mago"])
sp("mage-armor", "Armadura Arcana", 1, "Abjuração", "1 ação", "Toque", "8 horas", "Uma criatura voluntária sem armadura passa a ter CA base 13 + modificador de Destreza.", "", "none", ["Feiticeiro", "Mago"])
sp("scorching-ray", "Raio Ardente", 2, "Evocação", "1 ação", "36 m", "Instantânea", "Cria três raios de fogo; cada um é um ataque de magia à distância e causa 2d6 de dano de fogo. +1 raio por nível acima do 2º. A rolagem mostra o dano de UM raio.", "2d6", "damage", ["Feiticeiro", "Mago"], extra="Rolagem de 1 raio; role de novo para cada raio que acertar.")
sp("acid-arrow", "Flecha Ácida de Melf", 2, "Evocação", "1 ação", "27 m", "Instantânea", "Ataque de magia à distância: em um acerto causa dano de ácido imediato e mais dano ao fim do próximo turno do alvo; em erro, metade do dano inicial. +1d4 por nível acima do 2º.", "4d4", "damage", ["Mago"])
sp("spiritual-weapon", "Arma Espiritual", 2, "Evocação", "1 ação bônus", "18 m", "1 minuto", "Cria uma arma flutuante que ataca com ataque de magia corpo a corpo, causando dano de energia igual a 1d8 + o modificador de atributo de conjuração. Pode atacar como ação bônus nos turnos seguintes.", "1d8+@cast", "damage", ["Clérigo"])
sp("fireball", "Bola de Fogo", 3, "Evocação", "1 ação", "45 m", "Instantânea", "Explosão de fogo em esfera de 6 m de raio. Cada criatura faz salvaguarda de Destreza: sofre dano de fogo, ou metade se passar. +1d6 por nível acima do 3º.", "8d6", "damage", ["Feiticeiro", "Mago"], "Salvaguarda de Destreza (metade)")
sp("lightning-bolt", "Relâmpago", 3, "Evocação", "1 ação", "Linha de 30 m × 1,5 m", "Instantânea", "Cada criatura na linha faz salvaguarda de Destreza: sofre dano elétrico, ou metade se passar. +1d6 por nível acima do 3º.", "8d6", "damage", ["Feiticeiro", "Mago"], "Salvaguarda de Destreza (metade)")
lib["dnd5e"].append({"id": "dnd:second-wind", "name": "Retomar o Fôlego", "cat": "Habilidade de classe", "type": "habilidade", "autoKnown": ["Guerreiro"], "level": 1, "cast": "1 ação bônus", "range": "Pessoal", "duration": "Instantânea",
    "desc": "Você recupera pontos de vida iguais a 1d10 + seu nível de guerreiro. Depois de usar, precisa de um descanso curto ou longo para usar de novo.", "effect": "Cura 1d10 + nível de guerreiro.", "dice": "1d10+@level", "effectType": "heal", "req": {"cls": ["Guerreiro"]},
    "cost": "1 uso por descanso curto/longo (controle manual)", "source": "SRD 5.1", "note": "O número de usos por descanso não é controlado automaticamente."})

# ---- Tormenta 20: lista de magias (círculo, tipo, escola, resumo) — custo por círculo conferido
path = sorted(glob.glob(os.path.join(HERE, "..", "web_fetches", "*tsrdfandom*.md")))
if path:
    txt = open(path[-1], encoding="utf-8").read(); txt = txt[txt.index("**Lista de Magias**"):]
    circ = tipo = escola = None; PM = {1: 1, 2: 3, 3: 6, 4: 10, 5: 15}
    for ln in txt.split("\n"):
        m = re.match(r"\*\*(\d)° Círculo\*\*", ln)
        if m: circ = int(m.group(1)); continue
        m = re.match(r"\*\*(Arcanas|Divinas)\*\*", ln)
        if m: tipo = "Arcana" if m.group(1) == "Arcanas" else "Divina"; continue
        m = re.match(r"^_([A-Za-zçãõéêíóú]+)_$", ln.strip())
        if m: escola = m.group(1); continue
        m = re.match(r"^\*\*(.+?)[:.]?\*\*[:.]?\s*(.*)$", ln.strip())
        if m and circ and tipo and escola:
            name, desc = m.group(1).strip(" :."), m.group(2).strip()
            e = {"id": f"t20:{circ}:{tipo[0].lower()}:" + re.sub(r"\W+", "-", name.lower()), "name": name, "cat": f"Magia {tipo.lower()} de {circ}º círculo", "type": "magia", "level": circ, "school": escola, "tipo": tipo,
                 "desc": desc, "effect": desc, "cost": f"{PM[circ]} PM", "costRes": "Pontos de Mana", "costAmt": PM[circ], "range": "", "duration": "", "dice": "", "effectType": "none", "req": {}, "source": "Tormenta20 (resumo; descrição completa no livro)"}
            if name == "Bola de Fogo" and circ == 3: e.update({"dice": "6d6", "effectType": "damage", "note": "Aprimoramento: +2d6 de dano por +2 PM (não automatizado). Teste de resistência: Reflexos (metade).", "save": "Reflexos (metade)"})
            lib["t20"].append(e)
# duplicatas de nome na mesma lista permanecem separadas por tipo (arcana/divina)
meta = {"_sources": {"ordem": "Livro de Regras 1ª ed. — poderes de Combatente. Rituais, poderes de Especialista/Ocultista, trilhas e origens: descrição não carregada.",
                      "dnd5e": "SRD 5.1 (2014) — seleção de truques, magias e habilidade. Não é a lista completa.",
                      "t20": "Resumo da lista de magias (custo por círculo conferido). Descrição, alcance e duração: consulte o livro. Poderes de classe não carregados.",
                      "cthulhu": "Sem catálogo: feitiços e custos variam por livro/escritor. Cadastre manualmente.",
                      "kob": "Sem catálogo: traços e poderes são criados com o grupo. Cadastre manualmente."}}
lib["_meta"] = meta
json.dump(lib, open(os.path.join(HERE, "static/library.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
print({k: len(v) for k, v in lib.items() if k != "_meta"})
