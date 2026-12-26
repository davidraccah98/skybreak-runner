// Percorsi. Ogni mappa è fissa: stessi ostacoli alle stesse distanze per entrambi i corridori.

const ROW_JUMP = 7, ROW_RUN = 7 << 3, ROW_SLIDE = 7 << 6;
const col = (lane) => (1 << lane) | (1 << (3 + lane)) | (1 << (6 + lane));

// Maschere degli ostacoli ambientali per una corsia.
// Le sagome degli ostacoli, in metri sopra il piano della loro corsia: da y0 a y1. Larghezza: config box.obHalf.
export const OBSTACLE_SHAPES = {
  low: { y0: 0, y1: 0.95 }, // barriera bassa: si salta
  high: { y0: 1, y1: 2.5 }, // portale: si passa sotto in scivolata
  wall: { y0: 0, y1: 2.7 }, // muro: si cambia corsia
  van: { y0: 0, y1: 2.7 }, // furgone fermo di traverso a un incrocio: un pezzo per corsia, non si salta
};
export const KIND_MASK = {
  low: (lane) => col(lane) & (ROW_RUN | ROW_SLIDE), // barriera bassa: si salta
  high: (lane) => col(lane) & (ROW_JUMP | ROW_RUN), // barriera sospesa: si passa in scivolata
  wall: (lane) => col(lane), // muro: si cambia corsia
  van: (lane) => col(lane),
};

// scale: moltiplica tutte le distanze (la stessa mappa a una velocità di crociera diversa).
export function buildTrack({ id, name, length, items, scale = 1 }) {
  const obstacles = [], ramps = [], turns = [], slopes = [], steps = [], cliffs = [], falls = [], zones = [], curves = [], pickups = [];
  length *= scale;
  for (const raw of items) {
    const it = { ...raw, s: raw.s * scale };
    if (it.kind === 'turn') turns.push({ s: it.s, dir: it.dir });
    else if (it.kind === 'slope') slopes.push({ s: it.s, len: it.len * scale, grade: it.grade });
    else if (it.kind === 'cliff') cliffs.push({ s: it.s, drop: it.drop });
    else if (it.kind === 'curve') curves.push({ s: it.s, len: it.len * scale, bend: it.bend });
    else if (it.kind === 'fall') falls.push({ s: it.s, len: it.len * scale });
    else if (it.kind === 'strip') for (const lane of it.lanes) zones.push({ s: it.s, len: it.len * scale, lane, mult: it.mult });
    else if (it.kind === 'step') for (const lane of it.lanes) steps.push({ s: it.s, len: it.len * scale, lane, level: it.level });
    else if (it.kind === 'pickup') pickups.push({ id: `k${pickups.length}`, s: it.s, lane: it.lane, card: it.card });
    else if (it.kind === 'ramp') ramps.push({ s: it.s, len: it.len ?? 6, lane: it.lane });
    else for (const lane of it.lanes) {
      obstacles.push({ id: `e${obstacles.length}`, s: it.s, len: it.len ?? (it.kind === 'wall' ? 6 : it.kind === 'van' ? 2.1 : 1.5), kind: it.kind, lane, mask: KIND_MASK[it.kind](lane), lethal: false });
    }
  }
  obstacles.sort((a, b) => a.s - b.s);
  turns.sort((a, b) => a.s - b.s);
  slopes.sort((a, b) => a.s - b.s);
  const track = { id, name, length, obstacles, ramps, turns, slopes, steps, cliffs, falls, zones, curves, pickups, heights: [0], heads: [0], lats: [0] };
  // Quota del terreno, un campione al metro (la pendenza è dolce: basta il metodo dei trapezi).
  for (let i = 1; i <= Math.ceil(length) + 1; i++) track.heights.push(track.heights[i - 1] + (gradeAt(track, i - 1) + gradeAt(track, i)) / 2);
  // Curve: solo disegno. heads = direzione della strada (radianti), lats = spostamento laterale, un campione al metro.
  for (let i = 1; i <= Math.ceil(length) + 200; i++) {
    track.heads.push(track.heads[i - 1] + (bendAt(track, i - 1) + bendAt(track, i)) / 2);
    track.lats.push(track.lats[i - 1] + (track.heads[i - 1] + track.heads[i]) / 2);
  }
  return track;
}

