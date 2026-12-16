// WORLD: THE LAST NATION — browser client. Shows state and sends player intentions;
// every rule, price and balance is decided by the server.
import { t, setLang, getLang, initialLang, LANGS, num, wcu, countryName, dateTime, resName } from './i18n.js';
import { WorldMap, flag } from './map.js';

const RES = ['oil', 'gas', 'wheat', 'rice', 'iron', 'copper', 'gold', 'lithium', 'steel', 'electronics'];
const RAW = RES.slice(0, 8);
const AVATARS = { globe: '🌍', eagle: '🦅', olive: '🫒', star: '⭐', anchor: '⚓', atom: '⚛️', wheat: '🌾', gear: '⚙️' };
const ICONS = {
  map: '<path d="M9 4 3 6v14l6-2 6 2 6-2V4l-6 2-6-2zm0 0v14m6-12v14" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/>',
  nation: '<path d="M5 21V4m0 0h11l-2 4 2 4H5" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/>',
  economy: '<path d="M4 20V10m6 10V4m6 16v-7m4 7H2" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>',
  rankings: '<path d="M8 21h8m-4-4v4M7 4h10v5a5 5 0 0 1-10 0V4zm0 2H4a3 3 0 0 0 3 4m10-4h3a3 3 0 0 1-3 4" fill="none" stroke="currentColor" stroke-width="1.7"/>',
  messages: '<path d="M4 5h16v11H9l-5 4V5z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/>',
  profile: '<circle cx="12" cy="8" r="4" fill="none" stroke="currentColor" stroke-width="1.7"/><path d="M4 21c1-4 4-6 8-6s7 2 8 6" fill="none" stroke="currentColor" stroke-width="1.7"/>',
};
const NAV = [['map', 'nav_map'], ['nation', 'nav_nation'], ['economy', 'nav_economy'], ['rankings', 'nav_rankings'], ['messages', 'nav_messages'], ['profile', 'nav_profile']];

const state = {
  me: null, world: null, ws: null, map: null, selected: null, mapView: '3d', mapMode: 'nations',
  marketRes: 'oil', econTab: 'market', rankCat: 'world_champion', rankCont: '', chatTab: 'global', authMode: 'login', quote: null,
};
const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const cname = (iso2, fallback) => countryName(iso2, fallback);
const kindLabel = (k) => k.startsWith('facility:') ? t('k_facility', { res: resName(k.slice(9)) }) : t('k_' + k);
const stars = (n) => '★'.repeat(n) + '<span class="muted">' + '★'.repeat(Math.max(0, 3 - n)) + '</span>';
const toCenti = (v) => Math.round(parseFloat(String(v).replace(',', '.')) * 100);

// ---------- API ----------
async function api(method, path, body) {
  let r;
  try {
    r = await fetch(path, {
      method, credentials: 'same-origin',
      headers: method === 'GET' ? {} : { 'Content-Type': 'application/json' },
      body: method === 'GET' ? undefined : JSON.stringify(body ?? {}),
    });
  } catch { throw new Error(t('err_network')); }
  const data = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error(data.message || r.statusText); e.code = data.error; e.status = r.status; throw e; }
  return data;
}

function toast(msg, kind = '') {
  const el = document.createElement('div');
  el.className = 'toast ' + kind; el.textContent = msg;
  $('#toasts').append(el);
  setTimeout(() => el.remove(), 4500);
}

// ---------- shell ----------
function renderShell() {
  const route = (location.hash.slice(2) || 'map').split('/')[0];
  const unread = state.me?.unread ? `<span class="badge">${num(state.me.unread)}</span>` : '';
  $('#nav').innerHTML = NAV.map(([k, label]) => `<a href="#/${k}" class="${route === k ? 'active' : ''}">${t(label)}${k === 'messages' ? unread : ''}</a>`).join('');
  $('#bottomnav').innerHTML = NAV.map(([k, label]) => `<a href="#/${k}" class="${route === k ? 'active' : ''}"><svg viewBox="0 0 24 24">${ICONS[k]}</svg>${t(label)}${k === 'messages' ? unread : ''}</a>`).join('');
  $('#langSel').innerHTML = Object.entries(LANGS).map(([k, v]) => `<option value="${k}" ${k === getLang() ? 'selected' : ''}>${v.name}</option>`).join('');
  $('#authArea').innerHTML = state.me
    ? `<a class="btn sm" href="#/profile">${AVATARS[state.me.avatar] ?? '🌍'} ${esc(state.me.displayName)}</a>`
    : `<a class="btn sm primary" href="#/login">${t('login')}</a>`;
  updateTickInfo();
}
function updateTickInfo() {
  const w = state.world;
  if (!w) return;
  const left = Math.max(0, Math.round((w.nextTickAt - Date.now()) / 1000));
  const mm = Math.floor(left / 60), ss = String(left % 60).padStart(2, '0');
  const hc = $('#hudClock'); if (hc) hc.textContent = gameClock(w.tick);
  const hn = $('#hudNext'); if (hn) hn.textContent = `${t('next_tick')} ${num(mm)}:${ss}`;
  $('#tickinfo').textContent = `${t('tick')} ${num(w.tick)} · ${t('next_tick')} ${num(mm)}:${ss} · ${num(w.players)} ${t('players')} · ${num(w.online)} ${t('online')}`;
}
setInterval(() => { updateTickInfo(); updateCooldowns(); }, 1000);

async function loadMe() {
  state.me = (await api('GET', '/api/session')).user;
  if (state.me && state.me.language && state.me.language !== getLang() && !localStorage.getItem('wtln_lang_manual')) setLang(state.me.language);
}
async function loadWorld() { state.world = await api('GET', '/api/world'); }

// ---------- realtime ----------
let wsRetry = 1000;
function connectWs() {
  if (!state.me || state.ws) return;
  const ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws');
  state.ws = ws;
  ws.onopen = () => { wsRetry = 1000; };
  ws.onclose = () => { state.ws = null; if (state.me) setTimeout(connectWs, wsRetry = Math.min(30000, wsRetry * 2)); };
  ws.onmessage = async (ev) => {
    let m; try { m = JSON.parse(ev.data); } catch { return; }
    const route = (location.hash.slice(2) || 'map').split('/')[0];
    if (m.type === 'tick') {
      toast(`${t('tick')} ${num(m.tick)}`, 'ok');
      await loadWorld();
      if (['nation', 'country', 'economy', 'rankings', 'map'].includes(route)) render(true);
    } else if (m.type === 'chat') {
      if (route === 'messages' && state.chatTab === m.channel) appendChat(m.message);
    } else if (m.type === 'notify') {
      await loadMe(); renderShell();
      if (route === 'economy' || route === 'messages') render(true);
    } else if (m.type === 'trade') {
      if (route === 'economy' && state.econTab === 'market' && m.resource === state.marketRes) render(true);
    } else if (m.type === 'members') {
      if (route === 'map') { await loadWorld(); state.map?.setData(state.world.countries, state.me?.country?.iso2); }
    }
  };
}

