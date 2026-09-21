// GLSL for the scene. Written for WebGL2 / GLSL ES 3.00.
const V = '#version 300 es\n';
const P = 'precision highp float;\nprecision highp int;\n';

/* ---------------- shared chunks ---------------- */

export const CHUNK_FOG = `
uniform vec3  uFogColor;
uniform vec3  uFogColorLow;
uniform float uFogDensity;
uniform float uFogHeightFalloff;
uniform float uFogLayerAmp;
uniform float uTime;

// Height fog with sinusoidal banding: the bands are what read as LAYERED mist
// rather than a uniform haze, and they drift slowly so the air feels alive.
float fogAmount(vec3 worldPos, vec3 camPos) {
  vec3 d = worldPos - camPos;
  float dist = length(d);
  float y0 = camPos.y, y1 = worldPos.y;
  float k = max(uFogHeightFalloff, 1e-4);
  // analytic integral of exp(-k*y) along the view ray
  float dy = y1 - y0;
  float fh;
  if (abs(dy) < 1e-4) {
    fh = exp(-k * y0) * dist;
  } else {
    fh = dist * (exp(-k * y0) - exp(-k * y1)) / (k * dy);
  }
  float layers = 1.0 + uFogLayerAmp * (
      sin(worldPos.y * 0.85 - uTime * 0.045) * 0.5
    + sin(worldPos.y * 1.9 + worldPos.x * 0.11 + uTime * 0.03) * 0.3);
  float f = 1.0 - exp(-uFogDensity * fh * max(layers, 0.15));
  return clamp(f, 0.0, 1.0);
}
vec3 fogColorAt(vec3 worldPos) {
  // cooler and denser low down where the mist pools
  float t = clamp((worldPos.y - 0.5) / 7.0, 0.0, 1.0);
  return mix(uFogColorLow, uFogColor, t);
}`;

export const CHUNK_PBR = `
const float PI = 3.14159265359;

float distributionGGX(float NdotH, float rough) {
  float a = rough * rough;
  float a2 = a * a;
  float d = NdotH * NdotH * (a2 - 1.0) + 1.0;
  return a2 / max(PI * d * d, 1e-7);
}
float geometrySchlick(float NdotV, float rough) {
  float r = rough + 1.0;
  float k = (r * r) / 8.0;
  return NdotV / (NdotV * (1.0 - k) + k);
}
float geometrySmith(float NdotV, float NdotL, float rough) {
  return geometrySchlick(NdotV, rough) * geometrySchlick(NdotL, rough);
}
vec3 fresnelSchlick(float cosT, vec3 F0) {
  return F0 + (1.0 - F0) * pow(clamp(1.0 - cosT, 0.0, 1.0), 5.0);
}

// Cook-Torrance direct lighting for one light.
vec3 directLight(vec3 N, vec3 V2, vec3 L, vec3 radiance, vec3 albedo, float rough, float metal) {
  vec3 H = normalize(V2 + L);
  float NdotL = max(dot(N, L), 0.0);
  if (NdotL <= 0.0) return vec3(0.0);
  float NdotV = max(dot(N, V2), 1e-4);
  float NdotH = max(dot(N, H), 0.0);
  vec3 F0 = mix(vec3(0.04), albedo, metal);
  float D = distributionGGX(NdotH, rough);
  float G = geometrySmith(NdotV, NdotL, rough);
  vec3  F = fresnelSchlick(max(dot(H, V2), 0.0), F0);
  vec3 spec = (D * G * F) / max(4.0 * NdotV * NdotL, 1e-5);
  vec3 kD = (vec3(1.0) - F) * (1.0 - metal);
  return (kD * albedo / PI + spec) * radiance * NdotL;
}`;

export const CHUNK_TRIPLANAR = `
// World-space triplanar projection. Procedural geometry has no usable UV
// layout, and triplanar also hides tiling because we mix two scales.
vec3 blendWeights(vec3 n) {
  vec3 b = pow(abs(n), vec3(5.0));
  return b / max(b.x + b.y + b.z, 1e-5);
}
vec4 triplanar(sampler2D tex, vec3 p, vec3 n, float scale) {
  vec3 b = blendWeights(n);
  return texture(tex, p.zy * scale) * b.x
       + texture(tex, p.xz * scale) * b.y
       + texture(tex, p.xy * scale) * b.z;
}
// Two octaves at incommensurate scales: kills visible repetition.
vec4 triplanar2(sampler2D tex, vec3 p, vec3 n, float scale) {
  return mix(triplanar(tex, p, n, scale), triplanar(tex, p, n, scale * 0.2371), 0.38);
}
// Whiteout blend for tangent-space normals.
vec3 triplanarNormal(sampler2D tex, vec3 p, vec3 n, float scale, float strength) {
  vec3 b = blendWeights(n);
  vec3 nx = texture(tex, p.zy * scale).xyz * 2.0 - 1.0;
  vec3 ny = texture(tex, p.xz * scale).xyz * 2.0 - 1.0;
  vec3 nz = texture(tex, p.xy * scale).xyz * 2.0 - 1.0;
  nx.xy *= strength; ny.xy *= strength; nz.xy *= strength;
  nx = vec3(nx.xy + n.zy, abs(nx.z) * n.x);
  ny = vec3(ny.xy + n.xz, abs(ny.z) * n.y);
  nz = vec3(nz.xy + n.xy, abs(nz.z) * n.z);
  return normalize(nx.zyx * b.x + ny.xzy * b.y + nz.xyz * b.z);
}`;

