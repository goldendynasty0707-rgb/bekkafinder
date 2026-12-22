'use strict';
// Os textos do jogo (nomes de item e de loja) vêm de terceiros: só entram na página por textContent.
// Endereço que recebe anunciantes e contatos (https://... ou mailto:...). Vazio = os links ficam escondidos.
const CONTACT = '';

const $ = id => document.getElementById(id);
const PAGE = 100;
// Onde ficam os dados publicados. O site aberto direto do PC lê o arquivo ao lado.
const REPO = 'goldendynasty0707-rgb/bekkafinder';
const LANGS = { pt: 'pt-BR', en: 'en', th: 'th', fil: 'fil' };
const load1 = k => { try { return localStorage.getItem(k); } catch (e) { return null; } };
const save1 = (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* armazenamento bloqueado */ } };
const guess = () => {
  for (const l of navigator.languages || [navigator.language || '']) {
    const c = l.toLowerCase().split('-')[0];
    if (c === 'tl') return 'fil';
    if (T[c]) return c;
  }
  return 'en';
};
let lang = LANGS[load1('lang')] ? load1('lang') : guess();
let theme = load1('theme') === 'light' ? 'light' : 'dark';
let view = load1('view') === 'items' ? 'items' : 'shops';
let rows = [], items = {}, updated = 0, shown = PAGE, loaded = false, asked = false, rev = '';
const open = new Set();
document.documentElement.dataset.theme = theme;

const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};
const fold = s => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const num = n => n.toLocaleString(T[lang].locale);
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const game = t => (lang !== 'en' && has(GAME, t) ? GAME[t][{ pt: 0, th: 1, fil: 2 }[lang]] : t);
const ago = t => {
  const m = Math.max(0, Math.floor((Date.now() / 1000 - t) / 60)), L = T[lang];
  return m < 2 ? L.now : m < 60 ? L.min(num(m)) : L.hour(num(Math.floor(m / 60)));
};
const zeny = n => { const e = el('span', 'price', num(n) + ' '); e.append(el('span', 'z', 'z')); return e; };

/** Nome da loja como na placa: texto, ou a imagem da placa quando está em outro alfabeto. Nada, se ainda não foi lido. */
function shopName(s) {
  if (s.sign) return el('span', 'shop', s.sign);
  if (!/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(s.img || '')) return null;
  const i = el('img', 'sign');
  i.src = s.img;
  i.alt = T[lang].signAlt;
  return i;
}
// Atributos na ordem em que o jogador procura. O segundo campo é a forma no texto do jogo.
const ATTRS = [['STR'], ['AGI'], ['VIT'], ['INT'], ['DEX'], ['LUK'], ['ATK'], ['MATK'], ['DEF'], ['MDEF'], ['MaxHP'], ['MaxSP'], ['HIT'], ['FLEE'], ['CRIT', 'Critical'], ['Perfect Dodge'], ['Perfect HIT']];
const FORMS = new Map(ATTRS.map(([k, form]) => [(form || k).toLowerCase(), k]));
const ATTR_RE = new RegExp('(?:^|[^A-Za-z])(' + [...FORMS.keys(), 'all stats?', 'all basic stats?'].sort((a, b) => b.length - a.length).join('|') + ')\\s*\\+\\s*(\\d+)\\s*(%?)', 'gi');
/** { INT: 3, 'MATK %': 7 } a partir das linhas de efeito. Porcentagem e valor fixo não se misturam. */
function attributes(lines) {
  const o = {}, put = (k, n) => { o[k] = Math.max(o[k] || 0, n); };
  for (const t of lines) {
    for (const m of t.matchAll(ATTR_RE)) {
      const all = /^all/i.test(m[1]);
      for (const k of all ? ['STR', 'AGI', 'VIT', 'INT', 'DEX', 'LUK'] : [FORMS.get(m[1].toLowerCase())]) put(k + (m[3] ? ' %' : ''), +m[2]);
    }
    let m = t.match(/increases attack speed.*?(\d+)%/i);
    if (m) put('aspd', +m[1]);
    m = t.match(/decreases (?:variable )?cast(?:ing)? time by (\d+)%/i);
    if (m) put('cast', +m[1]);
  }
  return o;
}
const attrName = k => k === 'aspd' || k === 'cast' ? T[lang][k] : k;
/** Aceita 1500000, 1.500.000, 1,5m, 500k. */
function parsePrice(s) {
  s = s.trim().toLowerCase().replace(/\s|z/g, '');
  if (!s) return Infinity;
  const m = s.match(/^([\d.,]+)(kk|k|m|b)?$/);
  if (!m) return Infinity;
  const mult = { k: 1e3, kk: 1e6, m: 1e6, b: 1e9 }[m[2]] || 1;
  const n = m[2] ? parseFloat(m[1].replace(',', '.')) : parseInt(m[1].replace(/[.,]/g, ''), 10);
  return isNaN(n) ? Infinity : n * mult;
}