// ---------- router ----------
async function render(soft = false) {
  const parts = (location.hash.slice(2) || 'map').split('/');
  const route = parts[0];
  const view = $('#view');
  renderShell();
  if (!soft) { state.map?.destroy(); state.map = null; }
  view.classList.toggle('full', route === 'map');
  try {
    if (route === 'map') await viewMap(soft);
    else if (route === 'country') await viewCountry(parts[1]);
    else if (route === 'nation') {
      if (!state.me) return viewAuth();
      if (!state.me.country) { view.innerHTML = `<div class="panel"><h1>${t('nav_nation')}</h1><p>${t('join_first')}</p><a class="btn gold" href="#/map">${t('nav_map')}</a></div>`; return; }
      await viewCountry(state.me.country.iso2);
    }
    else if (route === 'economy') { if (!state.me) return viewAuth(); await viewEconomy(); }
    else if (route === 'rankings') await viewRankings();
    else if (route === 'messages') { if (!state.me) return viewAuth(); await viewMessages(); }
    else if (route === 'profile') { if (!state.me) return viewAuth(); await viewProfile(); }
    else if (route === 'login') viewAuth();
    else location.hash = '#/map';
  } catch (e) {
    view.innerHTML = `<div class="panel"><p class="neg">${esc(e.message)}</p></div>`;
  }
  applyBars(view);
}
function applyBars(root) {
  root.querySelectorAll('[data-w]').forEach(el => { el.style.width = Math.max(0, Math.min(100, Number(el.dataset.w))) + '%'; });
}
const bar = (v, cls = '') => `<div class="bar ${cls}"><i data-w="${Number(v) || 0}"></i></div>`;

// ---------- map view: full-screen command screen ----------
const RES_ICON = {
  oil: '<path d="M12 3c3 4 6 7.5 6 11a6 6 0 0 1-12 0c0-3.5 3-7 6-11z"/>',
  gas: '<path d="M12 3c1 3 5 5 5 10a5 5 0 0 1-10 0c0-2 1-3.5 2-4.5 0 2 1 3 2 3 0-3-1-5 1-8.5z"/>',
  wheat: '<path d="M12 21V8m0 3c-2-1-3-3-3-5 2 1 3 3 3 5zm0 0c2-1 3-3 3-5-2 1-3 3-3 5zm0 4c-2-1-3-3-3-5 2 1 3 3 3 5zm0 0c2-1 3-3 3-5-2 1-3 3-3 5z"/>',
  rice: '<path d="M4 12h16a8 8 0 0 1-16 0zm4-3c0-2 2-3 4-3s4 1 4 3"/>',
  iron: '<path d="M4 16l3-7h10l3 7z"/>',
  copper: '<path d="M6 6h12v4H6zm2 4v8m8-8v8M6 18h12"/>',
  gold: '<path d="M3 17l3-6h5l3 6zm7-6 2-4h5l3 6h-7"/>',
  lithium: '<path d="M8 5h8v16H8zm2-2h4v2h-4zm2 6-2 4h4l-2 4"/>',
  steel: '<path d="M5 5h14v3h-5v8h5v3H5v-3h5V8H5z"/>',
  electronics: '<path d="M7 7h10v10H7zM10 3v4m4-4v4m-4 10v4m4-4v4M3 10h4m-4 4h4m10-4h4m-4 4h4"/>',
};
const resIcon = (r) => `<svg viewBox="0 0 24 24" class="ri ri-${r}">${RES_ICON[r]}</svg>`;
const MODES = [
  ['nations', '<path d="M5 21V4m0 0h11l-2 4 2 4H5"/>'],
  ['power', '<path d="M4 20h16M6 16l4-6 4 3 5-8"/>'], ['members', '<circle cx="9" cy="8" r="3"/><path d="M3 19c1-3 3-5 6-5s5 2 6 5m1-11a3 3 0 1 1 0 6m2 5c-.3-1.5-1-2.7-2-3.6"/>'],
  ['stability', '<path d="M12 3l8 4v5c0 5-3.5 8-8 9-4.5-1-8-4-8-9V7z"/>'], ['continent', '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c-3 3-3 15 0 18m0-18c3 3 3 15 0 18"/>'],
];

async function viewMap(soft) {
  const view = $('#view');
  if (state.me?.country) {
    try { state.nation = await api('GET', '/api/countries/' + state.me.country.iso2); } catch { state.nation = null; }
  } else state.nation = null;
  if (soft && state.map) {
    renderHudTop(); renderNations(); renderCard();
    state.map.setData(state.world.countries, state.me?.country?.iso2);
    return;
  }
  view.innerHTML = `
  <div class="command">
    <div class="hud-top" id="hudTop"></div>
    <div class="mapcanvas" id="mapcanvas"><div class="mapmsg">${t('loading')}</div></div>
    <div class="hud-modes" id="hudModes"></div>
    <aside class="hud-nations" id="hudNations"></aside>
    <div class="hud-card" id="hudCard"></div>
    <div class="legend" id="legend"></div>
  </div>`;
  renderHudTop(); renderModes(); renderNations(); renderCard(); renderLegend();
  const map = new WorldMap($('#mapcanvas'), {
    onSelect: (c) => { state.selected = c.iso2; renderCard(); renderNations(); },
    onHover: (c, ev) => {
      const tip = $('#tooltip');
      if (!c || !ev) { tip.hidden = true; return; }
      tip.hidden = false;
      tip.textContent = `${flag(c.iso2)} ${cname(c.iso2, c.name)}${c.rank ? ' · #' + num(c.rank) : ''} · ${num(c.members)} ${t('citizens')}`;
      tip.style.left = (ev.clientX + 14) + 'px'; tip.style.top = (ev.clientY + 14) + 'px';
    },
  });
  state.map = map;
  map.view = state.mapView; map.mode = state.mapMode;
  map.labelName = (c) => cname(c.iso2, c.name);
  try {
    await map.ready;
    map.setData(state.world.countries, state.me?.country?.iso2);
    if (state.selected) map.select(state.selected, true);
    else if (state.me?.country) { const c = state.world.countries.find(x => x.iso2 === state.me.country.iso2); if (c) map.flyTo(c.lon, c.lat); }
  } catch (e) {
    console.error('map', e);
    $('#mapcanvas').innerHTML = `<div class="mapmsg">${t('map_offline')}</div>`;
  }
}

