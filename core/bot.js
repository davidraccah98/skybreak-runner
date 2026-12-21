// Un rivale automatico per provare il gioco da soli. Con err = 0 e cards = false è la "corsa perfetta" dei test.
// Vede solo ciò che vedrebbe un giocatore: il proprio percorso, le trappole visibili, la posizione del rivale.

import { CARDS } from './cards.js';
import { rnd, speedOf, inTurnZone, isStunned, airborne, duelSlot } from './sim.js';
import { levelAt } from './track.js';

export function createBot({ seed = 1, err = 0, cards = true, pace = 1 } = {}) {
  return { rs: seed | 0, err, cards, pace, seen: new Map(), nextSwipeT: 0, nextCardT: 3 };
}

export function botActions(state, p, bot) {
  const out = [];
  const r = state.runners[p], rival = state.runners[1 - p];
  if (state.over || r.dead || r.finished !== null) return out;
  const { cfg, track } = state;
  const v = speedOf(state, r);
  const zone = inTurnZone(state, r);

  if (!isStunned(state, r)) {
    // palla di neve fissata sulla mia corsia: mi sposto (se me ne accorgo)
    let dodging = false;
    for (const k of state.strikes) {
      if (k.target !== p || k.lane === null || k.lane !== r.lane) continue;
      if (!bot.seen.has(`k${k.id}`)) bot.seen.set(`k${k.id}`, rnd(bot) < bot.err ? 'miss' : 'see');
      if (bot.seen.get(`k${k.id}`) !== 'see') continue;
      const to = [r.lane - 1, r.lane + 1].filter((l) => l >= 0 && l <= 2 && levelAt(track, l, r.s) <= r.y + cfg.climb);
      if (to.length) { out.push({ type: 'lane', dir: to[Math.floor(rnd(bot) * to.length)] - r.lane }); dodging = true; }
    }
    // Duello: un colpo in arrivo. Quelli da dietro si evitano cambiando corsia per tempo; il Placcatore, che viene
    // incontro e segue la corsia, solo scansandosi all'ultimo. Se lo Scudo è pronto, a volte usa quello.
    if (cfg.duel) for (const k of state.shots) {
      if (k.target !== p || k.passed) continue;
      if (!bot.seen.has(`s${k.id}`)) bot.seen.set(`s${k.id}`, rnd(bot) < bot.err ? 'miss' : rnd(bot) < 0.3 ? 'shield' : 'see');
      const how = bot.seen.get(`s${k.id}`), back = k.v < v, tHit = Math.abs(r.s - k.s) / Math.max(1, Math.abs(k.v - v));
      if (how === 'miss' || tHit > (back ? 0.3 : 0.6) || Math.round(k.x) !== r.lane || dodging) continue;
      const q0 = duelSlot(state, p, 0);
      if (how === 'shield' && q0.card.family === 'defense' && state.t >= q0.readyAt) { if (state.t >= r.shieldUntil) out.push({ type: 'card', slot: 0 }); continue; }
      const to = [r.lane - 1, r.lane + 1].filter((l) => l >= 0 && l <= 2 && levelAt(track, l, r.s) <= r.y + cfg.climb);
      if (to.length) { out.push({ type: 'lane', dir: to[Math.floor(rnd(bot) * to.length)] - r.lane }); dodging = true; }
    }
    const look = state.t < r.fogUntil ? Math.min(v * 1.8, 15) : v * 1.8; // nella nebbia vede poco anche lui
    if (zone && state.t >= bot.nextSwipeT && r.s >= track.turns[r.turnIdx].s - cfg.turn.zone + 2) {
      out.push({ type: 'lane', dir: track.turns[r.turnIdx].dir });
      bot.nextSwipeT = state.t + 0.12;
    }

    const hazards = [];
    for (const o of track.obstacles) if (o.s + o.len > r.s && o.s >= r.clearS && o.s - r.s < look) hazards.push(o);
    for (const tr of state.traps) if (tr.target === p && tr.s + tr.len > r.s && tr.s - r.s < look) hazards.push(tr);
    hazards.sort((a, b) => a.s - b.s);
    const first = hazards[0];
    // la prossima carta da raccogliere, se ho posto e la sua corsia si raggiunge da qui (Moris)
    let want = null;
    if (cfg.pickups && !zone && !dodging && r.hand.includes(null)) {
      want = track.pickups.find((q) => q.s > r.s + 1 && q.s - r.s < v * 1.5 && !r.got.includes(q.id)) ?? null;
      if (want && want.lane !== r.lane && levelAt(track, r.lane + Math.sign(want.lane - r.lane), r.s) > r.y + cfg.climb) want = null;
      if (want && !bot.seen.has(want.id)) bot.seen.set(want.id, rnd(bot) < bot.err * 0.5 ? 'miss' : 'see');
      if (want && bot.seen.get(want.id) !== 'see') want = null;
    }
    const toward = (lane) => { if (lane !== r.lane) out.push({ type: 'lane', dir: Math.sign(lane - r.lane) }); };
    if (first) {
      if (!bot.seen.has(first.id)) bot.seen.set(first.id, rnd(bot) < bot.err ? 'miss' : 'see');
      if (bot.seen.get(first.id) === 'see') {
        let mask = 0, lethal = false;
        for (const h of hazards) if (h.s <= first.s + 3) { mask |= h.mask; lethal ||= h.lethal; }
        let best = null;
        for (let lane = 0; lane < 3; lane++) for (let row = 0; row < 3; row++) {
          if (mask & (1 << (row * 3 + lane))) continue;
          if (zone && lane !== r.lane) continue;
          if (lane !== r.lane && levelAt(track, lane, r.s) > r.y + cfg.climb) continue; // corsia più alta: da qui non si prende
          const cost = Math.abs(lane - r.lane) + (row === 1 ? 0 : 0.6) - (want && want.lane === lane && want.s < first.s + first.len ? 1.5 : 0);
          if (!best || cost < best.cost) best = { lane, row, cost };
        }
        const dist = first.s - r.s, air = airborne(state, r);
        if (!best) {
          const slot = r.hand.findIndex((c) => c?.card === 'scudo');
          if (slot >= 0 && (cfg.pickups || r.mana >= CARDS.scudo.cost) && state.t >= r.shieldUntil && dist < v * 1.2) out.push({ type: 'card', slot });
        } else {
          // se la carta viene abbastanza prima dell'ostacolo, prima la prendo e poi mi sposto
          const detour = want && want.lane !== best.lane && first.s - want.s > v * 0.5;
          if (detour) toward(want.lane);
          else if (best.lane !== r.lane && !dodging) out.push({ type: 'lane', dir: Math.sign(best.lane - r.lane) });
          if (best.row === 0 && !air && dist <= v * 0.15 + 0.3) out.push({ type: 'jump' });
          if (best.row === 2 && dist <= v * 0.12 + 0.3) {
            if (air) { if (!r.fastFall) out.push({ type: 'slide' }); }
            else if (r.slideT < 0.3) out.push({ type: 'slide' });
          }
        }
      }
    } else if (want) toward(want.lane); // strada libera: va a prenderla
    else if (cfg.duel && bot.cards && !zone && !dodging) {
      // strada libera e un attacco pronto: si mette nella corsia da cui il colpo arriva al rivale
      const q = duelSlot(state, p, 1), c = q.card, gap = rival.s - r.s, rl = Math.round(rival.x);
      if (c.family === 'shot' && !c.back && state.t >= q.readyAt && gap > 2 && gap < 30) {
        const goal = c.aim === 'lane' ? rl : c.aim === 'mirror' ? 2 - rl : rl === 1 ? (r.lane === 1 ? 0 : r.lane) : 1;
        if (goal !== r.lane && levelAt(track, r.lane + Math.sign(goal - r.lane), r.s) <= r.y + cfg.climb) toward(goal);
      }
    }
  }

  if (cfg.duel) {
    if (bot.cards && state.t >= bot.nextCardT) {
      bot.nextCardT = state.t + (0.4 + rnd(bot) * 1.2) / bot.pace;
      const q = duelSlot(state, p, 1), c = q.card, gap = rival.s - r.s, rl = Math.round(rival.x), ml = Math.round(r.x); // gap > 0: inseguo
      if (state.t >= q.readyAt && !rival.dead && rival.finished === null) {
        const reach = c.family === 'shot' && !c.back && gap > 1 && gap < c.rel * c.life * 0.8;
        const go = c.family === 'shot' ? (c.back ? gap < -6 && gap > -45
          : reach && (c.aim === 'lane' ? rl === ml : c.aim === 'mirror' ? rl === 2 - ml : rl !== ml && (ml !== 1 || rnd(bot) < 0.5)))
          : c.family === 'drop' ? gap < -4 && gap > -30 && rl === ml
          : gap < -3 && gap > -40;
        if (go) out.push({ type: 'card', slot: 1 });
      }
      const q0 = duelSlot(state, p, 0);
      if (q0.card.family === 'boost' && state.t >= q0.readyAt && rnd(bot) < 0.12) out.push({ type: 'card', slot: 0 });
    }
    return out;
  }

  if (bot.cards && state.t >= bot.nextCardT) {
    bot.nextCardT = state.t + (0.5 + rnd(bot) * 1.5) / bot.pace;
    const keep = rnd(bot) * 3; // un po' di Mana tenuto da parte
    const options = [];
    r.hand.forEach((c, slot) => {
      if (!c) return;
      const card = CARDS[c.card];
      if (card.family === 'defense' || (!cfg.pickups && r.mana < card.cost + keep)) return;
      if (card.family === 'trap' && rival.s + cfg.cruise * 2.5 * card.lead >= track.length) return;
      options.push({ slot, card });
    });
    if (options.length) {
      const { slot, card } = options[Math.floor(rnd(bot) * options.length)];
      out.push({ type: 'card', slot });
    }
  }
  return out;
}
