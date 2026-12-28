'use strict';
// Os textos do jogo (nomes de item e de loja) vêm de terceiros: só entram na página por textContent.
// Endereço que recebe anunciantes e contatos (https://... ou mailto:...). Vazio = os links ficam escondidos.
const CONTACT = '';
// Carteira que recebe as doações (rede Ronin).
const WALLET = '0xBcC73e485da66536D75FD7BD37be120Ddb172973';

// Cotação estimada de 1kk (1 milhão) de zeny, em dólar, e o dia em que foi definida. Para mudar, troque os dois.
const ZENY = { usd: 30, day: '2026-12-28' };

const SVG = 'http://www.w3.org/2000/svg';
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
const VIEWS = ['shops', 'items', 'deals'];
let view = VIEWS.includes(load1('view')) ? load1('view') : 'shops';
let rows = [], items = {}, updated = 0, shown = PAGE, loaded = false, asked = false, rev = '';
const open = new Set(), wide = new Set();
// Favoritos ficam só no navegador de cada pessoa, pelo nome do item como aparece na lista.
let favs = new Set(), onlyFavs = false;
try { favs = new Set(JSON.parse(load1('favs') || '[]').filter(x => typeof x === 'string').slice(0, 500)); } catch (e) { /* começa vazio */ }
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

// ---------- report de loja fechada ----------

/** Horários dos últimos reports de cada loja. Só valem os feitos depois da última leitura: loja lida de novo volta para a lista. */
const REPORTS = 3;
let reports = null, raw1 = null, sent = {};
try { sent = JSON.parse(load1('sent')) || {}; } catch (e) { /* guardado com defeito: começa vazio */ }
const reported = s => reports && has(reports, s.k) ? reports[s.k].filter(t => t > s.seen).length : 0;
const closedNow = () => reports && raw1 ? (raw1.shops || []).filter(s => reported(s) >= REPORTS).map(s => s.k).join() : '';

/** Guarda a lista nova. Se alguma loja some ou volta, refaz a página; senão, só atualiza os botões. */
function setReports(v) {
  if (!v || typeof v !== 'object' || v.erro || !Object.values(v).every(a => Array.isArray(a) && a.every(Number.isFinite))) return false;
  const was = closedNow();
  reports = v;
  if (raw1 && closedNow() !== was) { ingest(raw1); redraw(); }
  else document.querySelectorAll('.rep').forEach(b => b.dispatchEvent(new Event('rep')));
  return true;
}
const loadReports = () => fetch('/api/reports', { cache: 'no-store' }).then(r => r.ok ? r.json() : null).then(setReports).catch(() => {});

/** O primeiro clique pergunta, o segundo envia. Sem o serviço de reports, o botão fica escondido. */
function reportButton(s, cls) {
  if (!/^[0-9a-f]{12}$/.test(s.k)) return '';
  const b = el('button', cls + ' rep');
  let state = '', timer;
  const show = () => {
    const L = T[lang], n = reported(s), mine = has(sent, s.k) && sent[s.k] > s.seen;
    b.hidden = !reports;
    b.disabled = mine || state === 'repSending';
    b.classList.toggle('ask', state === 'repSure');
    b.textContent = state ? L[state] : (mine ? L.repDone : L.repBtn) + (n ? ' ' + n + '/' + REPORTS : '');
    b.title = L.repHint;
  };
  const set = (to, ms) => {
    clearTimeout(timer);
    state = to;
    show();
    if (ms) timer = setTimeout(() => set(''), ms);
  };
  b.type = 'button';
  b.onclick = async e => {
    e.stopPropagation();
    if (state !== 'repSure') { set('repSure', 4000); return; }
    set('repSending');
    try {
      const r = await fetch('/api/report?loja=' + s.k, { cache: 'no-store' });
      if (r.status === 429) { set('repLimit', 4000); return; }
      const v = r.ok ? await r.json() : null;
      if (!v || !has(v, s.k)) { set('repFail', 4000); return; }
      sent[s.k] = v[s.k][0];
      save1('sent', JSON.stringify(Object.fromEntries(Object.entries(sent).sort((a, b) => b[1] - a[1]).slice(0, 200))));
      set('');
      setReports(v);
    } catch (x) { set('repFail', 4000); }
  };
  b.addEventListener('rep', show);
  show();
  return b;
}

// ---------- alertas no Discord ----------

/** O serviço diz se o bot está pronto e qual é o convite. Sem ele, os botões de alerta e do Discord ficam escondidos. */
let mine = [], alertSays = null, alertBusy = false;
try { mine = JSON.parse(load1('alerts') || '[]').filter(a => a && /^[0-9a-f]{16}$/.test(a.id) && /^[0-9a-f]{32}$/.test(a.chave) && typeof a.texto === 'string').slice(0, 100); } catch (e) { /* guardado com defeito: começa vazio */ }
const keepMine = () => save1('alerts', JSON.stringify(mine));
const alertApi = async (what, header) => {
  const r = await fetch('/api/alerta/' + what, { cache: 'no-store', headers: header ? { 'x-alerta': header } : {} });
  return { ok: r.ok, v: await r.json().catch(() => ({})) };
};

function showAlerts() {
  const L = T[lang], say = alertSays;
  $('al-ok').textContent = alertBusy ? L.alWait : L.alOk;
  $('al-ok').disabled = alertBusy;
  $('al-msg').textContent = !say ? '' : say.done ? L.alDone(say.done) : L.alErr[say.erro] || L.alErr.falha;
  $('al-msg').className = 'sub' + (!say ? '' : say.done ? ' good' : ' warn');
  showGoal();
  $('al-mine').hidden = !mine.length;
  $('al-list').replaceChildren(...mine.map(a => {
    const li = el('li'), b = el('button', 'act', L.alDel);
    b.type = 'button';
    b.onclick = async () => {
      b.disabled = true;
      const r = await alertApi('apagar', a.id + '.' + a.chave).catch(() => ({ ok: false }));
      if (r.ok) { mine = mine.filter(x => x !== a); keepMine(); alertSays = null; } else alertSays = { erro: 'falha' };
      showAlerts();
    };
    li.append(el('span', '', (a.refino ? '+' + a.refino + ' ' : '') + a.texto + (a.maximo ? ' · ≤ ' + num(a.maximo) + ' z' : '')), b);
    return li;
  }));
}

// ---------- busca de item do alerta ----------