function gameClock(tick) {
  const h = new Intl.NumberFormat(LANGS[getLang()].locale, { minimumIntegerDigits: 2 }).format(tick % 24);
  return t('game_day', { d: num(Math.floor(tick / 24) + 1), h });
}
function renderHudTop() {
  const el = $('#hudTop'); if (!el) return;
  const w = state.world, n = state.nation, me = state.me;
  const chip = (icon, value, label, cls = '') => `<div class="hchip ${cls}" title="${esc(label)}">${icon}<b>${value}</b><span>${esc(label)}</span></div>`;
  const svg = (p) => `<svg viewBox="0 0 24 24" class="ri">${p}</svg>`;
  let left = '';
  if (n) {
    left = `<a class="hnation" href="#/nation">${flag(n.iso2)}<span>${esc(cname(n.iso2, n.name))}</span></a>
      ${chip(svg('<path d="M3 10h18M5 10v8m4-8v8m6-8v8m4-8v8M3 20h18M12 3l9 5H3z"/>'), num(n.treasury.balance / 100, 0), t('treasury'))}
      ${chip(svg(MODES[3][1]), num(n.indices.stability, 0), t('stability'))}
      ${chip(svg(MODES[1][1]), n.ranking ? '#' + num(n.ranking.rank) : '—', t('rank'))}
      ${chip(svg(MODES[2][1]), num(n.members), t('citizens'))}
      <span class="hsep"></span>
      ${RES.map(r => chip(resIcon(r), num(n.stockpile[r]), resName(r) + ' — ' + t('stockpile'))).join('')}`;
  } else {
    left = `<span class="hnation">${t('market')}</span>${w.resources.map(r => chip(resIcon(r.code), num(r.refPrice / 100, 0), resName(r.code) + ' — ' + t('ref_price') + ' (WCU)')).join('')}`;
  }
  el.innerHTML = `<div class="hscroll">${left}</div>
    <div class="hright">
      ${me ? chip(svg('<rect x="3" y="6" width="18" height="13" rx="2"/><path d="M16 12h5M3 9h18"/>'), num((me.wallet.balance - me.wallet.locked) / 100, 0), t('wallet') + ' (WCU)', 'gold') : ''}
      <div class="hclock"><b id="hudClock">${gameClock(w.tick)}</b><span id="hudNext"></span></div>
      <span class="live" title="${t('live_note')}">● ${t('live')}</span>
    </div>`;
  updateTickInfo();
}
function renderModes() {
  const el = $('#hudModes'); if (!el) return;
  const btn = (mode, icon, label) => `<button class="mbtn ${state.mapMode === mode ? 'active' : ''}" data-act="mode" data-v="${mode}" title="${esc(label)}" aria-label="${esc(label)}"><svg viewBox="0 0 24 24" class="ri">${icon}</svg></button>`;
  el.innerHTML = `
    <div class="mgroup">${MODES.map(([m, ic]) => btn(m, ic, t('color_by') + ': ' + t('mode_' + m))).join('')}</div>
    <div class="mgroup">${RAW.map(r => btn('res:' + r, RES_ICON[r], t('deposits') + ': ' + resName(r))).join('')}</div>
    <div class="mgroup"><button class="mbtn txt ${state.mapView === '3d' ? 'active' : ''}" data-act="view" data-v="3d">3D</button><button class="mbtn txt ${state.mapView === '2d' ? 'active' : ''}" data-act="view" data-v="2d">2D</button></div>
    <button class="mbtn txt nations-toggle" data-act="togglenations">${t('nations')}</button>`;
}
function renderLegend() {
  const el = $('#legend'); if (!el) return;
  const m = state.mapMode;
  if (m === 'nations') el.innerHTML = '';
  else if (m === 'continent') el.innerHTML = ['AF', 'AS', 'EU', 'NA', 'SA', 'OC'].map(c => `<i class="cdot c-${c}"></i>${t('cont_' + c)}`).join(' ');
  else if (m.startsWith('res:')) el.innerHTML = `${t('deposits')}: <b>${resName(m.slice(4))}</b><div class="ramp res"></div><div class="rampl"><span>0</span><span>★★★</span></div>`;
  else el.innerHTML = `${t('mode_' + m)}<div class="ramp ${m}"></div>`;
}
function renderNations() {
  const el = $('#hudNations'); if (!el) return;
  const q = (state.nationQuery ?? '').trim().toLowerCase();
  const f = state.nationFilter ?? 'all';
  let list = [...state.world.countries].sort((a, b) => (a.rank ?? 999) - (b.rank ?? 999));
  if (f === 'active') list = list.filter(c => c.members > 0);
  if (f === 'top') list = list.slice(0, 25);
  if (q) list = list.filter(c => c.name.toLowerCase().includes(q) || cname(c.iso2, c.name).toLowerCase().includes(q) || c.iso2.toLowerCase() === q);
  const mine = state.me?.country?.iso2;
  const listHtml = list.map(c => `<button class="nrow ${c.iso2 === state.selected ? 'sel' : ''} ${c.iso2 === mine ? 'mine' : ''}" data-act="pickn" data-iso="${c.iso2}">
      <span class="nf">${flag(c.iso2)}</span><span class="nn">${esc(cname(c.iso2, c.name))}</span>
      <span class="nm">${c.members ? '👤' + num(c.members) : ''}</span><span class="nr">#${c.rank ? num(c.rank) : '—'}</span></button>`).join('');
  const existing = $('#nsearch');
  if (existing) { $('#nlist').innerHTML = listHtml; el.querySelectorAll('[data-act=nfilter]').forEach(b => b.classList.toggle('active', b.dataset.v === f)); return; }
  el.innerHTML = `<div class="nhead"><b>${t('nations')}</b><span class="muted small">${num(state.world.countries.length)}</span></div>
    <input id="nsearch" type="search" placeholder="${t('search_country')}" autocomplete="off" value="${esc(state.nationQuery ?? '')}">
    <div class="tabs compact">${['all', 'top', 'active'].map(k => `<button data-act="nfilter" data-v="${k}" class="${f === k ? 'active' : ''}">${t('nf_' + k)}</button>`).join('')}</div>
    <div class="nlist" id="nlist">${listHtml}</div>`;
}
function renderCard() {
  const el = $('#hudCard'); if (!el) return;
  const c = state.selected ? state.world.countries.find(x => x.iso2 === state.selected) : null;
  const mine = state.me?.country?.iso2;
  if (!c) {
    el.innerHTML = state.me?.country ? '' : `<div class="cardbody"><p>${t('join_first')}</p></div>`;
    el.hidden = !!state.me?.country;
    return;
  }
  el.hidden = false;
  const isMine = c.iso2 === mine;
  const deps = Object.entries(c.endowment ?? {}).map(([r, l]) => `<span class="dep" title="${resName(r)}">${resIcon(r)}${'★'.repeat(l)}</span>`).join('');
  el.innerHTML = `<div class="cardbody">
    <button class="cardclose" data-act="closecard" aria-label="close">×</button>
    <div class="chead"><span class="cflag">${flag(c.iso2)}</span><div><b>${esc(cname(c.iso2, c.name))}</b>
      <div class="small muted">${isMine ? `<span class="gold">${t('your_nation')}</span> · ` : ''}${esc(c.capital)} · ${t('cont_' + c.continent)}</div></div></div>
    <div class="cstats">
      <div><span>${t('rank')}</span><b>${c.rank ? '#' + num(c.rank) : '—'}</b></div>
      <div><span>${t('power_index')}</span><b>${c.wpi != null ? num(c.wpi, 1) : '—'}</b></div>
      <div><span>${t('stability')}</span><b>${num(c.stability, 0)}</b></div>
      <div><span>${t('citizens')}</span><b>${num(c.members)}</b></div>
      <div><span>${t('population')}</span><b>${num(c.populationM, c.populationM < 1 ? 2 : 1)} ${t('million')}</b></div>
    </div>
    <div class="deps">${deps}</div>
    <div class="row">
      <a class="btn sm" href="#/country/${c.iso2}">${t('view_nation')}</a>
      ${!isMine ? `<button class="btn sm gold" data-act="join" data-iso="${c.iso2}">${state.me?.country ? t('change_nation') : t('join_nation')}</button>` : ''}
    </div></div>`;
}

