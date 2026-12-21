// Mazzo di carte versione 2 (David, 20 dicembre). Carte DI PROVA: costi e durate sono numeri di partenza.
// Ogni carta si gioca con un tocco e nessuna si mira.
//
// family: 'boost'   più velocità per un po'
//         'defense' annulla il prossimo colpo (ostacolo, palla di neve, fulmine)
//         'dash'    porta subito avanti di dist metri, attraverso quello che c'è in mezzo
//         'fog'     il rivale non vede oltre dist metri per duration secondi
//         'snow'    segue il rivale per follow secondi, poi si fissa sulla corsia in cui si trova e colpisce dopo fall
//                   secondi: deve spostarsi. look: come si disegna. jumpable: si evita anche stando in aria.
//         'trap'    un ostacolo su tutte e tre le corsie, lead secondi davanti al rivale; arm = secondi prima che sia attivo
//         'zap'     un fulmine in una corsia a caso: se è quella del rivale, per stun secondi non può dare comandi di corsa
// rows: le altezze chiuse da una trappola (0 = Salto, 1 = Corsa, 2 = Scivolata)

export const CARDS = {
  buff: { id: 'buff', name: 'Buff di velocità', family: 'boost', cost: 4, mult: 1.5, duration: 2.5,
    text: '+50% di velocità per 2,5 s.' },
  scudo: { id: 'scudo', name: 'Scudo', family: 'defense', cost: 3, duration: 4,
    text: 'Annulla il prossimo colpo entro 4 s.' },
  scatto: { id: 'scatto', name: 'Scatto', family: 'dash', cost: 3, dist: 10,
    text: 'Ti porta 10 metri avanti, attraverso quello che c\'è in mezzo.' },
  nebbia: { id: 'nebbia', name: 'Nebbia', family: 'fog', cost: 4, duration: 4, dist: 15,
    text: 'Per 4 s il rivale non vede oltre 15 metri.' },
  palla: { id: 'palla', name: 'Palla di neve', family: 'snow', look: 'snow', cost: 4, follow: 1.2, fall: 0.9,
    text: 'Lo segue, poi cade nella sua corsia: ha un attimo per spostarsi.' },
  placcatore: { id: 'placcatore', name: 'Placcatore', family: 'snow', look: 'tackle', cost: 4, follow: 1.8, fall: 0.45, jumpable: true,
    text: 'Gli corre incontro seguendo la sua corsia fino all\'ultimo: ha mezzo secondo per scansarsi o saltarlo.' },
  barriera: { id: 'barriera', name: 'Barriera', family: 'trap', cost: 3, shape: 'wide', rows: [1, 2], kind: 'low', lead: 3, arm: 0.5,
    text: 'Tre corsie. Il rivale deve saltare.' },
  portale: { id: 'portale', name: 'Portale', family: 'trap', cost: 3, shape: 'wide', rows: [0, 1], kind: 'high', lead: 3, arm: 0.5,
    text: 'Tre corsie. Il rivale deve scivolare.' },
  zap: { id: 'zap', name: 'Zap', family: 'zap', cost: 2, stun: 1.0,
    text: 'Un fulmine in una corsia a caso. Se è la sua, resta stordito 1 s.' },
};

