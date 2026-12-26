// La città del Runner: tutto ciò che sta ai lati della pista e non viene dai modelli di Codex.
// Qui si costruiscono (dal codice, senza file da scaricare) botteghe, case, incroci, ponteggio, tetti e arredi, e si
// decide cosa c'è in ogni punto della strada. Gli isolati e gli incroci sono in CITY (packages/runner/src/track.ts).
// Misure di una facciata, le stesse dei modelli di Codex: un modulo di 8 metri lungo z, il muro a x = 0 rivolto verso −x.
import { CITY, heightAt } from './core/index.js';

const PI = Math.PI;
export const hex = (c) => { const n = parseInt(c.slice(1), 16); return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]; };
const mul = (c, k) => c.map((v) => v * k);
const INK = '#2a2238';

// ───────── Le botteghe: ognuna c'è una volta sola in tutta la gara (nome, merce in vetrina) ─────────
const SHOPS = {
  caffe: 'GELATERIA dolci,PIZZERIA pane,ENOTECA bottiglie,BAR CENTRALE tazze,RAMEN tazze,CREPERIA dolci,CIOCCOLATO dolci,TÈ E SPEZIE tazze',
  officine: 'GOMMISTA officina,OFFICINA ROSSI officina,BICICLETTE ruote,FERRAMENTA attrezzi,VERNICI barattoli,MOTO ruote,FABBRO attrezzi,ELETTRAUTO officina,RICAMBI barattoli',
  collina: 'ALIMENTARI barattoli,CERAMICHE tazze,TINTORIA vestiti,ERBORISTERIA bottiglie',
  botteghe: 'LIBRERIA libri,GIOCATTOLI giochi,BARBIERE specchi,OTTICA occhiali,OROLOGIAIO orologi,FARMACIA croce,CARTOLERIA libri,ANTIQUARIO orologi,CORNICI quadri,FILATI vestiti',
  piazza: 'HOTEL ITALIA quadri,BANCA croce,MUSEO quadri,POSTE libri,GRAN CAFFÈ tazze,BIBLIOTECA libri',
  musica: 'DISCHI dischi,STRUMENTI chitarre,TATTOO quadri,SKATE SHOP tavole,VINTAGE vestiti,STUDIO 9 dischi,CHITARRE chitarre,POSTER quadri,CUFFIE dischi',
  negozi: 'SCARPE scarpe,MODA vestiti,SNEAKERS scarpe,FOTO quadri,PROFUMI bottiglie,CAPPELLI cappelli,SPORT tavole,BORSE scarpe,GIOIELLI orologi,SARTO vestiti',
  fabbriche: 'PALESTRA attrezzi,BIRRIFICIO bottiglie,LAVANDERIA oblo,BOXE CLUB quadri,TIPOGRAFIA libri,VETRERIA bottiglie,TORREFAZIONE tazze,MODELLISMO giochi',
  teatri: 'CINEMA schermi,TEATRO quadri,SALA GIOCHI schermi,KARAOKE dischi,BOWLING giochi,LOCANDA tazze,MASCHERE cappelli,COSTUMI vestiti',
  arrivo: 'COPPE E TROFEI orologi,BANDIERE quadri,PASTICCERIA dolci,CHIOSCO bottiglie',
};
const WALLS = ['#d9925a', '#e8c48a', '#c96f55', '#8fb0a8', '#e2d3b4', '#b9849a', '#7f9cc0', '#d8a53f', '#a8b57e', '#c98f7a', '#9d8bb5', '#e0b0a0'];
const SIGNS = ['#1f4d4a', '#7c2430', '#22315e', '#30543a', '#5a2d5c', '#b5451f', '#1d1d2b', '#8a5a18'];
const AWN = [['#c8402e', '#fff3dc'], ['#1f6f68', '#fff3dc'], ['#e2a21f', '#fff3dc'], ['#2f4f96', '#fff3dc'], ['#6d3a74', '#f6d9e6'], ['#2f7a3f', '#fff3dc']];