function ingest(d) {
  items = d.items || {};
  updated = d.updated || 0;
  rows = [];
  for (const s of d.shops || []) {
    s.rows = s.items.map(i => {
      const info = items[i.id] || { a: [], e: [] };
      const type = (info.a.find(a => a[0] === 'Type') || [])[1] || '';
      const label = (i.refine ? '+' + i.refine + ' ' : '') + (i.affix ? i.affix + ' ' : '') + i.name + (i.slots > 0 ? ' [' + i.slots + ']' : '');
      const local = has(GAME, type) ? GAME[type].join(' ') : '';
      return { s, i, info, type, label, at: attributes([...info.e, ...(i.extra || [])]), hay: fold([label, s.sign || '', local, ...(i.extra || []), ...info.a.map(a => a.join(' ')), ...info.e].join(' ')), key: fold(label), id: [s.k, label, i.price, i.qty].join('|') };
    });
    rows.push(...s.rows);
  }
}

function fill(sel, opts) {
  const v = sel.value;
  sel.replaceChildren(...opts.map(([value, text]) => { const o = el('option', '', text); o.value = value; return o; }));
  if (opts.some(o => o[0] === v)) sel.value = v;
}

/** Espaço de anúncio. Só vira link quando CONTACT está preenchido. */
function ads() {
  const L = T[lang], ok = /^(https:\/\/|mailto:)/.test(CONTACT);
  document.querySelectorAll('[data-ad]').forEach(a => {
    const box = el(ok ? 'a' : 'div');
    if (ok) box.href = CONTACT;
    box.append(el('span', '', L.ad + ' · ' + a.dataset.ad), el('strong', '', L.adHere));
    a.setAttribute('aria-label', L.ad + ' ' + a.dataset.ad);
    a.replaceChildren(box);
  });
  document.querySelectorAll('[data-contact]').forEach(a => { a.hidden = !ok; if (ok) a.href = CONTACT; });
}

