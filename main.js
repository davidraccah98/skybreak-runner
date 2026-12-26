// Il prototipo giocabile del Runner: schermate, comandi touch e disegno. Le regole stanno in /core (packages/runner).
import {
  CARDS, CARD_IDS, DEFAULT_DECK, DUEL_CARDS, DUEL_DECK, DUEL_IDS, DUEL_GROUPS, validDuelDeck, duelSlot, sceneOf, DEFAULT_CONFIG, MODES, modeOf, createMatch, step, act, drainEvents, speedOf, streakOf, heightAt, gradeAt, levelAt, fallAt, zoneAt, latAt, headAt, cardMask, groundOf, airborne, cellOf, inTurnZone, isStunned,
  createBot, botActions, exportMatch,
  createSession, sessionAdvance, sessionLocal, sessionConfirm, sessionDrop, sessionEvents, sessionView, matchOutcome,
} from './core/index.js';
import { FIGURES, setFigureBase, loadFigure, figureReady, figureClips, drawFigure } from './figure.js';
setFigureBase('./models/');
import * as world from './world.js';
world.setWorldBase('./modelli/', './cielo.png');

const $ = (id) => document.getElementById(id);
const app = $('app'), road = $('road'), mainCtx = road.getContext('2d'), rv = $('rival'), rctx = rv.getContext('2d');
let ctx = mainCtx; // la tela su cui si sta disegnando: la mia visuale o, in piccolo, quella del rivale
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// ───────── Opzioni di prova ─────────
const OPTIONS = [
  { key: 'layout', label: 'Disposizione carte', values: [['basso', 'Basso'], ['arco', 'Arco'], ['misto', 'Misto']] },
  { key: 'mirror', label: 'Speculare (mancini)', values: [[false, 'No'], [true, 'Sì']] },
  { key: 'tempo', label: 'Ritmo del gioco', values: [[1, '×1'], [1.25, '×1,25'], [1.5, '×1,5']] },
  { key: 'regen', label: 'Mana al secondo', values: [[1, '1'], [1.5, '1,5'], [2, '2']] },
  { key: 'view', label: 'Vista (Duello)', values: [['mercato', 'Mercato 3D'], ['sagome', 'Sagome']] },
  { key: 'bot', label: 'Rivale', values: [['facile', 'Facile'], ['medio', 'Medio'], ['difficile', 'Difficile']] },
];
const BOTS = { facile: { err: 0.3, pace: 0.6 }, medio: { err: 0.12, pace: 1 }, difficile: { err: 0.03, pace: 1.5 } };
const opts = { mode: 'duello', layout: 'basso', mirror: false, regen: 1.5, bot: 'medio', tempo: 1, view: 'mercato', hero: 'nilo' };
try { Object.assign(opts, JSON.parse(localStorage.getItem('runner-opts') ?? '{}')); } catch {}
// una volta sola: chi aveva già aperto il gioco parte comunque dalla versione Moris, che è quella in prova
try { if (!localStorage.getItem('runner-duello-first')) { opts.mode = 'duello'; localStorage.setItem('runner-duello-first', '1'); localStorage.setItem('runner-opts', JSON.stringify(opts)); } } catch {}

// una volta sola: chi giocava a sagome parte dalla gara in 3D (le sagome restano fra le opzioni)
try { if (!localStorage.getItem('runner-mercato-first')) { opts.view = 'mercato'; localStorage.setItem('runner-mercato-first', '1'); localStorage.setItem('runner-opts', JSON.stringify(opts)); } } catch {}

let deck = [...DEFAULT_DECK];
try { const d = JSON.parse(localStorage.getItem('runner-deck') ?? 'null'); if (Array.isArray(d) && d.length === 6 && d.every((c) => CARDS[c])) deck = d; } catch {}
// il mazzo del Duello: due carte per gruppo, nell'ordine in cui le ho scelte (la prima è quella che il bottone mostra all'inizio)
let duelDeck = [...DUEL_DECK];
try { const d = JSON.parse(localStorage.getItem('runner-duel-deck') ?? 'null'); if (Array.isArray(d) && validDuelDeck(d)) duelDeck = d; } catch {}
function randomDuelDeck() {
  return DUEL_GROUPS.flatMap((g) => { const ids = DUEL_IDS.filter((id) => DUEL_CARDS[id].group === g); for (let i = ids.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [ids[i], ids[j]] = [ids[j], ids[i]]; } return ids.slice(0, 2); });
}
let rivalDeck = [];
let match = null, bot = null, phase = 'deck', ui = null, acc = 0, last = 0, endTimer = 0;
let gm = MODES.classica; // la versione della partita in corso: contro l'automatico la scelgo io, in rete chi crea la stanza
const picking = () => !!gm.config.pickups; // versione Moris: carte raccolte sul percorso, niente mazzo né riquadro del rivale
const duel = () => !!gm.config.duel; // versione Duello: due bottoni, sei carte in tre gruppi, ricarica
const boxes = () => duel() && opts.view === 'sagome'; // vista a sagome: ogni cosa è il blocco in metri che le regole usano
const three = () => duel() && opts.view === 'mercato' && world.state === 'ready'; // la gara in 3D (world.js); finché carica, o se il telefono non ce la fa, il disegno semplice
const solo = () => picking() || duel(); // una visuale sola, con la camera vera e il rivale sulla strada
const fixedDeck = () => opts.mode === 'moris' || opts.mode === 'duello'; // versioni in cui il mazzo non si sceglie (per ora)
let ME = 0, RV = 1; // chi sono io nella partita: contro l'automatico sempre 0, in rete lo dice il server
const fx = { flash: 0, flashColor: '#f43f5e', toastT: 0, bolts: [] }; // bolts: i fulmini da mostrare per un istante

// ───────── Schermata del mazzo ─────────
// Mazzo del rivale: sei carte tutte diverse, quasi tutte di quelle che hanno effetto su di te, in ordine a caso.
// Quattro o cinque attacchi scelti a caso fra i sei, il resto fra Buff, Scatto e Scudo: ogni partita cambia.
function randomDeck() {
  const mix = (a) => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const attacks = mix(CARD_IDS.filter((id) => !['boost', 'defense', 'dash'].includes(CARDS[id].family)));
  const others = mix(CARD_IDS.filter((id) => ['boost', 'defense', 'dash'].includes(CARDS[id].family)));
  const n = Math.random() < 0.5 ? 5 : 4;
  return mix([...attacks.slice(0, n), ...others.slice(0, 6 - n)]);
}
function drawDeckScreen() {
  const n = (id) => deck.filter((c) => c === id).length;
  $('deck-count').textContent = `${deck.length}/6`;
  $('deck-list').innerHTML = CARD_IDS.map((id) => {
    const c = CARDS[id];
    return `<div class="row"><span class="c">${c.cost}</span><span class="t">${c.name}<small>${c.text}</small></span>
      <button data-card="${id}" data-d="-1">−</button><span class="n">${n(id)}</span><button data-card="${id}" data-d="1">+</button></div>`;
  }).join('');
  const counts = {};
  for (const c of rivalDeck) counts[c] = (counts[c] ?? 0) + 1;
  $('rival-deck').innerHTML = Object.entries(counts).map(([id, k]) => `<span>${CARDS[id].name}${k > 1 ? ` ×${k}` : ''}</span>`).join('');
  $('mode-pick').innerHTML = [['duello', 'Duello'], ['moris', 'Moris'], ['classica', 'Classica']].map(([v, l]) => `<button data-mode="${v}" class="${opts.mode === v ? 'on' : ''}">${l}</button>`).join('');
  $('options').innerHTML = OPTIONS.filter((o) => !fixedDeck() || !['layout', 'regen'].includes(o.key)).map((o) => `<div class="opt"><span>${o.label}</span><span class="seg">${o.values.map(([v, l], i) =>
    `<button data-opt="${o.key}" data-i="${i}" class="${opts[o.key] === v ? 'on' : ''}">${l}</button>`).join('')}</span></div>`).join('');
  $('deck-part').hidden = fixedDeck(); $('moris-note').hidden = opts.mode !== 'moris'; $('duel-note').hidden = opts.mode !== 'duello';
  if (opts.mode === 'duello') $('duel-cards').innerHTML = DUEL_GROUPS.map((g, gi) => {
    const ids = DUEL_IDS.filter((id) => DUEL_CARDS[id].group === g), mine = duelDeck.slice(gi * 2, gi * 2 + 2);
    return `<h3>${['Sempre', 'Quando insegui', 'Quando sei in testa'][gi]} <small>${ids.length > 2 ? 'scegline due' : 'sono queste due'}</small></h3>` + ids.map((id) =>
      `<div class="row${mine.includes(id) ? ' in' : ''}"><span class="c">${GLYPH[id]}</span><span class="t">${DUEL_CARDS[id].name} <em>ricarica ${DUEL_CARDS[id].cooldown} s</em><small>${DUEL_CARDS[id].text}</small></span>${ids.length > 2 ? `<button data-duel="${id}" class="${mine.includes(id) ? 'on' : ''}">${mine.includes(id) ? '✓' : '+'}</button>` : ''}</div>`).join('');
  }).join('');
  $('go').disabled = !fixedDeck() && deck.length !== 6;
}
$('screen-deck').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.card) {
    if (b.dataset.d === '1' && deck.length < 6) deck.push(b.dataset.card);
    if (b.dataset.d === '-1' && deck.includes(b.dataset.card)) deck.splice(deck.indexOf(b.dataset.card), 1);
    localStorage.setItem('runner-deck', JSON.stringify(deck));
  } else if (b.dataset.duel) { // una carta nuova prende il posto della più vecchia delle due del suo gruppo
    const id = b.dataset.duel, gi = DUEL_GROUPS.indexOf(DUEL_CARDS[id].group), mine = duelDeck.slice(gi * 2, gi * 2 + 2);
    if (mine.includes(id)) return;
    duelDeck.splice(gi * 2, 2, mine[1], id);
    localStorage.setItem('runner-duel-deck', JSON.stringify(duelDeck));
  } else if (b.dataset.mode) {
    opts.mode = b.dataset.mode;
    localStorage.setItem('runner-opts', JSON.stringify(opts));
  } else if (b.dataset.opt) {
    const o = OPTIONS.find((x) => x.key === b.dataset.opt);
    opts[o.key] = o.values[+b.dataset.i][0];
    localStorage.setItem('runner-opts', JSON.stringify(opts));
    loadWorld();
  } else return;
  drawDeckScreen();
});
$('go').addEventListener('click', () => start());
$('again').addEventListener('click', () => start());
$('back').addEventListener('click', () => { netLeave(); rivalDeck = randomDeck(); show('deck'); drawDeckScreen(); });

const HERO_NAME = { nilo: 'Nilo', riva: 'Riva', zeno: 'Zeno' };
function drawHeroes() { $('heroes').innerHTML = Object.keys(HERO_NAME).map((h) => `<button data-hero="${h}" class="${opts.hero === h ? 'on' : ''}">${HERO_NAME[h]}</button>`).join(''); }
$('heroes').addEventListener('click', (e) => {
  const h = e.target.closest('[data-hero]')?.dataset.hero; if (!h) return;
  opts.hero = h; localStorage.setItem('runner-opts', JSON.stringify(opts)); drawHeroes(); drawDeckScreen(); loadWorld();
});
function show(p) {
  phase = p;
  $('screen-deck').hidden = p !== 'deck';
  $('screen-end').hidden = p !== 'end';
  $('hud').hidden = p === 'deck' || p === 'end';
  $('count').hidden = p !== 'count';
  if (p === 'deck') drawHeroes();
}

// ───────── Log delle partite ─────────
let lastRecord = null;
function savedRecords() { try { return JSON.parse(localStorage.getItem('runner-log') ?? '[]'); } catch { return []; } }
async function copyText(text, button) {
  let ok = false;
  try { await navigator.clipboard.writeText(text); ok = true; } catch {
    const ta = document.createElement('textarea'); ta.value = text; document.body.append(ta); ta.select();
    try { ok = document.execCommand('copy'); } catch {} ta.remove();
  }
  button.textContent = ok ? 'Copiato ✓ incollalo in chat' : 'Copia non riuscita';
}
$('copy-one').addEventListener('click', (e) => lastRecord && copyText(JSON.stringify(lastRecord), e.currentTarget));
$('copy-all').addEventListener('click', (e) => copyText(JSON.stringify(savedRecords()), e.currentTarget));

