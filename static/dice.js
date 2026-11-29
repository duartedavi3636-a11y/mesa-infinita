'use strict';
/* ===== Dados 2D: formas por tipo, lançamento com quiques (Web Animations API, só transform/opacity) ===== */
const DICE_ALL = [2, 4, 6, 8, 10, 12, 20, 100];
const MAX_DICE = 100;
const DCOL = { 2: '#b08d57', 4: '#3b8de0', 6: '#3fb27f', 8: '#e0b13b', 10: '#e67e22', 12: '#8e5bd6', 20: '#c0392b', 100: '#17a2b8' };
const dieColor = f => (getComputedStyle(document.documentElement).getPropertyValue('--dc' + f).trim()) || DCOL[f];

/* contornos (viewBox 100×100) e linhas internas de cada dado */
const SHAPES = {
  2: { p: '<circle cx="50" cy="50" r="45"/>', i: '<circle cx="50" cy="50" r="34" fill="none"/>', ty: 51 },
  4: { p: '<path d="M50 5 L96 90 L4 90 Z"/>', i: '<path d="M50 5 L50 62 M96 90 L50 62 M4 90 L50 62" fill="none"/>', ty: 72 },
  6: { p: '<rect x="7" y="7" width="86" height="86" rx="16"/>', i: '<rect x="18" y="18" width="64" height="64" rx="9" fill="none"/>', ty: 51 },
  8: { p: '<path d="M50 3 L95 50 L50 97 L5 50 Z"/>', i: '<path d="M5 50 L95 50 M50 3 L28 50 L50 97 M50 3 L72 50 L50 97" fill="none"/>', ty: 52 },
  10: { p: '<path d="M50 3 L96 40 L50 97 L4 40 Z"/>', i: '<path d="M4 40 L96 40 M50 3 L30 40 L50 97 M50 3 L70 40 L50 97" fill="none"/>', ty: 58 },
  12: { p: '<path d="M50 4 L96 37 L79 93 L21 93 L4 37 Z"/>', i: '<path d="M50 24 L77 43 L67 75 L33 75 L23 43 Z M50 4 L50 24 M96 37 L77 43 M79 93 L67 75 M21 93 L33 75 M4 37 L23 43" fill="none"/>', ty: 54 },
  20: { p: '<path d="M50 3 L92 27 L92 73 L50 97 L8 73 L8 27 Z"/>', i: '<path d="M50 3 L50 22 M92 27 L74 38 M92 73 L74 62 M50 97 L50 78 M8 73 L26 62 M8 27 L26 38 M50 22 L74 38 L74 62 L50 78 L26 62 L26 38 Z" fill="none"/>', ty: 53 },
  100: { p: '<circle cx="50" cy="50" r="46"/>', i: '<circle cx="50" cy="50" r="37" fill="none" stroke-dasharray="5 4"/>', ty: 53 }
};
let _gradDone = false;
function ensureDefs() {
  if (_gradDone) return; _gradDone = true;
  const d = document.createElement('div'); d.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden';
  d.innerHTML = '<svg width="0" height="0"><defs><linearGradient id="dgl" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".42"/><stop offset=".5" stop-color="#fff" stop-opacity=".04"/><stop offset="1" stop-color="#000" stop-opacity=".38"/></linearGradient></defs></svg>';
  document.body.append(d);
}
/* SVG de um dado. val = texto do rosto (número) */
function dieSVG(faces, val) {
  const sh = SHAPES[faces] || SHAPES[6]; const big = String(val).length > 2 ? 26 : String(val).length > 1 ? 34 : 42;
  return `<svg viewBox="0 0 100 100" aria-hidden="true"><g class="dp" fill="var(--c)" stroke="rgba(0,0,0,.55)" stroke-width="3" stroke-linejoin="round">${sh.p}</g>
  <g fill="url(#dgl)" stroke="none" stroke-linejoin="round">${sh.p}</g><g class="di" stroke="rgba(255,255,255,.35)" stroke-width="1.6" stroke-linejoin="round">${sh.i}</g>
  <text class="dv" x="50" y="${sh.ty}" text-anchor="middle" dominant-baseline="central" font-size="${big}" font-weight="700">${val}</text></svg>`;
}
const dieStatic = (f, label) => `<span class="dstat" style="--c:${dieColor(f)}">${dieSVG(f, label === undefined ? 'd' + f : label).replace('class="dv"', 'class="dv sm"')}</span>`;