// ---------- country view ----------
async function viewCountry(iso) {
  const c = await api('GET', '/api/countries/' + encodeURIComponent(iso));
  const me = state.me;
  const isMine = me?.country?.iso2 === c.iso2;
  const role = isMine ? me.role : null;
  const gov = Object.fromEntries(c.government.map(g => [g.role, g.username]));
  const tr = c.ranking;
  const hist = c.history;
  const spark = (key, cls) => {
    if (hist.length < 2) return '';
    const vals = hist.map(h => Number(h[key]));
    const mn = Math.min(...vals), mx = Math.max(...vals), span = mx - mn || 1;
    const d = vals.map((v, i) => `${i ? 'L' : 'M'}${(i / (vals.length - 1) * 100).toFixed(2)},${(38 - (v - mn) / span * 34).toFixed(2)}`).join(' ');
    return `<svg class="spark" viewBox="0 0 100 40" preserveAspectRatio="none"><path class="${cls}" d="${d}"/></svg>`;
  };
  const roleName = (r) => t(r);
  const work = isMine ? `
    <div class="panel"><h2>${t('work')}</h2><p class="small muted">${t('work_help')}</p>
      <div class="row">${RAW.filter(r => c.endowment[r] > 0).map(r => `<button class="btn" data-act="work" data-res="${r}" data-cool>${resName(r)} <span class="stars">${'★'.repeat(c.endowment[r])}</span></button>`).join('')}</div>
      <p class="small muted" id="workstatus"></p>
      <form data-form="donate" class="row"><div class="field"><label>${t('donate')} — ${t('amount_wcu')}</label><input name="amount" inputmode="decimal" required></div><button class="btn">${t('send')}</button></form>
      <p class="small muted">${t('wallet')}: ${wcu(me.wallet.balance - me.wallet.locked)} ${t('available')}</p>
    </div>` : '';
  const kinds = ['education', 'healthcare', 'infrastructure', 'technology', ...RAW.filter(r => c.endowment[r] > 0).map(r => 'facility:' + r), 'facility:steel', 'facility:electronics'];
  const govPanel = role ? `
    <div class="panel"><h2>${t('gov_panel')} <span class="chip">${t(role)}</span></h2>
      ${['president', 'minister_economy'].includes(role) ? `<form data-form="tax" class="row"><div class="field"><label>${t('set_tax')} (5–40 %)</label><input name="rate" type="number" min="5" max="40" value="${c.taxRate}"></div><button class="btn">${t('save')}</button></form>` : ''}
      ${role === 'president' ? `<form data-form="appoint" class="row">
          <div class="field"><label>${t('appoint')}</label><select name="role"><option value="minister_economy">${t('minister_economy')}</option><option value="minister_development">${t('minister_development')}</option></select></div>
          <div class="field"><label>${t('username')}</label><input name="username" placeholder="(${t('dismiss')})"></div><button class="btn">${t('save')}</button></form>` : ''}
      <form data-form="project" class="row">
        <div class="field"><label>${t('start_project')}</label><select name="kind" id="pkind">${kinds.map(k => `<option value="${k}">${kindLabel(k)}</option>`).join('')}</select></div>
        <button class="btn" type="button" data-act="quote">${t('quote')}</button><button class="btn gold">${t('start_project')}</button>
      </form>
      <div id="quotebox" class="small"></div>
      <div class="row u-mt"><a class="btn sm" href="#/economy">${t('market')} → ${t('act_country')}</a><button class="btn sm danger" data-act="resign">${t('resign')}</button></div>
    </div>` : '';
  const projects = `
    <div class="panel"><h2>${t('projects')}</h2>
      ${c.projects.length ? c.projects.map(p => `
        <div class="u-mb">
          <div class="row u-between"><b>${kindLabel(p.kind)}</b><span class="chip">${p.status === 'funding' ? t('funded') + ' ' + num(Math.floor(100 * (p.funded_money / p.cost_money + p.funded_steel / Math.max(1, p.cost_steel)) / 2)) + '%' : p.status === 'building' ? t('building') + ' · ' + t('completes_tick') + ' ' + num(p.completes_tick) : t('st_' + p.status)}</span></div>
          <div class="barrow"><span>WCU</span>${bar(100 * p.funded_money / p.cost_money, 'gold')}<span class="small">${num(p.funded_money / 100, 0)}/${num(p.cost_money / 100, 0)}</span></div>
          <div class="barrow"><span>${t('steel')}</span>${bar(100 * p.funded_steel / Math.max(1, p.cost_steel))}<span class="small">${num(p.funded_steel)}/${num(p.cost_steel)}</span></div>
          ${isMine && p.status === 'funding' ? `<form data-form="contribute" data-id="${p.id}" class="row">
            <div class="field"><label>WCU</label><input name="money" inputmode="decimal" placeholder="0"></div>
            <div class="field"><label>${t('steel')}</label><input name="steel" type="number" min="0" placeholder="0"></div>
            <div class="field"><label>&nbsp;</label><select name="source"><option value="player">${t('from_wallet')}</option>${role ? `<option value="treasury">${t('from_treasury')}</option>` : ''}</select></div>
            <button class="btn">${t('contribute')}</button></form>` : ''}
        </div>`).join('') : `<p class="empty">${t('no_projects')}</p>`}
    </div>`;
  $('#view').innerHTML = `
    <div class="hero"><span class="flag">${flag(c.iso2)}</span>
      <div><h1>${esc(cname(c.iso2, c.name))}</h1><div class="meta">${esc(c.capital)} · ${t('cont_' + c.continent)} · ${num(c.populationM, c.populationM < 1 ? 2 : 1)} ${t('million')} ${isMine ? `· <span class="gold">${t('your_nation')}${me.role ? ' — ' + t(me.role) : ''}</span>` : ''}</div></div>
      ${!isMine && me ? `<button class="btn gold u-msauto" data-act="join" data-iso="${c.iso2}">${me.country ? t('change_nation') : t('join_nation')}</button>` : ''}
      ${!me ? `<a class="btn gold u-msauto" href="#/login">${t('join_nation')}</a>` : ''}
    </div>
    <div class="kpis">
      <div class="kpi"><div class="label">${t('rank')}</div><div class="value">${tr ? '#' + num(tr.rank) : '—'}</div><div class="small muted">${t('power_index')} ${tr ? num(tr.wpi, 1) : '—'}</div></div>
      <div class="kpi"><div class="label">${t('treasury')}</div><div class="value">${num(c.treasury.balance / 100, 0)}</div><div class="small muted">WCU</div></div>
      <div class="kpi"><div class="label">${t('gdp_tick')}</div><div class="value">${num(c.gdpTick / 100, 0)}</div><div class="small muted">WCU</div></div>
      <div class="kpi"><div class="label">${t('stability')}</div><div class="value">${num(c.indices.stability, 0)}</div>${bar(c.indices.stability)}</div>
      <div class="kpi"><div class="label">${t('citizens')}</div><div class="value">${num(c.members)}</div><div class="small muted">${t('tax_rate')} ${num(c.taxRate)}%</div></div>
    </div>
    <div class="grid cols-2 u-mt">
      ${work}${govPanel}
      <div class="panel"><h2>${t('indices')}</h2>
        ${['technology', 'education', 'healthcare', 'infrastructure'].map(k => `<div class="barrow"><span>${t(k)}</span>${bar(c.indices[k])}<span>${num(c.indices[k], 0)}</span></div>`).join('')}
        ${tr ? `<h3 class="u-mt">${t('power_index')}</h3>${['economy', 'technology', 'development', 'welfare', 'diplomacy', 'infrastructure'].map(k => `<div class="barrow"><span>${t(k)}</span>${bar(tr[k], 'gold')}<span>${num(tr[k], 0)}</span></div>`).join('')}` : ''}
      </div>
      <div class="panel"><h2>${t('stockpile')}</h2><div class="scroll-x"><table class="table">
        <tr><th>${t('resource')}</th><th>${t('qty')}</th><th>${t('deposits')}</th><th>${t('facility')}</th></tr>
        ${RES.map(r => `<tr><td>${resName(r)}</td><td>${num(c.stockpile[r])}</td><td>${RAW.includes(r) ? `<span class="stars">${stars(c.endowment[r] ?? 0)}</span>` : '<span class="muted">—</span>'}</td><td>${num(c.facilities[r] ?? 0)}</td></tr>`).join('')}
      </table></div></div>
      ${projects}
      <div class="panel"><h2>${t('government')}</h2>
        <dl class="facts">${['president', 'minister_economy', 'minister_development'].map(r => `<dt>${roleName(r)}</dt><dd>${gov[r] ? esc(gov[r]) : `<span class="muted">${t('vacant')}</span>`}</dd>`).join('')}</dl>
        <p class="small muted u-mt">${t('interim_note')}</p>
        <h3 class="u-mt">${t('top_citizens')}</h3>
        ${c.topCitizens.length ? `<table class="table">${c.topCitizens.map((p, i) => `<tr><td>${num(i + 1)}</td><td>${esc(p.username)}</td><td>${num(p.contribution)}</td></tr>`).join('')}</table>` : `<p class="empty">${t('nothing_yet')}</p>`}
      </div>
      <div class="panel"><h2>${t('history')} <span class="small muted">${num(hist.length)} ${t('ticks')}</span></h2>
        <div class="small muted">${t('treasury')}</div>${spark('treasury', 'a')}
        <div class="small muted">${t('stability')}</div>${spark('stability', 'b')}
      </div>
    </div>`;
  state.countryEndow = c.endowment;
  updateCooldowns();
}