// ───────── Partita in rete ─────────
// In rete viaggiano solo i comandi. Il server (apps/runner/src/rooms.ts) li ordina e dà l'esito ufficiale.
const params = new URLSearchParams(location.search);
// Il server pubblico delle stanze, per il sito di prova (che è fatto solo di pagine).
const PUBLIC_SERVER = 'wss://static.161.107.225.46.clients.your-server.de/runner/ws';
const NET_URL = (() => {
  const given = params.get('server');
  if (given && /^wss?:\/\//.test(given)) return given;
  if (location.hostname.endsWith('github.io')) return PUBLIC_SERVER;
  return `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`;
})();
const LAG = clamp(Number(params.get('lag')) || 0, 0, 2000); // ritardo finto in ms (andata più ritorno), per provare una rete cattiva
const net = { ws: null, room: '', on: false, ses: null, startAt: 0, offset: 0, rtt: 0, samples: [], delay: 8, result: null, left: false, overAt: 0, timer: 0 };
const serverNow = () => performance.now() + net.offset;
const netStatus = (text) => { $('net-status').textContent = text; };
// il ritardo finto: ogni messaggio aspetta metà del ritardo (più o meno il 20%), senza sorpassare quello prima
const lanes = { up: [], down: [] };
function later(dir, fn) {
  if (!LAG) return fn();
  const q = lanes[dir], at = Math.max(q.length ? q[q.length - 1].at : 0, performance.now() + (LAG / 2) * (0.8 + 0.4 * Math.random()));
  q.push({ at, fn });
  setTimeout(() => { while (q.length && q[0].at <= performance.now() + 2) q.shift().fn(); }, at - performance.now() + 1);
}
function netSend(m) { const ws = net.ws; if (ws) later('up', () => ws.readyState === 1 && ws.send(JSON.stringify(m))); }
function netOpen(then) {
  if (net.ws && net.ws.readyState === 1) return then();
  if (!NET_URL) return netStatus('La partita in rete ha bisogno di un server, e questo sito è fatto solo di pagine.');
  netStatus('Mi collego…');
  const ws = new WebSocket(NET_URL);
  net.ws = ws; net.samples = [];
  ws.onopen = () => {
    const ping = () => netSend({ t: 'ping', c: performance.now() });
    for (let i = 0; i < 5; i++) setTimeout(ping, i * 120);
    clearInterval(net.timer); net.timer = setInterval(ping, 1000);
    then();
  };
  ws.onmessage = (e) => later('down', () => { let m = null; try { m = JSON.parse(e.data); } catch {} if (m) netMessage(m); });
  ws.onclose = () => {
    clearInterval(net.timer);
    if (net.ws !== ws) return;
    net.ws = null; net.room = '';
    netStatus('Collegamento chiuso.');
    if (net.on && phase !== 'end' && phase !== 'deck') { net.left = true; toast('Collegamento perso', '#fb7185', 2000); }
  };
  ws.onerror = () => netStatus('Server non raggiungibile.');
}
function netMessage(m) {
  if (m.t === 'pong') { // l'orologio del server: tengo la misura con il ritardo più breve fra le ultime
    const rtt = performance.now() - m.c;
    net.samples.push({ rtt, offset: m.now + rtt / 2 - performance.now() });
    if (net.samples.length > 12) net.samples.shift();
    const sorted = [...net.samples].sort((a, b) => a.rtt - b.rtt);
    net.offset = sorted[0].offset; net.rtt = sorted[Math.floor(sorted.length / 2)].rtt;
  } else if (m.t === 'room') { net.room = m.code; netStatus(`Stanza ${m.code}: dai questo codice all'altro giocatore. Aspetto che entri…`); }
  else if (m.t === 'error') netStatus(m.msg);
  else if (m.t === 'start') netStart(m);
  else if (m.t === 'in' && net.on) sessionConfirm(net.ses, m);
  else if (m.t === 'drop' && net.on) sessionDrop(net.ses, m.seq);
  else if (m.t === 'result') net.result = m.outcome;
  else if (m.t === 'left') { net.left = true; if (phase === 'end') $('again').disabled = true; else toast('Il rivale si è scollegato', '#fbbf24', 2000); }
  else if (m.t === 'again' && phase === 'end') $('again').textContent = 'Il rivale vuole la rivincita: accetta';
}
function netStart(m) {
  ME = m.you; RV = 1 - ME;
  rivalDeck = m.decks[RV];
  net.on = true; net.room = net.room || '?'; net.result = null; net.left = false; net.overAt = 0; net.startAt = m.startAt;
  if (!net.samples.length) net.offset = m.now - performance.now(); // prima stima, se le misure non sono ancora arrivate
  gm = modeOf(m.mode);
  net.ses = createSession({ track: gm.track, config: gm.config, decks: m.decks, seed: m.seed, me: ME });
  match = net.ses.state; bot = null;
  begin();
}
function netAgain() { netSend({ t: 'again' }); $('again').textContent = 'Aspetto il rivale…'; $('again').disabled = true; }
function netLeave() { if (net.room) netSend({ t: 'leave' }); net.room = ''; net.on = false; ME = 0; RV = 1; netStatus(''); }
// nella versione Moris il mazzo non conta: se ne manda uno qualsiasi
const netDeck = () => (opts.mode === 'duello' ? duelDeck : deck.length === 6 ? deck : DEFAULT_DECK);
$('net-create').addEventListener('click', () => (fixedDeck() || deck.length === 6) && netOpen(() => netSend({ t: 'create', mode: opts.mode, deck: netDeck(), version: DEFAULT_CONFIG.version })));
$('net-join').addEventListener('click', () => {
  const code = $('net-code').value.trim().toUpperCase();
  if (code.length !== 4) return netStatus('Il codice ha quattro lettere.');
  netOpen(() => { net.room = code; netSend({ t: 'join', code, deck: netDeck(), version: DEFAULT_CONFIG.version }); });
});

// ───────── Avvio e fine gara ─────────
function start() {
  if (net.room) return netAgain();
  const seed = Math.floor(Math.random() * 1e6) + 1;
  ME = 0; RV = 1; net.on = false;
  gm = modeOf(opts.mode);
  for (const a of moves) a.clip = '';
  match = createMatch({ track: gm.track, decks: [netDeck(), gm.config.duel ? (rivalDeck = randomDuelDeck()) : rivalDeck], seed, config: { ...gm.config, manaRegen: opts.regen } });
  bot = createBot({ seed: seed + 9, ...BOTS[opts.bot] });
  begin();
  let n = 3;
  $('count').textContent = n;
  const tick = () => {
    n--;
    if (n > 0) { $('count').textContent = n; setTimeout(tick, 650); }
    else { show('race'); toast('Via!', '#5eead4'); }
  };
  setTimeout(tick, 650);
  startsAt = nowS() + 1.95;
}
let startsAt = 0; // l'istante del via, contro l'automatico (in rete lo dice il server)
// la parte comune a ogni partita, contro l'automatico o in rete
function begin() {
  ui = { swipes: 0, plays: 0, refused: 0, rivalNote: '', rivalNoteT: 0 };
  acc = 0; fx.flash = 0; fx.bolts = [];
  resize(); // la visuale dipende dalla versione
  for (const v of VIEWS) { Object.assign(v.cam, newCam()); Object.assign(v.pose, newPose()); v.rot = 0; }
  app.className = `layout-${opts.layout}${opts.mirror ? ' mirror' : ''} mode-${gm.id}`;
  // Moris: una sola icona fissa in basso, quella della carta che il doppio tocco userebbe
  // Duello: due bottoni rotondi sull'arco nell'angolo in basso a sinistra (0 = fisso, 1 = dipende dalla posizione)
  $('hand').innerHTML = duel() ? [0, 1].map((s) => `<button class="card ab" data-slot="${s}"></button>`).join('') : picking() ? '<button class="card item empty" data-slot="0"></button>' : match.runners[ME].hand.map((_, s) => `<button class="card" data-slot="${s}"></button>`).join('');
  handShown = [null, null, null];
  $('rival-label').textContent = net.on ? 'RIVALE · IN RETE' : 'RIVALE';
  show('count');
}

function finish() {
  const me = match.runners[ME], rival = match.runners[RV], w = match.winner;
  const f = (r) => (r.dead ? 'eliminato' : r.finished !== null ? `${r.finished.toFixed(2)} s` : `${Math.floor(r.s)} m`);
  $('end-title').innerHTML = w === ME ? 'Hai <span>vinto</span>' : w === RV ? 'Hai perso' : 'Parità';
  $('end-sub').textContent = me.dead ? 'Eliminato da una carta letale.' : rival.dead ? 'Rivale eliminato da una carta letale.' : 'Primo al traguardo.';
  const lost = (r) => Math.round(r.stats.mHit + r.stats.mStreak);
  const rows = [
    ['Tu', f(me)], ['Rivale', f(rival)],
    ['Urti (tu · rivale)', `${me.stats.hits} · ${rival.stats.hits}`],
    ['Metri persi negli urti', `${lost(me)} · ${lost(rival)}`],
    ['— di cui slancio azzerato', `${Math.round(me.stats.mStreak)} · ${Math.round(rival.stats.mStreak)}`],
    ['Metri guadagnati con il Buff', `${Math.round(me.stats.mBoost)} · ${Math.round(rival.stats.mBoost)}`],
    ['Carte giocate (tu · rivale)', `${me.stats.cardsPlayed} · ${rival.stats.cardsPlayed}`],
    ...(duel() ? [['Colpi presi (tu · rivale)', `${me.stats.struck} · ${rival.stats.struck}`], ['Sfiori (tu · rivale)', `${me.stats.grazes} · ${rival.stats.grazes}`], ['Urti fra voi due', me.stats.bumps], ['Scudi usati (tu · rivale)', `${me.stats.shieldsUsed} · ${rival.stats.shieldsUsed}`], ['Mazzo rivale', rival.deck.map((c) => DUEL_CARDS[c].name).join(', '), 'small']]
      : picking() ? [['Carte raccolte (tu · rivale)', `${me.got.length} · ${rival.got.length} su ${match.track.pickups.length}`]]
      : [['Mana speso (tu · rivale)', `${me.stats.manaSpent} · ${rival.stats.manaSpent}`], ['Mazzo rivale', rivalDeck.map((c) => CARDS[c].name).join(', '), 'small']]),
    ['Versione del gioco', gm.name],
    ['Carte rifiutate', ui.refused],
    ['Swipe di corsa', ui.swipes],
    ['Seme · versione', `${match.seed} · ${match.cfg.version}`],
  ];
  // il log della partita resta sul telefono (le ultime 30) e si può copiare per rileggerlo
  if (net.on) {
    const same = net.result ? JSON.stringify(matchOutcome(match)) === JSON.stringify(net.result) : null;
    rows.push(['Esito del server', same === null ? 'non arrivato' : same ? 'confermato' : 'diverso: vale il suo', same ? '' : 'bad'],
      ['Ritardo di rete (andata e ritorno)', `${Math.round(net.rtt)} ms`],
      ['Correzioni (numero · massima)', `${net.ses.rollbacks} · ${Math.round(net.ses.maxBack / 0.06)} ms`]);
    if (net.left) rows.push(['Rivale', 'si è scollegato']);
  }
  $('again').textContent = 'Rivincita'; $('again').disabled = net.on && net.left;
  const decks = ME === 0 ? [netDeck(), rivalDeck] : [rivalDeck, netDeck()];
  lastRecord = exportMatch(match, { config: net.on ? gm.config : { ...gm.config, manaRegen: opts.regen }, decks, note: { mode: gm.id, net: net.on ? { me: ME, rtt: Math.round(net.rtt), rollbacks: net.ses.rollbacks, maxBack: net.ses.maxBack, lag: LAG } : undefined, when: new Date().toISOString(), bot: opts.bot, tempo: opts.tempo, layout: opts.layout, swipes: ui.swipes, refused: ui.refused } });
  const all = savedRecords(); all.push(lastRecord);
  try { localStorage.setItem('runner-log', JSON.stringify(all.slice(-30))); } catch {}
  $('copy-one').textContent = 'Copia il log di questa partita';
  $('end-stats').innerHTML = rows.map(([k, v, cls = '']) => `<div class="row"><span class="t">${k}</span><b class="${cls}">${v}</b></div>`).join('');
  show('end');
}

// ───────── Comandi di corsa: la zona in cui nasce il contatto decide la funzione ─────────
const touches = new Map();
// un mio comando: contro l'automatico vale e basta; in rete vale subito qui e parte verso il server
function command(a) {
  if (!net.on) return act(match, ME, a);
  const { res, msg } = sessionLocal(net.ses, a);
  netSend({ t: 'in', ...msg });
  return res;
}
function runAction(a) { if (phase !== 'race') return; ui.swipes++; command(a); }
road.addEventListener('pointerdown', (e) => { try { road.setPointerCapture(e.pointerId); } catch {} touches.set(e.pointerId, { x: e.clientX, y: e.clientY, fired: false }); });
road.addEventListener('pointermove', (e) => {
  const t = touches.get(e.pointerId);
  if (!t || t.fired) return;
  const dx = e.clientX - t.x, dy = e.clientY - t.y, th = Math.max(10, app.clientWidth * 0.03);
  if (Math.max(Math.abs(dx), Math.abs(dy)) < th) return;
  t.fired = true;
  if (Math.abs(dx) > Math.abs(dy)) runAction({ type: 'lane', dir: dx > 0 ? 1 : -1 });
  else runAction({ type: dy < 0 ? 'jump' : 'slide' });
});
// Versione Moris: un tocco senza trascinare usa la carta raccolta (non c'è nessun bottone sullo schermo)
road.addEventListener('pointerup', (e) => { const t = touches.get(e.pointerId); if (t && !t.fired && picking()) doubleTap(); });
for (const ev of ['pointerup', 'pointercancel']) road.addEventListener(ev, (e) => touches.delete(e.pointerId));

// ───────── Carte: un tocco. Le trappole a corsia cadono nella corsia in cui ti trovi ─────────
const nowS = () => performance.now() / 1000;
// Moris: un doppio tocco in un punto qualsiasi dello schermo usa una carta sola, l'ultima raccolta
let lastTap = -1;
function doubleTap() {
  if (phase !== 'race') return;
  const t = nowS();
  if (t - lastTap < 0.4) { lastTap = -1; useLatest(); } else lastTap = t;
}
function useLatest() { const slot = match.runners[ME].hand.findLastIndex((c) => c); if (slot >= 0) playSlot(slot); }
function playSlot(slot) {
  if (phase !== 'race') return;
  const out = command({ type: 'card', slot });
  if (out.ok) ui.plays++;
  else { ui.refused++; toast(out.reason, '#fbbf24'); }
}
$('hand').addEventListener('pointerdown', (e) => {
  const el = e.target.closest('.card');
  if (!el) return;
  e.preventDefault();
  if (picking()) return doubleTap();
  playSlot(+el.dataset.slot);
});

addEventListener('keydown', (e) => {
  const k = e.key.toLowerCase();
  if (k === 'arrowleft' || k === 'a') runAction({ type: 'lane', dir: -1 });
  else if (k === 'arrowright' || k === 'd') runAction({ type: 'lane', dir: 1 });
  else if (k === 'arrowup' || k === 'w' || k === ' ') runAction({ type: 'jump' });
  else if (k === 'arrowdown' || k === 's') runAction({ type: 'slide' });
  else if (picking() && (k === 'enter' || k === '1')) { if (phase === 'race') useLatest(); } // sulla tastiera basta un tasto
  else if ('123'.includes(k) && k.length === 1) playSlot(+k - 1);
  else return;
  e.preventDefault();
});
addEventListener('contextmenu', (e) => e.preventDefault());

// ───────── Mano e HUD ─────────
let handShown = [null, null, null];
const GLYPH = { buff: '⚡', scudo: '🛡', scatto: '⏩', nebbia: '🌫', palla: '❄', placcatore: '🏃', zap: '🌩', barriera: '🚧', portale: '🚪', rampino: '🪝', razzo: '🚀', fantasma: '👻' };
// L'icona di una carta a corsia mostra dal vivo dove cadrebbe: la colonna accesa è la corsia in cui sei.
const ICON = { // le icone delle carte del Duello, disegnate: le faccine cambiano da un telefono all'altro
  scudo: '<path d="M24 5 41 11v13c0 10-7 16-17 20C14 40 7 34 7 24V11z"/><path class="h" d="M24 11v26c-7-3-11-7-11-13V15z"/>',
  scatto: '<path d="M27 4 9 27h12l-4 17 22-25H26z"/>',
  palla: '<circle cx="29" cy="20" r="13"/><path class="h" d="M22 17a8 8 0 0 1 8-7l1 4a5 5 0 0 0-5 5z"/><path class="l" d="M15 29 5 39M21 35l-7 7M11 23l-6 6"/>',
  rampino: '<path d="M20 14h8v16a5 5 0 0 0 9 2l-4-3 11-5-1 12-3-2c-4 7-10 10-16 10S12 41 8 34l-3 2-1-12 11 5-4 3a5 5 0 0 0 9-2z"/><circle cx="24" cy="9" r="5.500"/>',
  razzo: '<path d="M41 6c-13 0-20 6-26 16l10 10c10-6 16-13 16-26z"/><path d="M15 21 5 25l7 4zM27 33l-4 10-4-7z"/><circle class="h" cx="30" cy="17" r="4"/><path class="l" d="M12 36 6 42"/>',
  fantasma: '<path d="M8 43V21a16 16 0 0 1 32 0v22l-6-5-5 5-5-5-5 5-5-5z"/><circle class="k" cx="18" cy="21" r="3.4"/><circle class="k" cx="30" cy="21" r="3.4"/>',
  placcatore: '<circle cx="31" cy="9" r="5.5"/><path d="M12 18 27 15l7 5-5 9 7 5-3 10-5-1 1-7-9-6-6 8-11 3-1-5 8-3 6-12-5 1-3 5-4-3z"/>',
  barriera: '<path d="M4 13h40v13H4z"/><path class="k" d="m10 26 8-13h7l-8 13zM26 26l8-13h7l-8 13z"/><path d="M9 26h5v16H9zM34 26h5v16h-5z"/>',
  nebbia: '<path d="M13 28a8 8 0 0 1 1-16 11 11 0 0 1 20-1 8.500 8.500 0 0 1 2 17z"/><path class="l" d="M8 34h27M14 41h27"/>',
};
const iconOf = (id) => (ICON[id] ? `<svg viewBox="0 0 48 48">${ICON[id]}</svg>` : GLYPH[id]);
function cardHTML(card, lane) {
  const on = (i) => card.rows?.includes(Math.floor(i / 3)) && (card.shape === 'wide' || i % 3 === lane);
  const body = !card.rows ? `<span class="glyph">${GLYPH[card.id] ?? '★'}</span>`
    : `<span class="icon">${[...Array(9)].map((_, i) => `<i class="${on(i) ? 'on' : ''}"></i>`).join('')}</span>`;
  const aim = card.shape === 'lane' ? 'tua corsia' : card.shape === 'wide' ? '3 corsie' : '';
  return `<span class="cost">${card.cost}</span>${body}<span class="name">${card.name}<small>${aim}</small></span>`;
}
// Che cosa farebbe questa trappola se la giocassi adesso. Guarda gli ostacoli che il rivale troverà attorno al punto
// di caduta: 'chiude' = non resta nessun passaggio (solo lo Scudo lo salva); 'stringe' = gli toglie una corsia libera;
// 'in corsia' = cade da sola nella corsia in cui sta correndo.
function trapTip(card, lane) {
  const cfg = match.cfg, rival = match.runners[RV], S = rival.s + cfg.cruise * streakOf(match, rival) * card.lead, len = card.len ?? cfg.trapLen;
  if (S >= match.track.length) return '';
  let env = 0;
  for (const o of match.track.obstacles) if (o.s < S + len + 8 && o.s + o.len > S - 8) env |= o.mask;
  for (const tr of match.traps) if (tr.target === RV && tr.s < S + len + 8 && tr.s + tr.len > S - 8) env |= tr.mask;
  const tm = cardMask(card, lane), after = env | tm;
  const freeLanes = (mask) => [0, 1, 2].filter((l) => ((mask >> l) & 0b1001001) !== 0b1001001).length;
  if (after === 511) return 'chiude';
  if (env && freeLanes(after) < freeLanes(env)) return 'stringe';
  return '';
}
function updateHud(now) {
  const me = match.runners[ME], rival = match.runners[RV], L = match.track.length, lane = Math.round(me.x);
  document.querySelectorAll('#hand .card').forEach((el, slot) => {
    const copy = me.hand[slot];
    if (duel()) { // la carta che il bottone mostra adesso e quanto manca alla sua ricarica (l'anello)
      const q = duelSlot(match, ME, slot), left = Math.max(0, q.readyAt - match.t);
      if (handShown[slot] !== q.id) {
        el.className = `card ab g-${q.card.group}`; el.innerHTML = `<span class="glyph">${iconOf(q.id)}</span>`;
        if (handShown[slot]) { void el.offsetWidth; el.classList.add('flash'); }
        handShown[slot] = q.id;
      }
      el.style.setProperty('--cd', (left / q.card.cooldown).toFixed(3)); el.classList.toggle('wait', left > 0);
      return;
    }
    if (picking()) { // Moris: l'icona dell'ultima carta raccolta; un numerino dice quante ne ho in tutto
      const held = me.hand.filter((c) => c), top = held[held.length - 1], key = top ? `${top.uid}:${held.length}` : '';
      if (handShown[0] !== key) {
        const fresh = top && (handShown[0] ?? '').split(':')[0] !== top.uid;
        el.className = `card item${top ? ` ${CARDS[top.card].family}${fresh ? ' flash' : ''}` : ' empty'}`;
        el.innerHTML = top ? `<span class="glyph">${GLYPH[top.card]}</span>${held.length > 1 ? `<span class="more">${held.length}</span>` : ''}` : '';
        handShown[0] = key;
      }
      return;
    }
    const card = CARDS[copy.card];
    const key = copy.uid + (card.shape === 'lane' ? `:${lane}` : '');
    if (handShown[slot] !== key) {
      const fresh = !handShown[slot] || handShown[slot].split(':')[0] !== copy.uid;
      el.className = `card ${card.family}${card.lethal ? ' lethal' : ''}${fresh && handShown[slot] ? ' flash' : ''}`;
      el.innerHTML = cardHTML(card, lane); handShown[slot] = key;
    }
    el.classList.toggle('poor', me.mana + 1e-9 < card.cost);
    const tip = card.family === 'trap' && me.mana + 1e-9 >= card.cost ? trapTip(card, lane) : '';
    if (el.dataset.tip !== tip) el.dataset.tip = tip;
  });
  $('mana-fill').style.transform = `scaleX(${me.mana / match.cfg.manaMax})`;
  $('mana-num').textContent = Math.floor(me.mana + 1e-9);
  $('p-me').style.width = `${(me.s / L) * 100}%`;
  $('p-rival').style.width = solo() ? '0' : `${(rival.s / L) * 100}%`; // Moris: del rivale non si vede niente
  const gap = me.s - rival.s, fxs = [];
  if (match.t < me.shieldUntil) fxs.push('🛡 Scudo');
  for (const m of me.mods) if (m.mult > 1) fxs.push(m.card === 'sfioro' ? '✨ Sfioro' : m.card === 'scatto' ? '⏩ Scatto' : '⚡ Buff'); else if (duel()) fxs.push(m.mult === 0 ? '❄ Fermo' : m.card === 'urto' ? '💥 Urto' : m.card === 'sorpasso' ? '↯ Superato' : '🐢 Rallentato');
  if (match.t < me.fogUntil) fxs.push('🌫 Nebbia');
  if (match.t < me.stunUntil) fxs.push('🌩 Stordito');
  const grade = gradeAt(match.track, me.s);
  if (fallAt(match.track, me.s)) fxs.push('▼ Caduta libera'); else if (grade > 0.01) fxs.push('▲ Salita'); else if (grade < -0.01) fxs.push('▼ Discesa');
  const kmh = Math.round(speedOf(match, me) * 3.6), streak = Math.round((streakOf(match, me) - 1) * 100);
  $('status').innerHTML = `${match.t.toFixed(1)} s${solo() ? '' : `<small>${gap >= 0 ? '+' : '−'}${Math.abs(gap).toFixed(0)} m</small>`}
    <small>${kmh} km/h · slancio +${streak}%</small>
    <small>${fxs.join(' · ')}</small><small style="color:#fda4af">${!solo() && now < ui.rivalNoteT ? ui.rivalNote : ''}</small>${net.on ? `<small>rete ${Math.round(net.rtt)} ms${LAG ? ` (finto +${LAG})` : ''} · correzioni ${net.ses.rollbacks}${net.left ? ' · rivale scollegato' : ''}</small>` : ''}`;
  // Moris: del rivale si sa solo se sono primo o secondo
  const place = $('place'), first = me.s >= rival.s;
  place.hidden = !solo();
  if (solo() && place.textContent !== (first ? '1' : '2')) { place.textContent = first ? '1' : '2'; place.className = first ? 'first' : 'second'; }
  const hint = $('turn-hint');
  if (inTurnZone(match, me)) {
    const d = match.track.turns[me.turnIdx].dir;
    hint.hidden = false; hint.textContent = (d > 0 ? '»' : '«').repeat(match.cfg.turn.swipes - me.turnSwipes);
  } else hint.hidden = true;
  $('toast').classList.toggle('show', now < fx.toastT);
}
function toast(text, color = '#fff', ms = 700) { const t = $('toast'); t.textContent = text; t.style.color = color; fx.toastT = nowS() + ms / 1000; }
function flash(color) { fx.flash = 1; fx.flashColor = color; }

// Duello: ogni cosa che si fa al rivale, o che lui fa a me, ha una risposta a schermo. Restituisce true se l'ha gestito.
function duelEvent(e) {
  const mine = e.p === ME;
  if (e.type === 'card') {
    const c = DUEL_CARDS[e.card];
    if (mine) navigator.vibrate?.(15);
    else if (c.family === 'shot') { toast('In arrivo!', '#fb7185', 600); navigator.vibrate?.([40, 40, 40]); }
    else if (c.family !== 'defense' && c.family !== 'boost') navigator.vibrate?.(20);
  } else if (e.type === 'struck') { if (mine) { toast({ palla: 'Fermo!', rampino: 'Agganciato!', razzo: 'Spostato!' }[e.card] ?? 'Preso!', '#fb7185'); flash('#f43f5e'); navigator.vibrate?.(90); } else toast('Colpito!', '#e879f9', 900); }
  else if (e.type === 'shotmiss') toast(mine ? 'Evitato!' : 'Schivato', mine ? '#5eead4' : '#94a3b8', 500);
  else if (e.type === 'shield' && !mine) toast('Scudo del rivale', '#93c5fd');
  else if (e.type === 'bump') { toast('Urto!', '#fdba74', 500); navigator.vibrate?.(40); }
  else if (e.type === 'pass') toast(mine ? 'Attraverso!' : 'Superato!', mine ? '#5eead4' : '#fda4af');
  else if (e.type === 'graze') { if (mine) { toast('Sfioro! +20%', '#a7f3d0', 600); navigator.vibrate?.(15); } }
  else return false;
  return true;
}
function onEvents(events, now) {
  for (const e of events) {
    if (three()) gesture(e, now);
    if (e.type === 'hit' && e.p === ME) { toast(e.what === 'curva' ? 'Curva mancata!' : e.what === 'palla' ? 'Palla di neve!' : e.what === 'placcatore' ? 'Placcato!' : 'Urto!', '#fb7185'); flash('#f43f5e'); navigator.vibrate?.(80); }
    else if (duel() && duelEvent(e)) continue;
    else if (e.p === RV && picking() && e.type !== 'over') continue; // Moris: del rivale non si vede e non si sa niente
    else if (e.type === 'hit' && e.p === RV && CARDS[e.what]) toast('Colpito!', '#e879f9');
    else if (e.type === 'shield' && e.p === ME) { toast('Scudo!', '#60a5fa'); flash('#60a5fa'); }
    else if (e.type === 'leap' && e.p === ME) toast('Giù!', '#7dd3fc');
    else if (e.type === 'pickup' && e.p === ME) { toast(`${GLYPH[e.card]} ${CARDS[e.card].name}`, '#a7f3d0', 700); navigator.vibrate?.(25); }
    else if (e.type === 'zap') {
      fx.bolts.push({ p: e.p, lane: e.lane, until: now + 0.35 });
      if (e.p === ME) { flash('#fde047'); if (e.hit && !e.shield) { toast('Stordito!', '#fde047', 900); navigator.vibrate?.(120); } }
      else if (!solo()) toast(e.shield ? 'Fulmine sullo Scudo' : e.hit ? 'Fulmine a segno!' : 'Fulmine a vuoto', e.hit && !e.shield ? '#fde047' : '#94a3b8');
    }
    else if (e.type === 'snowlock' && e.p === ME) { toast(e.card === 'placcatore' ? 'Scansati!' : 'Spostati!', '#bae6fd', 500); navigator.vibrate?.(40); }
    else if (e.type === 'snowmiss' && e.p === RV) toast(`${CARDS[e.card].name}: schivato`, '#94a3b8');
    else if (e.type === 'turned') VIEWS[e.p === ME ? 0 : 1].rot = -e.dir * 0.55;
    else if (e.type === 'card' && e.p === RV) { ui.rivalNote = `Rivale: ${CARDS[e.card].name}`; ui.rivalNoteT = now + 1.6; if (CARDS[e.card].family === 'trap') navigator.vibrate?.(20); }
    else if (e.type === 'dead') { toast(e.p === ME ? 'Eliminato!' : 'Rivale eliminato!', e.p === ME ? '#f43f5e' : '#5eead4', 1500); flash('#f43f5e'); }
    else if (e.type === 'over') endTimer = now + 1.3;
  }
}

// ───────── Disegno della strada ─────────
let CAM_BACK = 9; // metri fra la visuale e il corridore: 9 nella Classica, meno nella Moris (visuale bassa)
const LANE_W = 1.3, ROAD_HALF = LANE_W * 1.5 + 0.2, FAR = 190, SEG = 4, GROUND_HALF = 70;
const BAND = [[1.0, 2.3], [0.45, 1.0], [0, 0.45]]; // riga 0 Salto, 1 Corsa, 2 Scivolata: altezze in metri
const ENV_COLOR = { low: '#f59e0b', high: '#22d3ee', wall: '#94a3b8' };
// Due visuali della stessa gara: la mia (0) e quella del rivale (1), disegnata in piccolo con lo stesso codice.
const newCam = () => ({ fall: 0, zoom: 1, roll: 0 });
const newPose = () => ({ slide: 0, squash: 0, wasAir: false });
const VIEWS = [0, 1].map(() => ({ ctx: null, W: 0, H: 0, view: null, cam: newCam(), pose: newPose(), rot: 0 }));
let W = 0, H = 0, view = null, cam = VIEWS[0].cam, pose = VIEWS[0].pose, cur = VIEWS[0];
function use(i) { cur = VIEWS[i]; ctx = cur.ctx; W = cur.W; H = cur.H; view = cur.view; cam = cur.cam; pose = cur.pose; }
function makeView(w, h, widthFrac, feetFrac, h0) {
  const k0 = (w * widthFrac) / (2 * ROAD_HALF), feet = h * feetFrac, horizon = h * h0;
  return { k0, F: k0 * CAM_BACK, feet, horizon, h0, camH: (feet - horizon) / k0, camX: 0, camY: 0 };
}
// follow: quanto la visuale segue il personaggio di lato (1 = resta sempre al centro) e in altezza nei salti
const LOW_VIEW = { back: 6, width: 1.35, feet: 0.84, horizon: 0.42, followX: 1, followY: 0.85 };
function resize() {
  const dpr = Math.min(devicePixelRatio || 1, 2), w = app.clientWidth, h = app.clientHeight;
  road.width = w * dpr; road.height = h * dpr; mainCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
  app.style.setProperty('--u', `${w / 100}px`);
  const b = rv.getBoundingClientRect();
  rv.width = Math.max(1, b.width * dpr); rv.height = Math.max(1, b.height * dpr); rctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  // Moris: visuale bassa e ravvicinata, quasi in prima persona (poco sopra la testa del corridore, orizzonte a metà schermo)
  CAM_BACK = solo() ? LOW_VIEW.back : 9; rig.set = false;
  Object.assign(VIEWS[0], { ctx: mainCtx, W: w, H: h, view: solo() ? makeView(w, h, LOW_VIEW.width, LOW_VIEW.feet, LOW_VIEW.horizon) : makeView(w, h, 0.82, 0.69, 0.25) });
  Object.assign(VIEWS[1], { ctx: rctx, W: b.width, H: b.height, view: makeView(b.width, b.height, 0.78, 0.88, 0.3) });
  use(0);
}
addEventListener('resize', resize);
const ease = (x) => { const f = Math.floor(x), t = x - f; return f + t * t * (3 - 2 * t); }; // cambio corsia morbido
const laneX = (x) => (x - 1) * LANE_W;
// Y è l'altezza sopra il terreno in quel punto. La visuale resta orizzontale: è la strada che sale e scende,
// quindi un dosso nasconde ciò che sta oltre e una discesa non si vede finché non ci si affaccia.
const terrain = { s: 0, h: 0, lat: 0, head: 0 };
// di quanto la strada si è spostata di lato a distanza d, vista da chi guarda lungo la strada nel punto in cui è
const bendX = (d) => latAt(match.track, terrain.s + d) - terrain.lat - terrain.head * d;
let fallK = 0; // 0 sulla strada, 1 in caduta libera
// La visuale ha un suo moto (cam): si china nella caduta, si allontana con la velocità, si inclina nei cambi di corsia.
const ground = (d) => heightAt(match.track, terrain.s + d) - terrain.h;
// LIFT: il livello del piano su cui poggia ciò che si sta disegnando (gradini di corsia, dirupi).
let LIFT = 0;
const lifted = (y, fn) => { const o = LIFT; LIFT = y; fn(); LIFT = o; };
// Moris: una camera vera. Tre punti su una retta: la mira (un punto della pista più avanti), il personaggio e, sul
// prolungamento dietro di lui, la camera, che guarda la mira. Così il personaggio e la mira restano fermi sullo
// schermo ed è il mondo a girare: in curva lo sguardo entra prima, in salita la strada sale davanti, in salto la si
// vede dall'alto. ahead: metri fra personaggio e mira; mix: 0 = mira al centro della pista, 1 = nella mia corsia;
// back, up: metri della camera dietro e sopra il personaggio; eye: dove cade la mira sullo schermo (frazione dell'altezza).
const RIG = { ahead: 20, mix: 0.5, back: 6, up: 3, eye: 0.47 };
const rig = { set: false, tx: 0, ty: 0 };
let cam3 = null; // la camera del fotogramma: posizione, tre assi (r destra, u alto, f sguardo), fuoco e punto centrale
function aimCamera(me, dtReal) {
  const D = RIG.ahead, px = laneX(ease(me.x)), py = view.camY;
  const wx = bendX(D) + px * RIG.mix, wy = ground(D) + levelAt(match.track, Math.round(me.x), terrain.s + D);
  if (!rig.set) { rig.set = true; rig.tx = wx; rig.ty = wy; }
  rig.tx += (wx - rig.tx) * Math.min(1, dtReal * 8); rig.ty += (wy - rig.ty) * Math.min(1, dtReal * 5); // la mira si muove morbida
  const ll = Math.hypot(rig.tx - px, rig.ty - py, D), lx = (rig.tx - px) / ll, ly = (rig.ty - py) / ll, lz = D / ll;
  const x = px - lx * RIG.back, y = py - ly * RIG.back + RIG.up, z = -lz * RIG.back;
  const fl = Math.hypot(rig.tx - x, rig.ty - y, D - z), fx = (rig.tx - x) / fl, fy = (rig.ty - y) / fl, fz = (D - z) / fl;
  const hl = Math.hypot(fx, fz), rx = fz / hl, rz = -fx / hl;
  const cy = H * (RIG.eye + 0.2 * fallK), F = view.F * cam.zoom;
  cam3 = { x, y, z, fx, fy, fz, rx, rz, ux: fy * rz, uy: fz * rx - fx * rz, uz: -fy * rx, F, cy, yaw: Math.atan2(fx, fz) };
  view.horizon = cy + F * (fy / hl); // dove cade l'orizzonte con questo sguardo
  view.camX = x;
}
// la camera sta più in alto di un piano a quota y (sopra il terreno, a distanza d)? Decide se di una cassa si vede il tetto
const eyeAbove = (y, d) => (cam3 ? cam3.y > y + LIFT + ground(d) : view.camH > y);
function proj(X, Y, d) {
  if (cam3) {
    const c = cam3, x = X + bendX(d) - c.x, y = Y + LIFT + ground(d) - c.y, z = d - c.z;
    const k = c.F / Math.max(0.3, x * c.fx + y * c.fy + z * c.fz);
    return { x: W / 2 + (x * c.rx + z * c.rz) * k, y: c.cy - (x * c.ux + y * c.uy + z * c.uz) * k, k };
  }
  const k = (view.F * cam.zoom) / Math.max(0.6, d + CAM_BACK);
  return { x: W / 2 + (X + bendX(d) - view.camX) * k, y: view.horizon + (view.camH + view.camY - Y - LIFT - ground(d)) * k, k };
}
function quad(pts, fill) { ctx.beginPath(); pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y))); ctx.closePath(); ctx.fillStyle = fill; ctx.fill(); }
function shade(hex, f) { const n = parseInt(hex.slice(1), 16); const c = (s) => clamp(Math.round(((n >> s) & 255) * f), 0, 255); return `rgb(${c(16)},${c(8)},${c(0)})`; }

