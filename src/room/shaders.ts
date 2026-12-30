import { WORLD_GLSL } from './world'

const HEAD = `#version 300 es
precision highp float;
precision highp sampler2D;
${WORLD_GLSL}
const float PI = 3.14159265;
float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
vec3 patchAt(int i) {
  float x = (float(i % 4) - 1.5) * SCR_W * 0.25;
  return vec3(x, SCR_Y + (float(i / 4) + 0.5) * SCR_H * 0.5, SCR_Z + SCR_R - sqrt(SCR_R * SCR_R - x * x));
}
`

export const FULL = `#version 300 es
void main() {
  gl_Position = vec4(vec2(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0), 0.0, 1.0);
}`

export const FRAME = `${HEAD}
uniform sampler2D uVideo;
uniform float uLamp, uMix;
uniform vec2 uSize;
out vec4 o;
void main() {
  vec3 c = texture(uVideo, gl_FragCoord.xy / uSize).rgb;
  o = vec4(pow(c, vec3(2.2)) * uLamp, uMix);
}`

// 9x1 strip. 0-7: patch colours. 8: exposure, slow average, iris (caps flashes, WCAG 2.3.1), restlessness
export const METER = `${HEAD}
uniform sampler2D uFrame, uPrev;
uniform vec3 uRate;
out vec4 o;
vec3 cell(int i) { return textureLod(uFrame, (vec2(i % 4, i / 4) + 0.5) / vec2(4.0, 2.0), 8.0).rgb; }
void main() {
  int i = int(gl_FragCoord.x);
  vec4 was = texelFetch(uPrev, ivec2(i, 0), 0);
  if (i < 8) {
    o = vec4(mix(was.rgb, cell(i), uRate.x), 1.0);
    return;
  }
  float now = 0.0;
  for (int k = 0; k < 8; k++) now += luma(cell(k)) / 8.0;
  float slow = mix(was.y, now, uRate.y);
  float restless = mix(was.w, abs(now - slow) / max(slow, 0.05), uRate.y);
  float hold = smoothstep(0.16, 0.42, restless);
  float iris = clamp((slow * 1.3 + 0.05) / max(now, 1e-3), 0.25, 1.0) * (1.0 - 0.45 * hold);
  float want = 0.86 / (0.05 + 1.05 * pow(min(slow, 0.8), 0.72));
  float expo = was.x <= 0.0 ? want : exp(mix(log(was.x), log(want), uRate.z));
  o = vec4(expo, slow, mix(was.z, iris, iris < was.z ? 1.0 : uRate.y), restless);
}`

// r: broad stains, g: grain, b: pores, a: water runs
export const CONCRETE = `${HEAD}
out vec4 o;
float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
float n(vec2 p, vec2 per) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(mod(i, per)), hash(mod(i + vec2(1.0, 0.0), per)), f.x),
             mix(hash(mod(i + vec2(0.0, 1.0), per)), hash(mod(i + vec2(1.0, 1.0), per)), f.x), f.y);
}
void main() {
  vec2 uv = gl_FragCoord.xy / 512.0;
  float broad = 0.0, a = 0.5, per = 4.0;
  vec2 w = vec2(n(uv * 6.0, vec2(6.0)), n(uv * 6.0 + 3.0, vec2(6.0))) * 0.12;
  for (int k = 0; k < 6; k++) { broad += a * n((uv + w) * per, vec2(per)); a *= 0.55; per *= 2.0; }
  float fine = n(uv * 128.0, vec2(128.0)) * 0.6 + n(uv * 256.0, vec2(256.0)) * 0.4;
  float pore = smoothstep(0.86, 0.97, n(uv * 96.0 + 7.0, vec2(96.0)));
  float run = n(uv * vec2(48.0, 2.0), vec2(48.0, 2.0)) * 0.6 + n(uv * vec2(96.0, 4.0), vec2(96.0, 4.0)) * 0.4;
  o = vec4(broad, fine, pore, run);
}`

// r: height, g: previous height, ba: slope
export const RIPPLE = `${HEAD}
uniform sampler2D uPrev;
uniform vec4 uDrop[12];
uniform float uSpan, uSpeed;
uniform int uDrops;
out vec4 o;
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy), hi = textureSize(uPrev, 0) - 1, z = ivec2(0);
  vec2 c = texelFetch(uPrev, p, 0).rg;
  vec4 s = vec4(texelFetch(uPrev, min(p + ivec2(1, 0), hi), 0).r, texelFetch(uPrev, max(p - ivec2(1, 0), z), 0).r,
                texelFetch(uPrev, min(p + ivec2(0, 1), hi), 0).r, texelFetch(uPrev, max(p - ivec2(0, 1), z), 0).r);
  float h = 2.0 * c.r - c.g + uSpeed * (s.x + s.y + s.z + s.w - 4.0 * c.r);
  vec2 uv = gl_FragCoord.xy / vec2(hi + 1);
  vec2 e = min(uv, 1.0 - uv);
  h *= mix(0.9, 0.9915, smoothstep(0.0, 0.06, min(e.x, e.y)));
  for (int i = 0; i < uDrops; i++) {
    vec2 d = (uv - uDrop[i].xy) * uSpan / max(uDrop[i].z, 1e-3);
    float r = dot(d, d);
    if (r < 9.0) h += uDrop[i].w * (1.0 - r) * exp(-r);
  }
  o = vec4(clamp(h, -0.4, 0.4), c.r, (s.xz - s.yw) * float(hi.x + 1) / (2.0 * uSpan));
}`

