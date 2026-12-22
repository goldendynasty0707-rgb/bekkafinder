'use strict';
// As contas do Builder. Reproduzem a janela Status do jogo: nível, atributos, bônus de classe, equipamento, refino e cartas.
// Não entram habilidades passivas, buffs nem comida.
const STATS = ['STR', 'AGI', 'VIT', 'INT', 'DEX', 'LUK'];
const trunc = Math.floor;
/** Pontos de atributo que o personagem já ganhou até o nível. */
const pointsAt = lv => { let n = 48; for (let i = 1; i < lv; i++) n += trunc(i / 5) + 3; return n; };
/** Pontos gastos para levar um atributo de 1 até v. */
const costOf = v => { let n = 0; for (let i = 1; i < v; i++) n += 2 + trunc((i - 1) / 10); return n; };

// ---------- leitura dos efeitos ----------

const EFFECT_KEYS = { 'maxhp': 'MaxHP', 'max hp': 'MaxHP', 'maxsp': 'MaxSP', 'max sp': 'MaxSP', critical: 'CRIT', crit: 'CRIT', 'perfect dodge': 'Perfect Dodge', 'perfect hit': 'Perfect HIT' };
const PIECE = /^(STR|AGI|VIT|INT|DEX|LUK|MATK|ATK|MDEF|DEF|Max ?HP|Max ?SP|HIT|FLEE|Critical|CRIT|Perfect Dodge|Perfect HIT|ASPD|All(?: Basic)? Stat(?:s|us)?)\s*(?:([+-])\s*(\d+)\s*(%)?)?$/i;
/** [['INT', 3, false], ['MaxHP', 5, true]] de "INT +3" ou "MaxHP and MaxSP +5%". null quando a linha diz outra coisa. */
function statLine(line) {
  const out = [];
  let last = null;
  for (const p of line.trim().replace(/[.,;\s]+$/, '').split(/\s*(?:,|&|\band\b)\s*/i).filter(Boolean).reverse()) {
    const m = p.match(PIECE);
    if (!m || (!m[3] && !last)) return null;
    if (m[3]) last = [(m[2] === '-' ? -1 : 1) * m[3], !!m[4]];
    const k = m[1].toLowerCase();
    for (const s of /^all/.test(k) ? STATS : [EFFECT_KEYS[k] || k.toUpperCase()]) out.push([s, ...last]);
  }
  return out.length ? out : null;
}

const SET = /^When equipped with /i;
const splitNames = s => s.split(/\s*,\s*(?:and\s+)?|\s+(?:and|or)\s+/i).map(x => x.trim().toLowerCase()).filter(Boolean);
/** Quantas vezes o trecho com esse cabeçalho vale: 0 (não vale), 1 ou mais ("a cada nível de refino"). null = condição que não sabemos conferir. */
function condition(head, c) {
  const h = head.replace(/[:,\s]+$/, '');
  let m;
  if ((m = h.match(/^When equipped with (.+)$/i))) {
    const list = splitNames(m[1]);
    return +(/\sor\s/i.test(m[1]) ? list.some(n => c.worn.has(n)) : list.every(n => c.worn.has(n)));
  }
  if ((m = h.match(/^When equipped by (.+?) class(?:es)?$/i)))
    return +splitNames(m[1]).some(n => (JOBS[n === 'mage' ? 'Magician' : n[0].toUpperCase() + n.slice(1)] || []).includes(c.cls));
  if ((m = h.match(/^(?:Refine Level|When refined to|If refine rate is|If upgrade(?: level)? is|When upgraded(?: to)?)\s*\+?(\d+)(?:\s+or\s+(?:higher|above|more))?$/i))) return +(c.refine >= +m[1]);
  if ((m = h.match(/^For (?:each|every) (?:(\d+) )?(?:refine|upgrade) levels?$/i))) return trunc(c.refine / (+m[1] || 1));
  if ((m = h.match(/^(?:Base Level at least (\d+)|When Base Level is (\d+) or higher)$/i))) return +(c.lv >= +(m[1] || m[2]));
  if ((m = h.match(/^Base Level is below (\d+)$/i))) return +(c.lv < +m[1]);
  if ((m = h.match(/^For (?:each|every) (?:(\d+) )?Base Level$/i))) return trunc(c.lv / (+m[1] || 1));
  if ((m = h.match(/^Base (STR|AGI|VIT|INT|DEX|LUK) at least (\d+)$/i))) return +(c.base[m[1].toUpperCase()] >= +m[2]);
  if ((m = h.match(/^For (?:each|every) (\d+) base (STR|AGI|VIT|INT|DEX|LUK)$/i))) return trunc(c.base[m[2].toUpperCase()] / m[1]);
  if ((m = h.match(/^When compounded to Level (\d) weapon$/i))) return +(c.wlv === +m[1]);
  if (/^When VIP status active$/i.test(h)) return +c.vip;
  return null;
}
/** Separa o texto em trechos: { path: cabeçalhos que precisam valer, lines }. Classe depois de um conjunto vale só dentro dele, como no jogo. */
function blocks(id, lines, c) {
  const back = BASE.reset[id] || [], out = [];
  let cur = null;
  lines.forEach((t, n) => {
    const again = back.includes(n);
    if (again) cur = null;
    if (/:$/.test(t) || (/^(?:If|When|For)\b/i.test(t) && condition(t, c) !== null)) {
      const inside = !again && cur && SET.test(cur.path[0] || '') && !SET.test(t);
      out.push(cur = { path: inside ? [cur.path[0], t] : [t], lines: [] });
      return;
    }
    if (!cur) out.push(cur = { path: [], lines: [] });
    cur.lines.push(t);
  });
  return out;
}