function box(X, w, y0, y1, d, len, color, alpha = 1) {
  if (d + len < 0.3) return;
  const dn = Math.max(d, 0.2), df = d + len;
  const ga = ctx.globalAlpha; ctx.globalAlpha = ga * alpha;
  if (y0 > 0.05) { // sospeso: ombra a terra e due montanti
    quad([proj(X - w / 2, 0, dn), proj(X + w / 2, 0, dn), proj(X + w / 2, 0, df), proj(X - w / 2, 0, df)], '#0008');
    for (const sx of [-1, 1]) { const a = proj(X + (sx * w) / 2, 0, dn), b = proj(X + (sx * w) / 2, y0, dn); ctx.strokeStyle = shade(color, 0.6); ctx.lineWidth = Math.max(1, a.k * 0.05); ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); }
  }
  if (eyeAbove(y1, dn)) quad([proj(X - w / 2, y1, dn), proj(X + w / 2, y1, dn), proj(X + w / 2, y1, df), proj(X - w / 2, y1, df)], shade(color, 1.25));
  else quad([proj(X - w / 2, y0, dn), proj(X + w / 2, y0, dn), proj(X + w / 2, y0, df), proj(X - w / 2, y0, df)], shade(color, 0.5));
  const a = proj(X - w / 2, y1, dn), b = proj(X + w / 2, y0, dn);
  ctx.fillStyle = color; ctx.fillRect(a.x, a.y, b.x - a.x, b.y - a.y);
  ctx.strokeStyle = shade(color, 0.55); ctx.lineWidth = Math.max(1, a.k * 0.03); ctx.strokeRect(a.x, a.y, b.x - a.x, b.y - a.y);
  ctx.globalAlpha = ga;
}
function maskBoxes(mask, d, len, color, alpha) {
  for (let lane = 0; lane < 3; lane++) {
    let row = 0;
    while (row < 3) {
      if (!(mask & (1 << (row * 3 + lane)))) { row++; continue; }
      let end = row;
      while (end + 1 < 3 && mask & (1 << ((end + 1) * 3 + lane))) end++;
      box(laneX(lane), LANE_W * 0.92, BAND[end][0], BAND[row][1], d, len, color, alpha);
      row = end + 1;
    }
  }
}
// Ostacoli ambientali: i tre tipi classici di un endless runner, leggibili dalla sagoma.
function stripes(x, y, w, h, c1, c2) {
  ctx.save(); ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
  ctx.fillStyle = c1; ctx.fillRect(x, y, w, h); ctx.fillStyle = c2;
  const st = Math.max(3, h * 0.8);
  for (let i = -h; i < w + h; i += st * 2) { ctx.beginPath(); ctx.moveTo(x + i, y + h); ctx.lineTo(x + i + st, y + h); ctx.lineTo(x + i + st + h, y); ctx.lineTo(x + i + h, y); ctx.fill(); }
  ctx.restore();
}
function post(X, y1, d, color) {
  const a = proj(X, 0, d), b = proj(X, y1, d);
  ctx.strokeStyle = color; ctx.lineWidth = Math.max(1.5, a.k * 0.1); ctx.lineCap = 'butt';
  ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
}
function drawEnv(o, d) {
  if (d + o.len < 0.3) return;
  const X = laneX(o.lane), w = LANE_W * 0.92, dn = Math.max(d, 0.2);
  if (o.kind === 'wall' || o.kind === 'van') { // blocco lungo: si schiva cambiando corsia
    box(X, w, 0, 2.7, d, o.len, '#475569');
    const a = proj(X - w / 2, 2.7, dn), b = proj(X + w / 2, 0, dn), fw = b.x - a.x, fh = b.y - a.y;
    ctx.fillStyle = '#334155'; ctx.fillRect(a.x + fw * 0.12, a.y + fh * 0.1, fw * 0.76, fh * 0.52);
    ctx.fillStyle = '#7dd3fc55'; ctx.fillRect(a.x + fw * 0.18, a.y + fh * 0.15, fw * 0.64, fh * 0.2);
    stripes(a.x, a.y + fh * 0.8, fw, fh * 0.2, '#fde047', '#1f2937');
    return;
  }
  quad([proj(X - w / 2, 0, dn), proj(X + w / 2, 0, dn), proj(X + w / 2, 0, dn + 0.8), proj(X - w / 2, 0, dn + 0.8)], '#0007');
  // Duello: una striscia a terra prima dell'ostacolo dice da lontano con che gesto si passa (ambra = salto, azzurro = scivolata)
  if (duel() && d > 1) quad([proj(X - w / 2, 0, Math.max(d - 7, 0.3)), proj(X + w / 2, 0, Math.max(d - 7, 0.3)), proj(X + w / 2, 0, dn), proj(X - w / 2, 0, dn)], ENV_COLOR[o.kind] + '55');
  if (o.kind === 'low') { // barriera bassa: si salta
    post(X - w / 2 + 0.06, 0.95, dn, '#cbd5e1'); post(X + w / 2 - 0.06, 0.95, dn, '#cbd5e1');
    const a = proj(X - w / 2, 0.95, dn), b = proj(X + w / 2, 0.5, dn);
    stripes(a.x, a.y, b.x - a.x, b.y - a.y, '#f8fafc', '#ef4444');
    ctx.strokeStyle = '#7f1d1d'; ctx.lineWidth = Math.max(1, a.k * 0.03); ctx.strokeRect(a.x, a.y, b.x - a.x, b.y - a.y);
  } else { // portale: si passa sotto in scivolata
    post(X - w / 2 + 0.06, 2.5, dn, '#0e7490'); post(X + w / 2 - 0.06, 2.5, dn, '#0e7490');
    const a = proj(X - w / 2, 2.5, dn), b = proj(X + w / 2, 1, dn), fw = b.x - a.x, fh = b.y - a.y;
    ctx.fillStyle = '#0891b2'; ctx.fillRect(a.x, a.y, fw, fh);
    stripes(a.x, a.y + fh * 0.8, fw, fh * 0.2, '#fde047', '#1f2937');
    ctx.fillStyle = '#ecfeff'; ctx.beginPath(); ctx.moveTo(a.x + fw * 0.3, a.y + fh * 0.2); ctx.lineTo(a.x + fw * 0.7, a.y + fh * 0.2); ctx.lineTo(a.x + fw * 0.5, a.y + fh * 0.62); ctx.fill();
  }
}
// d: a che distanza da chi guarda (0 = sono io); tone: il colore del corpo
function drawRunner(r, now, dtReal, d = 0, tone = '#5eead4') {
  const gnd = groundOf(match, r), air = airborne(match, r), sliding = !air && r.slideT > 0, stunned = isStunned(match, r);
  // pose interpolate: la scivolata entra ed esce morbida, l'atterraggio schiaccia un attimo il corpo
  pose.slide += ((sliding ? 1 : 0) - pose.slide) * Math.min(1, dtReal * 16);
  if (pose.wasAir && !air) pose.squash = 1;
  pose.wasAir = air; pose.squash *= Math.exp(-dtReal * 9);
  const X = laneX(ease(r.x)), g = proj(X, gnd, d), k = g.k, sh = 1 - clamp((r.y - gnd) / 2.4, 0, 0.6);
  ctx.fillStyle = '#0009'; ctx.beginPath(); ctx.ellipse(g.x, g.y, k * (0.38 + 0.25 * pose.slide) * sh, k * 0.1 * sh, 0, 0, 7); ctx.fill();
  const color = stunned && Math.floor(now * 14) % 2 ? (d ? '#ffffff' : '#fb7185') : tone;
  const stretch = air ? 1 + clamp(Math.abs(r.vy) / 40, 0, 0.12) : 1 - 0.18 * pose.squash;
  const bw = (0.5 + 0.5 * pose.slide) * k / Math.sqrt(stretch), bh = (0.85 - 0.5 * pose.slide) * k * stretch;
  const legs = (air ? 0.12 : 0.3 * (1 - pose.slide)) * k * (1 - 0.3 * pose.squash);
  const by = proj(X, r.y, d).y, lean = (r.lane - r.x) * 0.3;
  if (fallK <= 0.5 && drawHero(r, now, X, d, stunned)) return;
  if (fallK > 0.5) { // in caduta: visto dall'alto, braccia e gambe aperte; in "scivolata" si raccoglie
    const open = 1 - 0.6 * pose.slide, wob = Math.sin(now * 11) * 0.04 * k;
    ctx.save(); ctx.translate(g.x, by - 0.45 * k); ctx.rotate(lean);
    if (match.t < r.shieldUntil) { ctx.strokeStyle = '#60a5fa'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(0, 0, 0.95 * k, 0, 7); ctx.stroke(); }
    ctx.strokeStyle = shade(tone, 0.65); ctx.lineWidth = 0.14 * k; ctx.lineCap = 'round'; ctx.beginPath();
    for (const sx of [-1, 1]) { ctx.moveTo(sx * 0.15 * k, -0.2 * k); ctx.lineTo(sx * 0.6 * k * open, -0.5 * k * open + wob * sx); ctx.moveTo(sx * 0.12 * k, 0.3 * k); ctx.lineTo(sx * 0.42 * k * open, 0.75 * k * open - wob * sx); }
    ctx.stroke();
    ctx.fillStyle = color; ctx.beginPath(); ctx.roundRect(-0.24 * k, -0.35 * k, 0.48 * k, 0.72 * k, 0.16 * k); ctx.fill();
    ctx.fillStyle = '#fef3c7'; ctx.beginPath(); ctx.arc(0, -0.5 * k, 0.17 * k, 0, 7); ctx.fill();
    ctx.restore();
    return;
  }
  ctx.save(); ctx.translate(g.x, by); ctx.rotate(lean);
  if (match.t < r.shieldUntil) { ctx.strokeStyle = '#60a5fa'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(0, -0.65 * k, 0.95 * k, 0, 7); ctx.stroke(); ctx.fillStyle = '#60a5fa22'; ctx.fill(); }
  if (legs > 0.02 * k) {
    const ph = air ? 0.1 * k : Math.sin(r.s * 1.3) * 0.16 * k;
    ctx.strokeStyle = shade(tone, 0.6); ctx.lineWidth = 0.13 * k; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-0.12 * k, -legs); ctx.lineTo(-0.12 * k + ph, 0); ctx.moveTo(0.12 * k, -legs); ctx.lineTo(0.12 * k - ph, 0); ctx.stroke();
  }
  const top = -(legs + bh);
  ctx.fillStyle = color; ctx.beginPath(); ctx.roundRect(-bw / 2, top, bw, bh, 0.14 * k); ctx.fill();
  ctx.fillStyle = '#fef3c7'; ctx.beginPath(); ctx.arc(bw * 0.42 * pose.slide, top - 0.14 * k * (1 - pose.slide) + 0.1 * k * pose.slide, 0.17 * k, 0, 7); ctx.fill();
  ctx.restore();
}