const rndInt = n => 1 + Math.floor(Math.random() * n);
const noMotion = () => !!(S.me && S.me.settings && (S.me.settings.reduce_motion || S.me.settings.dice_animation === false)) || (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);

/* quadros do lançamento: voa de fora da mesa, quica 3 vezes, desacelera e para */
function throwFrames(sx, sy, size, rot) {
  const h1 = size * (.55 + Math.random() * .35), h2 = h1 * .42, h3 = h2 * .4;
  const O = [0, .38, .52, .64, .74, .82, .9, 1], Y = [sy, 0, -h1, 0, -h2, 0, -h3, 0];
  const E = ['cubic-bezier(.45,0,.9,.55)', 'cubic-bezier(.1,.5,.5,1)', 'cubic-bezier(.5,0,.9,.5)', 'cubic-bezier(.1,.5,.5,1)', 'cubic-bezier(.5,0,.9,.5)', 'cubic-bezier(.1,.5,.5,1)', 'cubic-bezier(.5,0,.9,.5)', 'linear'];
  const squash = [1, 1.14, 1, 1.08, 1, 1.05, 1, 1];
  return O.map((o, i) => {
    const k = Math.pow(1 - o, 1.7), x = sx * k, r = rot * Math.pow(1 - o, 1.5);
    return { offset: o, transform: `translate3d(${x.toFixed(1)}px,${Y[i].toFixed(1)}px,0) rotate(${r.toFixed(1)}deg) scale(${(2 - squash[i]).toFixed(2)},${squash[i]})`, easing: E[i] };
  });
}
function faceTumble(el, f, finalV, total, show) {
  let t = 0, d = 55; const txt = el.querySelector('.dv');
  (function step() { if (!el.isConnected) return; if (t >= total * .8) { show(txt, finalV); return; } show(txt, rndInt(f === 2 ? 2 : f === 100 ? 100 : f)); d *= 1.13; t += d; setTimeout(step, d); })();
}
const faceText = (f, v) => (f === 10 && false) ? v : v;

/* Lança os dados em `stage`. Resolve quando todos pararam. */
function playDice(stage, r, opts) {
  ensureDefs(); opts = opts || {};
  const all = []; r.dice.forEach(g => g.values.forEach(v => all.push({ f: g.faces, v })));
  const n = all.length, size = opts.size || (n <= 4 ? 92 : n <= 10 ? 76 : n <= 24 ? 62 : n <= 60 ? 46 : 34);
  stage.innerHTML = `<div class="table"><div class="field" style="--sz:${size}px">${all.map((d, i) => `<div class="d2d" data-i="${i}" style="--c:${dieColor(d.f)}"><div class="body">${dieSVG(d.f, d.f === 100 || n > 30 ? '' : '?')}</div><i class="sh"></i></div>`).join('')}</div></div>`;
  const field = stage.querySelector('.field'), els = [...field.children]; const skip = noMotion() || !els[0].animate;
  const settle = () => els.forEach((el, i) => { const d = all[i]; const t = el.querySelector('.dv'); t.textContent = d.v; el.classList.add('done');
    if (d.f === 20 && d.v === 20 || d.v === d.f && d.f > 2 && n <= 6) el.classList.add('crit'); if (d.v === 1 && d.f >= 4 && n <= 6) el.classList.add('fumble'); });
  if (skip) { settle(); return Promise.resolve(); }
  const fr = field.getBoundingClientRect(), W = Math.max(280, fr.width), anims = [];
  els.forEach((el, i) => {
    const rc = el.getBoundingClientRect(), fx = rc.left - fr.left, fy = rc.top - fr.top; const side = Math.random();
    let sx, sy;
    if (side < .5) { sx = -(fx + size + Math.random() * 90); sy = -(60 + Math.random() * 130); }       // entra pela esquerda
    else if (side < .8) { sx = (W - fx) + Math.random() * 90; sy = -(60 + Math.random() * 130); }       // entra pela direita
    else { sx = (Math.random() - .5) * W * .6; sy = -(fy + size + 80 + Math.random() * 60); }            // cai do alto
    const dur = 1350 + Math.random() * 450, delay = Math.min(i * (n > 30 ? 6 : 55), 900), rot = (Math.random() < .5 ? -1 : 1) * (540 + Math.random() * 720);
    const a = el.querySelector('.body').animate(throwFrames(sx, sy, size, rot), { duration: dur, delay, fill: 'both' }); anims.push(a);
    el.querySelector('.sh').animate([{ opacity: .15, transform: 'scale(.4)' }, { opacity: .15, offset: .36 }, { opacity: .55, transform: 'scale(1)', offset: 1 }], { duration: dur, delay, fill: 'both' });
    if (n <= 30) faceTumble(el, all[i].f, all[i].v, dur, (txt, v) => { txt.textContent = v; });
    el.style.visibility = 'hidden'; setTimeout(() => { el.style.visibility = ''; }, delay);
  });
  return Promise.all(anims.map(a => a.finished.catch(() => 0))).then(() => { settle(); return new Promise(res => setTimeout(res, 220)); });
}

