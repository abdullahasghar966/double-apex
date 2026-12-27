import * as THREE from 'three';
import { COLS, ROWS } from '../src/world/people.ts';

/**
 * Sculpts the audience: seventy-two people, each a distance field with their own
 * build, face, hair, clothes and pose, lit by the arena rig. `npm run dev`, open
 * /scripts/crowd.html, and it writes public/crowd.webp.
 */
const W = 160;
const H = 320;
/** Samples per side of a pixel. */
const SS = 2;

const FRAG = `precision highp float;
varying vec2 v; uniform float id;
#define R(n) fract(sin((id + 1.0) * 12.9898 + float(n) * 78.233) * 43758.5453)
float h3(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float ns(vec3 x){ vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(h3(i), h3(i + vec3(1,0,0)), f.x), mix(h3(i + vec3(0,1,0)), h3(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(h3(i + vec3(0,0,1)), h3(i + vec3(1,0,1)), f.x), mix(h3(i + vec3(0,1,1)), h3(i + vec3(1,1,1)), f.x), f.y), f.z); }
float sm(float a, float b, float k){ float h = max(k - abs(a - b), 0.0) / k; return min(a, b) - h * h * k * 0.25; }
float sx(float a, float b, float k){ return -sm(-a, -b, k); }
float el(vec3 p, vec3 r){ float k0 = length(p / r), k1 = length(p / (r * r)); return k0 * (k0 - 1.0) / max(k1, 1e-4); }
float cap(vec3 p, vec3 a, vec3 b, float r1, float r2){ vec3 pa = p - a, ba = b - a; float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0); return length(pa - ba * h) - mix(r1, r2, h); }
float box(vec3 p, vec3 b, float r){ vec3 q = abs(p) - b + r; return length(max(q, 0.0)) + min(max(q.x, max(q.y, q.z)), 0.0) - r; }
mat2 rot(float a){ float c = cos(a), s = sin(a); return mat2(c, -s, s, c); }

float bw, lean, tall, longH, lid, bald, beard, shortS, openJ, glasses; int pose; vec3 headC; float yaw, pit, rol;
vec3 eL, eR, wL, wR;
void setup(){
  bw = mix(0.86, 1.2, R(1) * R(2) * 0.6 + R(1) * 0.4); lean = (R(3) - 0.5) * 0.10; tall = (R(4) - 0.5) * 0.09;
  yaw = (R(5) - 0.5) * 1.15; pit = (R(6) - 0.35) * 0.32; rol = (R(7) - 0.5) * 0.22;
  longH = step(R(8), 0.38); lid = R(9); bald = step(R(10), 0.10) * (1.0 - longH); beard = step(R(11), 0.42) * (1.0 - longH);
  shortS = step(R(12), 0.40); openJ = step(R(13), 0.36) * (1.0 - shortS); glasses = step(R(14), 0.18);
  float q = R(15); pose = q < 0.40 ? 0 : q < 0.57 ? 1 : q < 0.66 ? 2 : q < 0.78 ? 3 : q < 0.92 ? 4 : 5;
  headC = vec3(lean, 1.045 + tall, 0.035);
  float s = bw;
  eL = vec3(-0.235 * s, 0.585, 0.07); wL = vec3(-0.075, 0.50, 0.27); eR = vec3(0.235 * s, 0.585, 0.07); wR = vec3(0.085, 0.51, 0.26);
  if (pose == 1) { eL = vec3(-0.235 * s, 0.61, 0.13); eR = vec3(0.235 * s, 0.61, 0.13); wL = vec3(-0.036, 0.765, 0.27); wR = vec3(0.036, 0.755, 0.27); }
  if (pose == 2) { eL = vec3(-0.262, 0.99, 0.07); eR = vec3(0.262, 1.0, 0.07); wL = vec3(-0.215, 1.185, 0.09); wR = vec3(0.225, 1.195, 0.09); }
  if (pose == 3) { eR = vec3(0.232 * s, 0.63, 0.15); wR = vec3(0.075, 0.83, 0.27); }
  if (pose == 4) { eL = vec3(-0.232 * s, 0.63, 0.10); eR = vec3(0.232 * s, 0.63, 0.10); wL = vec3(0.10, 0.675, 0.175); wR = vec3(-0.10, 0.655, 0.185); }
  if (pose == 5) { eR = vec3(0.268, 0.96, 0.07); wR = vec3(0.205, 1.17, 0.12); }
}
vec3 toHead(vec3 p){ vec3 q = p - headC; q.xz = rot(yaw) * q.xz; q.yz = rot(pit) * q.yz; q.xy = rot(rol) * q.xy; return q; }
/* id: 1 skin, 2 top, 3 trousers, 4 hair, 5 chair, 6 phone, 7 hat, 8 shoes, 9 eye, 10 mouth */
vec2 U(vec2 a, vec2 b){ return a.x < b.x ? a : b; }
vec2 head(vec3 p){
  vec3 q = toHead(p); vec3 a = vec3(abs(q.x), q.yz);
  float d = el(q - vec3(0.0, 0.030, -0.012), vec3(0.074, 0.096, 0.093));
  d = sm(d, el(q - vec3(0.0, -0.040, 0.020), vec3(0.055 + 0.006 * R(20), 0.062, 0.060)), 0.045);
  d = sm(d, length(q - vec3(0.0, -0.083, 0.062)) - 0.018, 0.034);
  d = sm(d, el(a - vec3(0.040, -0.012, 0.060), vec3(0.022, 0.020, 0.018)), 0.026);
  d = sm(d, el(q - vec3(0.0, 0.037, 0.074), vec3(0.050, 0.011, 0.018)), 0.022);
  d = sx(d, -(length(a - vec3(0.030, 0.016, 0.098)) - 0.0165), 0.016);
  d = sm(d, cap(q, vec3(0.0, 0.024, 0.082), vec3(0.0, -0.014, 0.104), 0.0075, 0.0125), 0.014);
  d = sm(d, length(a - vec3(0.0115, -0.018, 0.092)) - 0.0075, 0.009);
  d = sm(d, el(q - vec3(0.0, -0.0475, 0.0815), vec3(0.023, 0.0095, 0.011)), 0.009);
  d = sm(d, el(a - vec3(0.076, 0.004, -0.008), vec3(0.010, 0.030, 0.018)), 0.010);
  vec2 r = vec2(d, 1.0);
  r = U(r, vec2(length(a - vec3(0.030, 0.0140, 0.0735)) - 0.0130, 9.0));
  bool loud = pose == 1 || pose == 2 || pose == 5;
  if (loud || R(16) < 0.35) { float m = el(q - vec3(0.0, -0.049, 0.088), vec3(loud ? 0.017 : 0.014, loud ? 0.0095 : 0.0025, 0.02)); if (-m > -0.002 - r.x && m < 0.004) r = vec2(max(r.x, -m), 10.0); }
  float fz = ns(q * vec3(90.0, 34.0, 90.0)) * 0.006 + ns(q * 40.0) * 0.006;
  if (bald < 0.5) {
    float cut = q.z * 0.95 - 0.034 - clamp((q.y - 0.052 + 0.02 * sin(q.x * 40.0 + id)) * 1.9, -0.01, 0.2);
    float hr = max(el(q - vec3(0.0, 0.043, -0.020), vec3(0.084, 0.098 + 0.012 * R(17), 0.098)), cut);
    if (longH > 0.5) hr = sm(hr, max(el(q - vec3(0.0, -0.060, -0.030), vec3(0.092, 0.150, 0.060)), q.z - 0.034), 0.03);
    if (longH > 0.5 && R(18) < 0.3) hr = sm(hr, length(q - vec3(0.0, 0.125, -0.06)) - 0.036, 0.02);
    r = U(r, vec2((hr - fz) * 0.8, 4.0));
  }
  if (lid < 0.17) {
    float c = max(el(q - vec3(0.0, 0.052, -0.012), vec3(0.089, 0.082, 0.102)), 0.044 - q.y);
    c = sm(c, max(el(q - vec3(0.0, 0.050, 0.108), vec3(0.062, 0.030, 0.060)), abs(q.y - 0.050 - 0.35 * q.x * q.x * 9.0 * -0.1) - 0.004), 0.008);
    r = U(r, vec2(c, 7.0));
  } else if (lid < 0.23) { r = U(r, vec2(max(el(q - vec3(0.0, 0.050, -0.010), vec3(0.091, 0.102, 0.104)), 0.036 - q.y + 0.2 * q.z) - 0.003 * sin(q.x * 220.0) * 0.4, 7.0)); }
  if (glasses > 0.5) { float g = abs(length(a.xy - vec2(0.031, 0.013)) - 0.0205) - 0.0022; g = max(g, abs(q.z - 0.094) - 0.003); g = min(g, cap(a, vec3(0.052, 0.018, 0.092), vec3(0.078, 0.016, 0.0), 0.002, 0.002)); r = U(r, vec2(g, 6.0)); }
  return r;
}
vec2 map(vec3 p){
  vec2 r = vec2(9.0, 0.0);
  float dh = length(p - headC) - 0.27;
  if (dh < 0.02) r = head(p); else r = vec2(dh, 1.0);
  // Neck.
  r = U(r, vec2(cap(p, vec3(lean * 0.5, 0.86 + tall, -0.005), headC + vec3(0.0, -0.05, -0.02), 0.052, 0.046), 1.0));
  // Torso and shoulders.
  vec3 t = p - vec3(lean * 0.45, tall, 0.0);
  float b = el(t - vec3(0.0, 0.715, 0.0), vec3(0.172 * bw, 0.205, 0.112 * bw));
  b = sm(b, el(t - vec3(0.0, 0.515, 0.022), vec3(0.152 * bw, 0.17, 0.118 * bw * bw)), 0.09);
  b = sm(b, cap(t, vec3(-0.150 * bw, 0.842, -0.004), vec3(0.150 * bw, 0.842, -0.004), 0.058, 0.058), 0.07);
  b = sm(b, cap(t, vec3(-0.07, 0.885, -0.012), vec3(0.07, 0.885, -0.012), 0.036, 0.036), 0.05);
  // Arms.
  vec3 sL = vec3(-0.178 * bw + lean * 0.45, 0.832 + tall, 0.0), sR = vec3(0.178 * bw + lean * 0.45, 0.832 + tall, 0.0);
  float au = min(cap(p, sL, eL, 0.055 * bw, 0.044 * bw), cap(p, sR, eR, 0.055 * bw, 0.044 * bw));
  float fo = min(cap(p, eL, wL, 0.043 * bw, shortS > 0.5 ? 0.026 : 0.034), cap(p, eR, wR, 0.043 * bw, shortS > 0.5 ? 0.026 : 0.034));
  float cl = sm(b, au, 0.045); if (shortS < 0.5) cl = sm(cl, fo, 0.03);
  float fold = (ns(vec3(p.x * 6.0 + p.y * 5.0, p.y * 11.0 - abs(p.x) * 9.0, p.z * 5.0) + id) - 0.5) * 0.017 + (0.5 - abs(ns(vec3(p.x * 13.0 + p.y * 12.0, p.y * 19.0 - abs(p.x) * 22.0, p.z * 9.0) + id) - 0.5)) * 0.0065;
  if (openJ > 0.5) { float fr = abs(t.x) - 0.028 - 0.05 * clamp(0.86 - t.y, 0.0, 0.4); cl += (1.0 - smoothstep(-0.004, 0.006, fr)) * step(0.0, p.z) * 0.013; }
  r = U(r, vec2((cl + fold) * 0.82, 2.0));
  if (shortS > 0.5) r = U(r, vec2(fo - 0.001, 1.0));
  // Hands: a palm and a suggestion of fingers.
  vec3 dL = normalize(wL - eL), dR = normalize(wR - eR);
  float ha = min(cap(p, wL, wL + dL * 0.058, 0.026, 0.024), cap(p, wR, wR + dR * 0.058, 0.026, 0.024));
  if (pose == 2 || pose == 0) ha = min(ha, min(cap(p, wL + dL * 0.05, wL + dL * 0.108 + vec3(0.012, 0.0, 0.0), 0.017, 0.010), cap(p, wR + dR * 0.05, wR + dR * 0.108 - vec3(0.012, 0.0, 0.0), 0.017, 0.010)));
  r = U(r, vec2(ha + (ns(p * 95.0) - 0.5) * 0.004, 1.0));
  if (pose == 3) { vec3 q = p - (wR + vec3(-0.004, 0.066, 0.012)); q.yz = rot(-0.35) * q.yz; r = U(r, vec2(box(q, vec3(0.036, 0.072, 0.005), 0.004), 6.0)); }
  // Legs.
  float lg = min(cap(p, vec3(-0.088, 0.40, 0.02), vec3(-0.128, 0.44, 0.38), 0.080 * bw, 0.062), cap(p, vec3(0.088, 0.40, 0.02), vec3(0.128, 0.44, 0.38), 0.080 * bw, 0.062));
  lg = sm(lg, min(cap(p, vec3(-0.128, 0.44, 0.39), vec3(-0.13, 0.08, 0.36), 0.060, 0.044), cap(p, vec3(0.128, 0.44, 0.39), vec3(0.13, 0.08, 0.36), 0.060, 0.044)), 0.03);
  r = U(r, vec2((lg + fold * 0.8) * 0.85, 3.0));
  r = U(r, vec2(min(el(p - vec3(-0.13, 0.035, 0.41), vec3(0.046, 0.045, 0.11)), el(p - vec3(0.13, 0.035, 0.41), vec3(0.046, 0.045, 0.11))), 8.0));
  // Seat.
  r = U(r, vec2(box(p - vec3(0.0, 0.57, -0.185), vec3(0.225, 0.33, 0.025), 0.05), 5.0));
  return r;
}
vec3 cloth(float a, float b){
  // Mostly what people really own: black, navy, grey, denim, white. Then some colour.
  vec3 c = a < 0.20 ? vec3(0.018, 0.019, 0.023) : a < 0.34 ? vec3(0.020, 0.032, 0.085) : a < 0.48 ? vec3(0.085, 0.09, 0.10) : a < 0.58 ? vec3(0.22, 0.225, 0.235) : a < 0.69 ? vec3(0.43, 0.42, 0.40) : a < 0.79 ? vec3(0.27, 0.018, 0.014) : a < 0.88 ? vec3(0.018, 0.040, 0.19) : a < 0.92 ? vec3(0.12, 0.085, 0.05) : a < 0.96 ? vec3(0.055, 0.085, 0.055) : vec3(0.26, 0.17, 0.10);
  return c * mix(0.7, 1.25, b);
}
void main(){
  setup();
  vec3 ro = vec3((v.x - 0.5) * 0.64, v.y * 1.28 + 0.035, 1.0), rd = normalize(vec3(0.0, -0.06, -1.0));
  float t = 0.35; vec2 m = vec2(1.0, 0.0); float near = 1.0;
  for (int i = 0; i < 72; i++) { m = map(ro + rd * t); near = min(near, m.x); if (m.x < 0.0011 || t > 1.5) break; t += m.x * 0.92; }
  if (m.x > 0.006) { gl_FragColor = vec4(0.0); return; }
  vec3 p = ro + rd * t, n = vec3(0.0);
  for (int i = 0; i < 4; i++) { vec3 e = 0.5773 * (2.0 * vec3(float(((i + 3) >> 1) & 1), float((i >> 1) & 1), float(i & 1)) - 1.0); n += e * map(p + 0.0013 * e).x; }
  n = normalize(n);
  float k = m.y; vec3 q = toHead(p); vec3 tp = p - vec3(lean * 0.45, tall, 0.0);

  float sk = R(30); vec3 skin = sk < 0.16 ? vec3(0.66, 0.42, 0.31) : sk < 0.36 ? vec3(0.56, 0.33, 0.225) : sk < 0.54 ? vec3(0.42, 0.225, 0.14) : sk < 0.72 ? vec3(0.27, 0.135, 0.078) : sk < 0.88 ? vec3(0.145, 0.068, 0.038) : vec3(0.075, 0.035, 0.021);
  float hc = R(31); vec3 hair = hc < 0.46 ? vec3(0.011, 0.009, 0.008) : hc < 0.68 ? vec3(0.036, 0.020, 0.012) : hc < 0.80 ? vec3(0.10, 0.052, 0.024) : hc < 0.90 ? vec3(0.27, 0.17, 0.075) : vec3(0.26, 0.255, 0.25);
  vec3 top = cloth(R(32), R(33)), inner = cloth(fract(R(32) + 0.45), R(34)), legs = R(35) < 0.45 ? vec3(0.030, 0.050, 0.105) : R(35) < 0.8 ? vec3(0.016, 0.017, 0.020) : vec3(0.15, 0.12, 0.085);
  vec3 a = skin; float gl = 0.22, sss = 0.0, rough = 26.0;
  if (k < 1.5) {
    sss = 1.0;
    a *= mix(0.88, 1.10, ns(p * 60.0));
    // Blood near the surface, stubble, brows and lips.
    a = mix(a, a * vec3(1.18, 0.80, 0.76), smoothstep(0.045, 0.0, length(vec3(abs(q.x), q.yz) - vec3(0.042, -0.014, 0.075))) * 0.22 + smoothstep(0.02, 0.0, length(q - vec3(0.0, -0.014, 0.112))) * 0.12);
    if (length(q) < 0.16) {
      a = mix(a, a * vec3(0.82, 0.42, 0.40), smoothstep(0.004, -0.002, el(q - vec3(0.0, -0.0475, 0.0855), vec3(0.021, 0.0085, 0.016))) * 0.8);
      float br = smoothstep(0.004, 0.0, abs(q.y - 0.036 + abs(abs(q.x) - 0.03) * 0.25)) * smoothstep(0.052, 0.044, abs(q.x)) * smoothstep(0.008, 0.014, abs(q.x)) * step(0.05, q.z);
      a = mix(a, hair + 0.01, br * 0.85);
      a = mix(a, vec3(0.02, 0.012, 0.01), smoothstep(0.0035, 0.0, abs(q.y - 0.0205 + pow(abs(abs(q.x) - 0.030) * 9.0, 2.0) * 0.06)) * smoothstep(0.018, 0.013, abs(abs(q.x) - 0.030)) * step(0.06, q.z) * 0.8);
      if (beard > 0.5) a = mix(a, hair * 1.4 + 0.008, smoothstep(-0.022, -0.045, q.y - 0.3 * abs(q.x)) * smoothstep(-0.03, 0.02, q.z) * (0.35 + 0.6 * R(19)) * (1.0 - smoothstep(0.004, -0.002, el(q - vec3(0.0, -0.047, 0.085), vec3(0.022, 0.011, 0.016)))) * smoothstep(0.2, 0.6, ns(q * 150.0) + 0.35));
      if (bald > 0.5) a = mix(a, a * 0.72 + hair * 0.2, smoothstep(0.03, 0.06, q.y - q.z * 0.5) * 0.5);
    }
  } else if (k < 2.5) {
    a = top; gl = 0.05; rough = 8.0;
    float s = R(36);
    if (openJ > 0.5 && abs(tp.x) < 0.028 + 0.05 * clamp(0.86 - tp.y, 0.0, 0.4) && p.z > 0.02) a = inner;
    else if (s < 0.12) a = mix(a, inner, step(0.5, fract(tp.y * 11.0)));
    else if (s < 0.24 && p.z > 0.04) a = mix(a, inner * 1.6 + 0.05, smoothstep(0.046, 0.040, length((tp.xy - vec2(0.0, 0.715)) * vec2(0.8, 1.0))) * step(0.42, ns(vec3(tp.xy * 75.0, id))));
    else if (s < 0.36) a *= 0.72 + 0.5 * step(0.5, fract(tp.x * 16.0)) * step(0.5, fract(tp.y * 16.0)) + 0.2 * step(0.5, fract(tp.x * 16.0));
    float seam = min(abs(tp.y - 0.868 + tp.x * tp.x * 2.0), 1.0); a *= 1.0 - 0.35 * smoothstep(0.006, 0.0, seam) * step(abs(tp.x), 0.1);
    a *= 0.94 + 0.12 * ns(vec3(p.xy * 260.0, id));
  } else if (k < 3.5) { a = legs * (0.92 + 0.16 * ns(vec3(p.xy * 240.0, id))); gl = 0.05; rough = 8.0; }
  else if (k < 4.5) { a = hair * (0.55 + 1.1 * ns(q * vec3(210.0, 26.0, 210.0))); gl = 0.16; rough = 16.0; }
  else if (k < 5.5) { a = vec3(0.012, 0.016, 0.045); gl = 0.18; rough = 14.0; }
  else if (k < 6.5) { a = vec3(0.010); gl = 0.8; rough = 60.0; }
  else if (k < 7.5) { a = cloth(R(37), R(38)); gl = 0.06; rough = 9.0; }
  else if (k < 8.5) { a = R(39) < 0.5 ? vec3(0.55) : vec3(0.02); gl = 0.2; }
  else if (k < 9.5 && (q.y > 0.0185 || q.y < 0.0085)) { a = skin * (q.y > 0.0185 ? 0.55 : 0.8); sss = 1.0; }
  else if (k < 9.5) { float ir = length(vec2(abs(q.x) - 0.030 - 0.25 * yaw * 0.012 * sign(q.x), q.y - 0.0140)); a = mix(vec3(0.030, 0.018, 0.012), vec3(0.30, 0.28, 0.265), smoothstep(0.0062, 0.0078, ir)); gl = 0.7; rough = 90.0; }
  else { a = mix(vec3(0.05, 0.008, 0.008), vec3(0.72, 0.68, 0.62), smoothstep(-0.0435, -0.0415, q.y) * step(abs(q.x), 0.013)); gl = 0.1; }

  // The rig overhead, the bright floor in front, and a cool edge from the far side.
  vec3 L = normalize(vec3(-0.30, 1.0, 0.62)); float sh = 1.0, s2 = 0.012;
  for (int i = 0; i < 18; i++) { float d = map(p + n * 0.003 + L * s2).x; sh = min(sh, 9.0 * d / s2); s2 += clamp(d, 0.008, 0.06); if (sh < 0.02 || s2 > 0.6) break; }
  sh = clamp(sh, 0.0, 1.0);
  float ao = 0.0, w = 1.0; for (int i = 1; i < 5; i++) { float d = 0.022 * float(i); ao += (d - map(p + n * d).x) * w; w *= 0.72; } ao = clamp(1.0 - 5.2 * ao, 0.0, 1.0);
  float nl = dot(n, L); vec3 dif = vec3(max(nl, 0.0));
  if (sss > 0.5) dif = mix(dif, max(vec3(nl + 0.42, nl + 0.16, nl + 0.09) / vec3(1.42, 1.16, 1.09), 0.0), 0.55);
  vec3 hv = normalize(L - rd); float sp = pow(max(dot(n, hv), 0.0), rough) * gl;
  float fr = pow(1.0 + min(dot(n, rd), 0.0), 3.0);
  vec3 c = a * (dif * mix(vec3(0.05, 0.02, 0.015) * sss, vec3(1.0), sh) * vec3(1.85, 1.80, 1.68)
    + ao * (0.34 * max(0.0, 0.5 + 0.5 * dot(n, normalize(vec3(0.1, -0.35, 1.0)))) * vec3(1.05, 0.92, 0.80) + 0.20 * (0.5 + 0.5 * n.y) * vec3(0.78, 0.88, 1.15)));
  c += sp * sh * vec3(1.0, 0.97, 0.92) + fr * ao * vec3(0.035, 0.045, 0.075) * (0.4 + max(0.0, n.x));
  if (pose == 3 && k < 1.5) c += a * vec3(0.10, 0.16, 0.26) * max(0.0, dot(n, normalize(wR + vec3(0.0, 0.07, 0.0) - p))) * smoothstep(0.45, 0.1, distance(p, wR));
  gl_FragColor = vec4(pow(clamp(c, 0.0, 1.0), vec3(1.0 / 2.2)), 1.0);
}`;