// Il corridore in 3D (i modelli di Codex). Io sono il personaggio scelto nelle opzioni, il rivale il successivo.
// La posa viene dallo stato delle regole, non da un orologio a parte: così le due visuali e il replay vedono lo stesso gesto.
const heroOf = (i) => { const ids = Object.keys(FIGURES), mine = Math.max(0, ids.indexOf(opts.hero)); return ids[(mine + (i === ME ? 0 : 1)) % ids.length]; };
const heroAnim = [0, 1].map(() => ({ clip: '', t0: 0 }));
function heroPose(r, i, now) {
  const clips = figureClips(heroOf(i)), cfg = match.cfg, a = heroAnim[i];
  const air = airborne(match, r), stunned = isStunned(match, r);
  let clip = 'run', time = null;
  if (match.over) clip = match.winner === i ? 'win' : 'lose';
  else if (phase === 'count') clip = 'faceoff';
  else if (stunned) clip = r.mods.some((m) => m.mult === 0 && match.t < m.until) ? 'frozen' : 'hit';
  else if (air) { clip = 'jump'; const j = match.t - r.jumpT; time = clips.jump.duration * (r.jumpT >= 0 && j <= cfg.jumpTime ? j / cfg.jumpTime : 0.5); }
  else if (r.slideT > 0) { clip = 'slide'; time = match.t % clips.slide.duration; }
  else if (Math.abs(r.lane - r.x) > 0.02) { clip = r.lane > r.x ? 'lane_right' : 'lane_left'; time = clips[clip].duration * clamp(1 - Math.abs(r.lane - r.x), 0, 1); }
  else time = (r.s / cfg.cruise) % clips.run.duration; // il passo segue i metri percorsi: più veloce corre, più fitte le falcate
  if (a.clip !== clip) { a.clip = clip; a.t0 = now; }
  return { clip, time: time ?? now - a.t0 };
}
function drawHero(r, now, X, d, stunned) {
  const i = match.runners.indexOf(r), name = heroOf(i);
  if (i < 0) return false;
  if (!figureReady(name)) { loadFigure(name); return false; }
  const g = proj(X, r.y, d);
  // la retta dalla camera al petto del corridore: da lì si decide di quanto lo si vede dall'alto e di lato
  const cx = cam3 ? cam3.x : view.camX, cy = cam3 ? cam3.y : view.camH + view.camY, cz = cam3 ? cam3.z : -CAM_BACK;
  const vx = X + bendX(d) - cx, vy = r.y + LIFT + ground(d) + 0.9 - cy, vz = d - cz, vl = Math.hypot(vx, vy, vz) || 1;
  const ga = ctx.globalAlpha;
  if (match.t < r.shieldUntil) { ctx.strokeStyle = '#60a5fa'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(g.x, g.y - 0.9 * g.k, 1.05 * g.k, 0, 7); ctx.stroke(); ctx.fillStyle = '#60a5fa22'; ctx.fill(); }
  const blink = stunned && Math.floor(now * 14) % 2 ? 0.55 : 1;
  ctx.globalAlpha = 1; // il personaggio è sempre pieno: mezzo trasparente (come il pupazzo provvisorio) si legge male
  const ok = drawFigure(ctx, name, { ...heroPose(r, i, now), x: g.x, y: g.y, k: g.k, dir: [vx / vl, vy / vl, vz / vl], tint: i === ME ? '#5eead4' : '#f472b6', alpha: blink, px: Math.min(devicePixelRatio || 1, 2) });
  ctx.globalAlpha = ga;
  return ok;
}

