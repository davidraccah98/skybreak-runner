// La partita in rete. In rete viaggiano solo i comandi, ognuno con il tick in cui vale.
//
// Sessione (sul telefono): il mio comando si applica subito, senza aspettare la rete. Quello del rivale arriva in
// ritardo, con il tick in cui è stato dato: si torna a quel tick e si rigiocano i passi fino a adesso (correzione
// a ritroso). Le regole sono deterministiche, quindi alla fine i due telefoni e il server hanno lo stesso stato.
//
// Arbitro (sul server): mette in ordine i comandi dei due, li rigioca per conto suo e dà l'esito ufficiale. Accetta un
// comando solo entro una finestra di tick dal suo orologio; uno più vecchio viene spostato al primo tick ancora
// valido e i due telefoni ne sono avvisati. Così il passato oltre la finestra non cambia più.
import { createMatch, act, step } from './sim.js';
import { outcome } from './record.js';

const KEEP = 240; // tick di storia tenuti per le correzioni (4 secondi)
// Una copia dello stato a ogni tick, 60 volte al secondo: fatta a mano perché deve costare poco. La pista e i
// parametri non cambiano e restano fuori; del registro dei comandi si tiene solo la lunghezza.
const copy = (v) => {
  if (v === null || typeof v !== 'object') return v;
  if (Array.isArray(v)) { const a = new Array(v.length); for (let i = 0; i < v.length; i++) a[i] = copy(v[i]); return a; }
  const o = {}; for (const k in v) o[k] = copy(v[k]); return o;
};
const save = (state) => { const { track, cfg, log, ...rest } = state; const snap = copy(rest); snap.logLen = log.length; return snap; };
const load = (state, snap) => { const { logLen, ...rest } = copy(snap); Object.assign(state, rest); state.log.length = logLen; };
const order = (a, b) => a.tick - b.tick || a.p - b.p || a.seq - b.seq;
const TYPES = new Set(['lane', 'jump', 'slide', 'card']);
export const validAction = (a) => !!a && typeof a === 'object' && TYPES.has(a.type) &&
  (a.type !== 'lane' || a.dir === 1 || a.dir === -1) && (a.type !== 'card' || a.slot === 0 || a.slot === 1 || a.slot === 2);
const clean = (a) => (a.type === 'lane' ? { type: 'lane', dir: a.dir } : a.type === 'card' ? { type: 'card', slot: a.slot } : { type: a.type });

// ───────── Sessione ─────────
export function createSession({ track, decks, seed, config = {}, me = 0 }) {
  const state = createMatch({ track, decks, seed, config });
  const ses = { state, me, inputs: [], snaps: new Map(), first: null, seq: 0, events: new Map(), mineUpTo: -1, otherUpTo: -1, shown: new Set(), rollbacks: 0, maxBack: 0 };
  ses.first = save(state);
  ses.snaps.set(0, ses.first);
  return ses;
}

function collect(ses, tick) {
  const ev = ses.state.events;
  if (!ev.length) return;
  ses.events.set(tick, (ses.events.get(tick) ?? []).concat(ev));
  ses.state.events = [];
}

// un passo: i comandi di questo tick non ancora applicati, in ordine, poi la simulazione
function tickOnce(ses) {
  const st = ses.state, tick = st.tick;
  for (const i of ses.inputs) if (i.tick === tick && !i.done) { act(st, i.p, i.a); i.done = true; }
  step(st);
  collect(ses, tick);
  if (st.tick === tick) return false; // gara finita: il tempo non avanza più
  ses.snaps.set(st.tick, save(st));
  ses.snaps.delete(st.tick - KEEP);
  ses.events.delete(st.tick - KEEP * 2);
  return true;
}

export function sessionAdvance(ses, targetTick) {
  let n = 0;
  while (ses.state.tick < targetTick && n++ < 60 * 900) if (!tickOnce(ses)) break;
}

// torna al tick dato (o all'inizio, se è troppo vecchio) e rigioca fino a dove si era arrivati
function rewind(ses, tick) {
  const now = ses.state.tick;
  let from = Math.max(0, Math.min(tick, now));
  while (from > 0 && !ses.snaps.has(from)) from--;
  const snap = from === 0 ? ses.first : ses.snaps.get(from);
  load(ses.state, snap);
  for (const i of ses.inputs) if (i.tick >= from) i.done = false;
  for (const t of [...ses.events.keys()]) if (t >= from) ses.events.delete(t);
  for (const t of [...ses.snaps.keys()]) if (t > from) ses.snaps.delete(t);
  ses.mineUpTo = Math.min(ses.mineUpTo, from - 1);
  ses.rollbacks++; ses.maxBack = Math.max(ses.maxBack, now - from);
  sessionAdvance(ses, now);
}

// Il mio comando: vale adesso. Restituisce l'esito (per l'interfaccia) e il messaggio da mandare al server.
export function sessionLocal(ses, a) {
  const st = ses.state, tick = st.tick;
  for (const i of ses.inputs) if (i.tick === tick && !i.done && i.p < ses.me) { act(st, i.p, i.a); i.done = true; }
  const input = { tick, p: ses.me, seq: ++ses.seq, a: clean(a), done: true };
  const res = act(st, ses.me, input.a);
  collect(ses, tick);
  ses.inputs.push(input); ses.inputs.sort(order);
  return { res, msg: { seq: input.seq, tick, a: input.a } };
}

