// Percorsi. Ogni mappa è fissa: stessi ostacoli alle stesse distanze per entrambi i corridori.

const ROW_JUMP = 7, ROW_RUN = 7 << 3, ROW_SLIDE = 7 << 6;
const col = (lane) => (1 << lane) | (1 << (3 + lane)) | (1 << (6 + lane));

// Maschere degli ostacoli ambientali per una corsia.
export const KIND_MASK = {
  low: (lane) => col(lane) & (ROW_RUN | ROW_SLIDE), // barriera bassa: si salta
  high: (lane) => col(lane) & (ROW_JUMP | ROW_RUN), // barriera sospesa: si passa in scivolata
  wall: (lane) => col(lane), // muro: si cambia corsia
};

// scale: moltiplica tutte le distanze (la stessa mappa a una velocità di crociera diversa).
export function buildTrack({ id, name, length, items, scale = 1 }) {
  const obstacles = [], ramps = [], turns = [], slopes = [], steps = [], cliffs = [], falls = [];
  length *= scale;
  for (const raw of items) {
    const it = { ...raw, s: raw.s * scale };
    if (it.kind === 'turn') turns.push({ s: it.s, dir: it.dir });
    else if (it.kind === 'slope') slopes.push({ s: it.s, len: it.len * scale, grade: it.grade });
    else if (it.kind === 'cliff') cliffs.push({ s: it.s, drop: it.drop });
    else if (it.kind === 'fall') falls.push({ s: it.s, len: it.len * scale });
    else if (it.kind === 'step') for (const lane of it.lanes) steps.push({ s: it.s, len: it.len * scale, lane, level: it.level });
    else if (it.kind === 'ramp') ramps.push({ s: it.s, len: it.len ?? 6, lane: it.lane });
    else for (const lane of it.lanes) {
      obstacles.push({ id: `e${obstacles.length}`, s: it.s, len: it.len ?? (it.kind === 'wall' ? 6 : 1.5), kind: it.kind, lane, mask: KIND_MASK[it.kind](lane), lethal: false });
    }
  }
  obstacles.sort((a, b) => a.s - b.s);
  turns.sort((a, b) => a.s - b.s);
  slopes.sort((a, b) => a.s - b.s);
  const track = { id, name, length, obstacles, ramps, turns, slopes, steps, cliffs, falls, heights: [0] };
  // Quota del terreno, un campione al metro (la pendenza è dolce: basta il metodo dei trapezi).
  for (let i = 1; i <= Math.ceil(length) + 1; i++) track.heights.push(track.heights[i - 1] + (gradeAt(track, i - 1) + gradeAt(track, i)) / 2);
  return track;
}

// Il tratto di caduta libera che contiene s, oppure null.
export function fallAt(track, s) {
  for (const f of track.falls) if (s >= f.s && s < f.s + f.len) return f;
  return null;
}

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
export const STEP_H = 1.2, STEP_RAMP = 8;
// lane = null: solo i dirupi (il terreno fuori dalla strada).
export function levelAt(track, lane, s) {
  let y = 0;
  for (const c of track.cliffs) if (s >= c.s) y -= c.drop;
  if (lane !== null) for (const st of track.steps) {
    if (st.lane !== lane || s < st.s || s >= st.s + st.len) continue;
    y += st.level > 0 ? STEP_H * st.level * Math.min(1, (s - st.s) / STEP_RAMP) : STEP_H * st.level * Math.min(1, (st.s + st.len - s) / STEP_RAMP);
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
      if (o.s + o.len > t.s - cfg.turn.zone && o.s < t.s + 2) problems.push(`ostacolo ${o.id} nella zona della curva al metro ${t.s}`);
    }
  }
  for (const o of track.obstacles) if (o.s < 30 || o.s + o.len > track.length - 5) problems.push(`ostacolo ${o.id} troppo vicino a partenza o arrivo`);
  return problems;
}

// Pista campione: 1200 m. Tre corsie, rampe, strettoie, una salita, una discesa, una caduta libera e corsie a livelli.
// Per ora è un rettilineo: le curve (doppio swipe) restano nelle regole ma non su questa pista.
export const SAMPLE_TRACK = buildTrack({
  id: 'campione-1',
  name: 'Pista campione',
  length: 600,
  scale: 2,
  items: [
    { s: 195, kind: 'slope', len: 55, grade: 0.2 }, // salita: dal metro 390 al 500, il dosso nasconde ciò che segue
    { s: 400, kind: 'slope', len: 60, grade: -0.2 }, // discesa: dal metro 800 al 920, non si vede finché non ci si affaccia
    // livelli (metri 280-330): sinistra rialzata con una barriera sopra, destra ribassata con un portale dentro, al centro un muro
    { s: 140, kind: 'step', len: 25, lanes: [0], level: 1 },
    { s: 140, kind: 'step', len: 25, lanes: [2], level: -1 },
    { s: 158, kind: 'wall', lanes: [1] },
    { s: 159, kind: 'low', lanes: [0] },
    { s: 159, kind: 'high', lanes: [2] },
    // caduta libera (metri 620-750): oltre il bordo si precipita, e si schiva come sempre
    { s: 310, kind: 'fall', len: 65 },
    { s: 326, kind: 'wall', lanes: [1] },
    { s: 340, kind: 'wall', lanes: [0, 2] },
    { s: 353, kind: 'low', lanes: [0, 1, 2] },
    { s: 366, kind: 'wall', lanes: [0, 1] },
    // centro rialzato (metri 1000-1050) con una barriera sopra
    { s: 500, kind: 'step', len: 25, lanes: [1], level: 1 },
    { s: 514, kind: 'low', lanes: [1] },
    { s: 40, kind: 'low', lanes: [1] },
    { s: 60, kind: 'wall', lanes: [0] },
    { s: 80, kind: 'high', lanes: [1] },
    { s: 100, kind: 'low', lanes: [0, 1, 2] },
    { s: 125, kind: 'wall', lanes: [0, 2] }, // strettoia: resta solo il centro...
    { s: 125, kind: 'high', lanes: [1] }, // ...e solo in scivolata
    { s: 185, kind: 'ramp', lane: 1 },
    { s: 190, kind: 'low', lanes: [1] }, // la rampa la scavalca
    { s: 215, kind: 'wall', lanes: [1, 2] },
    { s: 240, kind: 'high', lanes: [0, 1, 2] },
    { s: 262, kind: 'low', lanes: [0] },
    { s: 262, kind: 'wall', lanes: [1] },
    { s: 285, kind: 'low', lanes: [0, 1, 2] },
    { s: 300, kind: 'high', lanes: [0, 1] },
    { s: 300, kind: 'wall', lanes: [2] },
    { s: 390, kind: 'ramp', lane: 0 },
    { s: 395, kind: 'low', lanes: [0] },
    { s: 410, kind: 'wall', lanes: [1] },
    { s: 430, kind: 'high', lanes: [0, 1, 2] },
    { s: 450, kind: 'low', lanes: [0, 1, 2] },
    { s: 470, kind: 'wall', lanes: [0, 1] },
    { s: 490, kind: 'wall', lanes: [1, 2] },
    { s: 540, kind: 'wall', lanes: [0, 2] },
    { s: 540, kind: 'high', lanes: [1] },
    { s: 560, kind: 'low', lanes: [0, 1, 2] },
    { s: 580, kind: 'wall', lanes: [1] },
  ],
});