// ───────── La gara in 3D (world.js) ─────────
// Qui si traduce lo stato delle regole in "chi c'è, dove e in che posa"; come si disegna lo sa world.js.
function loadWorld() {
  const names = [heroOf(0), heroOf(1)], go = $('go');
  if (opts.view !== 'mercato' || world.state === 'failed') { for (const n of names) loadFigure(n); return; }
  if (world.state === 'ready') { for (const n of names) world.needHero(n); return; }
  if (world.state !== 'off') return;
  go.disabled = true;
  world.initWorld($('world'), names, (p) => {
    const done = p < 0 || p >= 1;
    go.textContent = done ? 'Via!' : `Preparo la strada… ${Math.round(p * 100)}%`;
    if (done) setTimeout(() => { go.disabled = false; loadWorld(); }, 0);
  });
}
const moves = [0, 1].map(() => ({ clip: '', t0: 0, air: false, slide: false })); // un gesto sopra la corsa: atterraggio, giro, inciampo
const play = (i, clip, now) => { moves[i].clip = clip; moves[i].t0 = now; };
const dOf = (i) => match.runners[i].s;
function gesture(e, now) { // un evento delle regole diventa un gesto e uno sbuffo
  const r = match.runners[e.p]; if (!r) return;
  const X = laneX(r.x), at = (o) => world.puff(X, r.y + (o.h ?? 0.1), dOf(e.p), { vs: speedOf(match, r) * 0.6, ...o });
  if (e.type === 'graze') { // lo sfioro: se è di lato, il giro su sé stesso
    if (r.dodgeT >= 0 && match.t - r.dodgeT < 0.4) play(e.p, r.lane > r.dodgeFrom ? 'aura_right' : 'aura_left', now);
    at({ n: 10, h: 0.9, color: [0.72, 1, 0.86], glow: 0.7, size: 0.1, spread: 0.7 });
  } else if (e.type === 'hit') { play(e.p, e.what === 'low' || e.what === 'barriera' ? 'hit_low' : 'hit', now); at({ n: 14, h: 0.8, size: 0.2, spread: 0.8, up: 2.4 }); if (e.p === ME) shake = 1; }
  else if (e.type === 'struck') { at({ n: 14, h: 1, color: [1, 0.55, 0.5], glow: 0.6, size: 0.16, spread: 0.9 }); if (e.p === ME) shake = 0.8; }
  else if (e.type === 'bump') { at({ n: 10, h: 0.9, color: [1, 0.85, 0.5], glow: 0.5, size: 0.13 }); if (e.p === ME) shake = 0.5; }
  else if (e.type === 'shield') at({ n: 16, h: 1, color: [0.5, 0.78, 1], glow: 0.7, size: 0.13, spread: 1 });
}
let shake = 0;
function pose3(r, i, now) {
  const clips = world.heroClips(heroOf(i)), cfg = match.cfg, m = moves[i];
  const air = airborne(match, r), sliding = !air && r.slideT > 0, stunned = isStunned(match, r);
  if (m.air && !air && !sliding) { play(i, 'land', now); world.puff(laneX(r.x), r.y + 0.05, r.s, { n: 7, vs: speedOf(match, r) * 0.7 }); }
  if (m.slide && !sliding && !air) play(i, 'rise', now);
  if (sliding && Math.random() < 0.5) world.puff(laneX(r.x), r.y + 0.05, r.s - 0.3, { n: 1, size: 0.13, vs: speedOf(match, r) * 0.45, up: 0.9, spread: 0.25 });
  m.air = air; m.slide = sliding;
  if (match.over) { const c = match.winner === i ? 'win' : 'lose'; if (m.clip !== c) play(i, c, now); return { clip: c, time: now - m.t0 }; }
  if (stunned && r.mods.some((q) => q.mult === 0 && match.t < q.until)) return { clip: 'frozen', time: 0.25 };
  if (air) { m.clip = ''; const j = match.t - r.jumpT; return { clip: 'jump', time: clips.jump.duration * (fallK > 0.5 ? 0.5 : r.jumpT >= 0 && j <= cfg.jumpTime ? j / cfg.jumpTime : 0.5) }; }
  if (sliding) { m.clip = ''; return { clip: 'slide', time: clamp(cfg.slideTime - r.slideT, 0, clips.slide.duration) }; }
  if (m.clip && now - m.t0 < clips[m.clip].duration) return { clip: m.clip, time: now - m.t0 };
  m.clip = '';
  if (Math.abs(r.lane - r.x) > 0.02) { const c = r.lane > r.x ? 'lane_right' : 'lane_left'; return { clip: c, time: clips[c].duration * clamp(1 - Math.abs(r.lane - r.x), 0, 1) }; }
  return { clip: 'run', time: stride[i] % clips.run.duration };
}
// Il passo: cresce con la velocità ma si ferma a cinque appoggi al secondo, come un velocista. Oltre, a 60 fotogrammi
// ogni passo ne avrebbe quattro o cinque e la corsa sembrerebbe a scatti: la velocità la dicono la strada e il busto.
const stride = [0, 0], lean = [0, 0];
function advanceStride(r, i, dt) {
  const v = speedOf(match, r) / match.cfg.cruise;
  stride[i] += Math.min(dt, 0.1) * clamp(0.55 + 0.45 * v, 0.6, 1.15);
  lean[i] += (clamp(0.03 + (v - 1) * 0.1, 0, 0.19) - lean[i]) * Math.min(1, dt * 5);
}
function lookAt(pos, to, F, cy) { // una camera libera, per il faccia a faccia e per l'arrivo
  const x = to[0] - pos[0], y = to[1] - pos[1], z = to[2] - pos[2], l = Math.hypot(x, y, z), fx = x / l, fy = y / l, fz = z / l, hl = Math.hypot(fx, fz), rx = fz / hl, rz = -fx / hl;
  return { x: pos[0], y: pos[1], z: pos[2], fx, fy, fz, rx, rz, ux: fy * rz, uy: fz * rx - fx * rz, uz: -fy * rx, F, cy, yaw: Math.atan2(fx, fz) };
}
const mixCam = (a, b, f) => { // da un'inquadratura all'altra: si mescolano il punto di vista e il punto guardato
  const g = (c, k) => [c.x, c.y, c.z][k] + [c.fx, c.fy, c.fz][k] * 9, m = (p, q) => p + (q - p) * f;
  return lookAt([m(a.x, b.x), m(a.y, b.y), m(a.z, b.z)], [0, 1, 2].map((k) => m(g(a, k), g(b, k))), m(a.F, b.F), m(a.cy, b.cy));
};
let swing = 0, overAt3 = 0, frameMs = 16, sharp = 1.5, sharpT = 0;
function renderWorld(me, now, dtReal) {
  const track = match.track, s = me.s, turn = track.turns[me.turnIdx], corner = turn && turn.s - s < 210 ? turn : null;
  const cut = turn ? turn.s - s : Infinity, seen = Math.min(FAR, cut);
  const fog = match.t < me.fogUntil ? clamp(Math.min(match.t - (me.fogUntil - CARDS.nebbia.duration), me.fogUntil - match.t) / 0.4, 0, 1) : 0;
  // definizione adattiva: se il telefono non tiene i 60, si abbassa la nitidezza, non la fluidità
  if (dtReal > 0 && dtReal < 0.09) frameMs += (dtReal * 1000 - frameMs) * 0.04;
  if (now - sharpT > 1.5 && phase === 'race') { sharpT = now; if (frameMs > 20 && sharp > 0.75) sharp = Math.max(0.75, sharp - 0.25); }
  const zf = fallAt(track, s), fallLeft = zf ? zf.s + zf.len - s : 0;
  const actors = [];
  const toGo = phase !== 'count' ? 0 : Math.max(0, net.on ? (net.startAt - serverNow()) / 1000 : startsAt - now);
  const duelK = phase === 'count' ? ((k) => k * k * (3 - 2 * k))(clamp((toGo - 0.12) / 0.55, 0, 1)) : 0; // 1 = faccia a faccia, 0 = in corsa
  if (phase === 'race') match.runners.forEach((r, i) => advanceStride(r, i, dtReal));
  match.runners.forEach((r, i) => {
    const d = r.s - s; if (r.dead || d < -7 || d > seen + 6) return;
    const p = phase === 'count' && duelK > 0.02 ? { clip: 'faceoff', time: Math.min(1.78, Math.max(0, 1.95 - toGo)) } : phase === 'count' ? { clip: 'run', time: 0 } : pose3(r, i, now);
    const side = laneX(i === ME ? r.x : r.x) < 0 ? -1 : 1, X = laneX(ease(r.x));
    const q = { key: i, name: heroOf(i), x: X + (side * 0.82 - X) * duelK, y: r.y, floor: groundOf(match, r), d: d + 2.2 * duelK, rot: -side * 1.32 * duelK, pitch: Math.max(fallK * 1.25, p.clip === 'run' ? lean[i] : 0), ...p,
      tint: i === ME ? [0.37, 0.92, 0.83] : [0.96, 0.45, 0.71], ring: phase === 'race' && fallK < 0.3, shield: match.t < r.shieldUntil, mark: i !== ME && phase === 'race' && d > 3 };
    if (isStunned(match, r) && r.mods.some((m) => m.mult === 0 && match.t < m.until)) q.look = [0.62, 0.85, 1, 0.55]; // fermo: gelato
    if (r.mods.some((m) => m.mult > 1 && m.card === 'scatto' && match.t < m.until)) for (const k of [1, 2]) actors.push({ ...q, key: `${i}s${k}`, d: d - 0.55 * k, ghost: true, ring: false, shield: false, mark: false, look: [...q.tint, 0.85] });
    if (match.over && i === ME) q.rot = 0;
    actors.push(q);
  });
  const shots = [];
  for (const k of match.shots ?? []) {
    const d = k.s - s; if (d < -7 || d > seen) continue;
    const foe = k.target === ME, y = levelAt(track, Math.round(k.x), k.s);
    if (k.card === 'placcatore' || k.card === 'fantasma') {
      const n = heroOf(k.owner), dur = world.heroClips(n)?.run.duration ?? 0.5;
      actors.push({ key: `t${k.id}`, name: n, x: laneX(k.x), y, floor: y, d, rot: DUEL_CARDS[k.card].back ? Math.PI : 0, clip: 'run', time: (now * 1.1) % dur, tint: foe ? [1, 0.25, 0.22] : [1, 1, 1], ghost: k.card === 'fantasma', look: foe ? [1, 0.2, 0.18, 0.62] : [0.8, 0.95, 1, 0.6], ring: true });
    } else shots.push({ card: k.card, x: laneX(k.x), y, d, foe, from: k.card === 'rampino' ? match.runners[k.owner].s + 0.5 - s : undefined });
  }
  const obstacles = [];
  const put = (kind, lane, at, trap) => { const d = at - s; if (d > -9 && d < seen) obstacles.push({ kind, x: laneX(lane), y: levelAt(track, lane, at + 0.01), d, trap }); };
  for (const o of track.obstacles) put(o.kind, o.lane, o.s, false);
  for (const tr of match.traps) if (tr.target === ME) for (let l = 0; l < 3; l++) if (tr.lane === null || tr.lane === l) put(tr.kind, l, tr.s, true);
  const clouds = (match.clouds ?? []).filter((c) => c.target === ME && s < c.s0 && c.s0 - s < seen).map((c) => ({ d: c.s0 - s }));

  // la camera: quella di gara, più lo scossone degli urti, la sterzata nelle svolte, il faccia a faccia e l'arrivo
  let c = cam3;
  if (cur.rot) { swing = cur.rot * 1.7; cur.rot = 0; }
  swing *= Math.exp(-dtReal * 5.5); shake *= Math.exp(-dtReal * 7);
  if (Math.abs(swing) > 0.005) { const a = swing, px = laneX(ease(me.x)), py = view.camY, turnV = (x, z) => [x * Math.cos(a) + z * Math.sin(a), z * Math.cos(a) - x * Math.sin(a)], [ox, oz] = turnV(c.x - px, c.z), [gx, gz] = turnV(c.fx, c.fz); c = lookAt([px + ox, c.y, oz], [px + ox + gx * 9, c.y + c.fy * 9, oz + gz * 9], c.F, c.cy); }
  if (duelK > 0) { const t = 1.95 - toGo; c = mixCam(c, lookAt([0.5 - 0.5 * t, 0.78 + 0.1 * t, -2.35 + 0.3 * t], [0, 1.12, 2.2], H * 0.92, H * 0.55), duelK); }
  if (!match.over) overAt3 = 0; else { overAt3 ||= now; const k = clamp((now - overAt3) / 0.9, 0, 1), f = k * k * (3 - 2 * k), px = laneX(ease(me.x)), a = 0.5 + 2.5 * f, y = me.y; c = mixCam(c, lookAt([px + 3.1 * Math.sin(a), y + 1.25, -3.1 * Math.cos(a)], [px, y + 1.02, 0], H * 0.95, H * 0.52), f); }
  if (shake > 0.02) c = { ...c, y: c.y + Math.sin(now * 71) * 0.09 * shake, x: c.x + Math.sin(now * 53) * 0.07 * shake };
  const v = speedOf(match, me) / match.cfg.cruise, boost = me.mods.some((m) => m.mult > 1 && match.t < m.until), rush = clamp((v - 1.25) / 1.4 + (boost ? 0.35 : 0) + fallK * 0.5, 0, 1);
  world.drawWorld({ track, cfg: match.cfg, s, now, dt: dtReal, cam: c, W, H, px: Math.min(devicePixelRatio || 1, sharp), roll: cam.roll * (1 - duelK), feet: view.feet, yaw: c.yaw + terrain.head, horizon: c.cy + (c.F * c.fy) / Math.hypot(c.fx, c.fz),
    actors, obstacles, shots, clouds, fall: fallK, mist: [CARDS.nebbia.dist + 6, fog], cut, corner, veil: fallLeft > 0 && fallK > 0.2 ? fallLeft : undefined, below: 16 / (Math.max(0, fallLeft) + 9), speed: phase === 'race' ? rush : 0 });
  ctx.clearRect(0, 0, W, H);
  if (phase === 'race' && rush > 0.3 && !match.over) speedLines(now, rush, c.cy);
  if (phase === 'race') drawEdges(me, now);
  if (fx.flash > 0.02) { ctx.globalAlpha = fx.flash * 0.22; ctx.fillStyle = fx.flashColor; ctx.fillRect(0, 0, W, H); ctx.globalAlpha = 1; fx.flash *= Math.exp(-dtReal * 7); }
}
// La vetrina: dietro al menu, il personaggio scelto in mezzo alla via, con la gente attorno.
function renderStage(now, dtReal) {
  const name = heroOf(ME), track = MODES.duello.track, a = 0.32 * Math.sin(now * 0.35) + 2.75, R = 3.55;
  if (!world.needHero(name)) return;
  const clips = world.heroClips(name), T = clips.faceoff.duration, t = (now * 0.75) % (2 * T), c = lookAt([R * Math.sin(a), 1.28, -R * Math.cos(a)], [0, 0.98, 0], H * 0.92, H * 0.43);
  world.drawWorld({ track, cfg: DEFAULT_CONFIG, s: 6, now, dt: dtReal, cam: c, W, H, px: Math.min(devicePixelRatio || 1, sharp), roll: 0, feet: H * 0.8, yaw: c.yaw, horizon: c.cy + (c.F * c.fy) / Math.hypot(c.fx, c.fz),
    actors: [{ key: 'stage', name, x: 0, y: 0, floor: 0, d: 0, rot: 0, clip: 'faceoff', time: t < T ? t : 2 * T - t, tint: [0.37, 0.92, 0.83], ring: true }], obstacles: [], shots: [], clouds: [], fall: 0, mist: [60, 0], cut: Infinity, corner: null, speed: 0, below: 0 });
  ctx.clearRect(0, 0, W, H);
}
function speedLines(now, k, cy) { // le linee di velocità dei manga: cunei bianchi dai bordi verso il punto di fuga
  const n = Math.floor(now * 18), R = Math.hypot(W, H) * 0.62; let q = (n * 7919) % 233280;
  const rnd = () => (q = (q * 9301 + 49297) % 233280) / 233280;
  ctx.fillStyle = `rgba(255,252,240,${0.16 + 0.34 * k})`; ctx.beginPath();
  for (let i = 0; i < 22; i++) { const a = rnd() * 6.283, w = 0.006 + rnd() * 0.014, r = R * (0.62 + rnd() * 0.3 - 0.12 * k); ctx.moveTo(W / 2 + Math.cos(a) * r, cy + Math.sin(a) * r); ctx.lineTo(W / 2 + Math.cos(a - w) * R * 1.5, cy + Math.sin(a - w) * R * 1.5); ctx.lineTo(W / 2 + Math.cos(a + w) * R * 1.5, cy + Math.sin(a + w) * R * 1.5); }
  ctx.fill();
}

