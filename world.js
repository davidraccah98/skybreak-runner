// La gara in 3D: la via del mercato modellata da Codex (apps/runner/art/models), disegnata con WebGL 2 e senza librerie.
// Le regole non passano da qui: main.ts dice a ogni fotogramma dove sono camera, corridori, colpi e ostacoli, e questo
// file li disegna. Lo spazio è quello della pista (vedi shapes.ts): x di lato, y in alto, d = metri davanti a me.
// Curve e pendenze si applicano nello shader: la pista è dritta nei dati e viene piegata al momento del disegno.
//
// Un fotogramma: 1) ombre del sole su una mappa; 2) la scena con luce a fasce, su una tela con antialias;
// 3) il contorno a inchiostro, il cielo e i colori finali.
import { levelAt, heightAt, latAt, headAt, fallAt, CITY } from './core/index.js';
import { buildCity, planFacades, decorAt, inCrossing, onRoofs, onScaffold, inPiazza } from './citta.js';

const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const PI = Math.PI;
let base = './models/', skyURL = './cielo.png';
export function setWorldBase(models, sky) { base = models; skyURL = sky; }

// ───────── Quali modelli ─────────
export const HEROES = { nilo: 'runner_v14', riva: 'runner_v14_riva', zeno: 'runner_v14_zeno' };
export const PROPS = {
  road: 'v12_road_mercato', side: 'v12_lato_pietra', low: 'v13_low_frutta', high: 'v12_high_fermata', wall: 'v12_wall_edicola',
  forno: 'v13_forno', fiorista: 'v13_fiorista', sartoria: 'v13_sartoria', pescheria: 'v13_pescheria', trattoria: 'v12_trattoria', portici: 'v12_portici',
  platano: 'v12_platano', motorino: 'v12_motorino', tavolino: 'v12_tavolino', pane: 'v13_pane', fiori: 'v13_fiori', ortaggi: 'v13_ortaggi',
  mercante: 'v13_mercante', cliente: 'v13_cliente', signora: 'v13_signora', ragazzo: 'v13_ragazzo', passante: 'v12_passante', barista: 'v12_barista',
  auto: 'v12_auto',
};
const FACADE_SET = new Set(['forno', 'fiorista', 'portici', 'sartoria', 'pescheria', 'trattoria']); // si disegnano per ultime: stanno dietro a tutto
let city = null;
const TINTS = [[1, 1, 1], [0.89, 0.94, 0.99], [1, 0.894, 0.82], [0.86, 0.9, 0.96], [0.94, 1, 0.95]];

// ───────── Lettura dei GLB ─────────
async function fetchGLB(name) {
  const res = await fetch(`${base}${name}.glb`);
  if (!res.ok) throw new Error(`${name}: ${res.status}`);
  let raw = await res.arrayBuffer(); const head = new Uint8Array(raw, 0, 2);
  if (head[0] === 0x1f && head[1] === 0x8b) raw = await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer(); // compressi da src/modelli.py
  const v = new DataView(raw), jl = v.getUint32(12, true), bin = 28 + jl;
  const g = JSON.parse(new TextDecoder().decode(new Uint8Array(raw, 20, jl)));
  const get = (i) => {
    const a = g.accessors[i], T = { 5126: Float32Array, 5125: Uint32Array, 5123: Uint16Array, 5121: Uint8Array }[a.componentType];
    const size = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 }[a.type], read = (view, n) => new T(raw, bin + (g.bufferViews[view].byteOffset ?? 0), n);
    if (!a.sparse) return new T(raw, bin + (g.bufferViews[a.bufferView].byteOffset ?? 0) + (a.byteOffset ?? 0), a.count * size);
    const out = new T(a.count * size), ix = new Uint16Array(raw, bin + (g.bufferViews[a.sparse.indices.bufferView].byteOffset ?? 0), a.sparse.count);
    const vals = read(a.sparse.values.bufferView, ix.length * size);
    for (let n = 0; n < ix.length; n++) for (let c = 0; c < size; c++) out[ix[n] * size + c] = vals[n * size + c];
    return out;
  };
  let image = null;
  if (g.images) {
    const bv = g.bufferViews[g.images[0].bufferView];
    image = await createImageBitmap(new Blob([new Uint8Array(raw, bin + (bv.byteOffset ?? 0), bv.byteLength)], { type: g.images[0].mimeType ?? 'image/png' }), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  }
  return { g, get, image };
}
const srgb = (c) => Math.pow(c, 1 / 2.2);
// posizione 3, normale 3, colore 3, uv 2
function interleave(get, at) {
  const p = get(at.POSITION), n = get(at.NORMAL), c = get(at.COLOR_0), u = at.TEXCOORD_0 === undefined ? null : get(at.TEXCOORD_0);
  const out = new Float32Array((p.length / 3) * 11);
  for (let i = 0, k = 0; i < p.length; i += 3, k += 11) {
    for (let j = 0; j < 3; j++) { out[k + j] = p[i + j]; out[k + 3 + j] = n[i + j]; out[k + 6 + j] = srgb(c[i + j]); }
    if (u) { out[k + 9] = u[(i * 2) / 3]; out[k + 10] = u[(i * 2) / 3 + 1]; }
  }
  return out;
}

