'use strict';
/* ===== Mesa Infinita — SPA ===== */
const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const S = { me: null, systems: [], sys: {}, live: null };
const DICE = [4, 6, 8, 10, 12, 20, 100];
const MAXC = 20;

async function api(method, url, body) {
  const r = await fetch('/api/' + url, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error(j.error || 'Erro'); e.status = r.status; throw e; }
  return j;
}
const toast = (m, err) => { const d = document.createElement('div'); d.className = 'toast' + (err ? ' err' : ''); d.textContent = m; $('#toasts').append(d); setTimeout(() => d.remove(), 4200); };
const guard = fn => async (...a) => { try { return await fn(...a); } catch (e) { toast(e.message, true); } };
const fmt = iso => new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
function applyTheme() {
  const t = (S.me?.settings?.theme) || localStorage.theme || 'dark';
  document.documentElement.dataset.theme = t; localStorage.theme = t;
  document.body.classList.toggle('reduce', !!S.me?.settings?.reduce_motion);
}
function modal(html, wide) {
  const bg = document.createElement('div'); bg.className = 'modal-bg';
  bg.innerHTML = `<div class="modal ${wide ? 'wide' : ''}">${html}</div>`;
  bg.addEventListener('mousedown', e => { if (e.target === bg) bg.remove(); });
  $('#modal-root').append(bg); return bg;
}
const closeModals = () => $('#modal-root').innerHTML = '';
function confirmBox(msg) { return new Promise(res => { const m = modal(`<h3>Confirmar</h3><p>${esc(msg)}</p><div class="row"><button class="btn dng" id="y">Confirmar</button><button class="btn" id="n">Cancelar</button></div>`);
  $('#y', m).onclick = () => { m.remove(); res(true) }; $('#n', m).onclick = () => { m.remove(); res(false) }; }); }
function imgToData(file, max) { return new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => { const im = new Image(); im.onload = () => {
  const k = Math.min(1, max / Math.max(im.width, im.height)); const c = document.createElement('canvas'); c.width = im.width * k; c.height = im.height * k;
  c.getContext('2d').drawImage(im, 0, 0, c.width, c.height); res(c.toDataURL('image/jpeg', .8)); }; im.onerror = rej; im.src = fr.result; }; fr.onerror = rej; fr.readAsDataURL(file); }); }
function pickImage(max) { return new Promise(res => { const i = document.createElement('input'); i.type = 'file'; i.accept = 'image/*'; i.onchange = async () => { if (i.files[0]) res(await imgToData(i.files[0], max)); }; i.click(); }); }