// Vista a sagome. Un blocco della scena (sceneOf) disegnato così com'è: le sue misure sono quelle delle regole.
const BOX_COLOR = { low: '#f59e0b', high: '#22d3ee', wall: '#94a3b8', van: '#94a3b8', me: '#5eead4', rival: '#f472b6', ramp: '#a3e635', cloud: '#cbd5e1' };
const BOX_NAME = { low: 'barriera', high: 'portale', wall: 'muro', me: 'io', rival: 'rivale', ramp: 'rampa' };
function drawShape(e, s, near, alpha = 1) {
  const b = e.box, d0 = Math.max(b.s0 - s, near + 0.3), d1 = b.s1 - s;
  if (d1 <= d0) return;
  const color = e.kind === 'shot' ? (e.mine ? '#e2e8f0' : '#ef4444') : BOX_COLOR[e.sub] ?? '#e879f9';
  const P = (x, y, d) => proj(x, y, d), ga = ctx.globalAlpha;
  const face = (pts, f, a) => { ctx.globalAlpha = ga * alpha * a; quad(pts, f); };
  const base = levelAt(match.track, null, b.s0);
  if (b.y0 > base + 0.05 && e.kind !== 'runner') face([P(b.x0, b.y0 - (b.y0 - base), d0), P(b.x1, base, d0), P(b.x1, base, d1), P(b.x0, base, d1)], '#000', 0.35); // sospeso: l'impronta a terra
  const camX = cam3 ? cam3.x - bendX(d0) : view.camX;
  if (eyeAbove(b.y1, d0)) face([P(b.x0, b.y1, d0), P(b.x1, b.y1, d0), P(b.x1, b.y1, d1), P(b.x0, b.y1, d1)], shade(color, 1.25), 0.5);
  else face([P(b.x0, b.y0, d0), P(b.x1, b.y0, d0), P(b.x1, b.y0, d1), P(b.x0, b.y0, d1)], shade(color, 0.5), 0.5);
  if (camX < b.x0) face([P(b.x0, b.y0, d0), P(b.x0, b.y1, d0), P(b.x0, b.y1, d1), P(b.x0, b.y0, d1)], shade(color, 0.7), 0.5);
  if (camX > b.x1) face([P(b.x1, b.y0, d0), P(b.x1, b.y1, d0), P(b.x1, b.y1, d1), P(b.x1, b.y0, d1)], shade(color, 0.7), 0.5);
  const n = [P(b.x0, b.y0, d0), P(b.x1, b.y0, d0), P(b.x1, b.y1, d0), P(b.x0, b.y1, d0)], fr = [P(b.x0, b.y0, d1), P(b.x1, b.y0, d1), P(b.x1, b.y1, d1), P(b.x0, b.y1, d1)];
  face(n, color, e.kind === 'runner' ? 0.4 : 0.38);
  ctx.globalAlpha = ga * alpha; ctx.strokeStyle = e.solid ? color : shade(color, 0.7); ctx.lineWidth = Math.max(1, n[0].k * 0.035); ctx.setLineDash(e.solid ? [] : [6, 5]);
  ctx.beginPath();
  for (const q of [n, fr]) { q.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y))); ctx.closePath(); }
  for (let i = 0; i < 4; i++) { ctx.moveTo(n[i].x, n[i].y); ctx.lineTo(fr[i].x, fr[i].y); }
  ctx.stroke(); ctx.setLineDash([]);
  if (e.shield) { const c = P((b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2, d0); ctx.strokeStyle = '#60a5fa'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(c.x, c.y, c.k * 1.05, 0, 7); ctx.stroke(); }
  const wpx = n[1].x - n[0].x;
  if (wpx > 46 && e.kind !== 'runner') { // da vicino: il nome e le misure (larghezza × altezza × lunghezza, in metri)
    const f2 = (v) => String(+v.toFixed(2)).replace('.', ',');
    ctx.globalAlpha = ga; ctx.font = `700 ${Math.min(13, wpx * 0.13)}px system-ui`; ctx.textAlign = 'center'; ctx.textBaseline = 'bottom'; ctx.fillStyle = '#fff';
    ctx.fillText(`${BOX_NAME[e.sub] ?? e.sub} ${f2(b.x1 - b.x0)}×${f2(b.y1 - b.y0)}×${f2(b.s1 - b.s0)}`, (n[0].x + n[1].x) / 2, n[3].y - 3);
  }
  ctx.globalAlpha = ga;
}

// Un tratto di strada di SEG metri. La strada si disegna a tratti, dal più lontano al più vicino insieme agli
// ostacoli: così un tratto vicino copre quello che gli sta dietro.
function drawSegment(m, a, b, s, turn) {
  const track = match.track, odd = ((Math.floor(m / 8) % 2) + 2) % 2, bb = b + 0.15, g = gradeAt(track, m + SEG / 2);
  if (fallAt(track, m + SEG / 2)) { // caduta libera: al posto della strada, la parete lungo cui si precipita
    quad([proj(-GROUND_HALF, 0, a), proj(GROUND_HALF, 0, a), proj(GROUND_HALF, 0, bb), proj(-GROUND_HALF, 0, bb)], odd ? '#3b3531' : '#332e2a');
    quad([proj(-ROAD_HALF, 0, a), proj(ROAD_HALF, 0, a), proj(ROAD_HALF, 0, bb), proj(-ROAD_HALF, 0, bb)], odd ? '#57534e' : '#4a4642');
    for (const e of [-ROAD_HALF, -LANE_W / 2, LANE_W / 2, ROAD_HALF]) { const p0 = proj(e, 0, a), p1 = proj(e, 0, bb); ctx.strokeStyle = Math.abs(e) > 1 ? '#5eead4' : '#ffffff33'; ctx.lineWidth = Math.abs(e) > 1 ? 2 : 1; ctx.beginPath(); ctx.moveTo(p0.x, p0.y); ctx.lineTo(p1.x, p1.y); ctx.stroke(); }
    return;
  }
  const sa = Math.max(m, s + a) + 0.001, sb = Math.min(m + SEG, s + b) - 0.001; // i livelli ai due capi del tratto
  const base = levelAt(track, null, sa);
  // il terreno ai lati della strada (non sopra: coprirebbe le corsie ribassate più lontane)
  for (const e of [-1, 1]) quad([proj(e * GROUND_HALF, base, a), proj(e * ROAD_HALF, base, a), proj(e * ROAD_HALF, base, bb), proj(e * GROUND_HALF, base, bb)], odd ? '#0d1530' : '#0a0f1f');
  const tint = (g > 0.01 ? ['#3b2f2a', '#33291f'] : g < -0.01 ? ['#1e3a4a', '#1a3340'] : ['#1e293b', '#1b2536'])[odd];
  const L = [0, 1, 2].map((l) => ({ l, ya: levelAt(track, l, sa), yb: levelAt(track, l, sb) }));
  const x0 = (l) => (l === 0 ? -ROAD_HALF : laneX(l) - LANE_W / 2), x1 = (l) => (l === 2 ? ROAD_HALF : laneX(l) + LANE_W / 2);
  for (const q of [...L].sort((p, r) => p.ya + p.yb - r.ya - r.yb)) { // dal piano più basso al più alto
    const rel = (q.ya + q.yb) / 2 - base;
    const col = q.yb > q.ya + 0.01 ? (odd ? '#3f6212' : '#4d7c0f') : rel > 0.05 ? shade(tint, 1.45) : rel < -0.05 ? shade(tint, 0.6) : tint; // verde: scivolo
    quad([proj(x0(q.l), q.ya, a), proj(x1(q.l), q.ya, a), proj(x1(q.l), q.yb, bb), proj(x0(q.l), q.yb, bb)], col);
    const zone = zoneAt(track, q.l, m + SEG / 2);
    if (zone) { // striscia veloce: azzurra con le frecce; terreno lento: fango
      const fast = zone.mult > 1, X = laneX(q.l), w = LANE_W * 0.46;
      quad([proj(X - w, q.ya, a), proj(X + w, q.ya, a), proj(X + w, q.yb, bb), proj(X - w, q.yb, bb)], fast ? (odd ? '#0891b2' : '#06b6d4') : (odd ? '#713f12' : '#854d0e'));
      if (fast && m - s > a) { const d = m - s, p0 = proj(X - w * 0.7, q.ya, d), p1 = proj(X, q.ya, d + 1.6), p2 = proj(X + w * 0.7, q.ya, d); ctx.strokeStyle = '#ecfeff'; ctx.lineWidth = Math.max(1.5, p0.k * 0.1); ctx.lineJoin = 'round'; ctx.beginPath(); ctx.moveTo(p0.x, p0.y); ctx.lineTo(p1.x, p1.y); ctx.lineTo(p2.x, p2.y); ctx.stroke(); }
    }
  }
  // pareti fra piani diversi: si vede solo quella rivolta verso la visuale
  const out = { ya: base, yb: base };
  for (const [X, lf, rt] of [[-ROAD_HALF, out, L[0]], [-LANE_W / 2, L[0], L[1]], [LANE_W / 2, L[1], L[2]], [ROAD_HALF, L[2], out]]) {
    if (Math.abs(lf.ya - rt.ya) < 0.02 && Math.abs(lf.yb - rt.yb) < 0.02) continue;
    const leftHigher = lf.ya + lf.yb > rt.ya + rt.yb;
    if (leftHigher ? view.camX <= X : view.camX >= X) continue;
    quad([proj(X, lf.ya, a), proj(X, lf.yb, bb), proj(X, rt.yb, bb), proj(X, rt.ya, a)], odd ? '#64748b' : '#566377');
  }
  if (turn && m + SEG > turn.s - match.cfg.turn.zone) lifted(base, () => { // zona riservata alla svolta
    quad([proj(-ROAD_HALF, 0, a), proj(ROAD_HALF, 0, a), proj(ROAD_HALF, 0, bb), proj(-ROAD_HALF, 0, bb)], '#fde04733');
    if (m % 8 === 0) { const d = m - s, p0 = proj(-turn.dir * 0.9, 0, d), p1 = proj(turn.dir * 0.9, 0, d + 0.9), p2 = proj(-turn.dir * 0.9, 0, d + 1.8); ctx.strokeStyle = '#fde047'; ctx.lineWidth = Math.max(1.5, p0.k * 0.12); ctx.beginPath(); ctx.moveTo(p0.x, p0.y); ctx.lineTo(p1.x, p1.y); ctx.lineTo(p2.x, p2.y); ctx.stroke(); }
  });
  for (const [e, q] of [[-ROAD_HALF, L[0]], [ROAD_HALF, L[2]]]) { const p0 = proj(e, q.ya, a), p1 = proj(e, q.yb, bb); ctx.strokeStyle = '#5eead4'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(p0.x, p0.y); ctx.lineTo(p1.x, p1.y); ctx.stroke(); }
  if (m % 8 === 0 && m - s + 3 > a) for (const [e, lf, rt] of [[-LANE_W / 2, L[0], L[1]], [LANE_W / 2, L[1], L[2]]]) {
    if (Math.abs(lf.ya - rt.ya) > 0.02 || Math.abs(lf.yb - rt.yb) > 0.02) continue; // fra due piani diversi c'è la parete, non la linea
    const p0 = proj(e, lf.ya, Math.max(a, m - s)), p1 = proj(e, lf.ya + (lf.yb - lf.ya) * 0.75, m - s + 3);
    ctx.strokeStyle = '#ffffff55'; ctx.lineWidth = Math.max(1, p0.k * 0.05); ctx.beginPath(); ctx.moveTo(p0.x, p0.y); ctx.lineTo(p1.x, p1.y); ctx.stroke();
  }
  if (m % 16 === 0 && m - s > a) for (const e of [-1, 1]) { // paletti ai bordi: danno il senso della velocità e della pendenza
    const p0 = proj(e * (ROAD_HALF + 0.5), base, m - s), p1 = proj(e * (ROAD_HALF + 0.5), base + 1.1, m - s);
    ctx.strokeStyle = '#94a3b8'; ctx.lineWidth = Math.max(1, p0.k * 0.08); ctx.beginPath(); ctx.moveTo(p0.x, p0.y); ctx.lineTo(p1.x, p1.y); ctx.stroke();
  }
}