// ───────── Shader ─────────
const WARP_N = 800, WARP_BACK = 110; // la forma della pista attorno a me: un campione ogni mezzo metro, da 110 m dietro a 290 davanti
const COMMON = `
uniform highp sampler2D warp;
uniform vec3 eye; uniform vec3 axR, axU, axF;
uniform vec4 lens;   // fuoco in pixel, larghezza, altezza, riga dello schermo dove cade lo sguardo
uniform vec3 roll;   // coseno, seno, riga attorno a cui si inclina
uniform mat3 sunM; uniform vec4 sunBox;
uniform float time;
vec2 bendAt(float d){
 float t=clamp((d+${WARP_BACK}.)*2.,0.,${WARP_N - 2}.);int i=int(t);
 return mix(texelFetch(warp,ivec2(i,0),0).xy,texelFetch(warp,ivec2(i+1,0),0).xy,t-float(i));
}
vec3 track(vec3 p){return vec3(p.xy+bendAt(p.z),p.z);}
vec3 toSun(vec3 w){vec3 q=sunM*w;return vec3((q.xy-sunBox.xy)/sunBox.z,q.z/sunBox.w);}
vec4 toScreen(vec3 w){
 vec3 q=w-eye;float z=dot(q,axF);
 vec2 s=vec2(dot(q,axR),-dot(q,axU))*lens.x+vec2(0.,(lens.w-roll.z)*z);
 s=vec2(roll.x*s.x-roll.y*s.y,roll.y*s.x+roll.x*s.y);
 return vec4(2.*s.x/lens.y,(1.-2.*roll.z/lens.z)*z-2.*s.y/lens.z,z*1.0018-.36,z);
}
#ifdef SHADOW
void place(vec3 w){vec3 q=toSun(w);gl_Position=vec4(q.xy,q.z,1.);}
#else
void place(vec3 w){gl_Position=toScreen(w);}
#endif`;
const LIGHT = `
const vec3 SUN=vec3(-.44,.774,-.454);
vec3 bands(vec3 n,float extra){
 float q=dot(n,SUN);
 float sh=.659+.133*clamp((q+.28)*10.,0.,1.)+.166*clamp((q-.06)*14.,0.,1.)+.131*clamp((q-.67)*14.,0.,1.)+extra;
 return vec3(sh)+vec3(-.083,-.077,.043)*clamp(.24-q,0.,1.);
}`;
const VS_THING = `
layout(location=0) in vec3 p;layout(location=1) in vec3 n;layout(location=2) in vec3 color;layout(location=3) in vec2 uv;
layout(location=4) in vec4 iPos;   // x, y, d, rotazione
layout(location=5) in vec4 iTint;  // colore, bagliore
layout(location=6) in vec4 iForm;  // scala x y z, fase dell'animazione
layout(location=7) in vec2 iKind;  // 1 = facciata sdraiata (caduta libera); trasparenza
uniform int mode;                  // 0 oggetto, 1 terreno e segni, 2 albero, 3 senza luce
uniform int frames; uniform int morphW; uniform int morphN; uniform highp sampler2D morph;
out vec3 vTint;out vec2 vUv;out vec3 vW;out vec3 vN;out vec3 vSun;out float vGlow;out float vA;out float vLit;
vec3 delta(int f,int k){int i=(f*morphN+gl_VertexID)*2+k;return texelFetch(morph,ivec2(i%morphW,i/morphW),0).xyz;}
void main(){
 vec3 a=p,m=n;
 if(frames>0){
  float u=fract(iForm.w)*float(frames);int h=int(u)%frames,k=(h+1)%frames;float f=fract(u);
  a+=mix(delta(h,0),delta(k,0),f);m+=mix(delta(h,1),delta(k,1),f);
 }
 a*=iForm.xyz;m/=max(iForm.xyz,vec3(.001));
 if(mode==2){float w=max(0.,a.y-1.8);a.x+=w*.035*sin(time*1.7+iPos.z*.0+iPos.x*3.+a.z);a.z+=w*.03*sin(time*1.3+a.x*2.);}
 if(iKind.x>.5){ // una facciata sdraiata lungo la pista: pavimento, pareti o soffitto del cortile
  a=vec3(4.-a.z,-a.x,a.y);m=vec3(-m.z,-m.x,m.y);
  float g=iKind.x-1.,cg=cos(g),sg=sin(g);a.xy=vec2(a.x*cg-a.y*sg,a.x*sg+a.y*cg);m.xy=vec2(m.x*cg-m.y*sg,m.x*sg+m.y*cg);
#ifdef SHADOW
  gl_Position=vec4(2.,2.,2.,1.);return;
#endif
 }
 float c=cos(iPos.w),s=sin(iPos.w);
 a=vec3(a.x*c+a.z*s,a.y,a.z*c-a.x*s);m=normalize(vec3(m.x*c+m.z*s,m.y,m.z*c-m.x*s));
 vec3 w=a+iPos.xyz;w=iKind.x<-.5?vec3(w.x+bendAt(w.z).x,w.yz):track(w); // −1: quota fissa, non segue la pendenza
 place(w);
 vec3 l=mode==1||mode==3?vec3(1.):bands(m,mode==2?.048:0.);
 vTint=color*iTint.rgb*l;vUv=uv;vW=w;vN=m;vSun=toSun(w+m*.04);vGlow=iTint.w;vA=iKind.y;
 vLit=mode==3||(mode==1&&uv.x>1.5)?0.:smoothstep(.02,.22,dot(m,SUN));
}`;
const VS_HERO = `
layout(location=0) in vec3 p;layout(location=1) in vec3 n;layout(location=2) in vec3 color;layout(location=3) in vec2 uv;
layout(location=4) in vec4 bone;   // due ossa, peso della seconda, parte (0 corpo, 1 targa di squadra, 2 viso)
uniform vec4 B[162]; uniform vec4 at;uniform vec2 pitch; uniform vec4 squad; uniform vec4 look; // look: tinta piena e quanto
uniform ivec4 mi[2]; uniform vec4 mw[2]; uniform int morphW; uniform int morphN; uniform highp sampler2D morph;
out vec3 vTint;out vec2 vUv;out vec3 vW;out vec3 vN;out vec3 vSun;out float vGlow;out float vA;out float vLit;
vec3 delta(int f,int k){int i=(f*morphN+gl_VertexID)*2+k;return texelFetch(morph,ivec2(i%morphW,i/morphW),0).xyz;}
void main(){
 vec3 a=p,m=n;int part=bone.w>1.5?1:0;
 for(int i=0;i<4;i++){float w=mw[part][i];if(w>0.){a+=w*delta(mi[part][i],0);m+=w*delta(mi[part][i],1);}}
 int j=int(bone.x+.5)*3,k=int(bone.y+.5)*3;float b=bone.z;
 vec4 r0=mix(B[j],B[k],b),r1=mix(B[j+1],B[k+1],b),r2=mix(B[j+2],B[k+2],b);
 vec4 h=vec4(a,1.);a=vec3(dot(r0,h),dot(r1,h),dot(r2,h));m=vec3(dot(r0.xyz,m),dot(r1.xyz,m),dot(r2.xyz,m));
 // in caduta libera il corpo si stende in avanti, attorno al bacino
 float cp=cos(pitch.x),sp=sin(pitch.x);a.y-=pitch.y;a=vec3(a.x,a.y*cp-a.z*sp,a.z*cp+a.y*sp);a.y+=pitch.y;m=vec3(m.x,m.y*cp-m.z*sp,m.z*cp+m.y*sp);
 float c=cos(at.w),s=sin(at.w);
 a=vec3(a.x*c+a.z*s,a.y,a.z*c-a.x*s);m=normalize(vec3(m.x*c+m.z*s,m.y,m.z*c-m.x*s));
 vec3 w=track(a+at.xyz);place(w);
 vec3 t=bone.w>.5&&bone.w<1.5?color*squad.rgb*1.4:color;
 vTint=t*bands(m,.03)+vec3(.15,.12,.10)*clamp((dot(m,vec3(.61,.65,.35))-.36)*9.,0.,1.);
 vTint=mix(vTint,look.rgb*(.55+.6*bands(m,0.)),look.a);
 vUv=uv;vW=w;vN=m;vSun=toSun(w+m*.05);vGlow=0.;vA=1.;vLit=.6*smoothstep(.02,.22,dot(m,SUN)); // chi corre resta leggibile anche all'ombra
}`;
const FS_SCENE = `
in vec3 vTint;in vec2 vUv;in vec3 vW;in vec3 vN;in vec3 vSun;in float vGlow;in float vA;in float vLit;
uniform sampler2D skin; uniform highp sampler2DShadow sunMap; uniform vec3 eye;
uniform vec4 haze;     // colore, densità
uniform vec2 mist;     // nebbia delle carte: distanza a cui non si vede più, quanto
uniform float cut;     // oltre questi metri non si disegna (una svolta ancora da fare)
uniform highp int mode; uniform float flatSkin; uniform float ghost; uniform int fresnel;
layout(location=0) out vec4 result;
float sun(){
 vec3 q=vSun*.5+.5;
 if(q.x<.002||q.x>.998||q.y<.002||q.y>.998||q.z>1.)return 1.;
 float e=1./2048.,s=0.;
 for(int i=0;i<4;i++)s+=texture(sunMap,vec3(q.xy+vec2(float(i&1)-.5,float(i>>1)-.5)*e*1.4,q.z-.0011));
 s*=.25;
 vec2 b=min(q.xy,1.-q.xy);return mix(1.,s,smoothstep(.002,.06,min(b.x,b.y)));
}
void main(){
 float z=1./gl_FragCoord.w;
 if(vW.z>cut)discard;
 // ciò che finisce addosso alla camera si dirada invece di coprire tutto
 float veil=mode==2?6.5:2.6; // le chiome si diradano prima: dalle corsie esterne coprirebbero la strada
 if(ghost<.5&&(mode==2||vN.y<.98)&&z<veil){float g=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))));if(g>smoothstep(veil*.27,veil,z))discard;}
 vec3 c=vTint*mix(texture(skin,vUv).rgb,vec3(1.),flatSkin);
 float dark=(1.-sun())*vLit;
 c*=mix(vec3(1.),vec3(.66,.64,.80),dark);
 c+=vGlow*vTint*.55;
 float a=vA;
 if(fresnel==1){vec3 v=normalize(eye-vW);float f=1.-abs(dot(normalize(vN),v));c=vTint*(1.+.6*f);a=vA*(.12+.95*pow(f,2.2));}
 float f=1.-exp(-pow(max(0.,z-26.)*haze.w,1.35));
 c=mix(c,haze.rgb,f);
 c=mix(c,vec3(.86,.89,.93),mist.y*smoothstep(.45,1.,z/mist.x));
 result=vec4(c,a);
}`;
const VS_FULL = 'out vec2 uv;void main(){uv=vec2((gl_VertexID<<1)&2,gl_VertexID&2);gl_Position=vec4(uv*2.-1.,0.,1.);}';
const FS_POST = `
in vec2 uv;uniform sampler2D base,cielo;uniform highp sampler2D depths;
uniform vec4 lens;uniform vec3 roll;uniform vec4 skyAt; // giro dello sguardo, riga dell'orizzonte, caduta, velocità
uniform vec2 mist;uniform vec3 fogColor;uniform float ink;uniform float below;
layout(location=0) out vec4 result;
float iz(vec2 d){return (1.0018-(texture(depths,uv+d).r*2.-1.))/.36;}
void main(){
 vec2 dx=vec2(ink/lens.y,0.),dy=vec2(0.,ink/lens.z);
 float z=iz(vec2(0.));vec3 c;
 vec2 px=vec2(uv.x-.5,1.-uv.y)*lens.yz;px.y-=roll.z;px=vec2(roll.x*px.x+roll.y*px.y,-roll.y*px.x+roll.x*px.y);px.y+=roll.z;
 vec2 toward=(vec2(.5,1.-lens.w/lens.z)-uv);
 if(z<.0052){
  float v=px.y/lens.x-skyAt.y/lens.x;                       // tangente dell'altezza sotto l'orizzonte
  vec2 q=vec2(skyAt.x*.62+px.x/lens.x*.62,1.+v*1.25);
  c=texture(cielo,vec2(q.x,clamp(q.y,0.004,.996))).rgb;
  c=mix(c,fogColor,smoothstep(-.32,.0,v)*.62);
  if(skyAt.z>.01){ // in caduta: in fondo al cortile, la strada che si avvicina
   vec2 g=(px-vec2(0.,skyAt.y))/lens.x/max(below,.001);float r=max(abs(g.x),abs(g.y)*1.25);
   vec3 deep=mix(vec3(.36,.35,.42),vec3(.80,.74,.66),step(.36,abs(g.x)));deep=mix(deep,vec3(.95,.93,.84),step(abs(g.x),.02)*step(.5,fract(g.y*4.)));
   deep=mix(deep,vec3(.80,.87,.92),smoothstep(.75,1.25,r));c=mix(c,mix(vec3(.80,.87,.92),deep,clamp(below*3.2,0.,1.)),skyAt.z);
  }
  c=mix(c,vec3(.86,.89,.93),mist.y);
 }else c=texture(base,uv).rgb;
 // velocità: i bordi si allungano verso il punto di fuga
 float rim=smoothstep(.22,.75,length(toward*vec2(.8,1.)))*skyAt.w;
 if(rim>.01&&z>=.0052){for(int i=1;i<5;i++)c+=texture(base,uv+toward*rim*.022*float(i)).rgb;c/=5.;}
 float near=min(min(iz(dx),iz(-dx)),min(iz(dy),iz(-dy)));
 float s=.86*clamp((z*.984-near-z*z*.046)*36./max(z,1e-4),0.,1.)*clamp(z*13.,0.,1.);
 c=mix(c,vec3(.10,.082,.165),s*(1.-rim*.5)*(1.-mist.y*.6));
 // colori finali: ombre fredde, luci calde, un filo di contrasto
 float l=dot(c,vec3(.3,.59,.11));
 c=mix(vec3(l),c,1.16);c=mix(c,c*c*(3.-2.*c),.30);
 c+=vec3(.022,.008,-.016)*smoothstep(.45,.95,l);
 float vg=length((uv-.5)*vec2(.85,1.));c*=1.-.24*smoothstep(.42,.82,vg);
 result=vec4(c,1.);
}`;

let gl = null, canvas = null, K = null; // K: programmi, tele e texture
export let state = 'off'; // off, loading, ready, failed
export let progress = 0;
const props = {}, heroes = {};
let white = null;