let goal = null, catalog = null, catalogWait = null, catalogBad = false;
const itemKey = n => fold(n).replace(/\s+/g, ' ').trim();
/** Itens à venda agora, pelo nome: menor preço, quantas lojas e o que o item faz. Nome que não foi lido direito fica de fora. */
let sale = null, saleOf = null;
function onSale() {
  if (saleOf === rows) return sale;
  sale = new Map(); saleOf = rows;
  for (const r of rows) {
    if (!r.i.id) continue;
    const k = itemKey(r.i.name);
    let x = sale.get(k);
    if (!x) sale.set(k, x = { key: k, id: r.i.id, name: r.i.name, type: r.type, text: r.info.e.slice(0, 3).join(' · ') + (r.info.e.length > 3 ? ' …' : ''), price: Infinity, shops: new Set() });
    x.price = Math.min(x.price, r.i.price);
    x.shops.add(r.s);
  }
  return sale;
}
/** A lista completa do jogo é grande: só é baixada quando alguém abre a busca. */
function loadCatalog() {
  return catalogWait = catalogWait || new Promise(done => {
    const s = document.createElement('script');
    s.src = 'catalogo.js?v=' + VERSION;
    s.onload = () => {
      const c = window.CATALOG;
      if (c) {
        catalog = new Map();
        for (let n = 0, id = 0; n < c.items.length; n += 4) {
          id += c.items[n];
          const key = itemKey(c.items[n + 1]);
          catalog.set(key, { key, id, name: c.items[n + 1], type: c.types[c.items[n + 2]], text: c.texts[c.items[n + 3]] });
        }
        window.CATALOG = null;
      }
      done();
    };
    s.onerror = () => { catalogWait = null; done(); };
    s.addEventListener('load', () => s.remove());
    s.addEventListener('error', () => s.remove());
    document.head.append(s);
  }).then(() => { catalogBad = !catalog; });
}
/** Parecidos com o que a pessoa digitou errado: compara os pares de letras vizinhas. */
const bigrams = s => { const t = s.replace(/[^a-z0-9]/g, ''), o = new Set(); for (let i = 0; i < t.length - 1; i++) o.add(t.slice(i, i + 2)); return o; };
function similar(q, all) {
  const a = bigrams(q), out = [];
  if (a.size < 2) return out;
  for (const x of all) {
    const b = x.bits = x.bits || bigrams(x.key);
    let n = 0;
    for (const p of a) if (b.has(p)) n++;
    const score = 2 * n / (a.size + b.size) + (x.shops ? .08 : 0);
    if (score >= .5) out.push([score, x]);
  }
  return out.sort((x, y) => y[0] - x[0] || x[1].name.length - y[1].name.length).slice(0, 8).map(x => x[1]);
}
function findItems() {
  const L = T[lang], q = itemKey($('find-q').value), words = q.split(' ').filter(Boolean), sold = onSale();
  const all = [...sold.values(), ...(catalog ? [...catalog.values()].filter(x => !sold.has(x.key)) : [])];
  // Primeiro o nome igual, depois o que está à venda, depois o que começa com o que foi digitado.
  const rank = x => (x.key === q ? 0 : 4) + (x.shops ? 0 : 2) + (x.key.startsWith(q) ? 0 : 1);
  let list = !q ? [...sold.values()].sort((a, b) => b.shops.size - a.shops.size) : all.filter(x => words.every(w => x.key.includes(w))).sort((a, b) => rank(a) - rank(b) || a.name.length - b.name.length || a.name.localeCompare(b.name));
  let say = '';
  if (q && !list.length) {
    list = similar(q, all);
    say = list.length ? L.fiMaybe : !catalog && !catalogBad ? L.fiLoad : L.fiZero;
  }
  if (catalogBad) say = L.fiFail;
  $('find-say').textContent = say;
  $('find-say').hidden = !say;
  $('find-list').replaceChildren(...list.slice(0, 60).map(x => {
    const b = el('button', 'opt'), t = el('span', 'otext'), p = el('span', 'oprice');
    b.type = 'button';
    t.append(el('b', '', x.name));
    const about = [game(x.type), x.text || catalog?.get(x.key)?.text].filter(Boolean).join(' · ');
    if (about) t.append(el('span', 'sub', about));
    if (x.shops) p.append(zeny(x.price), el('span', 'sub', L.bShops(num(x.shops.size)))); else p.append(el('span', 'sub', L.fiNone));
    b.append(icon(x.id), t, p);
    b.onclick = () => { goal = x; alertSays = null; $('find').close(); showAlerts(); $('al-user').value ? $('al-max').focus() : $('al-user').focus(); };
    return b;
  }));
  $('find-list').scrollTop = 0;
}
function openFind() {
  $('find-q').value = goal ? '' : $('q').value.trim().slice(0, 60);
  findItems();
  $('find').showModal();
  $('find-q').focus();
  if (!catalog) loadCatalog().then(() => { if ($('find').open) findItems(); });
}
/** O item escolhido, no lugar do campo de texto. */
function showGoal() {
  const L = T[lang], b = $('al-item'), t = el('span', 'otext');
  if (!goal) {
    const s = document.createElementNS(SVG, 'svg'), p = document.createElementNS(SVG, 'path');
    for (const [k, v] of Object.entries({ viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': '2.2', class: 'lens', 'aria-hidden': 'true' })) s.setAttribute(k, v);
    p.setAttribute('d', 'M18 11a7 7 0 1 1-14 0 7 7 0 0 1 14 0zM20.5 20.5L16 16');
    s.append(p);
    b.replaceChildren(s, el('span', 'empty', L.bEmpty));
    return;
  }
  t.append(el('b', '', goal.name));
  if (goal.text) t.append(el('span', 'sub', goal.text));
  b.replaceChildren(icon(goal.id), t);
  if (goal.shops) { const p = el('span', 'oprice'); p.append(zeny(goal.price), el('span', 'sub', L.bShops(num(goal.shops.size)))); b.append(p); }
}

async function createAlert() {
  if (alertBusy) return;
  const texto = goal ? goal.name : '', usuario = $('al-user').value.trim().replace(/^@/, ''), price = $('al-max').value.trim(), maximo = price ? parsePrice(price) : 0, refino = +$('al-refine').value || 0;
  const wrong = (id, erro) => { alertSays = { erro }; showAlerts(); $(id).focus(); };
  if (!texto) return wrong('al-item', 'texto');
  if (!(maximo >= 0 && maximo <= 1e12)) return wrong('al-max', 'valor');
  if (!Number.isInteger(refino) || refino < 0 || refino > 20) return wrong('al-refine', 'valor');
  if (!/^[^\s@#:`]{2,32}$/.test(usuario)) return wrong('al-user', 'usuario');
  alertBusy = true; alertSays = null; showAlerts();
  try {
    const { ok, v } = await alertApi('criar', encodeURIComponent(JSON.stringify({ texto, exato: true, maximo: Math.round(maximo), refino, usuario, idioma: lang })));
    if (ok && /^[0-9a-f]{16}$/.test(v.id) && /^[0-9a-f]{32}$/.test(v.chave)) {
      mine.unshift({ id: v.id, chave: v.chave, texto, maximo: Math.round(maximo), refino });
      keepMine();
      save1('discord', usuario);
      alertSays = { done: texto };
      goal = null;
    } else alertSays = { erro: v.erro || 'falha' };
  } catch (e) { alertSays = { erro: 'falha' }; }
  alertBusy = false;
  showAlerts();
}

function openAlert() {
  // Se a busca do site já é o nome de um item à venda, ele vem escolhido.
  const q = fold($('q').value).replace(/\s+/g, ' ').trim();
  goal = q ? onSale().get(q) || null : null;
  $('al-max').value = $('max').value;
  $('al-refine').value = $('refine').value;
  if (!$('al-user').value) $('al-user').value = load1('discord') || '';
  alertSays = null;
  showAlerts();
  $('alert').showModal();
  $('alert').scrollTop = 0;
  $(goal ? 'al-user' : 'al-item').focus({ preventScroll: true });
  // Alerta vencido, ou removido pelo botão do Discord, sai da lista daqui também.
  if (mine.length) alertApi('lista', mine.map(a => a.id).join()).then(({ ok, v }) => {
    if (!ok || !Array.isArray(v.ids)) return;
    const asked1 = new Set(v.ids), old = mine.length;
    mine = mine.filter(a => asked1.has(a.id));
    if (mine.length !== old) { keepMine(); showAlerts(); }
  }).catch(() => {});
}

alertApi('estado').then(({ ok, v }) => {
  if (!ok || !v.pronto || !/^[\w-]{2,40}$/.test(v.convite || '')) return;
  document.querySelectorAll('[data-discord]').forEach(a => { a.href = 'https://discord.gg/' + v.convite; a.hidden = false; });
  $('alert-open').hidden = false;
}).catch(() => {});

function ingest(d) {
  raw1 = d;
  items = d.items || {};
  updated = d.updated || 0;
  rows = [];
  for (const s of d.shops || []) {
    if (reported(s) >= REPORTS) continue;
    s.rows = s.items.map(i => {
      const info = items[i.id] || { a: [], e: [] };
      const type = (info.a.find(a => a[0] === 'Type') || [])[1] || '';
      const label = (i.refine ? '+' + i.refine + ' ' : '') + (i.affix ? i.affix + ' ' : '') + i.name + (i.slots > 0 ? ' [' + i.slots + ']' : '');
      const local = has(GAME, type) ? GAME[type].join(' ') : '';
      return { s, i, info, type, label, ...classInfo(i.name, type, info.a), at: attributes([...info.e, ...(i.extra || [])]), hay: fold([label, s.sign || '', local, ...(i.extra || []), ...info.a.map(a => a.join(' ')), ...info.e].join(' ')), key: fold(label), id: [s.k, label, i.price, i.qty].join('|') };
    });
    rows.push(...s.rows);
  }
  prices();
}

// Oferta: bem abaixo do preço comum (o do meio entre as lojas) de um item que várias lojas vendem, e que valha a caminhada.
const DEAL = { shops: 3, off: 0.25, save: 20000 };
function prices() {
  const by = new Map();
  for (const r of rows) {
    if (!by.has(r.label)) by.set(r.label, new Map());
    const m = by.get(r.label);
    m.set(r.s, Math.min(m.has(r.s) ? m.get(r.s) : Infinity, r.i.price)); // cada loja conta uma vez
  }
  for (const [k, m] of by) {
    const p = [...m.values()].sort((a, b) => a - b), n = p.length;
    by.set(k, { n, low: p[0], mid: Math.floor((p[(n - 1) >> 1] + p[n >> 1]) / 2) });
  }
  for (const r of rows) {
    r.now = by.get(r.label);
    const cut = 1 - r.i.price / r.now.mid;
    r.off = r.now.n >= DEAL.shops && cut >= DEAL.off && (r.now.mid - r.i.price) * r.i.qty >= DEAL.save ? cut : 0;
  }
}
const className = c => T[lang].classes[c] || c;
const percent = x => '−' + num(Math.round(x * 100)) + '%';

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

/** Acessos reais, contados na Cloudflare depois do captcha. Sem resposta, a linha fica escondida. */
let visits = null;
function showVisits() {
  if (!visits) return;
  $('visits-br').textContent = num(visits.br);
  $('visits-asia').textContent = num(visits.asia);
  $('visits').title = T[lang].visitsHint;
  $('visits').hidden = false;
}
fetch('/api/acessos', { cache: 'no-store' }).then(r => r.ok ? r.json() : null).then(v => {
  if (!v || !Number.isInteger(v.br) || !Number.isInteger(v.asia)) return;
  visits = v;
  showVisits();
}).catch(() => {});

/** Cotação do zeny na moeda do idioma. O câmbio vem de bancos centrais; sem ele, mostra em dólar. */
let money = null, askedMoney = false;
function showRate() {
  if (!askedMoney) return;
  const L = T[lang], to = L.currency !== 'USD' && money ? L.currency : 'USD', date = d => new Date(d + 'T12:00:00Z').toLocaleDateString(L.locale, { timeZone: 'UTC' });
  $('rate-z').textContent = L.rateOf;
  $('rate-v').textContent = '≈ ' + (ZENY.usd * (to === 'USD' ? 1 : money[to])).toLocaleString(L.locale, { style: 'currency', currency: to, maximumFractionDigits: 0 });
  $('rate').title = L.rateHint(date(ZENY.day)) + (to === 'USD' ? '' : ' ' + L.rateDay(date(money.dia)));
  $('rate').hidden = false;
}
fetch('/api/cambio', { cache: 'no-store' }).then(r => r.ok ? r.json() : null).then(v => {
  if (v && /^\d{4}-\d\d-\d\d$/.test(v.dia) && ['BRL', 'THB', 'PHP'].every(k => Number.isFinite(v[k]) && v[k] > 0)) money = v;
}).catch(() => {}).then(() => { askedMoney = true; showRate(); });

function labels() {
  const L = T[lang];
  showVisits();
  showRate();
  showAlerts();
  document.documentElement.lang = LANGS[lang];
  document.querySelectorAll('[data-t]').forEach(e => { e.textContent = L[e.dataset.t]; });
  document.querySelectorAll('[data-p]').forEach(e => { e.placeholder = L[e.dataset.p]; });
  document.querySelectorAll('[data-a]').forEach(e => { e.setAttribute('aria-label', L[e.dataset.a]); });
  document.querySelectorAll('[data-view]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.view === view)));
  $('lang').value = lang;
  $('theme').title = theme === 'dark' ? L.toLight : L.toDark;
  $('theme').setAttribute('aria-label', $('theme').title);
  fill($('type'), [['', L.all], ...[...new Set(rows.map(r => r.type).filter(Boolean))].map(t => [t, game(t)]).sort((a, b) => a[1].localeCompare(b[1], L.locale))]);
  fill($('cls'), [['', L.all], ...Object.keys(CLASSES).map(c => [c, className(c)]).sort((a, b) => a[1].localeCompare(b[1], L.locale))]);
  fill($('fit'), [['best', L.fitBest], ['can', L.fitCan]]);
  $('fitbox').hidden = !$('cls').value;
  const used = new Set(rows.flatMap(r => Object.keys(r.at)));
  fill($('attr'), [['', L.all], ...[...ATTRS.flatMap(([k]) => [k, k + ' %']), 'aspd', 'cast'].filter(k => used.has(k) || k === $('attr').value).map(k => [k, attrName(k)])]);
  const first = !$('age').options.length;
  fill($('age'), [1, 6, 24, 48].map(n => [String(n), L.h(n)]));
  if (first) $('age').value = '24';
  fill($('sort'), [...(view === 'deals' ? [['off', L.off]] : []), ...($('cls').value ? [['part', L.byPart]] : []), ['cheap', L.cheap], ['dear', L.dear], ['recent', L.recent], ['name', L.name], ['attr', L.best]]);
  $('min').disabled = !$('attr').value;
  $('alert-open').setAttribute('aria-label', L.alNew);
  $('share').title = L.shareHint;
  $('share').setAttribute('aria-label', L.shareHint);
  $('favs').setAttribute('aria-label', L.favs + ' ' + num(favs.size));
  $('favs').setAttribute('aria-pressed', String(onlyFavs));
  $('favn').textContent = favs.size ? num(favs.size) : '';
  ads();
}

// Quanto mais antiga a leitura, menor a chance de a loja continuar igual. Limites em minutos: verde, lima, amarelo, laranja; depois, vermelho.
const TRUST = [30, 90, 180, 240];
/** Nível (0 a 4) e tamanho da barra: 100% agora, 60% com 2 h, 20% com 4 h e quase vazia com 24 h. */
function trust(t) {
  const m = Math.max(0, (Date.now() / 1000 - t) / 60), i = TRUST.findIndex(x => m < x);
  return { level: i < 0 ? 4 : i, full: Math.round(m < 240 ? 100 - m / 3 : Math.max(5, 20 - (m - 240) / 80)) };
}
/** Barra de confiança. Curta (nas listas): só a barra e o nível; o nome completo fica para o leitor de tela e no título. */
function trustBar(t, brief) {
  const L = T[lang], { level, full } = trust(t), box = el('span', 'trust t' + level), bar = el('span', 'meter'), fill = el('span');
  fill.style.width = full + '%';
  bar.append(fill);
  box.title = L.trust + ': ' + L.levels[level];
  box.append(el('span', brief ? 'sr' : 'what', L.trust + ': '), bar, el('b', '', L.levels[level]));
  return box;
}
/** Há quanto tempo a loja foi lida, com a confiança. Se atualiza sozinho enquanto a página fica aberta. */
function seen(s, brief) {
  const box = el('span', 'seen');
  const show = () => box.replaceChildren(el('span', Date.now() / 1000 - s.seen > 6 * 3600 ? 'old' : '', ago(s.seen)), trustBar(s.seen, brief));
  show();
  box.addEventListener('tick', show);
  return box;
}
function fresh() {
  $('fresh').replaceChildren(...(updated ? [el('span', 'read', T[lang].fresh(ago(updated))), trustBar(updated)] : []));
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

/** Botão que mostra a foto do radar com a loja marcada. Nada, se a loja ainda não tem foto. */
function spotButton(s) {
  if (!s.pic || !/^[0-9a-f]{12}$/.test(s.k)) return '';
  const b = el('button', 'copy spot', T[lang].spotBtn);
  b.type = 'button';
  b.onclick = e => { e.stopPropagation(); showSpot(s); };
  return b;
}
/** A imagem só é baixada quando alguém pede: são centenas de lojas na lista. */
function showSpot(s) {
  const L = T[lang], img = $('spot-img'), msg = $('spot-msg'), at = s.x ? coord(s) : '';
  $('spot-title').replaceChildren(shopName(s) || coord(s));
  $('spot-at').textContent = at;
  $('spot-copy').replaceChildren(s.x ? copyButton(s) : '');
  $('spot-note').textContent = L.spotNote(ago(+s.pic));
  msg.textContent = L.loading;
  img.classList.remove('ready');
  img.alt = L.spotAlt(at);
  img.onload = () => {
    msg.textContent = '';
    img.classList.add('ready');
    const v = img.parentNode;
    v.scrollTo((v.scrollWidth - v.clientWidth) / 2, 0);
  };
  img.onerror = () => { msg.textContent = L.spotFail; };
  const v = /^[0-9a-f]{40}$/.test(sha) ? sha : 'dados';
  img.src = (repo ? 'https://raw.githubusercontent.com/' + repo + '/' + v + '/' : '') + 'radar/' + s.k + '.jpg?t=' + (+s.pic || 0);
  $('spot').showModal();
}

/** Lista de tudo que a loja vende, para quem chegou por um item só. */
function wholeShop(r) {
  const box = el('div', 'whole'), u = el('ul');
  box.append(el('h3', '', T[lang].whole));
  r.s.rows.forEach(x => {
    const li = el('li', x === r ? 'this' : '');
    li.append(icon(x.i.id), el('span', '', x.label + (x.i.qty > 1 ? ' ×' + num(x.i.qty) : '')), zeny(x.i.price));
    u.append(li);
  });
  box.append(u);
  if (r.s.missing) box.append(el('p', 'where old', T[lang].missing(num(r.s.missing))));
  return box;
}

function details(r, inShop) {
  const L = T[lang], b = el('div', 'body'), extra = r.i.extra || [], big = photo(r.i.id);
  if (big) { big.setAttribute('role', 'img'); big.setAttribute('aria-label', r.i.name); b.append(big); }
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
  if (r.best.length) add(L.bestFor, r.best.map(className).join(', '));
  if (dl.children.length) b.append(dl);
  b.append(priceBox(r));
  if (r.i.id) {
    const a = el('a', '', L.db);
    a.href = 'https://landverse.divine-pride.net/database/item/' + r.i.id;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    const p = el('div');
    const u = buildButton(r);
    p.className = 'links';
    if (u) p.append(u);
    p.append(a);
    b.append(p);
  } else b.append(el('div', 'where', L.unknown));
  if (!inShop) b.append(wholeShop(r));
  return b;
}

/** Linha do item e, quando aberta, a linha com os atributos logo abaixo. */
function row(r, inShop, match) {
  const L = T[lang], tr = el('tr', match ? 'r match' : 'r'), head = el('th'), box = el('div', 'name'), th = el('div'), b = el('button', 'open', r.label), out = [tr];
  head.scope = 'row';
  b.type = 'button';
  th.append(b);
  box.append(star(r.label), icon(r.i.id), th);
  head.append(box);
  if (r.type) th.append(el('span', 'sub', game(r.type)));
  const a = $('attr').value;
  if (match && a && r.at[a]) (r.type ? th.lastChild : th).append(el('span', 'hit', attrName(a).replace(/ ?−?%$/, '') + ' ' + (a === 'cast' ? '−' : '+') + num(r.at[a]) + (/%$/.test(attrName(a)) ? '%' : '')));
  if (match && $('cls').value && $('fit').value === 'can' && r.best.includes($('cls').value)) (r.type ? th.lastChild : th).append(el('span', 'hit', L.picked));
  const price = el('td', 'num c-price'), qty = el('td', 'num c-qty' + (r.i.qty > 1 ? '' : ' one'), num(r.i.qty));
  price.append(zeny(r.i.price));
  if (!inShop && r.off) {
    const o = el('span', 'sub');
    o.append(el('b', 'off', percent(r.off)), ' ' + L.usual + ' ' + num(r.now.mid));
    price.append(o);
  }
  qty.dataset.label = L.qty;
  tr.append(head, price, qty);
  if (!inShop) {
    const at = el('td', 'c-place'), box = el('div', 'at'), text = el('div'), when = el('span', 'sub');
    const name = shopName(r.s);
    when.append(seen(r.s, true));
    if (name) { const n = el('div'); n.append(name); text.append(n); }
    text.append(el('span', 'coord', coord(r.s)), when, reportButton(r.s, 'link'));
    box.append(text);
    const acts = el('div', 'acts');
    acts.append(spotButton(r.s), r.s.x ? copyButton(r.s) : '');
    box.append(acts);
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

/** Título de cada parte do equipamento, quando a lista está nessa ordem. */
function heading(part) {
  const tr = el('tr', 'part'), h = el('th', '', part === 'Weapon' ? T[lang].weapons : game(part));
  h.colSpan = 4;
  h.scope = 'colgroup';
  tr.append(h);
  return tr;
}

/** Botão que mostra as outras ofertas do mesmo item, da mais barata para a mais cara. */
function others(g, tr, mark) {
  const b = el('button', 'others'), label = g[0].label;
  let rest = null;
  b.type = 'button';
  const set = on => {
    if (on) wide.add(label); else wide.delete(label);
    b.setAttribute('aria-expanded', String(on));
    b.textContent = on ? T[lang].lessOffers : T[lang].moreOffers(num(g.length - 1));
    if (on && !rest) {
      rest = g.slice(1).flatMap(r => row(r, false, mark(r)));
      const last = tr[0].nextElementSibling && tr[0].nextElementSibling.classList.contains('more-info') ? tr[0].nextElementSibling : tr[0];
      if (tr[0].parentNode) last.after(...rest); else tr.push(...rest);
    } else if (rest && !on) { rest.forEach(x => { if (x.nextElementSibling && x.nextElementSibling.classList.contains('more-info')) x.nextElementSibling.remove(); x.remove(); }); rest = null; }
  };
  b.onclick = e => { e.stopPropagation(); set(!wide.has(label)); };
  tr[0].querySelector('.name > div').append(b);
  set(wide.has(label));
}

function table(list, inShop) {
  const L = T[lang], t = el('table'), h = el('tr'), head = el('thead'), body = el('tbody');
  const col = (cls, text) => { const c = el('th', cls, text); c.scope = 'col'; h.append(c); };
  col('', L.item); col('num c-price', L.price); col('num c-qty', L.qty);
  if (!inShop) col('c-place', L.place);
  if (inShop) { // o cabeçalho se repetiria em cada loja: fica só para o leitor de tela, e as larguras vêm das colunas
    const cols = el('colgroup');
    cols.append(el('col'), el('col', 'w-price'), el('col', 'w-qty'));
    t.className = 'inside';
    t.append(cols);
  }
  head.append(h);
  body.append(...list.flat());
  t.append(head, body);
  return t;
}

/** Estrela que guarda o item nos favoritos. */
function star(label) {
  const b = el('button', 'star'), s = document.createElementNS(SVG, 'svg'), p = document.createElementNS(SVG, 'path');
  b.type = 'button';
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('aria-hidden', 'true');
  p.setAttribute('d', 'M12 3.2l2.7 5.6 6.1.8-4.5 4.2 1.2 6.1L12 16.9 6.5 19.9l1.2-6.1L3.2 9.6l6.1-.8z');
  s.append(p);
  b.append(s);
  b.dataset.fav = label;
  const show = () => { const on = favs.has(label); b.setAttribute('aria-pressed', String(on)); b.setAttribute('aria-label', (on ? T[lang].favDel : T[lang].favAdd)(label)); };
  show();
  b.onclick = e => {
    e.stopPropagation();
    if (!favs.delete(label)) favs.add(label);
    save1('favs', JSON.stringify([...favs]));
    labels();
    if (onlyFavs) render(); else document.querySelectorAll('.star').forEach(x => x.dispatchEvent(new Event('fav')));
  };
  b.addEventListener('fav', show);
  return b;
}

// ---------- histórico de preços ----------

let past = null, pastOf = ''; // o histórico só é baixado quando alguém abre um item

function history1() {
  const v = sha || rev;
  if (past && pastOf === v) return past;
  pastOf = v;
  past = (repo ? fetch('https://raw.githubusercontent.com/' + repo + '/' + (/^[0-9a-f]{40}$/.test(sha) ? sha : 'dados') + '/historico.json').then(r => r.ok ? r.json() : null)
    : new Promise(done => {
      const s = document.createElement('script');
      s.src = 'historico.js?t=' + Date.now();
      s.onload = s.onerror = () => { s.remove(); done(window.HISTORICO || null); };
      document.head.append(s);
    })).catch(() => null).then(d => { if (!d) past = null; return d && d.items ? d.items : null; });
  return past;
}

const dayText = (d, long) => new Date(d * 864e5).toLocaleDateString(T[lang].locale, { timeZone: 'UTC', day: '2-digit', month: '2-digit', ...(long ? { year: 'numeric' } : {}) });
const short = n => n.toLocaleString(T[lang].locale, { notation: 'compact', maximumSignificantDigits: 3 });

/** Preço de agora e o de cada dia. */
function priceBox(r) {
  const L = T[lang], box = el('section', 'prices'), tiles = el('div', 'tiles'), rest = el('div', 'where', L.histLoad);
  const tile = (k, v) => { const t = el('div'); t.append(el('span', 'sub', k), v); tiles.append(t); };
  tile(L.lowNow, zeny(r.now.low));
  tile(L.usualNow, zeny(r.now.mid));
  box.append(el('h3', '', L.priceBox), tiles, rest);
  history1().then(all => {
    const days = all && has(all, r.label) ? all[r.label] : [];
    if (!days.length) { rest.textContent = L.noHist; return; }
    tile(L.lowEver, zeny(Math.min(r.now.low, ...days.map(d => d[1]))));
    const first = Object.values(all).reduce((m, d) => Math.min(m, d[0][0]), Infinity);
    rest.replaceWith(...(days.length > 1 ? [chart(r.label, days)] : []), numbers(days), el('p', 'where', L.since(dayText(first, true))));
  });
  return box;
}

function numbers(days) {
  const L = T[lang], d = el('details'), t = el('table', 'nums'), h = el('tr'), body = el('tbody'), head = el('thead');
  for (const k of [L.day, L.low, L.mid, L.shopsCol]) { const c = el('th', '', k); c.scope = 'col'; h.append(c); }
  head.append(h);
  [...days].reverse().forEach(x => { const tr = el('tr'); tr.append(el('td', '', dayText(x[0])), el('td', '', num(x[1])), el('td', '', num(x[2])), el('td', '', num(x[3]))); body.append(tr); });
  t.append(head, body);
  d.append(el('summary', '', L.numbers), t);
  return d;
}

/** Duas linhas por dia: preço comum e menor preço. O dia sob o mouse (ou setas do teclado) aparece na legenda. */
function chart(label, days) {
  const L = T[lang], W = 380, H = 150, left = 46, right = 12, top = 10, bottom = 22, fig = el('figure', 'chart'), s = document.createElementNS(SVG, 'svg');
  const node = (tag, a, text) => { const e = document.createElementNS(SVG, tag); for (const k in a) e.setAttribute(k, a[k]); if (text !== undefined) e.textContent = text; s.append(e); return e; };
  const from = days[0][0], to = days[days.length - 1][0], all = days.flatMap(d => [d[1], d[2]]);
  let lo = Math.min(...all), hi = Math.max(...all);
  const pad = (hi - lo) * 0.12 || hi * 0.1 || 1;
  lo = Math.max(0, lo - pad); hi += pad;
  const x = d => left + (W - left - right) * (d - from) / (to - from), y = v => top + (H - top - bottom) * (1 - (v - lo) / (hi - lo));
  s.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
  s.setAttribute('role', 'img');
  s.setAttribute('aria-label', L.chart(label));
  s.setAttribute('tabindex', '0');
  for (const f of [0, 0.5, 1]) {
    const v = lo + (hi - lo) * f;
    node('line', { x1: left, x2: W - right, y1: y(v), y2: y(v), class: 'grid' });
    node('text', { x: left - 6, y: y(v) + 4, 'text-anchor': 'end' }, short(Math.round(v)));
  }
  node('text', { x: left, y: H - 5 }, dayText(from));
  node('text', { x: W - right, y: H - 5, 'text-anchor': 'end' }, dayText(to));
  const cross = node('line', { y1: top, y2: H - bottom, class: 'cross' }), dots = [];
  [[2, 'usual'], [1, 'low']].forEach(([i, cls]) => {
    node('polyline', { points: days.map(d => x(d[0]) + ',' + y(d[i])).join(' '), class: 'l ' + cls });
    if (days.length <= 14) days.forEach(d => node('circle', { cx: x(d[0]), cy: y(d[i]), r: 3, class: 'p ' + cls }));
    dots.push([node('circle', { r: 4.5, class: 'p ' + cls }), i]);
  });
  const cap = el('figcaption'), when = el('strong'), val = {};
  cap.append(when);
  for (const [i, cls, name] of [[2, 'usual', L.mid], [1, 'low', L.low]]) { const k = el('span', 'key ' + cls), b = el('b'); k.append(name + ' ', b); val[i] = b; cap.append(k); }
  let at = days.length - 1;
  const show = n => {
    at = Math.max(0, Math.min(days.length - 1, n));
    const d = days[at];
    when.textContent = dayText(d[0]);
    for (const i of [1, 2]) val[i].textContent = num(d[i]);
    cross.setAttribute('x1', x(d[0])); cross.setAttribute('x2', x(d[0]));
    dots.forEach(([c, i]) => { c.setAttribute('cx', x(d[0])); c.setAttribute('cy', y(d[i])); });
  };
  s.onpointermove = s.onpointerdown = e => {
    const b = s.getBoundingClientRect(), px = (e.clientX - b.left) * W / b.width;
    show(days.reduce((m, d, i) => Math.abs(x(d[0]) - px) < Math.abs(x(days[m][0]) - px) ? i : m, 0));
  };
  s.onpointerleave = () => show(days.length - 1);
  s.onkeydown = e => { const k = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (k) { e.preventDefault(); show(at + k); } };
  show(at);
  fig.append(cap, s);
  return fig;
}

/** A loja inteira: todos os itens, com os que bateram na busca marcados. */
function card(s, hits, filtered) {
  const c = el('section', 'box'), h = el('div', 'head'), who = el('div', 'who1'), sub = el('div', 'where'), go = el('div', 'go1');
  const name = shopName(s), title = el('h2', name ? '' : 'coord');
  title.append(name || coord(s));
  sub.append(el('span', '', T[lang].itemsN(num(s.rows.length))), seen(s));
  who.append(title, sub);
  if (name) go.append(el('span', 'coord', coord(s)));
  const acts = el('div', 'acts');
  acts.append(spotButton(s), s.x ? copyButton(s) : '', reportButton(s, 'copy'));
  go.append(acts);
  h.append(who, go);
  c.append(h, table(s.rows.map(r => row(r, true, filtered && hits.has(r))), true));
  if (s.missing) c.append(el('p', 'miss', T[lang].missing(num(s.missing))));
  return c;
}

const stat = (r, k) => (r.info.a.find(a => a[0] === k) || [])[1] || '';
const MAGIC = ['Wizard', 'Sage', 'Priest'];
const power = (r, cls) => r.part === 'Weapon' ? (MAGIC.includes(cls) ? 1000 * (r.at['MATK %'] || 0) : 0) + (parseInt(stat(r, 'Attack'), 10) || 0) : parseInt(stat(r, 'Defense'), 10) || 0;

/** Aviso de onde vem a recomendação, com o link da página da classe. */
function source(cls) {
  const L = T[lang], a = el('a', '', 'iRO Wiki Classic · ' + cls);
  a.href = 'https://irowiki.org/classic/' + (CLASSES[cls].page || cls);
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  return [L.source + ' ', a, '. '];
}

function render() {
  const L = T[lang];
  fresh();
  filtersOn();
  document.title = 'Bekka Finder · ' + L.search;
  if (!loaded) { $('count').textContent = asked ? L.fail : L.loading; return; }
  const words = fold($('q').value).split(/\s+/).filter(Boolean), type = $('type').value, max = parsePrice($('max').value);
  const refine = +$('refine').value || 0, slots = +$('slots').value || 0, attr = $('attr').value, min = +$('min').value || 0, cls = $('cls').value, only = $('fit').value === 'can' ? 'can' : 'best', deals = view === 'deals', since = Date.now() / 1000 - $('age').value * 3600;
  // slots = -1 quer dizer "não conferido": só sai da lista quando a pessoa filtra por slots.
  const hit = rows.filter(r => r.s.seen >= since && (!deals || r.off) && (!onlyFavs || favs.has(r.label)) && (!cls || r[only].includes(cls)) && (!type || r.type === type) && r.i.price <= max && r.i.refine >= refine && (!slots || r.i.slots >= slots) && (!attr || r.at[attr] >= Math.max(1, min)) && words.every(w => r.hay.includes(w)));
  // Quem bate no nome vem antes de quem só bate na descrição.
  const rank = r => words.length && words.every(w => r.key.includes(w)) ? 0 : 1;
  const by = {
    off: (a, b) => b.off - a.off || a.i.price - b.i.price,
    cheap: (a, b) => a.i.price - b.i.price, dear: (a, b) => b.i.price - a.i.price,
    recent: (a, b) => b.i.seen - a.i.seen || a.i.price - b.i.price, name: (a, b) => a.i.name.localeCompare(b.i.name) || a.i.price - b.i.price,
    // Arma: a mais forte primeiro (dano mágico para quem vive de magia). Armadura: a de maior defesa. Carta: junto das que vão no mesmo lugar.
    part: (a, b) => PARTS.indexOf(a.part) - PARTS.indexOf(b.part) || (a.part === 'Card' ? stat(a, 'Compound on').localeCompare(stat(b, 'Compound on')) : power(b, cls) - power(a, cls)) || a.i.name.localeCompare(b.i.name) || a.i.price - b.i.price,
    attr: (a, b) => (b.at[attr] || 0) - (a.at[attr] || 0) || a.i.price - b.i.price
  }[$('sort').value];
  hit.sort((a, b) => rank(a) - rank(b) || by(a, b));
  const shops = [...new Set(hit.map(r => r.s))], grouped = $('sort').value === 'part' && view !== 'shops';
  // Por equipamento, cada item aparece uma vez, na oferta mais barata; as outras abrem embaixo.
  const byLabel = new Map();
  if (grouped) for (const r of hit) { if (byLabel.has(r.label)) byLabel.get(r.label).push(r); else byLabel.set(r.label, [r]); }
  const list = grouped ? [...byLabel.values()] : hit.map(r => [r]), total = (view === 'shops' ? shops : list).length;
  $('count').textContent = hit.length ? L.results(num(hit.length), num(shops.length)) : !rows.length ? L.empty : onlyFavs ? (favs.size ? L.noFavsNow : L.noFavs) : deals ? L.noDeals : cls && only === 'best' ? L.noBest(className(cls)) : L.none;
  const n = rows.filter(r => r.off && r.s.seen >= since).length;
  $('dealn').textContent = n ? num(n) : '';
  // Favorito que ninguém vende agora não tem linha na lista: aparece só o nome.
  const selling = onlyFavs ? new Set(rows.map(r => r.label)) : null, away = onlyFavs ? [...favs].filter(f => !selling.has(f)) : [];
  const note = [deals && hit.length ? L.dealNote : '', away.length ? L.favGone + away.join(', ') : ''].filter(Boolean).join(' ');
  $('note').replaceChildren(...(cls && only === 'best' ? source(cls) : []), note);
  $('note').hidden = !$('note').textContent;
  if (!hit.length) $('list').replaceChildren();
  else if (view === 'shops') {
    const hits = new Set(hit), filtered = words.length > 0 || !!cls || !!type || max !== Infinity || refine > 0 || slots > 0 || !!attr || onlyFavs;
    $('list').replaceChildren(...shops.slice(0, shown).map(s => card(s, hits, filtered)));
  } else {
    const c = el('div', 'box');
    const mark = r => !!attr || (!!cls && only === 'can' && r.best.includes(cls));
    let part = '';
    c.append(table(list.slice(0, shown).map(g => {
      const r = g[0], tr = row(r, false, mark(r));
      if (g.length > 1) others(g, tr, mark);
      if (!grouped || words.length || r.part === part) return tr;
      part = r.part;
      return [heading(part), ...tr];
    }), false));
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
const restart = () => { shown = PAGE; render(); $('scroll').scrollTop = 0; address(); };
const search = () => { clearTimeout(wait); restart(); };

// ---------- link da busca ----------

const FIELDS = { q: '', cls: '', fit: 'best', type: '', attr: '', min: '', max: '', refine: '', slots: '', age: '24', sort: 'cheap' };
/** Quantos filtros estão ligados: aparece no botão e na aba, para ninguém esquecer um ligado. */
const NOT_FILTER = ['q', 'fit', 'min', 'sort'];
function filtersOn() {
  const n = Object.keys(FIELDS).filter(k => !NOT_FILTER.includes(k) && $(k).options?.length !== 0 && $(k).value.trim() !== FIELDS[k]).length;
  document.querySelectorAll('[data-n]').forEach(b => { b.textContent = n ? num(n) : ''; });
  $('clear').disabled = !n;
}
/** Ordem de cada situação quando a pessoa não escolheu outra. */
const usualSort = () => view === 'deals' ? 'off' : $('attr').value ? 'attr' : $('cls').value ? 'part' : 'cheap';
/** A busca atual como endereço. Só entra o que foi mudado. */
function link() {
  const p = new URLSearchParams();
  if (view !== 'shops') p.set('view', view);
  for (const k in FIELDS) { const v = $(k).value.trim(); if (v && v !== (k === 'sort' ? usualSort() : FIELDS[k]) && !(k === 'fit' && !$('cls').value)) p.set(k, v); }
  const s = p.toString();
  return s ? '?' + s : '';
}
function address() {
  if (loaded && repo) try { window.history.replaceState(null, '', location.pathname + link()); } catch (e) { /* trocas demais em pouco tempo */ }
}
/** Preenche a busca com o que veio no endereço. Tipo e atributo só existem na lista depois que os dados chegam. */
function fromAddress() {
  const p = new URLSearchParams(location.search);
  for (const k in FIELDS) {
    const v = (p.get(k) || '').slice(0, 80);
    if (k === 'sort') { labels(); $('sort').value = usualSort(); } // a ordem depende da classe, do atributo e da visão
    if (!v) continue;
    const f = $(k);
    if (f.tagName !== 'SELECT' || [...f.options].some(o => o.value === v)) f.value = v;
  }
}
$('share').onclick = async () => {
  const url = 'https://bekkafinder.xyz/' + link(), w = $('share').querySelector('.word');
  try { await navigator.clipboard.writeText(url); } catch (e) { window.prompt(T[lang].shareHint, url); return; }
  $('share').classList.add('ok');
  w.textContent = T[lang].shared;
  setTimeout(() => { $('share').classList.remove('ok'); w.textContent = T[lang].share; }, 1800);
};
// ---------- doação ----------

$('wallet').textContent = WALLET;
document.querySelectorAll('[data-donate]').forEach(b => { b.onclick = () => $('donate').showModal(); });
$('donate-close').onclick = () => $('donate').close();
$('donate').onclick = e => { if (e.target === $('donate')) $('donate').close(); }; // clique fora da caixa
$('seller-open').onclick = () => $('seller').showModal();
$('seller-close').onclick = () => $('seller').close();
$('seller').onclick = e => { if (e.target === $('seller')) $('seller').close(); };
$('seller-copy').onclick = async () => {
  const b = $('seller-copy');
  try { await navigator.clipboard.writeText($('seller-user').textContent); } catch (e) { getSelection().selectAllChildren($('seller-user')); return; }
  b.textContent = T[lang].copied;
  setTimeout(() => { b.textContent = T[lang].rmtCopy; }, 1800);
};
$('alert-open').onclick = openAlert;
$('alert-close').onclick = () => $('alert').close();
$('al-item').onclick = openFind;
$('find-close').onclick = () => $('find').close();
$('find').onclick = e => { if (e.target === $('find')) $('find').close(); };
let findWait;
$('find-q').oninput = () => { clearTimeout(findWait); findWait = setTimeout(findItems, 90); };
$('find-q').onkeydown = e => { if (e.key === 'Enter' || e.key === 'ArrowDown') { e.preventDefault(); clearTimeout(findWait); findItems(); $('find-list').firstElementChild?.focus(); } };
$('find-list').onkeydown = e => {
  const to = { ArrowDown: 'nextElementSibling', ArrowUp: 'previousElementSibling' }[e.key];
  if (!to) return;
  e.preventDefault();
  (document.activeElement[to] || (e.key === 'ArrowUp' ? $('find-q') : document.activeElement)).focus();
};
$('alert').onclick = e => { if (e.target === $('alert')) $('alert').close(); };
$('al-ok').onclick = createAlert;
for (const id of ['al-max', 'al-refine', 'al-user']) $(id).onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); createAlert(); } };
$('spot-close').onclick = () => $('spot').close();
$('spot').onclick = e => { if (e.target === $('spot')) $('spot').close(); };
$('donate-copy').onclick = async () => {
  const b = $('donate-copy');
  try { await navigator.clipboard.writeText(WALLET); } catch (e) { getSelection().selectAllChildren($('wallet')); return; }
  b.textContent = T[lang].copied;
  setTimeout(() => { b.textContent = T[lang].walletCopy; }, 1800);
};
$('favs').onclick = () => { onlyFavs = !onlyFavs; labels(); restart(); };

// Escolher atributo ou classe já põe a lista na ordem certa; limpar volta à ordem de costume.
function reorder(id) {
  const now = $('sort').value;
  labels();
  if ($(id).value || now === (id === 'attr' ? 'attr' : 'part')) $('sort').value = usualSort();
}
$('attr').addEventListener('input', () => { if (!$('attr').value) $('min').value = ''; reorder('attr'); });
$('cls').addEventListener('input', () => {
  if ($('cls').value && view === 'shops') view = 'items'; // melhores itens se compara item por item
  reorder('cls');
});
for (const id of ['q', 'cls', 'fit', 'attr', 'min', 'max', 'refine', 'slots', 'type', 'age', 'sort'])
  $(id).addEventListener('input', () => { clearTimeout(wait); wait = setTimeout(search, 120); });
$('go').onclick = search;
$('q').onkeydown = e => { if (e.key === 'Enter') search(); };
document.querySelectorAll('[data-view]').forEach(b => {
  b.onclick = () => {
    const was = view;
    view = b.dataset.view;
    save1('view', view);
    if (view === 'deals' && was !== 'deals') sortBefore = $('sort').value;
    const back = was === 'deals' && view !== 'deals' && $('sort').value === 'off';
    labels();
    if (view === 'deals' && was !== 'deals') $('sort').value = 'off';
    if (back) $('sort').value = sortBefore === 'cheap' || ![...$('sort').options].some(o => o.value === sortBefore) ? usualSort() : sortBefore;
    restart();
  };
});
let sortBefore = 'cheap';
$('clear').onclick = () => {
  for (const k in FIELDS) if (k !== 'q' && k !== 'sort') $(k).value = FIELDS[k];
  labels();
  $('sort').value = usualSort();
  restart();
  $('cls').focus();
};
$('more').onclick = () => { shown += PAGE; render(); };
function setLang(to) {
  lang = to;
  save1('lang', lang);
  labels();
  render();
  if (window.refreshBuild) refreshBuild();
}
$('lang').onchange = () => setLang($('lang').value);
/** Nota de atualização: cada pessoa vê uma vez, logo depois do idioma. Nova nota = novo valor aqui. */
const NEWS = '2026-12-28-alerta';
let toldNews = load1('news') === NEWS;
function news() {
  if (toldNews || $('news').open) return;
  $('news-try').hidden = $('alert-open').hidden;
  $('news').showModal();
  $('news-ok').focus();
}
$('news').addEventListener('cancel', e => e.preventDefault());
$('news').addEventListener('close', news); // só os botões marcam como vista
const seenNews = () => { toldNews = true; save1('news', NEWS); $('news').close(); };
$('news-ok').onclick = seenNews;
$('news-try').onclick = () => { seenNews(); openAlert(); };
$('news-all').onclick = () => { seenNews(); openLog(); };

/** Página de atualizações (lista em novidades.js), montada no idioma da vez. */
function showLog() {
  const L = T[lang], day = d => new Date(d + 'T12:00:00').toLocaleDateString(LANGS[lang], { day: 'numeric', month: 'long', year: 'numeric' });
  $('log-list').replaceChildren(...LOG.map(d => {
    const part = el('section');
    part.append(el('h3', '', day(d.day)), ...d.list.map(n => {
      const a = el('article'), [title, text] = n[lang];
      a.append(el('span', n.kind === 'new' ? 'kind fresh' : 'kind', n.kind === 'new' ? L.kNew : L.kBetter), el('h4', '', title), el('p', '', text));
      if (n.guide) { const o = el('ol'); o.append(...[L.news1, L.news2, L.news3, L.news4].map(t => el('li', '', t))); a.append(o); }
      if (n.img) { const i = el('img'); i.loading = 'lazy'; i.width = 720; i.height = 320; i.alt = ''; i.src = n.img; a.append(i); }
      return a;
    }));
    return part;
  }));
}
function openLog() { showLog(); $('log').showModal(); $('log-list').scrollTop = 0; }
document.querySelectorAll('[data-log]').forEach(b => { b.onclick = openLog; });
$('log-close').onclick = () => $('log').close();

/** Todo carregamento da página começa pela escolha do idioma; só um dos botões fecha a janela. */
{
  const w = $('welcome');
  let chosen = false;
  const ask = () => {
    chosen = false;
    if (!w.open) w.showModal();
    w.querySelector('[data-lang="' + lang + '"]').focus();
  };
  w.querySelectorAll('[data-lang]').forEach(b => { b.onclick = () => { chosen = true; setLang(b.dataset.lang); w.close(); }; });
  w.addEventListener('cancel', e => e.preventDefault());
  w.addEventListener('close', () => { if (chosen) news(); else ask(); });
  addEventListener('pageshow', e => { if (e.persisted) ask(); });
  ask();
}
$('theme').onclick = () => {
  theme = theme === 'dark' ? 'light' : 'dark';
  save1('theme', theme);
  document.documentElement.dataset.theme = theme;
  labels();
};
{
  const v = new URLSearchParams(location.search);
  if (VIEWS.includes(v.get('view'))) view = v.get('view');
  else if ([...v.keys()].some(k => k in FIELDS)) view = 'shops';
}
labels();
render();
function redraw() { labels(); render(); if (window.refreshBuild) refreshBuild(); }
load().then(() => { asked = true; labels(); fromAddress(); redraw(); });
loadReports();
setInterval(async () => { if (!document.hidden && await load()) redraw(); }, EVERY);
setInterval(() => { if (!document.hidden) loadReports(); }, 180000);
setInterval(() => { if (loaded) { fresh(); document.querySelectorAll('.seen').forEach(x => x.dispatchEvent(new Event('tick'))); } }, 30000);

/** Versão nova no ar: a página recarrega sozinha. Quem está preenchendo um alerta tem até 5 minutos para terminar. */
const VERSION = '20261228l';
let waited = 0;
async function newVersion() {
  const r = await fetch('versao.json', { cache: 'no-store' });
  if (!r.ok) return;
  const { v } = await r.json();
  if (!/^\d{8}[a-z]{1,2}$/.test(v || '') || v === VERSION) return;
  if ($('alert').open && ++waited < 5) return;
  // Uma tentativa a cada 10 minutos por versão, para a página nunca ficar recarregando sem parar.
  try {
    const last = JSON.parse(sessionStorage.getItem('reload') || 'null');
    if (last && last.v === v && Date.now() - last.at < 600000) return;
    sessionStorage.setItem('reload', JSON.stringify({ v, at: Date.now() }));
  } catch (e) { return; }
  location.reload();
}
if (repo) setInterval(() => newVersion().catch(() => {}), 60000);
