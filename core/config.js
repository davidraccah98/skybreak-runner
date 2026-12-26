// Parametri di prova del Runner (docs/giochi/02_Runner.md). Tutti modificabili: nessuno è una regola definitiva.
// La versione va registrata con ogni gara, per poterla ricostruire.

export const DEFAULT_CONFIG = {
  version: 'runner-0.27',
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

  // Duello: mazzo di sei carte in tre gruppi (sempre, da dietro, da davanti), due bottoni, ricarica per carta.
  duel: false,
  duelStart: 2, // s dopo il via in cui le carte diventano pronte
  // I corpi: nella stessa corsia non ci si attraversa. len: metri fra i due; gap: quanto più veloce bisogna essere
  // per passare attraverso (allora rallenta solo chi è superato: passSlow per passTime). Un urto fra i corpi
  // rallenta tutti e due (slow per slowTime); again: s prima che un altro urto conti.
  body: { len: 1, gap: 1.3, slow: 0.8, slowTime: 0.6, passSlow: 0.7, passTime: 1, again: 0.6, height: 1.2 },
  // Sfioro: evitare un ostacolo all'ultimo dà un piccolo scatto. lane: s al massimo fra lo swipe e l'ostacolo quando
  // lo si evita di lato; jump: lo stesso per il salto e la scivolata.
  graze: { lane: 0.22, jump: 0.13, mult: 1.2, time: 1 },
  // Sagome in metri (Duello), al posto delle nove caselle. lane: larghezza di una corsia; half: mezza larghezza del
  // corridore; obHalf: mezza larghezza di un ostacolo; stand, slide: altezza del corridore in piedi e in scivolata;
  // tol: quanto le sagome possono sovrapporsi senza che sia un urto (bordi tolleranti). Le altezze degli ostacoli
  // sono in OBSTACLE_SHAPES (track.ts).
  box: { lane: 1.3, half: 0.3, obHalf: 0.6, stand: 1.8, slide: 0.95, tol: 0.12 },
  // Scivolata tenuta: se la scivolata finirebbe ma un ostacolo da passare sotto, nella mia corsia, comincia entro
  // slideAhead secondi, si resta giù finché non è passato. Così scivolare un po' presto non è un errore.
  slideAhead: 0.5,
  // Rimonta: chi è dietro va più forte, in proporzione al distacco: niente fino a from metri, il massimo (mult) da
  // full metri in su. Senza, dopo un urto i due restano a più di cento metri e il duello non c'è (misurato il 21/12:
  // a tiro il 15% del tempo). Vicino non conta, quindi non fa superare: riporta solo a tiro. mult 1 = spenta.
  chase: { from: 10, full: 80, mult: 1.2 },

  manaStart: 10,
  manaMax: 10,
  manaRegen: 1.5, // Mana al secondo (da confrontare: 1, 1.5, 2)

  hit: {
    skip: 1, // metri oltre l'ostacolo a cui il corridore riparte
    slow: 0.4, // frazione della velocità subito dopo l'urto
    stun: 0.3, // s in cui i comandi di corsa sono bloccati (le carte restano usabili)
    recover: 2.0, // s per tornare alla velocità piena
    keep: 0, // frazione dello slancio che resta dopo un urto (0 = riparte da zero)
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
