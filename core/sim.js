// La simulazione del Runner: pura, a passi fissi, riproducibile dal seme e dal registro dei comandi.
// Nessuna grafica qui dentro. Regole in docs/giochi/02_Runner.md; i punti provvisori sono marcati PROVA.

import { CARDS, DUEL_CARDS, DUEL_DECK, validDuelDeck, cardMask } from './cards.js';
import { makeConfig } from './config.js';
import { gradeAt, levelAt, fallAt, zoneAt, OBSTACLE_SHAPES } from './track.js';

const EPS = 1e-9;

// Generatore casuale con stato intero (mulberry32), così lo stato della gara resta serializzabile.
export function rnd(holder) {
  holder.rs = (holder.rs + 0x6d2b79f5) | 0;
  let t = Math.imul(holder.rs ^ (holder.rs >>> 15), 1 | holder.rs);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

function makeRunner(id, deck, seed, cfg, deal) {
  // Ogni copia ha un'identità propria (es. "blocco#2"): serve alla pesca e a legare la selezione alla copia.
  const count = {};
  const copies = deck.map((card) => ({ uid: `${card}#${(count[card] = (count[card] ?? 0) + 1)}`, card }));
  const r = {
    id, rs: seed | 0,
    s: 0, lane: 1, x: 1, y: 0, vy: 0, slideT: 0, fastFall: false, slideOnLand: false,
    jumpBuf: -1, mods: [], hitAt: -1, streakFrom: 0, stunUntil: -1, fogUntil: -1, clearS: -1, shieldUntil: -1,
    turnIdx: 0, turnSwipes: 0, turned: false,
    mana: cfg.manaStart, hand: [], reserve: [],
    finished: null, dead: false,
    // gli ultimi quattro sono metri: persi per lo slancio azzerato, persi nel rallentamento dopo un urto,
    // persi sotto Zavorra, guadagnati con lo Scatto. Velocità senza urti né carte − persi + guadagnati = velocità reale.
    stats: { hits: 0, turnsMissed: 0, cardsPlayed: 0, manaSpent: 0, shieldsUsed: 0, mStreak: 0, mHit: 0, mPenalty: 0, mBoost: 0 },
  };
  if (cfg.duel) {
    // Duello: niente mano. deck = le sei carte (due per gruppo); idx = quale delle due mostra ogni gruppo;
    // ready = l'istante in cui ogni carta torna pronta. Un mazzo non valido per il Duello diventa quello di base.
    r.deck = validDuelDeck(deck) ? [...deck] : [...DUEL_DECK];
    r.duel = { idx: [0, 0, 0], ready: Array(6).fill(cfg.duelStart) };
    r.lane = r.x = id === 0 ? 0 : 2; // si parte affiancati, non uno dentro l'altro
    r.dodgeT = -1; r.dodgeFrom = -1; r.jumpT = -1; r.slideAt = -1; r.grazeT = -1; r.ps = 0;
    r.stats.struck = 0; r.stats.grazes = 0; r.stats.bumps = 0;
  } else if (cfg.pickups) { r.hand = Array(cfg.pickupSlots).fill(null); r.got = []; } // si parte a mani vuote
  else if (deal) { r.hand = deal.hand.map((uid) => copies.find((c) => c.uid === uid)); r.reserve = deal.reserve.map((uid) => copies.find((c) => c.uid === uid)); }
  else {
    // Mano iniziale casuale: tre copie senza reinserimento, nessuna sostituzione.
    for (let i = copies.length - 1; i > 0; i--) { const j = Math.floor(rnd(r) * (i + 1)); [copies[i], copies[j]] = [copies[j], copies[i]]; }
    r.hand = copies.slice(0, 3); r.reserve = copies.slice(3);
  }
  return r;
}

// decks: due mazzi di sei id di carta. deal (facoltativo, per i test): mani e riserve fissate.
export function createMatch({ track, decks, seed = 1, config = {}, deal = null }) {
  const cfg = makeConfig(config);
  for (const d of decks) {
    if (d.length !== 6) throw new Error('Il mazzo ha sei copie');
    for (const c of d) if (!CARDS[c] && !DUEL_CARDS[c]) throw new Error(`Carta sconosciuta: ${c}`);
  }
  return {
    cfg, track, seed, tick: 0, t: 0, over: false, winner: null,
    runners: [makeRunner(0, decks[0], seed * 7919 + 1, cfg, deal?.[0]), makeRunner(1, decks[1], seed * 104729 + 2, cfg, deal?.[1])],
    traps: [], strikes: [], shots: [], clouds: [], bodyFree: -1, bumpAt: -1, nextId: 1, events: [], log: [],
  };
}

// Slancio: da 1 a streak.max in streak.time secondi senza urti.
export function streakOf(state, r) {
  const { max, time } = state.cfg.streak;
  return 1 + (max - 1) * Math.min(1, Math.max(0, state.t - r.streakFrom) / time);
}

// Le parti della velocità: terreno (crociera, pendenza, caduta), slancio, rallentamento da urto, carte.
export function speedParts(state, r) {
  const { cfg } = state;
  let base = cfg.cruise * (1 - cfg.slope.k * gradeAt(state.track, r.s));
  if (fallAt(state.track, r.s)) base *= cfg.fall.mult;
  const zone = zoneAt(state.track, Math.round(r.x), r.s);
  if (zone && !airborne(state, r)) base *= zone.mult;
  let up = 1, down = 1, hit = 1;
  for (const e of r.mods) if (state.t < e.until) { if (e.mult > 1) up *= e.mult; else down *= e.mult; } // PROVA: più copie si moltiplicano
  if (r.hitAt >= 0) {
    const k = (state.t - r.hitAt - cfg.hit.stun) / cfg.hit.recover;
    hit = k <= 0 ? cfg.hit.slow : k >= 1 ? 1 : cfg.hit.slow + (1 - cfg.hit.slow) * k;
  }
  if (state.cfg.duel) { // rimonta: chi è dietro e lontano va più forte
    const o = state.runners[1 - r.id], C = state.cfg.chase;
    if (!o.dead && o.finished === null) up *= 1 + (C.mult - 1) * Math.min(1, Math.max(0, (o.s - r.s - C.from) / (C.full - C.from)));
  }
  return { base, streak: streakOf(state, r), up, down, hit };
}
export function speedOf(state, r) {
  const q = speedParts(state, r);
  return q.base * q.streak * q.hit * q.down * q.up;
}

export const isStunned = (state, r) => (r.hitAt >= 0 && state.t < r.hitAt + state.cfg.hit.stun) || state.t < r.stunUntil;
export const inTurnZone = (state, r) => {
  const turn = state.track.turns[r.turnIdx];
  return !!turn && !r.turned && r.s >= turn.s - state.cfg.turn.zone && r.s < turn.s;
};
// r.y è l'altezza rispetto alla strada; il piano sotto i piedi dipende dalla corsia (gradini) e dai dirupi.
export const groundOf = (state, r) => levelAt(state.track, Math.round(r.x), r.s);
export const airborne = (state, r) => r.vy > 0 || r.y > groundOf(state, r) + 1e-6;
// Casella occupata: riga 0 Salto, 1 Corsa, 2 Scivolata; colonna = corsia più vicina.
export function cellOf(state, r) {
  const rel = r.y - groundOf(state, r);
  const row = rel > state.cfg.airThreshold ? 0 : rel <= 1e-6 && r.vy <= 0 && r.slideT > 0 ? 2 : 1;
  return row * 3 + Math.round(r.x);
}

function emit(state, type, p, data = {}) { state.events.push({ t: state.t, tick: state.tick, type, p, ...data }); }

// Un comando di un giocatore. Si applica subito, fra un passo e l'altro, nell'ordine di arrivo.
// { type: 'lane', dir: -1 | 1 } | { type: 'jump' } | { type: 'slide' } | { type: 'card', slot }
export function act(state, p, a) {
  const r = state.runners[p];
  if (state.over || r.dead || r.finished !== null) return { ok: false, reason: 'gara finita' };
  state.log.push({ tick: state.tick, p, a });
  if (a.type === 'card') return state.cfg.duel ? playDuel(state, p, a.slot) : playCard(state, p, a.slot);
  if (isStunned(state, r)) return { ok: false, reason: 'urto' };
  const { cfg } = state;
  if (a.type === 'lane') {
    if (inTurnZone(state, r)) {
      // PROVA (sezione 02): nella zona segnalata gli swipe laterali valgono per la svolta, non per la corsia.
      const turn = state.track.turns[r.turnIdx];
      if (a.dir !== turn.dir) return { ok: false, reason: 'verso opposto alla curva' };
      r.turnSwipes++;
      if (r.turnSwipes >= cfg.turn.swipes) { r.turned = true; emit(state, 'turned', p, { dir: turn.dir }); }
      return { ok: true, turn: true };
    }
    const lane = Math.max(0, Math.min(2, r.lane + a.dir));
    if (lane === r.lane) return { ok: false, reason: 'bordo' }; // PROVA: swipe contro il muro laterale senza effetto
    // una corsia più alta si prende solo saltando: da terra lo swipe non ha effetto e non costa nulla
    if (levelAt(state.track, lane, r.s) > r.y + cfg.climb) return { ok: false, reason: 'gradino' };
    if (cfg.duel) {
      // di fianco c'è il rivale: si rimbalza nella propria corsia e si rallenta tutti e due
      const o = state.runners[1 - p];
      if (!o.dead && o.finished === null && Math.round(o.x) === lane && Math.abs(o.s - r.s) < cfg.body.len && Math.abs(o.y - r.y) <= cfg.body.height && state.t >= state.bodyFree) {
        bump(state, r, o, p);
        return { ok: false, reason: 'corpo' };
      }
      r.dodgeT = state.t; r.dodgeFrom = r.lane;
    }
    r.lane = lane;
    return { ok: true };
  }
  if (a.type === 'jump') {
    if (airborne(state, r)) { r.jumpBuf = state.t + cfg.inputBuffer; return { ok: false, reason: 'in volo' }; }
    r.vy = (4 * cfg.jumpHeight) / cfg.jumpTime; r.slideT = 0; // anche da una scivolata in corso
    r.jumpT = state.t;
    return { ok: true };
  }
  if (a.type === 'slide') {
    if (airborne(state, r)) { r.fastFall = true; r.slideOnLand = true; } // in volo: discesa accelerata, poi scivolata
    else { r.slideT = cfg.slideTime; r.slideAt = state.t; }
    return { ok: true };
  }
  return { ok: false, reason: 'comando sconosciuto' };
}

// ───────── Duello ─────────
// Il bottone 0 è fisso (le due carte "sempre"); il bottone 1 dipende dalla posizione: la coppia "da dietro" quando
// si insegue (o si è pari), la coppia "da davanti" quando si è in testa. Cambia nell'istante del sorpasso.
// Dentro una coppia le carte si alternano a ogni uso. Restituisce la carta che il bottone mostra adesso.
export function duelSlot(state, p, slot) {
  const r = state.runners[p], rival = state.runners[1 - p];
  const g = slot === 0 ? 0 : r.s > rival.s ? 2 : 1, i = g * 2 + r.duel.idx[g];
  return { g, i, id: r.deck[i], card: DUEL_CARDS[r.deck[i]], readyAt: r.duel.ready[i] };
}
function slowBoth(state, a, b) {
  const { slow, slowTime } = state.cfg.body;
  for (const r of [a, b]) { r.mods.push({ mult: slow, until: state.t + slowTime, card: 'urto' }); r.stats.bumps++; }
}
function bump(state, r, o, p) {
  if (state.t < state.bumpAt) return;
  state.bumpAt = state.t + state.cfg.body.again;
  slowBoth(state, r, o);
  emit(state, 'bump', p);
}
// Un colpo arrivato a segno: lo Scudo lo annulla, altrimenti chi è preso rallenta. Non azzera lo slancio.
function struck(state, r, p, card, k) {
  if (state.t < r.shieldUntil) { r.shieldUntil = -1; r.stats.shieldsUsed++; emit(state, 'shield', p, { lethal: false, card: card.id }); return; }
  const { cfg, track } = state, ow = state.runners[k.owner];
  if (card.freeze) { r.mods.push({ mult: 0, until: state.t + card.freeze, card: card.id }); r.stunUntil = Math.max(r.stunUntil, state.t + card.freeze); }
  if (card.slow) r.mods.push({ mult: card.slow, until: state.t + card.slowTime, card: card.id });
  if (card.push) { // spostato di una corsia: verso il centro se è di lato, a caso se è al centro; non su un piano più alto
    const from = r.lane, to = from === 1 ? (rnd(ow) < 0.5 ? 0 : 2) : 1;
    if (levelAt(track, to, r.s) <= r.y + cfg.climb) r.lane = to;
  }
  if (card.hook && r.s > ow.s) { // chi ha lanciato si tira avanti: metà del distacco, o davanti se era vicino
    const gap = r.s - ow.s, turn = track.turns[ow.turnIdx];
    let to = gap <= card.hook.near ? r.s + card.hook.past : ow.s + gap / 2;
    if (turn && !ow.turned) to = Math.min(to, turn.s - 1); // non oltre una svolta ancora da fare
    to = Math.min(to, track.length - 0.5);
    if (to > ow.s) { ow.s = to; ow.clearS = Math.max(ow.clearS, to); }
  }
  r.stats.struck++;
  emit(state, 'struck', p, { card: card.id });
}
function playDuel(state, p, slot) {
  if (slot !== 0 && slot !== 1) return { ok: false, reason: 'bottone sconosciuto' };
  const { cfg } = state, r = state.runners[p], q = duelSlot(state, p, slot), card = q.card;
  if (state.t + EPS < q.readyAt) return { ok: false, reason: 'ricarica' };
  const lane = Math.round(r.x); // la mira: la corsia in cui si trova chi gioca la carta
  if (card.family === 'defense') r.shieldUntil = state.t + card.duration;
  else if (card.family === 'boost') r.mods.push({ mult: card.mult, until: state.t + card.duration, card: card.id });
  else if (card.family === 'shot') {
    const x = card.aim === 'side' ? (lane === 1 ? (rnd(r) < 0.5 ? 0 : 2) : 1) : card.aim === 'mirror' ? 2 - r.x : lane;
    const v = card.back ? speedOf(state, r) * card.speedK : speedOf(state, r) + card.rel;
    state.shots.push({ id: state.nextId++, owner: p, target: 1 - p, card: card.id, lane: Math.round(x), x, s: r.s, v, until: state.t + card.life, passed: false, done: false });
  }
  else if (card.family === 'drop') state.traps.push({ id: state.nextId++, target: 1 - p, owner: p, card: card.id, s: r.s - card.back, len: cfg.trapLen, kind: card.kind, lane, mask: cardMask(card, lane), lethal: false, castAt: state.t, activeAt: state.t, until: state.t + card.life });
  else if (card.family === 'cloud') state.clouds.push({ id: state.nextId++, target: 1 - p, owner: p, s0: r.s - card.back, s1: r.s - card.back + card.len, until: state.t + card.life });
  r.duel.ready[q.i] = state.t + card.cooldown;
  r.duel.idx[q.g] ^= 1;
  r.stats.cardsPlayed++;
  emit(state, 'card', p, { card: card.id, slot, lane });
  return { ok: true, card: card.id };
}
// I corpi, dopo il passo dei due. Nella stessa corsia chi è dietro non attraversa chi è davanti: resta a body.len
// metri e rallentano tutti e due. Con un divario di velocità importante (body.gap) passa, e rallenta solo chi è superato.
function bodies(state) {
  const { cfg } = state, B = cfg.body, [a, b] = state.runners;
  if (a.dead || b.dead || a.finished !== null || b.finished !== null) return;
  if (Math.round(a.x) !== Math.round(b.x) || Math.abs(a.y - b.y) > B.height || state.t < state.bodyFree) return;
  const back = a.ps <= b.ps ? a : b, front = back === a ? b : a;
  if (back.s <= front.s - B.len) return;
  if (speedOf(state, back) >= speedOf(state, front) * B.gap) {
    state.bodyFree = state.t + B.passTime;
    front.mods.push({ mult: B.passSlow, until: state.t + B.passTime, card: 'sorpasso' });
    emit(state, 'pass', back.id);
    return;
  }
  back.clearS = Math.max(back.clearS, back.s); // ciò che ha già superato non conta di nuovo
  back.s = front.s - B.len;
  bump(state, back, front, back.id);
}

function playCard(state, p, slot) {
  const { cfg, track } = state;
  const r = state.runners[p], rival = state.runners[1 - p];
  const copy = r.hand[slot];
  if (!copy) return { ok: false, reason: 'spazio vuoto' };
  const card = CARDS[copy.card];
  if (!cfg.pickups && r.mana + EPS < card.cost) return { ok: false, reason: 'Mana insufficiente' };
  const lane = Math.round(r.x); // la mira: la corsia in cui si trova chi gioca la carta

  if (card.family === 'trap') {
    // Posizione = posizione del rivale al lancio + velocità di crociera × slancio del rivale × anticipo. Poi non insegue.
    // Conta lo slancio (chi va forte la trova più lontano) ma non le carte né gli urti del momento.
    const s = rival.s + cfg.cruise * streakOf(state, rival) * card.lead;
    if (s >= track.length && cfg.trapBeyondFinish === 'block') return { ok: false, reason: 'oltre il traguardo' };
    state.traps.push({ id: state.nextId++, target: 1 - p, owner: p, card: card.id, s, len: card.len ?? cfg.trapLen, kind: card.kind, lane: card.shape === 'lane' ? lane : null, mask: cardMask(card, lane), lethal: !!card.lethal, castAt: state.t, activeAt: state.t + card.arm });
  } else if (card.family === 'boost') r.mods.push({ mult: card.mult, until: state.t + card.duration, card: card.id });
  else if (card.family === 'defense') r.shieldUntil = state.t + card.duration; // PROVA: una seconda copia rinnova la durata
  else if (card.family === 'dash') { r.s += card.dist; r.clearS = r.s; } // PROVA: attraversa ciò che c'è in quei metri
  else if (card.family === 'fog') rival.fogUntil = state.t + card.duration;
  else if (card.family === 'snow') state.strikes.push({ id: state.nextId++, target: 1 - p, owner: p, card: card.id, castAt: state.t, lockAt: state.t + card.follow, hitAt: state.t + card.follow + card.fall, lane: null, jumpable: !!card.jumpable });
  else if (card.family === 'zap') {
    const zapLane = Math.floor(rnd(r) * 3), hit = Math.round(rival.x) === zapLane, shield = hit && state.t < rival.shieldUntil;
    if (shield) { rival.shieldUntil = -1; rival.stats.shieldsUsed++; }
    else if (hit) rival.stunUntil = state.t + card.stun; // PROVA: stordito non perde velocità né slancio, ma non può schivare
    emit(state, 'zap', 1 - p, { lane: zapLane, hit, shield });
  }

  r.stats.cardsPlayed++;
  if (cfg.pickups) { // una carta raccolta si usa una volta sola
    r.hand.splice(slot, 1); r.hand.push(null); // le altre restano in ordine di raccolta
    emit(state, 'card', p, { card: card.id, uid: copy.uid, slot, lane });
    return { ok: true, card: card.id };
  }
  r.mana -= card.cost; r.stats.manaSpent += card.cost;
  // Pesca: una delle tre copie in riserva entra nello spazio liberato, poi la copia giocata va in riserva.
  const i = Math.floor(rnd(r) * r.reserve.length);
  r.hand[slot] = r.reserve[i];
  r.reserve[i] = copy;
  emit(state, 'card', p, { card: card.id, uid: copy.uid, slot, lane, drew: r.hand[slot].uid });
  return { ok: true, card: card.id, drew: r.hand[slot].uid };
}

function land(r, cfg) {
  r.vy = 0; r.fastFall = false;
  if (r.slideOnLand) { r.slideT = cfg.slideTime; r.slideOnLand = false; }
}

function ordinaryHit(state, r, p, endS, what) {
  const { cfg } = state;
  r.s = Math.max(r.s, endS + cfg.hit.skip); // riparte oltre l'ostacolo, rallentato
  r.clearS = r.s; r.hitAt = state.t; r.streakFrom = state.t - cfg.hit.keep * Math.max(0, state.t - r.streakFrom); // lo slancio riparte da zero (o da una parte, hit.keep)
  r.vy = 0; r.slideT = 0; r.fastFall = false; r.slideOnLand = false; r.jumpBuf = -1; r.x = r.lane;
  r.y = levelAt(state.track, r.lane, r.s);
  r.stats.hits++;
  emit(state, 'hit', p, { what });
}

function stepRunner(state, p) {
  const { cfg, track } = state, dt = cfg.dt;
  const r = state.runners[p];
  if (r.dead || r.finished !== null) return;
  r.ps = r.s;

  r.mana = Math.min(cfg.manaMax, r.mana + cfg.manaRegen * dt); // segue il tempo, anche da rallentati
  if (r.mods.length) r.mods = r.mods.filter((e) => state.t < e.until);

  const dx = r.lane - r.x;
  if (dx !== 0) { const stepX = dt / cfg.laneChange; r.x = Math.abs(dx) <= stepX ? r.lane : r.x + Math.sign(dx) * stepX; }

  const gnd = groundOf(state, r);
  if (r.y < gnd) r.y = gnd; // PROVA: entrando di lato su uno scivolo si sale senza urto
  let grounded = false;
  if (r.y > gnd + EPS || r.vy > 0) {
    const g = (8 * cfg.jumpHeight) / (cfg.jumpTime * cfg.jumpTime);
    r.vy = r.fastFall ? -cfg.fastFallSpeed : r.vy - g * dt;
    r.y += r.vy * dt;
    if (r.y <= gnd) {
      r.y = gnd; land(r, cfg);
      if (state.t <= r.jumpBuf) { r.vy = (4 * cfg.jumpHeight) / cfg.jumpTime; r.slideT = 0; } // salto messo in coda
      r.jumpBuf = -1;
    }
  } else {
    grounded = true;
    const sliding = r.slideT > 0;
    if (sliding) r.slideT = Math.max(0, r.slideT - dt);
    // non ci si rialza sotto qualcosa: la scivolata dura finché sopra c'è un ostacolo che colpirebbe chi sta in piedi
    if (sliding && r.slideT === 0 && cfg.slideHold) {
      const lane = Math.round(r.x), stand = 1 << (3 + lane), low = 1 << (6 + lane);
      const ahead = cfg.duel ? Math.max(1, speedOf(state, r) * cfg.slideAhead) : 1; // Duello: resta giù anche se l'ostacolo sta arrivando
      const over = (o) => o.s - ahead < r.s && r.s < o.s + o.len + 0.5 && (o.mask & stand) && !(o.mask & low);
      if (track.obstacles.some(over) || state.traps.some((tr) => tr.target === p && over(tr))) r.slideT = dt;
    }
  }

  const q = speedParts(state, r), v1 = q.base * q.streak, v2 = v1 * q.hit, v3 = v2 * q.down;
  const v = v3 * q.up, prevS = r.s;
  const ideal = q.base * (1 + (cfg.streak.max - 1) * Math.min(1, state.t / cfg.streak.time));
  r.stats.mStreak += (ideal - v1) * dt; r.stats.mHit += (v1 - v2) * dt; r.stats.mPenalty += (v2 - v3) * dt; r.stats.mBoost += (v - v3) * dt;
  r.s += v * dt;
  // a terra si segue il piano (scivoli); se il piano scende di netto si resta in aria e si cade
  const g2 = groundOf(state, r);
  if (r.y < g2 || (grounded && g2 >= r.y - 0.35)) r.y = g2;

  // Carte sul percorso: le prende chi attraversa quel punto nella loro corsia, a qualsiasi altezza. Se le mani sono
  // piene, la nuova prende il posto della più vecchia (che è persa). Deciso il 20/12: ognuno ha le sue (quella che
  // prendo io resta lì per il rivale), così chi è dietro non resta senza.
  if (cfg.pickups) for (const k of track.pickups) {
    if (prevS >= k.s || r.s < k.s || Math.round(r.x) !== k.lane || r.got.includes(k.id)) continue;
    const free = r.hand.indexOf(null), lost = free < 0 ? r.hand.shift().card : null; // le carte stanno in ordine di raccolta
    if (free < 0) r.hand.push(null);
    const slot = r.hand.indexOf(null);
    r.hand[slot] = { uid: k.id, card: k.card }; r.got.push(k.id);
    emit(state, 'pickup', p, { card: k.card, slot, lost });
  }

  for (const ramp of track.ramps) {
    if (prevS < ramp.s && r.s >= ramp.s && Math.round(r.x) === ramp.lane && grounded) {
      const g = (8 * cfg.jumpHeight) / (cfg.jumpTime * cfg.jumpTime);
      r.vy = (g * cfg.rampTime) / 2; r.slideT = 0;
      emit(state, 'ramp', p);
    }
  }

  for (const f of track.falls) {
    if (prevS < f.s && r.s >= f.s && grounded) { // dal bordo ci si lancia, non si scivola giù
      r.vy = (cfg.fall.leap * 4 * cfg.jumpHeight) / cfg.jumpTime; r.slideT = 0;
      emit(state, 'leap', p);
    }
  }

  const turn = track.turns[r.turnIdx];
  if (turn && r.s >= turn.s) {
    if (!r.turned) { r.stats.turnsMissed++; ordinaryHit(state, r, p, turn.s, 'curva'); }
    r.turnIdx++; r.turned = false; r.turnSwipes = 0;
  }

  // Nebbia del Duello: dentro la nuvola si vede poco (fogUntil si rinnova finché ci si resta)
  if (cfg.duel && state.clouds.some((c) => c.target === p && r.s >= c.s0 && r.s < c.s1)) r.fogUntil = state.t + 0.4;

  // Collisioni: tutto ciò che il corridore attraversa in questo passo si risolve insieme; il letale prevale.
  const cell = cellOf(state, r), bit = 1 << cell, myLane = cell % 3, myRow = (cell - myLane) / 3;
  const touched = [];
  let grazed = false;
  // Duello: sagome in metri. Di lato conta la posizione vera (anche a metà di un cambio di corsia); in altezza
  // contano i piedi e la testa del corridore, più bassa in scivolata, rispetto al piano dell'ostacolo.
  const boxHit = (o) => {
    const B = cfg.box, sh = OBSTACLE_SHAPES[o.kind] ?? OBSTACLE_SHAPES.wall;
    if (o.lane !== null && o.lane !== undefined && Math.abs(r.x - o.lane) * B.lane >= B.obHalf + B.half - B.tol) return false;
    const feet = r.y - levelAt(track, o.lane ?? myLane, o.s + 0.01), top = feet + (myRow === 2 ? B.slide : B.stand);
    return feet < sh.y1 - B.tol && top > sh.y0 + B.tol;
  };
  const check = (o, isTrap) => {
    const m = Math.min(cfg.margin, o.len / 4);
    if (o.s + m >= r.s || o.s + o.len - m <= prevS || o.s < r.clearS) return;
    if (isTrap && state.t < o.activeAt) return;
    if (cfg.duel ? boxHit(o) : o.mask & bit) touched.push(o);
    else if (cfg.duel && o.s + m >= prevS && o.lane !== null && o.lane !== undefined) {
      // Sfioro: sto entrando nel tratto dell'ostacolo senza toccarlo, e l'ho evitato all'ultimo
      const G = cfg.graze, t = state.t;
      if (o.lane !== myLane) grazed ||= r.dodgeFrom === o.lane && t - r.dodgeT <= G.lane;
      else if (o.mask & (1 << (3 + myLane))) grazed ||= (myRow === 0 && t - r.jumpT <= G.jump) || (myRow === 2 && t - r.slideAt <= G.jump);
    }
  };
  for (const o of track.obstacles) check(o, false);
  for (const tr of state.traps) if (tr.target === p) check(tr, true);
  if (touched.length) {
    const endS = Math.max(...touched.map((o) => o.s + o.len));
    const lethal = touched.some((o) => o.lethal);
    state.traps = state.traps.filter((tr) => !touched.includes(tr));
    if (state.t < r.shieldUntil) {
      r.shieldUntil = -1; r.clearS = endS; r.stats.shieldsUsed++;
      emit(state, 'shield', p, { lethal });
    } else if (lethal) { r.dead = true; emit(state, 'dead', p); return; }
    else ordinaryHit(state, r, p, endS, touched[0].card ?? touched[0].kind);
  } else if (grazed && state.t >= r.grazeT) {
    r.grazeT = state.t + 0.5;
    r.mods.push({ mult: cfg.graze.mult, until: state.t + cfg.graze.time, card: 'sfioro' });
    r.stats.grazes++;
    emit(state, 'graze', p);
  }

  if (r.s >= track.length) {
    r.finished = state.t + (track.length - prevS) / v; // istante preciso di attraversamento
    emit(state, 'finish', p, { time: r.finished });
  }
}

export function step(state) {
  if (state.over) return state;
  stepRunner(state, 0);
  stepRunner(state, 1);
  state.traps = state.traps.filter((tr) => tr.s + tr.len > state.runners[tr.target].s && !(tr.until && state.t >= tr.until));
  if (state.cfg.duel) {
    bodies(state);
    // I colpi: avanzano lungo la strada; quando raggiungono il rivale lo prendono se è nella loro corsia.
    for (const k of state.shots) {
      const tg = state.runners[k.target], ow = state.runners[k.owner], c = DUEL_CARDS[k.card];
      k.s += k.v * state.cfg.dt;
      if (!k.passed) {
        if (c.aim === 'mirror') k.x = 2 - ow.x; // specchia chi l'ha lanciato
        else if (c.aim === 'follow') { // segue la corsia del rivale, finché non è troppo vicino
          const ttc = Math.abs(tg.s - k.s) / Math.max(1, Math.abs(speedOf(state, tg) - k.v));
          if (ttc > c.lock) { const d = Math.round(tg.x) - k.x, stepX = state.cfg.dt / 0.2; k.x = Math.abs(d) <= stepX ? Math.round(tg.x) : k.x + Math.sign(d) * stepX; }
        }
        k.lane = Math.round(k.x);
      }
      if (!k.passed && (c.back ? k.s <= tg.s + 0.5 : k.s >= tg.s - 0.5)) {
        k.passed = true;
        // un salto lo evita solo se è partito all'ultimo: altrimenti salta anche lui
        const over = c.jumpLate !== undefined && tg.y - groundOf(state, tg) > state.cfg.airThreshold && state.t - tg.jumpT <= c.jumpLate;
        if (tg.dead || tg.finished !== null || Math.round(tg.x) !== k.lane || over) emit(state, 'shotmiss', k.target, { card: k.card });
        else { k.done = true; struck(state, tg, k.target, c, k); }
      }
      if (state.t >= k.until) k.done = true;
    }
    if (state.shots.length) state.shots = state.shots.filter((k) => !k.done);
    if (state.clouds.length) state.clouds = state.clouds.filter((c) => state.t < c.until);
  }
  // Palle di neve: seguono il bersaglio, poi si fissano sulla sua corsia e cadono. Chi è ancora lì viene colpito.
  for (const k of state.strikes) {
    const r = state.runners[k.target];
    if (k.lane === null && state.t >= k.lockAt) { k.lane = Math.round(r.x); emit(state, 'snowlock', k.target, { lane: k.lane, card: k.card }); }
    if (state.t < k.hitAt) continue;
    k.done = true;
    const over = k.jumpable && r.y - groundOf(state, r) > state.cfg.airThreshold; // il Placcatore si salta
    if (r.dead || r.finished !== null || Math.round(r.x) !== k.lane || over) { emit(state, 'snowmiss', k.target, { card: k.card }); continue; }
    if (state.t < r.shieldUntil) { r.shieldUntil = -1; r.stats.shieldsUsed++; emit(state, 'shield', k.target, { lethal: false }); }
    else ordinaryHit(state, r, k.target, r.s - state.cfg.hit.skip, k.card);
  }
  if (state.strikes.length) state.strikes = state.strikes.filter((k) => !k.done);

  const [a, b] = state.runners;
  let winner = null;
  if (a.dead || b.dead) winner = a.dead && b.dead ? 'draw' : a.dead ? 1 : 0;
  else if (a.finished !== null || b.finished !== null) {
    // PROVA: l'arrivo nello stesso istante esatto è una parità esplicita (regola ancora da scegliere).
    if (a.finished !== null && b.finished !== null) winner = Math.abs(a.finished - b.finished) < EPS ? 'draw' : a.finished < b.finished ? 0 : 1;
    else winner = a.finished !== null ? 0 : 1;
  }
  state.tick++; state.t = state.tick * state.cfg.dt;
  if (winner !== null) { state.over = true; state.winner = winner; emit(state, 'over', null, { winner }); }
  return state;
}

export function drainEvents(state) { const e = state.events; state.events = []; return e; }
