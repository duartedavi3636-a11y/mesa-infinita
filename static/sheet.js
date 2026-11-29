'use strict';
/* ===== Ficha em abas + assistente de criação (regras em rules.js) ===== */
const TABS = [['resumo', 'Resumo'], ['create', 'Criação'], ['skills', 'Perícias'], ['powers', 'Habilidades'], ['more', 'Inventário e notas']];
const DEGREE = ['Destreinado', 'Treinado', 'Veterano', 'Expert'];

route(/^\/sheet\/(\d+)$/, async (app, id) => {
  const ch = await api('GET', 'characters/' + id); const sys = S.sys[ch.system]; const cr = sys.creation || { kind: 'unsupported' };
  const mine = ch.user_id === S.me.id; const d = ch.data;
  for (const k of ['info', 'attributes', 'skills', 'resources', 'abilities', 'items']) d[k] = d[k] || [];
  const camps = (await api('GET', 'campaigns')).filter(c => c.system === ch.system && (c.is_master || c.my_status === 'active'));
  let dest = sessionStorage.dest && camps.find(c => c.id == sessionStorage.dest) ? sessionStorage.dest : '';
  let tab = sessionStorage.stab || 'resumo';
  const hasRules = window.RULES && RULES.hasRules(cr.kind);
  const auto = () => !!(d.build && d.build.on);
  const recalc = () => { if (auto()) { RULES.apply(cr, d); checkPowers(); } };
  function checkPowers() {
    if (!(d.build.powers || []).length || cr.kind !== 'ordem') return;
    (d.build.powers || []).forEach(n => { const p = RULES.ORDEM_COMBATENTE_POWERS.find(x => x.name === n); if (p) { const r = RULES.checkReq(p, d); if (!r.ok) d.warnings.push(`${n}: requisito não atendido (${r.missing.join(', ')}).`); } });
  }
  recalc();

  const status = document.createElement('div'); status.className = 'sticky-save saved'; status.textContent = '✔ Salvo'; document.body.append(status);
  SH = { dirty: false, flush: null, cleanup: () => status.remove() };
  const save = async () => { if (!mine) return; SH.dirty = false; status.className = 'sticky-save saving'; status.textContent = '⏳ Salvando…';
    try { await api('PUT', 'characters/' + id, { name: d.name, data: d }); status.className = 'sticky-save saved'; status.textContent = '✔ Salvo automaticamente'; }
    catch (e) { status.className = 'sticky-save'; status.textContent = '⚠ ' + e.message; toast(e.message, true); } };
  SH.flush = save; const deb = debounce(save, 600);
  const autosave = () => { SH.dirty = true; status.className = 'sticky-save saving'; status.textContent = '… salvando'; deb(); };
  window.addEventListener('beforeunload', SH.beforeunload = () => { if (SH && SH.dirty) save(); });

  const pct = r => r.max > 0 ? Math.max(0, Math.min(100, r.cur / r.max * 100)) : 0;
  const b = () => d.build;
  const catalogNames = () => cr.kind === 'ordem' ? cr.skills.map(s => s[0]) : cr.kind === 'dnd' ? RULES.DND_SKILLS.map(s => s[0]) : cr.kind === 't20' ? RULES.T20_SKILLS.map(s => s[0]) : [];
  const rollBtn = (kind, i) => `<button class="btn sm pri" data-roll="${kind}.${i}" title="Rolar"><span data-ml="${kind}.${i}">${esc(modLabel(ch.system, d, kind, i))}</span> 🎲</button>`;
  const dis = mine ? '' : 'disabled';

  /* ---------- Resumo ---------- */
  const tabResumo = () => {
    const der = (d.derived || []).filter(x => x.v !== '' || x.n).slice(0, 12);
    return `${auto() && der.length ? `<div class="derived">${der.map(x => `<div class="dv" title="${esc(x.n)}"><div class="muted small">${esc(x.k)}</div><div class="v">${esc(x.v)}</div></div>`).join('')}</div>` : ''}
    ${warnBox()}
    <div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(300px,1fr));margin-top:14px">
    <div class="card"><div class="hd2"><h3>Recursos</h3><button class="btn sm" data-add="resources" ${dis}>＋ Recurso</button></div>
      ${d.resources.map((r, i) => `<div class="resbox"><div class="row" style="flex-wrap:nowrap"><input data-b="resources.${i}.name" value="${esc(r.name)}" style="flex:1;font-weight:600" ${dis}><input type="color" data-b="resources.${i}.color" value="${r.color || '#d9534f'}" ${dis}><button class="btn sm ic dng" data-rm="resources.${i}" ${dis}>✕</button></div>
      <div class="rv" style="margin:8px 0"><button class="btn" data-rdelta="${i}" data-dv="-5" ${dis}>−5</button><button class="btn" data-rdelta="${i}" data-dv="-1" ${dis}>−</button><input type="number" data-b="resources.${i}.cur" data-n="1" value="${r.cur}" ${dis}><span>/</span><input type="number" data-b="resources.${i}.max" data-n="1" value="${r.max}" ${dis} ${auto() && autoRes(r.name) ? 'readonly title="Calculado automaticamente"' : ''}><button class="btn" data-rdelta="${i}" data-dv="1" ${dis}>＋</button><button class="btn" data-rdelta="${i}" data-dv="5" ${dis}>+5</button></div>
      <div class="bar"><i data-bar="${i}" style="width:${pct(r)}%;background:${r.color}"></i></div></div>`).join('') || '<p class="muted small">Sem recursos.</p>'}</div>
    <div class="card"><div class="hd2"><h3>${esc(sys.labels.attributes)}</h3>${auto() ? '' : `<button class="btn sm" data-add="attributes" ${dis}>＋ Atributo</button>`}</div>
      <div class="attrgrid">${d.attributes.map((a, i) => `<div class="attrbox">${auto() ? '' : `<button class="btn sm ic dng x" data-rm="attributes.${i}" style="border:0;background:none" ${dis}>✕</button>`}<input class="nm" data-b="attributes.${i}.name" value="${esc(a.name)}" ${dis} ${auto() ? 'readonly' : ''}><input class="val" type="number" data-b="attributes.${i}.value" data-n="1" value="${a.value}" ${dis} ${auto() && cr.kind !== 'cthulhu' && cr.kind !== 't20' ? 'readonly title="Defina na aba Criação"' : ''}>${rollBtn('attributes', i)}</div>`).join('')}</div></div></div>`;
  };
  const autoRes = n => ({ ordem: ['Pontos de Vida', 'Pontos de Esforço', 'Sanidade'], dnd: ['Pontos de Vida'], cthulhu: ['Pontos de Vida', 'Pontos de Magia', 'Sanidade'], t20: ['Pontos de Vida', 'Pontos de Mana'] }[cr.kind] || []).includes(n);
  const warnBox = () => (auto() && (d.warnings || []).length) ? `<div class="warnbox"><b>Atenção</b><ul>${d.warnings.map(w => `<li>${esc(w)}</li>`).join('')}</ul></div>` : '';

  /* ---------- Criação ---------- */
  const step = (n, title, body, hint) => `<div class="step"><div class="stepn">${n}</div><div class="stepb"><h3>${title}</h3>${hint ? `<p class="muted small">${hint}</p>` : ''}${body}</div></div>`;
  const opts = (list, cur, ph) => `<option value="">${ph || '— escolha —'}</option>` + list.map(x => `<option ${x === cur ? 'selected' : ''}>${esc(x)}</option>`).join('');
  const stepper = (attrKey, name, val, min, max) => `<div class="stp"><label>${esc(name)}</label><div class="row" style="flex-wrap:nowrap"><button class="btn sm ic" data-stp="${attrKey}|${esc(name)}|-1|${min}|${max}" ${dis}>−</button><b style="min-width:32px;text-align:center">${val}</b><button class="btn sm ic" data-stp="${attrKey}|${esc(name)}|1|${min}|${max}" ${dis}>＋</button></div></div>`;
  const skillBoxes = (names, key, limit, used) => `<p class="small ${used > limit ? 'err-text' : 'muted'}"><b>${used}/${limit}</b> escolhidas</p><div class="chk">${names.map(n => { const on = key === 'trained' ? !!b().trained[n] : (b().picks || []).includes(n); return `<label class="switch"><input type="checkbox" data-pick="${esc(n)}" ${on ? 'checked' : ''} ${dis}> ${esc(n)}</label>`; }).join('')}</div>`;

  const tabCreate = () => {
    if (cr.kind === 'unsupported') return `<div class="card"><h3>Criação automática indisponível</h3><p>${esc(cr.note)}</p><p class="muted">A ficha segue totalmente editável à mão (atributos, perícias, recursos e campos livres).</p></div>`;
    if (!auto()) return `<div class="card"><h3>Ficha manual</h3><p>Esta ficha está sem o assistente de regras. Ativando, o site passa a calcular PV, recursos e perícias de ${esc(sys.name)} (${esc(cr.version)}) a partir da classe, nível e atributos.</p>
      <p class="muted small">Atenção: a lista de perícias é substituída pela lista oficial do sistema; seus recursos mantêm os valores atuais.</p><button class="btn pri" id="act" ${dis}>Ativar assistente de regras</button></div>`;
    const B = b(); let html = '';
    const head = `<div class="card" style="margin-bottom:12px"><div class="row"><div style="flex:1"><b>${esc(sys.name)}</b> <span class="tag">${esc(cr.version)}</span><div class="muted small">${esc(cr.note)}</div></div><label class="switch"><input type="checkbox" id="autoT" checked ${dis}> Cálculo automático</label></div></div>`;
    const nameStep = step(1, 'Nome do personagem', `<input data-b="name" value="${esc(d.name)}" ${dis} placeholder="Nome">`);
    if (cr.kind === 'ordem') {
      const cl = cr.classes[B.cls], o = cr.origins.find(x => x[0] === B.origin), inc = B.inc || {};
      html = nameStep + step(2, 'Classe', `<select data-bk="cls" ${dis}>${opts(Object.keys(cr.classes), B.cls)}</select>${cl ? `<p class="small muted">PV ${cl.hp[0]} + Vigor (+${cl.hp[1]} + Vigor por NEX) · PE ${cl.pe[0]} + Presença (+${cl.pe[1]} + Presença) · SAN ${cl.san[0]} (+${cl.san[1]})</p>` : ''}
        ${B.cls === 'Combatente' ? `<div class="row"><div><label>Luta ou Pontaria</label><select data-bk="c1" ${dis}>${opts(['Luta', 'Pontaria'], B.c1)}</select></div><div><label>Fortitude ou Reflexos</label><select data-bk="c2" ${dis}>${opts(['Fortitude', 'Reflexos'], B.c2)}</select></div></div>` : ''}`)
        + step(3, 'Origem', `<select data-bk="origin" ${dis}>${opts(cr.origins.map(x => x[0]), B.origin)}</select>${o ? `<p class="small muted">Perícias treinadas: ${o[1].length ? o[1].join(' e ') : 'duas à escolha do mestre'} · Poder: <b>${esc(o[2])}</b> (efeito: consulte o livro)</p>` : ''}`)
        + step(4, 'Progressão (NEX)', `<div class="row"><select data-bk="nex" data-num="1" ${dis}>${cr.nex.map(n => `<option ${n == B.nex ? 'selected' : ''} value="${n}">NEX ${n}%</option>`).join('')}</select>${B.nex >= 10 && cl ? `<select data-bk="track" ${dis}>${opts(cl.tracks, B.track, 'Trilha…')}</select>` : '<span class="muted small">Trilha a partir de NEX 10%</span>'}</div>`, 'Ao mudar o NEX, PV, PE, SAN, perícias e poderes disponíveis são recalculados.')
        + step(5, 'Atributos', `<p class="small ${d.slots.attrBudget < 0 ? 'err-text' : 'muted'}">Pontos restantes: <b>${d.slots.attrBudget}</b> (4 pontos; máximo inicial 3; reduzir um atributo a −1 dá +1 ponto)</p><div class="stpgrid">${['Agilidade', 'Força', 'Intelecto', 'Presença', 'Vigor'].map(n => stepper('base', n, B.base[n], -1, 3)).join('')}</div>
          ${d.slots.incAvail > 0 || Object.keys(inc).length ? `<p class="small muted">Aumentos de atributo de NEX (+1 cada, máx. 5): <b>${d.slots.incAvail}</b> restantes</p><div class="stpgrid">${['Agilidade', 'Força', 'Intelecto', 'Presença', 'Vigor'].map(n => stepper('inc', n, inc[n] || 0, 0, 4)).join('')}</div>` : ''}`)
        + step(6, 'Perícias', skillBoxes(cr.skills.map(s => s[0]), 'picks', d.slots.skillSlots || 0, d.slots.skillUsed || 0) + (B.nex >= 35 ? upgradeBox() : ''), `Classe e origem já treinam algumas automaticamente. Você escolhe ${d.slots.skillSlots || '?'} (${B.cls === 'Especialista' ? '7' : B.cls === 'Ocultista' ? '3' : '1'} + Intelecto${B.origin === 'Amnésico' ? ' + 2 do mestre' : ''}).`);
    } else if (cr.kind === 'dnd') {
      const base = B.base;
      html = nameStep + step(2, 'Classe', `<select data-bk="cls" ${dis}>${opts(Object.keys(cr.classes), B.cls)}</select>${cr.classes[B.cls] ? `<p class="small muted">Dado de vida d${cr.classes[B.cls]}</p>` : ''}`)
        + step(3, 'Raça', `<select data-bk="race" ${dis}>${opts(['Anão', 'Elfo', 'Halfling', 'Humano', 'Draconato', 'Gnomo', 'Meio-Elfo', 'Meio-Orc', 'Tiefling'], B.race)}</select>${B.race === 'Meio-Elfo' ? `<p class="small muted">Escolha 2 atributos (além de Carisma) para +1:</p><div class="chk">${['Força', 'Destreza', 'Constituição', 'Inteligência', 'Sabedoria'].map(n => `<label class="switch"><input type="checkbox" data-extra="${n}" ${(B.extra || []).includes(n) ? 'checked' : ''} ${dis}> ${n}</label>`).join('')}</div>` : ''}<p class="muted small">Sub-raças, idiomas e traços raciais não estão carregados: anote em Habilidades.</p>`)
        + step(4, 'Nível', `<select data-bk="level" data-num="1" ${dis}>${cr.levels.map(n => `<option ${n == B.level ? 'selected' : ''} value="${n}">Nível ${n}</option>`).join('')}</select>`, 'PV, proficiência e aumentos de atributo seguem o nível.')
        + step(5, 'Atributos', `<select data-bk="method" ${dis}><option value="pointbuy" ${B.method === 'pointbuy' ? 'selected' : ''}>Compra de pontos (27)</option><option value="array" ${B.method === 'array' ? 'selected' : ''}>Conjunto padrão (15,14,13,12,10,8)</option><option value="free" ${B.method === 'free' ? 'selected' : ''}>Livre (rolagem/outro)</option></select>
          ${B.method === 'pointbuy' ? `<p class="small ${d.slots.pbLeft < 0 ? 'err-text' : 'muted'}">Pontos restantes: <b>${d.slots.pbLeft}</b></p>` : ''}
          <div class="stpgrid">${['Força', 'Destreza', 'Constituição', 'Inteligência', 'Sabedoria', 'Carisma'].map(n => B.method === 'free' || B.method === 'array' ? `<div class="stp"><label>${n}</label><input type="number" data-base="${n}" value="${base[n]}" min="3" max="20" ${dis}></div>` : stepper('base', n, base[n], 8, 15)).join('')}</div>
          <p class="small muted">Final (com raça e aumentos): ${d.attributes.map(a => `${a.name.slice(0, 3)} <b>${a.value}</b> (${mod5(a.value) >= 0 ? '+' : ''}${mod5(a.value)})`).join(' · ')}</p>
          ${d.slots.asiLeft > 0 || Object.keys(B.asi || {}).length ? `<p class="small muted">Aumentos por nível: <b>${d.slots.asiLeft}</b> pontos restantes (máx. 20 por atributo)</p><div class="stpgrid">${['Força', 'Destreza', 'Constituição', 'Inteligência', 'Sabedoria', 'Carisma'].map(n => stepper('asi', n, (B.asi || {})[n] || 0, 0, 2)).join('')}</div>` : ''}`)
        + step(6, 'Perícias', skillBoxes(RULES.DND_SKILLS.map(s => s[0]), 'picks', d.slots.skillSlots || 0, d.slots.skillUsed || 0), 'Classe + 2 do antecedente. A lista de opções por classe/antecedente não está carregada: respeite o seu livro.');
    } else if (cr.kind === 'cthulhu') {
      html = nameStep + step(2, 'Características', `<p class="small muted">Digite os valores (percentuais) ou role: FOR, CON, DES, APA, POD = 3d6×5; TAM, INT, EDU = (2d6+6)×5.</p><button class="btn" id="cocroll" ${dis}>🎲 Rolar características</button>
          <div class="stpgrid" style="margin-top:8px">${d.attributes.map((a, i) => `<div class="stp"><label>${esc(a.name)}</label><input type="number" data-cattr="${i}" value="${a.value}" min="1" max="99" ${dis}><span class="muted small">½ ${Math.floor(a.value / 2)} · ⅕ ${Math.floor(a.value / 5)}</span></div>`).join('')}</div>`)
        + step(3, 'Idade e ocupação', `<div class="row"><div><label>Idade</label><input type="number" data-bk="age" data-num="1" value="${B.age}" min="15" max="99" ${dis}></div><div><label>Ocupação</label><input data-b="info.0.value" value="${esc((d.info[0] || {}).value || '')}" ${dis}></div><div><label>Pontos de ocupação (conforme a ocupação)</label><input type="number" data-bk="occPoints" value="${B.occPoints}" ${dis}></div></div><p class="muted small">Lista de ocupações e ajustes por idade não estão carregados: confirme no livro.</p>`)
        + step(4, 'Valores calculados', derivedHTML());
    } else if (cr.kind === 't20') {
      html = nameStep + step(2, 'Classe', `<select data-bk="cls" ${dis}>${opts(Object.keys(cr.classes), B.cls)}</select>${B.cls ? `<p class="small muted">Perícias: ${esc(cr.classSkills[B.cls])}, e 1 por ponto de Inteligência.</p>` : ''}`)
        + step(3, 'Nível', `<select data-bk="level" data-num="1" ${dis}>${cr.levels.map(n => `<option ${n == B.level ? 'selected' : ''} value="${n}">Nível ${n}</option>`).join('')}</select>`)
        + step(4, 'Atributos', `<p class="muted small">Valores diretos (modificadores). A compra de pontos não está automatizada.</p><div class="stpgrid">${d.attributes.map((a, i) => `<div class="stp"><label>${esc(a.name)}</label><input type="number" data-cattr="${i}" value="${a.value}" min="-1" max="9" ${dis}></div>`).join('')}</div>`)
        + step(5, 'Perícias treinadas', skillBoxes(RULES.T20_SKILLS.map(s => s[0]), 'trained', 99, Object.values(B.trained).filter(Boolean).length), 'Marque as treinadas (classe e as escolhidas). O bônus de treino e metade do nível entram automaticamente.')
        + step(6, 'Valores calculados', derivedHTML());
    }
    return head + warnBox() + html;
  };
  const derivedHTML = () => `<div class="derived">${(d.derived || []).map(x => `<div class="dv" title="${esc(x.n)}"><div class="muted small">${esc(x.k)}</div><div class="v">${esc(x.v)}</div></div>`).join('')}</div>`;
  const upgradeBox = () => { const B = b(); const tr = cr.skills.filter(s => (d.skills.find(k => k.name === s[0]) || {}).value >= 5);
    return `<details style="margin-top:10px"><summary>Graus de treinamento (Veterano a partir de NEX 35%, Expert a partir de 70%)</summary><div class="chk">${tr.map(s => { const u = (B.up || {})[s[0]] || 0; return `<label class="small">${esc(s[0])} <select data-up="${esc(s[0])}" ${dis}><option value="0" ${u == 0 ? 'selected' : ''}>Treinado</option><option value="1" ${u == 1 ? 'selected' : ''}>Veterano</option><option value="2" ${u == 2 ? 'selected' : ''}>Expert</option></select></label>`; }).join('') || '<span class="muted small">Treine perícias primeiro.</span>'}</div></details>`; };

  /* ---------- Perícias ---------- */
  const tabSkills = () => {
    const cat = catalogNames();
    return `<div class="card"><div class="hd2"><h3>${esc(sys.labels.skills)}</h3><button class="btn sm" data-add="skills" ${dis}>＋ Perícia personalizada</button></div>
    ${auto() ? `<p class="muted small">Valores calculados pelo assistente. Altere em Criação.</p>` : ''}
    ${d.skills.map((k, i) => { const locked = auto() && cat.includes(k.name); const lbl = cr.kind === 'ordem' && locked ? `<span class="tag">${DEGREE[Math.round(k.value / 5)] || ''}</span>` : '';
      return `<div class="li skill"><input data-b="skills.${i}.name" value="${esc(k.name)}" ${dis} ${locked ? 'readonly' : ''}><input type="number" data-b="skills.${i}.value" data-n="1" value="${k.value}" ${dis} ${locked ? 'readonly' : ''}><select data-b="skills.${i}.attr" ${dis} ${locked ? 'disabled' : ''}><option value="">— atributo —</option>${d.attributes.map(a => `<option ${a.name === k.attr ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}</select>${rollBtn('skills', i)}<span>${lbl}${cr.kind === 'cthulhu' ? `<button class="btn sm" data-improve="${i}" title="Teste de melhoria (7ª ed.)">⬆ Melhorar</button>` : ''}</span>${locked ? '<span></span>' : `<button class="btn sm ic dng" data-rm="skills.${i}" ${dis}>✕</button>`}</div>`; }).join('')}</div>`;
  };

  /* ---------- Habilidades ---------- */
  const tabPowers = () => {
    let html = '';
    if (auto() && (d.feats || []).length) html += `<div class="card"><h3>Habilidades desbloqueadas</h3><ul class="plain">${d.feats.map(f => `<li>${esc(f)}</li>`).join('')}</ul></div>`;
    if (auto() && cr.kind === 'ordem' && b().cls === 'Combatente') {
      const chosen = b().powers || [];
      html += `<div class="card" style="margin-top:12px"><div class="hd2"><h3>Poderes de combatente</h3><span class="tag">${chosen.length}/${d.slots.powerSlots || 0} escolhidos</span></div>
      <p class="muted small">Um poder novo em NEX 15%, 30% e a cada 15% depois. Em NEX 50% a Versatilidade permite trocar por outro poder (conte à mão).</p>
      ${chosen.length ? `<div class="chips">${chosen.map((n, i) => `<span class="tag ok">${esc(n)} <a href="#" data-rmpow="${i}" title="Remover">✕</a></span>`).join('')}</div>` : ''}
      <div class="list">${RULES.ORDEM_COMBATENTE_POWERS.map(p => { const r = RULES.checkReq(p, d); const has = chosen.includes(p.name); const full = chosen.length >= (d.slots.powerSlots || 0); const can = r.ok && (!has || p.repeat) && !full;
        return `<div class="pw ${has ? 'on' : ''}"><div class="row"><b style="flex:1">${esc(p.name)}</b><span class="tag">${esc(p.cat)}</span><span class="tag">${esc(p.cost)}</span><button class="btn sm ${can ? 'pri' : ''}" data-addpow="${esc(p.name)}" ${can && mine ? '' : 'disabled'}>${has && !p.repeat ? 'Escolhido' : 'Escolher'}</button></div>
        <p class="small">${esc(p.desc)}</p><p class="small ${r.ok ? 'muted' : 'err-text'}">Requisitos: ${req2text(p.req)}${r.ok ? '' : ' — faltam: ' + esc(r.missing.join(', '))}${full && r.ok && !has ? ' — sem poderes disponíveis neste NEX' : ''}</p></div>`; }).join('')}</div></div>`;
    } else if (auto() && cr.kind === 'ordem') {
      html += `<div class="card" style="margin-top:12px"><p class="muted">Poderes de ${esc(b().cls || 'classe')} ainda não estão carregados no catálogo. Registre abaixo, manualmente, os poderes do seu livro.</p></div>`;
    }
    html += `<div class="card" style="margin-top:12px"><div class="hd2"><h3>${esc(sys.labels.abilities)} (manual)</h3><button class="btn sm" data-add="abilities" ${dis}>＋ Adicionar</button></div>
      ${d.abilities.map((a, i) => `<div class="resbox"><div class="row" style="flex-wrap:nowrap"><input data-b="abilities.${i}.name" value="${esc(a.name)}" style="font-weight:600" placeholder="Nome" ${dis}><input data-b="abilities.${i}.kind" value="${esc(a.kind || '')}" placeholder="Categoria" style="width:140px" ${dis}><input data-b="abilities.${i}.cost" value="${esc(a.cost || '')}" placeholder="Custo" style="width:90px" ${dis}><button class="btn sm ic dng" data-rm="abilities.${i}" ${dis}>✕</button></div>
      <input data-b="abilities.${i}.requirements" value="${esc(a.requirements || '')}" placeholder="Requisitos" style="margin-top:6px" ${dis}><textarea data-b="abilities.${i}.desc" placeholder="Descrição / efeito" style="margin-top:6px" ${dis}>${esc(a.desc || '')}</textarea><button class="btn sm" data-rollx="${i}">🎲 Rolar dano/efeito</button></div>`).join('') || '<p class="muted small">Nada ainda.</p>'}</div>`;
    return html;
  };
  const req2text = rq => { const t = []; if (rq.attr) for (const k in rq.attr) t.push(`${k} ${rq.attr[k]}`); if (rq.nex) t.push(`NEX ${rq.nex}%`); (rq.trained || []).forEach(x => t.push('treinado em ' + x)); if (rq.trainedAny) t.push('treinado em ' + rq.trainedAny.join(' ou ')); if (rq.power) t.push('poder ' + rq.power); return t.join(', ') || 'nenhum'; };

  /* ---------- Inventário e notas ---------- */
  const tabMore = () => `<div class="card"><label>Descrição / história</label><textarea data-b="description" ${dis}>${esc(d.description)}</textarea>
    <div class="hd2" style="margin-top:14px"><h3>Informações</h3><button class="btn sm" data-add="info" ${dis}>＋ Campo</button></div>
    <div class="grid g3">${d.info.map((f, i) => `<div><div class="row" style="flex-wrap:nowrap"><input data-b="info.${i}.label" value="${esc(f.label)}" style="font-size:.8rem;color:var(--muted);padding:2px 6px" ${dis}><button class="btn sm ic dng" data-rm="info.${i}" ${dis}>✕</button></div><input data-b="info.${i}.value" value="${esc(f.value)}" ${dis}></div>`).join('')}</div></div>
    <div class="card" style="margin-top:12px"><div class="hd2"><h3>${esc(sys.labels.items)}</h3><button class="btn sm" data-add="items" ${dis}>＋ Item</button></div>
    ${d.items.map((a, i) => `<div class="li" style="grid-template-columns:1.3fr 60px 1.5fr auto"><input data-b="items.${i}.name" value="${esc(a.name)}" placeholder="Item" ${dis}><input type="number" data-b="items.${i}.qty" data-n="1" value="${a.qty ?? 1}" ${dis}><input data-b="items.${i}.desc" value="${esc(a.desc || '')}" placeholder="Notas" ${dis}><button class="btn sm ic dng" data-rm="items.${i}" ${dis}>✕</button></div>`).join('') || '<p class="muted small">Vazio.</p>'}</div>
    <div class="card" style="margin-top:12px"><h3>Anotações</h3><textarea data-b="notes" style="min-height:140px" ${dis}>${esc(d.notes)}</textarea></div>`;

  /* ---------- Render ---------- */
  const draw = () => {
    const sc = window.scrollY; app.style.setProperty('--sys', sys.color);
    const tabs = TABS.filter(t => t[0] !== 'create' || hasRules || cr.kind === 'unsupported');
    if (!tabs.find(t => t[0] === tab)) tab = 'resumo';
    app.innerHTML = `<div class="sheet-head" style="background:${sys.grad}"><div class="row">
      ${d.image ? `<img class="avatar lg" id="img" src="${d.image}">` : `<div class="avatar lg" id="img">${sys.icon}</div>`}
      <div style="flex:1;min-width:200px"><span class="tag">${sys.icon} ${esc(sys.name)}</span>${mine ? '' : ' <span class="tag warn">somente leitura</span>'}
        <input data-b="name" value="${esc(d.name)}" style="font:700 1.5rem Cinzel,serif;background:transparent;border:0;border-bottom:1px solid #fff5;color:#fff;margin-top:6px" placeholder="Nome" ${dis}></div>
      <div class="col" style="min-width:170px"><label style="color:#fffc">Rolar em</label><select id="dest"><option value="">Rolagem pessoal</option>${camps.map(c => `<option value="${c.id}" ${c.id == dest ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select>${mine && d.image ? '<button class="btn sm" id="rmimg">Remover imagem</button>' : ''}</div></div></div>
    <div class="tabs">${tabs.map(t => `<button class="${tab === t[0] ? 'on' : ''}" data-tab="${t[0]}">${t[1]}${t[0] === 'resumo' && auto() && (d.warnings || []).length ? ' <span class="tag warn">!</span>' : ''}</button>`).join('')}</div>
    <div id="tabbody">${{ resumo: tabResumo, create: tabCreate, skills: tabSkills, powers: tabPowers, more: tabMore }[tab]()}</div>`;
    window.scrollTo(0, sc);
  };
  const getRef = path => { const p = path.split('.'); let o = d; for (let i = 0; i < p.length - 1; i++) o = o[p[i]]; return [o, p[p.length - 1]]; };
  const refreshLabels = () => app.querySelectorAll('[data-ml]').forEach(e => { const [k, i] = e.dataset.ml.split('.'); if (d[k][i]) e.textContent = modLabel(ch.system, d, k, i); });
  const changed = (redraw = true) => { recalc(); autosave(); if (redraw) draw(); else refreshLabels(); };
  draw();

  app.oninput = e => { const t = e.target; if (!mine || !t.dataset.b) return; const [o, k] = getRef(t.dataset.b); o[k] = t.dataset.n ? Number(t.value) : t.value;
    if (t.dataset.b.startsWith('resources.')) { const i = t.dataset.b.split('.')[1]; const bar = app.querySelector(`[data-bar="${i}"]`); if (bar) { bar.style.width = pct(d.resources[i]) + '%'; bar.style.background = d.resources[i].color; } }
    if (t.dataset.b.startsWith('attributes.') && cr.kind !== 'cthulhu' && cr.kind !== 't20') {} 
    if (auto() && /^attributes\./.test(t.dataset.b)) { recalc(); }
    refreshLabels(); autosave(); };
  app.onchange = guard(async e => { const t = e.target; if (!mine && t.id !== 'dest') return;
    if (t.id === 'dest') { dest = t.value; sessionStorage.dest = dest; return; }
    if (t.id === 'autoT') { if (!t.checked) { if (await confirmBox('Desligar o cálculo automático? Os valores atuais ficam como estão e passam a ser editados à mão.')) { d.build.on = false; autosave(); draw(); } else t.checked = true; } return; }
    if (t.dataset.bk) { const B = b(); let v = t.value; if (t.dataset.num) v = Number(v); B[t.dataset.bk] = v; if (t.dataset.bk === 'cls') { B.track = ''; B.powers = []; B.up = B.up || {}; } if (t.dataset.bk === 'nex' && v < 10) B.track = ''; changed(); return; }
    if (t.dataset.base !== undefined) { b().base[t.dataset.base] = Number(t.value); changed(); return; }
    if (t.dataset.cattr !== undefined) { d.attributes[t.dataset.cattr].value = Number(t.value); changed(); return; }
    if (t.dataset.pick) { const B = b(), n = t.dataset.pick; if (cr.kind === 't20') { B.trained[n] = t.checked; } else { B.picks = (B.picks || []).filter(x => x !== n); if (t.checked) B.picks.push(n); } changed(); return; }
    if (t.dataset.extra) { const B = b(); B.extra = (B.extra || []).filter(x => x !== t.dataset.extra); if (t.checked) B.extra.push(t.dataset.extra); changed(); return; }
    if (t.dataset.up) { b().up = b().up || {}; b().up[t.dataset.up] = Number(t.value); changed(); return; }
    if (e.target.tagName === 'SELECT' && t.dataset.b) { app.oninput(e); }
  });
  app.onclick = guard(async e => {
    const t = e.target.closest('button,img,.avatar,a[data-rmpow]'); if (!t) return;
    if (t.dataset.tab) { tab = t.dataset.tab; sessionStorage.stab = tab; draw(); return; }
    if (t.id === 'act') { if (await confirmBox('Ativar o assistente? A lista de perícias será substituída pela lista oficial do sistema.')) { RULES.activate(cr, d); recalc(); autosave(); tab = 'create'; draw(); } return; }
    if (t.id === 'img' && mine) { d.image = await pickImage(320); draw(); autosave(); return; }
    if (t.id === 'rmimg') { d.image = ''; draw(); autosave(); return; }
    if (t.id === 'cocroll') { const r = RULES.cocRollChars(Math.random); d.attributes.forEach(a => { if (r[a.name] !== undefined) a.value = r[a.name]; }); changed(); toast('Características roladas — ajuste se a sua mesa permitir.'); return; }
    if (t.dataset.stp) { const [k, name, dv, mn, mx] = t.dataset.stp.split('|'); const B = b(); B[k] = B[k] || {}; const cur = Number(B[k][name] ?? (k === 'base' ? 0 : 0)); const nv = Math.max(Number(mn), Math.min(Number(mx), cur + Number(dv))); B[k][name] = nv; changed(); return; }
    if (t.dataset.addpow) { b().powers = b().powers || []; b().powers.push(t.dataset.addpow); changed(); return; }
    if (t.dataset.rmpow !== undefined) { e.preventDefault(); b().powers.splice(Number(t.dataset.rmpow), 1); changed(); return; }
    if (t.dataset.improve) { const s = d.skills[t.dataset.improve]; const r = await doRoll({ dice: [{ n: 1, faces: 100 }], modifier: 0, label: 'Melhoria: ' + s.name, character_id: ch.id, campaign_id: null }); const v = r.dice[0].values[0];
      if (v > s.value || v > 95) { const g = 1 + Math.floor(Math.random() * 10); s.value = Math.min(99, Number(s.value) + g); toast(`${s.name}: rolou ${v} (> ${s.value - g}) → +${g}, agora ${s.value}.`); changed(); } else toast(`${s.name}: rolou ${v}; não melhorou.`); return; }
    if (t.dataset.add) { const k = t.dataset.add; const tpl = { info: { label: 'Novo campo', value: '' }, attributes: { name: 'Novo atributo', value: sys.attrDefault }, skills: { name: 'Nova perícia', value: 0, attr: '' }, resources: { name: 'Novo recurso', cur: 10, max: 10, color: '#3fb27f' }, abilities: { name: '', kind: '', cost: '', requirements: '', desc: '' }, items: { name: '', qty: 1, desc: '' } }[k]; d[k].push({ ...tpl }); draw(); autosave(); return; }
    if (t.dataset.rm) { const [o, k] = getRef(t.dataset.rm); o.splice(Number(k), 1); draw(); autosave(); return; }
    if (t.dataset.rdelta) { const r = d.resources[t.dataset.rdelta]; r.cur = Number(r.cur) + Number(t.dataset.dv); if (r.max > 0 && r.cur > r.max && t.dataset.dv > 0) r.cur = r.max; r.cur = Math.max(r.cur, -999);
      const box = t.closest('.resbox'); box.querySelector('[data-b$=".cur"]').value = r.cur; const bar = box.querySelector('[data-bar]'); bar.style.width = pct(r) + '%'; autosave(); return; }
    if (t.dataset.roll) { const [k, i] = t.dataset.roll.split('.'); const req = sheetRoll(ch.system, d, k, i); await doRoll({ ...req, character_id: ch.id, campaign_id: dest || null }); return; }
    if (t.dataset.rollx) { const a = d.abilities[t.dataset.rollx]; const ex = prompt('Expressão de dados (ex.: 2d6+3):', '1d20'); if (!ex) return; await doRoll({ ...parseExpr(ex), label: a.name || 'Efeito', character_id: ch.id, campaign_id: dest || null }); }
  });
}, true);