function updateCooldowns() {
  const btns = document.querySelectorAll('[data-cool]');
  if (!btns.length || !state.me) return;
  const left = Math.ceil((state.me.nextWorkAt - Date.now()) / 1000);
  btns.forEach(b => { b.disabled = left > 0; });
  const st = $('#workstatus');
  if (st) st.textContent = left > 0 ? `${t('rest')}: ${num(Math.floor(left / 60))}:${String(left % 60).padStart(2, '0')}` : t('ready');
}

// ---------- economy ----------
async function viewEconomy() {
  const tabs = `<div class="tabs"><button data-act="etab" data-v="market" class="${state.econTab === 'market' ? 'active' : ''}">${t('market')}</button><button data-act="etab" data-v="offers" class="${state.econTab === 'offers' ? 'active' : ''}">${t('offers')}</button></div>`;
  const me = state.me;
  const walletLine = `<div class="kpis u-mb">
    <div class="kpi"><div class="label">${t('wallet')}</div><div class="value">${num((me.wallet.balance - me.wallet.locked) / 100, 2)}</div><div class="small muted">WCU ${t('available')} · ${num(me.wallet.locked / 100, 2)} ${t('locked')}</div></div>
    ${RES.filter(r => me.inventory[r].qty > 0).map(r => `<div class="kpi"><div class="label">${resName(r)}</div><div class="value">${num(me.inventory[r].qty - me.inventory[r].locked)}</div><div class="small muted">${me.inventory[r].locked ? num(me.inventory[r].locked) + ' ' + t('locked') : ''}</div></div>`).join('')}
  </div>`;
  if (state.econTab === 'offers') return viewOffers(tabs + walletLine);
  const res = state.marketRes;
  const [book, orders] = await Promise.all([api('GET', '/api/market/' + res), api('GET', '/api/orders')]);
  const canNation = ['president', 'minister_economy'].includes(me.role);
  const priceList = state.world.resources;
  const orderRows = (list) => list.length ? `<table class="table"><tr><th>${t('resource')}</th><th></th><th>${t('price')}</th><th>${t('filled')}</th><th>${t('status')}</th><th></th></tr>
    ${list.map(o => `<tr><td>${resName(o.resource)}</td><td class="${o.side === 'buy' ? 'pos' : 'neg'}">${t(o.side)}</td><td>${num(o.price / 100, 2)}</td><td>${num(o.filled)}/${num(o.qty)}</td><td>${t('st_' + o.status)}</td>
      <td>${o.status === 'open' ? `<button class="btn sm" data-act="cancelorder" data-id="${o.id}">${t('cancel')}</button>` : ''}</td></tr>`).join('')}</table>` : `<p class="empty">${t('nothing_yet')}</p>`;
  $('#view').innerHTML = `${tabs}${walletLine}
    <div class="reslist">${priceList.map(r => `<button class="rescard ${r.code === res ? 'active' : ''}" data-act="res" data-v="${r.code}"><b>${resName(r.code)}</b><span>${num(r.refPrice / 100, 2)} WCU</span></button>`).join('')}</div>
    <div class="grid cols-2">
      <div class="panel"><h2>${resName(res)} <span class="small muted">${t('ref_price')} ${num(book.resource.ref_price / 100, 2)}</span></h2>
        <dl class="facts"><dt>${t('reserve_bid')}</dt><dd>${num(book.reserve.bid / 100, 2)}</dd><dt>${t('reserve_ask')}</dt><dd>${num(book.reserve.ask / 100, 2)}</dd><dt>${t('reserve_stock')}</dt><dd>${num(book.reserve.stock)}</dd></dl>
        <div class="book u-mt">
          <div><h3>${t('bids')}</h3><table class="table bid">${book.bids.map(b => `<tr><td>${num(b.price / 100, 2)}</td><td>${num(b.qty)}</td></tr>`).join('') || `<tr><td class="muted">—</td></tr>`}</table></div>
          <div><h3>${t('asks')}</h3><table class="table ask">${book.asks.map(b => `<tr><td>${num(b.price / 100, 2)}</td><td>${num(b.qty)}</td></tr>`).join('') || `<tr><td class="muted">—</td></tr>`}</table></div>
        </div>
        <h3 class="u-mt">${t('recent_trades')}</h3>
        ${book.trades.length ? `<table class="table">${book.trades.map(x => `<tr><td>${num(x.price / 100, 2)}</td><td>${num(x.qty)}</td><td class="small muted">${dateTime(x.created_at)}</td></tr>`).join('')}</table>` : `<p class="empty">${t('nothing_yet')}</p>`}
      </div>
      <div class="panel"><h2>${t('place_order')}</h2>
        <form data-form="order">
          <div class="row">
            <div class="field"><label>${t('act_as')}</label><select name="actAs"><option value="player">${t('act_player')}</option>${canNation ? `<option value="country">${t('act_country')}</option>` : ''}</select></div>
            <div class="field"><label>&nbsp;</label><select name="side" id="oside"><option value="buy">${t('buy')}</option><option value="sell">${t('sell')}</option></select></div>
          </div>
          <div class="row">
            <div class="field"><label>${t('qty')}</label><input name="qty" type="number" min="1" value="10" required></div>
            <div class="field"><label>${t('price')} (WCU)</label><input name="price" id="oprice" inputmode="decimal" value="${(book.reserve.ask / 100).toFixed(2)}" data-bid="${(book.reserve.bid / 100).toFixed(2)}" data-ask="${(book.reserve.ask / 100).toFixed(2)}" required></div>
          </div>
          <button class="btn primary">${t('place_order')}</button>
          <p class="small muted">${t('fee_note')}</p>
        </form>
        <h3 class="u-mt">${t('my_orders')}</h3>${orderRows(orders.mine)}
        ${canNation ? `<h3 class="u-mt">${t('national_orders')}</h3>${orderRows(orders.national)}` : ''}
      </div>
    </div>`;
  $('#oside').addEventListener('change', (e) => { const p = $('#oprice'); p.value = e.target.value === 'buy' ? p.dataset.ask : p.dataset.bid; });
}