function program(vs, fs, defs = '') {
  const p = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
    const s = gl.createShader(type);
    gl.shaderSource(s, `#version 300 es\n${defs}precision highp float;precision highp int;\n${src}`); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    gl.attachShader(p, s);
  }
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
  const u = {};
  for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) { const n = gl.getActiveUniform(p, i).name; u[n.replace('[0]', '')] = gl.getUniformLocation(p, n); }
  gl.useProgram(p); // ogni immagine ha un posto fisso
  for (const [n, slot] of [['skin', 0], ['warp', 1], ['sunMap', 2], ['morph', 3], ['base', 4], ['depths', 5], ['cielo', 6]]) if (u[n]) gl.uniform1i(u[n], slot);
  return { p, u };
}
function tex(slot, { image, w, h, internal, format, type, data, filter = gl.LINEAR, wrap = gl.CLAMP_TO_EDGE, mips = false }) {
  const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + slot); gl.bindTexture(gl.TEXTURE_2D, t);
  if (image) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
  else gl.texImage2D(gl.TEXTURE_2D, 0, internal, w, h, 0, format, type, data ?? null);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mips ? gl.LINEAR_MIPMAP_LINEAR : filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
  if (mips) { gl.generateMipmap(gl.TEXTURE_2D); const ex = gl.getExtension('EXT_texture_filter_anisotropic'); if (ex) gl.texParameterf(gl.TEXTURE_2D, ex.TEXTURE_MAX_ANISOTROPY_EXT, 4); }
  return t;
}
// le forme di un'animazione (posizione e normale, uno scarto per vertice) stanno in un'immagine letta dallo shader
function morphTexture(n, list) {
  const W = 2048, H = Math.ceil((n * list.length * 2) / W), data = new Float32Array(W * H * 4);
  list.forEach((put, f) => put((v, dp, dn, i) => { const o = (f * n + v) * 8; for (let c = 0; c < 3; c++) { data[o + c] = dp[i + c]; data[o + 4 + c] = dn[i + c]; } }));
  return { t: tex(3, { w: W, h: H, internal: gl.RGBA16F, format: gl.RGBA, type: gl.FLOAT, data, filter: gl.NEAREST }), W, n };
}
const FLOATS = 14; // per ogni copia: posizione e giro 4, colore e bagliore 4, scala e fase 4, tipo e trasparenza 2
function thing(data, idx, { image = null, frames = 0, morph = null, cycle = 1, mode = 0 } = {}) {
  const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
  const buf = (target, d, usage) => { const b = gl.createBuffer(); gl.bindBuffer(target, b); gl.bufferData(target, d, usage); return b; };
  buf(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
  [[0, 3, 0], [1, 3, 12], [2, 3, 24], [3, 2, 36]].forEach(([i, n, o]) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, gl.FLOAT, false, 44, o); });
  buf(gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW);
  const inst = buf(gl.ARRAY_BUFFER, 64 * FLOATS * 4, gl.DYNAMIC_DRAW);
  [[4, 4, 0], [5, 4, 16], [6, 4, 32], [7, 2, 48]].forEach(([i, n, o]) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, gl.FLOAT, false, FLOATS * 4, o); gl.vertexAttribDivisor(i, 1); });
  gl.bindVertexArray(null);
  return { vao, inst, cap: 64, count: idx.length, type: idx instanceof Uint32Array ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT, frames, morph, cycle, mode,
    skin: image ? tex(0, { image, mips: true }) : null, list: [], n: 0, buf: new Float32Array(64 * FLOATS) };
}

async function loadProp(key) {
  const { g, get, image } = await fetchGLB(PROPS[key]);
  const pr = g.meshes[0].primitives[0], data = interleave(get, pr.attributes), idx = get(pr.indices), n = data.length / 11, T = pr.targets ?? [];
  if (key === 'high') for (let v = 1; v < data.length; v += 11) data[v] = data[v] > 0.7 ? 1 + ((data[v] - 0.75) * 1.5) / 1.75 : data[v] / 0.75; // il passaggio sotto è di 1 metro (OBSTACLE_SHAPES)
  const morph = T.length ? morphTexture(n, T.map((t) => { const dp = get(t.POSITION), dn = get(t.NORMAL); return (put) => { for (let v = 0; v < n; v++) put(v, dp, dn, v * 3); }; })) : null;
  props[key] = thing(data, idx, { image, frames: T.length, morph, cycle: T.length ? get(g.animations[0].samplers[0].input).at(-1) : 1, mode: key === 'platano' ? 2 : 0 });
}

// ───────── I corridori ─────────
async function loadHero(name) {
  const { g, get, image } = await fetchGLB(HEROES[name]);
  const face = g.meshes[1], prims = [...g.meshes[0].primitives, face.primitives[0]];
  const parts = prims.map((p) => interleave(get, p.attributes)), counts = parts.map((p) => p.length / 11), n = counts.reduce((a, b) => a + b, 0);
  const head = g.nodes.findIndex((b) => b.name === 'Head'), bones = g.skins[0].joints.length, rest = get(g.skins[0].inverseBindMatrices);
  const data = new Float32Array(n * 11), bone = new Float32Array(n * 4), idx = [], offs = [];
  let at = 0;
  prims.forEach((p, k) => {
    if (k === 2) for (let v = 0; v < parts[k].length; v += 11) for (let c = 0; c < 3; c++) parts[k][v + c] -= rest[head * 16 + 12 + c]; // il viso è scritto rispetto alla testa: lo si porta nello spazio del corpo
    offs.push(at); data.set(parts[k], at * 11);
    for (const i of get(p.indices)) idx.push(i + at);
    const J = k < 2 ? get(p.attributes.JOINTS_0) : null, Wt = k < 2 ? get(p.attributes.WEIGHTS_0) : null;
    for (let v = 0; v < counts[k]; v++) { const o = (at + v) * 4; if (J) { bone[o] = J[v * 4]; bone[o + 1] = J[v * 4 + 1]; bone[o + 2] = Wt[v * 4 + 1]; bone[o + 3] = p.material === 1 ? 1 : 0; } else { bone[o] = bone[o + 1] = head; bone[o + 3] = 2; } }
    at += counts[k];
  });
  const TB = prims[0].targets?.length ?? 0, TF = prims[2].targets?.length ?? 0;
  const list = Array.from({ length: Math.max(TB, TF) }, (_, f) => (put) => prims.forEach((p, k) => {
    const t = p.targets?.[f]; if (!t) return;
    const dp = get(t.POSITION), dn = get(t.NORMAL); for (let v = 0; v < counts[k]; v++) put(offs[k] + v, dp, dn, v * 3);
  }));
  const morph = morphTexture(n, list);
  const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
  const buf = (target, d) => { const b = gl.createBuffer(); gl.bindBuffer(target, b); gl.bufferData(target, d, gl.STATIC_DRAW); };
  buf(gl.ARRAY_BUFFER, data); [[0, 3, 0], [1, 3, 12], [2, 3, 24], [3, 2, 36]].forEach(([i, c, o]) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, c, gl.FLOAT, false, 44, o); });
  buf(gl.ARRAY_BUFFER, bone); gl.enableVertexAttribArray(4); gl.vertexAttribPointer(4, 4, gl.FLOAT, false, 16, 0);
  buf(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(idx)); gl.bindVertexArray(null);
  const parents = Array(bones).fill(-1); g.nodes.forEach((b, j) => (b.children ?? []).forEach((c) => (parents[c] = j)));
  const clips = {};
  for (const a of g.animations) {
    const channels = a.channels.map((c) => { const s = a.samplers[c.sampler]; return { node: c.target.node, path: c.target.path, t: get(s.input), v: get(s.output) }; });
    clips[a.name] = { duration: Math.max(...channels.map((c) => c.t.at(-1))), channels };
  }
  const body = g.nodes.findIndex((b) => b.mesh === 0), visage = g.nodes.findIndex((b) => b.mesh === 1);
  const rot0 = new Float32Array(bones * 4), pos0 = new Float32Array(bones * 3);
  for (let j = 0; j < bones; j++) { rot0.set(g.nodes[j].rotation ?? [0, 0, 0, 1], j * 4); pos0.set(g.nodes[j].translation ?? [0, 0, 0], j * 3); }
  heroes[name] = { vao, count: idx.length, skin: tex(0, { image, mips: true }), morph, clips, bones, parents, rest, body, visage, rot0, pos0,
    wb0: Float32Array.from(g.meshes[0].weights ?? Array(TB).fill(0)), wf0: Float32Array.from(face.weights ?? Array(TF).fill(0)) };
}
const newPose = (h) => ({ rot: h.rot0.slice(), pos: h.pos0.slice(), scale: 1, wb: h.wb0.slice(), wf: h.wf0.slice() });
function sample(h, clip, time, flat, P) {
  P.rot.set(h.rot0); P.pos.set(h.pos0); P.wb.set(h.wb0); P.wf.set(h.wf0); P.scale = 1;
  const c = h.clips[clip] ?? h.clips.run;
  for (const { node, path, t, v } of c.channels) {
    let lo = 0, hi = t.length - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (t[m] <= time) lo = m; else hi = m; }
    const f = clamp((time - t[lo]) / (t[hi] - t[lo] || 1)), n = v.length / t.length, a = lo * n, b = hi * n;
    if (path === 'rotation') {
      const o = node * 4; let dot = 0; for (let i = 0; i < 4; i++) dot += v[a + i] * v[b + i];
      const s = dot < 0 ? -f : f; for (let i = 0; i < 4; i++) P.rot[o + i] = v[a + i] * (1 - f) + v[b + i] * s;
    } else if (path === 'translation') for (let i = 0; i < 3; i++) P.pos[node * 3 + i] = v[a + i] * (1 - f) + v[b + i] * f;
    else if (path === 'scale') P.scale = v[a] * (1 - f) + v[b] * f;
    else { const out = node === h.body ? P.wb : P.wf; for (let i = 0; i < out.length; i++) out[i] = v[a + i] * (1 - f) + v[b + i] * f; }
  }
  if (flat) P.pos[4] = 0; // l'altezza da terra la decidono le regole
  return P;
}
function mixPose(A, B, f) { // B verso A: quanto resta della posa di prima
  for (let j = 0; j < B.rot.length; j += 4) {
    let dot = 0; for (let i = 0; i < 4; i++) dot += A.rot[j + i] * B.rot[j + i];
    const s = dot < 0 ? -f : f; for (let i = 0; i < 4; i++) B.rot[j + i] = B.rot[j + i] * (1 - f) + A.rot[j + i] * s;
  }
  for (const k of ['pos', 'wb', 'wf']) for (let i = 0; i < B[k].length; i++) B[k][i] += (A[k][i] - B[k][i]) * f;
  B.scale += (A.scale - B.scale) * f;
}
function matrices(h, P, out) {
  const M = out;
  for (let j = 0; j < h.bones; j++) {
    const o = j * 12, x = P.rot[j * 4], y = P.rot[j * 4 + 1], z = P.rot[j * 4 + 2], w = P.rot[j * 4 + 3], f = 2 / (x * x + y * y + z * z + w * w || 1), sc = j === 0 ? P.scale : 1;
    const R = [(1 - f * (y * y + z * z)) * sc, f * (x * y - z * w) * sc, f * (x * z + y * w) * sc, P.pos[j * 3], f * (x * y + z * w) * sc, (1 - f * (x * x + z * z)) * sc, f * (y * z - x * w) * sc, P.pos[j * 3 + 1], f * (x * z - y * w) * sc, f * (y * z + x * w) * sc, (1 - f * (x * x + y * y)) * sc, P.pos[j * 3 + 2]];
    if (h.parents[j] < 0) { for (let i = 0; i < 12; i++) M[o + i] = R[i]; continue; }
    const p = h.parents[j] * 12;
    for (let q = 0; q < 12; q += 4) for (let c = 0; c < 4; c++) M[o + q + c] = M[p + q] * R[c] + M[p + q + 1] * R[4 + c] + M[p + q + 2] * R[8 + c] + (c === 3 ? M[p + q + 3] : 0);
  }
  for (let j = 0; j < h.bones; j++) { const o = j * 12, r = j * 16 + 12; for (let q = 0; q < 12; q += 4) M[o + q + 3] += M[o + q] * h.rest[r] + M[o + q + 1] * h.rest[r + 1] + M[o + q + 2] * h.rest[r + 2]; }
}
const actors = {}; // chi è in scena: tiene la posa di prima, così il passaggio da un gesto all'altro è morbido
export const heroClips = (name) => heroes[name]?.clips ?? null;
function pose(key, name, clip, time, now) {
  const h = heroes[name]; let a = actors[key];
  if (!a || a.name !== name) a = actors[key] = { name, clip: '', cur: newPose(h), old: newPose(h), t0: -9, M: new Float32Array(h.bones * 12), mi: new Int32Array(8), mw: new Float32Array(8) };
  if (a.clip !== clip) { [a.cur, a.old] = [a.old, a.cur]; a.t0 = a.clip ? now : -9; a.clip = clip; }
  sample(h, clip, time, true, a.cur);
  const D = clip === 'slide' ? 0.07 : clip.startsWith('lane') ? 0.05 : 0.12, f = clamp((now - a.t0) / D);
  if (f < 1) mixPose(a.old, a.cur, 1 - f * f * (3 - 2 * f));
  matrices(h, a.cur, a.M);
  [a.cur.wb, a.cur.wf].forEach((w, p) => { // le quattro forme che contano di più, per i vestiti e per il viso
    const top = Array.from(w, (v, i) => [v, i]).filter((q) => q[0] > 1e-4).sort((q, r) => r[0] - q[0]).slice(0, 4);
    for (let i = 0; i < 4; i++) { a.mi[p * 4 + i] = top[i]?.[1] ?? 0; a.mw[p * 4 + i] = top[i]?.[0] ?? 0; }
  });
  return a;
}

