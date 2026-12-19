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
  const obstacles = [], ramps = [], turns = [], slopes = [];
  length *= scale;
  for (const raw of items) {
    const it = { ...raw, s: raw.s * scale };
    if (it.kind === 'turn') turns.push({ s: it.s, dir: it.dir });
    else if (it.kind === 'slope') slopes.push({ s: it.s, len: it.len * scale, grade: it.grade });
    else if (it.kind === 'ramp') ramps.push({ s: it.s, len: it.len ?? 6, lane: it.lane });
    else for (const lane of it.lanes) {
      obstacles.push({ id: `e${obstacles.length}`, s: it.s, len: it.len ?? (it.kind === 'wall' ? 6 : 1.5), kind: it.kind, lane, mask: KIND_MASK[it.kind](lane), lethal: false });
    }
  }
  obstacles.sort((a, b) => a.s - b.s);
  turns.sort((a, b) => a.s - b.s);
  slopes.sort((a, b) => a.s - b.s);
  const track = { id, name, length, obstacles, ramps, turns, slopes, heights: [0] };
  // Quota del terreno, un campione al metro (la pendenza è dolce: basta il metodo dei trapezi).
  for (let i = 1; i <= Math.ceil(length) + 1; i++) track.heights.push(track.heights[i - 1] + (gradeAt(track, i - 1) + gradeAt(track, i)) / 2);
  return track;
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

// Pista campione: 1200 m. Tre corsie, due rampe, tre strettoie, una salita e una discesa.
// Per ora è un rettilineo: le curve (doppio swipe) restano nelle regole ma non su questa pista.
export const SAMPLE_TRACK = buildTrack({
  id: 'campione-1',
  name: 'Pista campione',
  length: 600,
  scale: 2,
  items: [
    { s: 195, kind: 'slope', len: 55, grade: 0.12 }, // salita: dal metro 390 al 500, il dosso nasconde ciò che segue
    { s: 400, kind: 'slope', len: 60, grade: -0.12 }, // discesa: dal metro 800 al 920, non si vede finché non ci si affaccia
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
    { s: 355, kind: 'wall', lanes: [0, 2] }, // strettoia lunga
    { s: 363, kind: 'low', lanes: [1] },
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
