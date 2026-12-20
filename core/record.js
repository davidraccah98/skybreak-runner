// Il registro di una partita: tutto ciò che serve per rigiocarla identica (seme, mazzi, parametri, comandi) più
// l'esito, per controllare che la rilettura coincida. I comandi del rivale automatico sono nel registro come quelli
// del giocatore, quindi la rilettura non dipende dal codice del bot.
import { createMatch, act, step } from './sim.js';

const CODE = { 'lane-1': 'L', lane1: 'R', jump: 'J', slide: 'S' };
const encode = (a) => (a.type === 'card' ? String(a.slot) : a.type === 'lane' ? CODE[`lane${a.dir}`] : CODE[a.type]);
const decode = (c) => (c === 'L' ? { type: 'lane', dir: -1 } : c === 'R' ? { type: 'lane', dir: 1 } : c === 'J' ? { type: 'jump' } : c === 'S' ? { type: 'slide' } : { type: 'card', slot: +c });
export const outcome = (state) => ({
  winner: state.winner, t: +state.t.toFixed(3),
  runners: state.runners.map((r) => ({ s: +r.s.toFixed(2), finished: r.finished === null ? null : +r.finished.toFixed(3), dead: r.dead, hits: r.stats.hits, cards: r.stats.cardsPlayed })),
});

// config: i soli parametri cambiati rispetto a quelli di base (es. { manaRegen: 2 }). note: ciò che si vuole ricordare.
export function exportMatch(state, { config = {}, decks, note = {} }) {
  return {
    version: state.cfg.version, track: state.track.id, seed: state.seed, decks, config, note,
    log: state.log.map((e) => [e.tick, e.p, encode(e.a)]),
    outcome: outcome(state),
  };
}

// Rigioca un registro sulla pista data. Restituisce lo stato finale, gli eventi e se l'esito coincide con quello scritto.
export function replayMatch(rec, track) {
  const state = createMatch({ track, decks: rec.decks, seed: rec.seed, config: rec.config });
  const events = [];
  let i = 0;
  while (!state.over && state.tick < 60 * 600) {
    while (i < rec.log.length && rec.log[i][0] <= state.tick) { act(state, rec.log[i][1], decode(rec.log[i][2])); i++; }
    step(state);
    events.push(...state.events.splice(0));
    if (i >= rec.log.length && state.tick > rec.outcome.t * 60 + 5) break;
  }
  return { state, events, same: JSON.stringify(outcome(state)) === JSON.stringify(rec.outcome) };
}