// ───────── Forme semplici: ciò per cui non c'è ancora un modello ─────────
const hex = (c) => { const n = parseInt(c.slice(1), 16); return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]; };
class Shape {
  constructor() { this.v = []; this.i = []; }
  get n() { return this.v.length / 11; }
  quad(a, b, c, d, col, uv = null) { // in senso antiorario visto da fuori; quattro angoli
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], w = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
    const m = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], l = Math.hypot(...m) || 1, o = this.n;
    [a, b, c, d].forEach((p, k) => this.v.push(...p, m[0] / l, m[1] / l, m[2] / l, ...col, ...(uv ? uv[k] : [0, 0])));
    this.i.push(o, o + 1, o + 2, o, o + 2, o + 3); return this;
  }
  up(x0, x1, y, z0, z1, col, y1 = y) { return this.quad([x0, y, z0], [x0, y1, z1], [x1, y1, z1], [x1, y, z0], col); } // un rettangolo a terra
  box(x0, x1, y0, y1, z0, z1, col) {
    this.quad([x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [x1, y0, z0], col).quad([x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [x0, y0, z1], col);
    this.quad([x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [x0, y0, z0], col).quad([x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1], col);
    return this.quad([x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0], col).quad([x0, y0, z1], [x0, y0, z0], [x1, y0, z0], [x1, y0, z1], col);
  }
  lathe(rings, col, seg = 14, axis = 'z') { // giro attorno a un asse: rings = [posizione, raggio, colore?]
    const o = this.n;
    rings.forEach(([z, r, c], k) => { const p = rings[Math.max(0, k - 1)], q = rings[Math.min(rings.length - 1, k + 1)], sl = Math.atan2(p[1] - q[1], q[0] - p[0]);
      for (let s = 0; s <= seg; s++) { const a = (s / seg) * 2 * PI, x = Math.cos(a), y = Math.sin(a), nr = Math.cos(sl), nz = Math.sin(sl);
        const P = axis === 'z' ? [x * r, y * r, z, x * nr, y * nr, nz] : [x * r, z, y * r, x * nr, nz, y * nr]; this.v.push(...P, ...(c ?? col), 0, 0); } });
    for (let k = 0; k < rings.length - 1; k++) for (let s = 0; s < seg; s++) { const a = o + k * (seg + 1) + s, b = a + seg + 1; this.i.push(a, b, b + 1, a, b + 1, a + 1); }
    return this;
  }
  lit(from) { for (let i = from * 11 + 9; i < this.v.length; i += 11) this.v[i] = 2; return this; } // da qui in poi: segni accesi, senza ombra
  chevron(x, z, w, l, y, col, dir = 1) { // una freccia a terra; dir 1 avanti; 'r' e 'l' di lato
    const t = l * 0.45, P = dir === 1 ? (a, b) => [x + a, y, z + b] : (a, b) => [x + (dir === 'r' ? b - l / 2 : l / 2 - b), y, z + a];
    for (const e of [-1, 1]) { const q = [P(e * w, 0), P(e * w, t), P(0, l), P(0, l - t)]; this.quad(...(e > 0 ? q : q.reverse()), col); }
    const o = this.v.length; for (let i = o - 88; i < o; i += 11) { this.v[i + 3] = 0; this.v[i + 4] = 1; this.v[i + 5] = 0; } return this;
  }
  make(opt) { return thing(new Float32Array(this.v), this.n > 65535 ? new Uint32Array(this.i) : new Uint16Array(this.i), opt); }
}
const ball = (r, n = 8) => Array.from({ length: n + 1 }, (_, k) => [-r * Math.cos((k / n) * PI), r * Math.sin((k / n) * PI)]);
function simpleShapes() {
  const W = [1, 1, 1], ink = hex('#2b2440');
  city = buildCity(Shape); city.skin = tex(0, { image: city.atlas, mips: true });
  for (const [k, sh] of Object.entries(city.shapes)) { props[k] = sh.make({ mode: sh.mode ?? 0 }); props[k].skin = city.skin; }
  for (const k of [...city.facades, 'palazzo', 'fronte']) FACADE_SET.add(k);
  props.palla = new Shape().lathe(ball(0.25), W).make();
  props.puff = new Shape().lathe(ball(1, 6), W, 10).make();
  props.scudo = new Shape().lathe(ball(1, 14), W, 24).make({ mode: 3 });
  const hook = new Shape().lathe([[-0.6, 0.06], [0.25, 0.06], [0.3, 0.12], [0.36, 0.12]], hex('#9aa3b5'), 8);
  for (let k = 0; k < 3; k++) { const a = (k * 2 * PI) / 3 + PI / 2, c = Math.cos(a), s = Math.sin(a); hook.quad([c * 0.05, s * 0.05, 0.3], [c * 0.2, s * 0.2, 0.3], [c * 0.2, s * 0.2, 0.05], [c * 0.13, s * 0.13, 0.12], hex('#dfe5ee')).lathe([[0.33, 0.05], [0.6, 0.01]], hex('#dfe5ee'), 6); }
  props.rampino = hook.make();
  props.corda = new Shape().box(-0.02, 0.02, -0.02, 0.02, 0, 1, hex('#e8d9b0')).make();
  const rk = new Shape().lathe([[-0.55, 0.1, ink], [-0.5, 0.16], [0.2, 0.18], [0.21, 0.185, hex('#fff3d6')], [0.34, 0.17, hex('#fff3d6')], [0.35, 0.165], [0.6, 0.07], [0.7, 0]], W, 12);
  for (const [x, y] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) rk.quad([x * 0.12, y * 0.12, -0.2], [x * 0.3, y * 0.3, -0.52], [x * 0.3, y * 0.3, -0.62], [x * 0.12, y * 0.12, -0.5], hex('#3b3558'));
  props.razzo = rk.make();
  props.fiamma = new Shape().lathe([[-1.3, 0, hex('#ff7a18')], [-0.5, 0.13, hex('#ffb020')], [0, 0.09, hex('#fff2b0')]], W, 10).make({ mode: 3 });
  const ring = new Shape(), seg = 36; // l'anello a terra: chi sono io e chi è il rivale
  for (let s = 0; s < seg; s++) { const a = (s / seg) * 2 * PI, b = ((s + 1) / seg) * 2 * PI, q = (r, t) => [Math.cos(t) * r, 0, Math.sin(t) * r]; ring.quad(q(0.40, a), q(0.40, b), q(0.455, b), q(0.455, a), W); }
  for (let i = 3; i < ring.v.length; i += 11) { ring.v[i] = 0; ring.v[i + 1] = 1; ring.v[i + 2] = 0; }
  props.anello = ring.make({ mode: 3 });
  props.segno = new Shape().quad([-0.26, 0.42, 0], [0.26, 0.42, 0], [0, 0, 0], [0, 0, 0], W).make({ mode: 3 }); // la freccia sopra il rivale
  // il cartello di svolta: una transenna a frecce, larga quanto la strada
  for (const [k, dir] of [['svoltaR', 1], ['svoltaL', -1]]) {
    const g = new Shape(), Y = hex('#ffcf1f'), D = hex('#1d1830');
    g.box(-2.6, 2.6, 0.75, 2.45, 0, 0.16, Y);
    for (const x of [-2.3, 0, 2.3]) g.box(x - 0.06, x + 0.06, 0, 0.8, 0.02, 0.14, D);
    for (let i = -2; i <= 2; i++) { const c = i * 1.02, w = 0.34 * dir, z = -0.012;
      const q1 = [[c - w, 0.92, z], [c, 1.6, z], [c + w * 0.9, 1.6, z], [c - w * 0.1, 0.92, z]], q2 = [[c, 1.6, z], [c - w, 2.28, z], [c - w * 0.1, 2.28, z], [c + w * 0.9, 1.6, z]];
      for (const q of [q1, q2]) g.quad(...(dir > 0 ? q : q.reverse()), D); }
    props[k] = g.make();
  }
  const cv = document.createElement('canvas'); cv.width = 1024; cv.height = 192; const c = cv.getContext('2d'); // lo striscione del traguardo
  c.fillStyle = '#1d1830'; c.fillRect(0, 0, 1024, 192); c.fillStyle = '#fff6e2';
  for (let i = 0; i < 32; i++) for (let j = 0; j < 2; j++) if ((i + j) % 2) { c.fillRect(i * 32, j * 16, 32, 16); c.fillRect(i * 32, 160 + j * 16, 32, 16); }
  c.fillStyle = '#e8402a'; c.fillRect(0, 36, 1024, 120); c.fillStyle = '#fff6e2'; c.font = 'italic 900 112px "Arial Black", Impact, system-ui'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('ARRIVO', 512, 100);
  props.arrivo = new Shape().quad([-2.9, 3.4, 0], [2.9, 3.4, 0], [2.9, 4.5, 0], [-2.9, 4.5, 0], W, [[0, 1], [1, 1], [1, 0], [0, 0]]).make({ image: cv });
  props.pali = new Shape().box(-3.02, -2.88, 0, 4.7, 0, 0.14, hex('#3b3558')).box(2.88, 3.02, 0, 4.7, 0, 0.14, hex('#3b3558')).make();
}

// ───────── La strada di una pista ─────────
// Tre maglie costruite una volta sola (asfalto, pietra ai lati, segni e muretti), a tratti di 2 metri: a ogni
// fotogramma se ne disegna solo il pezzo che si vede. I dislivelli delle corsie sono già nella maglia.
const CELL = 2, LANE = 1.3, EDGE = 1.95, OUT = 4.4;
const roads = new Map();
const STONE = hex('#cdb79f'), STONE2 = hex('#c0a78f'), COPING = hex('#f0e2c8'), LIME = hex('#b8f03c'), LIMED = hex('#46582f'), MUD = hex('#7a5638'), MUD2 = hex('#5f4230'), YEL = hex('#ffcf1f');
const HINT = { low: hex('#f59e0b'), high: hex('#22d3ee') };
function buildRoad(track, cfg) {
  const road = new Shape(), side = new Shape(), paint = new Shape(), marks = { road: [], side: [], paint: [] };
  const N = Math.ceil((track.length + 60) / CELL), first = -112 / CELL;
  const inFall = (s) => !!fallAt(track, s), corner = (s) => track.turns.some((t) => s >= t.s - 1 && s < t.s + 7);
  const lv = (l, s) => levelAt(track, l, Math.max(0, s));
  const items = [], street = heightAt(track, CITY.scaffold.s), WOOD = ['#c9955a', '#b9824c', '#d3a468', '#ad7844'].map(hex), TILE = ['#d8a07c', '#cf9571', '#deab88'].map(hex), IRON = hex('#4a5470'), STRIPE = [1, 0.97, 0.9];
  const zebra = (x0, x1, z0, z1, y = 0.02) => paint.up(x0, x1, y, z0, z1, STRIPE);
  for (const c of CITY.crossings) items.push({ s: c, put: () => { // le strisce: due attraverso la strada, due lungo i marciapiedi
    for (const z of [c + 0.5, c + 13.3]) for (let k = 0; k < 4; k++) zebra(-0.5 + k * 0.62, -0.18 + k * 0.62, z, z + 2.2);
    for (let k = 0; k < 9; k++) { zebra(-1.9, -0.75, c + 3.2 + k * 1.1, c + 3.75 + k * 1.1); zebra(2.15, 3.7, c + 3.2 + k * 1.1, c + 3.75 + k * 1.1); }
    zebra(-0.6, 1.9, c - 0.9, c - 0.6); for (const e of [-1, 1]) for (let k = 0; k < 5; k++) zebra(...[e * (6 + k * 5), e * (8 + k * 5)].sort((p, q) => p - q), c + 7.95, c + 8.1);
  } });
  for (const f of track.falls) items.push({ s: f.s + f.len, put: () => { // il telone gonfiabile su cui si atterra
    const z = f.s + f.len; for (let k = 0; k < 6; k++) paint.up(-1.95, 1.95, 0.03, z + k * 1.6, z + (k + 1) * 1.6, hex(k % 2 ? '#ffcf1f' : '#e8402a')); for (const e of [-1, 1]) paint.box(...(e < 0 ? [-2.5, -1.98] : [1.98, 2.5]), 0, 0.55, z, z + 9.6, hex('#2e86ab')); } });
  for (const o of track.obstacles) if (HINT[o.kind]) items.push({ s: o.s - 8, put: () => { // l'invito a terra: ambra = salta, azzurro = scivola
    const from = paint.n, X = (o.lane - 1) * LANE, col = HINT[o.kind], y = (s) => lv(o.lane, s) + 0.022;
    for (let k = 0; k < 4; k++) { const z = o.s - 7.6 + k * 1.9, l = 0.95; paint.chevron(X, z, 0.46, l, y(z), col); }
    for (const e of [-1, 1]) paint.up(X + e * 0.56 - 0.035, X + e * 0.56 + 0.035, y(o.s - 7.8), o.s - 7.8, o.s, col, y(o.s - 0.01));
    paint.lit(from);
  } });
  for (const z of track.zones) for (let s = z.s; s < z.s + z.len - 0.01; s += CELL) items.push({ s, put: () => {
    const X = (z.lane - 1) * LANE, a = lv(z.lane, s + 0.01) + 0.012, b = lv(z.lane, s + CELL - 0.01) + 0.012, k = Math.round((s - z.s) / CELL);
    if (z.mult > 1) { paint.up(X - 0.58, X + 0.58, a, s, s + CELL, LIMED, b); if (k % 2 === 0) paint.chevron(X, s + 0.3, 0.42, 1.3, a + 0.012, LIME); for (const e of [-1, 1]) paint.up(X + e * 0.58 - 0.04, X + e * 0.58 + 0.04, a + 0.01, s, s + CELL, LIME, b + 0.01); }
    else { paint.up(X - 0.62, X + 0.62, a, s, s + CELL, k % 2 ? MUD : MUD2, b); for (let q = 0; q < 3; q++) { const px = X - 0.42 + ((k * 7 + q * 5) % 9) * 0.1, pz = s + 0.2 + q * 0.6; paint.up(px - 0.13, px + 0.13, a + 0.01, pz, pz + 0.24, hex('#96704b'), b + 0.01); } }
  } });
  for (const t of track.turns) for (let s = t.s - cfg.turn.zone; s < t.s - 2; s += 4) items.push({ s, put: () => { const y = lv(null, s) + 0.03, from = paint.n; for (const X of [-LANE, 0, LANE]) paint.chevron(X, s + 1, 0.42, 0.85, y, YEL, t.dir > 0 ? 'r' : 'l'); paint.lit(from); } });
  for (const r of track.ramps) items.push({ s: r.s, put: () => {
    const X = (r.lane - 1) * LANE, y = lv(r.lane, r.s), w = 0.6, z0 = r.s, z1 = r.s + r.len, wood = hex('#c98d4e');
    paint.up(X - w, X + w, y + 0.01, z0, z1, wood, y + 1).quad([X - w, y, z1], [X - w, y + 1, z1], [X + w, y + 1, z1], [X + w, y, z1], MUD2);
    paint.quad([X - w, y, z0], [X - w, y, z1], [X - w, y + 1, z1], [X - w, y, z0], MUD).quad([X + w, y, z0], [X + w, y + 1, z1], [X + w, y, z1], [X + w, y, z0], MUD);
    for (let k = 0; k < 3; k++) { const a = z0 + 0.6 + k * 1.8, o = paint.v.length; paint.chevron(X, a, 0.42, 1.2, 0, LIME); for (let i = o; i < paint.v.length; i += 11) paint.v[i + 1] = y + 0.03 + (paint.v[i + 2] - z0) / r.len; }
  } });
  for (let i = 0; i < 6; i++) for (let j = 0; j < 2; j++) items.push({ s: track.length, put: () => paint.up(-EDGE + i * 0.65, -EDGE + (i + 1) * 0.65, lv(null, track.length) + 0.03, track.length + j, track.length + j + 1, (i + j) % 2 ? [1, 0.97, 0.9] : hex('#1d1830')) });
  items.sort((a, b) => a.s - b.s);
  let it = 0; while (it < items.length && items[it].s < first * CELL) it++;
  for (let c = first; c < N; c++) {
    marks.road.push(road.i.length); marks.side.push(side.i.length); marks.paint.push(paint.i.length);
    const s0 = c * CELL, s1 = s0 + CELL, a = s0 + 0.001, b = s1 - 0.001, m = (((s0 % 8) + 8) % 8) / 8, v0 = 1 - m, v1 = v0 - CELL / 8;
    while (it < items.length && items[it].s < s1) items[it++].put();
    const baseA = lv(null, a), baseB = lv(null, b);
    if (inFall(a)) { for (const X of [-EDGE, -LANE / 2, LANE / 2, EDGE]) paint.up(X - 0.025, X + 0.025, baseA, s0, s0 + 1.1, [1, 0.97, 0.9], baseA); continue; }
    const L = [0, 1, 2].map((l) => [lv(l, a), lv(l, b)]), cross = inCrossing(a) !== undefined, roof = onRoofs(a), planks = onScaffold(a);
    if (planks || roof) { // il ponteggio e i tetti: niente asfalto
      const rise = heightAt(track, a) - street, rB = heightAt(track, b) - street;
      if (planks) {
        for (let k = 0; k < 4; k++) for (let l = 0; l < 3; l++) { const x = -EDGE + l * LANE; paint.up(x + 0.02, x + LANE - 0.02, 0, s0 + k * 0.5, s0 + k * 0.5 + 0.46, WOOD[(c * 3 + k * 5 + l * 2) & 3]); }
        paint.up(-EDGE, EDGE, -0.05, s0, s1, hex('#5a3d2a'));
        for (const e of [-1, 1]) { const X = e * 2.04, q = (y0, y1) => paint.box(X - 0.04, X + 0.04, y0, y1, s0, s1, IRON); paint.box(X - 0.05, X + 0.05, -rise, 1.15, s0, s0 + 0.1, IRON); q(0.5, 0.56); q(1.05, 1.12); if (rise > 0.6) { const w = [[X, -rise, s0], [X, 0, s0], [X, 0, s1], [X, -rB, s1]]; paint.quad(...(e < 0 ? w : w.reverse()), hex(c % 4 < 2 ? '#3f8f74' : '#37806a')); } }
        if (c % 3 === 0) { const from = paint.n; for (let l = 0; l < 3; l++) paint.chevron((l - 1) * LANE, s0 + 0.4, 0.4, 1, 0.02, LIME); paint.lit(from); }
        for (const e of [-1, 1]) { const x0 = e * EDGE, x1 = e * (EDGE + 2.45), q = [[x0, -rise, s0], [x0, -rB, s1], [x1, -rB, s1], [x1, -rise, s0]], uv = [[0.285, v0], [0.285, v1], [0.004, v1], [0.004, v0]]; side.quad(...(e > 0 ? q : [...q].reverse()), [0.9, 0.9, 0.95], e > 0 ? uv : [...uv].reverse()); }
      } else {
        const half = corner(a) ? 14 : 7.4;
        for (let l = 0; l < 3; l++) for (let k = 0; k < 2; k++) { const x = -EDGE + l * LANE; paint.up(x + 0.015, x + LANE - 0.015, 0, s0 + k + 0.015, s0 + k + 0.985, TILE[(c * 2 + k + l * 2) % 3]); }
        paint.up(-half, half, -0.02, s0, s1, hex('#a9785f')); for (const X of [-EDGE, EDGE]) paint.up(X - 0.05, X + 0.05, 0.012, s0, s1, STRIPE);
        for (const e of [-1, 1]) { const g = (p, q, col) => paint.up(...[e * p, e * q].sort((m, n) => m - n), 0, s0, s1, hex(col)); g(EDGE + 0.05, half, c % 2 ? '#cbb8a0' : '#c2ae95'); const w = [e * half, e * (half + 0.3)].sort((m, n) => m - n); paint.box(...w, -0.1, 0.85, s0, s1, hex('#e8d3b0')).box(w[0] - 0.05, w[1] + 0.05, 0.85, 0.95, s0, s1, hex('#b5603c')); }
        if (inFall(b + 1)) paint.up(-half, half, 0.02, s1 - 0.5, s1, hex('#ffcf1f')); // il bordo
      }
      continue;
    }
    for (let l = 0; l < 3; l++) {
      const x0 = -EDGE + l * LANE, x1 = x0 + LANE, [ya, yb] = L[l], high = ya - baseA > 0.05 || yb - baseB > 0.05, slope = Math.abs(ya - baseA - (yb - baseB)) > 0.02;
      const col = high ? (slope ? [1.0, 0.93, 0.78] : [1.12, 1.06, 0.98]) : ya - baseA < -0.05 ? [0.80, 0.80, 0.90] : [1, 1, 1];
      // il piano rialzato è una passerella di pietra: prende la grana del marciapiede, così si stacca dall'asfalto
      const u0 = high ? 0.02 : cross && l === 0 ? 0.42 : l / 3, u1 = high ? 0.31 : cross && l === 0 ? 0.6 : (l + 1) / 3;
      road.quad([x0, ya, s0], [x0, yb, s1], [x1, yb, s1], [x1, ya, s0], col, [[u0, v0], [u0, v1], [u1, v1], [u1, v0]]);
      if (high && slope && Math.round(s0) % 4 === 0) { const o = paint.v.length; paint.chevron(x0 + LANE / 2, s0 + 0.4, 0.42, 1.1, 0, LIME); for (let i = o; i < paint.v.length; i += 11) paint.v[i + 1] = ya + 0.035 + ((yb - ya) * (paint.v[i + 2] - s0)) / CELL; }
    }
    const wall = (X, la, lb, ra, rb) => { // il fianco fra due piani diversi, con il cordolo in alto
      if (Math.abs(la - ra) < 0.02 && Math.abs(lb - rb) < 0.02) return;
      const left = la + lb > ra + rb, hi = left ? [la, lb] : [ra, rb], lo = left ? [ra, rb] : [la, lb], e = left ? 0.05 : -0.05;
      const face = (p, q, r, t, col) => paint.quad(...(left ? [[X, p, s0], [X, q, s0], [X, r, s1], [X, t, s1]] : [[X, t, s1], [X, r, s1], [X, q, s0], [X, p, s0]]), col);
      for (let y = 0, k = 0; y < Math.max(hi[0] - lo[0], hi[1] - lo[1]); y += 0.4, k++) { const f = (i, d) => Math.min(hi[i], lo[i] + d), v = 0.86 + ((c * 7 + k * 5) % 6) * 0.028 - (k === 0 ? 0.14 : 0); face(f(0, y), f(0, y + 0.37), f(1, y + 0.37), f(1, y), STONE.map((q) => q * v)); face(f(0, y + 0.37), f(0, y + 0.4), f(1, y + 0.4), f(1, y + 0.37), hex('#8a7566')); }
      paint.quad(...(left ? [[X - 0.12, hi[0] + 0.02, s0], [X - 0.12, hi[1] + 0.02, s1], [X + e, hi[1] + 0.02, s1], [X + e, hi[0] + 0.02, s0]] : [[X + e, hi[0] + 0.02, s0], [X + e, hi[1] + 0.02, s1], [X + 0.12, hi[1] + 0.02, s1], [X + 0.12, hi[0] + 0.02, s0]]), COPING);
    };
    wall(-EDGE, baseA, baseB, ...L[0]); wall(-LANE / 2, ...L[0], ...L[1]); wall(LANE / 2, ...L[1], ...L[2]); wall(EDGE, ...L[2], baseA, baseB);
    for (let l = 0; l < 3; l++) { // la testata: dove una corsia cambia piano di netto
      const x0 = -EDGE + l * LANE, p = lv(l, a - 0.01), q = L[l][0];
      if (Math.abs(p - q) > 0.1 && !inFall(a - 0.01)) paint.quad([x0, Math.min(p, q), s0], [x0, Math.max(p, q), s0], [x0 + LANE, Math.max(p, q), s0], [x0 + LANE, Math.min(p, q), s0], STONE2);
    }
    if (c % 2 === 0 && !cross) { const y = L[2][0], z = L[1][0]; if (Math.abs(y - z) < 0.02) paint.up(LANE / 2 - 0.045, LANE / 2 + 0.045, y + 0.012, s0, s0 + 1.7, [1, 0.96, 0.84], L[2][1]); }
    if (cross) { for (const e of [-1, 1]) for (let k = 0; k < 13; k++) { const x0 = e * (EDGE + k * 2.4), x1 = e * (EDGE + (k + 1) * 2.4), q = [[x0, baseA, s0], [x0, baseB, s1], [x1, baseB, s1], [x1, baseA, s0]], uv = [[0.42, v0], [0.42, v1], [0.6, v1], [0.6, v0]]; road.quad(...(e > 0 ? q : [...q].reverse()), [1, 1, 1], e > 0 ? uv : [...uv].reverse()); } continue; }
    const wide = corner(a) ? 40 : inPiazza(a) ? 13.5 : OUT;
    for (const e of [-1, 1]) for (let k = 0; k < Math.ceil((wide - EDGE) / 1.225); k++) { // la texture ha il lastricato fra 0 e 0,285 e il cordolo fino a 0,335
      const un = k === 0 && e > 0 ? 0.335 : 0.285, x0 = e * (EDGE + k * 1.225), x1 = e * (EDGE + (k + 1) * 1.225), q = [[x0, baseA, s0], [x0, baseB, s1], [x1, baseB, s1], [x1, baseA, s0]], uv = [[un, v0], [un, v1], [0.004, v1], [0.004, v0]];
      side.quad(...(e > 0 ? q : [...q].reverse()), e > 0 ? [0.94, 0.93, 0.90] : [1, 1, 1], e > 0 ? uv : [...uv].reverse());
    }
  }
  for (const k of ['road', 'side', 'paint']) marks[k].push({ road, side, paint }[k].i.length);
  const out = { first, marks, N };
  for (const [k, sh] of [['road', road], ['side', side], ['paint', paint]]) { const m = sh.make({ mode: 1 }); m.skin = k === 'paint' ? null : props[k].skin; out[k] = m; }
  return out;
}

// ───────── Cosa c'è ai lati ─────────
// Lo decide citta.js, a moduli di 8 metri: sempre lo stesso nello stesso punto della pista.
let plan = null;
function decor(track, i) {
  const out = [];
  decorAt(track, i, city, plan, (key, x, z, rot = 0, tint = TINTS[0], scale = 1, extra = {}) => out.push({ key, x, s: z, rot, tint, scale, ...extra }));
  return out;
}

// ───────── Sbuffi di polvere e scintille ─────────
const puffs = [];
export function puff(x, y, s, { n = 6, spread = 0.5, up = 1.6, size = 0.16, life = 0.45, color = [0.95, 0.9, 0.82], glow = 0, vs = 0 } = {}) {
  for (let i = 0; i < n && puffs.length < 90; i++) { const a = (i / n) * 2 * PI + i * 1.7; puffs.push({ x, y, s, vx: Math.cos(a) * spread * 3, vy: up * (0.4 + ((i * 37) % 10) / 14), vs: vs + Math.sin(a) * spread * 3, size: size * (0.7 + ((i * 53) % 10) / 16), t: 0, life, color, glow }); }
}

// ───────── Avvio ─────────
export function initWorld(cv, names, onProgress) {
  if (state !== 'off') return; state = 'loading'; canvas = cv;
  (async () => {
    gl = cv.getContext('webgl2', { alpha: false, antialias: false, powerPreference: 'high-performance' });
    if (!gl) throw new Error('WebGL 2 non disponibile');
    cv.addEventListener('webglcontextlost', () => { state = 'failed'; });
    gl.getExtension('EXT_color_buffer_float');
    K = {};
    K.thing = program(COMMON + LIGHT + VS_THING, FS_SCENE); K.hero = program(COMMON + LIGHT + VS_HERO, FS_SCENE);
    const none = 'void main(){}';
    K.thingS = program(COMMON + LIGHT + VS_THING, none, '#define SHADOW\n'); K.heroS = program(COMMON + LIGHT + VS_HERO, none, '#define SHADOW\n');
    K.post = program(VS_FULL, FS_POST);
    white = tex(0, { w: 1, h: 1, internal: gl.RGBA, format: gl.RGBA, type: gl.UNSIGNED_BYTE, data: new Uint8Array([255, 255, 255, 255]) });
    K.noMorph = tex(3, { w: 1, h: 1, internal: gl.RGBA16F, format: gl.RGBA, type: gl.FLOAT, data: new Float32Array(4), filter: gl.NEAREST });
    K.warp = tex(1, { w: WARP_N, h: 1, internal: gl.RG32F, format: gl.RG, type: gl.FLOAT, data: new Float32Array(WARP_N * 2), filter: gl.NEAREST });
    K.warpData = new Float32Array(WARP_N * 2);
    K.sun = tex(2, { w: 2048, h: 2048, internal: gl.DEPTH_COMPONENT24, format: gl.DEPTH_COMPONENT, type: gl.UNSIGNED_INT });
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL);
    K.sunF = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, K.sunF); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, K.sun, 0); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    simpleShapes();
    const jobs = [...Object.keys(PROPS).map((k) => () => loadProp(k)), ...names.map((n) => () => loadHero(n)), async () => { const b = await createImageBitmap(await (await fetch(skyURL)).blob()); K.sky = tex(6, { image: b, wrap: gl.MIRRORED_REPEAT }); }];
    let done = 0; await Promise.all(jobs.map((j) => j().then(() => { progress = ++done / jobs.length; onProgress?.(progress); })));
    state = 'ready';
  })().catch((e) => { state = 'failed'; console.warn('Gara in 3D spenta:', e); onProgress?.(-1); });
}
const heroJobs = {};
export function needHero(name) { if (state === 'ready' && !heroes[name]) heroJobs[name] ??= loadHero(name).catch((e) => console.warn('Corridore non caricato:', e)); return !!heroes[name]; }

