// Parametri di prova del Runner (docs/giochi/02_Runner.md). Tutti modificabili: nessuno è una regola definitiva.
// La versione va registrata con ogni gara, per poterla ricostruire.

export const DEFAULT_CONFIG = {
  version: 'runner-0.2',
  dt: 1 / 60, // passo fisso della simulazione, in secondi
  cruise: 20, // velocità di crociera, m/s (la pista campione resta da 60 secondi)

  laneChange: 0.16, // durata di un cambio corsia, s
  jumpTime: 0.8, // durata di un salto, s
  jumpHeight: 1.7, // altezza massima del salto, m
  airThreshold: 0.5, // sopra questa altezza il corridore occupa la riga "Salto"
  slideTime: 0.85, // durata di una scivolata, s
  fastFallSpeed: 14, // discesa accelerata con swipe in basso in volo, m/s
  rampTime: 1.3, // durata del volo da una rampa, s

  inputBuffer: 0.2, // s: un salto chiesto poco prima di atterrare parte all'atterraggio
  trapLen: 1.5, // profondità di una trappola, m

  manaStart: 10,
  manaMax: 10,
  manaRegen: 1.5, // Mana al secondo (da confrontare: 1, 1.5, 2)

  hit: {
    skip: 1, // metri oltre l'ostacolo a cui il corridore riparte
    slow: 0.4, // frazione della velocità subito dopo l'urto
    stun: 0.3, // s in cui i comandi di corsa sono bloccati (le carte restano usabili)
    recover: 2.0, // s per tornare alla velocità piena
  },

  turn: {
    zone: 30, // metri riservati alla svolta prima della curva
    swipes: 2, // swipe verso la curva richiesti
  },

  selectWindow: 2.0, // s entro cui deve arrivare il secondo tocco su una carta
  trapBeyondFinish: 'block', // 'block' | 'allow': trappola che cadrebbe oltre il traguardo
};

export function makeConfig(over = {}) {
  const c = structuredClone(DEFAULT_CONFIG);
  for (const [k, v] of Object.entries(over)) {
    if (v && typeof v === 'object' && !Array.isArray(v)) Object.assign(c[k], v);
    else c[k] = v;
  }
  return c;
}