// Un comando confermato dal server: del rivale, oppure mio (se il server l'ha spostato cambia tick).
export function sessionConfirm(ses, { p, seq, tick, a }) {
  if (p === ses.me) {
    const mine = ses.inputs.find((i) => i.p === p && i.seq === seq);
    if (!mine || mine.tick === tick) return;
    const from = Math.min(mine.tick, tick);
    mine.tick = tick; ses.inputs.sort(order);
    rewind(ses, from);
    return;
  }
  if (ses.inputs.some((i) => i.p === p && i.seq === seq)) return;
  ses.inputs.push({ tick, p, seq, a: clean(a), done: false }); ses.inputs.sort(order);
  // arriva nel passato, oppure in questo stesso tick dopo un comando che doveva venire dopo di lui
  if (tick < ses.state.tick || (tick === ses.state.tick && (ses.state.over || ses.inputs.some((i) => i.tick === tick && i.done)))) rewind(ses, tick);
}

// Il server ha scartato un mio comando: lo tolgo anch'io, altrimenti la mia partita non sarebbe più la sua.
export function sessionDrop(ses, seq) {
  const at = ses.inputs.findIndex((i) => i.p === ses.me && i.seq === seq);
  if (at < 0) return;
  const [gone] = ses.inputs.splice(at, 1);
  rewind(ses, gone.tick);
}

// Gli eventi da mostrare. I miei subito; quelli del rivale solo quando il suo passato è ormai stabile (delay tick
// fa), perché prima che arrivino i suoi comandi la sua corsa è solo una previsione. Ogni evento esce una volta sola.
export function sessionEvents(ses, delay = 0) {
  const out = [], now = ses.state.tick, stable = now - delay;
  const take = (from, to, mine) => {
    for (let t = Math.max(from, now - KEEP * 2); t <= to; t++) for (const e of ses.events.get(t) ?? []) {
      if ((e.p === ses.me) !== mine && e.type !== 'over') continue;
      if (e.type === 'over' && mine) continue;
      const key = `${e.tick}|${e.type}|${e.p}|${e.card ?? ''}|${e.what ?? ''}|${e.lane ?? ''}`;
      if (ses.shown.has(key)) continue;
      ses.shown.add(key); out.push(e);
    }
  };
  take(ses.mineUpTo + 1, now, true); ses.mineUpTo = now;
  if (stable > ses.otherUpTo) { take(ses.otherUpTo + 1, stable, false); ses.otherUpTo = stable; }
  return out;
}

// Lo stato com'era delay tick fa: serve a disegnare il rivale dove era davvero, non dove si prevede che sia.
export function sessionView(ses, delay) {
  const snap = ses.snaps.get(ses.state.tick - Math.max(0, delay));
  return snap ? Object.assign({}, snap, { track: ses.state.track, cfg: ses.state.cfg, log: ses.state.log }) : ses.state;
}

// ───────── Arbitro ─────────
export function createReferee({ track, decks, seed, config = {}, window = 15, ahead = 12 }) {
  return { state: createMatch({ track, decks, seed, config }), inputs: [], next: 0, lastSeq: [0, 0], window, ahead, retimed: 0 };
}

// Un comando arrivato al server quando il suo orologio segna nowTick. Restituisce il comando da girare ai due
// telefoni (con il tick che vale davvero), oppure null se non è valido.
export function refereeInput(ref, nowTick, p, msg) {
  if ((p !== 0 && p !== 1) || !msg || !validAction(msg.a) || !Number.isInteger(msg.tick) || !Number.isInteger(msg.seq)) return null;
  if (msg.seq <= ref.lastSeq[p] || ref.state.over) return null;
  ref.lastSeq[p] = msg.seq;
  const last = ref.inputs.findLast((i) => i.p === p); // i comandi di un giocatore non tornano mai indietro
  const lo = Math.max(nowTick - ref.window, ref.state.tick, last ? last.tick : 0), hi = Math.max(lo, nowTick + ref.ahead);
  const tick = Math.max(lo, Math.min(hi, msg.tick));
  if (tick !== msg.tick) ref.retimed++;
  const input = { tick, p, seq: msg.seq, a: clean(msg.a) };
  ref.inputs.push(input); ref.inputs.sort(order);
  return input;
}

// Porta avanti la partita ufficiale fin dove i comandi non possono più cambiare.
export function refereeAdvance(ref, nowTick) {
  const st = ref.state, target = nowTick - ref.window;
  let n = 0;
  while (st.tick < target && !st.over && n++ < 60 * 900) {
    while (ref.next < ref.inputs.length && ref.inputs[ref.next].tick <= st.tick) { const i = ref.inputs[ref.next++]; act(st, i.p, i.a); }
    step(st);
    st.events.length = 0;
  }
  return st.over;
}

export const matchOutcome = (state) => outcome(state);