async function viewOffers(head) {
  const list = await api('GET', '/api/contracts');
  const me = state.me.username;
  const asset = (r, q) => r ? `${num(q)} ${resName(r)}` : wcu(q);
  const assetSel = (name) => `<select name="${name}"><option value="">${t('money')}</option>${RES.map(r => `<option value="${r}">${resName(r)}</option>`).join('')}</select>`;
  const rows = (arr, incoming) => arr.length ? `<table class="table">${arr.map(c => `<tr>
      <td>${esc(incoming ? c.from_name : c.to_name)}</td><td>${t('you_give')}: ${asset(incoming ? c.ask_resource : c.give_resource, incoming ? c.ask_qty : c.give_qty)}</td>
      <td>${t('you_ask')}: ${asset(incoming ? c.give_resource : c.ask_resource, incoming ? c.give_qty : c.ask_qty)}</td><td>${t('st_' + c.status)}</td>
      <td>${c.status === 'pending' ? (incoming ? `<button class="btn sm primary" data-act="contract" data-id="${c.id}" data-v="accept">${t('accept')}</button> <button class="btn sm" data-act="contract" data-id="${c.id}" data-v="decline">${t('decline')}</button>` : `<button class="btn sm" data-act="contract" data-id="${c.id}" data-v="cancel">${t('cancel')}</button>`) : ''}</td></tr>`).join('')}</table>` : `<p class="empty">${t('nothing_yet')}</p>`;
  $('#view').innerHTML = `${head}
    <div class="grid cols-2">
      <div class="panel"><h2>${t('new_offer')}</h2>
        <form data-form="offer">
          <div class="field"><label>${t('to_player')}</label><input name="to" required autocomplete="off"></div>
          <div class="row"><div class="field"><label>${t('you_give')}</label>${assetSel('giveResource')}</div><div class="field"><label>${t('qty')}</label><input name="giveQty" inputmode="decimal" required></div></div>
          <div class="row"><div class="field"><label>${t('you_ask')}</label>${assetSel('askResource')}</div><div class="field"><label>${t('qty')}</label><input name="askQty" inputmode="decimal" required></div></div>
          <button class="btn primary">${t('send')}</button>
        </form>
      </div>
      <div class="panel"><h2>${t('incoming')}</h2>${rows(list.filter(c => c.to_name === me), true)}
        <h2 class="u-mt">${t('outgoing')}</h2>${rows(list.filter(c => c.from_name === me), false)}</div>
    </div>`;
}

// ---------- rankings ----------
async function viewRankings() {
  const cats = ['world_champion', 'strongest_economy', 'technology_leader', 'most_developed', 'best_diplomatic_network', 'highest_welfare'];
  const col = { world_champion: 'wpi', strongest_economy: 'economy', technology_leader: 'technology', most_developed: 'development', best_diplomatic_network: 'diplomacy', highest_welfare: 'welfare' }[state.rankCat];
  const r = await api('GET', '/api/rankings?category=' + state.rankCat);
  const mine = state.me?.country?.iso2;
  const rows = r.rows.filter(x => !state.rankCont || x.continent === state.rankCont);
  $('#view').innerHTML = `
    <h1>${t('rankings_title')}</h1>
    <div class="tabs">${cats.map(c => `<button data-act="rcat" data-v="${c}" class="${c === state.rankCat ? 'active' : ''}">${t(c)}</button>`).join('')}</div>
    <div class="row u-narrow"><select id="rcont"><option value="">${t('continent')}: *</option>${['AF', 'AS', 'EU', 'NA', 'SA', 'OC'].map(c => `<option value="${c}" ${state.rankCont === c ? 'selected' : ''}>${t('cont_' + c)}</option>`).join('')}</select></div>
    <p class="notice">${t('weights_note')}</p>
    <div class="panel scroll-x u-mt"><table class="table">
      <tr><th>#</th><th>${t('nation')}</th><th>${t(col === 'wpi' ? 'power_index' : col)}</th><th>${t('power_index')}</th><th>${t('continent')}</th></tr>
      ${rows.map((x, i) => `<tr class="click ${x.iso2 === mine ? 'mine' : ''}" data-act="goto" data-iso="${x.iso2}"><td>${num(i + 1)}</td><td>${flag(x.iso2)} ${esc(cname(x.iso2, x.name))}</td><td class="u-minw">${bar(x[col], col === 'wpi' ? 'gold' : '')}</td><td>${num(x.wpi, 1)}</td><td class="muted">${t('cont_' + x.continent)}</td></tr>`).join('')}
    </table></div>`;
  $('#rcont').addEventListener('change', (e) => { state.rankCont = e.target.value; render(true); });
}

