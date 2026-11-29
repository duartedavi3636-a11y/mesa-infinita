'use strict';
/* ===== Magias, rituais e habilidades (página própria de cada personagem) ===== */
const AB_TABS = {
  cthulhu: ['Feitiços', 'Magias', 'Conhecimentos ocultos', 'Habilidades especiais'],
  ordem: ['Rituais', 'Poderes paranormais', 'Habilidades de classe', 'Habilidades de trilha', 'Poderes de origem'],
  dnd5e: ['Magias', 'Truques', 'Habilidades de classe', 'Talentos'],
  t20: ['Magias', 'Poderes de classe', 'Poderes gerais', 'Habilidades especiais'],
  kob: ['Habilidades', 'Características', 'Poderes e elementos especiais']
};
const AB_NOTE = {
  cthulhu: 'Não há catálogo de feitiços carregado: custos e efeitos variam por livro e por Guardião. Cadastre os seus em “Habilidade manual”.',
  kob: 'Traços e poderes de Kids on Bikes são criados com o grupo. Cadastre os seus em “Habilidade manual”.',
  ordem: 'Rituais, poderes de Especialista e Ocultista e poderes de trilha ainda não estão no catálogo. Cadastre em “Habilidade manual”.',
  dnd5e: 'O catálogo traz uma seleção do SRD 5.1, não a lista completa.',
  t20: 'As magias vêm em resumo; alcance, duração e efeito completos estão no livro. Poderes de classe não estão no catálogo.'
};
const DND_CASTATTR = { 'Bardo': 'Carisma', 'Clérigo': 'Sabedoria', 'Druida': 'Sabedoria', 'Mago': 'Inteligência', 'Paladino': 'Carisma', 'Patrulheiro': 'Sabedoria', 'Feiticeiro': 'Carisma', 'Bruxo': 'Carisma' };
const _libCache = {};
async function getLib(sys) { if (!_libCache[sys]) _libCache[sys] = await api('GET', 'library/' + sys); return _libCache[sys]; }
const abNum = x => { x = Number(x); return isFinite(x) ? Math.trunc(x) : 0; };
const abMod = v => Math.floor((abNum(v) - 10) / 2);