let RW = 0, RH = 0;
function targets(w, h) {
  if (RW === w && RH === h) return; RW = canvas.width = w; RH = canvas.height = h;
  for (const k of ['ms', 'rs']) if (K[k]) gl.deleteFramebuffer(K[k]);
  for (const k of ['msC', 'msD']) if (K[k]) gl.deleteRenderbuffer(K[k]);
  for (const k of ['color', 'depth']) if (K[k]) gl.deleteTexture(K[k]);
  const rb = (fmt) => { const r = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, r); gl.renderbufferStorageMultisample(gl.RENDERBUFFER, Math.min(4, gl.getParameter(gl.MAX_SAMPLES)), fmt, w, h); return r; };
  K.ms = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, K.ms); K.msC = rb(gl.RGBA8); K.msD = rb(gl.DEPTH_COMPONENT24);
  gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, K.msC); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, K.msD);
  K.color = tex(4, { w, h, internal: gl.RGBA8, format: gl.RGBA, type: gl.UNSIGNED_BYTE }); K.depth = tex(5, { w, h, internal: gl.DEPTH_COMPONENT24, format: gl.DEPTH_COMPONENT, type: gl.UNSIGNED_INT, filter: gl.NEAREST });
  K.rs = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, K.rs);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, K.color, 0); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, K.depth, 0);
}