const log = document.getElementById('log')!;
const r = new THREE.WebGLRenderer({ antialias: false, preserveDrawingBuffer: true, alpha: true, premultipliedAlpha: false });
r.setPixelRatio(1);
r.setSize(W * SS, H * SS, false);
const scene = new THREE.Scene();
const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
const mat = new THREE.ShaderMaterial({
  uniforms: { id: { value: 0 } },
  vertexShader: 'varying vec2 v; void main(){ v = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
  fragmentShader: FRAG,
  depthTest: false,
  depthWrite: false,
  toneMapped: false,
  blending: THREE.NoBlending,
});
scene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat));

const sheet = document.createElement('canvas');
sheet.width = COLS * W;
sheet.height = ROWS * H;
document.body.append(sheet);
const x = sheet.getContext('2d')!;
x.imageSmoothingQuality = 'high';
log.textContent = 'compiling';
const t0 = performance.now();
await r.compileAsync(scene, cam);
console.log('compiled', Math.round(performance.now() - t0));
for (let i = 0; i < COLS * ROWS; i++) {
  mat.uniforms.id.value = i;
  // In strips, so no single draw is long enough for the driver to give up on.
  r.setScissorTest(true);
  r.autoClear = false;
  for (let y = 0; y < H * SS; y += 80) {
    r.setScissor(0, y, W * SS, 80);
    r.render(scene, cam);
    r.getContext().finish();
  }
  x.clearRect((i % COLS) * W, Math.floor(i / COLS) * H, W, H);
  x.drawImage(r.domElement, (i % COLS) * W, Math.floor(i / COLS) * H, W, H);
  log.textContent = `${i + 1} of ${COLS * ROWS}`;
  await new Promise((ok) => setTimeout(ok, 0));
}
const blob = await new Promise<Blob>((ok) => sheet.toBlob((b) => ok(b!), 'image/webp', 0.8));
const res = await fetch('/__save/crowd.webp', { method: 'POST', body: blob });
console.log('CROWD DONE', blob.size, Math.round(performance.now() - t0));
log.textContent = `${await res.text()} ${(blob.size / 1024).toFixed(0)} KB`;