// ---------- equipamento ----------

const SLOTS = ['upper', 'middle', 'lower', 'weapon', 'left', 'armor', 'garment', 'shoes', 'acc1', 'acc2', 'arrow'];
const attrOf = (o, k) => (o.a.find(x => x[0] === k) || [])[1] || '';
const whole = v => parseInt(v, 10) || 0;
const TWO_HANDS = /^(?:Two-Handed .*|Bow|Katar)$/;
const RANGED = /^(?:Bow|Musical Instrument|Whip)$/;
const OFFHAND = /^(?:Dagger|One-Handed (?:Sword|Axe))$/; // o Assassin segura uma arma em cada mão
const ARCHERS = ['Hunter', 'Bard', 'Dancer', 'Rogue'];
/** Lugares que o item ocupa quando vai em slot. Vazio = não vai ali. */
function takes(o, slot, cls) {
  const part = partOf(o.type);
  if (part === 'Headgear') {
    const p = attrOf(o, 'Position'), all = [/up/i.test(p) && 'upper', /mid|med/i.test(p) && 'middle', /low/i.test(p) && 'lower'].filter(Boolean);
    return all.includes(slot) ? all : [];
  }
  if (part === 'Weapon') return slot === 'weapon' ? (TWO_HANDS.test(o.type) ? ['weapon', 'left'] : ['weapon']) : slot === 'left' && cls === 'Assassin' && OFFHAND.test(o.type) ? ['left'] : [];
  const at = { Shield: ['left'], Armor: ['armor'], Garment: ['garment'], Shoes: ['shoes'], Accessory: ['acc1', 'acc2'], Arrow: ['arrow'] }[part] || [];
  return at.includes(slot) ? [slot] : [];
}
const refinable = o => !['Accessory', 'Arrow', 'Card', ''].includes(partOf(o.type)) && !/^no/i.test(attrOf(o, 'Refineable'));
const slotsOf = o => ['Arrow', 'Card', ''].includes(partOf(o.type)) ? 0 : o.slots >= 0 ? o.slots : (Object.prototype.hasOwnProperty.call(BASE.slots, o.name) ? BASE.slots[o.name] : 0);
/** A carta entra nesse equipamento? */
function cardFits(card, host) {
  const on = attrOf(card, 'Compound on');
  return partOf(card.type) === 'Card' && (/^(?:all|any)\b/i.test(on) || on.toLowerCase().startsWith(partOf(host.type).toLowerCase()));
}
/** '' quando o personagem pode usar; 'class' ou o nível que falta. */
function blocked(o, b) {
  if (partOf(o.type) === 'Card') return '';
  if (!classInfo(o.name, o.type, o.a).can.includes(b.cls)) return 'class';
  const m = attrOf(o, 'Requirement').match(/(?:^|· )Base Level (\d+)/i);
  return m && b.lv < +m[1] ? +m[1] : '';
}

// ---------- resultado ----------

