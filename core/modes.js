// Le versioni del gioco che si possono provare. Ognuna ha la sua pista e i suoi parametri; le regole di fondo sono le stesse.
import { SAMPLE_TRACK, MORIS_TRACK } from './track.js';

export const MODES = {
  classica: { id: 'classica', name: 'Classica', track: SAMPLE_TRACK, config: {} },
  // Moris (20 dicembre): carte raccolte sul percorso al posto del mazzo, meno ostacoli, salto che atterra prima.
  // rampTime scende insieme a jumpTime, perché il volo da una rampa resti alto come prima (circa 4 metri).
  moris: { id: 'moris', name: 'Moris', track: MORIS_TRACK, config: { pickups: true, jumpTime: 0.8, rampTime: 1.1 } },
};
export const modeOf = (id) => MODES[Object.hasOwn(MODES, id) ? id : 'classica'];