/* detalhamento: cada dado, soma, modificador, resultado final e fórmula */
function rollFormula(r) {
  const parts = r.dice.map(g => `${g.values.length}d${g.faces}`); let f = parts.join('+');
  if (r.detail && r.detail.rule === 'ordem') f = r.detail.mode;
  return f + (r.modifier ? (r.modifier > 0 ? '+' : '−') + Math.abs(r.modifier) : '');
}
function rollBreakdown(r, o) {
  o = o || {}; const dt = r.detail || {}; let i = 0;
  const sum = r.dice.reduce((a, g) => a + g.values.reduce((x, y) => x + y, 0), 0);
  const list = r.dice.map(g => g.values.map(v => { i++; return `<span class="bd"><span class="muted">Dado ${i} <small>d${g.faces}</small></span> <b class="${v === g.faces && g.faces > 2 ? 'max' : v === 1 && g.faces > 2 ? 'min' : ''}">${v}</b></span>`; }).join('')).join('');
  let extra = dt.level ? `<div class="xtra ok">${esc(dt.level)} <span class="muted">(alvo ${dt.target})</span></div>` : dt.note ? `<div class="xtra warn">${esc(dt.note)}</div>` : '';
  if (dt.kept !== undefined) extra = `<div class="xtra">${esc(dt.mode)} → fica o ${dt.kept} ${dt.note ? '· ' + esc(dt.note) : ''}</div>`;
  if (dt.exploded) extra = '<div class="xtra warn">💥 Explodiu: rolou de novo e somou</div>';
  const keptNote = dt.kept !== undefined ? `<div class="line"><span>Dado considerado</span><b>${dt.kept}</b></div>` : `<div class="line"><span>Soma dos dados</span><b>${sum}</b></div>`;
  return `<div class="bdwrap">${o.title ? `<div class="bdt">${esc(o.title)}</div>` : ''}<div class="bdformula">${esc(rollFormula(r))}</div><div class="bdlist">${list}</div>${keptNote}
  <div class="line"><span>Modificador</span><b>${r.modifier ? (r.modifier > 0 ? '+' : '−') + Math.abs(r.modifier) : '0'}</b></div><div class="final"><span>Resultado final</span><b>${r.total}</b></div>${extra}</div>`;
}

/* animação em tela cheia (fichas, habilidades, campanha) */
function animateRoll(r) {
  return new Promise(resolve => {
    const ov = document.createElement('div'); ov.className = 'overlay';
    const who = [r.character_name, r.label].filter(Boolean).join(' — ');
    ov.innerHTML = `<div class="ovbox"><div class="ovhead">${esc(who)}</div><div class="stage"></div><div class="ovres"></div><button class="btn pri" data-close style="display:none">Fechar</button></div>`;
    document.body.append(ov); let done = false; const close = () => { if (done) return; done = true; ov.remove(); resolve(); };
    ov.addEventListener('click', e => { if (e.target === ov || e.target.closest('[data-close]')) close(); });
    const n = r.dice.reduce((a, g) => a + g.values.length, 0);
    playDice(ov.querySelector('.stage'), r).then(() => { ov.querySelector('.ovres').innerHTML = rollBreakdown(r); ov.querySelector('[data-close]').style.display = ''; if (n <= 10) setTimeout(close, 6500); });
  });
}
async function doRoll(req) { const res = await api('POST', 'rolls', req); await animateRoll(res); return res; }