// Carte del Duello (David, 21 dicembre). Tre gruppi: 'always' sempre, 'behind' quando insegui, 'ahead' quando sei in
// testa. Il mazzo ha due carte per gruppo. Niente Mana: ogni carta ha la sua ricarica (cooldown, in secondi).
// CARTE DI PROVA: i numeri sono punti di partenza.
// family: 'defense' annulla il primo colpo entro duration secondi
//         'boost'   più velocità per duration secondi
//         'drop'    resta sulla strada back metri dietro chi la gioca, nella sua corsia, per life secondi: un ostacolo
//         'cloud'   una nuvola su tutta la strada, da back metri dietro chi la gioca per len metri, per life secondi:
//                   chi ci è dentro vede solo dist metri
//         'shot'    qualcosa che parte da chi la gioca e raggiunge il rivale lungo la strada. Vive life secondi.
//                   Va in avanti, rel m/s più veloce di chi lo lancia; con back va incontro a chi insegue (corre a
//                   speedK della velocità di chi lo lancia, quindi chi insegue lo raggiunge).
//           aim:  'lane'   resta nella corsia in cui ero quando l'ho lanciato
//                 'side'   mai nella mia corsia: al centro se sono di lato, a caso a destra o a sinistra se sono al centro
//                 'mirror' specchia i miei movimenti: se vado a sinistra va a destra
//                 'follow' segue la corsia del rivale finché mancano più di lock secondi al contatto, poi non cambia più
//           jumpLate: si evita anche saltando, ma solo se il salto è partito da meno di jumpLate secondi (se si salta
//                 prima, salta anche lui)
//           effetto su chi è preso: freeze = fermo per quei secondi, senza comandi di corsa; slow = va a quella frazione
//                 della velocità per slowTime secondi; push = spostato di una corsia; hook = chi ha lanciato dimezza il
//                 distacco, e se era a meno di near metri passa davanti di past metri
export const DUEL_CARDS = {
  scudo: { id: 'scudo', name: 'Scudo', group: 'always', family: 'defense', duration: 2, cooldown: 9, text: 'Annulla il primo colpo entro 2 s.' },
  scatto: { id: 'scatto', name: 'Scatto', group: 'always', family: 'boost', mult: 1.4, duration: 1.5, cooldown: 9, text: '+40% di velocità per 1,5 s: abbastanza per superare attraverso.' },
  palla: { id: 'palla', name: 'Palla', group: 'behind', family: 'shot', aim: 'lane', rel: 30, life: 1, freeze: 0.5, cooldown: 5, text: 'Vola in avanti nella tua corsia, fino a 30 metri. Chi è preso resta fermo mezzo secondo. Si evita cambiando corsia.' },
  rampino: { id: 'rampino', name: 'Rampino', group: 'behind', family: 'shot', aim: 'lane', rel: 40, life: 1, hook: { near: 8, past: 1.5 }, cooldown: 8, text: 'Vola in avanti nella tua corsia, fino a 40 metri. Se lo aggancia dimezzi il distacco; da meno di 8 metri gli passi davanti.' },
  razzo: { id: 'razzo', name: 'Razzo', group: 'behind', family: 'shot', aim: 'side', rel: 55, life: 2.2, push: true, cooldown: 7, text: 'Parte mai nella tua corsia: al centro se sei di lato, a destra o a sinistra a caso se sei al centro. Arriva a 120 metri. Chi è preso viene spostato di corsia.' },
  fantasma: { id: 'fantasma', name: 'Fantasma', group: 'behind', family: 'shot', aim: 'mirror', rel: 60, life: 2, slow: 0.5, slowTime: 2, cooldown: 9, text: 'Insegue il rivale velocissimo e specchia i tuoi movimenti: se vai a sinistra va a destra. Chi è preso va a metà velocità per 2 s.' },
  placcatore: { id: 'placcatore', name: 'Placcatore', group: 'ahead', family: 'shot', aim: 'follow', back: true, speedK: 0.5, life: 4, lock: 0.4, jumpLate: 0.25, slow: 0.4, slowTime: 2, cooldown: 7, text: 'Corre incontro a chi ti insegue e ne segue la corsia fino a 0,4 s dal contatto. Si scansa di lato all\'ultimo; se salti salta anche lui, a meno di saltare proprio all\'ultimo.' },
  barriera: { id: 'barriera', name: 'Barriera', group: 'ahead', family: 'drop', kind: 'low', rows: [1, 2], back: 2, life: 6, cooldown: 5, text: 'Resta dietro di te, nella tua corsia. Si salta o si cambia corsia.' },
  nebbia: { id: 'nebbia', name: 'Nebbia', group: 'ahead', family: 'cloud', back: 4, len: 60, life: 5, dist: 15, cooldown: 9, text: 'Una nuvola dietro di te: chi ci entra vede solo 15 metri.' },
};
export const DUEL_GROUPS = ['always', 'behind', 'ahead'];
// Il mazzo del Duello: due carte per gruppo, nell'ordine dei gruppi.
export const DUEL_DECK = ['scudo', 'scatto', 'palla', 'rampino', 'placcatore', 'barriera'];
export const DUEL_IDS = Object.keys(DUEL_CARDS);
export const validDuelDeck = (d) => d.length === 6 && d.every((c, i) => DUEL_CARDS[c]?.group === DUEL_GROUPS[i >> 1]);

export const CARD_IDS = Object.keys(CARDS);
export const DEFAULT_DECK = ['barriera', 'portale', 'palla', 'zap', 'scatto', 'scudo'];

// Le nove caselle: riga 0 = Salto, 1 = Corsa, 2 = Scivolata; colonna 0 = sinistra, 1 = centro, 2 = destra.
// Indice della casella = riga × 3 + colonna. Una maschera ha un bit per casella.
export function cardMask(card, lane) {
  let mask = 0;
  for (const row of card.rows ?? []) for (let l = 0; l < 3; l++) if (card.shape === 'wide' || l === lane) mask |= 1 << (row * 3 + l);
  return mask;
}
