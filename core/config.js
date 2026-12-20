// Parametri di prova del Runner (docs/giochi/02_Runner.md). Tutti modificabili: nessuno è una regola definitiva.
// La versione va registrata con ogni gara, per poterla ricostruire.

export const DEFAULT_CONFIG = {
  version: 'runner-0.19',
  dt: 1 / 60, // passo fisso della simulazione, in secondi
  cruise: 25, // velocità di crociera, m/s (90 km/h)

  // Slancio: finché non si urta nulla la velocità cresce piano, fino a max dopo time secondi. Un urto la riporta a 1.
  streak: { max: 2.5, time: 60 },
  // Pendenze: moltiplicatore = 1 − k × pendenza. Con k 1,5 una salita al 20% toglie il 30%, una discesa lo aggiunge.
  slope: { k: 1.5 },
  // Caduta libera: un tratto in cui si precipita. Le regole restano le stesse (tre corsie, salto, scivolata, ostacoli),
  // cambia la velocità e, nel disegno, la prospettiva.
  fall: { mult: 1.4, leap: 1.15 }, // leap: il salto automatico dal bordo, rispetto a un salto normale
  // Livelli: si sale su una corsia più alta solo se si è abbastanza in alto (a meno di climb metri dal suo piano).
  climb: 0.4,

  laneChange: 0.16, // durata di un cambio corsia, s
  jumpTime: 1.15, // durata di un salto, s
  jumpHeight: 2.1, // altezza massima del salto, m
  airThreshold: 0.5, // sopra questa altezza il corridore occupa la riga "Salto"
  slideTime: 0.95, // durata di una scivolata, s
  fastFallSpeed: 32, // discesa accelerata con swipe in basso in volo, m/s
  rampTime: 1.6, // durata del volo da una rampa, s

  inputBuffer: 0.2, // s: un salto chiesto poco prima di atterrare parte all'atterraggio
  trapLen: 1.5, // profondità di una trappola, m
  margin: 0.3, // bordi tolleranti: l'ostacolo conta un po' meno della sua sagoma, m per lato
  slideHold: true, // la scivolata si prolunga da sola finché si è sotto qualcosa

  // Carte da raccogliere (versione Moris): niente mazzo e niente Mana. Le carte stanno sul percorso; chi passa nella
  // loro corsia le prende e le gioca quando vuole, una per tocco. Si accumulano fino a pickupSlots; oltre, la nuova
  // scaccia la più vecchia. In mano stanno in ordine di raccolta, dalla più vecchia alla più recente.
  pickups: false,
  pickupSlots: 3, // quante carte raccolte si possono tenere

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
    zone: 50, // metri riservati alla svolta prima dell'angolo
    swipes: 2, // swipe verso la curva richiesti
  },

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
