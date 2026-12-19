// Carte DI PROVA. Non sono il catalogo ufficiale: servono a provare comandi, pesca e Mana.
// Ogni carta si gioca con un tocco. Le trappole usano gli stessi tre ostacoli della pista:
//   Barriera (si salta), Portale (si passa in scivolata), Muro (si cambia corsia).
//
// shape: 'lane' = occupa una corsia, e cade nella corsia in cui si trova chi la gioca
//        'wide' = occupa tutte e tre le corsie, nessuna mira
//        'none' = effetto diretto, nessuna posizione
// rows: le altezze chiuse (0 = Salto, 1 = Corsa, 2 = Scivolata)
// lead: anticipo nominale in secondi (posizione = posizione del rivale + velocità di crociera × lead)
// arm: secondi fra il lancio e l'attivazione (prima la trappola è visibile ma innocua)

export const CARDS = {
  barriera: { id: 'barriera', name: 'Barriera', family: 'trap', cost: 3, shape: 'lane', rows: [1, 2], kind: 'low', lead: 3, arm: 0.4,
    text: 'Nella tua corsia. Il rivale deve saltare.' },
  portale: { id: 'portale', name: 'Portale', family: 'trap', cost: 3, shape: 'lane', rows: [0, 1], kind: 'high', lead: 3, arm: 0.4,
    text: 'Nella tua corsia. Il rivale deve scivolare.' },
  muro: { id: 'muro', name: 'Muro', family: 'trap', cost: 4, shape: 'lane', rows: [0, 1, 2], kind: 'wall', len: 6, lead: 3, arm: 0.6,
    text: 'Nella tua corsia. Il rivale deve spostarsi.' },
  barrieraLarga: { id: 'barrieraLarga', name: 'Barriera larga', family: 'trap', cost: 5, shape: 'wide', rows: [1, 2], kind: 'low', lead: 3, arm: 0.6,
    text: 'Tre corsie. Il rivale deve saltare.' },
  portaleLargo: { id: 'portaleLargo', name: 'Portale largo', family: 'trap', cost: 5, shape: 'wide', rows: [0, 1], kind: 'high', lead: 3, arm: 0.6,
    text: 'Tre corsie. Il rivale deve scivolare.' },
  mina: { id: 'mina', name: 'Mina', family: 'trap', cost: 8, shape: 'lane', rows: [1, 2], kind: 'low', lead: 4, arm: 1.0, lethal: true,
    text: 'Letale. Nella tua corsia, si salta. Preavviso lungo.' },
  scatto: { id: 'scatto', name: 'Scatto', family: 'boost', cost: 4, shape: 'none', mult: 1.5, duration: 2.5,
    text: '+50% di velocità per 2,5 s.' },
  zavorra: { id: 'zavorra', name: 'Zavorra', family: 'penalty', cost: 4, shape: 'none', mult: 0.65, duration: 2.5,
    text: 'Il rivale rallenta del 35% per 2,5 s.' },
  scudo: { id: 'scudo', name: 'Scudo', family: 'defense', cost: 3, shape: 'none', duration: 4,
    text: 'Annulla il prossimo urto entro 4 s.' },
};

export const CARD_IDS = Object.keys(CARDS);
export const DEFAULT_DECK = ['barriera', 'barriera', 'portale', 'muro', 'scatto', 'scudo'];

// Le nove caselle: riga 0 = Salto, 1 = Corsa, 2 = Scivolata; colonna 0 = sinistra, 1 = centro, 2 = destra.
// Indice della casella = riga × 3 + colonna. Una maschera ha un bit per casella.
export function cardMask(card, lane) {
  let mask = 0;
  for (const row of card.rows ?? []) for (let l = 0; l < 3; l++) if (card.shape === 'wide' || l === lane) mask |= 1 << (row * 3 + l);
  return mask;
}