// il sole delle ombre: più alto di quello della luce, così le case non mettono in ombra tutta la via
const SUN_L = (() => { const v = [-0.2, 0.9, -0.36], l = Math.hypot(...v); return v.map((c) => c / l); })();
const SUN_M = (() => { const z = SUN_L, x = [z[2], 0, -z[0]], l = Math.hypot(...x), r = x.map((c) => c / l), u = [z[1] * r[2] - z[2] * r[1], z[2] * r[0] - z[0] * r[2], z[0] * r[1] - z[1] * r[0]]; return [r, u, z]; })();
const SUN_R = 27, SUN_D = 60; // mezzo lato e profondità della mappa d'ombra, in metri

export const stats = { draws: 0, tris: 0 };
function put(t, x, y, d, rot = 0, tint = TINTS[0], glow = 0, sx = 1, sy = sx, sz = sx, phase = 0, flat = 0, alpha = 1) {
  if (t.n === t.cap) { t.cap *= 2; const b = new Float32Array(t.cap * FLOATS); b.set(t.buf); t.buf = b; t.grow = true; }
  t.buf.set([x, y, d, rot, tint[0], tint[1], tint[2], glow, sx, sy, sz, phase, flat, alpha], t.n++ * FLOATS); if (d < 42 && d > -45) t.near = t.n;
}
// F: tutto ciò che serve a un fotogramma
//   track, cfg, s, now, dt · cam: posizione, assi, F, cy · W, H, px (pixel veri per unità) · roll, feet · yaw, horizon
//   actors: [{ key, name, x, y, d, rot, pitch, clip, time, tint, look, ghost, ring, shield, mark }]
//   obstacles: [{ kind, x, y, d, trap, alpha }] · shots · clouds · fall (0..1) · mist: [distanza, quanto] · cut · speed (0..1)
export function drawWorld(F) { // un errore qui spegne solo la grafica: la gara va avanti con il disegno semplice
  if (state !== 'ready') return false;
  try { return paint(F); } catch (e) { state = 'failed'; console.warn('Gara in 3D spenta:', e); return false; }
}
function paint(F) {
  const { track, s, now, cam } = F;
  targets(Math.round(F.W * F.px), Math.round(F.H * F.px));
  if (!roads.has(track)) { roads.clear(); decorCache.clear(); roads.set(track, buildRoad(track, F.cfg)); plan = planFacades(track, city); props.fronte ??= Object.assign(city.fronte(heightAt(track, CITY.roofs.s) - heightAt(track, CITY.scaffold.s) - 0.06).make({}), { skin: city.skin }); }
  const R = roads.get(track);
  // la forma della pista attorno a me
  const h0 = heightAt(track, s), lat0 = latAt(track, s), head0 = headAt(track, s);
  for (let i = 0; i < WARP_N; i++) { const d = i / 2 - WARP_BACK, q = s + d; K.warpData[i * 2] = q < 0 ? 0 : latAt(track, q) - lat0 - head0 * d; K.warpData[i * 2 + 1] = heightAt(track, q) - h0; }
  gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, K.warp); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, WARP_N, 1, gl.RG, gl.FLOAT, K.warpData);

  // ── chi è in scena ──
  for (const k in props) props[k].n = props[k].near = 0;
  const behind = cam.fz < 0.3, back = behind ? -104 : cam.z - 14, far = Math.min(200, F.cut + 14);
  for (let i = Math.floor((s + back) / 8); i * 8 < s + far; i++) {
    if (!decorCache.has(i)) decorCache.set(i, decor(track, i));
    for (const o of decorCache.get(i)) {
      const d = o.s - s, lim = o.wide ? 200 : o.tree ? 120 : o.phase !== undefined ? 62 : 85;
      if (d > lim || d > far || d < (o.wide || behind ? back : cam.z - 1.6)) continue;
      if (F.cut < 300 && o.s > s + F.cut) continue;
      if (o.tree && (behind ? d > cam.z - 2.2 : d < cam.z + 2.2)) continue;
      const t = props[o.key];
      if (o.car) { // un'auto che se ne va per la via laterale e gira l'angolo: è solo scena, non entra mai in pista
        const k = ((now * 0.22 + o.wait) % 1) * 30, turn = clamp((k - 12) / 6), far = Math.max(0, k - 18), a = turn * PI / 2, x = o.x + o.car * (Math.min(k, 12) + 3.8 * Math.sin(a)), z = o.s - 3.8 * (1 - Math.cos(a)) - far;
        put(t, x, levelAt(track, null, o.s), z - s, o.car * (PI / 2 + a), o.tint); continue;
      }
      if (o.abs !== undefined) { put(t, o.x, o.abs - h0, d, o.rot, o.tint, o.glow ?? 0, o.scale, o.scale, o.scale, 0, -1); continue; }
      put(t, o.x, levelAt(track, null, Math.max(0, o.s)) + (o.up ?? 0), d + (o.walk ? ((now * o.walk + 40) % 5) - 2.5 : 0), o.rot, o.tint, 0, o.scale, o.scale, o.scale, o.phase === undefined ? 0 : o.phase + now / t.cycle);
    }
  }
  if (decorCache.size > 90) for (const k of decorCache.keys()) if (k * 8 < s - 60 || k * 8 > s + 260) decorCache.delete(k);
  for (const f of track.falls) if (f.s < s + far && f.s + f.len > s + back) { // caduta libera: si precipita lungo le facciate, una sotto l'altra
    const Hs = city.heights, ks = city.yard;
    const wells = [[-8, -2.6, 0], [0, -2.6, 0], [8, -2.6, 0], [-11, 1.4, -PI / 2], [-11, 9.4, -PI / 2], [11, 1.4, PI / 2], [11, 9.4, PI / 2], [-8, 13, PI], [0, 13, PI], [8, 13, PI]]; // il cortile: dov'è ogni parete e come è girata
    wells.forEach(([wx, wy, a], col) => { for (let z = f.s - 3 - (col % 3) * 2.5, k = col; z < f.s + f.len - 3; k++) { const key = ks[(k * 3 + col) % 4]; if (z + 16 > s + back && z < s + Math.min(far, 120)) put(props[key], wx, wy, z - s, 0, TINTS[(k + col) % 5], 0, 1, 1, 1, 0, 1 + (a < 0 ? a + 2 * PI : a)); z += Hs[key]; } });
  }
  if (F.corner) { // in fondo alla svolta: le case di fronte e il cartello
    const d = F.corner.s - s;
const roof = onRoofs(F.corner.s - 1);
    if (roof) for (let k = -3; k <= 3; k++) put(props.palazzo, k * 11, -2.5 + ((k * k * 3) % 5) * 0.8, d + 17 + (k & 1) * 5, 0, TINTS[(k + 6) % 5]);
    else for (let k = -4; k <= 3; k++) put(props[k === 0 ? 'portici' : k === -1 ? city.shops.collina[0] : city.houses[(k * 5 + 25) % city.houses.length]], k * 8, 0, d + 9.5, -PI / 2, TINTS[(k + 6) % 5]);
    put(props[F.corner.dir > 0 ? 'svoltaR' : 'svoltaL'], 0, 0, d + 2.6, 0, TINTS[0], 0.12 + 0.1 * Math.sin(now * 9));
    if (!roof) for (const e of [-1, 1]) put(props.platano, e * 5.6, 0, d + 6.6, e, TINTS[2]);
  }
  for (const o of F.obstacles) {
    if (o.kind === 'van') { if (Math.abs(o.x) < 0.1) put(props.furgone, 1.85, o.y, o.d + 1.05, PI / 2); continue; } // un furgone solo, che chiude le due corsie d'asfalto
    const t = o.trap ? [1, 0.42, 0.40] : o.kind === 'wall' ? TINTS[Math.abs(Math.round(o.x * 3 + (o.d + s) * 0.1)) % 5] : TINTS[0];
    const at = o.d + s, look = o.kind !== 'wall' || o.trap ? o.kind : fallAt(track, at) ? 'gondola' : onRoofs(at) ? 'torrino' : 'wall';
    put(props[look], o.x, o.y, o.d, 0, t, o.trap ? 0.25 + 0.2 * Math.sin(now * 16) : 0);
  }
  const fin = track.length - s; if (fin < 200 && fin > -12) { put(props.arrivo, 0, 0, fin + 0.6); put(props.pali, 0, 0, fin + 0.55); }
  for (const q of F.shots) {
    const red = q.foe ? [1, 0.36, 0.33] : [1, 1, 1], g = q.foe ? 0.35 : 0.1;
    if (q.card === 'palla') { put(props.palla, q.x, q.y + 0.8, q.d, now * 9, q.foe ? [1, 0.62, 0.6] : [0.95, 0.99, 1], g); if (Math.random() < F.dt * 40) puff(q.x, q.y + 0.75, s + q.d, { n: 1, size: 0.1, life: 0.3, up: 0.3, spread: 0.1, color: [0.9, 0.96, 1] }); }
    else if (q.card === 'rampino') { put(props.rampino, q.x, q.y + 0.9, q.d, 0, red, g); if (q.from !== undefined) put(props.corda, q.x, q.y + 0.9, q.from, 0, TINTS[0], 0, 1, 1, Math.max(0.01, q.d - 0.6 - q.from)); }
    else if (q.card === 'razzo') { put(props.razzo, q.x, q.y + 0.9, q.d, 0, q.foe ? [1, 0.3, 0.26] : [0.96, 0.75, 0.3], g); put(props.fiamma, q.x, q.y + 0.9, q.d - 0.5, 0, TINTS[0], 0.6, 1, 1, 0.8 + 0.35 * Math.sin(now * 60)); if (Math.random() < F.dt * 50) puff(q.x, q.y + 0.9, s + q.d - 1.4, { n: 1, size: 0.16, life: 0.4, up: 0.4, spread: 0.12 }); }
  }
  for (const c of F.clouds) for (let k = 0; k < 64; k++) { // un banco basso e fitto, più alto al centro: si legge come fumo, non come palle
    const rnd = (q) => { const v = Math.sin(k * 12.9898 + q * 78.233) * 43758.5453; return v - Math.floor(v); }, w = ((k % 16) / 15) * 2 - 1 + (rnd(1) - 0.5) * 0.2, z = c.d + rnd(2) * 5 - 1, h = (1 - w * w * 0.55) * 2.7, r = 0.42 + ((k * 7) % 5) * 0.09;
    if (z > 1.5) put(props.puff, w * 3.3 + 0.12 * Math.sin(now * 1.3 + k), 0.2 + ((Math.floor(k / 16) + rnd(3) * 0.7) / 3.7) * h + 0.07 * Math.sin(now * 2 + k), z, k, [0.9, 0.93, 0.98], 0.78, r * 1.25, r, r); }
  for (let i = puffs.length - 1; i >= 0; i--) {
    const p = puffs[i]; p.t += F.dt; if (p.t >= p.life) { puffs.splice(i, 1); continue; }
    p.x += p.vx * F.dt; p.s += p.vs * F.dt; p.y += p.vy * F.dt; p.vy -= 3.2 * F.dt; const f = p.t / p.life, r = p.size * (f < 0.25 ? 0.5 + 2 * f : 1.33 * (1 - f));
    if (p.s - s > cam.z + 1.5) put(props.puff, p.x, Math.max(p.y, r * 0.3), p.s - s, 0, p.color, p.glow, r);
  }
  const cast = F.actors.filter((a) => heroes[a.name]);
  for (const a of cast) a.p = pose(a.key, a.name, a.clip, a.time, now);

  // ── le chiamate alla scheda grafica ──
  stats.draws = stats.tris = 0;
  const upload = (t) => { if (!t.n) return; gl.bindBuffer(gl.ARRAY_BUFFER, t.inst); if (t.grow) { gl.bufferData(gl.ARRAY_BUFFER, t.buf, gl.DYNAMIC_DRAW); t.grow = false; } else gl.bufferSubData(gl.ARRAY_BUFFER, 0, t.buf, 0, t.n * FLOATS); };
  const glass = new Set([props.scudo, props.anello, props.segno]);
  const list = Object.entries(props).filter(([k, t]) => t.n && k !== 'road' && k !== 'side' && !glass.has(t));
  const rolls = [Math.cos(F.roll), Math.sin(F.roll), F.feet * F.px], lens = [cam.F * F.px, RW, RH, cam.cy * F.px];
  // la mappa d'ombra segue la camera a scatti di un pixel, altrimenti i bordi tremano
  const mid = [cam.x * 0.5, 2, cam.z + 21], dot = (r, v) => r[0] * v[0] + r[1] * v[1] + r[2] * v[2], texel = (2 * SUN_R) / 2048;
  const snap = (r) => { const world = dot(r, [0, h0, s]); return Math.round((dot(r, mid) + world) / texel) * texel - world; };
  const box = [snap(SUN_M[0]), snap(SUN_M[1]), SUN_R, -SUN_D];
  const setup = (P) => {
    gl.useProgram(P.p); const u = P.u;
    gl.uniform3f(u.eye, cam.x, cam.y, cam.z); gl.uniform3f(u.axR, cam.rx, 0, cam.rz); gl.uniform3f(u.axU, cam.ux, cam.uy, cam.uz); gl.uniform3f(u.axF, cam.fx, cam.fy, cam.fz);
    gl.uniform4f(u.lens, ...lens); gl.uniform3f(u.roll, ...rolls); gl.uniform1f(u.time, now); gl.uniform4f(u.sunBox, ...box);
    gl.uniformMatrix3fv(u.sunM, false, [SUN_M[0][0], SUN_M[1][0], SUN_M[2][0], SUN_M[0][1], SUN_M[1][1], SUN_M[2][1], SUN_M[0][2], SUN_M[1][2], SUN_M[2][2]]);
    gl.uniform4f(u.haze, 0.775, 0.815, 0.86, 1 / 128); gl.uniform2f(u.mist, F.mist[0], F.mist[1]); gl.uniform1f(u.cut, F.veil ?? Math.min(F.cut + 24, 900));
    gl.uniform1f(u.ghost, 0); gl.uniform1i(u.fresnel, 0);
  };
  const one = (P, t, n = t.n, from = 0, count = t.count) => {
    if (!n || count <= 0) return; const u = P.u;
    gl.uniform1i(u.mode, t.mode); gl.uniform1i(u.frames, t.frames);
    gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, t.morph?.t ?? K.noMorph);
    if (t.morph) { gl.uniform1i(u.morphW, t.morph.W); gl.uniform1i(u.morphN, t.morph.n); }
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, t.skin ?? white); gl.uniform1f(u.flatSkin, t.skin ? 0 : 1);
    gl.bindVertexArray(t.vao); gl.drawElementsInstanced(gl.TRIANGLES, count, t.type, from * (t.type === gl.UNSIGNED_INT ? 4 : 2), n); stats.draws++; stats.tris += (count / 3) * n;
  };
  const hero = (P, a) => {
    const h = heroes[a.name], u = P.u, p = a.p;
    gl.uniform4fv(u.B, p.M); gl.uniform4f(u.at, a.x, a.y, a.d, a.rot ?? 0); gl.uniform2f(u.pitch, a.pitch ?? 0, 0.95);
    gl.uniform4f(u.squad, ...a.tint, 1); gl.uniform4f(u.look, ...(a.look ?? [0, 0, 0, 0])); gl.uniform4iv(u.mi, p.mi); gl.uniform4fv(u.mw, p.mw);
    gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, h.morph.t); gl.uniform1i(u.morphW, h.morph.W); gl.uniform1i(u.morphN, h.morph.n);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, h.skin); gl.uniform1f(u.flatSkin, 0); gl.uniform1f(u.ghost, 1);
    gl.bindVertexArray(h.vao); gl.drawElements(gl.TRIANGLES, h.count, gl.UNSIGNED_SHORT, 0); stats.draws++; stats.tris += h.count / 3;
  };
  for (const a of cast) {
    if (a.ring) put(props.anello, a.x, a.floor + 0.035, a.d, 0, a.tint, 0.3, 1, 1, 1, 0, 0, 0.7);
    if (a.shield) put(props.scudo, a.x, a.y + 0.92, a.d, now, [0.42, 0.72, 1], 0, 1.05 + 0.02 * Math.sin(now * 14), 1.12, 1.05, 0, 0, 1);
    if (a.mark) put(props.segno, a.x, a.y + 2.0 + 0.08 * Math.sin(now * 7), a.d, 0, a.tint, 0.2, 1 + clamp(a.d / 30, 0, 2.2));
  }
  for (const k in props) upload(props[k]);
  for (const k of ['road', 'side', 'paint']) { const t = R[k]; t.n = 0; put(t, 0, 0, -s); upload(t); }
  gl.disable(gl.CULL_FACE); gl.disable(gl.BLEND); gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(true);

  gl.bindFramebuffer(gl.FRAMEBUFFER, K.sunF); gl.viewport(0, 0, 2048, 2048); gl.clear(gl.DEPTH_BUFFER_BIT);
  gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, null);
  gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(1.5, 2);
  setup(K.thingS);
  for (const [k, t] of list) if (t.mode !== 3 && k !== 'puff') one(K.thingS, t, t.near);
  setup(K.heroS); for (const a of cast) if (!a.ghost) hero(K.heroS, a);
  gl.disable(gl.POLYGON_OFFSET_FILL);
  gl.bindTexture(gl.TEXTURE_2D, null); gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, K.sun);

  gl.bindFramebuffer(gl.FRAMEBUFFER, K.ms); gl.viewport(0, 0, RW, RH); gl.clearColor(0.775, 0.815, 0.86, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  setup(K.hero); for (const a of cast) if (!a.ghost) hero(K.hero, a);
  setup(K.thing);
  for (const [k, t] of list) if (!FACADE_SET.has(k)) one(K.thing, t);
  const c0 = clamp(Math.floor((s + (behind ? -106 : cam.z - 4)) / CELL) - R.first, 0, R.N - R.first), c1 = clamp(Math.ceil((s + Math.min(200, F.cut + 8)) / CELL) - R.first, 0, R.N - R.first);
  for (const k of ['road', 'side', 'paint']) one(K.thing, R[k], 1, R.marks[k][c0], R.marks[k][c1] - R.marks[k][c0]);
  for (const [k, t] of list) if (FACADE_SET.has(k)) one(K.thing, t);
  // ciò che è trasparente, per ultimo: anelli a terra, scudo, fantasma
  gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false);
  one(K.thing, props.anello); one(K.thing, props.segno); gl.uniform1i(K.thing.u.fresnel, 1); one(K.thing, props.scudo);
  if (cast.some((a) => a.ghost)) { setup(K.hero); gl.uniform1i(K.hero.u.fresnel, 1); for (const a of cast) if (a.ghost) hero(K.hero, a); }
  gl.depthMask(true); gl.disable(gl.BLEND); gl.bindVertexArray(null);

  gl.bindFramebuffer(gl.READ_FRAMEBUFFER, K.ms); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, K.rs);
  gl.blitFramebuffer(0, 0, RW, RH, 0, 0, RW, RH, gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT, gl.NEAREST);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.disable(gl.DEPTH_TEST);
  const P = K.post; gl.useProgram(P.p);
  for (const [slot, t] of [[4, K.color], [5, K.depth], [6, K.sky]]) { gl.activeTexture(gl.TEXTURE0 + slot); gl.bindTexture(gl.TEXTURE_2D, t); }
  gl.uniform4f(P.u.lens, ...lens); gl.uniform3f(P.u.roll, ...rolls); gl.uniform4f(P.u.skyAt, F.yaw, F.horizon * F.px, F.fall, F.speed);
  gl.uniform2f(P.u.mist, ...F.mist); gl.uniform3f(P.u.fogColor, 0.775, 0.815, 0.86); gl.uniform1f(P.u.below, F.below); gl.uniform1f(P.u.ink, Math.max(1, RH * 0.00125));
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  for (const slot of [4, 5]) { gl.activeTexture(gl.TEXTURE0 + slot); gl.bindTexture(gl.TEXTURE_2D, null); }
  return true;
}
const decorCache = new Map();