/** b = { cls, lv, job, base: {STR..}, vip, gear: { slot: { o, refine, cards: [] } } } */
function calc(b) {
  const flat = {}, pct = {}, effects = new Map(), open = [], bonus = {}, add = (o, k, n) => { o[k] = (o[k] || 0) + n; };
  for (const s of STATS) bonus[s] = 0;
  for (const [lv, s, n] of BASE.job[b.cls]) if (lv <= b.job) bonus[s] += n;
  const gear = SLOTS.filter(s => b.gear[s] && !blocked(b.gear[s].o, b)).map(s => ({ slot: s, ...b.gear[s] }));
  const worn = new Set(gear.flatMap(g => [g.o, ...g.cards.filter(Boolean)]).map(o => o.name.toLowerCase()));
  const hand = gear.find(g => g.slot === 'weapon'), sets = new Map();
  let atk = 0, matk = 0, def = 0, weight = 0, arrow = 0;
  const effect = (t, x) => {
    const n = t.match(/\d+(?:\.\d+)?%/g), sum = /^(?:Increases|Decreases|Reflects|Reduces)\b/i.test(t) && n && n.length === 1;
    const key = sum ? t.replace(n[0], '#') : t, was = effects.get(key) || 0;
    effects.set(key, sum ? was + parseFloat(n[0]) * x : 1);
  };
  gear.forEach((g, gi) => {
    const part = partOf(g.o.type), wlv = whole(attrOf(g.o, 'Weapon Level')), r = refinable(g.o) ? g.refine : 0;
    weight += parseFloat(attrOf(g.o, 'Weight')) || 0;
    if (part === 'Weapon') {
      const up = r && wlv ? BASE.weapon[wlv - 1][r - 1] : 0;
      atk += whole(attrOf(g.o, 'Attack')) + up;
      if (!(hand && hand.o.type === 'Bow')) matk += up;
    } else if (part === 'Arrow') arrow = whole(attrOf(g.o, 'Attack'));
    else def += whole(attrOf(g.o, 'Defense')) + (r ? BASE.armor[r - 1] : 0);
    if (g.o.affix) open.push([g.o.label, g.o.affix]);
    [g.o, ...g.cards.filter(Boolean)].forEach((o, oi) => {
      if (oi) weight += parseFloat(attrOf(o, 'Weight')) || 0;
      const c = { cls: b.cls, lv: b.lv, base: b.base, vip: b.vip, worn, refine: r, wlv };
      for (const x of blocks(o.id, o.e, c)) {
        const head = x.path[0] || '';
        if (SET.test(head)) { // o conjunto está escrito em cada peça, mas vale uma vez só
          const key = [o.name.toLowerCase(), ...splitNames(head.replace(SET, '').replace(/[:\s]+$/, ''))].sort().join('|');
          if (!sets.has(key)) sets.set(key, gi + '.' + oi);
          if (sets.get(key) !== gi + '.' + oi) continue;
        }
        const times = x.path.map(h => condition(h, c));
        if (times.includes(0)) continue;
        if (times.includes(null)) { if (x.lines.length) open.push([o.label, x.path.join(' ') + ' ' + x.lines.join(' · ')]); continue; }
        const n = times.reduce((p, v) => p * v, 1);
        for (const t of x.lines) {
          const s = statLine(t);
          if (s) for (const [k, v, isPct] of s) add(isPct ? pct : flat, k, v * n);
          else if (/^(?:STR|AGI|VIT|INT|DEX|LUK|M?ATK|M?DEF|Max ?[HS]P|HIT|FLEE)\b.*\d/i.test(t)) open.push([o.label, t]);
          else effect(t, n);
        }
      }
    });
  });
  const total = {};
  for (const s of STATS) { bonus[s] += flat[s] || 0; total[s] = Math.max(0, b.base[s] + bonus[s]); }
  const { STR, AGI, VIT, INT, DEX, LUK } = total, f = k => flat[k] || 0, lv = b.lv;
  const ranged = !!hand && RANGED.test(hand.o.type), main = ranged ? DEX : STR, other = ranged ? STR : DEX;
  const pool = (table, stat, k) => { const n = table[b.cls][lv - 1] * (1 + stat * 0.01) + f(k); return Math.max(1, trunc(n + n * (pct[k] || 0) / 100 + 1e-6)); };
  const more = Object.entries(pct).filter(([k, v]) => v && k !== 'MaxHP' && k !== 'MaxSP').map(([k, v]) => k + ' ' + (v > 0 ? '+' : '') + v + '%');
  for (const k of ['Perfect HIT', 'ASPD']) if (f(k)) more.push(k + ' ' + (f(k) > 0 ? '+' : '') + f(k));
  return {
    bonus, total, left: pointsAt(lv) - STATS.reduce((n, s) => n + costOf(b.base[s]), 0),
    hp: pool(BASE.hp, VIT, 'MaxHP'), sp: pool(BASE.sp, INT, 'MaxSP'),
    atk: [trunc((main * 10 + other * 2 + trunc(LUK * 10 / 3) + trunc(lv * 10 / 4)) / 10), atk + f('ATK')],
    matk: [INT + trunc(INT / 2) + trunc(DEX / 5) + trunc(LUK / 3) + trunc(lv / 4), matk + f('MATK')],
    def: [trunc((lv + VIT) / 2 + AGI / 5 + 1e-6), def + f('DEF')],
    mdef: [trunc(INT + lv / 4 + (DEX + VIT) / 5 + 1e-6), f('MDEF')],
    hit: 175 + lv + DEX + trunc(LUK / 3) + f('HIT'),
    flee: [100 + lv + AGI + trunc(LUK / 5) + f('FLEE'), trunc((LUK + 10) / 10) + f('Perfect Dodge')],
    crit: trunc((10 + LUK * 3 + trunc(lv / 10)) / 10) + f('CRIT'),
    weight, arrow, open,
    effects: [...more, ...[...effects].map(([k, n]) => k.replace('#', trunc(n * 100) / 100 + '%'))]
  };
}
