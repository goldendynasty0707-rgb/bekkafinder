'use strict';
// Painel do Builder. As contas ficam em contas.js; aqui só a tela. Texto do jogo entra na página por textContent.
const START = () => ({ cls: 'Wizard', lv: 99, job: 50, vip: false, base: Object.fromEntries(STATS.map(s => [s, 1])), gear: {} });
const text1 = (v, n) => typeof v === 'string' ? v.slice(0, n) : '';
const range = (v, lo, hi, usual) => Number.isFinite(+v) && v !== '' && v !== null ? Math.min(hi, Math.max(lo, trunc(+v))) : usual;
const pairs = v => Array.isArray(v) ? v.filter(Array.isArray).slice(0, 30).map(x => [text1(x[0], 80), text1(x[1], 300)]) : [];
/** Oferta guardada na build, sempre com o mesmo formato, venha da lista ou do navegador. */
const offer = o => ({
  id: range(o.id, 0, 1e8, 0), name: text1(o.name, 120), label: text1(o.label, 160), type: text1(o.type, 60), refine: range(o.refine, 0, 20, 0), slots: range(o.slots, -1, 4, 0), affix: text1(o.affix, 80),
  a: pairs(o.a), e: (Array.isArray(o.e) ? o.e : []).slice(0, 80).map(t => text1(t, 400)), price: range(o.price, 0, 1e12, 0)
});
const asOffer = r => offer({ ...r.i, label: r.label, type: r.type, a: r.info.a, e: [...r.info.e, ...(r.i.extra || [])] });

let build = START();
try {
  const v = JSON.parse(load1('build') || 'null');
  if (v && CLASSES[v.cls]) {
    build = { ...START(), cls: v.cls, lv: range(v.lv, 1, 99, 99), job: range(v.job, 1, 50, 50), vip: v.vip === true };
    for (const s of STATS) build.base[s] = range((v.base || {})[s], 1, 99, 1);
    for (const s of SLOTS) if (v.gear && v.gear[s] && v.gear[s].o) {
      const o = offer(v.gear[s].o);
      if (takes(o, s, build.cls).length) build.gear[s] = { o, refine: range(v.gear[s].refine, 0, 20, 0), cards: (v.gear[s].cards || []).slice(0, slotsOf(o)).map(c => c && partOf(c.type) === 'Card' ? offer(c) : null) };
    }
  }
} catch (e) { build = START(); }
const keep = () => save1('build', JSON.stringify(build));

/** As ofertas do momento, uma por item, na mais barata. */
let stock = new Map();
const stockKey = o => o.id + '|' + o.label;
function restock() {
  stock = new Map();
  for (const r of rows) {
    if (!r.i.id || !partOf(r.type)) continue;
    const k = stockKey({ id: r.i.id, label: r.label }), was = stock.get(k);
    if (!was) stock.set(k, { r, shops: new Set([r.s]) });
    else { was.shops.add(r.s); if (r.i.price < was.r.i.price) was.r = r; }
  }
}