function render(now, dtReal, p = ME) {
  const me = match.runners[p], s = me.s, track = match.track;
  terrain.s = s; terrain.h = heightAt(track, s); terrain.lat = latAt(track, s); terrain.head = headAt(track, s);
  // Caduta libera: stessa pista, altra prospettiva. Si guarda giù lungo la parete: il punto di fuga scende verso
  // il centro dello schermo. Entra in 15 metri, esce negli ultimi 30 (la visuale si rialza prima di toccare terra).
  const fz = fallAt(track, s), nextFall = track.falls.find((z) => z.s > s), fallLeft = fz ? fz.s + fz.len - s : 0;
  // nel tempo, non nello spazio: la visuale si china in circa mezzo secondo dopo il lancio e si rialza prima di toccare terra
  cam.fall += ((fz && fallLeft > 22 ? 1 : 0) - cam.fall) * Math.min(1, dtReal * 4);
  fallK = cam.fall * cam.fall * (3 - 2 * cam.fall);
  // più si va forte più la visuale si allontana; dopo un urto si stringe
  cam.zoom += (1 - 0.14 * clamp(speedOf(match, me) / match.cfg.cruise - 1, -0.4, 1.2) - cam.zoom) * Math.min(1, dtReal * 2.5);
  cam.roll += ((me.x - me.lane) * 0.05 - cam.roll) * Math.min(1, dtReal * 10); // si inclina verso la corsia in cui si va
  view.horizon = H * (view.h0 + 0.2 * fallK); view.camH = (view.feet - view.horizon) / (view.k0 * cam.zoom);
  const low = solo() && p === ME; // Moris: la visuale è vicina, quindi segue il personaggio in tutto
  view.camX += (laneX(ease(me.x)) * (low ? LOW_VIEW.followX : 0.72) - view.camX) * Math.min(1, dtReal * (low ? 16 : 9));
  const myGround = groundOf(match, me); // la visuale segue il piano su cui si corre e, un po', il salto
  // in un volo lungo (dirupo) scende insieme al corridore, senza lasciarlo uscire dall'inquadratura
  view.camY += (Math.max(myGround + (me.y - myGround) * (low ? LOW_VIEW.followY : 0.45), me.y - 3) - view.camY) * Math.min(1, dtReal * (low ? 14 : 8));
  cam3 = null;
  if (low) aimCamera(me, dtReal);
  cur.rot *= Math.exp(-dtReal * 6);
  if (low && three()) return renderWorld(me, now, dtReal);
  ctx.fillStyle = '#1e1b4b'; ctx.fillRect(0, 0, W, H);
  ctx.save(); ctx.translate(W / 2, view.feet); ctx.rotate(cur.rot + cam.roll); ctx.translate(-W / 2, -view.feet);

  const sky = ctx.createLinearGradient(0, -H * 0.2, 0, view.horizon);
  sky.addColorStop(0, '#0b1026'); sky.addColorStop(0.6, '#3730a3'); sky.addColorStop(1, '#f472b6');
  ctx.fillStyle = sky; ctx.fillRect(-W, -H, W * 3, H + view.horizon);
  ctx.fillStyle = '#fde68a'; ctx.beginPath(); ctx.arc(W * 0.7 - terrain.head * W * 0.9 - (cam3 ? cam3.yaw * cam3.F : 0), view.horizon - H * 0.03, W * 0.09, 0, 7); ctx.fill(); // il sole si sposta quando la strada gira
  ctx.fillStyle = '#0a0f1f'; ctx.fillRect(-W, view.horizon, W * 3, H * 2);
  if (fallK > 0) { // sotto di sé: l'aria e, in fondo, il terreno che si avvicina
    ctx.globalAlpha = fallK;
    const air = ctx.createRadialGradient(W / 2, view.horizon, 0, W / 2, view.horizon, H * 0.8);
    air.addColorStop(0, '#7dd3fc'); air.addColorStop(0.35, '#0e7490'); air.addColorStop(1, '#082f49');
    ctx.fillStyle = air; ctx.fillRect(-W, -H, W * 3, H * 3);
    const rad = W * 0.55 * (30 / (fallLeft + 30));
    ctx.fillStyle = '#14532d'; ctx.beginPath(); ctx.ellipse(W / 2, view.horizon, rad * 1.6, rad, 0, 0, 7); ctx.fill();
    ctx.fillStyle = '#1e293b'; ctx.fillRect(W / 2 - rad * 0.22, view.horizon - rad, rad * 0.44, rad * 2);
    ctx.globalAlpha = 1;
  }

  const turn = track.turns[me.turnIdx], near = -CAM_BACK + (cam3 ? 2 : 0.8);
  const cut = turn && !me.turned ? turn.s - s : Infinity; // oltre la curva non si vede finché non si svolta
  let far = Math.min(FAR, cut, track.length - s + 12);
  // oltre il bordo non si vede finché non ci si butta; in caduta il terreno compare solo alla fine
  if (fz) far = Math.min(far, fallLeft + FAR * (1 - fallK));
  else if (nextFall) far = Math.min(far, nextFall.s - s);
  const fog = match.t < me.fogUntil ? clamp(Math.min(match.t - (me.fogUntil - CARDS.nebbia.duration), me.fogUntil - match.t) / 0.4, 0, 1) : 0;
  if (fog > 0) far = Math.min(far, CARDS.nebbia.dist + (FAR - CARDS.nebbia.dist) * (1 - fog));
  // nella visuale bassa il corridore è un po' trasparente: così non nasconde quello che ha davanti nella sua corsia
  const bx = boxes() && p === ME;
  const items = bx ? [] : [{ d: 0, draw: () => { if (solo() && p === ME) ctx.globalAlpha = 0.6; drawRunner(me, now, dtReal); ctx.globalAlpha = 1; } }];
  if (bx) for (const e of sceneOf(match, p, s + near, s + far)) {
    if (e.kind === 'zone' || e.kind === 'gate' || e.kind === 'finish') continue; // strisce, svolta e traguardo restano disegnati sulla strada
    if (e.kind === 'runner' && e.pose === 'out') continue;
    const d = e.box.s0 - s; if (e.box.s1 - s < near + 0.4 || d > far) continue;
    if (e.kind === 'cloud' && s >= e.box.s0) continue; // dentro la nuvola: la vedo come nebbia, non come blocco
    const hint = (e.kind === 'obstacle' || e.kind === 'trap') && e.sub !== 'wall' && e.sub !== 'van' && d > 1; // la striscia a terra che annuncia il gesto
    items.push({ d: e.kind === 'runner' ? (e.box.s0 + e.box.s1) / 2 - s + (e.sub === 'me' ? 0 : 0.002) : d + (e.kind === 'shot' ? 0.001 : 0), draw: () => {
      if (hint) lifted(e.box.y0 - (e.sub === 'high' ? 1 : 0), () => quad([proj(e.box.x0, 0, Math.max(d - 7, 0.3)), proj(e.box.x1, 0, Math.max(d - 7, 0.3)), proj(e.box.x1, 0, Math.max(d, 0.3)), proj(e.box.x0, 0, Math.max(d, 0.3))], BOX_COLOR[e.sub] + '55'));
      drawShape(e, s, near, e.kind === 'cloud' ? 0.9 : e.kind === 'trap' && !e.solid ? 0.4 : 1);
      if (e.kind === 'runner') { // dentro la sagoma, il personaggio: si vede se il modello sta nelle misure delle regole
        const r = match.runners[e.sub === 'me' ? p : 1 - p];
        drawHero(r, now, laneX(ease(r.x)), r.s - s, isStunned(match, r));
      }
    } });
  }
  const zoneTurn = turn && !me.turned ? turn : null;
  // Moris: il rivale corre sulla stessa strada e lo si vede quando è a portata di sguardo, davanti o appena dietro.
  // È solo un'immagine: non ci si urta. Il corpo rosa lo distingue da me.
  if (solo() && p === ME && !bx) {
    const rv2 = match.runners[RV], dR = rv2.s - s;
    if (!rv2.dead && rv2.finished === null && dR > near + 0.6 && dR < far) items.push({ d: dR + 0.002, draw: () => {
      const mine = pose; pose = VIEWS[1].pose;
      drawRunner(rv2, now, dtReal, dR, '#f472b6');
      pose = mine;
    } });
  }
  for (let m = Math.floor((s + near) / SEG) * SEG; m < s + far; m += SEG) {
    const a = Math.max(near, m - s), b = Math.min(far, m + SEG - s);
    if (b > a) items.push({ d: b - 0.001, draw: () => drawSegment(m, a, b, s, zoneTurn) });
  }
  const visible = (d, len = 0) => d + len > 0.3 && d < far; // ciò che è alle spalle non si disegna
  if (!bx) for (const o of track.obstacles) { const d = o.s - s; if (visible(d, o.len)) items.push({ d, draw: () => lifted(levelAt(track, o.lane, o.s + 0.01), () => drawEnv(o, d)) }); }
  for (const tr of match.traps) {
    if (tr.target !== p || bx) continue;
    const d = tr.s - s; if (!visible(d, tr.len)) continue;
    const active = match.t >= tr.activeAt;
    items.push({ d: d - 0.01, draw: () => {
      ctx.globalAlpha = active ? 1 : 0.35 + 0.2 * Math.sin(now * 25);
      const glow = tr.lethal ? '#f43f5e' : '#e879f9';
      for (let l = 0; l < 3; l++) {
        if (tr.lane !== null && tr.lane !== l) continue;
        LIFT = levelAt(track, l, tr.s + 0.01);
        quad([proj(laneX(l) - LANE_W / 2, 0, Math.max(d - 1, 0.2)), proj(laneX(l) + LANE_W / 2, 0, Math.max(d - 1, 0.2)), proj(laneX(l) + LANE_W / 2, 0, d + tr.len + 1), proj(laneX(l) - LANE_W / 2, 0, d + tr.len + 1)], glow + '66');
        drawEnv({ kind: tr.kind, lane: l, len: tr.len }, d);
      }
      ctx.globalAlpha = 1; LIFT = 0;
    } });
  }
  // Duello: i colpi in volo si vedono sulla strada, i miei che vanno avanti e i suoi che arrivano da dietro
  for (const k of match.shots ?? []) {
    const d = k.s - s; if (bx || d < near + 0.6 || d > far) continue;
    items.push({ d: d + 0.001, draw: () => lifted(levelAt(track, Math.round(k.x), k.s), () => {
      const X = laneX(k.x), g0 = proj(X, 0, d), kk = g0.k, foe = k.target === p;
      ctx.fillStyle = '#0008'; ctx.beginPath(); ctx.ellipse(g0.x, g0.y, kk * 0.45, kk * 0.12, 0, 0, 7); ctx.fill();
      if (k.card === 'placcatore') {
        const ph = Math.sin(now * 22) * 0.2 * kk;
        ctx.strokeStyle = '#7f1d1d'; ctx.lineWidth = 0.15 * kk; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(g0.x - 0.14 * kk, g0.y - 0.45 * kk); ctx.lineTo(g0.x - 0.14 * kk + ph, g0.y); ctx.moveTo(g0.x + 0.14 * kk, g0.y - 0.45 * kk); ctx.lineTo(g0.x + 0.14 * kk - ph, g0.y); ctx.stroke();
        ctx.fillStyle = foe ? '#ef4444' : '#f87171'; ctx.beginPath(); ctx.roundRect(g0.x - 0.42 * kk, g0.y - 1.45 * kk, 0.84 * kk, 1.05 * kk, 0.16 * kk); ctx.fill();
        ctx.fillStyle = '#1f2937'; ctx.beginPath(); ctx.arc(g0.x, g0.y - 1.62 * kk, 0.22 * kk, 0, 7); ctx.fill();
      } else if (k.card !== 'palla') { // gli altri colpi: un disco con il simbolo della carta e una scia
        const b = proj(X, 0.9, d), br = b.k * 0.5, tail = proj(X, 0.9, d - 3);
        ctx.globalAlpha = k.card === 'fantasma' ? 0.7 : 1;
        ctx.strokeStyle = foe ? '#fca5a588' : '#e0f2fe88'; ctx.lineWidth = br * 0.9; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(tail.x, tail.y); ctx.lineTo(b.x, b.y); ctx.stroke();
        ctx.fillStyle = foe ? '#7f1d1d' : '#0f172a'; ctx.strokeStyle = foe ? '#f87171' : '#e2e8f0'; ctx.lineWidth = Math.max(1.5, b.k * 0.07);
        ctx.beginPath(); ctx.arc(b.x, b.y, br, 0, 7); ctx.fill(); ctx.stroke();
        if (br > 4) { ctx.font = `${br * 1.2}px system-ui`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = '#fff'; ctx.fillText(GLYPH[k.card], b.x, b.y + br * 0.06); }
        ctx.globalAlpha = 1;
      } else {
        const b = proj(X, 0.8, d), br = b.k * 0.42, tail = proj(X, 0.8, d - 2.5);
        ctx.strokeStyle = '#e0f2fe88'; ctx.lineWidth = br * 1.2; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(tail.x, tail.y); ctx.lineTo(b.x, b.y); ctx.stroke();
        ctx.fillStyle = foe ? '#fecaca' : '#f8fafc'; ctx.beginPath(); ctx.arc(b.x, b.y, br, 0, 7); ctx.fill();
        ctx.fillStyle = '#bae6fd'; ctx.beginPath(); ctx.arc(b.x - br * 0.25, b.y - br * 0.25, br * 0.45, 0, 7); ctx.fill();
      }
    }) });
  }
  // la nuvola di Nebbia davanti a me: un muro chiaro su tutta la strada, finché non ci entro
  for (const c of match.clouds ?? []) {
    if (bx || c.target !== p || s >= c.s0 || c.s0 - s > far) continue;
    const d0 = c.s0 - s;
    items.push({ d: d0, draw: () => lifted(levelAt(track, null, c.s0), () => box(0, ROAD_HALF * 2, 0, 3.4, d0, 1.5, '#cbd5e1', 0.92)) });
  }
  for (const rp of track.ramps) {
    const d = rp.s - s; if (bx || !visible(d, rp.len)) continue;
    items.push({ d, draw: () => lifted(levelAt(track, rp.lane, rp.s), () => {
      const X = laneX(rp.lane), w = LANE_W * 0.9, dn = Math.max(d, near);
      quad([proj(X - w / 2, 0, dn), proj(X + w / 2, 0, dn), proj(X + w / 2, 1, d + rp.len), proj(X - w / 2, 1, d + rp.len)], '#a3e635');
      quad([proj(X - w / 2, 0.5, d + rp.len / 2), proj(X, 0.75, d + rp.len * 0.75), proj(X + w / 2, 0.5, d + rp.len / 2), proj(X, 0.62, d + rp.len * 0.62)], '#365314');
    }) });
  }
  if (turn && !me.turned && cut < FAR) items.push({ d: cut, draw: () => {
    box(0, ROAD_HALF * 2, 0, 2.6, cut, 0.5, '#fde047', 0.9);
    const c = proj(0, 1.3, cut); ctx.fillStyle = '#422006'; ctx.font = `900 ${c.k * 1.8}px system-ui`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(turn.dir > 0 ? '»»' : '««', c.x, c.y);
  } });
  if (picking()) for (const k of track.pickups) { // le carte da raccogliere: un disco sospeso sulla corsia, con il simbolo della carta
    const d = k.s - s; if (!visible(d, 1) || me.got.includes(k.id)) continue;
    items.push({ d, draw: () => lifted(levelAt(track, k.lane, k.s), () => {
      const X = laneX(k.lane), g0 = proj(X, 0, d), c = proj(X, 0.95 + 0.12 * Math.sin(now * 5 + k.s), d), rr = c.k * 0.52;
      ctx.fillStyle = '#34d39955'; ctx.beginPath(); ctx.ellipse(g0.x, g0.y, c.k * 0.6, c.k * 0.2, 0, 0, 7); ctx.fill();
      ctx.fillStyle = '#052e2b'; ctx.strokeStyle = '#6ee7b7'; ctx.lineWidth = Math.max(1.5, c.k * 0.08);
      ctx.beginPath(); ctx.arc(c.x, c.y, rr, 0, 7); ctx.fill(); ctx.stroke();
      if (rr > 5) { ctx.font = `${rr * 1.15}px system-ui`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = '#fff'; ctx.fillText(GLYPH[k.card], c.x, c.y + rr * 0.06); }
    }) });
  }
  const fd = track.length - s;
  if (visible(fd, 2)) items.push({ d: fd - 0.002, draw: () => lifted(levelAt(track, null, track.length), () => {
    for (let i = 0; i < 6; i++) for (let j = 0; j < 2; j++) {
      const x0 = -ROAD_HALF + (i * ROAD_HALF) / 3, x1 = x0 + ROAD_HALF / 3;
      quad([proj(x0, 0, fd + j), proj(x1, 0, fd + j), proj(x1, 0, fd + j + 1), proj(x0, 0, fd + j + 1)], (i + j) % 2 ? '#fff' : '#111');
    }
  }) });
  // palla di neve su di me: un bersaglio a terra che mi segue, poi si ferma su una corsia e la palla cade
  for (const k of match.strikes) {
    if (k.target !== p) continue;
    const locked = k.lane !== null, X = laneX(locked ? k.lane : ease(me.x)), fallT = locked ? clamp((match.t - k.lockAt) / (k.hitAt - k.lockAt), 0, 1) : 0;
    const lift = levelAt(track, locked ? k.lane : Math.round(me.x), s), tackle = CARDS[k.card].look === 'tackle';
    const ring = () => {
      const c = proj(X, 0, 0.9), rr = c.k * (0.75 - 0.2 * fallT);
      ctx.strokeStyle = locked ? '#f43f5e' : '#bae6fd'; ctx.lineWidth = Math.max(2, c.k * 0.07); ctx.setLineDash(locked ? [] : [c.k * 0.2, c.k * 0.14]);
      ctx.beginPath(); ctx.ellipse(c.x, c.y, rr, rr * 0.36, 0, 0, 7); ctx.stroke(); ctx.setLineDash([]);
      ctx.fillStyle = locked ? '#f43f5e33' : '#bae6fd22'; ctx.fill();
    };
    if (tackle) { // il Placcatore: una sagoma rossa che arriva di corsa lungo la corsia
      const dT = clamp((k.hitAt - match.t) * 26, 0.8, 70);
      items.push({ d: 0.9, draw: () => lifted(lift, ring) });
      items.push({ d: dT, draw: () => lifted(levelAt(track, locked ? k.lane : Math.round(me.x), s + dT), () => {
        const g0 = proj(X, 0, dT), kk = g0.k, ph = Math.sin(now * 22) * 0.2 * kk;
        ctx.fillStyle = '#0008'; ctx.beginPath(); ctx.ellipse(g0.x, g0.y, kk * 0.45, kk * 0.12, 0, 0, 7); ctx.fill();
        ctx.strokeStyle = '#7f1d1d'; ctx.lineWidth = 0.15 * kk; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(g0.x - 0.14 * kk, g0.y - 0.45 * kk); ctx.lineTo(g0.x - 0.14 * kk + ph, g0.y); ctx.moveTo(g0.x + 0.14 * kk, g0.y - 0.45 * kk); ctx.lineTo(g0.x + 0.14 * kk - ph, g0.y); ctx.stroke();
        ctx.fillStyle = locked ? '#ef4444' : '#f87171'; ctx.beginPath(); ctx.roundRect(g0.x - 0.42 * kk, g0.y - 1.45 * kk, 0.84 * kk, 1.05 * kk, 0.16 * kk); ctx.fill();
        ctx.fillStyle = '#1f2937'; ctx.beginPath(); ctx.arc(g0.x, g0.y - 1.62 * kk, 0.22 * kk, 0, 7); ctx.fill();
      }) });
      continue;
    }
    items.push({ d: 0.9, draw: () => lifted(lift, () => {
      ring();
      const b = proj(X, 1 + 7 * (1 - fallT * fallT), 0.9), br = b.k * 0.5;
      ctx.fillStyle = '#f8fafc'; ctx.beginPath(); ctx.arc(b.x, b.y, br, 0, 7); ctx.fill();
      ctx.fillStyle = '#bae6fd'; ctx.beginPath(); ctx.arc(b.x - br * 0.25, b.y - br * 0.25, br * 0.45, 0, 7); ctx.fill();
    }) });
  }
  if (p === RV && match.runners[ME].hand.some((c) => CARDS[c.card].family === 'trap')) { // dove cadrebbe adesso la mia Barriera o il mio Portale
    const dM = match.cfg.cruise * streakOf(match, me) * 3;
    if (dM < far) items.push({ d: dM - 0.003, draw: () => lifted(levelAt(track, null, s + dM), () => quad([proj(-ROAD_HALF, 0, dM), proj(ROAD_HALF, 0, dM), proj(ROAD_HALF, 0, dM + 2.5), proj(-ROAD_HALF, 0, dM + 2.5)], '#e879f988')) });
  }
  items.sort((a, b) => b.d - a.d);
  for (const it of items) it.draw();
  if (fog > 0) { // nebbia: oltre i 15 metri non si vede niente
    const y0 = proj(0, 0, CARDS.nebbia.dist).y, y1 = proj(0, 0, 5).y, g = ctx.createLinearGradient(0, y0 - 6, 0, y1);
    g.addColorStop(0, '#cbd5e1'); g.addColorStop(1, '#cbd5e100');
    ctx.globalAlpha = fog; ctx.fillStyle = '#cbd5e1'; ctx.fillRect(-W, -H, W * 3, H + y0 - 5); ctx.fillStyle = g; ctx.fillRect(-W, y0 - 6, W * 3, y1 - y0 + 6); ctx.globalAlpha = 1;
  }
  fx.bolts = fx.bolts.filter((b) => now < b.until);
  for (const b of fx.bolts) { // fulmine: un istante, in una corsia
    if (b.p !== p) continue;
    const g0 = proj(laneX(b.lane), groundOf(match, me), 0);
    ctx.strokeStyle = '#fef9c3'; ctx.lineWidth = Math.max(3, g0.k * 0.16); ctx.lineJoin = 'miter'; ctx.shadowColor = '#fde047'; ctx.shadowBlur = 18;
    ctx.beginPath(); ctx.moveTo(g0.x + g0.k * 0.5, -10);
    for (let i = 1; i <= 6; i++) ctx.lineTo(g0.x + (i % 2 ? -1 : 1) * g0.k * 0.28 * (1 - i / 7), g0.y * (i / 6));
    ctx.stroke(); ctx.shadowBlur = 0;
    ctx.fillStyle = '#fde04766'; ctx.beginPath(); ctx.ellipse(g0.x, g0.y, g0.k * 0.7, g0.k * 0.25, 0, 0, 7); ctx.fill();
  }

  if (fallK > 0.3 || me.mods.some((e) => e.mult > 1 && match.t < e.until)) { // scie durante il Buff e in caduta
    ctx.strokeStyle = '#ffffff66'; ctx.lineWidth = 2;
    for (let i = 0; i < 10; i++) { const x = ((i * 97 + now * 900) % (W * 1.2)) - W * 0.1, y = (i * 53) % H; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + (x - W / 2) * 0.12, y + (y - view.horizon) * 0.12); ctx.stroke(); }
  }
  ctx.restore();
  if (duel() && p === ME) drawEdges(me, now);
  if (p === ME && fx.flash > 0.02) { ctx.globalAlpha = fx.flash * 0.45; ctx.fillStyle = fx.flashColor; ctx.fillRect(0, 0, W, H); ctx.globalAlpha = 1; fx.flash *= Math.exp(-dtReal * 7); }
}