// ---------- messages ----------
async function viewMessages() {
  const tabs = `<div class="tabs">${['global', 'country', 'notifications'].map(k => `<button data-act="ctab" data-v="${k}" class="${state.chatTab === k ? 'active' : ''}">${t(k === 'global' ? 'global_chat' : k === 'country' ? 'national_chat' : 'notifications')}${k === 'notifications' && state.me.unread ? `<span class="badge">${num(state.me.unread)}</span>` : ''}</button>`).join('')}</div>`;
  if (state.chatTab === 'notifications') {
    const list = await api('GET', '/api/notifications');
    $('#view').innerHTML = `${tabs}<div class="panel"><h2>${t('notifications')} <button class="btn sm" data-act="readall">${t('mark_read')}</button></h2>
      ${list.length ? list.map(n => `<div class="notif ${n.is_read ? '' : 'unread'}">${esc(notifText(n))}<div class="small muted">${dateTime(n.created_at)}</div></div>`).join('') : `<p class="empty">${t('nothing_yet')}</p>`}</div>`;
    return;
  }
  if (state.chatTab === 'country' && !state.me.country) { $('#view').innerHTML = `${tabs}<div class="panel"><p>${t('join_first')}</p></div>`; return; }
  const msgs = await api('GET', '/api/chat?channel=' + state.chatTab);
  $('#view').innerHTML = `${tabs}<div class="panel"><div class="chatlog" id="chatlog"></div>
    <form data-form="chat" class="row u-mt"><input name="body" maxlength="500" placeholder="${t('write_message')}" autocomplete="off" required><button class="btn primary u-noflex">${t('send')}</button></form></div>`;
  msgs.forEach(appendChat);
}
function appendChat(m) {
  const log = $('#chatlog'); if (!log) return;
  const el = document.createElement('div');
  el.className = 'msg' + (m.username === state.me?.username ? ' me' : '');
  el.innerHTML = `<b>${esc(m.username)}</b><time>${new Intl.DateTimeFormat(LANGS[getLang()].locale, { timeStyle: 'short' }).format(new Date(m.created_at))}</time><div>${esc(m.body)}</div>`;
  log.append(el); log.scrollTop = log.scrollHeight;
}
function notifText(n) {
  const d = n.data || {};
  switch (n.kind) {
    case 'order_fill': return t('n_order_fill', { qty: num(d.qty), res: resName(d.resource), price: num(d.price / 100, 2) });
    case 'role_assigned': return t('n_role_assigned', { role: t(d.role) });
    case 'project_completed': return t('n_project_completed', { kind: kindLabel(d.kind) });
    default: return t('n_' + n.kind);
  }
}

// ---------- profile ----------
async function viewProfile() {
  const [me, act] = [state.me, await api('GET', '/api/activity')];
  $('#view').innerHTML = `
    <div class="hero"><span class="flag">${AVATARS[me.avatar] ?? '🌍'}</span><div><h1>${esc(me.displayName)}</h1>
      <div class="meta">@${esc(me.username)} · ${me.country ? flag(me.country.iso2) + ' ' + esc(cname(me.country.iso2, me.country.name)) + ' · ' + t(me.role ?? 'citizen') : t('join_first')}</div>
      <div class="small muted">${t('member_since')} ${dateTime(me.createdAt)}</div></div>
      <button class="btn danger u-msauto" data-act="logout">${t('logout')}</button></div>
    <div class="kpis">
      <div class="kpi"><div class="label">${t('wallet')}</div><div class="value">${num(me.wallet.balance / 100, 2)}</div><div class="small muted">WCU</div></div>
      <div class="kpi"><div class="label">${t('contribution')}</div><div class="value">${num(me.stats.contribution)}</div></div>
      <div class="kpi"><div class="label">${t('trades')}</div><div class="value">${num(me.stats.trades)}</div></div>
      <div class="kpi"><div class="label">${t('shifts')}</div><div class="value">${num(me.stats.shifts)}</div></div>
    </div>
    <div class="grid cols-2 u-mt">
      <div class="panel"><h2>${t('profile')}</h2>
        <form data-form="profile">
          <div class="field"><label>${t('display_name')}</label><input name="displayName" value="${esc(me.displayName)}" maxlength="30"></div>
          <div class="field"><label>${t('avatar')}</label><select name="avatar">${Object.entries(AVATARS).map(([k, v]) => `<option value="${k}" ${me.avatar === k ? 'selected' : ''}>${v} ${k}</option>`).join('')}</select></div>
          <div class="field"><label>${t('language')}</label><select name="language">${Object.entries(LANGS).map(([k, v]) => `<option value="${k}" ${me.language === k ? 'selected' : ''}>${v.name}</option>`).join('')}</select></div>
          <div class="field"><label>${t('bio')}</label><textarea name="bio" maxlength="280" rows="3">${esc(me.bio)}</textarea></div>
          <button class="btn primary">${t('save')}</button>
        </form>
      </div>
      <div class="panel"><h2>${t('inventory')}</h2><table class="table">
        ${RES.map(r => `<tr><td>${resName(r)}</td><td>${num(me.inventory[r].qty)}</td><td class="small muted">${me.inventory[r].locked ? num(me.inventory[r].locked) + ' ' + t('locked') : ''}</td></tr>`).join('')}</table></div>
      <div class="panel"><h2>${t('activity')}</h2>
        ${act.length ? `<table class="table">${act.map(a => `<tr><td>${esc(a.kind.replaceAll('_', ' '))}</td><td class="small muted">${dateTime(a.created_at)}</td></tr>`).join('')}</table>` : `<p class="empty">${t('nothing_yet')}</p>`}</div>
    </div>`;
}

// ---------- auth ----------
function viewAuth() {
  const reg = state.authMode === 'register';
  $('#view').innerHTML = `<div class="panel authcard">
    <div class="brandline"><h1>WORLD: THE LAST NATION</h1><div>${t('brand_tag')}</div></div>
    <div class="tabs"><button data-act="amode" data-v="login" class="${!reg ? 'active' : ''}">${t('login')}</button><button data-act="amode" data-v="register" class="${reg ? 'active' : ''}">${t('register')}</button></div>
    <form data-form="${reg ? 'register' : 'login'}">
      ${reg ? `<div class="field"><label>${t('username')}</label><input name="username" autocomplete="username" required pattern="[A-Za-z0-9_]{3,20}"></div>
        <div class="field"><label>${t('email')}</label><input name="email" type="email" autocomplete="email" required></div>`
      : `<div class="field"><label>${t('login_or_email')}</label><input name="login" autocomplete="username" required></div>`}
      <div class="field"><label>${t('password')}</label><input name="password" type="password" minlength="8" autocomplete="${reg ? 'new-password' : 'current-password'}" required></div>
      <button class="btn primary u-wide">${reg ? t('register') : t('login')}</button>
    </form>
    <p class="small muted u-mt">${t('fictional_note')}</p></div>`;
}