/* ---------- parser de expressões (até 100 dados) ---------- */
function parseExpr(s) {
  s = String(s || '').replace(/\s+/g, '').toLowerCase().replace(/−/g, '-'); if (!s) throw new Error('Digite uma expressão, ex.: 2d20+5');
  if (!/^[+-]?(\d*d\d+|\d+)([+-](\d*d\d+|\d+))*$/.test(s)) throw new Error('Expressão inválida. Use algo como 2d20+5 ou 3d6+2.');
  const groups = {}; let mod = 0, total = 0;
  for (const m of s.matchAll(/([+-]?)(?:(\d*)d(\d+)|(\d+))/g)) {
    const sign = m[1] === '-' ? -1 : 1;
    if (m[3]) { const f = Number(m[3]), n = Number(m[2] || 1); if (!DICE_ALL.includes(f)) throw new Error('Dado d' + f + ' não existe aqui (use d2, d4, d6, d8, d10, d12, d20, d100).'); if (sign < 0) throw new Error('Dados negativos não são suportados.'); groups[f] = (groups[f] || 0) + n; total += n; }
    else mod += sign * Number(m[4]);
  }
  if (total < 1) throw new Error('Inclua ao menos um dado.'); if (total > MAX_DICE) throw new Error(`Máximo de ${MAX_DICE} dados por rolagem (você pediu ${total}).`);
  return { dice: Object.entries(groups).map(([f, n]) => ({ n, faces: Number(f) })), modifier: mod };
}
const exprFrom = (cnt, mod) => { const p = DICE_ALL.filter(f => cnt[f]).map(f => cnt[f] + 'd' + f).join('+'); return p ? p + (mod ? (mod > 0 ? '+' : '−') + Math.abs(mod) : '') : ''; };
function localRoll(req) {
  const vals = req.dice.map(g => ({ faces: g.faces, values: Array.from({ length: g.n }, () => rndInt(g.faces)) }));
  return { character_name: 'Visitante', label: req.label || 'Rolagem', dice: vals, modifier: req.modifier || 0, total: vals.flatMap(v => v.values).reduce((a, b) => a + b, 0) + (req.modifier || 0), detail: {}, created: new Date().toISOString(), player_name: 'Visitante' };
}