export const CHUNK_SHADOW = `
uniform highp sampler2DShadow uShadowMap;
uniform mat4  uLightVP;
uniform float uShadowTexel;
uniform float uShadowBias;

float shadowFactor(vec3 worldPos, float NdotL) {
  vec4 lp = uLightVP * vec4(worldPos, 1.0);
  vec3 proj = lp.xyz / lp.w;
  proj = proj * 0.5 + 0.5;
  if (proj.z > 1.0 || proj.x < 0.0 || proj.x > 1.0 || proj.y < 0.0 || proj.y > 1.0) return 1.0;
  // slope-scaled bias: grazing surfaces need more, or they self-shadow in stripes
  float bias = uShadowBias * (1.0 + 2.5 * (1.0 - NdotL));
  float z = proj.z - bias;
  float sum = 0.0;
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      sum += texture(uShadowMap, vec3(proj.xy + vec2(float(x), float(y)) * uShadowTexel, z));
    }
  }
  return sum / 9.0;
}`;

export const CHUNK_LIGHTING = `
uniform vec3  uCamPos;
uniform vec3  uSunDir;         // points FROM the surface TOWARD the light
uniform vec3  uSunColor;
uniform vec3  uSkyColor;
uniform vec3  uGroundColor;
uniform float uAmbientScale;
uniform vec3  uFlamePos;
uniform vec3  uFlameColor;
uniform float uFlameIntensity;
uniform float uFlameRange;
uniform vec3  uFillDir;
uniform vec3  uFillColor;

vec3 shade(vec3 worldPos, vec3 N, vec3 albedo, float rough, float metal, float ao) {
  vec3 V2 = normalize(uCamPos - worldPos);
  vec3 col = vec3(0.0);

  // key: the cold shaft down the passage
  float NdotL = max(dot(N, uSunDir), 0.0);
  float sh = shadowFactor(worldPos, NdotL);
  col += directLight(N, V2, uSunDir, uSunColor * sh, albedo, rough, metal);

  // cold bounce fill from the opposite side, unshadowed and weak
  col += directLight(N, V2, normalize(uFillDir), uFillColor, albedo, rough, metal) * 0.55;

  // the flame: a warm point light with inverse-square falloff and a soft cutoff
  vec3 toF = uFlamePos - worldPos;
  float dF = length(toF);
  if (dF < uFlameRange) {
    vec3 L = toF / max(dF, 1e-4);
    float atten = 1.0 / (1.0 + 0.9 * dF + 1.35 * dF * dF);
    float window = clamp(1.0 - pow(dF / uFlameRange, 4.0), 0.0, 1.0);
    vec3 radiance = uFlameColor * uFlameIntensity * atten * window;
    col += directLight(N, V2, L, radiance, albedo, rough, metal);
  }

  // hemisphere ambient, modulated by baked cavity occlusion
  vec3 amb = mix(uGroundColor, uSkyColor, N.y * 0.5 + 0.5) * uAmbientScale;
  col += amb * albedo * ao;
  return col;
}`;

/* ---------------- static geometry ---------------- */

export const STATIC_VS = V + P + `
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aNrm;
layout(location=2) in vec2 aUV;
layout(location=3) in float aAO;

uniform mat4 uModel;
uniform mat3 uNormalMat;
uniform mat4 uViewProj;

out vec3 vWorld;
out vec3 vNormal;
out vec2 vUV;
out float vAO;

void main() {
  vec4 wp = uModel * vec4(aPos, 1.0);
  vWorld = wp.xyz;
  vNormal = normalize(uNormalMat * aNrm);
  vUV = aUV;
  vAO = aAO;
  gl_Position = uViewProj * wp;
}`;