// Strisce di corsia: un tratto di una corsia che cambia la velocità di chi ci corre sopra (mult > 1 striscia veloce,
// mult < 1 terreno lento). In aria non contano.
export function zoneAt(track, lane, s) {
  for (const z of track.zones) if (z.lane === lane && s >= z.s && s < z.s + z.len) return z;
  return null;
}

// Il tratto di caduta libera che contiene s, oppure null.
export function fallAt(track, s) {
  for (const f of track.falls) if (s >= f.s && s < f.s + f.len) return f;
  return null;
}

// Curve: la strada piega (bend = curvatura in radianti al metro, positiva a destra). Non cambiano le regole: cambiano
// solo la prospettiva e quanto si vede. Da non confondere con la svolta, che è un angolo e chiede due swipe.
export function bendAt(track, s) {
  for (const c of track.curves) {
    if (s <= c.s || s >= c.s + c.len) continue;
    const e = Math.min(25, c.len / 3);
    return c.bend * Math.min(1, (s - c.s) / e, (c.s + c.len - s) / e);
  }
  return 0;
}
const sample = (arr, s) => { const x = Math.max(0, Math.min(arr.length - 1, s)), i = Math.min(arr.length - 2, Math.floor(x)); return arr[i] + (arr[i + 1] - arr[i]) * (x - i); };
export const headAt = (track, s) => sample(track.heads, s);
export const latAt = (track, s) => sample(track.lats, s);

// Pendenza nel punto s: positiva in salita, negativa in discesa. Entra ed esce in modo graduale (dossi arrotondati).
export function gradeAt(track, s) {
  for (const sl of track.slopes) {
    if (s <= sl.s || s >= sl.s + sl.len) continue;
    const e = Math.min(12, sl.len / 3);
    return sl.grade * Math.min(1, (s - sl.s) / e, (sl.s + sl.len - s) / e);
  }
  return 0;
}
// Livelli. Un dirupo abbassa di netto tutte e tre le corsie. Un gradino alza (level 1) o abbassa (level −1) una
// corsia per un tratto: dove il piano sale c'è sempre uno scivolo lungo STEP_RAMP, dove scende c'è un salto netto.
// Quindi una corsia rialzata si imbocca dallo scivolo e finisce con un salto giù; una corsia ribassata comincia
// con un salto giù e finisce con uno scivolo. Il livello è in metri rispetto alla strada (pendenze escluse).
export const STEP_UP = 3.2, STEP_DOWN = 1.2, STEP_RAMP = 16; // un rialzo è alto come un vagone: ci si sale solo dallo scivolo o con un salto alto
// lane = null: solo i dirupi (il terreno fuori dalla strada).
export function levelAt(track, lane, s) {
  let y = 0;
  for (const c of track.cliffs) if (s >= c.s) y -= c.drop;
  if (lane !== null) for (const st of track.steps) {
    if (st.lane !== lane || s < st.s || s >= st.s + st.len) continue;
    y += st.level > 0 ? STEP_UP * st.level * Math.min(1, (s - st.s) / STEP_RAMP) : STEP_DOWN * st.level * Math.min(1, (st.s + st.len - s) / STEP_RAMP);
  }
  return y;
}
// Quota del terreno nel punto s, in metri rispetto alla partenza.
export function heightAt(track, s) {
  const h = track.heights, x = Math.max(0, Math.min(h.length - 1, s)), i = Math.min(h.length - 2, Math.floor(x));
  return h[i] + (h[i + 1] - h[i]) * (x - i);
}

