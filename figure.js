// Il corridore in 3D dentro la tela 2D del gioco. I modelli sono i GLB di Codex (apps/runner/art/models).
// Il lettore qui sotto è quello di Codex (art/src/v8_reader.js), con una sola aggiunta: `flat` toglie dalla clip
// l'altezza del salto, perché nel gioco l'altezza la decidono le regole.
// Come si disegna: il modello viene posato (ossa e pieghe calcolate qui, come nello studio di Codex), disegnato
// su una tela WebGL a parte con la stessa luce e lo stesso contorno dello studio, e poi copiato sulla tela del gioco
// nel punto e alla scala che la camera del gioco gli assegna. Vista ortografica lungo la retta camera → corridore.

function decodeRunner(raw) {
  const bytes = raw;
  const r = new DataView(bytes.buffer, bytes.byteOffset), offset = 20 + r.getUint32(12, true), bin = offset + 8;
  const g = JSON.parse(new TextDecoder().decode(bytes.subarray(20, offset)));
  function get(i) {
    const a = g.accessors[i], v = g.bufferViews[a.bufferView], T = ({ 5126: Float32Array, 5123: Uint16Array, 5121: Uint8Array })[a.componentType];
    if (a.sparse) {
      const block = (key) => g.bufferViews[a.sparse[key].bufferView];
      const ix = new Uint16Array(bytes.buffer, bytes.byteOffset + bin + block('indices').byteOffset, a.sparse.count);
      const vals = new T(bytes.buffer, bytes.byteOffset + bin + block('values').byteOffset, 3 * ix.length);
      const expanded = new T(3 * a.count);
      for (let n = 0; n < ix.length; n++) expanded.set(vals.subarray(n * 3, n * 3 + 3), ix[n] * 3);
      return expanded;
    }
    return new T(bytes.buffer, bytes.byteOffset + bin + v.byteOffset, v.byteLength / T.BYTES_PER_ELEMENT);
  }
  const v = g.bufferViews[g.images[0].bufferView], png = bytes.slice(bin + v.byteOffset, bin + v.byteOffset + v.byteLength);
  const bones = g.skins[0].joints.length, rest = get(g.skins[0].inverseBindMatrices);
  const parents = Array(bones).fill(-1), head = g.nodes.findIndex((n) => n.name === 'Head');
  g.nodes.forEach((b, j) => (b.children || []).forEach((i) => (parents[i] = j)));
  const face = g.meshes[1], prims = [...g.meshes[0].primitives, face.primitives[0]];
  const count = prims.reduce((s, p) => s + g.accessors[p.attributes.POSITION].count, 0);
  const surf = new Float32Array(count * 6), output = new Float32Array(count * 6), indices = [];
  const parts = prims.map((p) => Object.fromEntries(Object.entries(p.attributes).map(([k, a]) => [k, get(a)])));
  let k = 0;
  for (let j = 0; j < parts.length; j++) {
    const p = parts[j];
    for (const i of get(prims[j].indices)) indices.push(i + k);
    for (let i = 0; i < p.POSITION.length / 3; i++, k++) {
      for (let b = 0; b < 3; b++) surf[k * 6 + b] = p.COLOR_0[i * 3 + b];
      surf[k * 6 + 3] = prims[j].material; surf[k * 6 + 4] = p.TEXCOORD_0[2 * i]; surf[k * 6 + 5] = p.TEXCOORD_0[2 * i + 1];
    }
  }
  const tris = new Uint16Array(indices);
  const morph = prims[2].targets.map((t) => [get(t.POSITION), get(t.NORMAL)]);
  const cloth = prims.slice(0, 2).map((p) => (p.targets || []).map((t) => [get(t.POSITION), get(t.NORMAL)]));
  const body = g.nodes.findIndex((n) => n.mesh === 0);
  const animations = {};
  for (const a of g.animations) {
    const channels = a.channels.map((c) => { const s = a.samplers[c.sampler]; return [c.target.node, c.target.path, get(s.input), get(s.output)]; });
    animations[a.name] = { duration: channels[0][2].at(-1), channels };
  }
  const skin = Array.from({ length: bones }, () => new Float64Array(12));
  const local = () => g.nodes.map((n) => ({ translation: n.translation, rotation: n.rotation, weights: n.mesh === 0 ? g.meshes[0].weights : face.weights }));
  function sample(name, time, opts = {}) {
    const p = local();
    for (const [j, key, t, val] of animations[name].channels) {
      let i = 0;
      while (i < t.length - 2 && t[i + 1] < time) i++;
      const f = Math.min(1, Math.max(0, (time - t[i]) / (t[i + 1] - t[i]))), step = val.length / t.length;
      let a = 1 - f, b = f;
      if (key === 'rotation') {
        let dot = 0;
        for (let d = 0; d < 4; d++) dot += val[i * step + d] * val[(i + 1) * step + d];
        if (Math.abs(dot) < 0.9995) { const phi = Math.acos(Math.abs(dot)); a = Math.sin((1 - f) * phi) / Math.sin(phi); b = Math.sin(f * phi) / Math.sin(phi); }
        if (dot < 0) b = -b;
      }
      const z = [];
      for (let d = 0; d < step; d++) z.push(val[i * step + d] * a + val[(i + 1) * step + d] * b);
      p[j][key] = z;
    }
    if (opts.flat) p[1].translation = [p[1].translation[0], 0, p[1].translation[2]]; // l'altezza del salto la mette il gioco
    const weights = (opts.weights || p.at(-1).weights).slice();
    for (let j = 0; j < bones; j++) {
      const [x, y, z, w] = p[j].rotation; const f = 2 / (x * x + y * y + z * z + w * w), l = p[j].translation;
      const R = [1 - f * (y * y + z * z), f * (x * y - z * w), f * (x * z + y * w), l[0],
        f * (x * y + z * w), 1 - f * (x * x + z * z), f * (y * z - x * w), l[1],
        f * (x * z - y * w), f * (y * z + x * w), 1 - f * (x * x + y * y), l[2]];
      const m = skin[j], P = skin[parents[j]];
      if (j === 0) m.set(R);
      else for (let q = 0; q < 12; q += 4) for (let c = 0; c < 4; c++) m[q + c] = P[q] * R[c] + P[q + 1] * R[4 + c] + P[q + 2] * R[8 + c] + (c === 3 ? P[q + 3] : 0);
    }
    const H = new Float64Array(skin[head]);
    for (let j = 0; j < bones; j++) {
      const P = skin[j], kk = j * 16 + 12;
      for (let q = 0; q < 12; q += 4) P[q + 3] += P[q] * rest[kk] + P[q + 1] * rest[kk + 1] + P[q + 2] * rest[kk + 2];
    }
    const influence = p[body].weights || [];
    const relevant = [];
    for (let i = 0; i < influence.length; i++) if (influence[i] > 1e-8) relevant.push(i);
    let at = 0;
    for (let part = 0; part < 3; part++) {
      const a = parts[part], pos = a.POSITION, n = a.NORMAL;
      for (let i = 0, j = 0; i < pos.length; i += 3, j += 4, at += 6) {
        let x = pos[i], y = pos[i + 1], z = pos[i + 2], u = n[i], q = n[i + 1], w = n[i + 2];
        let A = H, B = H, b = 0;
        if (part === 2) {
          for (let m = 0; m < weights.length; m++) {
            const Wm = weights[m]; if (Wm <= 0) continue;
            const d = morph[m][0], t = morph[m][1]; x += Wm * d[i]; y += Wm * d[i + 1]; z += Wm * d[i + 2]; u += Wm * t[i]; q += Wm * t[i + 1]; w += Wm * t[i + 2];
          }
        } else {
          for (let m = 0; m < relevant.length; m++) {
            const kk = relevant[m], f = influence[kk], d = cloth[part][kk][0], h = cloth[part][kk][1];
            x += f * d[i]; y += f * d[i + 1]; z += f * d[i + 2]; u += f * h[i]; q += f * h[i + 1]; w += f * h[i + 2];
          }
          A = skin[a.JOINTS_0[j]]; b = a.WEIGHTS_0[j + 1]; if (b) B = skin[a.JOINTS_0[j + 1]];
        }
        for (let c = 0; c < 3; c++) {
          const rr = c * 4;
          let X = A[rr] * x + A[rr + 1] * y + A[rr + 2] * z + A[rr + 3], N = A[rr] * u + A[rr + 1] * q + A[rr + 2] * w;
          if (b) { X += (B[rr] * x + B[rr + 1] * y + B[rr + 2] * z + B[rr + 3] - X) * b; N += (B[rr] * u + B[rr + 1] * q + B[rr + 2] * w - N) * b; }
          output[at + c] = X; output[at + c + 3] = N;
        }
      }
    }
    return output;
  }
  return { sample, animations, png, tris, surf, output };
}

