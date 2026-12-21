// Le sagome (hitbox) del Duello, in metri. È l'unico posto dove sono scritte: le usa la simulazione per decidere
// gli urti e le usa lo schermo per mostrarle. Chi fa la grafica mette i modelli dentro queste misure.
//
// Lo spazio è quello della pista: x = metri di lato dal centro della strada (corsie a −lane, 0, +lane);
// y = metri sopra il piano della strada (i gradini di corsia sono dentro y, le pendenze no);
// s = metri lungo la pista. Una sagoma è { x0, x1, y0, y1, s0, s1 }.
import { levelAt, OBSTACLE_SHAPES } from './track.js';

export const laneX = (cfg, lane) => (lane - 1) * cfg.box.lane;
export const roadHalf = (cfg) => cfg.box.lane * 1.5;

// Il corridore: x è la posizione vera fra le corsie (0..2, anche a metà di un cambio), y i piedi.
// In scivolata è alto box.slide, altrimenti box.stand: cambia nell'istante del comando, senza passaggi.
export function runnerShape(cfg, x, y, s, sliding) {
  const B = cfg.box, cx = laneX(cfg, x), half = cfg.body.len / 2;
  return { x0: cx - B.half, x1: cx + B.half, y0: y, y1: y + (sliding ? B.slide : B.stand), s0: s - half, s1: s + half };
}

// Un ostacolo della pista o lasciato da una carta. lane null = tutta la strada; allora il piano è quello della
// corsia `at` (quella di chi lo incontra).
export function obstacleShape(cfg, track, o, at = 1) {
  const B = cfg.box, sh = OBSTACLE_SHAPES[o.kind] ?? OBSTACLE_SHAPES.wall, whole = o.lane === null || o.lane === undefined;
  const base = levelAt(track, whole ? at : o.lane, o.s + 0.01), cx = whole ? 0 : laneX(cfg, o.lane), half = whole ? roadHalf(cfg) + B.half : B.obHalf;
  return { x0: cx - half, x1: cx + half, y0: base + sh.y0, y1: base + sh.y1, s0: o.s, s1: o.s + o.len };
}

// Due sagome si toccano, di lato e in altezza, se si sovrappongono per più della tolleranza. Lungo la pista decide
// la simulazione (il corridore attraversa l'ostacolo fra un passo e l'altro).
export const overlapXY = (a, b, tol) => Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) > tol && Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0) > tol;

// I colpi delle carte. Per le regole un colpo è un punto: prende se, quando raggiunge il bersaglio, questo è nella
// sua corsia (arrotondando). Qui c'è l'ingombro del modello: w largo, da y0 a y1 sopra il piano, len lungo.
export const SHOT_SHAPES = {
  palla: { w: 0.5, y0: 0.55, y1: 1.05, len: 0.5 },
  rampino: { w: 0.4, y0: 0.7, y1: 1.1, len: 1.2 },
  razzo: { w: 0.4, y0: 0.7, y1: 1.1, len: 1.4 },
  fantasma: { w: 0.6, y0: 0, y1: 1.8, len: 1 },
  placcatore: { w: 0.6, y0: 0, y1: 1.8, len: 1 },
};
export function shotShape(cfg, track, k) {
  const sh = SHOT_SHAPES[k.card] ?? SHOT_SHAPES.palla, cx = laneX(cfg, k.x), base = levelAt(track, Math.round(k.x), k.s);
  return { x0: cx - sh.w / 2, x1: cx + sh.w / 2, y0: base + sh.y0, y1: base + sh.y1, s0: k.s - sh.len / 2, s1: k.s + sh.len / 2 };
}
