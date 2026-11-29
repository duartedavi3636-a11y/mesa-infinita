'use strict';
/* ===== Biblioteca de conteúdo do sistema (pública) ===== */
route(/^\/library(?:\?sys=(\w+))?$/, async (app, sysId) => {
  sysId = sysId && S.sys[sysId] ? sysId : (sessionStorage.libsys && S.sys[sessionStorage.libsys] ? sessionStorage.libsys : S.systems[0].id);
  let q = '', cat = '';
  const render = async () => {
    sessionStorage.libsys = sysId; setSys(sysId); const sys = S.sys[sysId], cr = sys.creation || {}; app.style.setProperty('--sys', sys.color);
    const lib = await getLib(sysId); const cats = [...new Set(lib.map(e => e.cat))];
    const list = lib.filter(e => (!cat || e.cat === cat) && (!q || (e.name + ' ' + (e.desc || '') + ' ' + (e.school || '')).toLowerCase().includes(q))).slice(0, 120);
    const extra = cr.kind === 'ordem' ? `<div class="card sec"><h3>Classes e origens</h3><div class="grid g2">${Object.keys(cr.classes).map(c => `<div class="ab-card"><b>${esc(c)}</b><div class="small muted">PV ${cr.classes[c].hp[0]}+VIG (+${cr.classes[c].hp[1]}+VIG/NEX) · PE ${cr.classes[c].pe[0]}+PRE · SAN ${cr.classes[c].san[0]} (+${cr.classes[c].san[1]})</div><div class="small">Trilhas: ${esc(cr.classes[c].tracks.join(', '))}</div></div>`).join('')}</div><details class="more"><summary>26 origens</summary>${cr.origins.map(o => `<div class="small"><b>${esc(o[0])}</b>: ${o[1].length ? esc(o[1].join(' e ')) : '2 à escolha do mestre'} · ${esc(o[2])}</div>`).join('')}</details></div>`
      : (cr.classes ? `<div class="card sec"><h3>Classes</h3><p>${esc(Object.keys(cr.classes).join(' · '))}</p></div>` : '');
    app.innerHTML = `<h1>Biblioteca de conteúdo</h1><div class="tabs">${S.systems.map(s => `<button class="${s.id === sysId ? 'on' : ''}" data-s="${s.id}">${s.icon} ${esc(s.name)}</button>`).join('')}</div>
    <p class="hint">${esc(AB_NOTE[sysId] || '')}</p><div class="searchrow"><input id="q" placeholder="Buscar…" value="${esc(q)}"><select id="cat"><option value="">Todas as categorias</option>${cats.map(c => `<option ${c === cat ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select></div>
    ${list.map(e => `<div class="ab-card"><h3>${esc(e.name)}</h3><div class="row" style="gap:6px"><span class="tag">${esc(e.cat)}</span>${e.school ? `<span class="tag">${esc(e.school)}</span>` : ''}</div><div class="kvg">${e.cost ? `<div class="kv"><div class="k">Custo</div><div class="v">${esc(e.cost)}</div></div>` : ''}${e.cast ? `<div class="kv"><div class="k">Execução</div><div class="v">${esc(e.cast)}</div></div>` : ''}${e.range ? `<div class="kv"><div class="k">Alcance</div><div class="v">${esc(e.range)}</div></div>` : ''}${e.duration ? `<div class="kv"><div class="k">Duração</div><div class="v">${esc(e.duration)}</div></div>` : ''}${e.dice ? `<div class="kv"><div class="k">Dados</div><div class="v"><b>${esc(e.dice)}</b></div></div>` : ''}${e.save ? `<div class="kv"><div class="k">Resistência</div><div class="v">${esc(e.save)}</div></div>` : ''}</div><p>${esc(e.desc)}</p>${e.note ? `<p class="hint">ℹ ${esc(e.note)}</p>` : ''}<p class="hint">Fonte: ${esc(e.source || '')}</p></div>`).join('') || '<div class="card"><p class="muted">Nenhum conteúdo carregado para este filtro.</p></div>'}${extra}`;
    app.querySelectorAll('[data-s]').forEach(b => b.onclick = () => { sysId = b.dataset.s; q = ''; cat = ''; render(); });
    $('#q', app).oninput = e => { q = e.target.value.toLowerCase(); const p = e.target.selectionStart; render().then(() => { const i = $('#q', app); i.focus(); i.setSelectionRange(p, p); }); };
    $('#cat', app).onchange = e => { cat = e.target.value; render(); };
  };
  await render();
}, false);
