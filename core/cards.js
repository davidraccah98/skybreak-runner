// Carte DI PROVA. Non sono il catalogo ufficiale: servono a provare comandi, pesca e Mana.
// Campi (sezione 07 della specifica): costo, destinatario, forma, anticipo, attivazione, letalità, ripetizione.
//
// forma: 'cell' (una casella su nove) | 'column' (una corsia intera) | 'row' (un'altezza intera) | 'none'
// lead: anticipo nominale in secondi (posizione = posizione del rivale + velocità di crociera × lead)
// arm: secondi fra il lancio e l'attivazione (prima la trappola è visibile ma innocua)

export const CARDS = {
  blocco: { id: 'blocco', name: 'Blocco', family: 'trap', cost: 3, shape: 'cell', lead: 3, arm: 0.4, lethal: false,
    text: 'Una casella sul percorso del rivale.' },
  muro: { id: 'muro', name: 'Muro', family: 'trap', cost: 5, shape: 'column', lead: 3, arm: 0.6, lethal: false,
    text: 'Chiude una corsia intera.' },
  sbarra: { id: 'sbarra', name: 'Sbarra', family: 'trap', cost: 5, shape: 'row', lead: 3, arm: 0.6, lethal: false,
    text: 'Chiude un\'altezza su tutte le corsie.' },
  mina: { id: 'mina', name: 'Mina', family: 'trap', cost: 8, shape: 'cell', lead: 4, arm: 1.0, lethal: true,
    text: 'Letale. Una casella, con preavviso lungo.' },
  scatto: { id: 'scatto', name: 'Scatto', family: 'boost', cost: 4, shape: 'none', mult: 1.5, duration: 2.5,
    text: '+50% di velocità per 2,5 s.' },
  zavorra: { id: 'zavorra', name: 'Zavorra', family: 'penalty', cost: 4, shape: 'none', mult: 0.65, duration: 2.5,
    text: 'Il rivale rallenta del 35% per 2,5 s.' },
  scudo: { id: 'scudo', name: 'Scudo', family: 'defense', cost: 3, shape: 'none', duration: 4,
    text: 'Annulla il prossimo urto entro 4 s.' },
};

export const CARD_IDS = Object.keys(CARDS);
export const DEFAULT_DECK = ['blocco', 'blocco', 'muro', 'sbarra', 'scatto', 'scudo'];

// Le nove caselle: riga 0 = Salto, 1 = Corsa, 2 = Scivolata; colonna 0 = sinistra, 1 = centro, 2 = destra.
// Indice della casella = riga × 3 + colonna. Una maschera ha un bit per casella.
export function placementMask(shape, place) {
  if (!Number.isInteger(place) || place < 0) return 0;
  if (shape === 'cell') return place < 9 ? 1 << place : 0;
  if (shape === 'column') return place < 3 ? (1 << place) | (1 << (3 + place)) | (1 << (6 + place)) : 0;
  if (shape === 'row') return place < 3 ? 7 << (3 * place) : 0;
  return 0;
}

export function placementCount(shape) {
  return shape === 'cell' ? 9 : shape === 'column' || shape === 'row' ? 3 : 1;
}