// ───────── I modelli ─────────
export const FIGURES = { nilo: 'runner_v8.glb', riva: 'runner_v8_riva.glb', zeno: 'runner_v8_zeno.glb' };
const loaded = {}; // nome → { state: 'loading' | 'ready' | 'failed', data, atlas }
let base = './models/';
export function setFigureBase(url) { base = url; }
export function loadFigure(name) {
  if (loaded[name] || !FIGURES[name]) return loaded[name];
  const e = (loaded[name] = { state: 'loading', data: null, atlas: null, texture: null, surf: null, faces: null });
  (async () => {
    const res = await fetch(base + FIGURES[name]);
    if (!res.ok) throw new Error(`${FIGURES[name]}: ${res.status}`);
    e.data = decodeRunner(new Uint8Array(await res.arrayBuffer()));
    e.atlas = await createImageBitmap(new Blob([e.data.png], { type: 'image/png' }));
    e.state = 'ready';
  })().catch((err) => { e.state = 'failed'; console.warn('Modello non caricato:', err); });
  return e;
}
export const figureReady = (name) => loaded[name]?.state === 'ready' && !broken;
export const figureClips = (name) => loaded[name]?.data?.animations ?? null;

// ───────── Il disegno ─────────
// Il riquadro attorno al corridore, in metri: 2 di larghezza, 2,8 di altezza, con i piedi a 0,7 dal bordo basso.
const BOX_W = 2, BOX_H = 2.8, FEET = 0.7, MAX_H = 640, MAX_W = Math.round((MAX_H * BOX_W) / BOX_H);
let gl = null, glCanvas = null, broken = false, kit = null;
function program(vs, fs) {
  const p = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
    const s = gl.createShader(type); gl.shaderSource(s, '#version 300 es\nprecision highp float;\n' + src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    gl.attachShader(p, s);
  }
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
  return p;
}
function init() {
  glCanvas = document.createElement('canvas'); glCanvas.width = MAX_W; glCanvas.height = MAX_H;
  gl = glCanvas.getContext('webgl2', { alpha: true, antialias: false, premultipliedAlpha: false });
  if (!gl) throw new Error('WebGL 2 non disponibile');
  glCanvas.addEventListener('webglcontextlost', () => { broken = true; });
  // luce e contorno: gli stessi dello studio di Codex (art/src/v8_studio.html)
  const prog = program(`
 layout(location=0) in vec3 pos;
 layout(location=1) in vec3 normal;
 layout(location=2) in vec3 color;
 layout(location=3) in float team;
 layout(location=4) in vec2 uv;
 uniform mat3 view;
 uniform vec3 tint;
 uniform vec2 scale;
 uniform float feet;
 out vec2 tex;out vec3 base,N;
 void main(){
  vec3 v=view*pos;
  gl_Position=vec4(scale*v.xy+vec2(0.,feet),-v.z*.5,1);
  N=view*normal;tex=uv;
  vec3 s=color*mix(vec3(1),tint,team);
  base=mix(12.92*s,1.055*pow(max(s,vec3(0)),vec3(1./2.4))-.055,step(.0031308,s));
 }`, `
 in vec2 tex;in vec3 base,N;
 uniform sampler2D pigment;
 out vec4 result;
 void main(){
  vec3 n=normalize(N);
  float l=dot(n,vec3(-.53,.69,.49));
  float m=.62+.165*clamp((l+.26)*22.,0.,1.)+.194*clamp((l-.12)*27.,0.,1.)+.084*clamp((l-.85)*20.,0.,1.)+.012*l;
  vec3 t=base*texture(pigment,tex).rgb;
  vec3 c=t*(m+vec3(-.105,-.069,.054)*clamp(.24-l,0.,1.));
  c+=vec3(.13,.124,.165)*clamp((dot(n,vec3(.61,.65,-.35))-.36)*9.,0.,1.);
  result=vec4(c,1);
 }`);
  const edge = program(`
 uniform vec2 part;
 out vec2 coord;
 void main(){vec2 c=vec2((gl_VertexID<<1)&2,gl_VertexID&2);coord=c*part;gl_Position=vec4(c*2.-1.,0,1);}`, `
 in vec2 coord;
 uniform sampler2D rgb,depthMap;
 uniform vec2 delta;
 uniform float alpha;
 out vec4 fc;
 void main(){
  vec4 v=texture(rgb,coord);
  float z=texture(depthMap,coord).r;
  vec2 dx=vec2(delta.x,0),dy=vec2(0,delta.y);
  float nearby=min(min(texture(depthMap,coord+dx).r,texture(depthMap,coord-dx).r),
                   min(texture(depthMap,coord+dy).r,texture(depthMap,coord-dy).r));
  if(z-nearby>.008)v=vec4(.078,.06,.139,1.);
  fc=vec4(v.rgb,v.a*alpha);
 }`);
  const texture = (linear) => {
    const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    for (const p of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, p, linear ? gl.LINEAR : gl.NEAREST);
    for (const p of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, p, gl.CLAMP_TO_EDGE);
    return t;
  };
  const fbo = gl.createFramebuffer(), shaded = texture(true), dep = texture(false);
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.bindTexture(gl.TEXTURE_2D, shaded); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, MAX_W, MAX_H, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, shaded, 0);
  gl.bindTexture(gl.TEXTURE_2D, dep); gl.texImage2D(gl.TEXTURE_2D, 0, gl.DEPTH_COMPONENT24, MAX_W, MAX_H, 0, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, null);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, dep, 0);
  if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error('FBO');
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  const loc = (p, k) => gl.getUniformLocation(p, k);
  kit = { prog, edge, fbo, shaded, dep, texture,
    u: { view: loc(prog, 'view'), tint: loc(prog, 'tint'), scale: loc(prog, 'scale'), feet: loc(prog, 'feet'), pigment: loc(prog, 'pigment') },
    e: { part: loc(edge, 'part'), rgb: loc(edge, 'rgb'), depthMap: loc(edge, 'depthMap'), delta: loc(edge, 'delta'), alpha: loc(edge, 'alpha') } };
}
function buffers(e) { // la prima volta che un modello viene disegnato: i suoi dati vanno alla scheda grafica
  const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
  const buf = (target, data, usage) => { const b = gl.createBuffer(); gl.bindBuffer(target, b); gl.bufferData(target, data, usage); return b; };
  const attr = (i, n, o) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, gl.FLOAT, false, 24, o); };
  e.anim = buf(gl.ARRAY_BUFFER, e.data.output, gl.DYNAMIC_DRAW); attr(0, 3, 0); attr(1, 3, 12);
  buf(gl.ARRAY_BUFFER, e.data.surf, gl.STATIC_DRAW); attr(2, 3, 0); attr(3, 1, 12); attr(4, 2, 16);
  buf(gl.ELEMENT_ARRAY_BUFFER, e.data.tris, gl.STATIC_DRAW);
  gl.bindVertexArray(null);
  e.vao = vao;
  e.texture = kit.texture(true);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, e.atlas);
}
const lin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const tintOf = (hex) => { const n = parseInt(hex.slice(1), 16); return [lin(((n >> 16) & 255) / 255), lin(((n >> 8) & 255) / 255), lin((n & 255) / 255)]; };