// Duello: i segni sul bordo. Tre colonne, una per corsia. In alto il rivale quando è davanti e troppo lontano per
// vederlo bene; in basso quando è dietro. Più è vicino, più il segno è grande. Un colpo in arrivo è un segno rosso
// in basso nella sua corsia, che lampeggia: acceso pieno se è la corsia in cui sono.
function drawEdges(me, now) {
  const rv2 = match.runners[RV], dR = rv2.s - me.s, u = W / 100;
  const col = (x) => W / 2 + (x - 1) * W * 0.18, yTop = H * 0.15, yBot = H - 31 * u;
  const tri = (x, y, r, up, color) => { ctx.fillStyle = color; ctx.beginPath(); ctx.moveTo(x, y + (up ? -r : r)); ctx.lineTo(x - r, y + (up ? r * 0.7 : -r * 0.7)); ctx.lineTo(x + r, y + (up ? r * 0.7 : -r * 0.7)); ctx.closePath(); ctx.fill(); };
  const label = (x, y, text, color) => { ctx.font = `800 ${3.2 * u}px system-ui`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineWidth = 3; ctx.strokeStyle = '#020617'; ctx.strokeText(text, x, y); ctx.fillStyle = color; ctx.fillText(text, x, y); };
  if (!rv2.dead && rv2.finished === null) {
    const near = 1 - Math.min(1, Math.abs(dR) / 120), r = (2 + 2.6 * near) * u, x = col(ease(rv2.x));
    if (dR > 35) { tri(x, yTop, r, true, '#f472b6'); label(x, yTop + r + 2.4 * u, `${Math.round(dR)} m`, '#fbcfe8'); }
    else if (dR < -0.5) { tri(x, yBot, r, false, '#f472b6'); label(x, yBot - r - 2.4 * u, `${Math.round(-dR)} m`, '#fbcfe8'); }
  }
  for (const k of match.shots ?? []) {
    if (k.target !== ME || k.passed || DUEL_CARDS[k.card].back) continue; // quello che mi viene incontro lo vedo sulla strada
    const mineLane = Math.round(k.x) === Math.round(me.x), blink = Math.floor(now * 12) % 2, x = col(k.x), r = (3.2 + (mineLane ? 1.4 : 0)) * u;
    ctx.globalAlpha = mineLane ? (blink ? 1 : 0.55) : 0.6;
    tri(x, yBot + 5.5 * u, r, true, '#f43f5e'); tri(x, yBot + 5.5 * u + r * 1.1, r, true, '#f43f5e');
    ctx.globalAlpha = 1;
    label(x, yBot + 5.5 * u - r - 2.2 * u, GLYPH[k.card], '#fff');
  }
}

// ───────── Ciclo ─────────
function frame(ms) {
  const now = ms / 1000, dtReal = Math.min(0.1, now - last || 0);
  last = now;
  if (!view || W !== app.clientWidth || H !== app.clientHeight) resize();
  if (match && phase !== 'deck') {
    if (net.on && phase === 'count') { // in rete il via lo dà l'orologio del server, uguale per i due
      const left = (net.startAt - serverNow()) / 1000;
      if (left > 0) $('count').textContent = Math.ceil(Math.min(3, left)); else { show('race'); toast('Via!', '#5eead4'); }
    }
    if (net.on && phase === 'race') {
      net.delay = clamp(Math.ceil(net.rtt * 0.06) + 5, 6, 45); // di quanto mostro il rivale in ritardo: il tempo che i suoi comandi impiegano ad arrivare
      sessionAdvance(net.ses, Math.floor((serverNow() - net.startAt) * 0.06));
      onEvents(sessionEvents(net.ses, net.delay), now);
      if (match.over && !net.overAt) net.overAt = now;
      if (net.result || (net.overAt && now > net.overAt + 5)) finish();
    } else if (phase === 'race') {
      acc += dtReal * opts.tempo;
      while (acc >= match.cfg.dt && !match.over) {
        for (const a of botActions(match, RV, bot)) act(match, RV, a);
        step(match);
        acc -= match.cfg.dt;
      }
      onEvents(drainEvents(match), now);
      if (match.over && now >= endTimer) finish();
    }
    if (!solo() && (rv.width < 4 || !VIEWS[1].W)) resize(); // nella Moris il riquadro del rivale non c'è: rifare la visuale a ogni fotogramma la azzererebbe
    render(now, dtReal, ME);
    // la visuale del rivale, in piccolo. In rete la disegno com'era qualche istante fa: è il suo passato certo,
    // non la previsione di dove sarebbe senza i comandi che devono ancora arrivare.
    if (!solo()) {
      const live = match;
      if (net.on) match = sessionView(net.ses, net.delay);
      use(1); render(now, dtReal, RV); use(0);
      match = live;
    }
    updateHud(now);
  }
  if (phase === 'deck') { if (world.state === 'ready') renderStage(now, dtReal); else { ctx.fillStyle = '#0b1026'; ctx.fillRect(0, 0, W, H); } }
  requestAnimationFrame(frame);
}

rivalDeck = randomDeck();
$('ver').textContent = DEFAULT_CONFIG.version.replace('runner-', 'versione ');
drawDeckScreen(); drawHeroes();
resize();
loadWorld(); // i modelli si scaricano mentre si guarda il mazzo
requestAnimationFrame(frame);
window.__runner = { world, scene: () => (match ? sceneOf(match, ME) : []), get match() { return match; }, get phase() { return phase; }, act: (a) => runAction(a), playSlot, bench: (n = 100) => { const t0 = performance.now(); for (let i = 0; i < n; i++) render(nowS(), 0); return (performance.now() - t0) / n; }, get ui() { return ui; }, get net() { return net; } };