function abTabOf(sys, e) {
  const tabs = AB_TABS[sys] || [];
  if (e.manual) { const k = (e.kind || '').toLowerCase(); return tabs.find(x => x.toLowerCase() === k) || tabs[0]; }
  if (e.tab && tabs.includes(e.tab)) return e.tab;
  if (sys === 'ordem') return e.type === 'poder' || e.type === 'habilidade' ? 'Habilidades de classe' : 'Rituais';
  if (sys === 'dnd5e') return e.type === 'truque' ? 'Truques' : e.type === 'magia' ? 'Magias' : 'Habilidades de classe';
  if (sys === 't20') return e.type === 'magia' ? 'Magias' : 'Poderes de classe';
  return tabs[0];
}
const isKnownEntry = (e, d) => (d.known || []).includes(e.id) || ((d.build || {}).powers || []).includes(e.name) || !!(e.autoKnown && e.autoKnown.includes((d.build || {}).cls));
/* espelho da verificação do servidor (o servidor é quem decide de verdade) */
function abReqMissing(req, d) {
  req = req || {}; const miss = [], b = d.build || {}, attrs = {}; (d.attributes || []).forEach(a => attrs[a.name] = abNum(a.value));
  const lvl = Math.max(1, Math.min(20, abNum(b.level) || 1)), nex = abNum(b.nex) || 5;
  const trained = n => { const k = (d.skills || []).find(x => x.name === n); return !!k && abNum(k.value) >= 5; };
  if (req.cls && req.cls.length && !req.cls.includes(b.cls)) miss.push('classe: ' + req.cls.join(' ou '));
  if (req.level && lvl < req.level) miss.push('nível ' + req.level);
  if (req.nex && nex < req.nex) miss.push('NEX ' + req.nex + '%');
  Object.keys(req.attr || {}).forEach(k => { if ((attrs[k] || 0) < req.attr[k]) miss.push(k + ' ' + req.attr[k]); });
  (req.trained || []).forEach(n => { if (!trained(n)) miss.push('treinado em ' + n); });
  if (req.trainedAny && !req.trainedAny.some(trained)) miss.push('treinado em ' + req.trainedAny.join(' ou '));
  if (req.power && !(b.powers || []).includes(req.power)) miss.push('poder ' + req.power);
  return miss;
}
/* cada requisito separado, com ✔/✖ */
function abReqItems(req, d) {
  req = req || {}; const items = [];
  const one = (r, text) => items.push({ text, ok: abReqMissing(r, d).length === 0 });
  if (req.cls && req.cls.length) one({ cls: req.cls }, 'classe ' + req.cls.join(' ou '));
  if (req.level) one({ level: req.level }, 'nível ' + req.level);
  if (req.nex) one({ nex: req.nex }, 'NEX ' + req.nex + '%');
  Object.keys(req.attr || {}).forEach(k => one({ attr: { [k]: req.attr[k] } }, k + ' ' + req.attr[k]));
  (req.trained || []).forEach(n => one({ trained: [n] }, 'treinado em ' + n));
  if (req.trainedAny) one({ trainedAny: req.trainedAny }, 'treinado em ' + req.trainedAny.join(' ou '));
  if (req.power) one({ power: req.power }, 'poder ' + req.power);
  return items;
}
/* fórmula efetiva (escala por nível, bônus do atributo de conjuração) */
function abFormula(e, d) {
  let f = e.dice || ''; const L = Math.max(1, Math.min(20, abNum((d.build || {}).level) || 1));
  (e.scale || []).forEach(s => { if (L >= s[0]) f = s[1]; });
  if (f.includes('@')) { const at = DND_CASTATTR[(d.build || {}).cls]; const a = (d.attributes || []).find(x => x.name === at); f = f.replace(/@cast/g, String(a ? abMod(a.value) : 0)).replace(/@level/g, String(L)).replace(/\+-/g, '-'); }
  return f;
}
function abCost(e, d) {
  const nex = abNum((d.build || {}).nex) || 5; let amt = abNum(e.costAmt); (e.costByNex || []).forEach(c => { if (nex >= c[0]) amt = c[1]; });
  return { res: e.costRes || null, amt };
}
const EFFECT_LABEL = { damage: 'dano', heal: 'cura', none: 'efeito' };