// ───────── L'atlante: insegne, vetrine, finestre, porte, serrande e muri disegnati una volta sola ─────────
function makeAtlas() {
  const cv = document.createElement('canvas'); cv.width = cv.height = 2048;
  const c = cv.getContext('2d'), R = {}; let X = 0, Y = 0, row = 0;
  c.fillStyle = '#fff'; c.fillRect(0, 0, 2048, 2048);
  const put = (name, w, h, draw) => {
    if (X + w > 2048) { X = 0; Y += row; row = 0; }
    if (Y + h > 2048) throw new Error(`atlante pieno: ${name}`);
    c.save(); c.translate(X, Y); c.beginPath(); c.rect(0, 0, w, h); c.clip(); c.lineJoin = 'round'; draw(w, h); c.restore();
    R[name] = [(X + 3) / 2048, (Y + 3) / 2048, (X + w - 3) / 2048, (Y + h - 3) / 2048]; X += w; row = Math.max(row, h);
  };
  const r = (x, y, w, h, col, line = 0) => { c.fillStyle = col; c.fillRect(x, y, w, h); if (line) { c.strokeStyle = INK; c.lineWidth = line; c.strokeRect(x, y, w, h); } };
  const o = (x, y, q, col, line = 0) => { c.beginPath(); c.arc(x, y, q, 0, 7); c.fillStyle = col; c.fill(); if (line) { c.strokeStyle = INK; c.lineWidth = line; c.stroke(); } };
  put('bianco', 32, 32, (w, h) => r(0, 0, w, h, '#fff'));
  const FONT = '"Arial Black", Impact, system-ui, sans-serif';
  let k = 0;
  for (const list of Object.values(SHOPS)) for (const it of list.split(',')) {
    const name = it.slice(0, it.lastIndexOf(' ')), bg = SIGNS[k++ % SIGNS.length];
    put(`i:${name}`, 384, 48, (w, h) => { r(0, 0, w, h, bg); c.strokeStyle = '#f3d79b'; c.lineWidth = 3; c.strokeRect(6, 6, w - 12, h - 12); c.fillStyle = '#fff3d6'; c.font = `900 30px ${FONT}`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(name, w / 2, h / 2 + 2, w - 40); });
  }
  k = 0;
  for (const list of Object.values(SHOPS)) for (const it of list.split(',')) { // le bandiere sporgenti: la prima parola, in verticale
    const name = it.slice(0, it.lastIndexOf(' ')).split(' ')[0], bg = SIGNS[k++ % SIGNS.length]; if (name.length > 8 || name.length < 4) continue;
    put(`b:${name}`, 68, 172, (w, h) => { r(0, 0, w, h, bg); c.strokeStyle = '#f3d79b'; c.lineWidth = 3; c.strokeRect(5, 5, w - 10, h - 10); c.fillStyle = '#fff3d6'; const s = (h - 24) / name.length; c.font = `900 ${Math.min(36, s * 1.12)}px ${FONT}`; c.textAlign = 'center'; c.textBaseline = 'middle'; [...name].forEach((l, i) => c.fillText(l, w / 2, 13 + s * (i + 0.5))); });
  }
  // le vetrine
  const P = ['#e4572e', '#f3a712', '#2e86ab', '#8ac926', '#f6e7cb', '#9b5de5', '#ef476f', '#2a9d8f'];
  const shelf = (w, y) => r(8, y, w - 16, 7, '#6b4a34', 2);
  const goods = {
    libri: (w, h) => { for (const y of [68, 138]) { let x = 14, i = y; while (x < w - 26) { const q = 9 + ((i * 7) % 8), t = 34 + ((i * 11) % 17); r(x, y - t, q, t, P[(i * 5) % 8], 1.5); x += q + 1; i++; } shelf(w, y); } },
    dischi: (w) => { for (let i = 0; i < 8; i++) { const x = 16 + (i % 4) * 58, y = 14 + Math.floor(i / 4) * 66; r(x, y, 48, 48, P[(i * 3 + 1) % 8], 2); o(x + 24, y + 24, 17, '#1d1830'); o(x + 24, y + 24, 6, P[(i + 4) % 8]); } shelf(w, 68); shelf(w, 136); },
    bottiglie: (w) => { for (const y of [66, 136]) { for (let i = 0; i < 11; i++) { const x = 18 + i * 21, q = ['#3f7d4c', '#7c2430', '#d9a441', '#4b7f9e'][(i + y) % 4]; r(x, y - 34, 13, 34, q, 1.5); r(x + 4, y - 50, 5, 17, q, 1); r(x + 1, y - 24, 11, 10, '#f6e7cb'); } shelf(w, y); } },
    barattoli: (w) => { for (const y of [66, 136]) { for (let i = 0; i < 8; i++) { const x = 18 + i * 28; r(x, y - 28, 22, 28, P[(i * 3 + y) % 8], 2); r(x, y - 34, 22, 7, '#cfd6de', 1.5); } shelf(w, y); } },
    dolci: (w) => { for (const y of [70, 138]) { for (let i = 0; i < 6; i++) { const x = 34 + i * 38; o(x, y - 16, 14, ['#f7b7c5', '#8a5a3a', '#fff1d0', '#b7e0c4'][(i + y) % 4], 2); r(x - 14, y - 14, 28, 13, '#d99a5b', 2); o(x, y - 32, 4, '#e4572e', 1); } shelf(w, y); } },
    pane: (w) => { for (const y of [70, 138]) { for (let i = 0; i < 5; i++) { c.beginPath(); c.ellipse(38 + i * 45, y - 14, 19, 13, 0, 0, 7); c.fillStyle = i % 2 ? '#d98f45' : '#e9b35f'; c.fill(); c.strokeStyle = INK; c.lineWidth = 2; c.stroke(); } shelf(w, y); } },
    tazze: (w) => { for (const y of [66, 136]) { for (let i = 0; i < 7; i++) { const x = 20 + i * 32; r(x, y - 22, 18, 22, P[(i * 3 + y) % 8], 2); c.beginPath(); c.arc(x + 20, y - 12, 6, -1.4, 1.4); c.strokeStyle = INK; c.lineWidth = 3; c.stroke(); } shelf(w, y); } },
    vestiti: (w, h) => { r(10, 20, w - 20, 5, '#8c93a3'); for (let i = 0; i < 6; i++) { const x = 32 + i * 38, q = P[(i * 3) % 8]; c.beginPath(); c.moveTo(x - 7, 26); c.lineTo(x - 20, 44); c.lineTo(x - 12, 52); c.lineTo(x - 13, h - 28 - (i % 3) * 14); c.lineTo(x + 13, h - 28 - (i % 3) * 14); c.lineTo(x + 12, 52); c.lineTo(x + 20, 44); c.lineTo(x + 7, 26); c.closePath(); c.fillStyle = q; c.fill(); c.strokeStyle = INK; c.lineWidth = 2; c.stroke(); } },
    scarpe: (w) => { for (const y of [58, 98, 138]) { for (let i = 0; i < 4; i++) { const x = 22 + i * 56, q = P[(i * 3 + y) % 8]; c.beginPath(); c.moveTo(x, y - 24); c.lineTo(x + 14, y - 24); c.lineTo(x + 22, y - 12); c.lineTo(x + 40, y - 9); c.lineTo(x + 40, y - 3); c.lineTo(x, y - 3); c.closePath(); c.fillStyle = q; c.fill(); c.strokeStyle = INK; c.lineWidth = 2; c.stroke(); r(x, y - 5, 40, 5, '#fff'); } shelf(w, y); } },
    giochi: (w) => { o(48, 104, 28, '#ef476f', 3); r(88, 78, 52, 52, '#2e86ab', 3); r(98, 34, 34, 40, '#f3a712', 3); o(190, 108, 24, '#8a5a3a', 3); o(190, 68, 18, '#8a5a3a', 3); o(176, 52, 7, '#8a5a3a', 2); o(204, 52, 7, '#8a5a3a', 2); shelf(w, 134); },
    ruote: (w) => { for (const x of [70, 182]) { o(x, 84, 50, '#1d1830'); o(x, 84, 40, '#f4e3c4'); for (let a = 0; a < 6; a++) { c.beginPath(); c.moveTo(x, 84); c.lineTo(x + 40 * Math.cos(a * 1.05), 84 + 40 * Math.sin(a * 1.05)); c.strokeStyle = '#6b7280'; c.lineWidth = 2; c.stroke(); } o(x, 84, 7, '#e4572e', 2); } c.strokeStyle = '#e4572e'; c.lineWidth = 7; c.beginPath(); c.moveTo(70, 84); c.lineTo(110, 34); c.lineTo(168, 34); c.lineTo(182, 84); c.moveTo(110, 34); c.lineTo(128, 88); c.lineTo(168, 34); c.stroke(); },
    attrezzi: (w, h) => { for (let i = 0; i < 7; i++) { const x = 26 + i * 33; r(x, 40, 7, 82, '#a86a3a', 1.5); if (i % 3 === 0) r(x - 9, 26, 25, 17, '#8c93a3', 2); else if (i % 3 === 1) o(x + 3, 32, 11, '#8c93a3', 2); else r(x - 2, 14, 11, 28, '#d6452b', 2); } },
    officina: (w, h) => { for (let i = 0; i < 5; i++) for (const y of [120, 84, 48]) { o(34 + i * 47, y, 20, '#1d1830', 1); o(34 + i * 47, y, 9, '#9aa3b5', 2); } },
    chitarre: (w) => { for (let i = 0; i < 4; i++) { const x = 38 + i * 60, q = P[(i * 2) % 8]; r(x - 3, 14, 7, 74, '#4a2f22', 1); o(x, 112, 20, q, 2.5); o(x, 88, 14, q, 2.5); o(x, 103, 6, '#1d1830'); } },
    tavole: (w, h) => { for (let i = 0; i < 7; i++) { c.beginPath(); c.ellipse(28 + i * 33, 84, 12, 62, 0, 0, 7); c.fillStyle = P[(i * 3) % 8]; c.fill(); c.strokeStyle = INK; c.lineWidth = 2.5; c.stroke(); r(18 + i * 33, 74, 20, 14, P[(i * 3 + 4) % 8]); } },
    schermi: (w, h) => { for (let i = 0; i < 4; i++) { const x = 12 + i * 60; r(x, 22, 50, 120, ['#3a2a63', '#7a1f45', '#1f4d63', '#5a4a12'][i], 3); r(x + 7, 36, 36, 40, ['#53f3c3', '#ffd23f', '#ff6fae', '#7ad7ff'][i], 2); r(x + 7, 86, 36, 9, '#f6e7cb', 1); o(x + 16, 104, 4, '#e4572e'); o(x + 32, 104, 4, '#8ac926'); } },
    orologi: (w) => { for (let i = 0; i < 8; i++) { const x = 36 + (i % 4) * 60, y = 42 + Math.floor(i / 4) * 66; o(x, y, 23, ['#d9a441', '#c9ced8'][i % 2], 2.5); o(x, y, 16, '#fff6e2', 1); c.beginPath(); c.moveTo(x, y - 11); c.lineTo(x, y); c.lineTo(x + 5 + i, y + 3); c.strokeStyle = INK; c.lineWidth = 3; c.stroke(); } },
    occhiali: (w) => { for (let i = 0; i < 9; i++) { const x = 30 + (i % 3) * 76, y = 34 + Math.floor(i / 3) * 44; o(x, y, 13, '#bfe3ee', 4); o(x + 34, y, 13, '#bfe3ee', 4); r(x + 12, y - 2, 11, 4, INK); } },
    cappelli: (w) => { for (const y of [68, 136]) { for (let i = 0; i < 4; i++) { const x = 38 + i * 60, q = P[(i * 3 + y) % 8]; c.beginPath(); c.ellipse(x, y - 6, 25, 6, 0, 0, 7); c.fillStyle = q; c.fill(); c.strokeStyle = INK; c.lineWidth = 2; c.stroke(); r(x - 14, y - 32, 28, 26, q, 2); r(x - 14, y - 15, 28, 6, INK); } shelf(w, y); } },
    quadri: (w) => { for (let i = 0; i < 6; i++) { const x = 14 + (i % 3) * 80, y = 14 + Math.floor(i / 3) * 70; r(x, y, 66, 56, '#d9a441', 2.5); r(x + 7, y + 7, 52, 42, P[(i * 3) % 8], 1.5); o(x + 24, y + 28, 11, P[(i * 3 + 3) % 8]); r(x + 34, y + 20, 18, 29, P[(i * 3 + 5) % 8]); } },
    specchi: (w, h) => { for (const x of [46, 128, 210]) { c.beginPath(); c.ellipse(x, 62, 27, 38, 0, 0, 7); c.fillStyle = '#cfe8ef'; c.fill(); c.strokeStyle = '#d9a441'; c.lineWidth = 6; c.stroke(); r(x - 18, 112, 36, 26, '#c8402e', 3); } },
    croce: (w) => { r(96, 26, 60, 108, '#2f9e5f', 3); r(72, 50, 108, 60, '#2f9e5f', 3); r(98, 52, 56, 56, '#2f9e5f'); for (const x of [16, 206]) for (const y of [40, 80, 120]) r(x, y, 32, 22, '#fff6e2', 2); },
    oblo: (w) => { for (let i = 0; i < 4; i++) { const x = 10 + i * 60; r(x, 38, 52, 96, '#e6ebf2', 2.5); o(x + 26, 92, 19, '#7fb5d6', 4); o(x + 20, 96, 7, P[i * 2]); r(x + 6, 46, 20, 9, '#8c93a3'); } },
  };
  for (const [name, draw] of Object.entries(goods)) put(`v:${name}`, 256, 160, (w, h) => {
    const g = c.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#59687f'); g.addColorStop(1, name === 'schermi' ? '#2b2150' : '#a98f6c'); c.fillStyle = g; c.fillRect(0, 0, w, h); draw(w, h);
    c.fillStyle = '#ffffff30'; c.beginPath(); c.moveTo(w * 0.18, 0); c.lineTo(w * 0.36, 0); c.lineTo(w * 0.14, h); c.lineTo(-w * 0.04, h); c.fill(); c.beginPath(); c.moveTo(w * 0.42, 0); c.lineTo(w * 0.47, 0); c.lineTo(w * 0.25, h); c.lineTo(w * 0.2, h); c.fill();
    c.strokeStyle = INK; c.lineWidth = 9; c.strokeRect(0, 0, w, h); c.lineWidth = 5; c.beginPath(); c.moveTo(w / 2, 0); c.lineTo(w / 2, h); c.stroke();
  });
  // le finestre, larghe il doppio del vetro: le persiane fanno parte del disegno
  const glass = (x, y, w, h, lit) => { const g = c.createLinearGradient(x, y, x + w, y + h); if (lit) { g.addColorStop(0, '#ffe2a0'); g.addColorStop(1, '#e79a4a'); } else { g.addColorStop(0, '#6f93ad'); g.addColorStop(0.5, '#3d5570'); g.addColorStop(1, '#2b3a54'); } c.fillStyle = g; c.fillRect(x, y, w, h); if (!lit) { c.fillStyle = '#ffffff40'; c.beginPath(); c.moveTo(x + w * 0.2, y); c.lineTo(x + w * 0.5, y); c.lineTo(x + w * 0.1, y + h); c.lineTo(x, y + h); c.lineTo(x, y + h * 0.5); c.fill(); } };
  const frame = (x, y, w, h, col, n = 2) => { c.strokeStyle = INK; c.lineWidth = 8; c.strokeRect(x, y, w, h); c.strokeStyle = col; c.lineWidth = 4; c.strokeRect(x, y, w, h); c.beginPath(); c.moveTo(x + w / 2, y); c.lineTo(x + w / 2, y + h); for (let i = 1; i < n; i++) { c.moveTo(x, y + (h * i) / n); c.lineTo(x + w, y + (h * i) / n); } c.stroke(); };
  const slats = (x, y, w, h, col) => { r(x, y, w, h, col, 3); c.strokeStyle = '#00000055'; c.lineWidth = 2; for (let q = y + 7; q < y + h; q += 8) { c.beginPath(); c.moveTo(x + 3, q); c.lineTo(x + w - 3, q); c.stroke(); } };
  for (const [name, col, lit] of [['verdi', '#3f6b57', 0], ['blu', '#3b5788', 0], ['rosse', '#8b3a34', 1], ['legno', '#9a6a3f', 0]]) put(`f:${name}`, 128, 176, (w, h) => { r(0, 0, w, h, '#efe3cb'); glass(34, 10, 60, h - 20, lit); frame(34, 10, 60, h - 20, '#fff3dc', 3); slats(3, 8, 28, h - 16, col); slats(97, 8, 28, h - 16, col); });
  put('f:loft', 128, 176, (w, h) => { r(0, 0, w, h, '#2c3244'); for (let i = 0; i < 3; i++) for (let j = 0; j < 4; j++) glass(6 + i * 40, 6 + j * 42, 36, 38, (i * 5 + j * 3) % 7 === 0); });
  put('f:tenda', 128, 176, (w, h) => { r(0, 0, w, h, '#f3e8d2'); glass(16, 10, 96, h - 20, 1); c.fillStyle = '#f7d6cf'; c.beginPath(); c.moveTo(16, 10); c.lineTo(60, 10); c.quadraticCurveTo(46, h * 0.6, 16, h * 0.75); c.fill(); c.beginPath(); c.moveTo(112, 10); c.lineTo(68, 10); c.quadraticCurveTo(82, h * 0.6, 112, h * 0.75); c.fill(); frame(16, 10, 96, h - 20, '#ffffff', 1); });
  put('f:arco', 128, 176, (w, h) => { r(0, 0, w, h, '#e9d9ba'); c.beginPath(); c.moveTo(18, h - 8); c.lineTo(18, 62); c.arc(64, 62, 46, PI, 0); c.lineTo(110, h - 8); c.closePath(); c.save(); c.clip(); glass(18, 10, 92, h - 18, 0); c.restore(); c.strokeStyle = INK; c.lineWidth = 9; c.stroke(); c.strokeStyle = '#fff3dc'; c.lineWidth = 4; c.stroke(); c.beginPath(); c.moveTo(64, 16); c.lineTo(64, h - 8); c.moveTo(18, 74); c.lineTo(110, 74); c.moveTo(18, 122); c.lineTo(110, 122); c.stroke(); });
  for (const [name, col] of [['noce', '#6d4128'], ['verde', '#2f5a48'], ['blu', '#2c4675']]) put(`p:${name}`, 100, 176, (w, h) => { r(0, 0, w, h, '#dccaa8'); r(10, 28, 80, h - 28, col, 5); r(10, 6, 80, 22, '#ffd98a', 4); for (const x of [18, 54]) for (const [y, q] of [[38, 54], [102, 62]]) { c.strokeStyle = '#00000066'; c.lineWidth = 4; c.strokeRect(x, y, 28, q); } c.beginPath(); c.moveTo(50, 28); c.lineTo(50, h); c.strokeStyle = INK; c.lineWidth = 3; c.stroke(); o(44, 104, 4, '#f3c85a', 1); o(56, 104, 4, '#f3c85a', 1); });
  put('p:vetro', 100, 176, (w, h) => { r(0, 0, w, h, '#33413f'); glass(12, 12, 76, 116, 1); frame(12, 12, 76, 116, '#e9d9ba', 1); r(12, 134, 76, 32, '#4d5f5a', 3); r(28, 56, 44, 20, '#fff6e2', 2); });
  // serrande e muri
  const tag = (w, h, words, cols) => { c.save(); c.translate(w / 2, h * 0.56); c.rotate(-0.07); c.font = `italic 900 ${h * 0.46}px ${FONT}`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.lineJoin = 'round'; c.strokeStyle = INK; c.lineWidth = 22; c.strokeText(words, 0, 0, w * 0.86); c.strokeStyle = '#fff'; c.lineWidth = 9; c.strokeText(words, 0, 0, w * 0.86); const g = c.createLinearGradient(0, -h * 0.25, 0, h * 0.25); g.addColorStop(0, cols[0]); g.addColorStop(1, cols[1]); c.fillStyle = g; c.fillText(words, 0, 0, w * 0.86); c.restore(); };
  const roll = (w, h, col) => { r(0, 0, w, h, col); for (let y = 0; y < h; y += 12) { r(0, y, w, 3, '#00000038'); r(0, y + 3, w, 2, '#ffffff38'); } };
  put('s:liscia', 256, 176, (w, h) => roll(w, h, '#8e9aa8')); put('s:rossa', 256, 176, (w, h) => roll(w, h, '#a9523f'));
  put('s:aura', 256, 176, (w, h) => { roll(w, h, '#7f8b99'); tag(w, h, 'AURA', ['#ffe14d', '#ff5d3a']); });
  put('s:vento', 256, 176, (w, h) => { roll(w, h, '#94a0a8'); tag(w, h, 'VENTO', ['#7ef0ff', '#5a5bff']); });
  const mural = (name, bg, word, cols, seed) => put(name, 336, 176, (w, h) => { r(0, 0, w, h, bg); for (let i = 0; i < 16; i++) { const a = ((i * 67 + seed) % 100) / 100, b = ((i * 41 + seed * 3) % 100) / 100; c.save(); c.translate(a * w, b * h); c.rotate(i * 1.3); c.fillStyle = P[(i + seed) % 8]; c.beginPath(); c.moveTo(-60, -9); c.lineTo(60, 0); c.lineTo(-60, 9); c.fill(); c.restore(); } tag(w, h, word, cols); });
  mural('m:corri', '#22315e', 'CORRI', ['#ffe14d', '#ff7a3a'], 7); mural('m:ritmo', '#6d2550', 'RITMO', ['#8dfcd0', '#28a5e0'], 23); mural('m:alto', '#1f5a56', 'PIÙ IN ALTO', ['#fff3a8', '#ff6fae'], 51);
  put('mattoni', 176, 176, (w, h) => { r(0, 0, w, h, '#ffffff'); for (let y = 0, j = 0; y < h; y += 8, j++) for (let x = -(j % 2) * 9; x < w; x += 18) r(x + 1, y + 1, 16, 6, `rgb(${[226, 236, 214, 243][(j * 3 + x) & 3]},${[212, 222, 200, 230][(j * 3 + x) & 3]},${[206, 216, 196, 224][(j * 3 + x) & 3]})`); });
  put('intonaco', 176, 176, (w, h) => { r(0, 0, w, h, '#fbf7f0'); for (let i = 0; i < 26; i++) { c.fillStyle = i % 2 ? '#e9dfd266' : '#ffffff88'; c.beginPath(); c.ellipse((i * 53) % w, (i * 97) % h, 12 + (i % 5) * 7, 5 + (i % 4) * 5, 0, 0, 7); c.fill(); } const g = c.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#5a47631f'); g.addColorStop(0.12, '#ffffff00'); g.addColorStop(0.8, '#ffffff00'); g.addColorStop(1, '#5a476340'); c.fillStyle = g; c.fillRect(0, 0, w, h); });
  put('tegole', 176, 128, (w, h) => { r(0, 0, w, h, '#c9674a'); for (let y = 0, j = 0; y < h; y += 14, j++) for (let x = -(j % 2) * 8; x < w; x += 16) { c.beginPath(); c.arc(x + 8, y + 4, 9, 0, PI); c.fillStyle = ['#d9785a', '#bd5b40', '#cf6b4c'][(j * 2 + x) % 3 | 0] ?? '#cf6b4c'; c.fill(); c.strokeStyle = '#6b2f28'; c.lineWidth = 1.6; c.stroke(); } });
  put('furgone', 336, 128, (w, h) => { r(0, 0, w, h, '#fff6e2'); r(0, h - 34, w, 34, '#e8402a'); r(0, h - 42, w, 6, '#ffcf1f'); c.fillStyle = '#22315e'; c.font = `italic 900 50px ${FONT}`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('TRASLOCHI', w / 2, 46, w - 24); });
  return { cv, R };
}

// ───────── Le facciate ─────────
function facade(Shape, R, o) {
  const F = new Shape(), W = hex(o.wall), T = hex(o.trim ?? '#f0e2c8'), D = mul(W, 0.62), gh = o.gh ?? 4.1, fh = 2.95, H = o.h ?? gh + o.floors * fh + 0.35, one = [1, 1, 1];
  const uvOf = (n, a = 0, b = 1, c = 0, d = 1) => { const q = R[n], u = (t) => q[0] + (q[2] - q[0]) * t, v = (t) => q[1] + (q[3] - q[1]) * t; return [[u(a), v(d)], [u(a), v(c)], [u(b), v(c)], [u(b), v(d)]]; };
  const front = (x, z0, z1, y0, y1, col, n) => F.quad([x, y0, z1], [x, y1, z1], [x, y1, z0], [x, y0, z0], col, n ? uvOf(n) : null);
  const box = (x0, x1, y0, y1, z0, z1, c) => F.box(x0, x1, y0, y1, z0, z1, c), skin = o.brick ? 'mattoni' : 'intonaco';
  // il corpo: davanti e i due fianchi con la grana del muro
  for (let y = 0; y < H - 0.01; y += H / 2) { front(0, 0, 4, y, y + H / 2, W, skin); front(0, 4, 8, y, y + H / 2, W, skin); }
  F.quad([0, 0, 0], [0, H, 0], [2.79, H, 0], [2.79, 0, 0], mul(W, 0.9), uvOf(o.side ?? skin)).quad([2.79, 0, 8], [2.79, H, 8], [0, H, 8], [0, 0, 8], mul(W, 0.9), uvOf(o.side ?? skin));
  F.up(0, 2.79, H, 0, 8, mul(W, 0.7));
  if (o.roof === 'tegole') { F.quad([-0.5, H - 0.1, 0], [-0.5, H - 0.1, 8], [2.4, H + 1.5, 8], [2.4, H + 1.5, 0], one, uvOf('tegole')); box(-0.5, -0.36, H - 0.24, H - 0.06, 0, 8, D); }
  else if (o.roof !== 'taglio') { box(-0.34, 0.02, H - 0.34, H, 0, 8, T); box(-0.2, 0.02, H - 0.62, H - 0.34, 0, 8, mul(T, 0.86)); box(0, 0.2, H, H + 0.55, 0, 8, mul(W, 0.92)); }
  box(-0.06, 0.02, 0, 0.55, 0, 8, D);
  if (o.pilasters) for (const z of [0, 7.62]) box(-0.12, 0.02, 0, H - 0.6, z, z + 0.38, T);
  // i piani
  for (let f = 0; f < o.floors; f++) {
    const y = gh + f * fh; if (y + fh > H + 0.2) break;
    box(-0.09, 0.02, y - 0.02, y + 0.12, 0, 8, T);
    if (!o.side) { const g = uvOf(`f:${o.win}`), a = y + 0.55, b = y + 2.35; F.quad([0.75, a, -0.02], [0.75, b, -0.02], [2.05, b, -0.02], [2.05, a, -0.02], one, g).quad([2.05, a, 8.02], [2.05, b, 8.02], [0.75, b, 8.02], [0.75, a, 8.02], one, g); } // i fianchi si vedono agli incroci
    const cols = o.win === 'loft' ? [0.7, 3.05, 5.4] : o.win === 'arco' ? [0.75, 3.1, 5.45] : o.wide ? [1.1, 4.9] : [0.55, 3.05, 5.55], w = o.win === 'loft' ? 1.95 : 1.9;
    cols.forEach((z, i) => {
      front(-0.035, z, z + w, y + 0.42, y + 2.55, one, `f:${o.win2 && (f + i) % 3 === 0 ? o.win2 : o.win}`);
      if (o.balcony && (f + i + (o.seed ?? 0)) % o.balcony === 0) {
        box(-0.92, 0, y + 0.2, y + 0.34, z - 0.12, z + w + 0.12, T); box(-0.92, -0.86, y + 1.2, y + 1.27, z - 0.12, z + w + 0.12, hex('#2b2f40'));
        for (let q = 0; q <= 9; q++) front(-0.9, z - 0.1 + (q * (w + 0.17)) / 9, z - 0.06 + (q * (w + 0.17)) / 9, y + 0.34, y + 1.2, hex('#2b2f40'));
        for (let q = 0; q < 3; q++) { const a = -0.9 + q * 0.3, b = a + 0.05, y0 = y + 0.34, y1 = y + 1.2, e = z - 0.12, g = z + w + 0.12, K = hex('#2b2f40'); F.quad([a, y0, e], [a, y1, e], [b, y1, e], [b, y0, e], K).quad([b, y0, g], [b, y1, g], [a, y1, g], [a, y0, g], K); }
        if ((f + i) % 2) { box(-0.84, -0.56, y + 0.34, y + 0.62, z + 0.3, z + 1.5, hex('#a9512f')); for (let q = 0; q < 3; q++) box(-0.88 + (q % 2) * 0.1, -0.6 + (q % 2) * 0.1, y + 0.6, y + 0.84 + (q % 3) * 0.08, z + 0.32 + q * 0.39, z + 0.68 + q * 0.39, hex(['#4d8a3a', '#d6452b', '#5b9a45', '#f0a21f', '#4d8a3a'][q])); }
      } else box(-0.16, 0.02, y + 0.3, y + 0.42, z - 0.08, z + w + 0.08, T);
    });
  }
  // il piano terra
  const awning = (a, z0 = 0.35, z1 = 7.65) => { const n = 9, s = (z1 - z0) / n, A = a.map(hex); for (let i = 0; i < n; i++) { const z = z0 + i * s, c = A[i % 2]; F.quad([-1.25, 2.72, z], [-1.25, 2.72, z + s], [0, 3.3, z + s], [0, 3.3, z], c); front(-1.25, z, z + s, 2.46, 2.72, mul(c, 0.93)); } F.quad([-1.25, 2.72, z0], [-0.01, 3.3, z0], [-0.01, 2.72, z0], [-1.25, 2.72, z0], mul(A[0], 0.8)).quad([-1.25, 2.72, z1], [-0.01, 2.72, z1], [-0.01, 3.3, z1], [-1.25, 2.72, z1], mul(A[0], 0.8)); };
  const sign = (n) => { box(-0.2, 0.02, 3.36, 3.98, 0.4, 7.6, hex('#2b2438')); front(-0.215, 0.45, 7.55, 3.4, 3.94, one, n); };
  if (o.shop) {
    front(-0.05, 0.4, 4.7, 0.5, 3.15, one, `v:${o.goods}`); front(-0.05, 5.0, 6.7, 0, 3.0, one, 'p:vetro'); box(-0.14, 0.02, 0.36, 0.5, 0.3, 4.8, T); sign(`i:${o.shop}`);
    if (o.awn) awning(o.awn);
    const blade = `b:${o.shop.split(' ')[0]}`;
    if (R[blade] && o.floors) { const y0 = gh + 0.35, y1 = y0 + 2.5, uv = uvOf(blade); box(-0.35, 0, y1 - 0.2, y1 - 0.12, 7.2, 7.28, hex('#2b2438')); F.quad([-1.34, y0, 7.18], [-1.34, y1, 7.18], [-0.36, y1, 7.18], [-0.36, y0, 7.18], one, uv).quad([-0.36, y0, 7.3], [-0.36, y1, 7.3], [-1.34, y1, 7.3], [-1.34, y0, 7.3], one, uv); }
  } else if (o.ground === 'garage') { front(-0.04, 0.5, 4.5, 0, 3.2, one, `s:${o.shutter ?? 'liscia'}`); box(-0.12, 0.02, 3.2, 3.44, 0.35, 4.65, T); front(-0.04, 5.4, 6.8, 0, 2.7, one, 'p:noce'); }
  else if (o.ground === 'murale') front(-0.03, 0.2, 7.8, 0.3, 3.9, one, o.mural);
  else if (o.ground === 'portone') { front(-0.05, 3.1, 4.95, 0, 3.2, one, o.door ?? 'p:noce'); box(-0.18, 0.02, 3.2, 3.45, 2.9, 5.15, T); for (const z of [0.6, 5.7]) { front(-0.035, z, z + 1.75, 1.1, 3.1, one, `f:${o.win}`); box(-0.16, 0.02, 0.96, 1.1, z - 0.08, z + 1.83, T); } box(-0.4, 0, 0, 0.16, 2.95, 5.1, mul(T, 0.8)); }
  F.H = H; return F;
}

// ───────── Tutto quello che si costruisce ─────────
export function buildCity(Shape) {
  const { cv, R } = makeAtlas(), S = {}, shops = {}, houses = [], heights = {};
  const uv = (n) => { const q = R[n]; return [[q[0], q[3]], [q[0], q[1]], [q[2], q[1]], [q[2], q[3]]]; };
  const add = (key, o) => { S[key] = facade(Shape, R, o); heights[key] = S[key].H; return key; };
  const wins = ['verdi', 'blu', 'rosse', 'legno', 'arco', 'tenda', 'loft'];
  let n = 0;
  for (const [block, list] of Object.entries(SHOPS)) shops[block] = list.split(',').map((it) => {
    const cut = it.lastIndexOf(' '), k = n++, rough = block === 'officine' || block === 'fabbriche', win = rough ? 'loft' : wins[(k * 5) % 6];
    return add(`shop${k}`, { shop: it.slice(0, cut), goods: it.slice(cut + 1), wall: rough ? ['#b8674c', '#9a5a48', '#a98f7c', '#8b8f9a'][k % 4] : WALLS[(k * 5) % 12], brick: rough || k % 4 === 0, floors: 1 + ((k * 7) % 4), win, win2: k % 3 ? null : 'tenda', balcony: rough ? 0 : [0, 2, 3, 0, 2][k % 5], awn: rough ? null : AWN[(k * 5) % 6], roof: k % 3 === 1 ? 'tegole' : 'piano', pilasters: k % 4 === 2, wide: k % 5 === 3, seed: k });
  });
  const G = [['portone'], ['garage', 'liscia'], ['portone', 'p:verde'], ['portone', 'p:blu'], ['garage', 'rossa'], ['portone'], ['portone', 'p:verde'], ['garage', 'aura'], ['portone', 'p:blu'], ['garage', 'vento'], ['portone'], ['portone', 'p:verde']];
  G.forEach(([ground, x], k) => houses.push(add(`casa${k}`, { ground, door: ground === 'portone' ? x : undefined, shutter: ground === 'garage' ? x : undefined, wall: WALLS[(k * 7 + 1) % 12], brick: k % 5 === 4, floors: 2 + ((k * 5) % 4), win: wins[k % 6], win2: k % 4 === 1 ? 'tenda' : null, balcony: [2, 0, 3, 2, 0, 1][k % 6], roof: k % 2 ? 'piano' : 'tegole', pilasters: k % 3 === 0, wide: k % 4 === 3, seed: k })));
  const lofts = ['m:corri', 'm:ritmo', 'm:alto'].map((m, k) => add(`muro${k}`, { ground: 'murale', mural: m, wall: ['#a3604c', '#7f8794', '#8f6a5a'][k], brick: true, floors: 1 + k, win: 'loft', roof: 'piano', side: m }));
  lofts.push(add('officina0', { ground: 'garage', shutter: 'aura', wall: '#8b8f9a', brick: true, floors: 1, win: 'loft', roof: 'piano' }), add('officina1', { ground: 'garage', shutter: 'rossa', wall: '#a9634a', brick: true, floors: 2, win: 'loft', roof: 'piano' }));
  const yard = [0, 1, 2, 3].map((k) => add(`corte${k}`, { ground: 'portone', wall: ['#d9925a', '#e2d3b4', '#c98f7a', '#8fb0a8'][k], floors: 3, win: wins[k], win2: 'tenda', balcony: k === 1 ? 6 : 0, pilasters: true, roof: 'taglio', seed: k })); // le pareti del cortile in cui si precipita

  const mk = (key, f, mode = 0) => { const s = new Shape(); f(s); s.mode = mode; S[key] = s; };
  const ink = hex('#2b2438'), iron = hex('#3c4358'), wood = hex('#b9824c'), cream = hex('#fff3dc');
  const wheel = (s, x, y, z, r, w, col = hex('#23202e')) => { for (let i = 0; i < 12; i++) { const a = (i / 12) * 2 * PI, b = ((i + 1) / 12) * 2 * PI, p = [y + r * Math.sin(a), z + r * Math.cos(a)], q = [y + r * Math.sin(b), z + r * Math.cos(b)]; for (const e of [x - w, x + w]) { s.quad([e, y, z], [e, p[0], p[1]], [e, q[0], q[1]], [e, y, z], col); s.quad([e * 1.004, y, z], [e * 1.004, y + (p[0] - y) * 0.55, z + (p[1] - z) * 0.55], [e * 1.004, y + (q[0] - y) * 0.55, z + (q[1] - z) * 0.55], [e * 1.004, y, z], hex('#c5cbd6')); } s.quad([x - w, p[0], p[1]], [x - w, q[0], q[1]], [x + w, q[0], q[1]], [x + w, p[0], p[1]], col); } };
  mk('furgone', (s) => { // 2,1 × 2,7 × 4,9 m, il muso verso +z
    const B = hex('#fff6e2'), Rr = hex('#e8402a');
    s.box(-1.05, 1.05, 0.42, 2.7, -2.45, 1.05, B); for (const [x, q] of [[1.056, [[1.056, 0.5, -2.4], [1.056, 2.62, -2.4], [1.056, 2.62, 1.0], [1.056, 0.5, 1.0]]], [-1.056, [[-1.056, 0.5, 1.0], [-1.056, 2.62, 1.0], [-1.056, 2.62, -2.4], [-1.056, 0.5, -2.4]]]]) s.quad(...q, [1, 1, 1], uv('furgone'));
    s.box(-1.02, 1.02, 0.42, 1.42, 1.05, 2.45, Rr); s.quad([1.0, 1.42, 2.4], [0.92, 2.3, 1.6], [-0.92, 2.3, 1.6], [-1.0, 1.42, 2.4], hex('#6f93ad')); s.up(-0.92, 0.92, 2.3, 1.05, 1.6, Rr);
    for (const e of [-1, 1]) { s.quad([e * 1.01, 1.42, 1.05], [e * 0.94, 2.3, 1.05], [e * 0.94, 2.3, 1.6], [e * 1.01, 1.42, 2.4], hex('#4a6680')); s.box(e * 0.72 - 0.2, e * 0.72 + 0.2, 0.78, 1.02, 2.44, 2.48, hex('#ffe9a8')); for (const z of [-1.5, 1.6]) wheel(s, e * 0.95, 0.42, z, 0.42, 0.13); }
    s.box(-1.06, 1.06, 0.36, 0.56, 2.4, 2.52, ink);
  });
  mk('semaforo', (s) => { s.box(-0.08, 0.08, 0, 5.5, -0.08, 0.08, iron).box(-0.16, 0.16, 0, 0.5, -0.16, 0.16, ink).box(-2.5, 0, 5.36, 5.5, -0.06, 0.06, iron).box(-2.62, -2.06, 4.0, 5.72, -0.18, 0.18, ink).box(-2.72, -1.96, 3.92, 5.8, 0.12, 0.2, hex('#ffcf1f')); });
  const disc = (s, x, y, z, r, col) => { for (let i = 0; i < 16; i++) { const a = (i / 16) * 2 * PI, b = ((i + 1) / 16) * 2 * PI; s.quad([x, y, z], [x + r * Math.cos(b), y + r * Math.sin(b), z], [x + r * Math.cos(a), y + r * Math.sin(a), z], [x, y, z], col); } };
  const lamps = (s, on) => [['#ff3b2f', '#4d2430'], ['#ffc53a', '#4d4030'], ['#3dff9a', '#244a3c']].forEach(([a, b], k) => disc(s, -2.34, 5.4 - k * 0.54, -0.19, 0.21, hex(k === on ? a : b)));
  mk('luceR', (s) => lamps(s, 0), 3); mk('luceV', (s) => lamps(s, 2), 3);
  mk('lampione', (s) => { s.box(-0.06, 0.06, 0, 4.3, -0.06, 0.06, iron).box(-0.14, 0.14, 0, 0.6, -0.14, 0.14, ink).box(-0.75, 0.06, 4.2, 4.3, -0.05, 0.05, iron).lathe([[3.62, 0.1, iron], [3.66, 0.24, hex('#ffe9b0')], [4.05, 0.19, hex('#ffe9b0')], [4.1, 0.27, iron], [4.24, 0.05, iron]], cream, 8, 'y'); });
  mk('gomme', (s) => { for (const [x, y] of [[0, 0], [0, 0.24], [0, 0.48], [0.68, 0], [0.68, 0.24]]) s.lathe([[y, 0.2], [y, 0.32], [y + 0.04, 0.34], [y + 0.2, 0.34], [y + 0.23, 0.32], [y + 0.23, 0.2]], hex('#2a2835'), 12, 'y'); });
  mk('bidone', (s) => { s.lathe([[0, 0.24], [0.9, 0.3], [0.92, 0.34], [1.02, 0.26], [1.06, 0]], hex('#3f7a5e'), 10, 'y'); });
  mk('panchina', (s) => { for (const z of [-0.7, 0.62]) s.box(-0.2, 0.24, 0, 0.42, z, z + 0.08, iron); for (let k = 0; k < 3; k++) { s.box(-0.24 + k * 0.17, -0.1 + k * 0.17, 0.42, 0.47, -0.85, 0.85, wood); s.box(0.26, 0.3, 0.56 + k * 0.15, 0.67 + k * 0.15, -0.85, 0.85, wood); } });
  mk('casse', (s) => { for (const [x, y, z, w, c] of [[0, 0, 0, 0.8, '#b9824c'], [0.05, 0.8, 0.05, 0.6, '#c99559'], [0, 0, 0.95, 0.65, '#a87440']]) { const q = hex(c); s.box(x - w / 2, x + w / 2, y, y + w, z - w / 2, z + w / 2, q); for (const e of [0.08, 0.86]) s.box(x - w / 2 - 0.02, x + w / 2 + 0.02, y + w * e, y + w * e + 0.06, z - w / 2 - 0.02, z + w / 2 + 0.02, mul(q, 0.7)); } });
  mk('vaso', (s) => { s.lathe([[0, 0.2], [0.42, 0.29], [0.48, 0.29], [0.48, 0]], hex('#b5603c'), 9, 'y'); for (let k = 0; k < 7; k++) { const a = k * 0.9, x = 0.34 * Math.cos(a), z = 0.34 * Math.sin(a); s.quad([0, 0.45, 0], [x * 0.7 - z * 0.3, 0.95, z * 0.7 + x * 0.3], [x * 1.2, 1.18, z * 1.2], [x * 0.7 + z * 0.3, 0.95, z * 0.7 - x * 0.3], hex(k % 2 ? '#4d8a3a' : '#6aa84a')); } });
  mk('fontana', (s) => { const st = hex('#dccfb8'), wa = hex('#7ec9de'); s.lathe([[0, 2.1], [0.5, 2.1], [0.62, 2.25], [0.72, 2.2], [0.72, 1.95], [0.5, 1.9]], st, 20, 'y').lathe([[0.55, 1.95], [0.56, 0]], wa, 20, 'y').lathe([[0.4, 0.3], [1.7, 0.2], [1.75, 1.05], [1.9, 1.1], [1.92, 1.0]], st, 16, 'y').lathe([[1.86, 1.0], [1.87, 0]], wa, 16, 'y').lathe([[1.8, 0.16], [2.6, 0.12], [2.65, 0.42], [2.72, 0]], st, 12, 'y'); for (let k = 0; k < 8; k++) { const a = (k / 8) * 2 * PI, c = Math.cos(a), z = Math.sin(a); s.quad([c * 1.05 - z * 0.05, 1.86, z * 1.05 + c * 0.05], [c * 1.25 - z * 0.05, 1.5, z * 1.25 + c * 0.05], [c * 1.42 + z * 0.05, 0.56, z * 1.42 - c * 0.05], [c * 1.05 + z * 0.05, 1.86, z * 1.05 - c * 0.05], hex('#d8f3fa')); } });
  // sopra la strada: panni stesi e bandierine, alti abbastanza da non coprire niente
  const cloth = ['#f6f1e6', '#e4572e', '#2e86ab', '#f3a712', '#f6f1e6', '#7fb685', '#ef8fa6'];
  mk('panni', (s) => { s.box(-4.1, 4.1, 7.3, 7.33, 0, 0.03, ink); for (let k = 0; k < 9; k++) { const x = -3.6 + k * 0.82, h = 0.62 + ((k * 5) % 4) * 0.16, c = hex(cloth[(k * 3) % 7]); s.quad([x, 7.3 - h, 0.06], [x, 7.3, 0.01], [x + 0.62, 7.3, 0.01], [x + 0.62, 7.3 - h, 0.06], c); } });
  mk('bandierine', (s) => { for (let k = 0; k < 14; k++) { const x = -4.1 + k * 0.586, y = (t) => 6.6 - 0.9 * (1 - ((t / 4.1) ** 2)), c = hex(['#e8402a', '#ffcf1f', '#2e86ab', '#fff3dc', '#2a9d8f'][k % 5]); s.quad([x + 0.29, y(x) - 0.55, 0], [x + 0.03, y(x), 0], [x + 0.55, y(x + 0.58), 0], [x + 0.29, y(x) - 0.55, 0], c); s.quad([x, y(x), 0], [x, y(x) + 0.03, 0], [x + 0.586, y(x + 0.586) + 0.03, 0], [x + 0.586, y(x + 0.586), 0], ink); } });
  // i tetti
  mk('stendino', (s) => { for (const z of [0, 3.4]) s.box(-0.04, 0.04, 0, 2.1, z - 0.04, z + 0.04, iron).box(-0.5, 0.5, 2.02, 2.08, z - 0.03, z + 0.03, iron); for (const x of [-0.4, 0.4]) { s.box(x - 0.012, x + 0.012, 2.04, 2.06, 0, 3.4, ink); for (let k = 0; k < 4; k++) { const z = 0.2 + k * 0.82, h = 0.8 + ((k * 3 + (x > 0 ? 1 : 0)) % 3) * 0.24; s.quad([x, 2.04 - h, z + 0.66], [x, 2.04, z + 0.66], [x, 2.04, z], [x, 2.04 - h, z], hex(cloth[(k * 2 + (x > 0 ? 3 : 0)) % 7])); } } });
  mk('antenna', (s) => { s.box(-0.03, 0.03, 0, 3.6, -0.03, 0.03, iron); for (let k = 0; k < 5; k++) s.box(-0.7 + k * 0.08, 0.7 - k * 0.08, 2.5 + k * 0.24, 2.53 + k * 0.24, -0.02, 0.02, iron); s.box(-0.02, 0.02, 2.4, 2.44, -0.6, 0.6, iron); });
  mk('serbatoio', (s) => { for (const [x, z] of [[-0.8, -0.8], [0.8, -0.8], [-0.8, 0.8], [0.8, 0.8]]) s.box(x - 0.07, x + 0.07, 0, 1.5, z - 0.07, z + 0.07, iron); s.lathe([[1.5, 0], [1.5, 1.2], [1.56, 1.25], [3.4, 1.2], [3.44, 1.3], [4.3, 0]], hex('#a9764a'), 14, 'y'); for (const y of [1.9, 2.5, 3.1]) s.lathe([[y, 1.24], [y + 0.02, 1.27], [y + 0.1, 1.27], [y + 0.12, 1.24]], iron, 14, 'y'); });
  mk('camino', (s) => { s.box(-0.4, 0.4, 0, 1.7, -0.4, 0.4, hex('#b5674c')).box(-0.5, 0.5, 1.7, 1.86, -0.5, 0.5, cream); for (const z of [-0.2, 0.2]) s.lathe([[1.86, 0.14], [2.3, 0.12], [2.32, 0.18], [2.42, 0]], hex('#c9774f'), 8, 'y'); });
  mk('lucernario', (s) => { s.box(-1, 1, 0, 0.35, -1.4, 1.4, cream).quad([-1, 0.35, -1.4], [-1, 0.35, 1.4], [0, 1.05, 1.4], [0, 1.05, -1.4], hex('#7fb0c9')).quad([0, 1.05, -1.4], [0, 1.05, 1.4], [1, 0.35, 1.4], [1, 0.35, -1.4], hex('#5f8fae')).quad([-1, 0.35, -1.4], [0, 1.05, -1.4], [1, 0.35, -1.4], [-1, 0.35, -1.4], cream); });
  mk('torrino', (s) => { // il vano scale: 1,2 × 2,7 × 6 m, come il muro delle regole
    const w = hex('#e2c9a0'); s.box(-0.6, 0.6, 0, 2.52, 0, 6, w).box(-0.68, 0.68, 2.52, 2.7, -0.08, 6.08, hex('#b5603c')).box(-0.62, 0.62, 0, 0.3, -0.02, 6.02, hex('#9a7f68')); s.quad([-0.42, 0, -0.03], [-0.42, 2.2, -0.03], [0.42, 2.2, -0.03], [0.42, 0, -0.03], [1, 1, 1], uv('p:blu')); for (const e of [-1, 1]) for (const z of [1, 3.4]) s.quad(...(e < 0 ? [[-0.61, 0.9, z + 1.4], [-0.61, 2.2, z + 1.4], [-0.61, 2.2, z], [-0.61, 0.9, z]] : [[0.61, 0.9, z], [0.61, 2.2, z], [0.61, 2.2, z + 1.4], [0.61, 0.9, z + 1.4]]), [1, 1, 1], uv('f:legno')); });
  mk('gondola', (s) => { // nel cortile: la piattaforma di chi lava i vetri, 1,2 × 2,7 × 6 m
    const y = hex('#ffcf1f'), g = hex('#d6452b'); s.box(-0.6, 0.6, 0, 0.35, 0, 6, y).box(-0.6, 0.6, 2.35, 2.7, 0, 6, y); for (const z of [0, 1.9, 3.95, 5.85]) for (const x of [-0.6, 0.48]) s.box(x, x + 0.12, 0.35, 2.35, z, z + 0.15, g); for (const q of [[-0.6, 0.6, 0.35, 2.35, 0.02, 0.05]]) s.box(...q, hex('#e88b1f')); for (let k = 0; k < 4; k++) s.quad([-0.6 + k * 0.32, 0.35, -0.01], [-0.44 + k * 0.32, 2.35, -0.01], [-0.28 + k * 0.32, 2.35, -0.01], [-0.44 + k * 0.32, 0.35, -0.01], ink); for (const x of [-0.5, 0.5]) s.box(x - 0.02, x + 0.02, 1.4, 1.44, -26, 0, ink); });
  mk('palazzo', (s) => { // i tetti attorno: 10 × 14 m, il piano è a quota 0
    const w = hex('#e6d2b2'); s.box(-5, 5, -24, 0, 0, 14, w).box(-5.2, 5.2, -0.3, 0.35, -0.2, 0.2, cream).box(-5.2, -4.9, -0.3, 0.35, 0, 14, cream).box(4.9, 5.2, -0.3, 0.35, 0, 14, cream);
    s.quad([-5, 0.02, 0.2], [-5, 0.02, 14], [0, 2.1, 14], [0, 2.1, 0.2], [1, 1, 1], uv('tegole')).quad([0, 2.1, 0.2], [0, 2.1, 14], [5, 0.02, 14], [5, 0.02, 0.2], [0.86, 0.84, 0.9], uv('tegole')).quad([-5, 0.02, 0.2], [0, 2.1, 0.2], [5, 0.02, 0.2], [-5, 0.02, 0.2], w);
    for (let f = 0; f < 4; f++) { for (let k = 0; k < 4; k++) { const x = -4.4 + k * 2.35; s.quad([x, -3 - f * 3, -0.03], [x, -0.9 - f * 3, -0.03], [x + 1.7, -0.9 - f * 3, -0.03], [x + 1.7, -3 - f * 3, -0.03], [1, 1, 1], uv(f % 2 ? 'f:verdi' : 'f:blu')); } for (let k = 0; k < 5; k++) for (const e of [-1, 1]) { const z = 0.6 + k * 2.7, x = e * 5.03; s.quad(...(e < 0 ? [[x, -3 - f * 3, z + 1.7], [x, -0.9 - f * 3, z + 1.7], [x, -0.9 - f * 3, z], [x, -3 - f * 3, z]] : [[x, -3 - f * 3, z], [x, -0.9 - f * 3, z], [x, -0.9 - f * 3, z + 1.7], [x, -3 - f * 3, z + 1.7]]), [1, 1, 1], uv('f:legno')); } } });
  return { atlas: cv, shapes: S, shops, houses, lofts, yard, heights, facades: Object.keys(heights), fronte: (h) => facade(Shape, R, { ground: 'portone', wall: '#e2c08c', floors: 3, win: 'verdi', win2: 'tenda', balcony: 2, roof: 'taglio', h }) };
}

// ───────── Dov'è cosa ─────────
export const inCrossing = (s) => CITY.crossings.find((c) => s >= c && s < c + CITY.crossLen);
export const onRoofs = (s) => s >= CITY.roofs.s && s < CITY.roofs.s + CITY.roofs.len;
export const onScaffold = (s) => s >= CITY.scaffold.s && s < CITY.scaffold.s + CITY.scaffold.len;
export const inPiazza = (s) => s >= 1350 && s < 1464;
export const blockAt = (s) => { let b = CITY.blocks[0].id; for (const q of CITY.blocks) if (s >= q.s) b = q.id; return b; };
const CODEX = { mercato: ['forno', 'fiorista', 'portici', 'sartoria', 'pescheria', 'trattoria'], arrivo: ['portici', 'fiorista'], caffe: ['trattoria', 'portici'] };
// Le facciate di tutta la pista, decise una volta sola: in ogni isolato le botteghe si spargono sui due lati senza
// ripetersi, e gli spazi in mezzo sono case. `city` viene da buildCity.
export function planFacades(track, city) {
  const plan = new Map(), byBlock = new Map();
  for (let i = -14; i * 8 < track.length + 200; i++) {
    const s = i * 8; if (inCrossing(s) || onRoofs(s + 6) || track.falls.some((f) => s + 8 > f.s && s < f.s + f.len) || track.turns.some((t) => s + 8 > t.s - 1 && s < t.s + 7)) continue;
    const b = blockAt(s); if (!byBlock.has(b)) byBlock.set(b, []); byBlock.get(b).push(i);
  }
  let h = 0;
  for (const [b, list] of byBlock) {
    const slots = []; for (const i of list) slots.push([i, -1], [i, 1]);
    const near = b === 'mercato' ? [...CODEX.mercato, ...CODEX.mercato, ...CODEX.mercato] : [...(CODEX[b] ?? []), ...(city.shops[b] ?? [])], step = Math.max(1, slots.length / Math.max(1, near.length));
    const at = new Map(near.slice(0, slots.length).map((key, k) => [Math.floor(k * step + (k % 2 ? 0.5 : 0)), key])), rough = b === 'officine' || b === 'fabbriche' || b === 'musica';
    slots.forEach(([i, d], k) => { let key = at.get(k); if (!key) { h++; key = rough && h % 2 ? city.lofts[(h * 3) % city.lofts.length] : city.houses[(h * 5) % city.houses.length]; } plan.set(`${i}:${d}`, { key, shop: at.has(k) }); });
  }
  return plan;
}
const TINTS = [[1, 1, 1], [0.92, 0.96, 1.02], [1.02, 0.94, 0.88], [0.9, 0.92, 1], [0.98, 1.02, 0.94], [1.04, 0.98, 0.9]];
const PEOPLE = ['cliente', 'signora', 'ragazzo', 'passante', 'barista'], PT = [[1, 1, 1], [0.86, 0.93, 1], [1, 0.93, 0.91], [0.94, 1, 0.95], [1, 0.96, 0.84]];
const CARS = [[1, 1, 1], [1, 0.55, 0.45], [0.6, 0.85, 1], [1.05, 0.95, 0.5], [0.72, 0.95, 0.75], [0.9, 0.8, 1]];

// Ciò che c'è negli 8 metri che cominciano a i × 8. add(chiave, x, s, giro, tinta, scala, altro).
//   altro: wide (si vede da lontano), tree, phase e walk (persone), abs (quota fissa, non segue la pendenza), car (auto in moto)
export function decorAt(track, i, city, plan, add) {
  const s = i * 8, W = { wide: true };
  const raised = (d) => track.steps.some((q) => q.level > 0 && s + 8 > q.s - 6 && s < q.s + q.len + 6 && Math.abs(q.lane - (d < 0 ? 0 : 2)) < 2);
  const cross = inCrossing(s);
  if (cross !== undefined) { if (s === cross) crossing(track, cross, city, add, i); return; }
  if (onRoofs(s) || onRoofs(s + 6)) return roofs(track, i, add, city);
  if (track.falls.some((f) => s + 8 > f.s && s < f.s + f.len) || track.turns.some((t) => s + 8 > t.s - 1 && s < t.s + 7)) return;
  const block = blockAt(s), piazza = inPiazza(s), base = onScaffold(s + 7) ? { abs: heightAt(track, CITY.scaffold.s) } : {};
  for (const d of [-1, 1]) {
    const p = plan.get(`${i}:${d}`), j = Math.abs(i * 7 + (d > 0 ? 3 : 0)), X = piazza ? 13 : 4.12;
    if (p) add(p.key, d * X, s + (d < 0 ? 8 : 0), d < 0 ? PI : 0, TINTS[p.shop ? 0 : j % 6], 1, { ...W, ...base });
    if (base.abs !== undefined) { if (i % 2) add('casse', d * 3.4, s + 3, j, TINTS[0], 1, base); continue; }
    const person = (key, x, z, rot, k = 0) => add(key, x, z, rot, PT[(j + k) % 5], 1, { phase: j * 0.31 + k });
    const walker = (k = 0) => add(['ragazzo', 'passante'][(j + k) % 2], d * 2.75, s + 4.3, d > 0 ? 0 : PI, PT[j % 5], 1, { phase: j * 0.31, walk: d * 0.9 });
    const tree = (x = 3.35, z = 1.3) => { if (!raised(d)) add('platano', d * x, s + z + (d > 0 ? 1 : 0), 0.49 * j, TINTS[j % 5], 0.848 + 0.049 * (j % 3), { tree: true }); };
    const lamp = () => { if (!raised(d)) add('lampione', d * 2.45, s + 0.6, d > 0 ? 0 : PI); };
    if (piazza) { // la piazza dove si atterra
      const c = s - 1350; if (i % 2 === 0) tree(6.4, 2); if (i % 3 === 0) { add('panchina', d * 4.6, s + 4, d > 0 ? PI : 0); person('signora', d * 5.3, s + 5.5, -d * 1.4); }
      if (i % 4 === 1) { add('tavolino', d * 9.6, s + 3); add('tavolino', d * 9.6, s + 6); person('barista', d * 10.6, s + 4.5, -d * 1.5); }
      if (c > 44 && c <= 52) add('fontana', d * 8.6, s + 2); if (i % 2) walker(); if (c < 26) for (let k = 0; k < 4; k++) person(PEOPLE[(j + k) % 5], d * (2.6 + 0.4 * (k % 2)), s + 0.8 + k * 1.9, -d * 1.5, k);
      continue;
    }
    if (block === 'mercato') {
      const kind = ['pane', 'fiori', 'ortaggi'][j % 3], z = s + 5.44;
      if (p?.key === 'trattoria' || p?.key === 'portici') { add('tavolino', d * 3.31, s + 5.25, 0.06 * d); person('barista', d * 3.3, s + 6.9, -d * 1.36); }
      else { add(kind, 3.05 * d, z, 0, TINTS[j % 5]); person('mercante', d * 3.728, z - 0.24, -d * 1.54); person(j % 2 ? 'cliente' : 'signora', d * 2.42, z + 0.2, d * 1.596, 1); }
      if (i % 2 === (d > 0 ? 0 : 1)) tree(); else if (j % 3 === 0) add('motorino', d * 3.13, s + 1.6, d * 0.18, TINTS[j % 5]);
    } else if (block === 'caffe') {
      if (i % 2 === (d > 0 ? 0 : 1)) { add('tavolino', d * 3.2, s + 2.4); add('tavolino', d * 3.2, s + 5); person('barista', d * 3.5, s + 6.7, -d * 1.4); person('cliente', d * 2.6, s + 3.7, d * 1.5, 1); } else { tree(); add('vaso', d * 3.6, s + 5.6); }
    } else if (block === 'officine' || block === 'fabbriche') {
      if (j % 3 === 0) add('gomme', d * 3.3, s + 5.8, d > 0 ? 0 : PI); else if (j % 3 === 1) add('casse', d * 3.3, s + 3); else add('motorino', d * 3.1, s + 4, d * 0.4, TINTS[j % 5]);
      if (i % 3 === 0) lamp(); if (i % 3 === 1) walker(); if (i % 5 === 2) add('bidone', d * 3.7, s + 7);
    } else if (block === 'cantiere') { if (i % 2) add('casse', d * 3.3, s + 3, j); else walker(); }
    else {
      const busy = block !== 'case' && block !== 'collina';
      if (i % 2 === (d > 0 ? 0 : 1)) tree(); else if (i % 3 === 0) lamp();
      if (p?.shop && busy) { person(j % 2 ? 'cliente' : 'signora', d * 2.9, s + 3.4, d * 1.5); if (j % 3 === 0) person('ragazzo', d * 2.7, s + 5.6, d * 1.3, 2); if (j % 2) add('vaso', d * 3.7, s + 7.4); }
      else if (j % 3 === 0) walker(); else if (j % 4 === 1) add('motorino', d * 3.13, s + 5, d * 0.18, TINTS[j % 5]); else if (j % 4 === 2) { add('panchina', d * 3.2, s + 5, d > 0 ? PI : 0); person('signora', d * 2.9, s + 6.6, -d * 1.2); } else add('vaso', d * 3.6, s + 4.6);
    }
  }
  if (block === 'collina' && i % 3 === 0) add('panni', 0, s + 4, 0, TINTS[0], 1, W);
  if ((block === 'teatri' || block === 'arrivo' || block === 'negozi') && i % 3 === 0) add('bandierine', 0, s + 4, 0, TINTS[0], 1, W);
  if (i >= -1 && i <= 0) for (const d of [-1, 1]) for (let k = 0; k < 5; k++) add(PEOPLE[(k + (d > 0 ? 2 : 0)) % 5], d * (2.35 + 0.3 * (k % 2)), s + 0.8 + k * 1.05, -d * 1.5, PT[(k * 2 + (d > 0 ? 1 : 0)) % 5], 1, { phase: k * 0.23 }); // il pubblico del faccia a faccia
  if (s >= track.length - 8 && s < track.length + 24) for (const d of [-1, 1]) for (let k = 0; k < 6; k++) add(PEOPLE[(k * 2 + (d > 0 ? 1 : 0)) % 5], d * (2.3 + 0.35 * (k % 2)), s + 0.6 + k * 1.3, -d * 1.5, PT[k % 5], 1, { phase: k * 0.31 });
}
// Un incrocio, lungo 16 metri: le case dell'altra strada, i semafori e le auto. Rosso = c'è un furgone di traverso.
function crossing(track, s, city, add, i) {
  const W = { wide: true }, van = track.obstacles.some((o) => o.kind === 'van' && o.s >= s && o.s < s + 16), n = Math.round(s / 8);
  add('semaforo', 2.75, s - 0.4); add(van ? 'luceR' : 'luceV', 2.75, s - 0.4, 0, TINTS[0], 1, { glow: 0.7, wide: true });
  for (const d of [-1, 1]) {
    for (let k = 0; k < 3; k++) add(city.houses[(n * 3 + k * 5 + (d > 0 ? 2 : 0)) % city.houses.length], d > 0 ? 6.95 + 8 * (k + 1) : -6.95 - 8 * k, s + 16.05, -PI / 2, TINTS[(n + k) % 6], 1, W); // di fronte, lungo la via laterale
    for (const k of [0, 1, 2]) add(city.houses[(n * 5 + k * 7 + (d > 0 ? 1 : 0)) % city.houses.length], d * 32, s - 8 + 8 * k + (d < 0 ? 8 : 0), d < 0 ? PI : 0, TINTS[(n + k + 3) % 6], 1, W); // in fondo
    add('platano', d * 9.5, s + 14.6, n, TINTS[1], 0.85, { tree: true }); add('platano', d * 19, s + 14.6, n + 2, TINTS[2], 0.9, { tree: true });
    add('ragazzo', d * 3.4, s + 14.9, d > 0 ? PI : 0, PT[n % 5], 1, { phase: n * 0.2 }); add('signora', d * 4.4, s + 14.7, -1.2 * d, PT[(n + 2) % 5], 1, { phase: n * 0.4 });
    // una fila ferma alla riga (chi viene verso di noi) e una che se ne va e gira l'angolo
    if (!(van && d > 0)) { add('auto', d * 7.2, s + (d > 0 ? 10.6 : 5.6), -d * PI / 2, CARS[(n + (d > 0 ? 1 : 0)) % 6]); add('auto', d * 12.6, s + (d > 0 ? 10.6 : 5.6), -d * PI / 2, CARS[(n + 3 + (d > 0 ? 1 : 0)) % 6]); }
    add('auto', d * 8, s + (d > 0 ? 6 : 10.4), d * PI / 2, CARS[(n + 2 + (d > 0 ? 2 : 0)) % 6], 1, { car: d, wait: n * 1.7 + (d > 0 ? 2.4 : 0) });
  }
}
// Sui tetti: terrazze, panni stesi, antenne, e i tetti delle case attorno.
function roofs(track, i, add, city) {
  const s = i * 8, j = Math.abs(i), W = { wide: true };
  if (s < CITY.roofs.s) { const a = { abs: heightAt(track, CITY.scaffold.s), wide: true }; for (let k = -3; k < 3; k++) add('fronte', 8 * (k + 1), CITY.roofs.s + 0.1, -PI / 2, TINTS[(k + 4) % 6], 1, a); } // la casa su cui si sale
  for (const d of [-1, 1]) {
    const k = (j * 3 + (d > 0 ? 2 : 0)) % 6;
    if (s >= CITY.roofs.s) add(['stendino', 'antenna', 'camino', 'lucernario', 'stendino', 'vaso'][k], d * (k === 3 ? 4.6 : 4), s + 2, d > 0 ? 0 : 0, TINTS[k], 1, k === 0 || k === 4 ? W : {});
    if (j % 4 === (d > 0 ? 0 : 2)) add('serbatoio', d * 5.6, s + 5.5, j, TINTS[0], 0.85, W);
    if (j % 2 === (d > 0 ? 0 : 1)) for (let q = 0; q < 3; q++) add('palazzo', d * (14.5 + q * 12), s - 3 + ((j * 5 + q * 3) % 7), 0, TINTS[(j + q * 2) % 6], 1, { ...W, up: ((j * 7 + q * 5) % 9) * 0.75 - 4.2 + q * 0.6 });
  }
}