// ---------- actions ----------
const actions = {
  async view(el) { state.mapView = el.dataset.v; state.map?.setView(state.mapView); document.querySelectorAll('[data-act=view]').forEach(b => b.classList.toggle('active', b === el)); },
  mode(el) { state.mapMode = el.dataset.v; state.map?.setMode(state.mapMode); renderModes(); renderLegend(); },
  pickn(el) { state.selected = el.dataset.iso; state.map?.select(state.selected); renderCard(); renderNations(); document.querySelector('.command')?.classList.remove('show-nations'); },
  nfilter(el) { state.nationFilter = el.dataset.v; renderNations(); },
  togglenations() { document.querySelector('.command')?.classList.toggle('show-nations'); },
  closecard() { state.selected = null; state.map?.select(null, false); renderCard(); renderNations(); },
  async join(el) {
    if (!state.me) { location.hash = '#/login'; return; }
    if (state.me.country && !confirm(t('confirm_move'))) return;
    await api('POST', '/api/me/country', { iso2: el.dataset.iso });
    await Promise.all([loadMe(), loadWorld()]);
    toast(t('joined', { name: cname(state.me.country.iso2, state.me.country.name) }), 'ok');
    location.hash = '#/nation';
  },
  goto(el) { location.hash = '#/country/' + el.dataset.iso; },
  async work(el) {
    const r = await api('POST', '/api/work', { resource: el.dataset.res });
    toast(t('produced', { n: num(r.produced), res: resName(r.resource), kept: num(r.kept), nation: num(r.nationShare) }), 'ok');
    await loadMe(); render(true);
  },
  async quote() {
    const kind = $('#pkind').value;
    const q = await api('GET', '/api/projects/quote?kind=' + encodeURIComponent(kind));
    $('#quotebox').innerHTML = `<dl class="facts"><dt>${t('quote')}</dt><dd>${wcu(q.costMoney, 0)} + ${num(q.costSteel)} ${t('steel')}</dd><dt>${t('build_time')}</dt><dd>${num(q.buildTicks)} ${t('ticks')}</dd><dt>${t('effect')}</dt><dd>${esc(q.effect)}</dd></dl>`;
  },
  async resign() { await api('POST', '/api/gov/resign'); await loadMe(); render(true); },
  etab(el) { state.econTab = el.dataset.v; render(true); },
  res(el) { state.marketRes = el.dataset.v; render(true); },
  async cancelorder(el) { await api('DELETE', '/api/orders/' + el.dataset.id); await loadMe(); render(true); },
  async contract(el) { await api('POST', `/api/contracts/${el.dataset.id}/${el.dataset.v}`); await loadMe(); render(true); },
  rcat(el) { state.rankCat = el.dataset.v; render(true); },
  ctab(el) { state.chatTab = el.dataset.v; render(true); },
  async readall() { await api('POST', '/api/notifications/read'); await loadMe(); render(true); },
  amode(el) { state.authMode = el.dataset.v; viewAuth(); },
  async logout() { await api('POST', '/api/auth/logout'); state.me = null; state.ws?.close(); location.hash = '#/map'; render(); },
};
const forms = {
  async login(d) { await api('POST', '/api/auth/login', d); await afterAuth(); },
  async register(d) { await api('POST', '/api/auth/register', { ...d, language: getLang() }); await afterAuth(); },
  async donate(d) { await api('POST', '/api/donate', { amount: toCenti(d.amount) }); toast(t('saved'), 'ok'); await loadMe(); render(true); },
  async tax(d) { await api('POST', '/api/gov/tax', { rate: Number(d.rate) }); toast(t('saved'), 'ok'); render(true); },
  async appoint(d) { await api('POST', '/api/gov/appoint', { role: d.role, username: d.username || null }); toast(t('saved'), 'ok'); render(true); },
  async project(d) { await api('POST', '/api/projects', { kind: d.kind }); toast(t('saved'), 'ok'); render(true); },
  async contribute(d, form) {
    await api('POST', `/api/projects/${form.dataset.id}/contribute`, { money: d.money ? toCenti(d.money) : 0, steel: Number(d.steel || 0), source: d.source });
    toast(t('saved'), 'ok'); await loadMe(); render(true);
  },
  async order(d) {
    const r = await api('POST', '/api/orders', { actAs: d.actAs, side: d.side, resource: state.marketRes, qty: Number(d.qty), price: toCenti(d.price) });
    const filled = r.fills.reduce((s, f) => s + f.qty, 0);
    toast(`${t('place_order')} ✓ ${t('filled')}: ${num(filled)}/${num(Number(d.qty))}`, 'ok');
    await Promise.all([loadMe(), loadWorld()]); render(true);
  },
  async offer(d) {
    const q = (res, v) => res ? Math.round(Number(v)) : toCenti(v);
    await api('POST', '/api/contracts', { to: d.to, giveResource: d.giveResource || null, giveQty: q(d.giveResource, d.giveQty), askResource: d.askResource || null, askQty: q(d.askResource, d.askQty) });
    toast(t('saved'), 'ok'); await loadMe(); render(true);
  },
  async chat(d, form) { await api('POST', '/api/chat', { channel: state.chatTab, body: d.body }); form.reset(); },
  async profile(d) {
    await api('PATCH', '/api/me', d);
    if (d.language) { setLang(d.language); try { localStorage.setItem('wtln_lang_manual', '1'); } catch { /* ignore */ } }
    toast(t('saved'), 'ok'); await loadMe(); render(true);
  },
};
async function afterAuth() {
  await Promise.all([loadMe(), loadWorld()]);
  connectWs();
  location.hash = state.me?.country ? '#/nation' : '#/map';
  render();
}

document.addEventListener('click', async (e) => {
  const el = e.target.closest('[data-act]');
  if (!el || !actions[el.dataset.act]) return;
  e.preventDefault();
  if (el.disabled) return;
  el.disabled = true;
  try { await actions[el.dataset.act](el); } catch (err) { toast(err.message, 'err'); } finally { el.disabled = false; updateCooldowns(); }
});
document.addEventListener('submit', async (e) => {
  const form = e.target.closest('[data-form]');
  if (!form) return;
  e.preventDefault();
  const btn = form.querySelector('button:not([type=button])');
  if (btn) btn.disabled = true;
  try { await forms[form.dataset.form](Object.fromEntries(new FormData(form)), form); } catch (err) { toast(err.message, 'err'); } finally { if (btn) btn.disabled = false; }
});
document.addEventListener('change', (e) => {
  if (e.target.id === 'langSel') { setLang(e.target.value); try { localStorage.setItem('wtln_lang_manual', '1'); } catch { /* ignore */ } render(); }
});
document.addEventListener('input', (e) => {
  if (e.target.id !== 'nsearch') return;
  state.nationQuery = e.target.value; renderNations();
});
window.addEventListener('hashchange', () => render());

// ---------- boot ----------
(async function boot() {
  setLang(initialLang());
  try { await Promise.all([loadMe(), loadWorld()]); } catch (e) { $('#view').innerHTML = `<div class="panel neg">${esc(e.message)}</div>`; return; }
  connectWs();
  render();
})();