route(/^\/sheet\/(\d+)\/abilities$/, async (app, id) => {
  const ch = await api('GET', 'characters/' + id); const sysId = ch.system, sys = S.sys[sysId], cr = sys.creation || {};
  setSys(sysId); app.style.setProperty('--sys', sys.color);
  const [lib, camps] = await Promise.all([getLib(sysId), api('GET', 'campaigns').catch(() => [])]);
  const d = ch.data; ['abilities', 'resources', 'skills', 'attributes', 'info'].forEach(k => d[k] = d[k] || []);
  const myCamps = camps.filter(c => c.system === sysId && (c.is_master || c.my_status === 'active'));
  let dest = sessionStorage.dest && myCamps.find(c => c.id == sessionStorage.dest) ? sessionStorage.dest : '';
  const tabs = AB_TABS[sysId]; let tab = sessionStorage['abt' + sysId] && tabs.includes(sessionStorage['abt' + sysId]) ? sessionStorage['abt' + sysId] : tabs[0]; let q = ''; let used = null;
  const canEdit = !!ch.can_edit, locked = !!ch.locked, master = !!ch.is_master;
  const canLearn = canEdit && (!locked || master);

  const entries = () => {
    const out = [];
    lib.forEach(e => { if (isKnownEntry(e, d)) out.push({ ...e, lib: true, tab: abTabOf(sysId, e), removable: (d.known || []).includes(e.id) }); });
    if (sysId === 'ordem' && d.build && d.build.on) {
      const o = (cr.origins || []).find(x => x[0] === d.build.origin);
      if (o) out.push({ id: 'syn:origin', syn: true, name: o[2], tab: 'Poderes de origem', cat: 'Poder de origem', desc: `Poder da origem ${o[0]}. O efeito completo está no Livro de Regras e ainda não foi carregado aqui: consulte o livro e, se quiser, registre-o como habilidade manual.`, req: {}, cost: '—', effectType: 'none' });
      if (d.build.track && (abNum(d.build.nex) || 5) >= 10) out.push({ id: 'syn:track', syn: true, name: 'Trilha: ' + d.build.track, tab: 'Habilidades de trilha', cat: 'Trilha de ' + d.build.cls, desc: 'Você recebe o primeiro poder da trilha em NEX 10% e novos poderes em NEX 40%, 65% e 99%. A descrição dos poderes de trilha ainda não foi carregada: consulte o livro.', req: {}, cost: '—', effectType: 'none' });
    }
    d.abilities.forEach((a, i) => out.push({ ...a, manual: true, index: i, id: 'man:' + i, tab: abTabOf(sysId, { manual: true, kind: a.kind }), cat: a.kind || 'Manual', req: {}, reqText: a.requirements || '', cost: a.cost || (a.costAmt ? a.costAmt + ' ' + (a.costRes || '') : '—'), effect: a.effect || '', effectType: a.effectType || 'none' }));
    return out;
  };
  const resOf = n => d.resources.find(r => r.name === n);
  const resHTML = () => `<div class="minires">${d.resources.map(r => `<div><div class="small muted">${esc(r.name)} <b style="color:var(--text)">${r.cur}/${r.max}</b></div><div class="bar"><i style="width:${r.max > 0 ? Math.max(0, Math.min(100, r.cur / r.max * 100)) : 0}%;background:${r.color}"></i></div></div>`).join('')}</div>`;

  const card = (e, idx) => {
    const missing = e.manual || e.syn ? [] : abReqMissing(e.req, d); const c = abCost(e, d); const res = c.res ? resOf(c.res) : null; const short = c.res && c.amt > 0 && (!res || abNum(res.cur) < c.amt);
    const formula = e.manual ? (e.dice || '') : abFormula(e, d); const hasAction = !e.syn && (formula || e.test || (c.res && c.amt > 0) || e.manual);
    let why = ''; if (missing.length) why = 'Requisitos: ' + missing.join('; '); else if (short) why = `${c.res} insuficiente (${res ? res.cur : 0}/${c.amt})`;
    const btnLabel = formula ? (e.effectType === 'heal' ? '✚ Utilizar (curar)' : '⚔ Utilizar habilidade') : e.test ? '🎲 Fazer teste' : 'Utilizar';
    const items = e.manual ? [] : abReqItems(e.req, d);
    const reqs = e.manual ? (e.reqText ? `<span>${esc(e.reqText)}</span>` : '<span class="muted">nenhum</span>') : (items.length ? items.map(i => `<span class="${i.ok ? 'ok' : 'bad'}">${i.ok ? '✔' : '✖'} ${esc(i.text)}</span>`).join('') : '<span class="muted">nenhum</span>');
    const kv = (k, v) => v ? `<div class="kv"><div class="k">${k}</div><div class="v">${v}</div></div>` : '';
    return `<div class="ab-card ${why ? 'blocked' : ''}"><div class="row" style="flex-wrap:nowrap;align-items:flex-start"><div style="flex:1;min-width:0"><h3>${esc(e.name || 'Sem nome')}</h3><div class="row" style="gap:6px;margin-top:4px"><span class="tag">${esc(e.cat || e.tab)}</span>${e.school ? `<span class="tag">${esc(e.school)}</span>` : ''}${e.level !== undefined && e.type !== 'habilidade' && e.type !== 'poder' ? `<span class="tag">${e.level === 0 ? 'truque' : (sysId === 't20' ? e.level + 'º círculo' : e.level + 'º nível')}</span>` : ''}${e.tipo ? `<span class="tag">${esc(e.tipo)}</span>` : ''}</div></div>
      <div class="col" style="align-items:flex-end;gap:6px">${hasAction && canEdit ? `<button class="btn pri" data-use="${idx}" ${why ? 'title="' + esc(why) + '"' : ''}>${btnLabel}</button>` : ''}${e.manual && canEdit ? `<span><button class="btn sm" data-edit="${e.index}">Editar</button> <button class="btn sm dng" data-del="${e.index}">✕</button></span>` : ''}${e.removable && canLearn ? `<button class="btn sm" data-unlearn="${esc(e.id)}">Remover</button>` : ''}</div></div>
      ${why ? `<p class="small err-text" style="margin:6px 0 0">${esc(why)}</p>` : ''}
      <div class="kvg">${kv('Requisitos', `<span class="reqs">${reqs}</span>`)}${kv('Custo', esc(e.cost || '—') + (res && c.amt ? ` <span class="muted small">(você tem ${res.cur})</span>` : ''))}${kv('Execução', esc(e.cast))}${kv('Alcance', esc(e.range))}${kv('Duração', esc(e.duration))}${kv('Dados de ' + EFFECT_LABEL[e.effectType || 'none'], formula ? `<b>${esc(formula)}</b>` : '')}${kv('Teste necessário', esc(e.test))}${kv('Resistência', esc(e.save))}</div>
      ${e.effect && e.effect !== e.desc ? `<p class="small"><b>Efeito:</b> ${esc(e.effect)}</p>` : ''}<p style="margin:.3em 0">${esc(e.desc)}</p>${e.note ? `<p class="hint">ℹ ${esc(e.note)}</p>` : ''}${e.source ? `<p class="hint">Fonte: ${esc(e.source)}</p>` : ''}</div>`;
  };
  let shown = [];
  const draw = () => {
    const all = entries(); const counts = {}; tabs.forEach(t => counts[t] = all.filter(e => e.tab === t).length);
    shown = all.filter(e => e.tab === tab && (!q || ((e.name || '') + ' ' + (e.desc || '') + ' ' + (e.school || '')).toLowerCase().includes(q)));
    app.innerHTML = `<div class="sheet-head" style="background:${sys.grad}"><div class="row">${d.image ? `<img class="avatar lg" src="${d.image}">` : `<div class="avatar lg">${sys.icon}</div>`}<div style="flex:1;min-width:200px"><span class="tag">${sys.icon} ${esc(sys.name)}</span><h1 style="margin:6px 0 0;color:#fff">${esc(ch.name)}</h1><div style="opacity:.85">Magias, rituais e habilidades</div></div>
      <div class="col" style="min-width:170px"><a class="btn" href="#/sheet/${id}">← Ficha</a><a class="btn" href="#/library?sys=${sysId}">Biblioteca</a></div></div></div>
    <div class="card" style="margin-bottom:12px">${resHTML()}<div class="row" style="margin-top:10px"><div style="flex:1;min-width:160px"><label>Rolar em</label><select id="dest"><option value="">Rolagem pessoal</option>${myCamps.map(c => `<option value="${c.id}" ${c.id == dest ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></div>${canEdit ? '<button class="btn" id="add">＋ Habilidade manual</button>' : ''}${canLearn ? '<button class="btn" id="learn">📚 Adicionar da biblioteca</button>' : ''}</div>
      ${locked && !master ? '<p class="hint">Ficha travada: só o mestre adiciona habilidades da biblioteca. Você pode criar habilidades manuais.</p>' : ''}</div>
    ${used ? usedHTML() : ''}
    <div class="tabs">${tabs.map(t => `<button class="${t === tab ? 'on' : ''}" data-tab="${esc(t)}">${esc(t)} <span class="tag">${counts[t]}</span></button>`).join('')}</div>
    <div class="searchrow"><input id="q" placeholder="Buscar nesta aba…" value="${esc(q)}"></div>
    ${shown.length ? shown.map((e, i) => card(e, i)).join('') : `<div class="card"><p class="muted">Nada em «${esc(tab)}» ainda. ${canLearn ? 'Use “Adicionar da biblioteca” ou crie uma habilidade manual.' : canEdit ? 'Crie uma habilidade manual.' : ''}</p></div>`}
    <p class="hint">${esc(AB_NOTE[sysId] || '')}</p>`;
  };
  const usedHTML = () => `<div class="usedbox"><div class="row"><b style="flex:1">${esc(used.ability)}</b><button class="btn sm" id="hideUsed">Fechar</button></div>
    ${used.cost ? `<p class="small">Custo: ${esc(used.cost.resource)} ${used.cost.before} → <b>${used.cost.after}</b> (−${used.cost.amount})</p>` : ''}
    ${used.test ? rollBreakdown(used.test, { title: used.test.label }) : ''}${used.effect ? rollBreakdown(used.effect, { title: used.effect.label }) : ''}
    ${used.applied ? `<p class="small k-cura">Aplicado: ${esc(used.applied.resource)} ${used.applied.before} → <b>${used.applied.after}</b></p>` : ''}${used.note ? `<p class="hint">ℹ ${esc(used.note)}</p>` : ''}</div>`;
  const save = async () => { const r = await api('PUT', 'characters/' + id, { name: ch.name, data: d }); if (r.data) Object.assign(d, r.data); };
  const form = idx => {
    const a = idx === undefined ? { name: '', kind: tab, requirements: '', cost: '', costRes: '', costAmt: 0, range: '', duration: '', effect: '', dice: '', effectType: 'none', test: '', desc: '' } : { ...d.abilities[idx] };
    const skillNames = d.skills.map(s => s.name).concat(d.attributes.map(x => x.name));
    const m = modal(`<h3>${idx === undefined ? 'Nova habilidade' : 'Editar habilidade'}</h3><div class="col">
      <div class="row"><div style="flex:2;min-width:180px"><label>Nome</label><input id="f-name" value="${esc(a.name)}"></div><div style="flex:1;min-width:150px"><label>Categoria</label><select id="f-kind">${tabs.map(t => `<option ${abTabOf(sysId, { manual: true, kind: a.kind }) === t ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></div></div>
      <div><label>Descrição completa</label><textarea id="f-desc">${esc(a.desc || '')}</textarea></div>
      <div class="row"><div style="flex:1;min-width:160px"><label>Requisitos (texto livre)</label><input id="f-req" value="${esc(a.requirements || '')}"></div><div style="flex:1;min-width:160px"><label>Custo (texto)</label><input id="f-cost" value="${esc(a.cost || '')}"></div></div>
      <div class="row"><div style="flex:1;min-width:150px"><label>Recurso gasto ao usar</label><select id="f-cres"><option value="">— nenhum —</option>${d.resources.map(r => `<option ${r.name === a.costRes ? 'selected' : ''}>${esc(r.name)}</option>`).join('')}</select></div><div style="width:110px"><label>Quantidade</label><input id="f-camt" type="number" min="0" value="${a.costAmt || 0}"></div></div>
      <div class="row"><div style="flex:1;min-width:120px"><label>Alcance</label><input id="f-range" value="${esc(a.range || '')}"></div><div style="flex:1;min-width:120px"><label>Duração</label><input id="f-dur" value="${esc(a.duration || '')}"></div></div>
      <div><label>Efeito</label><input id="f-eff" value="${esc(a.effect || '')}"></div>
      <div class="row"><div style="flex:1;min-width:130px"><label>Dados (ex.: 3d8 ou 2d6+4)</label><input id="f-dice" value="${esc(a.dice || '')}" placeholder="3d8"></div><div style="flex:1;min-width:130px"><label>O resultado é</label><select id="f-et"><option value="none" ${a.effectType === 'none' ? 'selected' : ''}>Efeito</option><option value="damage" ${a.effectType === 'damage' ? 'selected' : ''}>Dano</option><option value="heal" ${a.effectType === 'heal' ? 'selected' : ''}>Cura</option></select></div><div style="flex:1;min-width:130px"><label>Teste necessário</label><select id="f-test"><option value="">— nenhum —</option>${skillNames.map(n => `<option ${n === a.test ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select></div></div>
      <div class="row"><button class="btn pri" id="f-ok">Salvar</button><button class="btn" id="f-no">Cancelar</button></div></div>`, true);
    $('#f-no', m).onclick = () => m.remove();
    $('#f-ok', m).onclick = guard(async () => {
      const nm = $('#f-name', m).value.trim(); if (!nm) throw new Error('Dê um nome à habilidade.'); const dice = $('#f-dice', m).value.trim(); if (dice) parseExpr(dice);
      const out = { name: nm, kind: $('#f-kind', m).value, desc: $('#f-desc', m).value, requirements: $('#f-req', m).value, cost: $('#f-cost', m).value, costRes: $('#f-cres', m).value, costAmt: Math.max(0, abNum($('#f-camt', m).value)), range: $('#f-range', m).value, duration: $('#f-dur', m).value, effect: $('#f-eff', m).value, dice, effectType: $('#f-et', m).value, test: $('#f-test', m).value };
      if (idx === undefined) d.abilities.push(out); else d.abilities[idx] = out; await save(); m.remove(); toast('Habilidade salva'); draw();
    });
  };
  draw();
  app.onchange = e => { if (e.target.id === 'dest') { dest = e.target.value; sessionStorage.dest = dest; } };
  app.oninput = e => { if (e.target.id === 'q') { q = e.target.value.toLowerCase(); const pos = e.target.selectionStart; draw(); const i = $('#q', app); i.focus(); i.setSelectionRange(pos, pos); } };
  app.onclick = guard(async e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.tab) { tab = b.dataset.tab; sessionStorage['abt' + sysId] = tab; draw(); }
    else if (b.id === 'hideUsed') { used = null; draw(); }
    else if (b.id === 'add') form();
    else if (b.dataset.edit !== undefined) form(Number(b.dataset.edit));
    else if (b.dataset.del !== undefined) { if (await confirmBox('Apagar esta habilidade?')) { d.abilities.splice(Number(b.dataset.del), 1); await save(); draw(); } }
    else if (b.dataset.unlearn) { await api('POST', `characters/${id}/unlearn`, { lib: b.dataset.unlearn }); d.known = (d.known || []).filter(x => x !== b.dataset.unlearn); draw(); }
    else if (b.id === 'learn') learnModal();
    else if (b.dataset.use !== undefined) {
      const e2 = shown[Number(b.dataset.use)]; b.disabled = true;
      try {
        const out = await api('POST', `characters/${id}/use`, e2.manual ? { index: e2.index, campaign_id: dest || null } : { lib: e2.id, campaign_id: dest || null });
        d.resources = out.resources; used = { ability: out.ability, cost: out.cost, test: out.test, effect: out.effect, applied: out.applied, note: out.note };
        if (out.test) await animateRoll(out.test); if (out.effect) await animateRoll(out.effect); draw(); window.scrollTo({ top: 0, behavior: 'smooth' });
      } finally { b.disabled = false; }
    }
  });
  function learnModal() {
    const have = new Set((d.known || []).concat(entries().filter(x => x.lib).map(x => x.id))); let fq = '';
    const m = modal(`<div class="row"><h3 style="flex:1">Adicionar da biblioteca</h3><button class="btn sm" id="lx">✕</button></div><p class="hint">O servidor confere os requisitos de cada habilidade antes de adicionar.</p><input id="lq" placeholder="Buscar…"><div id="ll" style="margin-top:8px;max-height:56vh;overflow:auto"></div>`, true);
    $('#lx', m).onclick = () => m.remove();
    const paint = () => {
      const list = lib.filter(x => !have.has(x.id) && (!fq || (x.name + ' ' + (x.school || '')).toLowerCase().includes(fq))).slice(0, 80);
      $('#ll', m).innerHTML = list.map(x => { const miss = abReqMissing(x.req, d); return `<div class="row" style="padding:6px 0;border-bottom:1px dashed var(--line)"><div style="flex:1;min-width:0"><b>${esc(x.name)}</b> <span class="tag">${esc(x.cat)}</span><div class="small ${miss.length ? 'err-text' : 'muted'}">${miss.length ? 'Faltam: ' + esc(miss.join('; ')) : esc((x.desc || '').slice(0, 110))}</div></div><button class="btn sm pri" data-lid="${esc(x.id)}" ${miss.length ? 'disabled' : ''}>Adicionar</button></div>`; }).join('') || '<p class="muted">Nada para adicionar.</p>';
    };
    $('#lq', m).oninput = e => { fq = e.target.value.toLowerCase(); paint(); }; paint();
    m.onclick = guard(async e => { const b = e.target.closest('[data-lid]'); if (!b) return; const r = await api('POST', `characters/${id}/learn`, { lib: b.dataset.lid }); d.known = r.known; have.add(b.dataset.lid); toast('Habilidade adicionada'); paint(); draw(); });
  }
}, true);
