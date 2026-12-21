// La scena a sagome: tutto ciò che c'è in gara in un istante, come elenco di blocchi in metri (vedi shapes.ts).
// È quello che lo schermo deve mostrare e nient'altro: un motore grafico legge questo elenco a ogni fotogramma e
// mette un modello al posto di ogni blocco. `id` resta lo stesso finché l'oggetto esiste.
//   kind: 'runner' | 'obstacle' | 'trap' | 'shot' | 'cloud' | 'ramp' | 'zone' | 'gate' | 'finish'
//   sub:  di che tipo (low, high, wall, il nome della carta, fast/slow, ...)
//   box:  { x0, x1, y0, y1, s0, s1 }
//   solid: true se toccarlo ha un effetto deciso dalle sagome; false se è un'area o un segnale
// from, to: il tratto di pista da descrivere (metri). me: di chi è la visuale (trappole e nuvole si vedono solo
// da chi le subisce).
import { levelAt } from './track.js';
import { cellOf, groundOf, isStunned } from './sim.js';
import { runnerShape, obstacleShape, shotShape, laneX, roadHalf } from './shapes.js';

export function runnerPose(state, r) {
  const row = Math.floor(cellOf(state, r) / 3);
  return r.dead ? 'out' : isStunned(state, r) ? 'hit' : row === 2 ? 'slide' : r.y > groundOf(state, r) + 1e-6 || r.vy > 0 ? 'air' : 'run';
}

export function sceneOf(state, me = 0, from = -Infinity, to = Infinity) {
  const { cfg, track } = state, out = [], B = cfg.box;
  const seen = (s0, s1) => s1 >= from && s0 <= to;
  state.runners.forEach((r, p) => {
    const pose = runnerPose(state, r);
    out.push({ id: `runner-${p}`, kind: 'runner', sub: p === me ? 'me' : 'rival', pose, solid: true, shield: state.t < r.shieldUntil,
      box: runnerShape(cfg, r.x, r.y, r.s, pose === 'slide') });
  });
  track.obstacles.forEach((o, i) => { if (seen(o.s, o.s + o.len)) out.push({ id: `ob-${i}`, kind: 'obstacle', sub: o.kind, solid: true, box: obstacleShape(cfg, track, o) }); });
  for (const tr of state.traps) if (tr.target === me && seen(tr.s, tr.s + tr.len))
    out.push({ id: `trap-${tr.id}`, kind: 'trap', sub: tr.kind, card: tr.card, solid: state.t >= tr.activeAt, box: obstacleShape(cfg, track, tr, Math.round(state.runners[me].x)) });
  for (const k of state.shots ?? []) if (seen(k.s, k.s))
    out.push({ id: `shot-${k.id}`, kind: 'shot', sub: k.card, mine: k.owner === me, solid: !k.passed, box: shotShape(cfg, track, k) });
  for (const c of state.clouds ?? []) if (c.target === me && seen(c.s0, c.s1)) {
    const base = levelAt(track, null, c.s0);
    out.push({ id: `cloud-${c.id}`, kind: 'cloud', sub: c.card, solid: false, box: { x0: -roadHalf(cfg), x1: roadHalf(cfg), y0: base, y1: base + 3.4, s0: c.s0, s1: c.s1 } });
  }
  track.ramps.forEach((rp, i) => {
    if (!seen(rp.s, rp.s + rp.len)) return;
    const base = levelAt(track, rp.lane, rp.s), cx = laneX(cfg, rp.lane);
    out.push({ id: `ramp-${i}`, kind: 'ramp', sub: 'ramp', solid: false, box: { x0: cx - B.obHalf, x1: cx + B.obHalf, y0: base, y1: base + 1, s0: rp.s, s1: rp.s + rp.len } });
  });
  track.zones.forEach((z, i) => {
    if (!seen(z.s, z.s + z.len)) return;
    const base = levelAt(track, z.lane, z.s + 0.01), cx = laneX(cfg, z.lane);
    out.push({ id: `zone-${i}`, kind: 'zone', sub: z.mult > 1 ? 'fast' : 'slow', mult: z.mult, solid: false, box: { x0: cx - B.lane / 2, x1: cx + B.lane / 2, y0: base, y1: base, s0: z.s, s1: z.s + z.len } });
  });
  track.turns.forEach((t, i) => {
    if (!seen(t.s - cfg.turn.zone, t.s)) return;
    const base = levelAt(track, null, t.s - 0.01);
    out.push({ id: `gate-${i}`, kind: 'gate', sub: t.dir > 0 ? 'right' : 'left', solid: false, box: { x0: -roadHalf(cfg), x1: roadHalf(cfg), y0: base, y1: base + 2.6, s0: t.s - cfg.turn.zone, s1: t.s } });
  });
  if (seen(track.length, track.length + 2)) { const base = levelAt(track, null, track.length); out.push({ id: 'finish', kind: 'finish', sub: 'finish', solid: false, box: { x0: -roadHalf(cfg), x1: roadHalf(cfg), y0: base, y1: base, s0: track.length, s1: track.length + 2 } }); }
  return out;
}
