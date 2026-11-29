'use strict';
/* ===== Ficha: resumo + assistente, edição livre/destravada e valores protegidos no backend ===== */
const TABS = [['resumo', 'Resumo'], ['create', 'Criação'], ['skills', 'Perícias'], ['powers', 'Habilidades'], ['more', 'Inventário'], ['log', 'Histórico']];
const ORDEM_ATTRS = ['Agilidade', 'Força', 'Intelecto', 'Presença', 'Vigor'];
const DND_ATTRS = ['Força', 'Destreza', 'Constituição', 'Inteligência', 'Sabedoria', 'Carisma'];
const DEGREE = ['Destreinado', 'Treinado', 'Veterano', 'Expert'];
const sheetResource = async (id, name, delta, reason) => api('POST', `characters/${id}/resource`, { name, delta, reason });
const oldStopsheet = typeof stopSheet === 'function' ? stopSheet : () => {};
route(/^\/sheet\/(\d+)$/, async (app, id) => {
  const ch = await api('GET', 'characters/' + id); const sys = S.sys[ch.system]; const cr = sys.creation || { kind: 'unsupported' };
  const mine = !!ch.can_edit, master = !!ch.is_master, locked = !!ch.locked, fieldsEditable = mine && (!locked || master);
  const d = ch.data; ['info', 'attributes', 'skills', 'resources', 'abilities', 'items'].forEach(k => d[k] = d[k] || []);
  const camps = (await api('GET', 'campaigns')).filter(c => c.system === ch.system && (c.is_master || c.my_status === 'active'));
  let dest = sessionStorage.dest && camps.find(c => c.id == sessionStorage.dest) ? sessionStorage.dest : '';
  let tab = sessionStorage.stab || 'resumo';
  const hasRules = window.RULES && RULES.hasRules(cr.kind);
  const auto = () => !!(d.build && d.build.on);
  const recalc = () => { if (auto()) RULES.apply(cr, d); };
  recalc();
  const status = document.createElement('div'); status.className = 'sticky-save saved'; status.textContent = locked ? '🔒 Ficha protegida' : '✔ Salvo'; document.body.append(status);
  SH = { dirty: false, flush: null, cleanup: () => status.remove() };
  let saving = false;
  const save = async () => { if (!fieldsEditable || !SH || saving) return; saving = true; SH.dirty = false; status.className = 'sticky-save saving'; status.textContent = '⏳ Salvando…';
    try { const r = await api('PUT', 'characters/' + id, { name: d.name, data: d }); if (r.data) Object.assign(d, r.data); status.className = 'sticky-save saved'; status.textContent = '✔ Salvo automaticamente'; }
    catch (e) { status.className = 'sticky-save'; status.textContent = '⚠ ' + e.message; toast(e.message, true); } finally { saving = false; } };
  SH.flush = save; const deb = debounce(save, 650);
  const autosave = () => { if (!fieldsEditable) return; SH.dirty = true; status.className = 'sticky-save saving'; status.textContent = '… salvando'; deb(); };
  window.addEventListener('beforeunload', SH.beforeunload = () => { if (SH && SH.dirty) save(); });
  const pct = r => r.max > 0 ? Math.max(0, Math.min(100, r.cur / r.max * 100)) : 0;
  const b = () => d.build || {};
  const catalogNames = () => cr.kind === 'ordem' ? cr.skills.map(s => s[0]) : cr.kind === 'dnd' ? RULES.DND_SKILLS.map(s => s[0]) : cr.kind === 't20' ? RULES.T20_SKILLS.map(s => s[0]) : [];
  const rollBtn = (kind, i) => `<button class="btn sm pri" data-roll="${kind}.${i}"><span data-ml="${kind}.${i}">${esc(modLabel(ch.system, d, kind, i))}</span> 🎲</button>`;
  const perm = fieldsEditable ? '' : 'disabled';
  const autoNames = { ordem: ['Pontos de Vida', 'Pontos de Esforço', 'Sanidade'], dnd: ['Pontos de Vida'], cthulhu: ['Pontos de Vida', 'Pontos de Magia', 'Sanidade'], t20: ['Pontos de Vida', 'Pontos de Mana'] }[cr.kind] || [];
  const warnBox = () => (auto() && (d.warnings || []).length) ? `<div class="warnbox"><b>Atenção</b><ul>${d.warnings.map(w => `<li>${esc(w)}</li>`).join('')}</ul></div>` : '';
  const isMasterCampaign = !!ch.in_campaign && master;
  const header = () => `<div class="sheet-head" style="background:${sys.grad}"><div class="row">
    ${d.image ? `<img class="avatar lg" id="img" src="${d.image}" ${fieldsEditable ? '' : 'style="cursor:default"'}>` : `<div class="avatar lg" id="img">${sys.icon}</div>`}
    <div style="flex:1;min-width:200px"><span class="tag">${sys.icon} ${esc(sys.name)}</span>${locked ? ' <span class="tag warn">🔒 Travada</span>' : ''}<h1 style="margin:6px 0 0;color:#fff"><input data-b="name" value="${esc(d.name)}" ${perm} ${locked && !master ? 'readonly' : ''} style="font:700 1.45rem Cinzel,serif;background:transparent;border:0;border-bottom:1px solid #fff5;color:#fff" placeholder="Nome"></h1>
    <div class="row" style="margin-top:7px"><a class="btn sm pri" href="#/sheet/${id}/abilities">✨ Magias, rituais e habilidades</a>${fieldsEditable ? `<button class="btn sm" id="lock" title="${locked ? 'Destravar a ficha' : 'Proteger nome, atributos e recursos durante a sessão'}">${locked ? '🔓 Destravar' : '🔒 Travar ficha'}</button>` : ''}<a class="btn sm" href="#/library?sys=${ch.system}">📚 Biblioteca</a></div></div>
    <div class="col" style="min-width:170px"><label style="color:#fffc">Rolar em</label><select id="dest"><option value="">Rolagem pessoal</option>${camps.map(c => `<option value="${c.id}" ${c.id == dest ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select>${d.image && fieldsEditable ? '<button class="btn sm" id="rmimg">Remover imagem</button>' : ''}</div></div></div>`;

  const derivedHTML = () => `<div class="derived">${(d.derived || []).map(x => `<div class="dv" title="${esc(x.n)}"><div class="muted small">${esc(x.k)}</div><div class="v">${esc(x.v)}</div><div class="small muted">${esc(x.n)}</div></div>`).join('')}</div>`;
  const resourceHTML = (r, i) => `<div class="resbox"><div class="row" style="flex-wrap:nowrap"><b style="flex:1">${esc(r.name)}</b>${fieldsEditable && !autoNames.includes(r.name) ? `<input data-b="resources.${i}.name" value="${esc(r.name)}" style="max-width:140px">` : ''}<span class="tag">${r.cur}/${r.max}</span>${fieldsEditable && !autoNames.includes(r.name) ? `<button class="btn sm ic dng" data-rm="resources.${i}">✕</button>` : ''}</div>
    <div class="rv" style="margin:8px 0"><button class="btn" data-rdelta="${i}" data-dv="-5" ${!mine || ch.locked && !master ? 'disabled' : ''}>−5</button><button class="btn" data-rdelta="${i}" data-dv="-1" ${!mine || ch.locked && !master ? 'disabled' : ''}>−</button><div class="resource-num">${r.cur}</div><span>/ ${r.max}</span><button class="btn" data-rdelta="${i}" data-dv="1" ${!mine || ch.locked && !master ? 'disabled' : ''}>＋</button><button class="btn" data-rdelta="${i}" data-dv="5" ${!mine || ch.locked && !master ? 'disabled' : ''}>+5</button>${master ? `<button class="btn sm" data-rset="${i}">Definir</button>` : ''}</div><div class="bar"><i style="width:${pct(r)}%;background:${r.color}"></i></div></div>`;
  const summary = () => `${auto() ? derivedHTML() : ''}${warnBox()}
    <div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(300px,1fr));margin-top:14px">
    <div class="card"><div class="hd2"><h3>Recursos</h3>${fieldsEditable ? '<button class="btn sm" data-add="resources">＋ Recurso</button>' : ''}</div>
      ${ch.locked && !master ? '<p class="hint">PV, sanidade e demais recursos são controlados por botões e registrados no histórico.</p>' : ''}${d.resources.map(resourceHTML).join('') || '<p class="muted small">Sem recursos.</p>'}</div>
    <div class="card"><div class="hd2"><h3>${esc(sys.labels.attributes)}</h3>${fieldsEditable && !autoNames.length ? '<button class="btn sm" data-add="attributes">＋ Atributo</button>' : ''}</div>
      <div class="attrgrid">${d.attributes.map((a, i) => `<div class="attrbox">${fieldsEditable && !auto() ? `<button class="btn sm ic dng x" data-rm="attributes.${i}">✕</button>` : ''}<input class="nm" data-b="attributes.${i}.name" value="${esc(a.name)}" ${perm} ${auto() ? 'readonly' : ''}><input class="val" type="number" data-b="attributes.${i}.value" data-n="1" value="${a.value}" ${perm} ${auto() && cr.kind !== 'cthulhu' && cr.kind !== 't20' ? 'readonly' : ''}>${rollBtn('attributes', i)}</div>`).join('')}</div></div></div>
    <div class="card sec"><div class="hd2"><h3>Perícias principais</h3><button class="btn sm" data-tab="skills">Ver todas</button></div><div class="row">${d.skills.slice(0, 8).map((k, i) => { const ix = d.skills.indexOf(k); return `<div class="skillmini"><b>${esc(k.name)}</b> <span class="muted">${esc(modLabel(ch.system, d, 'skills', ix))}</span>${rollBtn('skills', ix)}</div>`; }).join('')}</div></div>`;
  const step = (n, title, body, hint) => `<div class="step"><div class="stepn">${n}</div><div class="stepb"><h3>${title}</h3>${hint ? `<p class="muted small">${hint}</p>` : ''}${body}</div></div>`;
  const opts = (list, cur, ph) => `<option value="">${ph || '— escolha —'}</option>` + list.map(x => `<option ${x === cur ? 'selected' : ''}>${esc(x)}</option>`).join('');
  const stepper = (attrKey, name, val, min, max) => `<div class="stp"><label>${esc(name)}</label><div class="row" style="flex-wrap:nowrap"><button class="btn sm ic" data-stp="${attrKey}|${esc(name)}|-1|${min}|${max}" ${perm}>−</button><b style="min-width:32px;text-align:center">${val}</b><button class="btn sm ic" data-stp="${attrKey}|${esc(name)}|1|${min}|${max}" ${perm}>＋</button></div></div>`;
  const skillBoxes = (names, limit, used) => `<p class="small ${used > limit ? 'err-text' : 'muted'}"><b>${used}/${limit}</b> escolhidas</p><div class="chk">${names.map(n => `<label class="switch"><input type="checkbox" data-pick="${esc(n)}" ${(b().picks || []).includes(n) ? 'checked' : ''} ${perm}> ${esc(n)}</label>`).join('')}</div>`;
  const upgradeBox = () => { const B = b(); const tr = cr.skills.filter(s => (d.skills.find(k => k.name === s[0]) || {}).value >= 5); return `<details style="margin-top:10px"><summary>Graus de treinamento (Veterano a partir de NEX 35%, Expert a partir de 70%)</summary><div class="chk">${tr.map(s => { const u = (B.up || {})[s[0]] || 0; return `<label class="small">${esc(s[0])} <select data-up="${esc(s[0])}" ${perm}><option value="0" ${u == 0 ? 'selected' : ''}>Treinado</option><option value="1" ${u == 1 ? 'selected' : ''}>Veterano</option><option value="2" ${u == 2 ? 'selected' : ''}>Expert</option></select></label>`; }).join('')}</div></details>`; };
  const createTab = () => {
    if (!fieldsEditable) return `<div class="card"><h3>Ficha protegida</h3><p>O mestre travou a ficha durante a sessão. Nome, atributos, progressão e recursos calculados não podem ser editados. Fale com o mestre para desbloquear ou pedir uma alteração.</p>${auto() ? derivedHTML() : ''}</div>`;
    if (cr.kind === 'unsupported') return `<div class="card"><h3>Criação manual</h3><p>${esc(cr.note || 'Este sistema não tem cálculos automáticos configurados.')}</p></div>`;
    if (!auto()) return `<div class="card"><h3>Assistente de criação</h3><p>Ative para calcular valores de ${esc(sys.name)} (${esc(cr.version)}). O limite de criação é validado também no servidor ao travar a ficha.</p><button class="btn pri" id="act">Ativar assistente</button></div>`;
    const B = b(); let html = step(1, 'Nome do personagem', `<input data-b="name" value="${esc(d.name)}" placeholder="Nome">`);
    if (cr.kind === 'ordem') {
      const cl = cr.classes[B.cls], origin = cr.origins.find(x => x[0] === B.origin);
      html += step(2, 'Classe', `<select data-bk="cls">${opts(Object.keys(cr.classes), B.cls)}</select>${cl ? `<p class="small muted">PV ${cl.hp[0]} + Vigor (+${cl.hp[1]} + Vigor/NEX) · PE ${cl.pe[0]} + Presença (+${cl.pe[1]} + Presença/NEX) · SAN ${cl.san[0]} (+${cl.san[1]}/NEX)</p>` : ''}${B.cls === 'Combatente' ? `<div class="row"><div><label>Luta ou Pontaria</label><select data-bk="c1">${opts(['Luta','Pontaria'],B.c1)}</select></div><div><label>Fortitude ou Reflexos</label><select data-bk="c2">${opts(['Fortitude','Reflexos'],B.c2)}</select></div></div>` : ''}`)
        + step(3, 'Origem', `<select data-bk="origin">${opts(cr.origins.map(x=>x[0]),B.origin)}</select>${origin ? `<p class="small muted">Perícias: ${origin[1].length?origin[1].join(' e '):'2 à escolha do mestre'} · Poder: <b>${esc(origin[2])}</b> (efeito completo: livro)</p>`:''}`)
        + step(4, 'Progressão (NEX)', `<div class="row"><select data-bk="nex" data-num="1">${cr.nex.map(n=>`<option value="${n}" ${n==B.nex?'selected':''}>NEX ${n}%</option>`).join('')}</select>${B.nex>=10&&cl?`<select data-bk="track">${opts(cl.tracks,B.track,'Trilha…')}</select>`:'<span class="muted small">Trilha a partir de NEX 10%</span>'}</div>`)
        + step(5, 'Atributos', `<p class="small ${d.slots.attrBudget<0?'err-text':'muted'}">Pontos restantes: <b>${d.slots.attrBudget}</b> (4; máximo inicial 3; reduzir um a −1 devolve 1)</p><div class="stpgrid">${ORDEM_ATTRS.map(n=>stepper('base',n,B.base[n],-1,3)).join('')}</div>${d.slots.incAvail>0?`<p class="small muted">Aumentos NEX: ${d.slots.incAvail} restantes (máximo 5)</p><div class="stpgrid">${ORDEM_ATTRS.map(n=>stepper('inc',n,(B.inc||{})[n]||0,0,4)).join('')}</div>`:''}`)
        + step(6, 'Perícias', skillBoxes(cr.skills.map(s=>s[0]),d.slots.skillSlots||0,d.slots.skillUsed||0)+((B.nex>=35)?upgradeBox():''), 'Perícias de classe/origem já são marcadas. Veja as escolhas e requisitos no livro.');
    } else if (cr.kind === 'dnd') {
      html += step(2,'Classe',`<select data-bk="cls">${opts(Object.keys(cr.classes),B.cls)}</select>`)
        + step(3,'Raça',`<select data-bk="race">${opts(['Anão','Elfo','Halfling','Humano','Draconato','Gnomo','Meio-Elfo','Meio-Orc','Tiefling'],B.race)}</select><p class="hint">Sub-raças, idiomas e traços raciais não carregados: confira no livro.</p>`)
        + step(4,'Nível',`<select data-bk="level" data-num="1">${cr.levels.map(n=>`<option value="${n}" ${n==B.level?'selected':''}>Nível ${n}</option>`).join('')}</select>`)
        + step(5,'Atributos',`<select data-bk="method"><option value="pointbuy" ${B.method==='pointbuy'?'selected':''}>Compra de pontos (27)</option><option value="array" ${B.method==='array'?'selected':''}>Conjunto padrão</option><option value="free" ${B.method==='free'?'selected':''}>Livre</option></select><p class="small muted">Pontos restantes: ${d.slots.pbLeft ?? '—'} · final: ${d.attributes.map(a=>a.name.slice(0,3)+' '+a.value).join(' · ')}</p><div class="stpgrid">${DND_ATTRS.map(n=>B.method==='free'||B.method==='array'?`<div class="stp"><label>${n}</label><input type="number" data-base="${n}" value="${B.base[n]}"></div>`:stepper('base',n,B.base[n],8,15)).join('')}</div>`)
        + step(6,'Perícias',skillBoxes(RULES.DND_SKILLS.map(s=>s[0]),d.slots.skillSlots||0,d.slots.skillUsed||0),'Classe + antecedente. Confira as opções válidas por classe no livro.');
    } else if (cr.kind === 'cthulhu') {
      html += step(2,'Características',`<p class="hint">FOR, CON, DES, APA e POD: 3d6×5. TAM, INT e EDU: (2d6+6)×5.</p><button class="btn" id="cocroll">🎲 Rolar características</button><div class="stpgrid">${d.attributes.map((a,i)=>`<div class="stp"><label>${esc(a.name)}</label><input type="number" data-cattr="${i}" value="${a.value}"><span class="hint">½ ${Math.floor(a.value/2)} · ⅕ ${Math.floor(a.value/5)}</span></div>`).join('')}</div>`)
        + step(3,'Idade e ocupação',`<div class="row"><div><label>Idade</label><input type="number" data-bk="age" data-num="1" value="${B.age}"></div><div><label>Ocupação</label><input data-b="info.0.value" value="${esc((d.info[0]||{}).value||'')}"></div><div><label>Pontos de ocupação</label><input type="number" data-bk="occPoints" value="${B.occPoints}"></div></div><p class="hint">A lista de ocupações e ajustes de idade não está carregada: confira no livro.</p>`)
        + step(4,'Valores derivados',derivedHTML());
    } else if (cr.kind === 't20') {
      html += step(2,'Classe',`<select data-bk="cls">${opts(Object.keys(cr.classes),B.cls)}</select><p class="hint">Raças, origens e poderes não carregados. Confira no livro.</p>`)
        + step(3,'Nível',`<select data-bk="level" data-num="1">${cr.levels.map(n=>`<option value="${n}" ${n==B.level?'selected':''}>Nível ${n}</option>`).join('')}</select>`)
        + step(4,'Atributos',`<p class="hint">Valores diretos (modificadores). Compra de pontos não automatizada.</p><div class="stpgrid">${d.attributes.map((a,i)=>`<div class="stp"><label>${esc(a.name)}</label><input type="number" data-cattr="${i}" value="${a.value}"></div>`).join('')}</div>`)
        + step(5,'Perícias treinadas',`<div class="chk">${RULES.T20_SKILLS.map(s=>`<label class="switch"><input type="checkbox" data-ttrained="${esc(s[0])}" ${(B.trained||{})[s[0]]?'checked':''}> ${esc(s[0])}</label>`).join('')}</div>`)
        + step(6,'Valores derivados',derivedHTML());
    }
    return `<div class="card" style="margin-bottom:12px"><span class="tag">${esc(cr.version)}</span><p class="hint">${esc(cr.note)}</p></div>${warnBox()}${html}`;
  };
  const skillPage = () => `<div class="card"><div class="hd2"><h3>${esc(sys.labels.skills)}</h3>${fieldsEditable?'<button class="btn sm" data-add="skills">＋ Perícia</button>':''}</div>${auto()?'<p class="hint">Lista calculada pelo assistente. Para alterar treino, use a aba Criação.</p>':''}
    ${d.skills.map((k,i)=>{const official=auto()&&catalogNames().includes(k.name);return `<div class="li skill"><input data-b="skills.${i}.name" value="${esc(k.name)}" ${perm} ${official?'readonly':''}><input type="number" data-b="skills.${i}.value" data-n="1" value="${k.value}" ${perm} ${official?'readonly':''}><select data-b="skills.${i}.attr" ${perm} ${official?'disabled':''}><option value="">— atributo —</option>${d.attributes.map(a=>`<option ${a.name===k.attr?'selected':''}>${esc(a.name)}</option>`).join('')}</select>${rollBtn('skills',i)}${ch.system==='cthulhu'?`<button class="btn sm" data-improve="${i}" ${fieldsEditable?'':'disabled'}>⬆ Melhorar</button>`:''}${official?'':'<button class="btn sm ic dng" data-rm="skills.'+i+'" '+perm+'>✕</button>'}</div>`}).join('')}</div>`;
  const powersPage = () => `<div class="card"><div class="row"><h3 style="flex:1">Habilidades e poderes</h3><a class="btn sm pri" href="#/sheet/${id}/abilities">Abrir biblioteca de habilidades →</a></div>${(d.abilities||[]).slice(0,6).map(a=>`<div class="ab-card"><b>${esc(a.name)}</b><div class="muted small">${esc(a.kind||'')}</div><p>${esc(a.desc||'')}</p></div>`).join('')||'<p class="muted">Consulte a biblioteca para cadastrar magias, rituais e habilidades.</p>'}</div>`;
  const morePage = () => `<div class="card"><label>Descrição e história</label><textarea data-b="description" ${perm}>${esc(d.description)}</textarea><div class="hd2" style="margin-top:14px"><h3>Informações</h3>${fieldsEditable?'<button class="btn sm" data-add="info">＋ Campo</button>':''}</div><div class="grid g3">${d.info.map((f,i)=>`<div><div class="row"><input data-b="info.${i}.label" value="${esc(f.label)}" ${perm}><button class="btn sm ic dng" data-rm="info.${i}" ${perm}>✕</button></div><input data-b="info.${i}.value" value="${esc(f.value)}" ${perm}></div>`).join('')}</div></div>
  <div class="card" style="margin-top:12px"><div class="hd2"><h3>${esc(sys.labels.items)}</h3>${fieldsEditable?'<button class="btn sm" data-add="items">＋ Item</button>':''}</div>${d.items.map((a,i)=>`<div class="resbox"><div class="row"><input data-b="items.${i}.name" value="${esc(a.name)}" placeholder="Arma ou item" ${perm}><input type="number" data-b="items.${i}.qty" data-n="1" value="${a.qty??1}" style="width:72px" ${perm}>${fieldsEditable?`<button class="btn sm ic dng" data-rm="items.${i}">✕</button>`:''}</div><div class="row"><input data-b="items.${i}.desc" value="${esc(a.desc||'')}" placeholder="Descrição" ${perm}><input data-b="items.${i}.attack" value="${esc(a.attack||'')}" placeholder="Dado de ataque (ex. 1d20+3)" ${perm}><button class="btn sm" data-itemroll="attack.${i}" ${a.attack?'':'disabled'}>🎲 Atacar</button></div><div class="row"><input data-b="items.${i}.damage" value="${esc(a.damage||'')}" placeholder="Dano (ex. 1d8+2)" ${perm}><button class="btn sm" data-itemroll="damage.${i}" ${a.damage?'':'disabled'}>💥 Dano</button></div></div>`).join('')||'<p class="muted">Vazio.</p>'}</div>
  <div class="card" style="margin-top:12px"><h3>Anotações</h3><textarea data-b="notes" style="min-height:130px" ${perm}>${esc(d.notes)}</textarea></div>`;
  const logPage = async () => { const arr = await api('GET', `characters/${id}/log`); return `<div class="card"><div class="row"><h3 style="flex:1">Histórico da ficha</h3><span class="tag">${arr.length} registros</span></div>${arr.map(x=>`<div class="logrow"><span class="t">${fmt(x.created)}</span><span class="k-${esc(x.kind)}"><b>${esc(x.actor)}</b> — ${esc(x.text)}</span></div>`).join('')||'<p class="muted">Sem alterações registradas.</p>'}</div>`; };
  const draw = async () => {
    const sc=window.scrollY; app.style.setProperty('--sys',sys.color); const tabs=TABS.filter(t=>t[0]!=='create'||hasRules||cr.kind==='unsupported');
    if(!tabs.some(t=>t[0]===tab))tab='resumo';
    const body=tab==='resumo'?summary():tab==='create'?createTab():tab==='skills'?skillPage():tab==='powers'?powersPage():tab==='more'?morePage():await logPage();
    app.innerHTML=header()+`<div class="lockbar ${locked?'':'free'}">${locked?'🔒 <b>Proteção ativa:</b>':'⚠ <b>Ficha destravada:</b>'} ${locked?'Valores críticos só mudam com ações permitidas.':'Edição livre. Trave antes de jogar para proteger os valores.'}${ch.in_campaign&&locked?' · Alterações importantes ficam com o mestre.':''}</div>
    <div class="tabs">${tabs.map(t=>`<button class="${tab===t[0]?'on':''}" data-tab="${t[0]}">${t[1]}${t[0]==='log'?' 🕒':''}</button>`).join('')}</div><div id="tabbody">${body}</div>`;
    window.scrollTo(0,sc);
  };
  const getRef=path=>{const p=path.split('.');let o=d;for(let i=0;i<p.length-1;i++)o=o[p[i]];return[o,p[p.length-1]];};
  const refresh=()=>app.querySelectorAll('[data-ml]').forEach(e=>{const[k,i]=e.dataset.ml.split('.');if(d[k][i])e.textContent=modLabel(ch.system,d,k,i);});
  await draw();
  app.oninput=e=>{const t=e.target;if(!fieldsEditable||!t.dataset.b)return;const[o,k]=getRef(t.dataset.b);o[k]=t.dataset.n?Number(t.value):t.value;recalc();refresh();autosave();};
  app.onchange=guard(async e=>{const t=e.target;if(t.id==='dest'){dest=t.value;sessionStorage.dest=dest;return;}if(!fieldsEditable)return;
    if(t.dataset.bk){const B=b();B[t.dataset.bk]=t.dataset.num?Number(t.value):t.value;if(t.dataset.bk==='cls'){B.track='';B.powers=[];}if(t.dataset.bk==='nex'&&Number(t.value)<10)B.track='';recalc();autosave();await draw();return;}
    if(t.dataset.base!==undefined){b().base[t.dataset.base]=Number(t.value);recalc();autosave();await draw();return;}
    if(t.dataset.cattr!==undefined){d.attributes[t.dataset.cattr].value=Number(t.value);recalc();autosave();await draw();return;}
    if(t.dataset.pick){b().picks=(b().picks||[]).filter(x=>x!==t.dataset.pick);if(t.checked)b().picks.push(t.dataset.pick);recalc();autosave();await draw();return;}
    if(t.dataset.ttrained){b().trained=b().trained||{};b().trained[t.dataset.ttrained]=t.checked;recalc();autosave();await draw();return;}
    if(t.dataset.extra){b().extra=(b().extra||[]).filter(x=>x!==t.dataset.extra);if(t.checked)b().extra.push(t.dataset.extra);recalc();autosave();await draw();return;}
    if(t.dataset.up){b().up=b().up||{};b().up[t.dataset.up]=Number(t.value);recalc();autosave();await draw();return;}
    if(t.id==='autoT'&&!t.checked){if(await confirmBox('Desligar o cálculo automático?')){d.build.on=false;autosave();await draw();}return;}
  });
  app.onclick=guard(async e=>{const t=e.target.closest('button,img,.avatar');if(!t)return;
    if(t.dataset.tab){tab=t.dataset.tab;sessionStorage.stab=tab;await draw();return;}
    if(t.id==='lock'){
      const want=!ch.locked;if(want){recalc();const r=await api('POST',`characters/${id}/lock`,{locked:true});ch.locked=r.locked;ch.data=r.data;Object.assign(d,r.data);toast('Ficha travada. Valores calculados e protegidos.');}
      else {if(ch.in_campaign&&!master){toast('Só o mestre pode destravar uma ficha em campanha.',true);return;}const yes=await confirmBox('Destravar permite alterar nome, atributos e recursos diretamente. Continuar?');if(!yes)return;const r=await api('POST',`characters/${id}/lock`,{locked:false});ch.locked=r.locked;toast('Ficha destravada.');}await draw();return;}
    if(t.id==='act'){if(await confirmBox('Ativar o assistente? Perícias serão substituídas pela lista oficial.')){RULES.activate(cr,d);recalc();autosave();tab='create';await draw();}return;}
    if(t.id==='img'&&fieldsEditable){d.image=await pickImage(320);await draw();autosave();return;}if(t.id==='rmimg'){d.image='';await draw();autosave();return;}
    if(t.id==='cocroll'){const r=RULES.cocRollChars(Math.random);d.attributes.forEach(a=>{if(r[a.name]!==undefined)a.value=r[a.name];});recalc();autosave();await draw();toast('Características roladas.');return;}
    if(t.dataset.stp){const[k,name,dv,mn,mx]=t.dataset.stp.split('|');b()[k]=b()[k]||{};let cur=Number(b()[k][name]??0);b()[k][name]=Math.max(Number(mn),Math.min(Number(mx),cur+Number(dv)));recalc();autosave();await draw();return;}
    if(t.dataset.add){if(!fieldsEditable)return;const k=t.dataset.add;const tpl={info:{label:'Novo campo',value:''},attributes:{name:'Novo atributo',value:sys.attrDefault},skills:{name:'Nova perícia',value:0,attr:''},resources:{name:'Novo recurso',cur:10,max:10,color:'#3fb27f'},abilities:{name:'',kind:'',desc:''},items:{name:'',qty:1,desc:'',attack:'',damage:''}}[k];d[k].push({...tpl});await draw();autosave();return;}
    if(t.dataset.rm){if(!fieldsEditable)return;const[o,k]=getRef(t.dataset.rm);o.splice(Number(k),1);recalc();await draw();autosave();return;}
    if(t.dataset.rdelta){const r=d.resources[t.dataset.rdelta];const ans=await sheetResource(id,r.name,Number(t.dataset.dv));r.cur=ans.resource.cur;d.resources=ans.resources;await draw();return;}
    if(t.dataset.rset!==undefined){if(!master)return;const r=d.resources[Number(t.dataset.rset)];const v=prompt(`Definir ${r.name} (0–${r.max}):`,String(r.cur));if(v===null)return;const ans=await api('POST',`characters/${id}/resource`,{name:r.name,set:Number(v),reason:'Definido pelo mestre'});r.cur=ans.resource.cur;toast(`${r.name}: ${r.cur}/${r.max}`);await draw();return;}
    if(t.dataset.roll){const[k,i]=t.dataset.roll.split('.');const req=sheetRoll(ch.system,d,k,Number(i));await doRoll({...req,character_id:id,campaign_id:dest||null});return;}
    if(t.dataset.improve){if(!fieldsEditable)return;const sk=d.skills[Number(t.dataset.improve)], before=Number(sk.value);const rr=await api('POST','rolls',{dice:[{n:1,faces:100}],modifier:0,label:'Melhoria: '+sk.name,character_id:id});await animateRoll(rr);if(rr.dice[0].values[0]>before){const inc=1+Math.floor(Math.random()*10);sk.value=Math.min(99,before+inc);await save();toast(`${sk.name}: ${before} → ${sk.value}`);}else toast(`${sk.name}: não melhorou.`);await draw();return;}
    if(t.dataset.itemroll){const[k,i]=t.dataset.itemroll.split('.');const it=d.items[Number(i)];const f=it[k];if(!f)return;const req=parseExpr(f);const rr=await api('POST','rolls',{...req,label:`${k==='attack'?'Ataque':'Dano'}: ${it.name}`,character_id:id,campaign_id:dest||null});await animateRoll(rr);
      if(k==='damage'){usedRollPrompt(rr,id,master,locked); }return;}
  });
  async function usedRollPrompt(rr,cid,isMaster,isLocked){
    const msg=isLocked&&!isMaster?'Ficha protegida: o mestre precisa aplicar este resultado como dano.':'Aplicar este resultado como dano ao recurso Pontos de Vida?';
    if(isLocked&&!isMaster){toast(msg);return;}
    if(await confirmBox(msg)){const out=await api('POST',`characters/${cid}/resource`,{name:'Pontos de Vida',roll_id:rr.id,sign:-1,reason:rr.label});d.resources=out.resources;await draw();}
  }
});
