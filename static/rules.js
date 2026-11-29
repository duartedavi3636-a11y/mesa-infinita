/* Falha Crítica — motor de regras por sistema (ES5, sem DOM, testável).
   Cada sistema tem sua própria função. Só entram regras conferidas; o resto é sinalizado. */
var RULES = (function () {
  var R = {};
  function num(x) { x = Number(x); return isFinite(x) ? x : 0; }
  function fl(x) { return Math.floor(x); }
  function find(arr, key, val) { for (var i = 0; i < arr.length; i++) if (arr[i][key] === val) return arr[i]; return null; }
  function attr(d, name) { var a = find(d.attributes, 'name', name); return a ? num(a.value) : 0; }
  function setAttr(d, name, v) { var a = find(d.attributes, 'name', name); if (!a) { a = { name: name, value: v }; d.attributes.push(a); } a.value = v; }
  function setSkill(d, name, value, at) {
    var s = find(d.skills, 'name', name);
    if (!s) { s = { name: name, value: 0, attr: at || '' }; d.skills.push(s); }
    s.value = value; if (at) s.attr = at;
  }
  function setInfo(d, label, value) { var f = find(d.info, 'label', label); if (f) f.value = String(value); }
  function ensureRes(d, name, color) { var r = find(d.resources, 'name', name); if (!r) { r = { name: name, cur: 0, max: 0, color: color || '#3fb27f', _new: true }; d.resources.push(r); } return r; }
  function setRes(d, b, name, max, startCur) {
    var r = find(d.resources, 'name', name); if (!r) return;
    b.lastMax = b.lastMax || {};
    var last = b.lastMax[name];
    max = Math.max(0, Math.round(max));
    if (last === undefined || r.cur === last) r.cur = (startCur !== undefined && last === undefined) ? Math.min(startCur, max) : max;
    else if (r.cur > max) r.cur = max;
    r.max = max; b.lastMax[name] = max;
  }
  function count(list, name) { var n = 0; for (var i = 0; i < (list || []).length; i++) if (list[i] === name) n++; return n; }
  function uniq(list) { var o = [], i; for (i = 0; i < list.length; i++) if (o.indexOf(list[i]) < 0) o.push(list[i]); return o; }

  /* ================= ORDEM PARANORMAL (Livro de Regras, 1ª ed.) ================= */
  var ORDEM_ATTRS = ['Agilidade', 'Força', 'Intelecto', 'Presença', 'Vigor'];
  var ORDEM_NEX_ATTR = [20, 50, 80, 95];
  var ORDEM_NEX_POWER_COMBATENTE = [15, 30, 45, 60, 75, 90];
  var ORDEM_COMBATENTE_TABLE = {
    5: 'Ataque Especial (2 PE, +5)', 10: 'Habilidade de trilha', 15: 'Poder de combatente', 20: 'Aumento de atributo',
    25: 'Ataque Especial (3 PE, +10)', 30: 'Poder de combatente', 35: 'Grau de treinamento', 40: 'Habilidade de trilha',
    45: 'Poder de combatente', 50: 'Aumento de atributo, Versatilidade', 55: 'Ataque Especial (4 PE, +15)', 60: 'Poder de combatente',
    65: 'Habilidade de trilha', 70: 'Grau de treinamento', 75: 'Poder de combatente', 80: 'Aumento de atributo',
    85: 'Ataque Especial (5 PE, +20)', 90: 'Poder de combatente', 95: 'Aumento de atributo', 99: 'Habilidade de trilha'
  };
  R.ORDEM_COMBATENTE_POWERS = [
    { name: 'Armamento Pesado', cat: 'Combatente', cost: '—', desc: 'Você recebe proficiência com armas pesadas.', req: { attr: { 'Força': 2 } } },
    { name: 'Artista Marcial', cat: 'Combatente', cost: '—', desc: 'Seus ataques desarmados causam 1d6 de dano, podem causar dano letal e contam como armas ágeis. Em NEX 35% o dano vira 1d8 e em NEX 70% vira 1d10.', req: {} },
    { name: 'Ataque de Oportunidade', cat: 'Combatente', cost: '1 PE + reação', desc: 'Sempre que um ser sair voluntariamente de um espaço adjacente ao seu, você pode gastar uma reação e 1 PE para fazer um ataque corpo a corpo contra ele.', req: {} },
    { name: 'Combater com Duas Armas', cat: 'Combatente', cost: '—', desc: 'Usando duas armas (ao menos uma leve) e a ação agredir, você faz dois ataques, um com cada arma, e sofre penalidade nos testes de ataque até o próximo turno (valor exato: consulte o livro).', req: { attr: { 'Agilidade': 3 }, trainedAny: ['Luta', 'Pontaria'] } },
    { name: 'Combate Defensivo', cat: 'Combatente', cost: '—', desc: 'Ao usar agredir, você pode combater defensivamente: sofre penalidade nos ataques até o próximo turno, mas recebe +5 na Defesa.', req: { attr: { 'Intelecto': 2 } } },
    { name: 'Golpe Demolidor', cat: 'Combatente', cost: '1 PE', desc: 'Ao usar a manobra quebrar ou atacar um objeto, você causa dois dados de dano extra do mesmo tipo da arma.', req: { attr: { 'Força': 2 }, trained: ['Luta'] } },
    { name: 'Golpe Pesado', cat: 'Combatente', cost: '—', desc: 'O dano de suas armas corpo a corpo aumenta em mais um dado do mesmo tipo.', req: {} },
    { name: 'Incansável', cat: 'Combatente', cost: '2 PE', desc: 'Uma vez por cena, você pode fazer uma ação de investigação adicional, mas deve usar Força ou Agilidade como atributo-base do teste.', req: {} },
    { name: 'Presteza Atlética', cat: 'Combatente', cost: '1 PE', desc: 'Ao facilitar a investigação, você pode usar Força ou Agilidade no lugar do atributo-base da perícia. Se passar, o próximo aliado que usar seu bônus também recebe um bônus no teste.', req: {} },
    { name: 'Proteção Pesada', cat: 'Combatente', cost: '—', desc: 'Você recebe proficiência com proteções pesadas.', req: { nex: 30 } },
    { name: 'Reflexos Defensivos', cat: 'Combatente', cost: '—', desc: 'Você recebe +2 em Defesa e em testes de resistência.', req: { attr: { 'Agilidade': 2 } } },
    { name: 'Saque Rápido', cat: 'Combatente', cost: '—', desc: 'Você saca ou guarda itens como ação livre. Com a regra opcional de munição, uma vez por rodada recarrega arma de disparo como ação livre.', req: { trained: ['Iniciativa'] } },
    { name: 'Segurar o Gatilho', cat: 'Combatente', cost: '2 PE por ataque já feito no turno', desc: 'Ao acertar com arma de fogo, pode fazer outro ataque com a mesma arma contra o mesmo alvo pagando 2 PE por cada ataque já realizado no turno, até errar ou atingir o limite de PE por rodada.', req: { nex: 60 } },
    { name: 'Sentido Tático', cat: 'Combatente', cost: '2 PE + movimento', desc: 'Gasta uma ação de movimento e 2 PE para analisar o ambiente: recebe bônus em Defesa e testes de resistência igual ao Intelecto até o fim da cena.', req: { attr: { 'Intelecto': 2 }, trained: ['Percepção', 'Tática'] } },
    { name: 'Tanque de Guerra', cat: 'Combatente', cost: '—', desc: 'Com proteção pesada, a Defesa e a resistência a dano que ela fornece aumentam em +2.', req: { power: 'Proteção Pesada' } },
    { name: 'Tiro Certeiro', cat: 'Combatente', cost: '—', desc: 'Com arma de disparo, soma Agilidade nas rolagens de dano e ignora a penalidade contra alvos em combate corpo a corpo.', req: { trained: ['Pontaria'] } },
    { name: 'Tiro de Cobertura', cat: 'Combatente', cost: '1 PE + ação padrão', desc: 'Dispara uma arma de fogo na direção de um personagem para forçá-lo a se proteger: teste de Pontaria contra a Vontade do alvo. Se vencer, o alvo não sai do lugar e sofre −5 em ataques até o início do seu próximo turno. É um efeito de medo.', req: {} },
    { name: 'Transcender', cat: 'Combatente', cost: '—', desc: 'Escolha um poder paranormal. Você o recebe, mas não ganha Sanidade neste aumento de NEX. Pode ser escolhido várias vezes.', req: {}, repeat: true },
    { name: 'Treinamento em Perícia', cat: 'Combatente', cost: '—', desc: 'Escolha duas perícias: você se torna treinado nelas. A partir de NEX 35% pode escolher perícias já treinadas para virar veterano; a partir de NEX 70%, veteranas para virar expert.', req: {}, repeat: true }
  ];

  function ordemDefaults() {
    var base = {}; for (var i = 0; i < ORDEM_ATTRS.length; i++) base[ORDEM_ATTRS[i]] = 0;
    return { on: true, cls: '', origin: '', track: '', nex: 5, base: base, inc: {}, picks: [], c1: 'Luta', c2: 'Fortitude', up: {}, powers: [], lastMax: {} };
  }
  function ordemApply(c, d) {
    var b = d.build, W = [], I = [], cl = c.classes[b.cls], nex = num(b.nex) || 5;
    var i, k;
    for (i = 0; i < ORDEM_ATTRS.length; i++) {
      k = ORDEM_ATTRS[i]; var v = num(b.base[k]) + num((b.inc || {})[k]);
      setAttr(d, k, v);
    }
    // orçamento de atributos
    var sum = 0, neg = 0;
    for (i = 0; i < ORDEM_ATTRS.length; i++) { var bv = num(b.base[ORDEM_ATTRS[i]]); sum += bv; if (bv < 0) neg++; if (bv > 3) W.push(ORDEM_ATTRS[i] + ': máximo inicial é 3.'); if (bv < -1) W.push(ORDEM_ATTRS[i] + ': só é possível reduzir 1 ponto (valor −1).'); }
    if (neg > 1) W.push('Só um atributo pode ser reduzido para −1.');
    var budgetLeft = 4 - sum;
    if (budgetLeft < 0) W.push('Você usou ' + (-budgetLeft) + ' ponto(s) de atributo a mais (limite: 4 pontos; reduzir um atributo a −1 devolve +1).');
    var incAvail = 0; for (i = 0; i < ORDEM_NEX_ATTR.length; i++) if (nex >= ORDEM_NEX_ATTR[i]) incAvail++;
    var incUsed = 0; for (k in (b.inc || {})) incUsed += num(b.inc[k]);
    if (incUsed > incAvail) W.push('Aumentos de atributo: ' + incUsed + ' usados, só ' + incAvail + ' disponíveis neste NEX.');
    for (i = 0; i < ORDEM_ATTRS.length; i++) if (attr(d, ORDEM_ATTRS[i]) > 5) W.push(ORDEM_ATTRS[i] + ' não pode passar de 5.');
    var vig = attr(d, 'Vigor'), pre = attr(d, 'Presença'), inte = attr(d, 'Intelecto'), agi = attr(d, 'Agilidade');
    var out = { attrBudget: budgetLeft, incAvail: incAvail - incUsed };
    if (!cl) { for (i = 0; i < c.skills.length; i++) setSkill(d, c.skills[i][0], 0, c.skills[i][1]); W.push('Escolha uma classe para calcular PV, PE e Sanidade.'); d.warnings = W; d.derived = []; d.slots = out; d.feats = []; return; }
    var gains = nex >= 99 ? 19 : (nex / 5 - 1);
    var transc = count(b.powers, 'Transcender');
    var pv = cl.hp[0] + vig + gains * (cl.hp[1] + vig);
    var pe = cl.pe[0] + pre + gains * (cl.pe[1] + pre);
    var san = cl.san[0] + (gains - transc) * cl.san[1];
    var defesa = 10 + agi + (count(b.powers, 'Reflexos Defensivos') ? 2 : 0);
    setRes(d, b, 'Pontos de Vida', pv); setRes(d, b, 'Pontos de Esforço', pe); setRes(d, b, 'Sanidade', san);
    I.push({ k: 'PV', v: pv, n: cl.hp[0] + ' + VIG, +' + cl.hp[1] + ' + VIG por NEX' });
    I.push({ k: 'PE', v: pe, n: cl.pe[0] + ' + PRE, +' + cl.pe[1] + ' + PRE por NEX' });
    I.push({ k: 'SAN', v: san, n: cl.san[0] + ', +' + cl.san[1] + ' por NEX' + (transc ? ' (Transcender: −' + transc * cl.san[1] + ')' : '') });
    I.push({ k: 'Defesa', v: defesa, n: '10 + Agilidade' + (count(b.powers, 'Reflexos Defensivos') ? ' + 2 (Reflexos Defensivos)' : '') + ' + proteção usada' });
    I.push({ k: 'PE por turno', v: fl(nex / 5), n: 'limite = NEX ÷ 5' });
    // perícias treinadas
    var origin = null; for (i = 0; i < (c.origins || []).length; i++) if (c.origins[i][0] === b.origin) origin = c.origins[i];
    var fixed = [];
    if (b.cls === 'Combatente') fixed = [b.c1 || 'Luta', b.c2 || 'Fortitude'];
    if (b.cls === 'Ocultista') fixed = ['Ocultismo', 'Vontade'];
    var slots = { Combatente: 1 + inte, Especialista: 7 + inte, Ocultista: 3 + inte }[b.cls];
    var originSkills = origin ? origin[1].slice() : [];
    var originFree = (origin && origin[0] === 'Amnésico') ? 2 : 0;
    var picks = (b.picks || []).slice(), trained = uniq(fixed.concat(originSkills));
    var freeSlots = slots + originFree;
    if (picks.length > freeSlots) W.push('Perícias à escolha: ' + picks.length + ' marcadas, limite ' + freeSlots + '.');
    for (i = 0; i < picks.length; i++) { if (trained.indexOf(picks[i]) >= 0) W.push(picks[i] + ' já é treinada pela classe/origem; escolha outra para não desperdiçar.'); else trained.push(picks[i]); }
    out.skillSlots = freeSlots; out.skillUsed = picks.length;
    var treinoExtra = count(b.powers, 'Treinamento em Perícia') * 2;
    var up = b.up || {}; var upCount = 0;
    var catalog = c.skills;
    for (i = 0; i < catalog.length; i++) {
      var nm = catalog[i][0], at = catalog[i][1], deg = trained.indexOf(nm) >= 0 ? 1 : 0;
      var u = num(up[nm]);
      if (deg > 0 && u > 0) {
        if (u >= 1 && nex < 35) { u = 0; W.push(nm + ': veterano só a partir de NEX 35%.'); }
        if (u >= 2 && nex < 70) { u = 1; W.push(nm + ': expert só a partir de NEX 70%.'); }
        deg += u; upCount += u;
      }
      setSkill(d, nm, 5 * deg, at);
    }
    var upAvail = ((nex >= 35 ? 1 : 0) + (nex >= 70 ? 1 : 0)) * (2 + inte);
    if (b.cls === 'Combatente' && upCount > upAvail) W.push('Grau de treinamento: ' + upCount + ' melhorias, o Combatente tem ' + upAvail + ' neste NEX.');
    if (b.cls !== 'Combatente' && nex >= 35) I.push({ k: 'Grau de treinamento', v: '—', n: 'Quantidade para ' + b.cls + ' não carregada: confira no livro.' });
    // habilidades de classe / poderes
    var feats = [], f;
    if (b.cls === 'Combatente') {
      for (f in ORDEM_COMBATENTE_TABLE) if (num(f) <= nex) feats.push('NEX ' + f + '%: ' + ORDEM_COMBATENTE_TABLE[f]);
      var slotsP = 0; for (i = 0; i < ORDEM_NEX_POWER_COMBATENTE.length; i++) if (nex >= ORDEM_NEX_POWER_COMBATENTE[i]) slotsP++;
      if (nex >= 50) slotsP += 0; // Versatilidade: poder de combatente OU primeiro poder de outra trilha (escolha do jogador)
      out.powerSlots = slotsP; out.powerUsed = (b.powers || []).length;
      if (out.powerUsed > slotsP) W.push('Poderes de combatente: ' + out.powerUsed + ' escolhidos, ' + slotsP + ' disponíveis (a Versatilidade em NEX 50% pode somar mais 1 por escolha sua).');
    } else {
      I.push({ k: 'Habilidades de ' + b.cls, v: '—', n: 'Tabela de progressão e poderes desta classe ainda não carregados: preencha em Habilidades.' });
    }
    if (nex >= 10 && !b.track) W.push('Em NEX 10% escolha uma trilha.');
    if (b.track && nex < 10) W.push('Trilha só a partir de NEX 10%.');
    I.push({ k: 'Trilha', v: nex >= 10 ? (b.track || 'escolha') : 'NEX 10%', n: 'Poderes de trilha em NEX 10/40/65/99%: descrição não carregada, consulte o livro.' });
    if (origin) I.push({ k: 'Poder de origem', v: origin[2], n: 'Efeito completo: consulte o livro.' });
    d.feats = feats; d.slots = out; d.warnings = W; d.derived = I;
    setInfo(d, 'Classe', b.cls); setInfo(d, 'Origem', b.origin); setInfo(d, 'Trilha', b.track || ''); setInfo(d, 'NEX', nex + '%');
  }

  /* ================= D&D 5e (SRD 5.1 / edição 2014) ================= */
  var DND_ATTRS = ['Força', 'Destreza', 'Constituição', 'Inteligência', 'Sabedoria', 'Carisma'];
  var DND_RACES = {
    'Anão': { b: { 'Constituição': 2 }, spd: '7,5 m' }, 'Elfo': { b: { 'Destreza': 2 }, spd: '9 m' }, 'Halfling': { b: { 'Destreza': 2 }, spd: '7,5 m' },
    'Humano': { b: { 'Força': 1, 'Destreza': 1, 'Constituição': 1, 'Inteligência': 1, 'Sabedoria': 1, 'Carisma': 1 }, spd: '9 m' },
    'Draconato': { b: { 'Força': 2, 'Carisma': 1 }, spd: '9 m' }, 'Gnomo': { b: { 'Inteligência': 2 }, spd: '7,5 m' },
    'Meio-Elfo': { b: { 'Carisma': 2 }, spd: '9 m', free: 2 }, 'Meio-Orc': { b: { 'Força': 2, 'Constituição': 1 }, spd: '9 m' },
    'Tiefling': { b: { 'Inteligência': 1, 'Carisma': 2 }, spd: '9 m' }
  };
  var DND_SAVES = { 'Bárbaro': ['Força', 'Constituição'], 'Bardo': ['Destreza', 'Carisma'], 'Clérigo': ['Sabedoria', 'Carisma'], 'Druida': ['Inteligência', 'Sabedoria'],
    'Guerreiro': ['Força', 'Constituição'], 'Ladino': ['Destreza', 'Inteligência'], 'Mago': ['Inteligência', 'Sabedoria'], 'Monge': ['Força', 'Destreza'],
    'Paladino': ['Sabedoria', 'Carisma'], 'Patrulheiro': ['Força', 'Destreza'], 'Feiticeiro': ['Constituição', 'Carisma'], 'Bruxo': ['Sabedoria', 'Carisma'] };
  var DND_SKILL_PICKS = { 'Bárbaro': 2, 'Bardo': 3, 'Clérigo': 2, 'Druida': 2, 'Guerreiro': 2, 'Ladino': 4, 'Mago': 2, 'Monge': 2, 'Paladino': 2, 'Patrulheiro': 3, 'Feiticeiro': 2, 'Bruxo': 2 };
  R.DND_SKILLS = [['Acrobacia', 'Destreza'], ['Adestrar Animais', 'Sabedoria'], ['Arcanismo', 'Inteligência'], ['Atletismo', 'Força'], ['Atuação', 'Carisma'], ['Enganação', 'Carisma'],
    ['Furtividade', 'Destreza'], ['História', 'Inteligência'], ['Intimidação', 'Carisma'], ['Intuição', 'Sabedoria'], ['Investigação', 'Inteligência'], ['Medicina', 'Sabedoria'],
    ['Natureza', 'Inteligência'], ['Percepção', 'Sabedoria'], ['Persuasão', 'Carisma'], ['Prestidigitação', 'Destreza'], ['Religião', 'Inteligência'], ['Sobrevivência', 'Sabedoria']];
  var PB_COST = { 8: 0, 9: 1, 10: 2, 11: 3, 12: 4, 13: 5, 14: 7, 15: 9 };
  var DND_FIGHTER = { 1: 'Estilo de Luta, Retomar o Fôlego', 2: 'Surto de Ação (1 uso)', 3: 'Arquétipo Marcial' };
  function mod(v) { return fl((num(v) - 10) / 2); }
  function dndDefaults() {
    var base = {}; for (var i = 0; i < DND_ATTRS.length; i++) base[DND_ATTRS[i]] = 8;
    return { on: true, cls: '', race: '', level: 1, method: 'pointbuy', base: base, asi: {}, extra: [], picks: [], lastMax: {} };
  }
  function dndApply(c, d) {
    var b = d.build, W = [], I = [], hd = c.classes[b.cls], L = Math.max(1, Math.min(20, num(b.level) || 1)), i, k;
    var race = DND_RACES[b.race] || { b: {}, spd: '' };
    var final = {};
    for (i = 0; i < DND_ATTRS.length; i++) { k = DND_ATTRS[i]; final[k] = num(b.base[k]) + num(race.b[k]) + num((b.asi || {})[k]); }
    if (race.free) { var ex = b.extra || []; if (ex.length > race.free) W.push('Meio-Elfo: escolha só ' + race.free + ' atributos para +1.'); for (i = 0; i < ex.length && i < race.free; i++) final[ex[i]] = (final[ex[i]] || 0) + 1; }
    // métodos de distribuição
    var spent = 0, vals = [];
    for (i = 0; i < DND_ATTRS.length; i++) { k = DND_ATTRS[i]; var bv = num(b.base[k]); vals.push(bv); if (b.method === 'pointbuy') { if (PB_COST[bv] === undefined) W.push(k + ': na compra de pontos o valor base vai de 8 a 15.'); else spent += PB_COST[bv]; } }
    var out = {};
    if (b.method === 'pointbuy') { out.pbLeft = 27 - spent; if (spent > 27) W.push('Compra de pontos: ' + spent + '/27 pontos usados.'); }
    if (b.method === 'array') { var arr = vals.slice().sort(function (x, y) { return y - x; }).join(','); if (arr !== '15,14,13,12,10,8') W.push('Conjunto padrão: use 15, 14, 13, 12, 10 e 8, um em cada atributo.'); }
    var asiLv = [4, 8, 12, 16, 19]; if (b.cls === 'Guerreiro') asiLv = [4, 6, 8, 12, 14, 16, 19]; if (b.cls === 'Ladino') asiLv = [4, 8, 10, 12, 16, 19];
    var asiAvail = 0; for (i = 0; i < asiLv.length; i++) if (L >= asiLv[i]) asiAvail += 2;
    var asiUsed = 0; for (k in (b.asi || {})) asiUsed += num(b.asi[k]);
    out.asiLeft = asiAvail - asiUsed; if (asiUsed > asiAvail) W.push('Aumentos de atributo: ' + asiUsed + ' pontos usados, ' + asiAvail + ' disponíveis no nível ' + L + '.');
    for (i = 0; i < DND_ATTRS.length; i++) { k = DND_ATTRS[i]; if (final[k] > 20) W.push(k + ' não pode passar de 20.'); setAttr(d, k, final[k]); }
    var prof = 2 + fl((L - 1) / 4), conM = mod(final['Constituição']), dexM = mod(final['Destreza']);
    if (!hd) { for (i = 0; i < R.DND_SKILLS.length; i++) setSkill(d, R.DND_SKILLS[i][0], 0, R.DND_SKILLS[i][1]); W.push('Escolha uma classe para calcular PV.'); d.warnings = W; d.derived = []; d.slots = out; d.feats = []; return; }
    var hp = hd + conM; for (i = 2; i <= L; i++) hp += Math.max(1, fl(hd / 2) + 1 + conM);
    setRes(d, b, 'Pontos de Vida', hp);
    var ca = 10 + dexM, caN = '10 + Des (sem armadura)';
    if (b.cls === 'Bárbaro') { ca = 10 + dexM + conM; caN = '10 + Des + Con (Defesa sem Armadura)'; }
    if (b.cls === 'Monge') { ca = 10 + dexM + mod(final['Sabedoria']); caN = '10 + Des + Sab (Defesa sem Armadura)'; }
    var saves = DND_SAVES[b.cls] || [];
    I.push({ k: 'PV', v: hp, n: 'd' + hd + ' no 1º nível + Con; depois média fixa (' + (fl(hd / 2) + 1) + ') + Con' });
    I.push({ k: 'Bônus de proficiência', v: '+' + prof, n: '2 + piso((nível − 1) ÷ 4)' });
    I.push({ k: 'CA (sem armadura/escudo)', v: ca, n: caN + '. Armadura e escudo: some à mão.' });
    I.push({ k: 'Iniciativa', v: (dexM >= 0 ? '+' : '') + dexM, n: 'mod. de Destreza' });
    I.push({ k: 'Deslocamento', v: race.spd || '—', n: b.race ? 'raça ' + b.race : 'escolha a raça' });
    I.push({ k: 'Dado de vida', v: L + 'd' + hd, n: '' });
    var sv = []; for (i = 0; i < DND_ATTRS.length; i++) { k = DND_ATTRS[i]; var s = mod(final[k]) + (saves.indexOf(k) >= 0 ? prof : 0); sv.push(k.slice(0, 3) + ' ' + (s >= 0 ? '+' : '') + s + (saves.indexOf(k) >= 0 ? '★' : '')); }
    I.push({ k: 'Salvaguardas', v: '', n: sv.join(' · ') + ' (★ proficiente)' });
    var pk = (b.picks || []).slice(); var slotsSk = (DND_SKILL_PICKS[b.cls] || 2) + 2;
    if (pk.length > slotsSk) W.push('Perícias: ' + pk.length + ' marcadas, limite ' + slotsSk + ' (' + (DND_SKILL_PICKS[b.cls]) + ' da classe + 2 do antecedente).');
    out.skillSlots = slotsSk; out.skillUsed = pk.length;
    for (i = 0; i < R.DND_SKILLS.length; i++) setSkill(d, R.DND_SKILLS[i][0], pk.indexOf(R.DND_SKILLS[i][0]) >= 0 ? prof : 0, R.DND_SKILLS[i][1]);
    var pp = 10 + mod(final['Sabedoria']) + (pk.indexOf('Percepção') >= 0 ? prof : 0);
    I.push({ k: 'Percepção passiva', v: pp, n: '10 + Sab + proficiência (se tiver)' });
    var feats = [];
    if (b.cls === 'Guerreiro') { for (k in DND_FIGHTER) if (num(k) <= L) feats.push('Nível ' + k + ': ' + DND_FIGHTER[k]); feats.push('(Guerreiro: características acima do 3º nível não carregadas)'); }
    else feats.push('Características de ' + b.cls + ' ainda não carregadas: registre em Habilidades.');
    for (i = 0; i < asiLv.length; i++) if (L >= asiLv[i]) feats.push('Nível ' + asiLv[i] + ': Aumento de Atributo (ou talento)');
    I.push({ k: 'Magias', v: '—', n: 'Espaços de magia e listas não automatizados.' });
    d.feats = feats; d.slots = out; d.warnings = W; d.derived = I;
    setInfo(d, 'Classe', b.cls); setInfo(d, 'Raça', b.race); setInfo(d, 'Nível', L);
  }

  /* ================= CALL OF CTHULHU 7ª ed. (Quick-Start) ================= */
  function cocDefaults() { return { on: true, age: 25, occPoints: '', lastMax: {} }; }
  function cocApply(c, d) {
    var b = d.build, W = [], I = [];
    var STR = attr(d, 'Força'), CON = attr(d, 'Constituição'), POW = attr(d, 'Poder'), DEX = attr(d, 'Destreza'), SIZ = attr(d, 'Tamanho'), INT = attr(d, 'Inteligência'), EDU = attr(d, 'Educação');
    var mythos = find(d.skills, 'name', 'Mitos de Cthulhu'); var myth = mythos ? num(mythos.value) : 0;
    var hp = fl((CON + SIZ) / 10), mp = fl(POW / 5);
    setRes(d, b, 'Pontos de Vida', hp); setRes(d, b, 'Pontos de Magia', mp);
    var rs = find(d.resources, 'name', 'Sanidade'), wasFollowing = rs && b.lastPow !== undefined && rs.cur === b.lastPow;
    setRes(d, b, 'Sanidade', 99 - myth, POW);
    if (rs && (wasFollowing || b.lastPow === undefined)) rs.cur = Math.min(POW, rs.max);
    b.lastPow = POW;
    I.push({ k: 'PV', v: hp, n: 'piso((CON + TAM) ÷ 10)' });
    I.push({ k: 'PM', v: mp, n: 'piso(POD ÷ 5)' });
    I.push({ k: 'SAN inicial', v: POW, n: '= POD. Máximo = 99 − Mitos de Cthulhu (' + (99 - myth) + ')' });
    var mov = 8; if (DEX < SIZ && STR < SIZ) mov = 7; else if (DEX > SIZ && STR > SIZ) mov = 9;
    var age = num(b.age), ageMod = age >= 40 ? Math.min(fl((age - 30) / 10), 5) : 0;
    I.push({ k: 'MOV', v: mov - ageMod, n: 'base ' + mov + (ageMod ? ', −' + ageMod + ' pela idade' : '') });
    var t = STR + SIZ, db, bd; if (t <= 64) { db = '−2'; bd = -2; } else if (t <= 84) { db = '−1'; bd = -1; } else if (t <= 124) { db = '0'; bd = 0; } else if (t <= 164) { db = '+1d4'; bd = 1; } else if (t <= 204) { db = '+1d6'; bd = 2; } else { db = 'consulte o livro'; bd = '?'; W.push('FOR + TAM acima de 204: consulte a tabela do livro.'); }
    I.push({ k: 'Dano extra / Corpo', v: db + ' / ' + bd, n: 'tabela de FOR + TAM' });
    I.push({ k: 'Esquiva (base)', v: fl(DEX / 2), n: 'DES ÷ 2' }); I.push({ k: 'Idioma nativo (base)', v: EDU, n: '= EDU' });
    I.push({ k: 'Pontos de interesse pessoal', v: INT * 2, n: 'INT × 2' });
    I.push({ k: 'Pontos de ocupação', v: b.occPoints === '' || b.occPoints === undefined ? 'informe' : num(b.occPoints), n: 'depende da ocupação (não inferido)' });
    I.push({ k: 'Ocupação, idade e melhorias', v: '—', n: 'Lista de ocupações e ajustes por idade (EDU, deduções) não carregados.' });
    var dg = find(d.skills, 'name', 'Esquiva'); if (!dg) setSkill(d, 'Esquiva', fl(DEX / 2), ''); else if (!b.dodgeManual) dg.value = Math.max(num(dg.value), fl(DEX / 2));
    if (!find(d.skills, 'name', 'Idioma Nativo')) setSkill(d, 'Idioma Nativo', EDU, '');
    d.feats = []; d.warnings = W; d.derived = I; d.slots = {};
  }

  /* ================= TORMENTA 20 (Jogo do Ano) ================= */
  R.T20_SKILLS = [['Acrobacia', 'Destreza'], ['Adestramento', 'Carisma'], ['Atletismo', 'Força'], ['Atuação', 'Carisma'], ['Cavalgar', 'Destreza'], ['Conhecimento', 'Inteligência'],
    ['Cura', 'Sabedoria'], ['Diplomacia', 'Carisma'], ['Enganação', 'Carisma'], ['Fortitude', 'Constituição'], ['Furtividade', 'Destreza'], ['Guerra', 'Inteligência'], ['Iniciativa', 'Destreza'],
    ['Intimidação', 'Carisma'], ['Intuição', 'Sabedoria'], ['Investigação', 'Inteligência'], ['Jogatina', 'Carisma'], ['Ladinagem', 'Destreza'], ['Luta', 'Força'], ['Misticismo', 'Inteligência'],
    ['Nobreza', 'Inteligência'], ['Ofício', 'Inteligência'], ['Percepção', 'Sabedoria'], ['Pilotagem', 'Destreza'], ['Pontaria', 'Destreza'], ['Reflexos', 'Destreza'], ['Religião', 'Sabedoria'],
    ['Sobrevivência', 'Sabedoria'], ['Vontade', 'Sabedoria']];
  function t20Defaults() { return { on: true, cls: '', level: 1, trained: {}, lastMax: {} }; }
  function t20Apply(c, d) {
    var b = d.build, W = [], I = [], cl = c.classes[b.cls], L = Math.max(1, Math.min(20, num(b.level) || 1)), i;
    var con = attr(d, 'Constituição'), des = attr(d, 'Destreza');
    var half = fl(L / 2), tb = L >= 15 ? 6 : (L >= 7 ? 4 : 2);
    for (i = 0; i < R.T20_SKILLS.length; i++) { var n = R.T20_SKILLS[i][0]; setSkill(d, n, half + (b.trained[n] ? tb : 0), R.T20_SKILLS[i][1]); }
    if (!cl) { W.push('Escolha uma classe para calcular PV e PM.'); d.warnings = W; d.derived = []; d.slots = {}; d.feats = []; return; }
    var pv = cl[0] + con + (L - 1) * (cl[1] + con), pm = cl[2] * L;
    setRes(d, b, 'Pontos de Vida', pv); setRes(d, b, 'Pontos de Mana', pm);
    I.push({ k: 'PV', v: pv, n: cl[0] + ' + CON no 1º nível; +' + cl[1] + ' + CON por nível seguinte' });
    I.push({ k: 'PM', v: pm, n: cl[2] + ' por nível × nível' });
    I.push({ k: 'Defesa', v: 10 + des, n: '10 + Destreza + armadura/escudo (some à mão)' });
    I.push({ k: 'Metade do nível', v: half, n: 'somada às perícias' });
    I.push({ k: 'Bônus de treino', v: '+' + tb, n: '+2 (1º), +4 (7º), +6 (15º)' });
    var cnt = 0; for (var k in b.trained) if (b.trained[k]) cnt++;
    var more = /mais (\d+)/.exec((c.classSkills || {})[b.cls] || ''); var extra = more ? num(more[1]) : 0;
    I.push({ k: 'Perícias da classe', v: (c.classSkills || {})[b.cls] || '', n: '+ 1 perícia por ponto de Inteligência. Você marcou ' + cnt + ' (classe: ' + (extra) + ' à escolha + fixas).' });
    I.push({ k: 'Raça, origem, poderes, magias', v: '—', n: 'Não carregados: registre em Habilidades. PM de conjuradores pode somar o atributo-chave; ajuste à mão se usar.' });
    d.feats = []; d.warnings = W; d.derived = I; d.slots = {};
    setInfo(d, 'Classe', b.cls); setInfo(d, 'Nível', L);
  }

  /* ================= API ================= */
  R.defaults = function (kind) { return { ordem: ordemDefaults, dnd: dndDefaults, cthulhu: cocDefaults, t20: t20Defaults }[kind](); };
  R.hasRules = function (kind) { return kind === 'ordem' || kind === 'dnd' || kind === 'cthulhu' || kind === 't20'; };
  R.apply = function (creation, d) {
    if (!d.build || !d.build.on) return;
    d.info = d.info || []; d.skills = d.skills || []; d.attributes = d.attributes || []; d.resources = d.resources || [];
    ({ ordem: ordemApply, dnd: dndApply, cthulhu: cocApply, t20: t20Apply }[creation.kind])(creation, d);
  };
  /* ativa o assistente numa ficha: garante recursos e perícias oficiais */
  R.activate = function (creation, d) {
    var keepInfo = d.info;
    d.build = R.defaults(creation.kind); d.attributes = d.attributes || []; d.resources = d.resources || []; d.skills = d.skills || []; d.info = d.info || [];
    var kind = creation.kind, i;
    if (kind === 'ordem') { for (i = 0; i < ORDEM_ATTRS.length; i++) { var o = find(d.attributes, 'name', ORDEM_ATTRS[i]); d.build.base[ORDEM_ATTRS[i]] = o ? Math.max(-1, Math.min(3, num(o.value))) : 0; } ensureRes(d, 'Pontos de Vida', '#d9534f'); ensureRes(d, 'Sanidade', '#8e5bd6'); ensureRes(d, 'Pontos de Esforço', '#3b8de0'); d.skills = []; }
    if (kind === 'dnd') { for (i = 0; i < DND_ATTRS.length; i++) d.build.base[DND_ATTRS[i]] = 8; ensureRes(d, 'Pontos de Vida', '#d9534f'); d.skills = []; }
    if (kind === 't20') { ensureRes(d, 'Pontos de Vida', '#d9534f'); ensureRes(d, 'Pontos de Mana', '#3b8de0'); d.skills = []; }
    if (kind === 'cthulhu') { ensureRes(d, 'Pontos de Vida', '#d9534f'); ensureRes(d, 'Sanidade', '#8e5bd6'); ensureRes(d, 'Pontos de Magia', '#3b8de0'); ensureRes(d, 'Sorte', '#e0b13b'); }
    for (i = 0; i < d.resources.length; i++) delete d.resources[i]._new;
    R.apply(creation, d);
    return d;
  };
  /* requisitos de poder: {ok, missing[]} */
  R.checkReq = function (power, d) {
    var rq = power.req || {}, miss = [], k, i, b = d.build, nex = num(b.nex) || 5;
    if (rq.attr) for (k in rq.attr) if (attr(d, k) < rq.attr[k]) miss.push(k + ' ' + rq.attr[k]);
    if (rq.nex && nex < rq.nex) miss.push('NEX ' + rq.nex + '%');
    var tr = function (n) { var s = find(d.skills, 'name', n); return s && num(s.value) >= 5; };
    if (rq.trained) for (i = 0; i < rq.trained.length; i++) if (!tr(rq.trained[i])) miss.push('treinado em ' + rq.trained[i]);
    if (rq.trainedAny) { var any = false; for (i = 0; i < rq.trainedAny.length; i++) if (tr(rq.trainedAny[i])) any = true; if (!any) miss.push('treinado em ' + rq.trainedAny.join(' ou ')); }
    if (rq.power && count(b.powers, rq.power) < 1) miss.push('poder ' + rq.power);
    return { ok: miss.length === 0, missing: miss };
  };
  R.cocRollChars = function (rnd) {
    function d6() { return 1 + fl(rnd() * 6); }
    function three() { return (d6() + d6() + d6()) * 5; }
    function two() { return (d6() + d6() + 6) * 5; }
    return { 'Força': three(), 'Constituição': three(), 'Destreza': three(), 'Aparência': three(), 'Poder': three(), 'Tamanho': two(), 'Inteligência': two(), 'Educação': two() };
  };
  return R;
})();
if (typeof window !== 'undefined') window.RULES = RULES;