// Disegna il modello `name` sulla tela `ctx`.
// x, y: dove cadono i piedi (il punto a terra fra le due scarpe), nelle coordinate della tela; k: pixel per metro lì.
// dir: la direzione camera → corridore nel mondo del gioco (x a destra, y in alto, z lungo la pista), di lunghezza 1.
// clip, time: la posa; tint: il colore di squadra; alpha: trasparenza; px: pixel veri per unità della tela.
// Torna false se il modello non è ancora pronto (chi chiama disegna allora la figura provvisoria).
export function drawFigure(ctx, name, { x, y, k, dir, clip, time, tint = '#d1b998', alpha = 1, px = 1 }) {
  const e = loaded[name];
  if (!e || e.state !== 'ready' || broken) return false;
  try {
    if (!gl) init();
    if (!e.vao) buffers(e);
    const a = e.data.animations[clip] ? clip : 'run', dur = e.data.animations[a].duration;
    const out = e.data.sample(a, Math.max(0, Math.min(dur, time)), { flat: true });
    const ppm = Math.min(k * px, MAX_H / BOX_H), w = Math.max(2, Math.round(BOX_W * ppm)), h = Math.max(2, Math.round(BOX_H * ppm));
    // gli assi della vista: destra, alto, verso chi guarda. Il modello ha x verso la propria sinistra, il gioco verso destra.
    const [fx, fy, fz] = dir, hl = Math.hypot(fx, fz) || 1, rx = fz / hl, rz = -fx / hl, ux = fy * rz, uy = fz * rx - fx * rz, uz = -fy * rx;
    gl.bindFramebuffer(gl.FRAMEBUFFER, kit.fbo);
    gl.viewport(0, 0, MAX_W, MAX_H); gl.clearColor(0, 0, 0, 0); gl.clearDepth(1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.viewport(0, 0, w, h);
    gl.useProgram(kit.prog); gl.bindVertexArray(e.vao);
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.enable(gl.CULL_FACE);
    gl.bindBuffer(gl.ARRAY_BUFFER, e.anim); gl.bufferSubData(gl.ARRAY_BUFFER, 0, out);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, e.texture); gl.uniform1i(kit.u.pigment, 0);
    gl.uniformMatrix3fv(kit.u.view, false, [-rx, -ux, fx, 0, uy, -fy, rz, uz, -fz]);
    gl.uniform3fv(kit.u.tint, tintOf(tint));
    gl.uniform2f(kit.u.scale, (2 * ppm) / w, (2 * ppm) / h); gl.uniform1f(kit.u.feet, -1 + (2 * FEET) / BOX_H);
    gl.drawElements(gl.TRIANGLES, e.data.tris.length, gl.UNSIGNED_SHORT, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.bindVertexArray(null); gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE);
    gl.viewport(0, 0, MAX_W, MAX_H); gl.clear(gl.COLOR_BUFFER_BIT);
    gl.viewport(0, 0, w, h);
    gl.useProgram(kit.edge);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, kit.shaded); gl.uniform1i(kit.e.rgb, 0);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, kit.dep); gl.uniform1i(kit.e.depthMap, 1);
    gl.activeTexture(gl.TEXTURE0);
    const pen = Math.max(1, Math.min(0.0045 * ppm, 3));
    gl.uniform2f(kit.e.part, w / MAX_W, h / MAX_H); gl.uniform2f(kit.e.delta, pen / MAX_W, pen / MAX_H); gl.uniform1f(kit.e.alpha, alpha);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    const s = ppm / k; // pixel del riquadro per unità della tela
    ctx.drawImage(glCanvas, 0, MAX_H - h, w, h, x - w / (2 * s), y - (h * (1 - FEET / BOX_H)) / s, w / s, h / s);
    return true;
  } catch (err) {
    broken = true; console.warn('Disegno 3D spento:', err);
    return false;
  }
}