// Coluna da esquerda: Filtros e Builder em abas. Em tela larga fica sempre à vista; nas outras é uma gaveta.
const wide1 = window.matchMedia('(min-width: 1180px)');
const panel = $('build'), left = $('left');
let tab = load1('tab') === 'build' ? 'build' : 'filters', drawer = false, opener = null;
function placePanel() {
  const on = wide1.matches || drawer;
  left.hidden = !on;
  $('shade').hidden = wide1.matches || !drawer;
  $('left-close').hidden = wide1.matches;
  panel.hidden = tab !== 'build';
  $('pane-filters').hidden = tab !== 'filters';
  document.querySelectorAll('[data-tab]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.tab === tab)));
  $('filters').setAttribute('aria-expanded', String(on && tab === 'filters'));
  document.querySelectorAll('[data-build]').forEach(b => b.setAttribute('aria-expanded', String(on && tab === 'build')));
}
function openTab(t, from) {
  tab = t;
  save1('tab', t);
  if (!wide1.matches) { drawer = true; if (from) opener = from; }
  placePanel();
  $('tab-' + t).focus();
}
function closePanel() { drawer = false; placePanel(); if (opener) opener.focus(); }
wide1.addEventListener('change', () => { drawer = false; placePanel(); });
document.querySelectorAll('[data-build]').forEach(b => { b.onclick = () => openTab('build', b); });
$('filters').onclick = () => openTab('filters', $('filters'));
document.querySelectorAll('[data-tab]').forEach(b => { b.onclick = () => openTab(b.dataset.tab); });
$('left-close').onclick = $('shade').onclick = closePanel;
left.onkeydown = e => { if (e.key === 'Escape' && !wide1.matches) closePanel(); };

// ---------- personagem ----------

const inputs = {};
for (const s of STATS) {
  const row = el('div', 'stat'), l = el('label', '', s), i = el('input');
  i.type = 'number'; i.min = 1; i.max = 99; i.id = 'b-' + s; l.htmlFor = i.id; i.inputMode = 'numeric';
  i.oninput = () => { build.base[s] = range(i.value, 1, 99, 1); changed(); };
  i.onblur = () => { i.value = build.base[s]; };
  const plus = el('span', 'plus'), sum = el('b');
  row.append(l, i, plus, sum);
  $('b-stats').append(row);
  inputs[s] = { i, plus, sum };
}
for (const [id, k, hi] of [['b-lv', 'lv', 99], ['b-job', 'job', 50]]) {
  $(id).oninput = () => { build[k] = range($(id).value, 1, hi, 1); changed(); };
  $(id).onblur = () => { $(id).value = build[k]; };
}
$('b-cls').oninput = () => {
  build.cls = $('b-cls').value;
  for (const s of SLOTS) if (build.gear[s] && !takes(build.gear[s].o, s, build.cls).length) delete build.gear[s]; // a segunda arma é só do Assassin
  changed();
};
$('b-vip').onchange = () => { build.vip = $('b-vip').checked; changed(); };
$('b-reset').onclick = () => { build = { ...START(), cls: build.cls }; fields(); changed(); };

/** Põe o que está na build nos campos. */
function fields() {
  fill($('b-cls'), Object.keys(CLASSES).map(c => [c, className(c)]).sort((a, b) => a[1].localeCompare(b[1], T[lang].locale)));
  $('b-cls').value = build.cls;
  $('b-lv').value = build.lv; $('b-job').value = build.job; $('b-vip').checked = build.vip;
  for (const s of STATS) inputs[s].i.value = build.base[s];
}
function changed() { keep(); showBuild(); }

// ---------- tela ----------

/** Põe o item no lugar e tira o que não cabe junto. */
function wear(slot, o) {
  const use = takes(o, slot, build.cls);
  for (const s of SLOTS) if (build.gear[s] && takes(build.gear[s].o, s, build.cls).some(x => use.includes(x))) delete build.gear[s];
  build.gear[slot] = { o, refine: o.refine, cards: [] };
}

function gearRow(slot) {
  const L = T[lang], g = build.gear[slot], box = el('div', 'gear'), text = el('div', 'gtext'), b = el('button', 'pickb');
  const holder = SLOTS.find(s => s !== slot && build.gear[s] && takes(build.gear[s].o, s, build.cls).includes(slot));
  b.type = 'button';
  b.dataset.at = slot;
  b.onclick = () => choose(slot);
  text.append(el('span', 'sub', L.bParts[slot]), b);
  if (!g) {
    box.append(el('span', 'ic none'), text);
    b.textContent = holder ? L.bTaken(build.gear[holder].o.name) : L.bEmpty;
    b.classList.add('empty');
    return box;
  }
  const o = g.o, why = blocked(o, build), n = slotsOf(o);
  b.textContent = (g.refine ? '+' + g.refine + ' ' : '') + (o.affix ? o.affix + ' ' : '') + o.name + (n ? ' [' + n + ']' : '');
  if (refinable(o)) {
    const s = el('select'), top = Math.max(10, o.refine);
    s.setAttribute('aria-label', L.bRefine + ' · ' + o.name);
    s.dataset.at = slot + '-r';
    fill(s, Array.from({ length: top + 1 }, (_, i) => [String(i), '+' + i]));
    s.value = String(g.refine);
    s.onchange = () => { g.refine = +s.value; changed(); };
    box.append(icon(o.id), text, s);
  } else box.append(icon(o.id), text);
  const x = el('button', 'x', '×');
  x.type = 'button';
  x.setAttribute('aria-label', L.bRemove(o.name));
  x.onclick = () => { delete build.gear[slot]; changed(); panel.querySelector('[data-at="' + slot + '"]').focus(); };
  box.append(x);
  if (why) text.append(el('span', 'warnt', why === 'class' ? L.bNotClass : L.bNeeds(why)));
  if (n) {
    const cards = el('div', 'cards');
    for (let i = 0; i < n; i++) {
      const c = g.cards[i], k = el('button', c ? 'cardb' : 'cardb empty');
      k.type = 'button';
      k.dataset.at = slot + '-' + i;
      if (c) k.append(icon(c.id));
      k.append(el('span', '', c ? c.name.replace(/ Card$/, '') : L.bCard));
      k.onclick = () => choose(slot, i);
      cards.append(k);
    }
    text.append(cards);
    if (o.slots < 0) text.append(el('span', 'sub', L.bSlots(n)));
  }
  return box;
}

function showBuild() {
  const L = T[lang], r = calc(build), at = document.activeElement && document.activeElement.dataset.at;
  for (const s of STATS) { inputs[s].plus.textContent = (r.bonus[s] < 0 ? '−' : '+') + Math.abs(r.bonus[s]); inputs[s].sum.textContent = r.total[s]; }
  $('b-left').textContent = r.left < 0 ? L.bOver(num(-r.left)) : L.bLeft(num(r.left));
  $('b-left').classList.toggle('warnt', r.left < 0);
  const line = (k, v) => { const d = el('div'); d.append(el('dt', '', k), el('dd', '', v)); return d; };
  const two = ([a, b]) => num(a) + (b < 0 ? ' − ' : ' + ') + num(Math.abs(b));
  $('b-status').replaceChildren(line('HP', num(r.hp)), line('SP', num(r.sp)), line('ATK', two(r.atk)), line('DEF', two(r.def)), line('MATK', two(r.matk)), line('MDEF', two(r.mdef)),
    line('HIT', num(r.hit)), line('FLEE', two(r.flee)), line('CRIT', num(r.crit)), line(L.bWeight, num(r.weight)), ...(r.arrow ? [line(L.bArrow, '+' + num(r.arrow))] : []));
  $('b-gear').replaceChildren(...SLOTS.filter(s => s !== 'arrow' || ARCHERS.includes(build.cls)).map(gearRow));
  $('b-effects').replaceChildren(...r.effects.map(t => el('li', '', t)));
  $('b-fx').hidden = !r.effects.length;
  $('b-open').replaceChildren(...r.open.map(([n, t]) => { const li = el('li'); li.append(el('b', '', n), ': ' + t); return li; }));
  $('b-fx2').hidden = !r.open.length;
  shopping();
  if (at) { const e = panel.querySelector('[data-at="' + at + '"]'); if (e) e.focus(); }
}

/** Quanto custa a build e onde está cada peça, na oferta mais barata de agora. */
function shopping() {
  const L = T[lang], list = SLOTS.flatMap(s => build.gear[s] ? [build.gear[s].o, ...build.gear[s].cards.filter(Boolean)] : []), byShop = new Map(), gone = [];
  let cost = 0;
  const used = new Map(); // duas peças iguais só saem da mesma oferta se ela tiver duas
  for (const o of list) {
    const r = rows.filter(x => x.i.id === o.id && x.label === o.label && (used.get(x) || 0) < x.i.qty).sort((x, y) => x.i.price - y.i.price)[0];
    if (!r) { gone.push(o); continue; }
    used.set(r, (used.get(r) || 0) + 1);
    cost += r.i.price;
    if (!byShop.has(r.s)) byShop.set(r.s, []);
    byShop.get(r.s).push(r);
  }
  $('b-buy').hidden = !list.length;
  $('b-cost').replaceChildren(zeny(cost));
  $('b-shops').replaceChildren(...[...byShop].map(([s, rs]) => {
    const d = el('div', 'buy'), h = el('div', 'at'), t = el('div');
    t.append(el('span', 'coord', coord(s)), seen(s, true));
    h.append(t);
    if (s.x) h.append(copyButton(s));
    d.append(h, ...rs.map(r => { const p = el('div', 'piece'); p.append(icon(r.i.id), el('span', '', r.label), zeny(r.i.price)); return p; }));
    return d;
  }), ...(gone.length && loaded ? [el('p', 'warnt', L.bGone + ' ' + gone.map(o => o.label).join(', '))] : []));
  const more = SLOTS.some(s => build.gear[s] && build.gear[s].refine > build.gear[s].o.refine);
  $('b-refnote').hidden = !more;
}

// ---------- escolha do item ----------

let want = null; // { slot, card }
function choose(slot, card) {
  want = { slot, card };
  $('pick-q').value = '';
  options();
  $('pick').showModal();
  $('pick-list').scrollTop = 0;
}
function options() {
  const L = T[lang], { slot, card } = want, isCard = card !== undefined, host = build.gear[slot], words = fold($('pick-q').value).split(/\s+/).filter(Boolean);
  $('pick-title').textContent = isCard ? L.bCard + ' · ' + host.o.name : L.bParts[slot];
  const list = [...stock.values()].filter(({ r }) => {
    const o = { type: r.type, a: r.info.a };
    return (isCard ? cardFits(o, host.o) : takes(o, slot, build.cls).length && r.can.includes(build.cls)) && words.every(w => r.hay.includes(w));
  }).map(s => ({ ...s, o: asOffer(s.r), good: isCard ? classInfo(s.r.i.name, s.r.type, s.r.info.a).best.includes(build.cls) : s.r.best.includes(build.cls) }));
  const late = x => !!blocked(x.o, build);
  list.sort((a, b) => late(a) - late(b) || b.good - a.good || a.o.name.localeCompare(b.o.name) || a.o.price - b.o.price);
  const now = calc(build), short1 = r => ({ HP: r.hp, SP: r.sp, ATK: r.atk[0] + r.atk[1], MATK: r.matk[0] + r.matk[1], DEF: r.def[0] + r.def[1], MDEF: r.mdef[0] + r.mdef[1], HIT: r.hit, FLEE: r.flee[0], CRIT: r.crit });
  const was = short1(now);
  $('pick-none').hidden = !!list.length;
  $('pick-none').textContent = !loaded ? L.loading : words.length ? L.none : L.bNone;
  $('pick-list').replaceChildren(...list.map(x => {
    const b = el('button', 'opt'), t = el('span', 'otext'), why = blocked(x.o, build), head = el('span', 'ohead');
    b.type = 'button';
    b.disabled = !!why;
    head.append(el('b', '', x.o.label));
    if (x.good) head.append(el('span', 'hit', L.picked));
    t.append(head);
    if (x.o.e.length) t.append(el('span', 'sub', x.o.e.slice(0, 3).join(' · ') + (x.o.e.length > 3 ? ' …' : '')));
    // O que muda na build de agora se a pessoa escolher este item.
    const saved = { ...build.gear };
    if (!why) {
      if (isCard) { const cards = [...host.cards]; cards[card] = x.o; build.gear[slot] = { ...host, cards }; } else wear(slot, x.o);
      const then = short1(calc(build)), diff = el('span', 'diff');
      build.gear = saved;
      for (const k in then) { const d = then[k] - was[k]; if (d) diff.append(el('span', d > 0 ? 'up' : 'down', k + ' ' + (d > 0 ? '+' : '−') + num(Math.abs(d)))); }
      if (diff.children.length) t.append(diff);
    } else t.append(el('span', 'warnt', L.bNeeds(why)));
    const p = el('span', 'oprice');
    p.append(zeny(x.o.price), el('span', 'sub', L.bShops(num(x.shops.size))));
    b.append(icon(x.o.id), t, p);
    b.onclick = () => {
      if (isCard) { while (host.cards.length < card) host.cards.push(null); host.cards[card] = x.o; } else wear(slot, x.o);
      closePick();
      changed();
    };
    return b;
  }));
  $('pick-clear').hidden = !(isCard ? host.cards[card] : host);
}
function closePick() {
  const at = want.card === undefined ? want.slot : want.slot + '-' + want.card;
  $('pick').close();
  setTimeout(() => { const e = panel.querySelector('[data-at="' + at + '"]'); if (e && !panel.hidden) e.focus(); });
}
$('pick-q').oninput = options;
$('pick-close').onclick = closePick;
$('pick').onclick = e => { if (e.target === $('pick')) closePick(); };
$('pick-clear').onclick = () => {
  if (want.card === undefined) delete build.gear[want.slot]; else build.gear[want.slot].cards[want.card] = null;
  closePick();
  changed();
};

/** Botão nos detalhes do item: põe a oferta na build. Carta vai para o primeiro slot livre que a aceita. */
function buildButton(r) {
  const o = asOffer(r), isCard = r.part === 'Card';
  if (!o.id || !r.part) return null;
  const L = T[lang], b = el('button', 'copy', L.bUse);
  b.type = 'button';
  b.onclick = e => {
    e.stopPropagation();
    let done = false;
    if (isCard) {
      for (const s of SLOTS) {
        const g = build.gear[s];
        if (!g || !cardFits(o, g.o)) continue;
        const free = Array.from({ length: slotsOf(g.o) }, (_, i) => i).find(i => !g.cards[i]);
        if (free === undefined) continue;
        while (g.cards.length < free) g.cards.push(null);
        g.cards[free] = o;
        done = true;
        break;
      }
    } else {
      const fit = SLOTS.filter(s => takes(o, s, build.cls).length && r.can.includes(build.cls));
      const s = fit.find(x => !build.gear[x]) || fit[0];
      if (s) { wear(s, o); done = true; }
    }
    b.textContent = done ? L.bUsed : isCard ? L.bNoRoom : L.bNotClass;
    if (done) { changed(); if (left.hidden || panel.hidden) openTab('build', b); }
    setTimeout(() => { b.textContent = L.bUse; }, 2500);
  };
  return b;
}

/** Chamado quando os textos ou as lojas mudam. */
function refreshBuild() {
  restock();
  fields();
  showBuild();
  if ($('pick').open) options();
}
placePanel();
refreshBuild();