export const SKINNED_VS = V + P + `
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aNrm;
layout(location=2) in vec2 aUV;
layout(location=3) in float aAO;
layout(location=4) in vec4 aBone;
layout(location=5) in vec4 aWeight;

uniform mat4 uModel;
uniform mat4 uViewProj;
uniform mat4 uBones[32];

out vec3 vWorld;
out vec3 vNormal;
out vec2 vUV;
out float vAO;

void main() {
  mat4 skin =
      uBones[int(aBone.x)] * aWeight.x
    + uBones[int(aBone.y)] * aWeight.y
    + uBones[int(aBone.z)] * aWeight.z
    + uBones[int(aBone.w)] * aWeight.w;
  vec4 lp = skin * vec4(aPos, 1.0);
  vec3 ln = mat3(skin) * aNrm;
  vec4 wp = uModel * lp;
  vWorld = wp.xyz;
  vNormal = normalize(mat3(uModel) * ln);
  vUV = aUV;
  vAO = aAO;
  gl_Position = uViewProj * wp;
}`;

export const SURFACE_FS = V + P + CHUNK_PBR + CHUNK_TRIPLANAR + CHUNK_SHADOW + CHUNK_LIGHTING + CHUNK_FOG + `
in vec3 vWorld;
in vec3 vNormal;
in vec2 vUV;
in float vAO;

uniform sampler2D uAlbedo;
uniform sampler2D uNormalTex;
uniform float uTexScale;
uniform float uNormalStrength;
uniform vec3  uTint;
uniform float uMetal;
uniform float uRoughMul;
uniform float uUseTriplanar;    // 1 = world triplanar, 0 = mesh UVs
uniform float uWetness;

out vec4 fragColor;

void main() {
  vec3 N = normalize(vNormal);
  vec4 alb;
  vec3 n;
  if (uUseTriplanar > 0.5) {
    alb = triplanar2(uAlbedo, vWorld, N, uTexScale);
    n = triplanarNormal(uNormalTex, vWorld, N, uTexScale, uNormalStrength);
  } else {
    alb = texture(uAlbedo, vUV * uTexScale);
    vec3 t = texture(uNormalTex, vUV * uTexScale).xyz * 2.0 - 1.0;
    // build a tangent frame from screen-space derivatives
    vec3 dp1 = dFdx(vWorld), dp2 = dFdy(vWorld);
    vec2 du1 = dFdx(vUV * uTexScale), du2 = dFdy(vUV * uTexScale);
    vec3 T = normalize(dp1 * du2.y - dp2 * du1.y);
    vec3 B = normalize(cross(N, T));
    t.xy *= uNormalStrength;
    n = normalize(mat3(T, B, N) * normalize(t));
  }

  vec3 albedo = alb.rgb * uTint;
  float rough = clamp(alb.a * uRoughMul, 0.04, 1.0);

  // Weathering: upward faces catch dust and read lighter; sheltered undersides
  // stay dark. This is what stops every surface reading as one uniform tone.
  float up = clamp(n.y, 0.0, 1.0);
  albedo = mix(albedo, albedo * vec3(1.12, 1.12, 1.06), up * 0.22);
  // damp lower stone: darker and glossier
  float low = clamp(1.0 - (vWorld.y - 0.1) / 2.2, 0.0, 1.0) * uWetness;
  albedo *= mix(1.0, 0.62, low);
  rough = mix(rough, 0.22, low * 0.75);

  vec3 col = shade(vWorld, n, albedo, rough, uMetal, vAO);

  float f = fogAmount(vWorld, uCamPos);
  col = mix(col, fogColorAt(vWorld), f);
  fragColor = vec4(col, 1.0);
}`;

/* ---------------- shadow pass ---------------- */

export const SHADOW_VS = V + P + `
layout(location=0) in vec3 aPos;
uniform mat4 uModel;
uniform mat4 uLightVP;
void main() { gl_Position = uLightVP * uModel * vec4(aPos, 1.0); }`;

export const SHADOW_SKINNED_VS = V + P + `
layout(location=0) in vec3 aPos;
layout(location=4) in vec4 aBone;
layout(location=5) in vec4 aWeight;
uniform mat4 uModel;
uniform mat4 uLightVP;
uniform mat4 uBones[32];
void main() {
  mat4 skin =
      uBones[int(aBone.x)] * aWeight.x
    + uBones[int(aBone.y)] * aWeight.y
    + uBones[int(aBone.z)] * aWeight.z
    + uBones[int(aBone.w)] * aWeight.w;
  gl_Position = uLightVP * uModel * skin * vec4(aPos, 1.0);
}`;

export const SHADOW_FS = V + P + `
void main() { }`;

/* ---------------- particles ---------------- */