/* ---------- página: rolagem livre ---------- */
function openDiceTray(campId) { location.hash = '#/roll' + (campId ? '?c=' + campId : ''); }
route(/^\/roll(?:\?c=(\d+))?$/, async (app, campId) => {
  setSys(null);
  const camps = S.me ? (await api('GET', 'campaigns').catch(() => [])).filter(c => c.is_master || c.my_status === 'active') : [];
  const chars = S.me ? await api('GET', 'characters').catch(() => []) : [];
  const cnt = {}; let mod = 0, last = null;
  const total = () => DICE_ALL.reduce((a, f) => a + (cnt[f] || 0), 0);
  app.innerHTML = `<h1>Rolagem livre</h1><p class="muted">Monte qualquer rolagem: testes, ataques, dano, cura. Até ${MAX_DICE} dados por vez.</p>
  <div class="roll-grid"><div class="card"><div class="rdice">${DICE_ALL.map(f => `<div class="rd" data-f="${f}">${dieStatic(f)}<div class="rdc"><button class="btn sm ic" data-m="${f}">−</button><b data-c="${f}">0</b><button class="btn sm ic" data-p="${f}">＋</button></div></div>`).join('')}</div>
    <div class="row" style="margin-top:12px"><div style="width:110px"><label>Quantidade</label><input id="q" type="number" min="1" max="${MAX_DICE}" value="1"></div><div style="width:110px"><label>Tipo</label><select id="qt">${DICE_ALL.map(f => `<option value="${f}" ${f === 20 ? 'selected' : ''}>d${f}</option>`).join('')}</select></div><button class="btn" id="qa">＋ Adicionar</button><button class="btn sm" id="clr">Limpar</button></div>
    <div class="row" style="margin-top:12px"><div><label>Modificador</label><div class="row" style="flex-wrap:nowrap;gap:4px"><button class="btn ic" id="mm">−</button><input id="mod" type="number" value="0" style="width:84px;text-align:center"><button class="btn ic" id="mp">＋</button></div></div><div style="flex:1;min-width:150px"><label>Expressão</label><input id="ex" placeholder="3d12+5"></div></div>
    <div class="chips" style="margin-top:10px">${['1d20', '2d20', '1d12', '3d12', '4d6', '2d8+5', '3d10-2', '10d6', '100d100'].map(x => `<button class="btn sm" data-pre="${x}">${x.replace('-', '−')}</button>`).join('')}</div>
    ${S.me ? `<div class="row" style="margin-top:12px"><div style="flex:1;min-width:150px"><label>Personagem (opcional)</label><select id="chs"><option value="">—</option>${chars.map(c => `<option value="${c.id}">${esc(c.name)} · ${esc(S.sys[c.system].name)}</option>`).join('')}</select></div><div style="flex:1;min-width:150px"><label>Rolar em</label><select id="dst"><option value="">Rolagem pessoal</option>${camps.map(c => `<option value="${c.id}" ${c.id == campId ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></div><div style="flex:1;min-width:150px"><label>Nome da rolagem</label><input id="lbl" placeholder="Ataque, dano, cura…"></div></div>` : '<p class="muted small">Entre na sua conta para guardar as rolagens no histórico e rolar numa campanha.</p>'}
    <div class="row" style="margin-top:14px;align-items:center"><button class="btn pri big" id="go">🎲 Rolar <span id="fm"></span></button><span class="muted small" id="tot"></span></div></div>
  <div class="card"><div class="stage inline" id="stage"><div class="table"><div class="field idle"><p class="muted">Escolha os dados e role. Eles são lançados aqui na mesa.</p></div></div></div><div id="res"></div></div></div>
  <div class="card sec"><h3>Histórico</h3><div class="feed" id="hist" style="max-height:340px"></div></div>`;
  const q = s => $(s, app); const sync = (fromEx) => { DICE_ALL.forEach(f => q(`[data-c="${f}"]`).textContent = cnt[f] || 0); q('#mod').value = mod; const e = exprFrom(cnt, mod); if (!fromEx) q('#ex').value = e; q('#fm').textContent = e ? '(' + e + ')' : ''; q('#tot').textContent = total() ? `${total()}/${MAX_DICE} dados` : ''; };
  const bump = (f, dv) => { const nv = Math.max(0, (cnt[f] || 0) + dv); if (total() - (cnt[f] || 0) + nv > MAX_DICE) { toast(`Máximo de ${MAX_DICE} dados por rolagem.`, true); return; } cnt[f] = nv; sync(); };
  const hist = async () => { const box = q('#hist'); if (!S.me) { box.innerHTML = '<p class="muted small">Entre para ver o histórico.</p>'; return; } const rs = await api('GET', 'rolls'); box.innerHTML = rs.slice(0, 30).map(rollItemHTML).join('') || '<p class="muted">Sem rolagens ainda.</p>'; };
  app.onclick = e => { const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.p) bump(Number(b.dataset.p), 1); else if (b.dataset.m) bump(Number(b.dataset.m), -1);
    else if (b.dataset.pre) { try { const p = parseExpr(b.dataset.pre); for (const k in cnt) delete cnt[k]; p.dice.forEach(g => cnt[g.faces] = g.n); mod = p.modifier; sync(); } catch (er) { toast(er.message, true); } }
    else if (b.id === 'clr') { for (const k in cnt) delete cnt[k]; mod = 0; sync(); q('#res').innerHTML = ''; }
    else if (b.id === 'mm') { mod = Math.max(-999, mod - 1); sync(); } else if (b.id === 'mp') { mod = Math.min(999, mod + 1); sync(); }
    else if (b.id === 'qa') { const n = Math.max(1, Math.floor(Number(q('#q').value) || 1)); bump(Number(q('#qt').value), n); }
    else if (b.id === 'go') go(b); };
  q('#mod').oninput = e => { mod = Math.max(-999, Math.min(999, Math.round(Number(e.target.value) || 0))); sync(); };
  q('#ex').oninput = e => { try { const p = parseExpr(e.target.value); for (const k in cnt) delete cnt[k]; p.dice.forEach(g => cnt[g.faces] = g.n); mod = p.modifier; q('#ex').style.outline = ''; sync(true); } catch (er) { q('#ex').style.outline = e.target.value ? '2px solid var(--danger)' : ''; } };
  const go = guard(async b => {
    if (!total()) throw new Error('Escolha ao menos um dado.');
    const req = { dice: DICE_ALL.filter(f => cnt[f]).map(f => ({ n: cnt[f], faces: f })), modifier: mod, label: (S.me && q('#lbl').value) || exprFrom(cnt, mod) };
    b.disabled = true; q('#res').innerHTML = '';
    try { const r = S.me ? await api('POST', 'rolls', { ...req, campaign_id: q('#dst').value || null, character_id: q('#chs').value || null }) : localRoll(req); last = r;
      await playDice(q('#stage'), r, { size: undefined }); q('#res').innerHTML = rollBreakdown(r, { title: r.label }); if (S.me) hist(); } finally { b.disabled = false; }
  });
  sync(); hist();
}, false);