/* ===== Nav ===== */
function renderNav() {
  const p = location.hash || '#/';
  const l = (h, t) => `<a class="nl ${p === h || (h !== '#/' && p.startsWith(h)) ? 'on' : ''}" href="${h}">${t}</a>`;
  $('#nav').innerHTML = `<a class="brand" href="#/">🎲 Mesa Infinita</a>` + l('#/', 'Início') + l('#/systems', 'Sistemas') +
    (S.me ? l('#/characters', 'Personagens') + l('#/campaigns', 'Campanhas') : '') + `<span class="sp"></span>` +
    `<button class="btn sm" id="dice-open">🎲 Dados</button><button class="btn sm ic" id="theme-t" title="Alternar tema">${document.documentElement.dataset.theme === 'dark' ? '🌙' : '☀️'}</button>` +
    (S.me ? `<a class="nl" href="#/settings">⚙️ ${esc(S.me.name)}</a>` : `<a class="btn pri sm" href="#/auth">Entrar</a>`);
  $('#dice-open').onclick = () => openDiceTray();
  $('#theme-t').onclick = guard(async () => { const t = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'; if (S.me) { S.me = await api('PUT', 'me', { settings: { theme: t } }); } localStorage.theme = t; applyTheme(); renderNav(); });
}

/* ===== Router ===== */
const routes = [];
const route = (re, fn, auth = true) => routes.push({ re, fn, auth });
async function router() {
  closeModals(); if (S.live) { S.live.close(); S.live = null; } stopSheet();
  renderNav();
  const h = (location.hash || '#/').slice(1); const app = $('#app');
  for (const r of routes) { const m = h.match(r.re); if (m) {
    if (r.auth && !S.me) { sessionStorage.next = location.hash; location.hash = '#/auth'; return; }
    app.innerHTML = '<p class="muted">Carregando…</p>';
    try { await r.fn(app, ...m.slice(1)); } catch (e) { app.innerHTML = `<div class="card"><h3>Ops</h3><p class="err-text">${esc(e.message)}</p><a class="btn" href="#/">Voltar ao início</a></div>`; }
    window.scrollTo(0, 0); return; } }
  app.innerHTML = '<div class="card">Página não encontrada.</div>';
}
window.addEventListener('hashchange', router);

const sysCardHTML = s => `<a class="sys-card" href="#/system/${s.id}" style="background:${s.grad};--sc:${s.color}"><span class="em">${s.icon}</span><h3>${esc(s.name)}</h3><p>${esc(s.tagline)}</p></a>`;

/* ===== Home ===== */
route(/^\/?$/, async app => {
  let mine = '';
  if (S.me) {
    const [chars, camps] = await Promise.all([api('GET', 'characters'), api('GET', 'campaigns')]);
    mine = `<div class="grid g2 sec"><div class="card"><h3>Seus personagens recentes</h3>${chars.slice(0, 4).map(c => `<a href="#/sheet/${c.id}" class="row" style="padding:6px 0">${avatarHTML(c.data, c.system)}<div><b>${esc(c.name)}</b><div class="muted small">${esc(S.sys[c.system]?.name)}</div></div></a>`).join('') || '<p class="muted">Nenhum ainda.</p>'}<a class="btn sm" href="#/characters">Ver todos</a></div>
    <div class="card"><h3>Suas campanhas</h3>${camps.slice(0, 4).map(c => `<a href="#/campaign/${c.id}" style="display:block;padding:6px 0"><b>${esc(c.name)}</b> <span class="tag">${c.is_master ? 'Mestre' : c.my_status}</span><div class="muted small">${esc(S.sys[c.system]?.name)}</div></a>`).join('') || '<p class="muted">Nenhuma ainda.</p>'}<div class="row"><a class="btn sm" href="#/campaigns">Ver todas</a><a class="btn sm pri" href="#/campaign/new">Criar campanha</a></div></div></div>`;
  }
  app.innerHTML = `<div class="hero"><h1>Sua mesa de RPG, onde estiver.</h1><p style="max-width:560px;opacity:.9">Crie fichas livres e personalizáveis, role dados com animação, monte campanhas, convide amigos por link e acompanhe tudo em tempo real — em cinco sistemas, numa única plataforma.</p>
  <div class="row">${S.me ? '<a class="btn pri" href="#/characters">Meus personagens</a><a class="btn" href="#/campaign/new" style="color:#fff">Criar campanha</a>' : '<a class="btn pri" href="#/auth">Criar conta grátis</a><a class="btn" href="#/systems" style="color:#fff">Explorar sistemas</a>'}</div></div>
  <h2>Escolha seu sistema</h2><div class="grid g2">${S.systems.map(sysCardHTML).join('')}</div>${mine}
  <div class="grid g3 sec">${[['📜','Fichas livres','Adicione, remova e renomeie atributos, perícias, recursos e campos.'],['🎲','Dados animados','d4 a d100, expressões como 2d20+5 e rolagem direto da ficha.'],['🛡️','Painel do Mestre','Fichas, vida e rolagens dos jogadores ao vivo.'],['💾','Salvamento automático','Tudo na nuvem, em qualquer dispositivo.']].map(f => `<div class="card"><div style="font-size:2rem">${f[0]}</div><h3>${f[1]}</h3><p class="muted">${f[2]}</p></div>`).join('')}</div>`;
}, false);

/* ===== Auth ===== */
route(/^\/auth$/, app => {
  let mode = 'login';
  const draw = () => {
    app.innerHTML = `<div class="card auth"><h2>${mode === 'login' ? 'Entrar' : 'Criar conta'}</h2><form class="col" id="f">
    ${mode === 'reg' ? '<div><label>Nome de jogador</label><input name="name" required maxlength="40"></div>' : ''}
    <div><label>E-mail</label><input name="email" type="email" required></div><div><label>Senha (mín. 6)</label><input name="password" type="password" required minlength="6"></div>
    <p class="err-text small" id="er"></p><button class="btn pri">${mode === 'login' ? 'Entrar' : 'Cadastrar'}</button></form>
    <p class="muted small">${mode === 'login' ? 'Ainda não tem conta?' : 'Já tem conta?'} <a href="#" id="sw">${mode === 'login' ? 'Cadastre-se' : 'Entrar'}</a></p></div>`;
    $('#sw').onclick = e => { e.preventDefault(); mode = mode === 'login' ? 'reg' : 'login'; draw(); };
    $('#f').onsubmit = async e => { e.preventDefault(); const b = Object.fromEntries(new FormData(e.target));
      try { S.me = await api('POST', mode === 'login' ? 'login' : 'register', b); applyTheme(); const n = sessionStorage.next; sessionStorage.removeItem('next'); location.hash = n || '#/'; if (!n) router(); } catch (er) { $('#er').textContent = er.message; } };
  }; draw();
}, false);

/* ===== Systems ===== */
route(/^\/systems$/, app => { app.innerHTML = `<h1>Biblioteca de sistemas</h1><p class="muted">Escolha livremente o sistema de cada personagem e campanha.</p><div class="grid g2">${S.systems.map(sysCardHTML).join('')}</div>`; }, false);
route(/^\/system\/(\w+)$/, async (app, id) => {
  const s = S.sys[id]; if (!s) throw new Error('Sistema não encontrado');
  const n = S.me ? (await api('GET', 'characters?system=' + id)).length : 0;
  app.style.setProperty('--sys', s.color);
  app.innerHTML = `<div class="sys-hero" style="background:${s.grad}"><div style="font-size:3rem">${s.icon}</div><h1>${esc(s.name)}</h1><p style="max-width:640px">${esc(s.description)}</p>
  <div class="row"><button class="btn pri" id="nc">Criar personagem</button><a class="btn" style="color:#fff" href="#/characters?system=${id}">Meus personagens (${n}/${MAXC})</a><a class="btn" style="color:#fff" href="#/campaign/new?system=${id}">Criar campanha</a></div></div>
  <div class="grid g2"><div class="card"><h3>${esc(s.labels.attributes)}</h3>${s.attributes.map(a => `<span class="tag">${esc(a)}</span> `).join('')}</div>
  <div class="card"><h3>Recursos</h3>${s.resources.map(r => `<span class="tag" style="border-color:${r[3]}">${esc(r[0])}</span> `).join('')}</div>
  <div class="card"><h3>${esc(s.labels.skills)} do modelo</h3>${s.skills.map(a => `<span class="tag">${esc(a[0])}</span> `).join('')}</div>
  <div class="card"><h3>Campos de informação</h3>${s.info.map(a => `<span class="tag">${esc(a)}</span> `).join('')}<p class="muted small">Tudo isso é só um ponto de partida: na ficha você edita, remove e cria o que quiser.</p></div></div>`;
  $('#nc').onclick = guard(async () => { if (!S.me) { location.hash = '#/auth'; return; } await createChar(id); });
}, false);

/* ===== Characters ===== */
const avatarHTML = (d, sys) => d.image ? `<img class="avatar" src="${d.image}" style="border-color:${S.sys[sys]?.color}">` : `<div class="avatar" style="border-color:${S.sys[sys]?.color}">${S.sys[sys]?.icon || '👤'}</div>`;
function newSheet(s) {
  return { name: 'Novo personagem', image: '', description: '', info: s.info.map(l => ({ label: l, value: '' })),
    attributes: s.attributes.map(n => ({ name: n, value: s.attrDefault })), skills: s.skills.map(k => ({ name: k[0], value: k[1], attr: k[2] || '' })),
    resources: s.resources.map(r => ({ name: r[0], cur: r[1], max: r[2], color: r[3] })), abilities: [], items: [], notes: '' };
}
async function createChar(sysId, name) {
  const d = newSheet(S.sys[sysId]); if (name) d.name = name;
  const c = await api('POST', 'characters', { system: sysId, name: d.name, data: d }); location.hash = '#/sheet/' + c.id;
}
route(/^\/characters(?:\?system=(\w+))?$/, async (app, filter) => {
  const chars = await api('GET', 'characters'); let f = filter || '';
  const draw = () => {
    const list = chars.filter(c => !f || c.system === f);
    app.innerHTML = `<div class="row"><h1 style="flex:1">Meus personagens</h1><button class="btn pri" id="new">＋ Novo personagem</button></div>
    <div class="tabs"><button class="${f ? '' : 'on'}" data-f="">Todos (${chars.length})</button>${S.systems.map(s => `<button class="${f === s.id ? 'on' : ''}" data-f="${s.id}">${s.icon} ${esc(s.name)} (${chars.filter(c => c.system === s.id).length}/${MAXC})</button>`).join('')}</div>
    <div class="grid g2">${list.map(c => `<div class="card" style="--sys:${S.sys[c.system].color}"><div class="row">${avatarHTML(c.data, c.system)}<div style="flex:1;min-width:0"><b>${esc(c.name)}</b><div class="muted small">${S.sys[c.system].icon} ${esc(S.sys[c.system].name)}</div><div class="muted small">${esc(c.data.info?.slice(0, 2).map(i => i.value).filter(Boolean).join(' · '))}</div></div></div>
      <div style="margin:10px 0">${(c.data.resources || []).slice(0, 3).map(r => `<div class="small muted">${esc(r.name)} ${r.cur}/${r.max}</div><div class="bar"><i style="width:${r.max ? Math.max(0, Math.min(100, r.cur / r.max * 100)) : 0}%;background:${r.color}"></i></div>`).join('')}</div>
      <div class="row"><a class="btn sm pri" href="#/sheet/${c.id}">Editar</a><button class="btn sm" data-dup="${c.id}">Duplicar</button><button class="btn sm dng" data-del="${c.id}">Excluir</button></div></div>`).join('') || '<p class="muted">Nenhum personagem aqui ainda.</p>'}</div>`;
    app.querySelectorAll('[data-f]').forEach(b => b.onclick = () => { f = b.dataset.f; draw(); });
    $('#new').onclick = () => pickSystemModal(f);
    app.querySelectorAll('[data-dup]').forEach(b => b.onclick = guard(async () => { await api('POST', `characters/${b.dataset.dup}/duplicate`); toast('Ficha duplicada'); router(); }));
    app.querySelectorAll('[data-del]').forEach(b => b.onclick = guard(async () => { if (await confirmBox('Excluir esta ficha permanentemente?')) { await api('DELETE', 'characters/' + b.dataset.del); toast('Ficha excluída'); router(); } }));
  }; draw();
});
function pickSystemModal(pre) {
  const m = modal(`<h3>Novo personagem</h3><div class="col"><div><label>Nome</label><input id="nm" placeholder="Nome do personagem"></div><div><label>Sistema</label><select id="sy">${S.systems.map(s => `<option value="${s.id}" ${s.id === pre ? 'selected' : ''}>${s.icon} ${esc(s.name)}</option>`).join('')}</select></div><button class="btn pri" id="go">Criar ficha</button></div>`);
  $('#go', m).onclick = guard(() => createChar($('#sy', m).value, $('#nm', m).value.trim()));
}

/* ===== Sheet logic ===== */
const mod5 = v => Math.floor((Number(v) - 10) / 2);
const signed = n => (n >= 0 ? '+' : '') + n;
const attrVal = (d, name) => Number((d.attributes.find(a => a.name === name) || {}).value) || 0;
function closestDie(v) { v = Number(v) || 4; return [4, 6, 8, 10, 12, 20].find(x => x >= v) || 20; }
/* builds a roll request from the sheet, per system rule */
function sheetRoll(sys, d, kind, i) {
  const rule = S.sys[sys].rule;
  const it = d[kind][i]; const label = it.name;
  const linked = kind === 'skills' && it.attr ? attrVal(d, it.attr) : null;
  if (rule === 'd100') return { label, dice: [{ n: 1, faces: 100 }], rule: 'd100', target: Number(it.value) || 0, modifier: 0 };
  if (rule === 'd20mod') return { label, dice: [{ n: 1, faces: 20 }], rule, modifier: kind === 'attributes' ? mod5(it.value) : (Number(it.value) || 0) + (linked !== null ? mod5(linked) : 0) };
  if (rule === 'd20flat') return { label, dice: [{ n: 1, faces: 20 }], rule, modifier: (Number(it.value) || 0) + (linked !== null ? linked : 0) };
  if (rule === 'ordem') return kind === 'attributes' ? { label, dice: [{ n: Number(it.value) || 0, faces: 20 }], rule: 'ordem_pool', modifier: 0 }
    : { label, dice: [{ n: linked ?? 1, faces: 20 }], rule: 'ordem_pool', modifier: Number(it.value) || 0 };
  if (rule === 'kob') return { label, dice: [{ n: 1, faces: closestDie(it.value) }], rule: 'kob', modifier: 0 };
  return { label, dice: [{ n: 1, faces: 20 }], modifier: 0 };
}
function modLabel(sys, d, kind, i) {
  const rule = S.sys[sys].rule, it = d[kind][i]; const r = sheetRoll(sys, d, kind, i);
  if (rule === 'd100') return `d100 ≤ ${r.target} (½ ${Math.floor(r.target / 2)} · ⅕ ${Math.floor(r.target / 5)})`;
  if (rule === 'ordem') return `${r.dice[0].n}d20${r.modifier ? signed(r.modifier) : ''}`;
  if (rule === 'kob') return `d${r.dice[0].faces}`;
  return `d20${signed(r.modifier)}`;
}

let SH = null; // current sheet editor state
function stopSheet() { if (SH) { if (SH.dirty) SH.flush(); SH.cleanup && SH.cleanup(); window.removeEventListener('beforeunload', SH.beforeunload); } SH = null; }
route(/^\/sheet\/(\d+)$/, async (app, id) => {
  const ch = await api('GET', 'characters/' + id); const sys = S.sys[ch.system];
  const mine = ch.user_id === S.me.id;
  const camps = (await api('GET', 'campaigns')).filter(c => c.system === ch.system && (c.is_master || c.my_status === 'active'));
  const d = ch.data;
  for (const k of ['info', 'attributes', 'skills', 'resources', 'abilities', 'items']) d[k] = d[k] || [];
  let dest = sessionStorage.dest && camps.find(c => c.id == sessionStorage.dest) ? sessionStorage.dest : '';
  const status = document.createElement('div'); status.className = 'sticky-save saved'; status.textContent = '✔ Tudo salvo'; document.body.append(status);
  SH = { dirty: false, flush: null, cleanup: () => status.remove() };
  const save = async () => { if (!mine) return; SH.dirty = false; status.className = 'sticky-save saving'; status.textContent = '⏳ Salvando…';
    try { await api('PUT', 'characters/' + id, { name: d.name, data: d }); status.className = 'sticky-save saved'; status.textContent = '✔ Salvo automaticamente'; } catch (e) { status.className = 'sticky-save'; status.textContent = '⚠ ' + e.message; toast(e.message, true); } };
  SH.flush = save; const autosave = () => { SH.dirty = true; status.className = 'sticky-save saving'; status.textContent = '… alterações pendentes'; deb(); }; const deb = debounce(save, 600);
  window.addEventListener('beforeunload', SH.beforeunload = () => { if (SH && SH.dirty) save(); });

  const resHTML = (r, i) => `<div class="resbox" data-res="${i}"><div class="row"><input data-b="resources.${i}.name" value="${esc(r.name)}" style="flex:1;font-weight:600"><input type="color" data-b="resources.${i}.color" value="${r.color || '#d9534f'}"><button class="btn sm dng ic" data-rm="resources.${i}">✕</button></div>
    <div class="rv" style="margin:8px 0"><button class="btn" data-rdelta="${i}" data-dv="-5">−5</button><button class="btn" data-rdelta="${i}" data-dv="-1">−</button><input type="number" data-b="resources.${i}.cur" data-n="1" value="${r.cur}"><span>/</span><input type="number" data-b="resources.${i}.max" data-n="1" value="${r.max}"><button class="btn" data-rdelta="${i}" data-dv="1">＋</button><button class="btn" data-rdelta="${i}" data-dv="5">+5</button></div>
    <div class="bar"><i data-bar="${i}" style="width:${pct(r)}%;background:${r.color}"></i></div></div>`;
  const pct = r => r.max > 0 ? Math.max(0, Math.min(100, r.cur / r.max * 100)) : 0;
  const rollBtn = (kind, i) => `<button class="btn sm pri" data-roll="${kind}.${i}" title="Rolar"><span data-ml="${kind}.${i}">${esc(modLabel(ch.system, d, kind, i))}</span> 🎲</button>`;
  const draw = () => {
    app.style.setProperty('--sys', sys.color);
    app.innerHTML = `<div class="sys-hero" style="background:${sys.grad};padding:18px"><div class="row">
      ${d.image ? `<img class="avatar lg" id="img" src="${d.image}">` : `<div class="avatar lg" id="img">${sys.icon}</div>`}
      <div style="flex:1;min-width:220px"><span class="tag">${sys.icon} ${esc(sys.name)}</span>${mine ? '' : '<span class="tag warn">somente leitura</span>'}
      <input data-b="name" value="${esc(d.name)}" style="font:700 1.6rem Cinzel,serif;background:transparent;border:0;border-bottom:1px solid #fff5;color:#fff;margin-top:6px" placeholder="Nome"></div>
      <div class="col"><label style="color:#fffc">Rolar em</label><select id="dest"><option value="">Rolagem pessoal</option>${camps.map(c => `<option value="${c.id}" ${c.id == dest ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select>
      ${mine && d.image ? '<button class="btn sm" id="rmimg">Remover imagem</button>' : ''}</div></div></div>
    <div class="card"><label>Descrição / história</label><textarea data-b="description" placeholder="Aparência, personalidade, história…">${esc(d.description)}</textarea>
      <div class="sec"><div class="hd"><h3>Informações</h3><button class="btn sm" data-add="info">＋ Campo</button></div>
      <div class="grid g3">${d.info.map((f, i) => `<div><div class="row" style="flex-wrap:nowrap"><input data-b="info.${i}.label" value="${esc(f.label)}" style="font-size:.8rem;color:var(--muted);padding:2px 6px"><button class="btn sm ic dng" data-rm="info.${i}">✕</button></div><input data-b="info.${i}.value" value="${esc(f.value)}"></div>`).join('')}</div></div></div>
    <div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(320px,1fr));margin-top:16px">
    <div class="card"><div class="sec" style="margin:0"><div class="hd"><h3>Recursos</h3><button class="btn sm" data-add="resources">＋ Recurso</button></div><div id="resl">${d.resources.map(resHTML).join('') || '<p class="muted small">Sem recursos. Crie o seu!</p>'}</div></div></div>
    <div class="card"><div class="sec" style="margin:0"><div class="hd"><h3>${esc(sys.labels.attributes)}</h3><button class="btn sm" data-add="attributes">＋ Atributo</button></div>
      <div class="attrgrid">${d.attributes.map((a, i) => `<div class="attrbox"><button class="btn sm ic dng x" data-rm="attributes.${i}" style="border:0;background:none">✕</button><input class="nm" data-b="attributes.${i}.name" value="${esc(a.name)}"><input class="val" type="number" data-b="attributes.${i}.value" data-n="1" value="${a.value}">${rollBtn('attributes', i)}</div>`).join('')}</div></div></div></div>
    <div class="card sec"><div class="hd"><h3>${esc(sys.labels.skills)}</h3><button class="btn sm" data-add="skills">＋ Perícia</button></div>
      ${d.skills.map((k, i) => `<div class="li skill"><input data-b="skills.${i}.name" value="${esc(k.name)}"><input type="number" data-b="skills.${i}.value" data-n="1" value="${k.value}"><select data-b="skills.${i}.attr"><option value="">— atributo —</option>${d.attributes.map(a => `<option ${a.name === k.attr ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}</select>${rollBtn('skills', i)}<span></span><button class="btn sm ic dng" data-rm="skills.${i}">✕</button></div>`).join('')}</div>
    <div class="grid g2 sec" style="grid-template-columns:repeat(auto-fit,minmax(320px,1fr))">
    <div class="card"><div class="hd sec" style="margin:0 0 10px;display:flex"><h3 style="flex:1;margin:0;color:var(--sys)">${esc(sys.labels.abilities)}</h3><button class="btn sm" data-add="abilities">＋ Adicionar</button></div>
      ${d.abilities.map((a, i) => `<div class="resbox"><div class="row" style="flex-wrap:nowrap"><input data-b="abilities.${i}.name" value="${esc(a.name)}" style="font-weight:600" placeholder="Nome"><input data-b="abilities.${i}.kind" value="${esc(a.kind || '')}" placeholder="Tipo (magia, poder…)" style="width:150px"><input data-b="abilities.${i}.cost" value="${esc(a.cost || '')}" placeholder="Custo" style="width:80px"><button class="btn sm ic dng" data-rm="abilities.${i}">✕</button></div><textarea data-b="abilities.${i}.desc" placeholder="Descrição / efeito" style="margin-top:6px">${esc(a.desc || '')}</textarea>
      <button class="btn sm" data-rollx="${i}">🎲 Rolar dano/efeito</button></div>`).join('') || '<p class="muted small">Nada ainda.</p>'}</div>
    <div class="card"><div class="hd sec" style="margin:0 0 10px;display:flex"><h3 style="flex:1;margin:0;color:var(--sys)">${esc(sys.labels.items)}</h3><button class="btn sm" data-add="items">＋ Item</button></div>
      ${d.items.map((a, i) => `<div class="li" style="grid-template-columns:1.3fr 60px 1.5fr auto"><input data-b="items.${i}.name" value="${esc(a.name)}" placeholder="Item"><input type="number" data-b="items.${i}.qty" data-n="1" value="${a.qty ?? 1}"><input data-b="items.${i}.desc" value="${esc(a.desc || '')}" placeholder="Notas"><button class="btn sm ic dng" data-rm="items.${i}">✕</button></div>`).join('') || '<p class="muted small">Vazio.</p>'}</div></div>
    <div class="card sec"><h3 style="color:var(--sys)">Anotações</h3><textarea data-b="notes" style="min-height:140px">${esc(d.notes)}</textarea></div>`;
    if (!mine) app.querySelectorAll('input,select,textarea,button:not([data-roll])').forEach(e => { if (e.id !== 'dest') e.disabled = true; });
  };
  const getRef = path => { const p = path.split('.'); let o = d; for (let i = 0; i < p.length - 1; i++) o = o[p[i]]; return [o, p[p.length - 1]]; };
  const refreshDerived = () => app.querySelectorAll('[data-ml]').forEach(e => { const [k, i] = e.dataset.ml.split('.'); if (d[k][i]) e.textContent = modLabel(ch.system, d, k, i); });
  draw();
  app.oninput = e => { const t = e.target; if (!mine || !t.dataset.b) return; const [o, k] = getRef(t.dataset.b); o[k] = t.dataset.n ? Number(t.value) : t.value;
    if (t.dataset.b.startsWith('resources.')) { const i = t.dataset.b.split('.')[1]; const bar = app.querySelector(`[data-bar="${i}"]`); bar.style.width = pct(d.resources[i]) + '%'; bar.style.background = d.resources[i].color; }
    refreshDerived(); autosave(); };
  app.onchange = e => { if (e.target.tagName === 'SELECT' && e.target.dataset.b) { app.oninput(e); } if (e.target.id === 'dest') { dest = e.target.value; sessionStorage.dest = dest; } };
  app.onclick = guard(async e => {
    const t = e.target.closest('button,img,.avatar'); if (!t) return;
    if (t.id === 'img' && mine) { d.image = await pickImage(320); draw(); autosave(); return; }
    if (t.id === 'rmimg') { d.image = ''; draw(); autosave(); return; }
    if (t.dataset.add) { const k = t.dataset.add; const tpl = { info: { label: 'Novo campo', value: '' }, attributes: { name: 'Novo atributo', value: sys.attrDefault }, skills: { name: 'Nova perícia', value: 0, attr: '' }, resources: { name: 'Novo recurso', cur: 10, max: 10, color: '#3fb27f' }, abilities: { name: '', kind: '', cost: '', desc: '' }, items: { name: '', qty: 1, desc: '' } }[k]; d[k].push({ ...tpl }); draw(); autosave(); return; }
    if (t.dataset.rm) { const [o, k] = getRef(t.dataset.rm); o.splice(Number(k), 1); draw(); autosave(); return; }
    if (t.dataset.rdelta) { const r = d.resources[t.dataset.rdelta]; r.cur = Number(r.cur) + Number(t.dataset.dv); if (r.max > 0 && r.cur > r.max && t.dataset.dv > 0) r.cur = r.max; r.cur = Math.max(r.cur, -999);
      const box = t.closest('.resbox'); box.querySelector('[data-b$=".cur"]').value = r.cur; const bar = box.querySelector('[data-bar]'); bar.style.width = pct(r) + '%'; autosave(); return; }
    if (t.dataset.roll) { const [k, i] = t.dataset.roll.split('.'); const req = sheetRoll(ch.system, d, k, i); await doRoll({ ...req, character_id: ch.id, campaign_id: dest || null, label: `${req.label}` }); return; }
    if (t.dataset.rollx) { const a = d.abilities[t.dataset.rollx]; const ex = prompt('Expressão de dados (ex.: 2d6+3):', '1d20'); if (!ex) return; const p = parseExpr(ex); await doRoll({ ...p, label: a.name || 'Efeito', character_id: ch.id, campaign_id: dest || null }); }
  });
}, true);

/* ===== Dice ===== */
function parseExpr(s) {
  s = s.replace(/\s+/g, '').toLowerCase(); if (!s) throw new Error('Digite uma expressão, ex.: 2d20+5');
  if (!/^[+-]?(\d*d\d+|\d+)([+-](\d*d\d+|\d+))*$/.test(s)) throw new Error('Expressão inválida. Use algo como 2d20+5 ou 3d6+2.');
  const groups = {}; let mod = 0;
  for (const m of s.matchAll(/([+-]?)(?:(\d*)d(\d+)|(\d+))/g)) {
    const sign = m[1] === '-' ? -1 : 1;
    if (m[3]) { const f = Number(m[3]), n = Number(m[2] || 1); if (!DICE.includes(f)) throw new Error('Dado d' + f + ' não existe aqui (use d4, d6, d8, d10, d12, d20, d100).'); if (sign < 0) throw new Error('Dados negativos não são suportados.'); groups[f] = (groups[f] || 0) + n; }
    else mod += sign * Number(m[4]);
  }
  return { dice: Object.entries(groups).map(([f, n]) => ({ n, faces: Number(f) })), modifier: mod };
}
const DCOL = { 4: '#3b8de0', 6: '#3fb27f', 8: '#e0b13b', 10: '#e67e22', 12: '#8e5bd6', 20: '#c0392b', 100: '#17a2b8' };
async function doRoll(req) {
  const res = await api('POST', 'rolls', req);
  await animateRoll(res); return res;
}
function animateRoll(r) {
  const skip = S.me?.settings?.reduce_motion || S.me?.settings?.dice_animation === false;
  return new Promise(resolve => {
    const ov = document.createElement('div'); ov.className = 'overlay';
    const all = []; r.dice.forEach(g => g.values.forEach(v => all.push({ f: g.faces, v })));
    ov.innerHTML = `<div style="opacity:.8">${esc(r.character_name)} — ${esc(r.label)}</div><div class="dice-stage">${all.slice(0, 40).map((d, i) => `<div class="die f${d.f} rolling" style="--dc:${DCOL[d.f]};animation-delay:${i * 40}ms"><i></i><b>?</b><small>d${d.f}</small></div>`).join('')}</div><div id="res" style="text-align:center;min-height:130px"></div><button class="btn" id="ok" style="display:none">Fechar</button>`;
    document.body.append(ov); const close = () => { ov.remove(); resolve(); }; ov.onclick = e => { if (e.target.id === 'ok' || e.target === ov) close(); };
    const dies = [...ov.querySelectorAll('.die')];
    const finish = () => { clearInterval(iv); dies.forEach((el, i) => { const d = all[i]; el.classList.remove('rolling'); el.classList.add('done'); el.querySelector('b').textContent = d.v;
      if (d.f === 20 && d.v === 20) el.classList.add('crit'); if (d.f === 20 && d.v === 1) el.classList.add('fumble'); });
      const dt = r.detail || {}; let extra = dt.level ? `<div style="font-size:1.4rem">${esc(dt.level)} <span class="muted">(alvo ${dt.target})</span></div>` : dt.note ? `<div style="font-size:1.2rem">${esc(dt.note)}</div>` : '';
      if (dt.kept !== undefined) extra = `<div>${esc(dt.mode)} → ${dt.kept} ${dt.note ? '· ' + esc(dt.note) : ''}</div>`;
      if (dt.exploded) extra = '<div>💥 Explodiu!</div>';
      $('#res', ov).innerHTML = `<div class="result-total">${r.total}</div><div class="muted">${r.dice.map(g => g.values.length + 'd' + g.faces + '[' + g.values.join(',') + ']').join(' + ')}${r.modifier ? ' ' + signed(r.modifier) : ''}</div>${extra}`;
      $('#ok', ov).style.display = ''; setTimeout(() => { if (document.body.contains(ov) && !ov.dataset.keep) close(); }, 4200); };
    if (skip) { finish(); return; }
    const iv = setInterval(() => dies.forEach(el => el.querySelector('b').textContent = 1 + Math.floor(Math.random() * Number(el.querySelector('small').textContent.slice(1)))), 70);
    setTimeout(finish, 1100 + Math.min(all.length, 10) * 40);
  });
}
const rollChips = r => r.dice.map(g => g.values.map(v => `<span class="chip ${v === g.faces ? 'max' : v === 1 ? 'min' : ''}" title="d${g.faces}">${v}</span>`).join('')).join('<span class="muted"> | </span>');
const rollItemHTML = r => `<div class="rollitem"><div class="row"><b style="flex:1">${esc(r.character_name)} <span class="muted small">(${esc(r.player_name)})</span></b><span class="tot">${r.total}</span></div>
  <div class="small">${esc(r.label)} — ${rollChips(r)} ${r.modifier ? `<span class="muted">${signed(r.modifier)}</span>` : ''}</div>
  ${r.detail?.level ? `<div class="small tag ok">${esc(r.detail.level)} (alvo ${r.detail.target})</div>` : ''}${r.detail?.kept !== undefined ? `<div class="small muted">${esc(r.detail.mode)}</div>` : ''}${r.detail?.note ? `<div class="small tag warn">${esc(r.detail.note)}</div>` : ''}
  <div class="muted small">${fmt(r.created)}</div></div>`;

async function openDiceTray(campId) {
  const camps = S.me ? (await api('GET', 'campaigns').catch(() => [])).filter(c => c.is_master || c.my_status === 'active') : [];
  const cnt = {}; const m = modal(`<div class="row"><h3 style="flex:1">🎲 Rolador de dados</h3><button class="btn sm" id="x">✕</button></div>
  <div class="dice-btns">${DICE.map(d => `<button class="btn" data-d="${d}">d${d}<span class="cnt" style="display:none"></span></button>`).join('')}</div>
  <div class="grid g3" style="margin-top:10px;grid-template-columns:1fr 1fr"><div><label>Modificador</label><input id="mod" type="number" value="0"></div><div><label>Nome da rolagem</label><input id="lbl" placeholder="Ataque, teste…"></div></div>
  <div class="row" style="margin-top:8px"><button class="btn sm" id="clr">Limpar dados</button><span class="muted small" id="sel">Nenhum dado selecionado</span></div>
  <div class="row" style="margin-top:12px"><div style="flex:1"><label>Ou digite uma expressão (2d20+5, 3d6+2…)</label><input id="ex" placeholder="2d20+5"></div></div>
  ${S.me ? `<div style="margin-top:8px"><label>Rolar em</label><select id="dst"><option value="">Rolagem pessoal</option>${camps.map(c => `<option value="${c.id}" ${c.id == campId ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></div>` : '<p class="muted small">Faça login para registrar rolagens no histórico.</p>'}
  <div class="row" style="margin-top:12px"><button class="btn pri" id="go">Rolar!</button></div>
  <div class="sec"><h3>Histórico</h3><div class="feed" id="hist" style="max-height:230px"></div></div>`);
  const upd = () => { const t = DICE.filter(d => cnt[d]); $('#sel', m).textContent = t.length ? t.map(d => cnt[d] + 'd' + d).join(' + ') : 'Nenhum dado selecionado';
    m.querySelectorAll('[data-d]').forEach(b => { const c = cnt[b.dataset.d] || 0; const s = b.querySelector('.cnt'); s.style.display = c ? '' : 'none'; s.textContent = c; }); };
  m.querySelectorAll('[data-d]').forEach(b => b.onclick = () => { cnt[b.dataset.d] = (cnt[b.dataset.d] || 0) + 1; $('#ex', m).value = ''; upd(); });
  $('#clr', m).onclick = () => { for (const k in cnt) delete cnt[k]; upd(); }; $('#x', m).onclick = () => m.remove();
  const hist = async () => { if (!S.me) return; const rs = await api('GET', 'rolls'); $('#hist', m).innerHTML = rs.slice(0, 40).map(rollItemHTML).join('') || '<p class="muted">Sem rolagens.</p>'; }; hist();
  $('#go', m).onclick = guard(async () => {
    let req; const ex = $('#ex', m).value.trim();
    if (ex) req = parseExpr(ex); else { const dice = DICE.filter(d => cnt[d]).map(d => ({ n: cnt[d], faces: d })); if (!dice.length) throw new Error('Escolha um dado ou digite uma expressão.'); req = { dice, modifier: 0 }; }
    req.modifier = (req.modifier || 0) + (Number($('#mod', m).value) || 0); req.label = $('#lbl', m).value || (ex || 'Rolagem');
    if (!S.me) { // offline roll (no history) for guests
      const vals = req.dice.map(g => ({ faces: g.faces, values: Array.from({ length: g.n }, () => 1 + Math.floor(Math.random() * g.faces)) }));
      await animateRoll({ character_name: 'Visitante', label: req.label, dice: vals, modifier: req.modifier, total: vals.flatMap(v => v.values).reduce((a, b) => a + b, 0) + req.modifier, detail: {} }); return; }
    req.campaign_id = $('#dst', m).value || null; m.style.visibility = 'hidden'; await doRoll(req); m.style.visibility = ''; hist();
  });
}

/* ===== Campaigns ===== */
const inviteURL = code => `${location.origin}/#/join/${code}`;
const copy = async t => { try { await navigator.clipboard.writeText(t); toast('Link copiado!'); } catch { prompt('Copie o link:', t); } };
route(/^\/campaigns$/, async app => {
  const camps = await api('GET', 'campaigns');
  app.innerHTML = `<div class="row"><h1 style="flex:1">Campanhas</h1><button class="btn" id="jn">🔗 Entrar com convite</button><a class="btn pri" href="#/campaign/new">＋ Nova campanha</a></div>
  <div class="grid g2">${camps.map(c => `<a class="card" href="#/campaign/${c.id}" style="--sys:${S.sys[c.system].color};color:inherit;text-decoration:none">${c.cover ? `<div class="cover" style="background-image:url(${c.cover})"></div>` : `<div class="cover" style="background:${S.sys[c.system].grad}"></div>`}
    <b>${esc(c.name)}</b> <span class="tag">${c.is_master ? '👑 Mestre' : c.my_status === 'pending' ? '⏳ Aguardando' : 'Jogador'}</span><div class="muted small">${S.sys[c.system].icon} ${esc(S.sys[c.system].name)} · mestre ${esc(c.master_name)} · ${c.players} jogadores</div><p class="muted small">${esc((c.description || '').slice(0, 110))}</p></a>`).join('') || '<div class="card"><p class="muted">Você ainda não está em nenhuma campanha. Crie uma ou entre por um link de convite.</p></div>'}</div>`;
  $('#jn').onclick = () => { const v = prompt('Cole o link ou código do convite:'); if (v) location.hash = '#/join/' + v.trim().split('/').pop(); };
});
route(/^\/join\/([\w-]+)$/, async (app, code) => {
  const i = await api('GET', 'invite/' + code); const s = S.sys[i.system];
  app.innerHTML = `<div class="card auth" style="--sys:${s.color}">${i.cover ? `<div class="cover" style="background-image:url(${i.cover})"></div>` : ''}<h2>${esc(i.name)}</h2><p class="muted">${s.icon} ${esc(s.name)} · mestre ${esc(i.master)}</p><p>${esc(i.description)}</p>
  <p class="tag">${i.join_mode === 'open' ? 'Entrada direta' : 'Entrada com aprovação do mestre'}</p><br><br>
  ${S.me ? '<button class="btn pri" id="j">Entrar na campanha</button>' : '<a class="btn pri" href="#/auth" id="lg">Entre para participar</a>'}</div>`;
  if (!S.me) $('#lg').onclick = () => sessionStorage.next = location.hash;
  else $('#j').onclick = guard(async () => { const r = await api('POST', 'campaigns/join', { invite: code }); toast(r.status === 'pending' ? 'Pedido enviado ao mestre.' : 'Você entrou!'); location.hash = '#/campaign/' + r.id; });
}, false);

function campForm(app, camp, presetSys) {
  const e = !!camp; const c = camp || { name: '', system: presetSys || 'dnd5e', description: '', cover: '', settings: { join_mode: 'open', players_see_rolls: true, players_see_sheets: true, players_chat: true } };
  app.innerHTML = `<h1>${e ? 'Editar campanha' : 'Nova campanha'}</h1><div class="card col" style="max-width:720px">
  <div><label>Nome</label><input id="n" value="${esc(c.name)}" maxlength="80"></div>
  <div><label>Sistema</label><select id="s" ${e ? 'disabled' : ''}>${S.systems.map(s => `<option value="${s.id}" ${s.id === c.system ? 'selected' : ''}>${s.icon} ${esc(s.name)}</option>`).join('')}</select></div>
  <div><label>Descrição</label><textarea id="d">${esc(c.description)}</textarea></div>
  <div class="row"><div id="cv" class="cover" style="flex:1;margin:0;${c.cover ? `background-image:url(${c.cover})` : ''}"></div><div class="col"><button class="btn" id="pc">Escolher capa</button><button class="btn sm" id="rc">Remover</button></div></div>
  <div><label>Entrada de jogadores</label><select id="jm"><option value="open" ${c.settings.join_mode === 'open' ? 'selected' : ''}>Direta (qualquer pessoa com o link)</option><option value="approval" ${c.settings.join_mode === 'approval' ? 'selected' : ''}>Com aprovação do mestre</option></select></div>
  <label class="switch"><input type="checkbox" id="pr" ${c.settings.players_see_rolls ? 'checked' : ''}> Jogadores veem as rolagens dos outros</label>
  <label class="switch"><input type="checkbox" id="ps" ${c.settings.players_see_sheets ? 'checked' : ''}> Jogadores veem as fichas dos outros</label>
  <label class="switch"><input type="checkbox" id="pch" ${c.settings.players_chat ? 'checked' : ''}> Jogadores podem usar o chat</label>
  <div class="row"><button class="btn pri" id="sv">${e ? 'Salvar alterações' : 'Criar campanha'}</button>${e ? '<button class="btn dng" id="del">Excluir campanha</button>' : ''}</div></div>`;
  let cover = c.cover; $('#pc').onclick = async () => { cover = await pickImage(900); $('#cv').style.backgroundImage = `url(${cover})`; };
  $('#rc').onclick = () => { cover = ''; $('#cv').style.backgroundImage = ''; };
  $('#sv').onclick = guard(async () => { const body = { name: $('#n').value, system: $('#s').value, description: $('#d').value, cover, settings: { join_mode: $('#jm').value, players_see_rolls: $('#pr').checked, players_see_sheets: $('#ps').checked, players_chat: $('#pch').checked } };
    if (e) { await api('PUT', 'campaigns/' + c.id, body); toast('Campanha salva'); location.hash = '#/campaign/' + c.id + '/master'; }
    else { const r = await api('POST', 'campaigns', body); const m = modal(`<h3>Campanha criada! 🎉</h3><p>Compartilhe este link com seus jogadores:</p><input readonly value="${inviteURL(r.invite)}" onclick="this.select()"><div class="row" style="margin-top:12px"><button class="btn pri" id="cp">Copiar link</button><a class="btn" href="#/campaign/${r.id}/master">Abrir painel do mestre</a></div>`); $('#cp', m).onclick = () => copy(inviteURL(r.invite)); } });
  if (e) $('#del').onclick = guard(async () => { if (await confirmBox('Excluir a campanha e todo o histórico?')) { await api('DELETE', 'campaigns/' + c.id); location.hash = '#/campaigns'; } });
}
route(/^\/campaign\/new(?:\?system=(\w+))?$/, (app, sys) => campForm(app, null, sys));

/* live campaign context */
async function loadCtx(id, onEvent) {
  const [camp, chars, rolls, chat, log] = await Promise.all([api('GET', 'campaigns/' + id), api('GET', 'campaigns/' + id + '/characters').catch(() => []), api('GET', 'campaigns/' + id + '/rolls').catch(() => []), api('GET', 'campaigns/' + id + '/chat').catch(() => []), api('GET', 'campaigns/' + id + '/log').catch(() => [])]);
  const ctx = { id, camp, chars, rolls, chat, log };
  if (camp.is_master || camp.my_member?.status === 'active') {
    const es = new EventSource(`/api/campaigns/${id}/events`); S.live = es;
    es.addEventListener('roll', e => { const r = JSON.parse(e.data); ctx.rolls.unshift(r); onEvent('roll', r); });
    es.addEventListener('chat', e => { const m = JSON.parse(e.data); ctx.chat.push(m); onEvent('chat', m); });
    es.addEventListener('log', e => { ctx.log.unshift(JSON.parse(e.data)); onEvent('log'); });
    es.addEventListener('presence', e => { ctx.camp.online = JSON.parse(e.data).online; onEvent('presence'); });
    es.addEventListener('char', e => { const c = JSON.parse(e.data); const i = ctx.chars.findIndex(x => x.id === c.id); if (i >= 0) { ctx.chars[i].data = c.data; ctx.chars[i].name = c.name; } onEvent('char', c); });
    es.addEventListener('members', async e => { const x = JSON.parse(e.data); if (x.removed === S.me.id) { toast('Você foi removido da campanha.', true); location.hash = '#/campaigns'; return; }
      try { ctx.camp = await api('GET', 'campaigns/' + id); ctx.chars = await api('GET', 'campaigns/' + id + '/characters').catch(() => []); onEvent('members'); } catch { } });
  }
  return ctx;
}
const memberRow = (ctx, m) => { const on = (ctx.camp.online || []).includes(m.user_id); return `<div class="row" style="padding:4px 0"><span class="dot ${on ? '' : 'off'}"></span><div><b>${esc(m.pname)}</b> ${m.user_id === ctx.camp.owner_id ? '<span class="tag warn">👑 Mestre</span>' : ''}<div class="muted small">${m.character ? esc(m.character.name) : 'sem personagem'}</div></div></div>`; };
const resBars = d => (d.resources || []).map(r => `<div class="small"><span class="muted">${esc(r.name)}</span> <b>${r.cur}/${r.max}</b></div><div class="bar" style="margin-bottom:4px"><i style="width:${r.max > 0 ? Math.max(0, Math.min(100, r.cur / r.max * 100)) : 0}%;background:${r.color}"></i></div>`).join('');

route(/^\/campaign\/(\d+)$/, async (app, id) => {
  let ctx = await loadCtx(id, ev => { if (ev === 'roll') { rollsUp(); const r = ctx.rolls[0]; if (r.user_id !== S.me.id && S.me.settings.notifications !== false) toast(`🎲 ${r.character_name} rolou ${r.label}: ${r.total}`); }
    else if (ev === 'chat') chatUp(); else if (ev === 'log') chatUp(); else if (ev === 'presence' || ev === 'members') { leftUp(); mineUp(); } else if (ev === 'char') leftUp(); });
  const camp = () => ctx.camp, sys = S.sys[camp().system]; const master = camp().is_master;
  app.style.setProperty('--sys', sys.color);
  if (!master && camp().my_member?.status === 'pending') { app.innerHTML = `<div class="card auth"><h2>${esc(camp().name)}</h2><p>⏳ Seu pedido foi enviado. Aguarde o mestre aprovar sua entrada.</p><a class="btn" href="#/campaigns">Voltar</a></div>`; return; }
  const myMember = () => camp().members.find(m => m.user_id === S.me.id);
  app.innerHTML = `<div class="sys-hero" style="background:${camp().cover ? `linear-gradient(#0008,#000c),url(${camp().cover}) center/cover` : sys.grad};padding:20px"><div class="row"><div style="flex:1"><span class="tag">${sys.icon} ${esc(sys.name)}</span><h1 style="margin:6px 0 0">${esc(camp().name)}</h1><div style="opacity:.8">${esc(camp().description)}</div></div>
    <div class="row">${master ? `<a class="btn pri" href="#/campaign/${id}/master">👑 Painel do mestre</a><button class="btn" id="inv" style="color:#fff">🔗 Convite</button>` : '<button class="btn dng" id="lv">Sair</button>'}</div></div></div>
  <div class="room"><div class="card" id="left"></div><div class="col"><div class="card" id="mine"></div><div class="card"><div class="row"><h3 style="flex:1;margin:0">🎲 Rolagens ao vivo</h3><button class="btn sm pri" id="dt">Rolador completo</button></div>
    <div class="row" style="margin:10px 0">${DICE.map(d => `<button class="btn sm" data-q="${d}">d${d}</button>`).join('')}</div><div class="feed" id="feed"></div></div></div>
    <div class="card"><div class="tabs"><button class="on" data-t="chat">Chat</button><button data-t="log">Ações</button></div><div id="chatbox"></div></div></div>`;
  let tab = 'chat';
  const leftUp = () => { $('#left').innerHTML = `<h3>Mesa</h3>${camp().members.filter(m => m.status === 'active').map(m => memberRow(ctx, m)).join('') || '<p class="muted small">Ninguém ainda.</p>'}
    ${ctx.chars.length ? '<h3 class="sec">Personagens</h3>' + ctx.chars.map(c => `<div style="margin-bottom:10px"><div class="row">${avatarHTML(c.data, c.system).replace('class="avatar"', 'class="avatar" style="width:36px;height:36px;font-size:1rem"')}<div><b>${esc(c.name)}</b><div class="muted small">${esc(c.player_name)}</div></div></div>${resBars(c.data)}</div>`).join('') : ''}`; };
  const rollsUp = () => { $('#feed').innerHTML = ctx.rolls.slice(0, 80).map(rollItemHTML).join('') || '<p class="muted small">Nenhuma rolagem ainda.</p>'; };
  const chatUp = () => { const b = $('#chatbox'); if (tab === 'chat') { const keep = b.querySelector('#ct'); const was = keep ? keep.value : '';
      b.innerHTML = `<div class="chat" id="cl">${ctx.chat.map(m => `<div class="msg"><b>${esc(m.name)}</b> <span class="muted small">${fmt(m.created).slice(6)}</span><br>${esc(m.text)}</div>`).join('')}</div><form id="cf" class="row" style="flex-wrap:nowrap"><input id="ct" placeholder="Mensagem…" maxlength="1000" autocomplete="off" value="${esc(was)}"><button class="btn pri">➤</button></form>`;
      const cl = $('#cl'); cl.scrollTop = cl.scrollHeight; $('#cf').onsubmit = guard(async e => { e.preventDefault(); const t = $('#ct').value.trim(); if (!t) return; $('#ct').value = ''; await api('POST', `campaigns/${id}/chat`, { text: t }); });
      if (keep) $('#ct').focus(); }
    else b.innerHTML = `<div class="chat">${ctx.log.map(l => `<div class="logline">${fmt(l.created)} — ${esc(l.text)}</div>`).join('')}</div>`; };
  let myChar = null;
  const mineUp = async () => { const m = myMember(); const box = $('#mine'); if (!box) return;
    if (!m || !m.character_id) { const mine = (await api('GET', 'characters?system=' + camp().system)); box.innerHTML = `<h3>Seu personagem</h3><p class="muted small">Escolha um personagem de ${esc(sys.name)} para jogar nesta campanha.</p><div class="row"><select id="pc" style="flex:1">${mine.map(c => `<option value="${c.id}">${esc(c.name)}</option>`).join('')}</select><button class="btn pri" id="pcb" ${mine.length ? '' : 'disabled'}>Usar</button><button class="btn" id="nc">Criar novo</button></div>`;
      $('#pcb') && ($('#pcb').onclick = guard(async () => { await api('PUT', `campaigns/${id}/character`, { character_id: Number($('#pc').value) }); ctx.camp = await api('GET', 'campaigns/' + id); mineUp(); }));
      $('#nc').onclick = () => pickSystemModal(camp().system); return; }
    myChar = await api('GET', 'characters/' + m.character_id); const d = myChar.data;
    box.innerHTML = `<div class="row">${avatarHTML(d, myChar.system)}<div style="flex:1"><h3 style="margin:0">${esc(myChar.name)}</h3><span class="muted small">Seu personagem</span></div><a class="btn sm" href="#/sheet/${myChar.id}">Abrir ficha</a><button class="btn sm" id="chg">Trocar</button></div>
      <div class="grid g3" style="grid-template-columns:repeat(auto-fill,minmax(180px,1fr));margin-top:10px">${(d.resources || []).map((r, i) => `<div class="resbox" style="margin:0"><div class="small">${esc(r.name)}</div><div class="rv"><button class="btn sm" data-rd="${i}" data-dv="-1">−</button><b style="flex:1;text-align:center">${r.cur}/${r.max}</b><button class="btn sm" data-rd="${i}" data-dv="1">＋</button></div><div class="bar"><i style="width:${r.max > 0 ? Math.max(0, Math.min(100, r.cur / r.max * 100)) : 0}%;background:${r.color}"></i></div></div>`).join('')}</div>
      <div class="row" style="margin-top:10px">${(d.attributes || []).map((a, i) => `<button class="btn sm" data-ra="attributes.${i}">${esc(a.name)} <span class="muted">${esc(modLabel(myChar.system, d, 'attributes', i))}</span></button>`).join('')}</div>
      <details style="margin-top:8px"><summary class="muted small">Perícias</summary><div class="row" style="margin-top:6px">${(d.skills || []).map((a, i) => `<button class="btn sm" data-ra="skills.${i}">${esc(a.name)} <span class="muted">${esc(modLabel(myChar.system, d, 'skills', i))}</span></button>`).join('')}</div></details>`;
    $('#chg').onclick = guard(async () => { await api('PUT', `campaigns/${id}/character`, { character_id: null }); ctx.camp = await api('GET', 'campaigns/' + id); mineUp(); }); };
  leftUp(); rollsUp(); chatUp(); mineUp();
  app.onclick = guard(async e => { const t = e.target.closest('button'); if (!t) return;
    if (t.dataset.t) { tab = t.dataset.t; app.querySelectorAll('[data-t]').forEach(b => b.classList.toggle('on', b === t)); chatUp(); }
    else if (t.dataset.q) await doRoll({ dice: [{ n: 1, faces: Number(t.dataset.q) }], modifier: 0, label: 'd' + t.dataset.q, campaign_id: id, character_id: myChar?.id || null });
    else if (t.dataset.ra) { const [k, i] = t.dataset.ra.split('.'); const req = sheetRoll(myChar.system, myChar.data, k, i); await doRoll({ ...req, campaign_id: id, character_id: myChar.id }); }
    else if (t.dataset.rd) { const r = myChar.data.resources[t.dataset.rd]; r.cur = Number(r.cur) + Number(t.dataset.dv); if (r.max > 0 && r.cur > r.max) r.cur = r.max; await api('PUT', 'characters/' + myChar.id, { name: myChar.name, data: myChar.data }); mineUp(); }
    else if (t.id === 'dt') openDiceTray(id);
    else if (t.id === 'inv') { const i = await api('GET', 'campaigns/' + id); copy(inviteURL(i.invite)); }
    else if (t.id === 'lv') { if (await confirmBox('Sair desta campanha?')) { await api('POST', `campaigns/${id}/leave`); location.hash = '#/campaigns'; } } });
});

/* ===== Master panel ===== */
route(/^\/campaign\/(\d+)\/master$/, async (app, id) => {
  let tab = sessionStorage['mt' + id] || 'players', filter = '';
  const ctx = await loadCtx(id, ev => { if (ev === 'roll') { const r = ctx.rolls[0]; if (r.user_id !== S.me.id) toast(`🎲 ${r.player_name} (${r.character_name}) — ${r.label}: ${r.total}`); }
    if (ev !== 'chat') draw(); });
  if (!ctx.camp.is_master) throw new Error('Apenas o mestre acessa este painel.');
  const sys = S.sys[ctx.camp.system]; app.style.setProperty('--sys', sys.color);
  function draw() {
    const camp = ctx.camp; const tabs = [['players', '👥 Jogadores'], ['sheets', '📜 Fichas'], ['rolls', '🎲 Rolagens'], ['log', '🕮 Histórico'], ['cfg', '⚙️ Campanha']];
    const pend = camp.members.filter(m => m.status === 'pending').length;
    const sc = window.scrollY;
    app.innerHTML = `<div class="row"><div style="flex:1"><span class="tag">${sys.icon} ${esc(sys.name)}</span><h1 style="margin:4px 0">👑 ${esc(camp.name)}</h1></div><a class="btn" href="#/campaign/${id}">Ir para a sala</a><button class="btn" id="inv">🔗 Copiar convite</button><button class="btn" id="dt">🎲 Rolar (mestre)</button></div>
    <div class="tabs">${tabs.map(t => `<button class="${tab === t[0] ? 'on' : ''}" data-tab="${t[0]}">${t[1]}${t[0] === 'players' && pend ? ` <span class="tag warn">${pend}</span>` : ''}</button>`).join('')}</div><div id="tb"></div>`;
    const tb = $('#tb');
    if (tab === 'players') tb.innerHTML = `<div class="card table-wrap"><table><tr><th>Jogador</th><th>Personagem</th><th>Status</th><th>Rolar</th><th>Chat</th><th></th></tr>${camp.members.filter(m => m.user_id !== camp.owner_id).map(m => `<tr><td><span class="dot ${(camp.online || []).includes(m.user_id) ? '' : 'off'}"></span><b>${esc(m.pname)}</b></td><td>${m.character ? esc(m.character.name) : '<span class="muted">—</span>'}</td>
      <td>${m.status === 'pending' ? '<button class="btn sm pri" data-ok="' + m.user_id + '">Aceitar</button>' : `<span class="tag ok">${m.status}</span>`}</td>
      <td><input type="checkbox" data-pm="can_roll" data-u="${m.user_id}" ${m.can_roll ? 'checked' : ''}></td><td><input type="checkbox" data-pm="can_chat" data-u="${m.user_id}" ${m.can_chat ? 'checked' : ''}></td><td><button class="btn sm dng" data-kick="${m.user_id}">Remover</button></td></tr>`).join('') || '<tr><td colspan=6 class="muted">Sem jogadores ainda. Compartilhe o convite!</td></tr>'}</table></div>`;
    if (tab === 'sheets') tb.innerHTML = `<div class="grid g2">${ctx.chars.map(c => `<div class="card"><div class="row">${avatarHTML(c.data, c.system)}<div style="flex:1"><b>${esc(c.name)}</b><div class="muted small">Jogador: ${esc(c.player_name)}</div></div></div><div style="margin-top:10px">${resBars(c.data)}</div>
      <div class="row small muted">${(c.data.attributes || []).map(a => `${esc(a.name.slice(0, 3))} <b>${a.value}</b>`).join(' · ')}</div><button class="btn sm" data-view="${c.id}" style="margin-top:8px">Consultar ficha</button></div>`).join('') || '<div class="card muted">Nenhum personagem foi adicionado ainda.</div>'}</div>`;
    if (tab === 'rolls') { const players = [...new Set(ctx.rolls.map(r => r.player_name))];
      tb.innerHTML = `<div class="row"><select id="flt" style="max-width:240px"><option value="">Todos os jogadores</option>${players.map(p => `<option ${p === filter ? 'selected' : ''}>${esc(p)}</option>`).join('')}</select><span class="muted small">Atualiza em tempo real</span></div><div class="card table-wrap" style="margin-top:10px"><table><tr><th>Quando</th><th>Jogador</th><th>Personagem</th><th>Rolagem</th><th>Dados</th><th>Mod.</th><th>Total</th></tr>${ctx.rolls.filter(r => !filter || r.player_name === filter).slice(0, 150).map(r => `<tr><td class="small">${fmt(r.created)}</td><td>${esc(r.player_name)}</td><td>${esc(r.character_name)}</td><td>${esc(r.label)}${r.detail?.level ? `<div class="tag ok">${esc(r.detail.level)}</div>` : ''}</td><td>${rollChips(r)}</td><td>${r.modifier ? signed(r.modifier) : '—'}</td><td><b style="color:var(--accent);font-size:1.2rem">${r.total}</b></td></tr>`).join('')}</table></div>`;
      $('#flt').onchange = e => { filter = e.target.value; draw(); }; }
    if (tab === 'log') tb.innerHTML = `<div class="card">${ctx.log.map(l => `<div class="logline">${fmt(l.created)} — ${esc(l.text)}</div>`).join('')}</div>`;
    if (tab === 'cfg') { campForm(tb, camp); tb.querySelector('h1').remove(); const nb = document.createElement('button'); nb.className = 'btn'; nb.textContent = '♻ Gerar novo link de convite'; nb.onclick = guard(async () => { if (await confirmBox('O link antigo deixará de funcionar. Continuar?')) { const r = await api('POST', `campaigns/${id}/invite`); copy(inviteURL(r.invite)); } }); tb.firstElementChild.append(nb); }
    window.scrollTo(0, sc);
  }
  app.onclick = guard(async e => { const t = e.target.closest('button'); if (!t) return;
    if (t.dataset.tab) { tab = t.dataset.tab; sessionStorage['mt' + id] = tab; draw(); }
    else if (t.id === 'inv') { const c = await api('GET', 'campaigns/' + id); copy(inviteURL(c.invite)); }
    else if (t.id === 'dt') openDiceTray(id);
    else if (t.dataset.ok) { await api('PUT', `campaigns/${id}/members/${t.dataset.ok}`, { status: 'active' }); }
    else if (t.dataset.kick) { if (await confirmBox('Remover este jogador da campanha?')) await api('DELETE', `campaigns/${id}/members/${t.dataset.kick}`); }
    else if (t.dataset.view) { const c = ctx.chars.find(x => x.id == t.dataset.view); const d = c.data;
      modal(`<div class="row"><h2 style="flex:1">${esc(c.name)} <span class="muted small">(${esc(c.player_name)})</span></h2></div><p class="muted">${esc(d.description)}</p><div class="row">${(d.info || []).map(i => `<span class="tag">${esc(i.label)}: ${esc(i.value)}</span>`).join('')}</div><div class="grid g2" style="margin-top:12px"><div>${resBars(d)}<h3 class="sec">${esc(sys.labels.attributes)}</h3>${(d.attributes || []).map(a => `<span class="tag">${esc(a.name)} <b>${a.value}</b></span> `).join('')}<h3 class="sec">${esc(sys.labels.skills)}</h3>${(d.skills || []).map(a => `<span class="tag">${esc(a.name)} <b>${a.value}</b></span> `).join('')}</div><div><h3>${esc(sys.labels.abilities)}</h3>${(d.abilities || []).map(a => `<p><b>${esc(a.name)}</b> <span class="muted small">${esc(a.kind || '')} ${esc(a.cost || '')}</span><br>${esc(a.desc || '')}</p>`).join('') || '—'}<h3>${esc(sys.labels.items)}</h3>${(d.items || []).map(a => `<div>${esc(a.qty)}× ${esc(a.name)} <span class="muted small">${esc(a.desc || '')}</span></div>`).join('') || '—'}</div></div><h3 class="sec">Anotações</h3><p>${esc(d.notes)}</p>`, true); } });
  app.onchange = guard(async e => { const t = e.target; if (t.dataset.pm) await api('PUT', `campaigns/${id}/members/${t.dataset.u}`, { [t.dataset.pm]: t.checked ? 1 : 0 }); });
  draw();
});

/* ===== Settings ===== */
route(/^\/settings$/, async app => {
  const st = S.me.settings || {}; const rolls = await api('GET', 'rolls');
  app.innerHTML = `<h1>Configurações da conta</h1><div class="grid g2"><div class="card col"><h3>Perfil</h3><div><label>Nome de jogador</label><input id="nm" value="${esc(S.me.name)}"></div><div><label>E-mail</label><input value="${esc(S.me.email)}" disabled></div>
  <label class="switch"><input type="checkbox" id="th" ${(st.theme || 'dark') === 'dark' ? 'checked' : ''}> Tema escuro</label>
  <label class="switch"><input type="checkbox" id="an" ${st.dice_animation !== false ? 'checked' : ''}> Animação dos dados</label>
  <label class="switch"><input type="checkbox" id="rm" ${st.reduce_motion ? 'checked' : ''}> Reduzir animações</label>
  <label class="switch"><input type="checkbox" id="nt" ${st.notifications !== false ? 'checked' : ''}> Avisar quando alguém rolar dados</label>
  <button class="btn pri" id="sv">Salvar</button></div>
  <div class="card col"><h3>Alterar senha</h3><input type="password" id="op" placeholder="Senha atual"><input type="password" id="np" placeholder="Nova senha (mín. 6)"><button class="btn" id="pw">Alterar senha</button><hr style="width:100%;border-color:var(--line)"><button class="btn" id="lo">Sair da conta</button><button class="btn dng" id="dl">Excluir minha conta</button></div></div>
  <div class="card sec"><div class="row"><h3 style="flex:1">Meu histórico de rolagens</h3><button class="btn sm" id="cr">Limpar rolagens pessoais</button></div><div class="feed" style="max-height:360px">${rolls.map(rollItemHTML).join('') || '<p class="muted">Sem rolagens.</p>'}</div></div>`;
  $('#sv').onclick = guard(async () => { S.me = await api('PUT', 'me', { name: $('#nm').value, settings: { theme: $('#th').checked ? 'dark' : 'light', dice_animation: $('#an').checked, reduce_motion: $('#rm').checked, notifications: $('#nt').checked } }); applyTheme(); renderNav(); toast('Configurações salvas'); });
  $('#pw').onclick = guard(async () => { await api('PUT', 'me', { old_password: $('#op').value, new_password: $('#np').value }); toast('Senha alterada'); $('#op').value = $('#np').value = ''; });
  $('#lo').onclick = guard(async () => { await api('POST', 'logout'); S.me = null; location.hash = '#/'; router(); });
  $('#cr').onclick = guard(async () => { await api('DELETE', 'rolls'); router(); });
  $('#dl').onclick = guard(async () => { if (await confirmBox('Excluir sua conta e todas as suas fichas? Isso não pode ser desfeito.')) { await api('DELETE', 'me'); S.me = null; location.hash = '#/'; router(); } });
});

/* ===== boot ===== */
(async function () {
  S.systems = await api('GET', 'systems').catch(() => []); S.systems.forEach(s => S.sys[s.id] = s);
  try { S.me = await api('GET', 'me'); } catch { S.me = null; }
  applyTheme(); router();
})();