// Nessun ostacolo ambientale nella zona riservata alla svolta (proposta di prova, sezione 02).
export function checkTrack(track, cfg) {
  const problems = [];
  for (const t of track.turns) {
    for (const o of track.obstacles) {
      if (o.s + o.len > t.s - cfg.turn.zone && o.s < t.s + 40) problems.push(`ostacolo ${o.id} nella zona della curva al metro ${t.s}`);
    }
  }
  for (const o of track.obstacles) if (o.s < 30 || o.s + o.len > track.length - 5) problems.push(`ostacolo ${o.id} troppo vicino a partenza o arrivo`);
  return problems;
}

// Pista campione: 2400 m in quattro sezioni, ognuna con la sua idea e un po' di respiro prima della successiva.
// Le distanze fra gli ostacoli crescono lungo la pista, perché chi non urta va sempre più forte.
// Regola: niente ostacoli subito dopo un dosso o un atterraggio (il punto cieco sorprende, non punisce).
const FAST = 1.3, SLOW = 0.7;
const SAMPLE_ITEMS = [
    // curve: solo prospettiva
    { s: 280, kind: 'curve', len: 150, bend: 0.0035 },
    { s: 610, kind: 'curve', len: 140, bend: -0.004 }, // la salita gira a sinistra
    { s: 1510, kind: 'curve', len: 160, bend: 0.004 }, // la discesa gira a destra
    { s: 2250, kind: 'curve', len: 130, bend: -0.0035 },

    // ── 1. Riscaldamento (0-540): i tre ostacoli, il "salta e giù", la prima striscia veloce, il primo terreno lento
    { s: 60, kind: 'low', lanes: [1] },
    { s: 95, kind: 'wall', lanes: [0] },
    { s: 130, kind: 'high', lanes: [1] },
    { s: 170, kind: 'low', lanes: [0, 1, 2] },
    { s: 215, kind: 'low', lanes: [0, 1, 2] }, // salta e giù: barriera...
    { s: 235, kind: 'high', lanes: [0, 1, 2] }, // ...e subito portale
    { s: 265, kind: 'strip', len: 75, lanes: [0], mult: FAST }, // striscia veloce a sinistra, con una barriera in mezzo
    { s: 300, kind: 'low', lanes: [0] },
    { s: 360, kind: 'wall', lanes: [1, 2] },
    { s: 405, kind: 'wall', lanes: [0, 2] }, // strettoia: resta il centro, in scivolata
    { s: 405, kind: 'high', lanes: [1] },
    { s: 440, kind: 'strip', len: 60, lanes: [0, 1], mult: SLOW }, // terreno lento a sinistra e al centro...
    { s: 470, kind: 'low', lanes: [2] }, // ...la destra è pulita ma ha una barriera
    { s: 525, kind: 'low', lanes: [0, 1, 2] },
    { s: 590, kind: 'turn', dir: 1 }, // svolta a destra: due swipe fra il metro 540 e il 590

    // ── 2. Salita e livelli (600-1120)
    { s: 600, kind: 'slope', len: 160, grade: 0.3 },
    { s: 655, kind: 'wall', lanes: [1] },
    { s: 705, kind: 'high', lanes: [0, 2] },
    // dopo il dosso (760) niente fino a 830; poi sinistra rialzata con striscia veloce, destra ribassata, muro al centro
    { s: 820, kind: 'step', len: 100, lanes: [0], level: 1 },
    { s: 820, kind: 'step', len: 100, lanes: [2], level: -1 },
    { s: 840, kind: 'strip', len: 75, lanes: [0], mult: FAST },
    { s: 866, kind: 'wall', lanes: [1] },
    { s: 880, kind: 'low', lanes: [0] },
    { s: 880, kind: 'high', lanes: [2] },
    { s: 960, kind: 'low', lanes: [0, 1, 2] }, // salta e giù
    { s: 985, kind: 'high', lanes: [0, 1, 2] },
    { s: 1050, kind: 'wall', lanes: [0, 1] },
    { s: 1100, kind: 'wall', lanes: [1, 2] },
    { s: 1180, kind: 'turn', dir: -1 }, // svolta a sinistra, poi il bordo

    // ── 3. Caduta libera (1200-1350): dal bordo ci si lancia, si precipita schivando, a terra si continua a correre
    { s: 1200, kind: 'fall', len: 150 },
    { s: 1262, kind: 'wall', lanes: [1] },
    { s: 1310, kind: 'wall', lanes: [0, 2] },

    // ── 4. Discesa finale (1400-2400): si va fortissimo, gli spazi sono larghi
    { s: 1420, kind: 'low', lanes: [1] },
    { s: 1470, kind: 'wall', lanes: [0] },
    { s: 1500, kind: 'slope', len: 180, grade: -0.3 },
    { s: 1565, kind: 'wall', lanes: [1, 2] },
    { s: 1630, kind: 'low', lanes: [0, 1, 2] },
    // centro rialzato con una lunga striscia veloce: ci si sale dallo scivolo, o dai lati con il salto alto (rampe)
    { s: 1730, kind: 'step', len: 170, lanes: [1], level: 1 },
    { s: 1750, kind: 'strip', len: 140, lanes: [1], mult: FAST },
    { s: 1752, kind: 'ramp', lane: 0 }, { s: 1752, kind: 'ramp', lane: 2 },
    { s: 1840, kind: 'low', lanes: [1] }, // sul rialzo
    { s: 1865, kind: 'low', lanes: [0] }, { s: 1880, kind: 'high', lanes: [2] }, // sotto, ai lati: mai un muro, chi è sotto non può scansarsi verso il rialzo
    { s: 1950, kind: 'high', lanes: [0, 1, 2] },
    { s: 2005, kind: 'wall', lanes: [0, 2] },
    { s: 2005, kind: 'low', lanes: [1] },
    { s: 2040, kind: 'strip', len: 50, lanes: [1, 2], mult: SLOW },
    { s: 2062, kind: 'high', lanes: [0] },
    { s: 2105, kind: 'low', lanes: [0, 1, 2] }, // salta e giù, a tutta velocità
    { s: 2140, kind: 'high', lanes: [0, 1, 2] },
    { s: 2165, kind: 'slope', len: 80, grade: 0.3 }, // l'ultimo dosso
    { s: 2200, kind: 'wall', lanes: [1] },
    { s: 2295, kind: 'wall', lanes: [0, 1] },
    { s: 2345, kind: 'low', lanes: [0, 1, 2] },
];
export const SAMPLE_TRACK = buildTrack({ id: 'campione-2', name: 'Pista campione', length: 2400, items: SAMPLE_ITEMS });