export const PARTICLE_VS = V + P + `
layout(location=0) in vec3 aPos;      // world position
layout(location=1) in vec4 aData;     // size, alpha, temperature, rotation
layout(location=2) in vec2 aCorner;   // billboard corner (-1..1)

uniform mat4 uViewProj;
uniform vec3 uCamRight;
uniform vec3 uCamUp;

out vec2 vUV;
out float vAlpha;
out float vTemp;

void main() {
  float s = aData.x;
  float rot = aData.w;
  float c = cos(rot), sn = sin(rot);
  vec2 corner = vec2(aCorner.x * c - aCorner.y * sn, aCorner.x * sn + aCorner.y * c);
  vec3 world = aPos + (uCamRight * corner.x + uCamUp * corner.y) * s;
  vUV = aCorner * 0.5 + 0.5;
  vAlpha = aData.y;
  vTemp = aData.z;
  gl_Position = uViewProj * vec4(world, 1.0);
}`;

export const PARTICLE_FS = V + P + `
in vec2 vUV;
in float vAlpha;
in float vTemp;
uniform sampler2D uSprite;
uniform vec3 uColdColor;
uniform vec3 uHotColor;
uniform float uEmissive;
out vec4 fragColor;
void main() {
  float a = texture(uSprite, vUV).a * vAlpha;
  if (a < 0.003) discard;
  // temperature drives the ember gradient from white-hot to dull red
  vec3 col = mix(uColdColor, uHotColor, clamp(vTemp, 0.0, 1.0));
  fragColor = vec4(col * uEmissive * a, a);
}`;

/* ---------------- post processing ---------------- */

const FS_QUAD_VS = V + P + `
layout(location=0) in vec2 aPos;
out vec2 vUV;
void main() { vUV = aPos * 0.5 + 0.5; gl_Position = vec4(aPos, 0.0, 1.0); }`;
export const POST_VS = FS_QUAD_VS;

export const BRIGHT_FS = V + P + `
in vec2 vUV;
uniform sampler2D uTex;
uniform float uThreshold;
uniform float uSoftKnee;
out vec4 fragColor;
void main() {
  vec3 c = texture(uTex, vUV).rgb;
  float b = max(c.r, max(c.g, c.b));
  // soft-knee threshold so bloom ramps in instead of popping
  float knee = uThreshold * uSoftKnee + 1e-5;
  float soft = clamp(b - uThreshold + knee, 0.0, 2.0 * knee);
  soft = soft * soft / (4.0 * knee);
  float contrib = max(soft, b - uThreshold) / max(b, 1e-5);
  fragColor = vec4(c * contrib, 1.0);
}`;

export const BLUR_FS = V + P + `
in vec2 vUV;
uniform sampler2D uTex;
uniform vec2 uDir;          // texel-sized step
out vec4 fragColor;
void main() {
  // 9-tap gaussian
  float w[5];
  w[0]=0.2270270270; w[1]=0.1945945946; w[2]=0.1216216216; w[3]=0.0540540541; w[4]=0.0162162162;
  vec3 c = texture(uTex, vUV).rgb * w[0];
  for (int i = 1; i < 5; i++) {
    vec2 o = uDir * float(i);
    c += texture(uTex, vUV + o).rgb * w[i];
    c += texture(uTex, vUV - o).rgb * w[i];
  }
  fragColor = vec4(c, 1.0);
}`;

export const COMPOSITE_FS = V + P + `
in vec2 vUV;
uniform sampler2D uScene;
uniform sampler2D uBloom;
uniform sampler2D uNoise;
uniform float uBloomStrength;
uniform float uExposure;
uniform float uVignette;
uniform float uGrain;
uniform float uTime;
uniform float uSaturation;
uniform vec2  uResolution;
out vec4 fragColor;

// ACES filmic approximation — keeps the flame's highlight from clipping to
// white while preserving shadow separation in the stone.
vec3 aces(vec3 x) {
  const float a = 2.51, b = 0.03, c = 2.43, d = 0.59, e = 0.14;
  return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
}

void main() {
  vec3 col = texture(uScene, vUV).rgb;
  col += texture(uBloom, vUV).rgb * uBloomStrength;
  col *= uExposure;
  col = aces(col);

  // gentle saturation control, kept restrained so colours never go garish
  float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
  col = mix(vec3(l), col, uSaturation);

  // vignette
  vec2 q = vUV - 0.5;
  float v = 1.0 - dot(q, q) * uVignette;
  col *= clamp(v, 0.0, 1.0);

  // film grain + dither, breaks up banding in the fog gradients
  vec3 n = texture(uNoise, vUV * uResolution / 64.0 + vec2(uTime * 0.71, uTime * 0.53)).rgb;
  col += (n - 0.5) * uGrain;

  fragColor = vec4(col, 1.0);
}`;

/* ---------------- background / sky seen through the window ---------------- */

export const SKY_FS = V + P + `
in vec2 vUV;
uniform vec3 uTop;
uniform vec3 uBottom;
uniform float uTime;
out vec4 fragColor;
void main() {
  float t = pow(clamp(vUV.y, 0.0, 1.0), 1.4);
  fragColor = vec4(mix(uBottom, uTop, t), 1.0);
}`;