function labels() {
  const L = T[lang];
  document.documentElement.lang = LANGS[lang];
  document.querySelectorAll('[data-t]').forEach(e => { e.textContent = L[e.dataset.t]; });
  document.querySelectorAll('[data-p]').forEach(e => { e.placeholder = L[e.dataset.p]; });
  document.querySelectorAll('[data-a]').forEach(e => { e.setAttribute('aria-label', L[e.dataset.a]); });
  document.querySelectorAll('[data-view]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.view === view)));
  $('lang').value = lang;
  $('theme').textContent = theme === 'dark' ? L.light : L.dark;
  $('theme').setAttribute('aria-label', theme === 'dark' ? L.toLight : L.toDark);
  fill($('type'), [['', L.all], ...[...new Set(rows.map(r => r.type).filter(Boolean))].map(t => [t, game(t)]).sort((a, b) => a[1].localeCompare(b[1], L.locale))]);
  const used = new Set(rows.flatMap(r => Object.keys(r.at)));
  fill($('attr'), [['', L.all], ...[...ATTRS.flatMap(([k]) => [k, k + ' %']), 'aspd', 'cast'].filter(k => used.has(k) || k === $('attr').value).map(k => [k, attrName(k)])]);
  const first = !$('age').options.length;
  fill($('age'), [1, 6, 24, 48].map(n => [String(n), L.h(n)]));
  if (first) $('age').value = '24';
  fill($('sort'), [['cheap', L.cheap], ['dear', L.dear], ['recent', L.recent], ['name', L.name], ['attr', L.best]]);
  $('min').disabled = !$('attr').value;
  ads();
}

function seen(s) {
  return el('span', Date.now() / 1000 - s.seen > 6 * 3600 ? 'old' : '', ago(s.seen));
}

const coord = s => s.x ? s.map + ' ' + s.x + '/' + s.y : T[lang].noplace;

/** Copia o comando /navi com a coordenada, pronto para colar no chat do jogo. */
function copyButton(s) {
  const L = T[lang], cmd = '/navi ' + s.map + ' ' + s.x + '/' + s.y, b = el('button', 'copy', L.copyBtn);
  b.type = 'button';
  b.title = cmd;
  b.setAttribute('aria-label', L.copy(cmd));
  const say = t => { b.textContent = t; b.setAttribute('aria-label', t); };
  b.onclick = async e => {
    e.stopPropagation();
    try { await navigator.clipboard.writeText(cmd); } catch (x) { say(cmd); return; }
    say(L.copied);
    setTimeout(() => { b.textContent = L.copyBtn; b.setAttribute('aria-label', L.copy(cmd)); }, 1500);
  };
  return b;
}

/** Lista de tudo que a loja vende, para quem chegou por um item só. */
function wholeShop(r) {
  const box = el('div', 'whole'), u = el('ul');
  box.append(el('h3', '', T[lang].whole));
  r.s.rows.forEach(x => {
    const li = el('li', x === r ? 'this' : '');
    li.append(el('span', '', x.label + (x.i.qty > 1 ? ' ×' + num(x.i.qty) : '')), zeny(x.i.price));
    u.append(li);
  });
  box.append(u);
  if (r.s.missing) box.append(el('p', 'where old', T[lang].missing(num(r.s.missing))));
  return box;
}

function details(r, inShop) {
  const L = T[lang], b = el('div', 'body'), extra = r.i.extra || [];
  if (r.info.e.length || extra.length) {
    const u = el('ul', 'effects');
    extra.forEach(t => u.append(el('li', 'extra', t)));
    r.info.e.forEach(t => u.append(el('li', '', t)));
    b.append(u);
  }
  const dl = el('dl');
  const add = (k, v) => dl.append(el('dt', '', k), el('dd', '', v));
  if (r.i.affix) add(L.affix, r.i.affix);
  r.info.a.forEach(a => add(game(a[0]), game(a[1])));
  if (r.i.cards) add(L.cards, String(r.i.cards));
  if (r.i.slots < 0) add(L.slotsLabel, L.unread);
  if (dl.children.length) b.append(dl);
  if (r.i.id) {
    const a = el('a', '', L.db);
    a.href = 'https://landverse.divine-pride.net/database/item/' + r.i.id;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    const p = el('div');
    p.append(a);
    b.append(p);
  } else b.append(el('div', 'where', L.unknown));
  if (!inShop) b.append(wholeShop(r));
  return b;
}

/** Linha do item e, quando aberta, a linha com os atributos logo abaixo. */
function row(r, inShop, match) {
  const L = T[lang], tr = el('tr', match ? 'r match' : 'r'), th = el('th'), b = el('button', 'open', r.label), out = [tr];
  th.scope = 'row';
  b.type = 'button';
  th.append(b);
  if (r.type) th.append(el('span', 'sub', game(r.type)));
  const a = $('attr').value;
  if (match && a && r.at[a]) (r.type ? th.lastChild : th).append(el('span', 'hit', attrName(a).replace(/ ?−?%$/, '') + ' ' + (a === 'cast' ? '−' : '+') + num(r.at[a]) + (/%$/.test(attrName(a)) ? '%' : '')));
  const price = el('td', 'num c-price'), qty = el('td', 'num c-qty' + (r.i.qty > 1 ? '' : ' one'), num(r.i.qty));
  price.append(zeny(r.i.price));
  qty.dataset.label = L.qty;
  tr.append(th, price, qty);
  if (!inShop) {
    const at = el('td', 'c-place'), box = el('div', 'at'), text = el('div'), when = el('span', 'sub');
    const name = shopName(r.s);
    when.append(seen(r.s));
    if (name) { const n = el('div'); n.append(name); text.append(n); }
    text.append(el('span', 'coord', coord(r.s)), when);
    box.append(text);
    if (r.s.x) box.append(copyButton(r.s));
    at.append(box);
    tr.append(at);
  }
  let info = null;
  const set = on => {
    b.setAttribute('aria-expanded', String(on));
    if (on) open.add(r.id); else open.delete(r.id);
    if (on && !info) {
      info = el('tr', 'more-info');
      const td = el('td');
      td.colSpan = inShop ? 3 : 4;
      td.append(details(r, inShop));
      info.append(td);
      if (tr.parentNode) tr.after(info); else out.push(info);
    }
    if (info) info.hidden = !on;
  };
  set(open.has(r.id));
  tr.onclick = () => { if (!String(getSelection())) set(!open.has(r.id)); };
  return out;
}

function table(list, inShop) {
  const L = T[lang], t = el('table'), h = el('tr'), head = el('thead'), body = el('tbody');
  const col = (cls, text) => { const c = el('th', cls, text); c.scope = 'col'; h.append(c); };
  col('', L.item); col('num c-price', L.price); col('num c-qty', L.qty);
  if (!inShop) col('c-place', L.place);
  head.append(h);
  body.append(...list.flat());
  t.append(head, body);
  return t;
}

/** A loja inteira: todos os itens, com os que bateram na busca marcados. */
function card(s, hits, filtered) {
  const c = el('section', 'box'), h = el('div', 'head'), w = el('span', 'where');
  w.append(seen(s));
  const name = shopName(s), title = el('h2', name ? '' : 'coord');
  title.append(name || coord(s));
  h.append(title);
  if (name) h.append(el('span', 'coord', coord(s)));
  if (s.x) h.append(copyButton(s));
  h.append(el('span', 'n', T[lang].itemsN(num(s.rows.length))), w);
  c.append(h, table(s.rows.map(r => row(r, true, filtered && hits.has(r))), true));
  if (s.missing) c.append(el('p', 'miss', T[lang].missing(num(s.missing))));
  return c;
}

function render() {
  const L = T[lang];
  $('fresh').textContent = updated ? L.fresh(ago(updated)) : '';
  document.title = 'Bekka Finder · ' + L.search;
  if (!loaded) { $('count').textContent = asked ? L.fail : L.loading; return; }
  const words = fold($('q').value).split(/\s+/).filter(Boolean), type = $('type').value, max = parsePrice($('max').value);
  const refine = +$('refine').value || 0, slots = +$('slots').value || 0, attr = $('attr').value, min = +$('min').value || 0, since = Date.now() / 1000 - $('age').value * 3600;
  // slots = -1 quer dizer "não conferido": só sai da lista quando a pessoa filtra por slots.
  const hit = rows.filter(r => r.s.seen >= since && (!type || r.type === type) && r.i.price <= max && r.i.refine >= refine && (!slots || r.i.slots >= slots) && (!attr || r.at[attr] >= Math.max(1, min)) && words.every(w => r.hay.includes(w)));
  // Quem bate no nome vem antes de quem só bate na descrição.
  const rank = r => words.length && words.every(w => r.key.includes(w)) ? 0 : 1;
  const by = {
    cheap: (a, b) => a.i.price - b.i.price, dear: (a, b) => b.i.price - a.i.price,
    recent: (a, b) => b.i.seen - a.i.seen || a.i.price - b.i.price, name: (a, b) => a.i.name.localeCompare(b.i.name) || a.i.price - b.i.price,
    attr: (a, b) => (b.at[attr] || 0) - (a.at[attr] || 0) || a.i.price - b.i.price
  }[$('sort').value];
  hit.sort((a, b) => rank(a) - rank(b) || by(a, b));
  const shops = [...new Set(hit.map(r => r.s))], total = (view === 'shops' ? shops : hit).length;
  $('count').textContent = hit.length ? L.results(num(hit.length), num(shops.length)) : rows.length ? L.none : L.empty;
  if (!hit.length) $('list').replaceChildren();
  else if (view === 'shops') {
    const hits = new Set(hit), filtered = words.length > 0 || !!type || max !== Infinity || refine > 0 || slots > 0 || !!attr;
    $('list').replaceChildren(...shops.slice(0, shown).map(s => card(s, hits, filtered)));
  } else {
    const c = el('div', 'box');
    c.append(table(hit.slice(0, shown).map(r => row(r, false, !!$('attr').value)), false));
    $('list').replaceChildren(c);
  }
  $('range').textContent = total > shown ? L.range(num(shown), num(total)) : '';
  $('more').hidden = total <= shown;
}

// Site no ar só dentro da própria página: outro site não pode mostrá-lo num quadro para enganar o visitante.
if (window.top !== window.self) document.documentElement.replaceChildren();

// No GitHub Pages os dados ficam no ramo "dados". Pergunta à API qual é a versão atual e baixa aquela versão exata,
// porque o endereço comum do arquivo fica até 5 minutos em cache. A API permite 60 consultas por hora por visitante.
const repo = location.protocol === 'https:' ? REPO : '';
const EVERY = repo ? 62000 : 5000;
let sha = '';

function take(d) {
  loaded = true;
  if (d.rev && d.rev === rev) return false;
  rev = d.rev;
  ingest(d);
  return true;
}

async function loadRemote() {
  const raw = v => 'https://raw.githubusercontent.com/' + repo + '/' + v + '/dados.json';
  const r = await fetch('https://api.github.com/repos/' + repo + '/commits/dados', { headers: { Accept: 'application/vnd.github.sha' }, cache: 'no-store' });
  const now = r.ok ? (await r.text()).trim() : '';
  if (now && now === sha) return false;
  const f = await fetch(raw(/^[0-9a-f]{40}$/.test(now) ? now : 'dados'));
  if (!f.ok) return false;
  const changed = take(await f.json());
  sha = now;
  return changed;
}

function loadLocal() {
  return new Promise(done => {
    const s = document.createElement('script');
    s.src = 'dados.js?t=' + Date.now();
    s.onload = () => { s.remove(); done(window.MERCADO ? take(window.MERCADO) : false); };
    s.onerror = () => { s.remove(); done(false); };
    document.head.append(s);
  });
}

const load = () => (repo ? loadRemote() : loadLocal()).catch(() => false);

let wait;
const restart = () => { shown = PAGE; render(); $('scroll').scrollTop = 0; };
const search = () => { clearTimeout(wait); restart(); };
// Escolher um atributo já mostra primeiro quem tem mais; limpar volta à ordem de antes.
let before = '';
$('attr').addEventListener('input', () => {
  if ($('attr').value && $('sort').value !== 'attr') { before = $('sort').value; $('sort').value = 'attr'; }
  else if (!$('attr').value) { $('min').value = ''; if ($('sort').value === 'attr') $('sort').value = before || 'cheap'; }
  $('min').disabled = !$('attr').value;
});
for (const id of ['q', 'attr', 'min', 'max', 'refine', 'slots', 'type', 'age', 'sort'])
  $(id).addEventListener('input', () => { clearTimeout(wait); wait = setTimeout(search, 120); });
$('go').onclick = search;
$('q').onkeydown = e => { if (e.key === 'Enter') search(); };
document.querySelectorAll('[data-view]').forEach(b => {
  b.onclick = () => { view = b.dataset.view; save1('view', view); labels(); restart(); };
});
$('filters').onclick = () => $('filters').setAttribute('aria-expanded', String($('bar').classList.toggle('open')));
$('more').onclick = () => { shown += PAGE; render(); };
$('lang').onchange = () => { lang = $('lang').value; save1('lang', lang); labels(); render(); };
$('theme').onclick = () => {
  theme = theme === 'dark' ? 'light' : 'dark';
  save1('theme', theme);
  document.documentElement.dataset.theme = theme;
  labels();
};
labels();
render();
load().then(() => { asked = true; labels(); render(); });
setInterval(async () => { if (!document.hidden && await load()) { labels(); render(); } }, EVERY);
setInterval(() => { if (loaded) $('fresh').textContent = updated ? T[lang].fresh(ago(updated)) : ''; }, 30000);