// Pista della versione Moris: la stessa strada con circa un quarto di ostacoli in meno, e le carte da raccogliere.
// (Alla prima prova gli ostacoli tolti erano il 40%: Moris ne ha chiesti di nuovo alcuni, 20/12.)
// Ogni carta è in un punto in cui prenderla costa qualcosa (una corsia lenta, un ostacolo subito dopo, un rialzo
// su cui bisogna essere saliti), ma si può sempre prendere senza urtare.
const MORIS_REMOVED = new Set([95, 170, 235, 470, 655, 1050, 1420, 1865, 2062, 2140, 2295]);
const OBSTACLE_KINDS = new Set(['low', 'high', 'wall']);
const MORIS_ROAD = SAMPLE_ITEMS.filter((it) => !(OBSTACLE_KINDS.has(it.kind) && MORIS_REMOVED.has(it.s)));
// Pista del Duello: la strada della Moris resa una città (25/12). Cambia dove serve a darle un senso:
//  - agli incroci dei metri 352, 1464 e 2280 un furgone di traverso chiude le due corsie d'asfalto; resta il marciapiede;
//  - prima della caduta libera un ponteggio (994-1050) porta sui tetti, si corre fra le terrazze e ci si butta nel cortile.
const DUEL_CHANGED = new Set([360, 1050, 1100, 1470, 1565]);
export const DUEL_ITEMS = [
  ...MORIS_ROAD.filter((it) => !(OBSTACLE_KINDS.has(it.kind) && DUEL_CHANGED.has(it.s))),
  { s: 359, kind: 'van', lanes: [1, 2] },
  { s: 994, kind: 'slope', len: 56, grade: 0.3 }, // il ponteggio: 13 metri più su
  { s: 1074, kind: 'wall', lanes: [0, 1] }, // sui tetti
  { s: 1114, kind: 'wall', lanes: [1, 2] },
  { s: 1471, kind: 'van', lanes: [1, 2] },
  { s: 1565, kind: 'wall', lanes: [0] }, // in discesa: qui è chiuso il marciapiede
  { s: 2287, kind: 'van', lanes: [1, 2] },
];
export const DUEL_TRACK = buildTrack({ id: 'duello-2', name: 'Pista Duello', length: 2400, items: DUEL_ITEMS });
// La città: isolati e incroci, in metri. Non sono regole: servono a chi disegna (e ai test, che controllano che ogni
// furgone stia in un incrocio e che il ponteggio finisca dove cominciano i tetti).
export const CITY = {
  crossings: [96, 232, 352, 776, 936, 1464, 1696, 1912, 2136, 2280], crossLen: 16,
  scaffold: { s: 994, len: 56 }, roofs: { s: 1050, len: 150 },
  blocks: [ // da dove comincia ogni isolato e che carattere ha
    { s: -200, id: 'mercato' }, { s: 112, id: 'case' }, { s: 248, id: 'caffe' }, { s: 368, id: 'officine' }, { s: 598, id: 'collina' },
    { s: 792, id: 'botteghe' }, { s: 952, id: 'cantiere' }, { s: 1350, id: 'piazza' }, { s: 1480, id: 'musica' }, { s: 1712, id: 'negozi' },
    { s: 1928, id: 'fabbriche' }, { s: 2152, id: 'teatri' }, { s: 2296, id: 'arrivo' }],
};
export const MORIS_TRACK = buildTrack({
  id: 'moris-1', name: 'Pista Moris', length: 2400,
  items: [
    ...MORIS_ROAD,
    { s: 110, kind: 'pickup', lane: 1, card: 'palla' }, // la prima è facile: serve a capire come funziona
    { s: 290, kind: 'pickup', lane: 0, card: 'zap' }, // sulla striscia veloce, con la barriera da saltare subito dopo
    { s: 455, kind: 'pickup', lane: 0, card: 'scudo' }, // nel terreno lento
    { s: 505, kind: 'pickup', lane: 2, card: 'buff' },
    { s: 690, kind: 'pickup', lane: 0, card: 'placcatore' }, // in salita, con il portale subito dopo
    { s: 862, kind: 'pickup', lane: 0, card: 'nebbia' }, // sul rialzo: bisogna averlo imboccato dallo scivolo
    { s: 872, kind: 'pickup', lane: 2, card: 'scatto' }, // nella corsia ribassata, prima del portale
    { s: 1000, kind: 'pickup', lane: 1, card: 'barriera' },
    { s: 1062, kind: 'pickup', lane: 2, card: 'portale' }, // a destra, ma il muro dopo lascia libera solo la sinistra
    { s: 1287, kind: 'pickup', lane: 1, card: 'palla' }, // in caduta libera, fra i due muri
    { s: 1435, kind: 'pickup', lane: 0, card: 'zap' }, // davanti al muro di sinistra
    { s: 1605, kind: 'pickup', lane: 1, card: 'buff' }, // in discesa, a tutta velocità
    { s: 1800, kind: 'pickup', lane: 1, card: 'placcatore' }, // sul rialzo centrale: scivolo o salto alto
    { s: 1868, kind: 'pickup', lane: 2, card: 'scudo' }, // sotto, a destra, davanti al portale
    { s: 2052, kind: 'pickup', lane: 2, card: 'nebbia' }, // nel terreno lento
    { s: 2182, kind: 'pickup', lane: 1, card: 'barriera' }, // al centro, con il muro subito dopo
    { s: 2320, kind: 'pickup', lane: 2, card: 'scatto' },
  ],
});
