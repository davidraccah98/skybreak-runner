// Le versioni del gioco che si possono provare. Ognuna ha la sua pista e i suoi parametri; le regole di fondo sono le stesse.
import { SAMPLE_TRACK, MORIS_TRACK, DUEL_TRACK } from './track.js';

export const MODES = {
  classica: { id: 'classica', name: 'Classica', track: SAMPLE_TRACK, config: {} },
  // Moris (20 dicembre): carte raccolte sul percorso al posto del mazzo, meno ostacoli, salto che atterra prima.
  // rampTime scende insieme a jumpTime, perché il volo da una rampa resti alto come prima (circa 4 metri).
  moris: { id: 'moris', name: 'Moris', track: MORIS_TRACK, config: { pickups: true, jumpTime: 0.8, rampTime: 1.1 } },
  // Duello (21 dicembre): mazzo di sei carte in tre gruppi, due bottoni, ricarica al posto del Mana, gli attacchi
  // vanno dove sta il rivale, i corpi si toccano, lo sfioro premia. Strada e salto della Moris.
  duello: { id: 'duello', name: 'Duello', track: DUEL_TRACK, config: { duel: true, jumpTime: 0.8, rampTime: 1.1, hit: { keep: 0.5 } } },
};
export const modeOf = (id) => MODES[Object.hasOwn(MODES, id) ? id : 'classica'];