// carries the light state as separate varyings: D3D refuses varying arrays here
export const ROOM_VS = `#version 300 es
precision highp float;
uniform sampler2D uMeter;
flat out vec4 vEye;
flat out vec3 vL0, vL1, vL2, vL3, vL4, vL5, vL6, vL7;
vec3 lamp(int i) { return texelFetch(uMeter, ivec2(i, 0), 0).rgb * vEye.z; }
void main() {
  vEye = texelFetch(uMeter, ivec2(8, 0), 0);
  vL0 = lamp(0); vL1 = lamp(1); vL2 = lamp(2); vL3 = lamp(3); vL4 = lamp(4); vL5 = lamp(5); vL6 = lamp(6); vL7 = lamp(7);
  gl_Position = vec4(vec2(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0), 0.0, 1.0);
}`

// flags: LIGHT_PASS bakes plane light, MIST_PASS scatters, LITE is the cheap hall
export const variant = (source: string, ...flags: string[]) =>
  source.replace('\n', `\n${flags.map((f) => `#define ${f}\n`).join('')}`)

export const ROOM_FS = `${HEAD}
vec3 L[8];
vec4 eyeState;   // exposure, slow average, iris
flat in vec4 vEye;
flat in vec3 vL0, vL1, vL2, vL3, vL4, vL5, vL6, vL7;
uniform sampler2D uVideo, uFrame, uMark, uConcrete, uRipple, uWall, uFloor, uLight, uHdr;
uniform vec2 uRes;
uniform float uTime, uLamp, uCalm, uTan, uBass, uPlinthH, uPlinthW, uLedgeZ, uSoft;
uniform vec3 uPos;
uniform mat3 uCam;
uniform vec4 uMarkBox;                        // x, y, w, h in metres
uniform vec4 uLetter[4];                      // left, right, centre z, half depth
uniform vec3 uPool;                           // ripple window: centre x, z, span
uniform vec4 uWallBox, uFloorBox; // left, top, w, h along the surface
uniform vec4 uItem[13];                       // 0-6 wall rows, 7-12 floor marks, in panel uv
uniform float uHeat[13];
uniform vec2 uShow;
layout(location = 0) out vec4 o;

const vec3 SKY = vec3(0.0125, 0.0135, 0.015);
const vec4 BAY = vec4(-6.5, 6.5, -3.0, 6.0);  // x, z extent of the roof opening

float px; // pixel cone per metre

float mark2(vec2 p) {
  vec2 uv = (p - uMarkBox.xy) / uMarkBox.zw;
  vec2 c = clamp(uv, 0.002, 0.998);
  return textureLod(uMark, c, 0.0).r + length((uv - c) * uMarkBox.zw);
}
vec2 markGrad(vec2 p) {
  const float e = 0.03;
  return normalize(vec2(mark2(p + vec2(e, 0.0)) - mark2(p - vec2(e, 0.0)), mark2(p + vec2(0.0, e)) - mark2(p - vec2(0.0, e))) + 1e-6);
}
// entry distance or -1
float slabs(vec3 ro, vec3 rd, vec3 lo, vec3 hi, out float far, out vec3 n) {
  vec3 a = (lo - ro) / rd, b = (hi - ro) / rd, s = min(a, b), e = max(a, b);
  float t = max(s.x, max(s.y, s.z));
  far = min(e.x, min(e.y, e.z));
  n = -sign(rd) * step(s.yzx, s.xyz) * step(s.zxy, s.xyz);
  return t < far && t > 0.0 ? t : -1.0;
}
float traceLetter(vec3 ro, vec3 rd, vec4 b, float tMax, float t0, float soft, out float t, out vec3 n) {
  vec3 lo = (vec3(b.x - 0.05, uPlinthH - 0.02, b.z - b.w) - ro) / rd, hi = (vec3(b.y + 0.05, uMarkBox.y + uMarkBox.w, b.z + b.w) - ro) / rd;
  vec3 s = min(lo, hi), e = max(lo, hi);
  float near = max(s.x, max(s.y, s.z)), far = min(min(e.x, tMax), min(e.y, e.z));
  t = max(near, 0.0);
  n = vec3(0.0, 0.0, -sign(rd.z));
  if (t >= far) return 0.0;
  bool face = near > 0.0 && near == s.z, flat1 = false;
  float k = 1.0 / max(length(rd.xy), 1e-3), best = 0.0, tb = t;
  for (int i = 0; i < 22; i++) {
    float d = mark2(ro.xy + rd.xy * t), w = (t + t0) * px + soft * t, c = clamp(0.5 - d / w, 0.0, 1.0);
    if (c > best) { best = c; tb = t; flat1 = i == 0 && face; }
    if (c > 0.95) { best = 1.0; break; }
    t += max(d, 0.004) * k;
    if (t > far) break;
  }
  t = tb;
  if (best <= 0.0) return 0.0;
  vec2 q = ro.xy + rd.xy * t;
  if (!flat1) n = vec3(markGrad(q), 0.0);
  else {
    float edge = smoothstep(-0.045, 0.0, mark2(q));
    if (edge > 0.0) n = normalize(mix(n, vec3(markGrad(q), n.z * 0.35), edge * 0.8));
  }
  return best;
}
float traceMark(vec3 ro, vec3 rd, float tMax, float t0, float soft, out float t, out vec3 n) {
  float best = 0.0;
  t = tMax;
  n = vec3(0.0, 0.0, 1.0);
  for (int j = 0; j < 4; j++) {
    float tj;
    vec3 nj;
    float c = traceLetter(ro, rd, uLetter[rd.x > 0.0 ? j : 3 - j], tMax, t0, soft, tj, nj);
    if (c > best) { best = c; t = tj; n = nj; }
    if (best > 0.95) break;
  }
  return best;
}
float open(vec3 p, vec3 c, float soft) {
  if (p.z < 0.0) return 1.0;
  vec2 q = mix(p.xy, c.xy, p.z / (p.z - c.z));
  float d = min(mark2(q), max(q.y - uPlinthH, abs(q.x) - uPlinthW));
  float w = 0.03 + soft * p.z;
  return smoothstep(-w, w * 1.4, d);
}

vec3 fromScreen(vec3 p, vec3 n) {
  vec3 s = vec3(0.0);
#ifdef LITE
  for (int i = 0; i < 4; i++) {
    vec3 d = patchAt(i) + vec3(0.0, SCR_H * 0.25, 0.0) - p;
    float r2 = dot(d, d), inv = inversesqrt(r2);
    s += (L[i] + L[i + 4]) * max(dot(n, d) * inv, 0.0) * clamp(-d.z * inv + 0.12, 0.0, 1.0) / (r2 + 15.0);
  }
#else
  for (int i = 0; i < 8; i++) {
    vec3 d = patchAt(i) - p;
    float r2 = dot(d, d), inv = inversesqrt(r2);
    s += L[i] * max(dot(n, d) * inv, 0.0) * clamp(-d.z * inv + 0.12, 0.0, 1.0) / (r2 + 9.0);
  }
#endif
  return s * (SCR_W * SCR_H / 8.0 / PI);
}
vec3 fromSky(vec3 p, vec3 n) {
  vec3 d = vec3(clamp(p.x, BAY.x, BAY.y), CEIL, clamp(p.z + 2.0, BAY.z, BAY.w)) - p;
  float r2 = dot(d, d), inv = inversesqrt(r2);
  return SKY * max(dot(n, d) * inv * 0.85 + 0.15, 0.0) * d.y * inv * 95.0 / (r2 + 20.0);
}
// baked 6x(64x64) strip
vec3 planeLight(vec3 p, vec3 n) {
  vec3 q = clamp(vec3(p.x / WALL_X * 0.5 + 0.5, p.y / CEIL, (p.z - Z_FAR) / (Z_BACK - Z_FAR)), 0.0, 1.0), a = abs(n);
  vec3 at = a.y > 0.5 ? vec3(q.xz, n.y > 0.0 ? 0.0 : 5.0) : a.x > 0.5 ? vec3(q.zy, n.x > 0.0 ? 1.0 : 2.0) : vec3(q.xy, n.z > 0.0 ? 3.0 : 4.0);
  vec2 t = (at.xy * 63.0 + 0.5) / 64.0;
  return textureLod(uLight, vec2((t.x + at.z) / 6.0, t.y), 0.0).rgb;
}
vec3 screenAt(vec2 uv, float lod) { return textureLod(uFrame, uv, lod).rgb * eyeState.z; }
vec3 screenMean() { return (L[0] + L[1] + L[2] + L[3] + L[4] + L[5] + L[6] + L[7]) * 0.125; }

float seam(float x, float period, float fw) {
  float d = abs(fract(x / period + 0.5) - 0.5) * period;
  return smoothstep(0.012 + fw, 0.0, d) * min(1.0, 0.024 / (fw + 0.012));
}
float concrete(vec2 q, float fw, float wet) {
  float l = log2(max(fw * 512.0 / 5.0, 1.0));
  vec4 a = textureLod(uConcrete, q / 5.0, l);
#ifdef LITE
  const vec4 b = vec4(0.5);
#else
  vec4 b = textureLod(uConcrete, q / 1.3 + 0.37, l + 1.95);
#endif
  vec4 c = textureLod(uConcrete, q / 17.0, max(l - 1.8, 0.0));
  float v = 0.45 + 0.9 * (a.r - 0.45) + 1.1 * (c.r - 0.45) + 0.22 * (b.g - 0.5) - 0.3 * a.b;
  v *= 1.0 - 0.5 * wet * smoothstep(0.35, 0.75, c.a);
  return clamp(v, 0.08, 1.0);
}
float formwork(vec2 q, float fw) {
  float s = max(seam(q.x, 3.0, fw), seam(q.y, 1.5, fw));
  vec2 h = abs(fract(q / vec2(1.5, 0.75)) - 0.5) * vec2(1.5, 0.75);
  float hole = smoothstep(0.035 + fw, 0.02, length(h)) * min(1.0, 0.05 / (fw + 0.02));
  return 1.0 - 0.55 * s - 0.7 * hole;
}

vec2 decal(sampler2D tex, vec2 uv, float metres, float fw) {
  if (any(lessThan(uv, vec2(0.0))) || any(greaterThan(uv, vec2(1.0)))) return vec2(0.0);
  float l = log2(max(fw * float(textureSize(tex, 0).x) / metres, 1.0)) - 0.35;
  return textureLod(tex, uv, l).rg;
}
float heatAt(int a, int b, vec2 uv, out float around) {
  float h = 0.0;
  around = 0.0;
  for (int i = a; i < b; i++) {
    vec2 d = max(abs(uv - uItem[i].xy - uItem[i].zw * 0.5) - uItem[i].zw * 0.5, 0.0);
    h = max(h, uHeat[i] * step(d.x + d.y, 0.0));
    around += uHeat[i] * exp(-dot(d, d) * 260.0);
  }
  return h;
}
float spill(sampler2D tex, vec2 uv, float around) {
  if (around < 0.004) return 0.0;
  around *= smoothstep(-0.05, 0.03, uv.x) * smoothstep(1.05, 0.97, uv.x);
  return around * (textureLod(tex, uv, 5.0).r + textureLod(tex, uv + vec2(0.012, 0.02), 6.0).r + textureLod(tex, uv - vec2(0.012, 0.02), 6.0).r) * 0.33;
}

const float PIER_D = 1.3, PIER_W = 0.45, COURSE = 0.45;
float pierZ(int i, float side) {
  return side > 0.0 ? -20.0 + float(i) * 4.5 + (i > 3 ? 11.0 : 0.0) : i == 0 ? -23.2 : i == 1 ? -4.5 : 9.0;
}
float web(vec2 p) {
  p = mod(p, 2.0 * PI) - 250.0;
  vec2 i = p;
  float c = 1.0;
  for (int k = 1; k < 4; k++) {
    float t = uTime * 0.5 * (1.0 - 3.5 / float(k));
    i = p + vec2(cos(t - i.x) + sin(t + i.y), sin(t - i.y) + cos(t + i.x));
    c += 200.0 / length(p / (vec2(sin(i.x + t), cos(i.y + t)) + 1e-4));
  }
  c = 1.17 - pow(c / 3.0, 1.4);
  c *= c; c *= c;
  return min(c * c * 4.0, 1.4);
}
const int FLOOR = 0, WALL = 1, END = 2, ROOF = 3, SCREEN = 4, PLINTH = 5, RIB = 6;
struct Hit { float t; int id; vec3 n; };

Hit trace(vec3 ro, vec3 rd) {
  vec3 m = max((vec3(-WALL_X, 0.0, Z_FAR) - ro) / rd, (vec3(WALL_X, CEIL, Z_BACK) - ro) / rd);
  Hit h = Hit(0.0, FLOOR, vec3(0.0));
  h.t = min(m.x, min(m.y, m.z));
  if (h.t == m.y) { h.id = rd.y < 0.0 ? FLOOR : ROOF; h.n = vec3(0.0, -sign(rd.y), 0.0); }
  else if (h.t == m.x) { h.id = WALL; h.n = vec3(-sign(rd.x), 0.0, 0.0); }
  else { h.id = END; h.n = vec3(0.0, 0.0, -sign(rd.z)); }

  float far;
  vec3 n;
  float t = slabs(ro, rd, vec3(-uPlinthW, -1.0, uLedgeZ - LEDGE_D), vec3(uPlinthW, uPlinthH, uLedgeZ), far, n);
  if (t > 0.0 && t < h.t) { h.t = t; h.id = PLINTH; h.n = n; }

  if (rd.z < 0.0) {
    vec2 c = ro.xz - vec2(0.0, SCR_Z + SCR_R);
    float A = dot(rd.xz, rd.xz), B = dot(c, rd.xz), C = dot(c, c) - SCR_R * SCR_R, D = B * B - A * C;
    if (D > 0.0) {
      t = (-B + sqrt(D)) / A;
      vec3 p = ro + rd * t;
      if (t > 0.0 && t < h.t && p.z < 0.0 && abs(p.x) < SCR_W * 0.5 && abs(p.y - SCR_Y - SCR_H * 0.5) < SCR_H * 0.5) {
        h.t = t; h.id = SCREEN; h.n = vec3(0.0, 0.0, 1.0);
      }
    }
  }
  if (ro.y + rd.y * h.t > CEIL - 1.3) {
    for (int i = 0; i < 5; i++) {
      float z = -20.0 + float(i) * 4.5 + (i > 3 ? 11.0 : 0.0);
      t = slabs(ro, rd, vec3(-WALL_X, CEIL - 1.3, z - 0.35), vec3(WALL_X, CEIL, z + 0.35), far, n);
      if (t > 0.0 && t < h.t) { h.t = t; h.id = RIB; h.n = n; }
    }
  }
  // x only grows along the ray, so only rays ending close to a wall can meet a pier
  float side = sign(rd.x);
  if (side * (ro.x + rd.x * h.t) > WALL_X - PIER_D) {
    float x = side * (WALL_X - PIER_D * 0.5);
    for (int i = 0; i < 5; i++) {
      vec3 c = vec3(x, CEIL * 0.5, pierZ(i, side)), r = vec3(PIER_D * 0.5, CEIL * 0.5 + 0.1, PIER_W);
      t = slabs(ro, rd, c - r, c + r, far, n);
      if (t > 0.0 && t < h.t) { h.t = t; h.id = RIB; h.n = n; }
    }
  }
  return h;
}

// blur < 0: seen directly, else mirrored in water
vec3 shade(vec3 ro, vec3 rd, Hit h, float t0, float blur) {
  vec3 p = ro + rd * h.t;
  bool mirror = blur >= 0.0;
  float fw = (h.t + t0) * px / max(abs(dot(rd, h.n)), 0.12) + max(blur, 0.0) * h.t * 0.012;

  if (h.id == SCREEN) {
    vec2 uv = vec2(asin(p.x / SCR_R) / asin(SCR_W * 0.5 / SCR_R) * 0.5 + 0.5, (p.y - SCR_Y) / SCR_H);
    float w = (h.t + t0) * px;
    vec2 e = min(uv, 1.0 - uv) * vec2(SCR_W, SCR_H);
    vec3 c = vec3(0.0);
    if (!mirror) {
      c = mix(pow(textureLod(uVideo, uv, 0.0).rgb, vec3(2.2)) * uLamp * eyeState.z, screenAt(uv, 3.0), uCalm);
    } else {
      float spread = blur * (0.012 + 0.0011 * h.t);
      for (int i = -2; i <= 2; i++)
        c += screenAt(vec2(uv.x, uv.y + float(i) * 0.5 * spread), 1.4 + blur * 1.6) * (1.0 - 0.28 * abs(float(i))) / 3.32;
      w += 0.35 * blur;
    }
    return c * smoothstep(0.0, w * 1.5 + 0.02, e.x) * smoothstep(0.0, w * 1.5 + 0.02, e.y);
  }

  vec3 light = h.id < SCREEN ? planeLight(p, h.n) : fromScreen(p + h.n * 0.02, h.n) + fromSky(p, h.n);
  if (h.id == WALL) {
    vec2 q = vec2(p.z * sign(p.x), p.y);
    float tide = smoothstep(0.55, 0.0, p.y + 0.25 * textureLod(uConcrete, vec2(p.z / 7.0, 0.3), 2.0).r);
    float form = formwork(q - vec2(0.0, COURSE), fw);
    float lr = log2(max(fw * 512.0 / 4.1, 1.0)) + 1.6, toScreen = -0.06 * sign(p.x);
    float rake = textureLod(uConcrete, q / 4.1, lr).r - textureLod(uConcrete, (q + vec2(toScreen, 0.0)) / 4.1, lr).r;
    float bump = clamp(1.0 + 5.0 * rake, 0.45, 1.7);
    float alb = 0.42 * concrete(q, fw, 1.0) * form * bump * (1.0 - 0.6 * tide);
    float sun = 1.0;
    for (int i = 0; i < 5; i++) {
      float d = p.z - pierZ(i, sign(p.x)) - PIER_W;
      if (d > 0.0) sun = min(sun, smoothstep(0.25, 1.1, d / (PIER_D * (p.z - SCR_Z) / 16.0)));
    }
    vec3 c = light * mix(0.4, 1.7, sun) * alb;
    c += (screenMean() + SKY * 1.7) * smoothstep(-21.0, -18.0, p.z) * alb * web(vec2(p.z, p.y * 0.6) * 1.1) * exp(-p.y * 0.3) * 0.6;
#ifndef LITE
    if (!mirror) {
      vec3 r = vec3(-rd.x, rd.yz);
      vec2 s = (p.xy + r.xy * (p.z - SCR_Z) / max(-r.z, 0.15) - vec2(-SCR_W * 0.5, SCR_Y)) / vec2(SCR_W, SCR_H);
      float wet = smoothstep(0.38, 0.85, textureLod(uConcrete, q / vec2(9.0, 23.0), log2(max(fw * 57.0, 1.0))).a);
      float in01 = smoothstep(-0.25, 0.2, min(s.x, 1.0 - s.x)) * step(r.z, 0.0);
      c += screenAt(clamp(s, 0.02, 0.98), 5.0) * in01 * wet * sun * 0.11 * bump;
    }
#endif
    vec2 uv = vec2((uWallBox.x - p.z) / uWallBox.z, (uWallBox.y - p.y) / uWallBox.w);
    if (p.x < 0.0 && uv.x > -0.4 && uv.x < 1.4) {
      vec2 ink = decal(uWall, uv, uWallBox.z, fw);
      float around, hot = heatAt(0, 7, uv, around);
      if (mirror) hot = around = 0.0;
      vec3 film = screenAt(vec2(0.1 + 0.8 * uv.x, 0.82 - 0.64 * uv.y), 2.0);
      vec3 avg = screenMean();
      float grit = 0.72 + 0.4 * textureLod(uConcrete, q / 2.0, log2(max(fw * 256.0, 1.0))).r;
      vec3 paint = (light * 0.7 + (0.05 * uLamp + 0.5 * uShow.x) / eyeState.x) * grit;
      vec3 lit = film * 1.7 + (0.95 + 0.35 * luma(avg)) / eyeState.x;
      vec2 off = max(abs(uv - 0.5) - 0.5, 0.0) * uWallBox.zw;
      c /= 1.0 + luma(c) * eyeState.x * 8.0 * uShow.x * exp(-dot(off, off) * 0.7);
      float body = min(ink.r + (mirror ? ink.g * 0.7 : 0.0), 1.0);
      c = mix(c, mix(paint, lit, hot), body);
      c += alb * spill(uWall, uv, around) * (0.16 / eyeState.x + film * 0.5) * (1.0 - body);
    }
    return c;
  }
  if (h.id == PLINTH) {
    vec2 q = abs(h.n.z) > 0.5 ? p.xy : abs(h.n.y) > 0.5 ? p.xz : p.zy;
    vec3 c = light * 0.15 * concrete(q + 3.0, fw, 0.6);
    if (h.n.y > 0.5) {
      vec3 r = reflect(rd, normalize(vec3(0.0, 1.0, 0.0) + 0.05 * (textureLod(uConcrete, q / 1.7, 1.0).rgb - 0.5)));
      vec2 s = (p.xy + r.xy * 20.0 / max(-r.z, 0.2) - vec2(-SCR_W * 0.5, SCR_Y)) / vec2(SCR_W, SCR_H);
      float in01 = smoothstep(-0.1, 0.1, min(min(s.x, 1.0 - s.x), min(s.y, 1.0 - s.y))) * step(r.z, 0.0);
      c += screenAt(clamp(s, 0.0, 1.0), 4.5) * in01 * (0.04 + 0.6 * pow(1.0 - max(dot(-rd, h.n), 0.0), 5.0));
    }
    return c;
  }
  if (h.id == ROOF && p.z > BAY.z && p.z < BAY.w && p.x > BAY.x && p.x < BAY.y) return SKY * 1.3;
  vec2 q = h.id == END || abs(h.n.z) > 0.5 ? p.xy : abs(h.n.x) > 0.5 ? p.zy : p.xz;
  float alb = 0.3 * concrete(q + 9.0, fw, 0.8);
  if (h.id != RIB) return light * alb * formwork(q, fw);
  float e = p.y < CEIL - 1.31 ? abs(p.x) - (WALL_X - PIER_D) : p.y - (CEIL - 1.3);
  float rim = h.n.z > 0.5 ? smoothstep(0.07 + fw, 0.0, e) * min(1.0, 0.09 / (fw + 0.03)) : 0.0;
  return light * alb + screenMean() * (rim * (p.y < CEIL - 1.31 ? 0.22 : 0.4 * alb) + 0.012 * alb);
}

vec3 shadeMark(vec3 ro, vec3 rd, float t, vec3 n) {
  vec3 p = ro + rd * t;
  float h = clamp((p.y - uPlinthH) / (uMarkBox.y + uMarkBox.w - uPlinthH), 0.0, 1.0);
  float front = max(n.z, 0.0), up = max(n.y, 0.0);
  vec3 c = vec3(0.95, 0.97, 1.0) * (1.2 * front * front * (0.82 + 0.18 * h) + 0.16 * up + 0.05) / eyeState.x;
  c += (fromScreen(p, n) * 0.9 + fromSky(p, n) + screenMean() * 0.06) * 0.8;
  vec3 r = reflect(rd, n);
  if (r.z < -0.02) {
    vec2 uv = (p.xy + r.xy * (p.z - SCR_Z) / -r.z - vec2(-SCR_W * 0.5, SCR_Y)) / vec2(SCR_W, SCR_H);
    float in01 = smoothstep(-0.2, 0.15, min(min(uv.x, 1.0 - uv.x), min(uv.y, 1.0 - uv.y)));
    float f = 0.04 + 0.96 * pow(1.0 - clamp(dot(-rd, n), 0.0, 1.0), 5.0);
    c += screenAt(clamp(uv, 0.0, 1.0), 4.5) * in01 * f * 0.6;
  }
  return c;
}

vec2 waterSlope(vec2 p, float fw) {
  vec2 uv = (p - uPool.xy) / uPool.z + 0.5, s = vec2(0.0);
  float inside = smoothstep(0.0, 0.08, min(min(uv.x, 1.0 - uv.x), min(uv.y, 1.0 - uv.y)));
  if (inside > 0.0) {
    s = textureLod(uRipple, uv, 0.0).ba * inside * exp(-fw * 5.0);
  }
  float l = log2(max(fw * 512.0 / 6.0, 1.0));
  vec2 a = textureLod(uConcrete, p / 6.0 + vec2(uTime * 0.012, uTime * 0.02), l + 2.0).rg - 0.5;
  vec2 b = textureLod(uConcrete, p.yx / 4.1 - vec2(uTime * 0.017, 0.0), l + 2.5).rg - 0.5;
  s += (a + b) * 0.022;
  float k = 13.0, f = uBass * exp(-fw * 14.0);
  if (f > 0.002) {
    vec2 r = p + 0.35 * a;
    s += f * 0.055 * vec2(cos(k * r.x) * sin(k * r.y), sin(k * r.x) * cos(k * r.y)) * cos(uTime * 44.0);
    s += f * 0.030 * cos(k * 0.72 * (r.x + r.y)) * cos(uTime * 38.0);
  }
  return s;
}

void adapt() {
  eyeState = vEye;
  L[0] = vL0; L[1] = vL1; L[2] = vL2; L[3] = vL3; L[4] = vL4; L[5] = vL5; L[6] = vL6; L[7] = vL7;
}
#if defined(LIGHT_PASS)
void main() {
  adapt();
  vec2 at = (mod(gl_FragCoord.xy, 64.0) - 0.5) / 63.0;
  int id = int(gl_FragCoord.x) / 64;
  vec3 lo = vec3(-WALL_X, 0.0, Z_FAR), hi = vec3(WALL_X, CEIL, Z_BACK), p, n;
  if (id == 0 || id == 5) { p = mix(lo, hi, vec3(at.x, id == 0 ? 0.0 : 1.0, at.y)); n = vec3(0.0, id == 0 ? 1.0 : -1.0, 0.0); }
  else if (id < 3) { p = mix(lo, hi, vec3(id == 1 ? 0.0 : 1.0, at.y, at.x)); n = vec3(id == 1 ? 1.0 : -1.0, 0.0, 0.0); }
  else { p = mix(lo, hi, vec3(at, id == 3 ? 0.0 : 1.0)); n = vec3(0.0, 0.0, id == 3 ? 1.0 : -1.0); }
  if (id == 0) p.y = -DEPTH;
  o = vec4(fromScreen(p + n * 0.02, n) + fromSky(p, n), 1.0);
}
#elif defined(MIST_PASS)
void main() {
  adapt();
  vec2 c = gl_FragCoord.xy * 4.0;
  vec3 view = normalize(uCam * vec3((c * 2.0 - uRes) / uRes.y * uTan, 1.0));
  // alpha: distance, used by the upsampling
  const int N = MIST_PASS;
  float tEnd = texelFetch(uHdr, min(ivec2(c), ivec2(uRes) - 1), 0).a, dt = tEnd / float(N);
  // 4x4 dither, averaged out by SETTLE
  float dither = dot(mod(floor(gl_FragCoord.xy), 4.0), vec2(0.25, 0.0625));
  vec3 cl = (L[0] + L[1] + L[4] + L[5]) * 0.25, cr = (L[2] + L[3] + L[6] + L[7]) * 0.25;
  vec3 A = vec3(-3.2, 8.5, SCR_Z), B = vec3(3.2, 8.5, SCR_Z), mist = vec3(0.0);
  for (int i = 0; i < N; i++) {
    vec3 p = uPos + view * dt * (float(i) + dither), da = A - p, db = B - p;
    float ra = dot(da, da), rb = dot(db, db);
    float pa = 0.35 + 1.3 * pow(max(dot(view, da) * inversesqrt(ra), 0.0), 6.0);
    float pb = 0.35 + 1.3 * pow(max(dot(view, db) * inversesqrt(rb), 0.0), 6.0);
    float dens = exp(-p.y * 0.09) * (0.55 + 0.9 * textureLod(uConcrete, p.xy * 0.035 + vec2(uTime * 0.004, p.z * 0.05), 3.0).r);
    mist += dens * (cl * pa * open(p, A, 0.02) / (ra + 40.0) + cr * pb * open(p, B, 0.02) / (rb + 40.0));
    vec2 out2 = max(max(BAY.xz * 0.55 - p.xz, p.xz - BAY.yw * 0.55), 0.0);
    mist += dens * SKY * 0.085 * exp(-dot(out2, out2) * 0.5 / (0.25 + (CEIL - p.y) * 0.05)) * (0.35 + 0.65 * p.y / CEIL);
  }
  o = vec4(mist * dt * 0.62, tEnd);
}
#else
void main() {
  adapt();
  px = 2.0 * uTan / uRes.y * uSoft;
  vec3 ro = uPos, rd = normalize(uCam * vec3((gl_FragCoord.xy * 2.0 - uRes) / uRes.y * uTan, 1.0));

  Hit h = trace(ro, rd);
  float tm;
  vec3 mn;
  float cov = traceMark(ro, rd, h.t, 0.0, 0.0, tm, mn);
  float depth = cov > 0.5 ? tm : h.t, t0 = 0.0, blur = -1.0, F = 1.0;
  vec3 bed = vec3(0.0);

  if (h.id == FLOOR && cov < 0.5) {
    vec3 p = ro + rd * h.t;
    float fw = h.t * px / max(-rd.y, 0.02), fx = min(fw, h.t * px * 4.0);
    vec2 s = waterSlope(p.xz, fw);
    vec3 n = normalize(vec3(-s.x, 1.0, -s.y));
    F = 0.94 * (0.02 + 0.98 * pow(1.0 - clamp(dot(-rd, n), 0.0, 1.0), 5.0));

    vec3 down = refract(rd, n, 0.75);
    vec2 q = p.xz + down.xz / max(-down.y, 0.3) * DEPTH;
    vec3 g = vec3(q.x, -DEPTH, q.y);
#ifdef LITE
    float shadow = open(g, vec3(0.0, 9.5, SCR_Z), 0.07);
#else
    float shadow = 0.5 * (open(g, vec3(-1.8, 9.5, SCR_Z), 0.035) + open(g, vec3(1.8, 9.5, SCR_Z), 0.035));
#endif
    float focus = 1.0 + clamp(textureLod(uRipple, (q - uPool.xy) / uPool.z + 0.5, 0.0).r * 14.0, -0.5, 1.2);
    float alb = mix(0.17, 0.25, uShow.y) * concrete(q + 20.0, h.t * px * 1.5, 0.0) * (1.0 - 0.5 * max(seam(q.x, 3.0, fx), seam(q.y, 3.0, fx)));
    vec3 beam = planeLight(g, vec3(0.0, 1.0, 0.0)) - fromSky(g, vec3(0.0, 1.0, 0.0));
    beam *= mix(0.10, 1.0, shadow) * focus;
    float net = 0.0;
    if (uShow.y > 0.0) {
      net = web(q * 1.5) * uShow.y;
      beam *= 1.0 + 2.2 * net;
      vec2 off = max(abs(q - uFloorBox.xy - uFloorBox.zw * 0.5) - uFloorBox.zw * 0.5, 0.0);
      F *= 1.0 - 0.55 * uShow.y * exp(-dot(off, off) * 0.8);
    }
    bed = (beam + fromSky(g, vec3(0.0, 1.0, 0.0))) * alb;
    vec2 uv = (q - uFloorBox.xy) / uFloorBox.zw;
    if (uShow.y > 0.0 && uv.x > -0.3 && uv.x < 1.3 && uv.y > -0.3 && uv.y < 1.3) {
      float ink = decal(uFloor, uv, uFloorBox.z, h.t * px * 1.1).r * uShow.y;
      float around, hot = heatAt(7, 13, uv, around);
      vec3 film = screenAt(vec2(uv.x, 1.0 - uv.y), 3.0);
      vec3 glow = mix(vec3(0.62) * (0.8 + 0.2 * focus), 1.0 + film * eyeState.x * 1.2, hot) / eyeState.x;
      bed = mix(bed, glow, ink) + alb * spill(uFloor, uv, around) * (1.6 / eyeState.x + film * 2.0) * (1.0 - ink);
    }

    ro = p;
    rd = reflect(rd, n);
    rd.y = abs(rd.y) + 0.0015;
    rd = normalize(rd);
    t0 = h.t;
    blur = 0.5 + 1.1 * min(fw, 1.0);
    h = trace(ro, rd);
    cov = traceMark(ro, rd, h.t, t0, 0.025, tm, mn);
  }
  vec3 col = vec3(0.0);
  if (cov < 0.99) col = shade(ro, rd, h, t0, blur);
  if (cov > 0.0) col = mix(col, shadeMark(ro, rd, tm, mn) * (blur < 0.0 ? 1.0 : 0.4), cov);
  if (blur >= 0.0) {
    float x = ro.x + rd.x * max(1.5 - ro.z, 0.0) / min(rd.z, -0.05) * -1.0;
    col += SKY * 0.6 * exp(-x * x * 0.045) * smoothstep(0.0, 0.5, rd.y);
  }
  col = blur < 0.0 ? col : bed * (1.0 - F) + col * F;

  o = vec4(col * exp(-min(depth, 60.0) * 0.004), min(depth, 60.0));
  gl_FragDepth = clamp(depth / 100.0, 0.0, 1.0);
}
#endif`

export const RAIN_VS = `${HEAD}
uniform sampler2D uMeter;
uniform vec3 uPos;
uniform mat3 uCam;
uniform vec2 uRes;
uniform float uTan, uTime;
out vec3 vC;
out float vX;
float hash(float n) { return fract(sin(n * 91.3458) * 47453.5453); }
void main() {
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  vC = vec3(0.0);
  vX = 0.0;
  float id = float(gl_InstanceID);
  float speed = 7.5 + 2.5 * hash(id + 0.7);
  float fall = uTime * speed / CEIL + hash(id + 3.1), run = mod(floor(fall), 97.0);
  vec3 p = vec3(mix(-7.0, 7.0, hash(id * 1.7 + run * 0.13)), CEIL * (1.0 - fract(fall)), mix(-3.5, 6.5, hash(id * 2.3 + run * 0.31)));
  vec3 q = vec3(p.x + 0.012, min(p.y + speed / 45.0, CEIL), p.z);
  vec3 a = (p - uPos) * uCam, b = (q - uPos) * uCam;
  if (a.z < 0.5 || b.z < 0.5) return;
  vec2 sa = a.xy / a.z / uTan, sb = b.xy / b.z / uTan, d = normalize(sb - sa + 1e-6);
  bool top = gl_VertexID > 1;
  float s = (gl_VertexID & 1) == 0 ? -1.0 : 1.0;
  float want = 0.0022 / a.z / uTan, least = 1.3 / uRes.y;
  vec2 at = (top ? sb : sa) + vec2(-d.y, d.x) * s * max(want, least);
  gl_Position = vec4(at.x * uRes.y / uRes.x, at.y, 2.0 * length(p - uPos) / 100.0 - 1.0, 1.0);
  vec3 view = normalize(p - uPos), c = vec3(0.0);
  for (int i = 0; i < 8; i++) {
    vec3 l = patchAt(i) - p;
    float r2 = dot(l, l);
    c += texelFetch(uMeter, ivec2(i, 0), 0).rgb * (0.08 + 1.5 * pow(max(dot(view, l) * inversesqrt(r2), 0.0), 8.0)) * 40.0 / (r2 + 30.0);
  }
  vC = (c * 0.9 + 0.032) * min(want / least, 1.0) * smoothstep(0.5, 2.0, a.z) * (top ? 0.25 : 1.0);
  vX = s;
}`
export const RAIN_FS = `${HEAD}
in vec3 vC;
in float vX;
out vec4 o;
void main() { o = vec4(vC * (1.0 - vX * vX), 0.0); }`

export const SETTLE = `${HEAD}
uniform sampler2D uMist;
out vec4 o;
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy), hi = textureSize(uMist, 0) - 1;
  float d = texelFetch(uMist, p, 0).a;
  vec4 s = vec4(0.0);
  for (int i = 0; i < 16; i++) {
    vec4 m = texelFetch(uMist, clamp(p + ivec2(i & 3, i >> 2) - 2, ivec2(0), hi), 0);
    s += vec4(m.rgb, 1.0) / (0.05 + abs(m.a - d) / (d + 1.0));
  }
  o = vec4(s.rgb / s.a, d);
}`

export const SMALL = `${HEAD}
uniform sampler2D uHdr, uMist;
uniform vec2 uSize;
out vec4 o;
void main() {
  vec2 uv = gl_FragCoord.xy / uSize, e = 1.0 / vec2(textureSize(uHdr, 0));
  vec3 c = texture(uHdr, uv - e).rgb + texture(uHdr, uv + e * vec2(1.0, -1.0)).rgb
         + texture(uHdr, uv + e * vec2(-1.0, 1.0)).rgb + texture(uHdr, uv + e).rgb;
  o = vec4(min(c * 0.25 + texelFetch(uMist, ivec2(gl_FragCoord.xy), 0).rgb, vec3(8.0)), 1.0);
}`

export const VEIL = `${HEAD}
uniform sampler2D uSmall;
uniform vec2 uSize;
out vec4 o;
vec3 soft(vec2 uv, float l) {
  vec2 e = 0.75 * exp2(l) / vec2(textureSize(uSmall, 0));
  return (textureLod(uSmall, uv + e * vec2(1.0, 0.4), l).rgb + textureLod(uSmall, uv + e * vec2(-0.4, 1.0), l).rgb
        + textureLod(uSmall, uv + e * vec2(-1.0, -0.4), l).rgb + textureLod(uSmall, uv + e * vec2(0.4, -1.0), l).rgb) * 0.25;
}
void main() {
  vec2 uv = gl_FragCoord.xy / uSize;
  o = vec4(soft(uv, 1.0) * 0.4 + soft(uv, 2.5) * 0.3 + soft(uv, 4.0) * 0.3, 1.0);
}`

export const GRADE = `${HEAD}
uniform sampler2D uHdr, uMist, uVeil, uMeter;
uniform vec2 uSize;
uniform float uFade, uTime;
out vec4 o;
vec3 mistAt(vec2 uv, float d) {
  vec2 g = uv * vec2(textureSize(uHdr, 0)) * 0.25 - 0.5, f = fract(g);
  ivec2 b = ivec2(floor(g)), hi = textureSize(uMist, 0) - 1;
  vec4 s = vec4(0.0);
  for (int i = 0; i < 4; i++) {
    ivec2 k = ivec2(i & 1, i >> 1);
    vec4 m = texelFetch(uMist, clamp(b + k, ivec2(0), hi), 0);
    vec2 w = mix(1.0 - f, f, vec2(k));
    s += vec4(m.rgb, 1.0) * (w.x * w.y + 0.002) / (0.02 + abs(m.a - d) / (d + 1.0));
  }
  return s.rgb / s.a;
}
vec3 film(vec3 x) {
  x *= 0.72;
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
}
float rnd(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
void main() {
  vec2 uv = gl_FragCoord.xy / uSize, v = (uv - 0.5) * vec2(1.0, 0.8);
  vec4 at = texture(uHdr, uv);
  vec3 c = at.rgb;
  c = mix(c + mistAt(uv, at.a), texture(uVeil, uv).rgb, 0.085);
  c *= texelFetch(uMeter, ivec2(8, 0), 0).x * uFade * (1.0 - 0.75 * dot(v, v));
  c = pow(film(c), vec3(1.0 / 2.2));
  float d = rnd(gl_FragCoord.xy + fract(uTime) * 61.0) + rnd(gl_FragCoord.xy + 17.0 + fract(uTime) * 37.0) - 1.0;
  o = vec4(c + d / 255.0, 1.0);
}`

export const ENLARGE = `${HEAD}
uniform sampler2D uPic;
uniform vec2 uSize;
out vec4 o;
void main() {
  vec2 uv = gl_FragCoord.xy / uSize, e = 1.0 / vec2(textureSize(uPic, 0));
  vec3 c = texture(uPic, uv).rgb;
  vec3 l = texture(uPic, uv - vec2(e.x, 0.0)).rgb, r = texture(uPic, uv + vec2(e.x, 0.0)).rgb;
  vec3 u = texture(uPic, uv + vec2(0.0, e.y)).rgb, d = texture(uPic, uv - vec2(0.0, e.y)).rgb;
  o = vec4(clamp(c + (c * 4.0 - l - r - u - d) * 0.2, min(c, min(min(l, r), min(u, d))), max(c, max(max(l, r), max(u, d)))), 1.0);
}`
