// 纸艺顶点共用变形片段：浮雕高度 + 中缝微凹 + 底边铰链立起 + 柱面翻页弯曲。
const paperDeformChunk = /* glsl */ `
const float HALF_W = 1.05;
const float HALF_H = 0.70;

vec3 deformPoint(vec2 lp, vec2 suv) {
  vec2 cuv = clamp(suv, 0.0, 1.0);
  float edge = smoothstep(0.0, 0.12, min(min(cuv.x, 1.0 - cuv.x), min(cuv.y, 1.0 - cuv.y)));
  float h = texture2D(relief, cuv).r * hasRelief * edge;
  float xNorm = clamp(lp.x / HALF_W, -1.0, 1.0);
  float isBg = 1.0 - step(0.2, depth);
  // 翻页时旧页弹出层先向纸面自然收拢，避免分层游离或穿模。
  float turnTuck = 1.0 - smoothstep(0.0, 0.35, turn);
  float popWeight = spreadPop * mix(1.0, 0.15 + 0.85 * turnTuck, step(0.001, turn));

  // 透视补偿缩放：让前/中景在 +z 弹出后仍优雅落于精装书页框内，不溢出书边。
  float cardScale = mix(1.0, 1.0 - 0.088 * depth, popWeight);
  vec2 sp = lp * cardScale;
  // 底部略微下沉贴合页面下缘，使前景纸艺如真实立体折纸立于书页之上。
  sp.y -= (1.0 - cardScale) * HALF_H * 0.42;

  // 底层纸页顺着精装书脊轻微下凹，左右页微拱，模拟真实摊开书页。
  float crease = -0.016 * exp(-48.0 * xNorm * xNorm) * isBg;
  float arch = 0.008 * sin(abs(xNorm) * PI) * isBg;
  float zBase = 0.082 + 0.255 * depth * popWeight;
  vec3 p = vec3(sp.x, sp.y, zBase + crease + arch + 0.064 * h * popWeight);

  // 前景纸片绕底边铰链（y = hingeY）从平躺沿 +z 立起至竖直展示面。
  float hingeY = -HALF_H * cardScale - (1.0 - cardScale) * HALF_H * 0.42;
  float angle = lift * PI_HALF;
  float dy = p.y - hingeY;
  p.z += dy * cos(angle);
  p.y = hingeY + dy * sin(angle);

  // 翻页柱面 + 正弦波浪卷曲，限制角度在 [0, PI] 避免穿透书底。
  float u = 0.5 + 0.5 * direction * (p.x / HALF_W);
  float wave = sin(turn * PI);
  float yNorm = clamp(p.y / HALF_H, -1.0, 1.0);
  float theta = clamp(
    turn * PI + wave * (0.34 * u - 0.18 * yNorm + 0.08 * yNorm * yNorm),
    0.0,
    PI
  );
  float radius = 2.0 * HALF_W * u;
  p.x = direction * (-HALF_W + radius * cos(theta));
  p.z += 0.48 * radius * sin(theta);
  p.y *= 1.0 + 0.045 * wave * u;
  p.y += 0.032 * wave * u;
  return p;
}
`;

export const paperVertex = /* glsl */ `
#include <common>
#include <shadowmap_pars_vertex>

uniform sampler2D relief;
uniform float depth, hasRelief, lift, turn, direction, spreadPop;
varying vec2 st;
varying vec3 vWorldNormal;
varying vec3 vWorldPos;
varying float vTurnShade;

${paperDeformChunk}

void main() {
  st = uv;
  vec2 lp = position.xy;
  vec3 p = deformPoint(lp, uv);

  // 对变形曲面做有限差分求偏导，叉积得到含浮雕/铰链/翻页曲率的实时法线。
  float du = 0.026;
  float dv = 0.029;
  float sU = uv.x > 0.98 ? -1.0 : 1.0;
  float sV = uv.y > 0.98 ? -1.0 : 1.0;
  vec2 uvStep = vec2(du / (2.0 * HALF_W), dv / (2.0 * HALF_H));
  vec3 pU = deformPoint(lp + vec2(du * sU, 0.0), uv + vec2(uvStep.x * sU, 0.0));
  vec3 pV = deformPoint(lp + vec2(0.0, dv * sV), uv + vec2(0.0, uvStep.y * sV));
  vec3 rawNormal = cross((pU - p) * sU, (pV - p) * sV);
  vec3 objectNormal = length(rawNormal) > 1e-5 ? normalize(rawNormal) : vec3(0.0, 0.0, 1.0);

  vec3 transformedNormal = normalize(normalMatrix * objectNormal);
  vec4 worldPosition = modelMatrix * vec4(p, 1.0);
  #include <shadowmap_vertex>

  vWorldPos = worldPosition.xyz;
  vWorldNormal = normalize(mat3(modelMatrix) * objectNormal);

  float uTurn = 0.5 + 0.5 * direction * (lp.x / HALF_W);
  float waveTurn = sin(turn * PI);
  vTurnShade = 1.0 - waveTurn * (0.14 + 0.16 * sin(5.0 * uTurn - 4.0 * turn))
               + waveTurn * 0.22 * smoothstep(0.82, 1.0, uTurn);

  gl_Position = projectionMatrix * viewMatrix * worldPosition;
}
`;

export const paperFragment = /* glsl */ `
#include <common>
#include <packing>
#include <lights_pars_begin>
#include <shadowmap_pars_fragment>

uniform sampler2D artwork;
uniform float ready, base, clockTime, shadow, turn, direction, lift, depth;
uniform vec3 paper;
uniform vec2 va, crop;
varying vec2 st;
varying vec3 vWorldNormal;
varying vec3 vWorldPos;
varying float vTurnShade;

void main() {
  vec2 coord = 0.5 + (st - 0.5) * crop;
  vec4 ink = texture2D(artwork, coord) * ready;
  if (base > 0.5) ink = vec4(mix(paper, ink.rgb, ink.a), 1.0);

  float turnFade = 1.0 - smoothstep(0.74, 0.99, turn);
  float liftFade = mix(1.0, smoothstep(0.0, 0.14, lift), step(0.8, depth));
  float alpha = ink.a * turnFade * liftFade;
  if (alpha < 0.01) discard;

  float v = va.x;
  float a = va.y;
  vec2 q = st - 0.5;

  // 翻页背面呈温润棉纸色，并参与法线翻转后的 Blinn-Phong 光照。
  vec3 albedo = gl_FrontFacing ? ink.rgb : mix(ink.rgb, vec3(0.95, 0.90, 0.80), 0.80);
  vec3 N = normalize(vWorldNormal);
  if (!gl_FrontFacing) N = -N;

  vec3 L = normalize(vec3(0.30, 0.42, 0.86));
  #if NUM_DIR_LIGHTS > 0
    L = inverseTransformDirection(directionalLights[0].direction, viewMatrix);
  #endif
  vec3 V = normalize(cameraPosition - vWorldPos);
  vec3 H = normalize(L + V);

  // 采样硬件 PCF 阴影，保持水彩纸艺投影温润通透。
  float shadowVis = 1.0;
  #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
    if (receiveShadow) {
      shadowVis = getShadow(
        directionalShadowMap[0],
        directionalLightShadows[0].shadowMapSize,
        directionalLightShadows[0].shadowIntensity,
        directionalLightShadows[0].shadowBias,
        directionalLightShadows[0].shadowRadius,
        vDirectionalShadowCoord[0]
      );
    }
  #endif
  float shadowFactor = 1.0 - shadowVis;

  // Blinn-Phong 光照：柔和半球环境光 + 兰伯特漫反射 + 纸面微粗糙高光 + 轻轮廓光。
  float hemi = 0.5 * N.y + 0.5;
  vec3 ambient = mix(
    mix(vec3(0.47, 0.50, 0.55), vec3(0.56, 0.52, 0.46), v),
    mix(vec3(0.57, 0.62, 0.68), vec3(0.67, 0.64, 0.58), v),
    hemi
  );
  vec3 lightCol = mix(vec3(0.88, 0.95, 1.06), vec3(1.12, 0.99, 0.84), v);
  float diff = max(dot(N, L), 0.0);
  vec3 shadowTint = mix(vec3(0.74, 0.78, 0.86), vec3(0.84, 0.76, 0.72), v);
  vec3 diffuse = lightCol * diff * 0.56 * mix(vec3(1.0), shadowTint * 0.28, shadowFactor);
  float spec = pow(max(dot(N, H), 0.0), 28.0);
  vec3 specular = lightCol * spec * (0.12 + 0.04 * v) * mix(1.0, 0.20, shadowFactor);
  float rim = pow(1.0 - max(dot(N, V), 0.0), 3.0) * 0.07;
  vec3 rimLight = lightCol * rim;

  // 情绪色温混合与光照合成。
  vec3 moodTint = mix(vec3(0.78, 0.89, 1.04), vec3(1.05, 0.95, 0.83), v);
  vec3 color = albedo * moodTint * (ambient + diffuse) + specular + rimLight;

  // 情绪柔光晕与呼吸脉动。
  vec2 lightSpot = q - vec2(0.19 + 0.05 * sin(clockTime * 0.43), 0.23);
  float glow = exp(-6.0 * dot(lightSpot, lightSpot)) * (0.06 + 0.32 * v) *
               (1.0 + 0.14 * sin(clockTime * (0.7 + 2.0 * a)));
  color += glow * mix(vec3(0.54, 0.77, 1.0), vec3(1.0, 0.77, 0.39), v);

  // 低效价水雾与柔和暗角。
  float mist = 0.09 + 0.06 * sin(10.0 * st.y + 2.0 * sin(4.0 * st.x + clockTime * 0.26));
  color = mix(color, vec3(0.67, 0.78, 0.85), (1.0 - v) * mist);
  color *= 1.0 - (0.10 + 0.36 * (1.0 - v) + 0.15 * a) * smoothstep(0.08, 0.58, dot(q, q));

  // 中缝折痕环境遮蔽与翻页书脊阴影。
  float gutter = exp(-120.0 * (st.x - 0.5) * (st.x - 0.5));
  color *= 1.0 - 0.13 * base * gutter;
  float spine = 0.5 + direction * (st.x - 0.5);
  color *= 1.0 - 0.12 * exp(-45.0 * spine) * sin(turn * PI);

  gl_FragColor = vec4(color * vTurnShade * (1.0 - shadow), alpha);
  #include <colorspace_fragment>
}
`;

// 透明剪影深度着色器：与 paperVertex 完全同步的 3D 变形，供 DirectionalLight 阴影贴图使用。
export const paperDepthVertex = /* glsl */ `
#include <common>

uniform sampler2D relief;
uniform float depth, hasRelief, lift, turn, direction, spreadPop;
varying vec2 st;
varying vec2 vHighPrecisionZW;

${paperDeformChunk}

void main() {
  st = uv;
  vec3 p = deformPoint(position.xy, uv);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  vHighPrecisionZW = gl_Position.zw;
}
`;

export const paperDepthFragment = /* glsl */ `
#include <common>
#include <packing>

uniform sampler2D artwork;
uniform float ready, base, turn, lift, depth;
uniform vec2 crop;
varying vec2 st;
varying vec2 vHighPrecisionZW;

void main() {
  vec2 coord = 0.5 + (st - 0.5) * crop;
  vec4 ink = texture2D(artwork, coord) * ready;
  float alpha = base > 0.5 ? 1.0 : ink.a;
  float turnFade = 1.0 - smoothstep(0.74, 0.99, turn);
  float liftFade = mix(1.0, smoothstep(0.0, 0.14, lift), step(0.8, depth));
  if (alpha * turnFade * liftFade < 0.25) discard;

  float fragCoordZ = 0.5 * vHighPrecisionZW.x / vHighPrecisionZW.y + 0.5;
  gl_FragColor = packDepthToRGBA(fragCoordZ);
}
`;

// 3D 空间体积粒子：在立体书前方三维体积内漂浮，随透视深度自然近大远小。
export const particleVertex = /* glsl */ `
attribute float aSeed;
uniform vec2 va;
uniform float clockTime, travel, scale;
varying float seed;
varying float vFade;

void main() {
  seed = aSeed;
  float ny = fract(position.y - travel * (0.42 + 0.58 * seed));
  float nx = fract(position.x + 0.045 * sin(clockTime * 0.65 + seed * 55.0) + 0.09 * ny);
  float nz = fract(position.z + 0.03 * cos(clockTime * 0.48 + seed * 37.0));
  vec3 worldPos = vec3(
    mix(-1.25, 1.25, nx),
    mix(-0.85, 0.85, ny),
    mix(0.16, 0.92, nz)
  );
  vec4 mvPosition = modelViewMatrix * vec4(worldPos, 1.0);
  gl_Position = projectionMatrix * mvPosition;

  float persp = 3.8 / max(1.0, -mvPosition.z);
  gl_PointSize = clamp(
    scale * (0.55 + seed) * mix(9.0 + va.y * 14.0, 18.0, va.x) * persp,
    2.0,
    64.0
  );

  float edgeX = smoothstep(0.0, 0.08, nx) * smoothstep(1.0, 0.92, nx);
  float edgeY = smoothstep(0.0, 0.08, ny) * smoothstep(1.0, 0.92, ny);
  vFade = edgeX * edgeY * mix(0.72, 1.0, nz);
}
`;

export const particleFragment = /* glsl */ `
uniform vec2 va;
uniform float clockTime;
varying float seed;
varying float vFade;

void main() {
  vec2 q = gl_PointCoord - 0.5;
  float rain = 1.0 - smoothstep(0.22, 0.5, length(vec2((q.x + 0.10 * q.y) * 10.0, q.y)));
  float t = seed * 33.0 + clockTime;
  vec2 p = mat2(cos(t), sin(t), -sin(t), cos(t)) * q;
  float petal = 1.0 - smoothstep(0.36, 0.49, length(vec2(p.x, 2.3 * p.y + 0.35 * abs(p.x))));
  float warm = seed > 0.55 ? petal : exp(-14.0 * dot(q, q));
  float alpha = mix(rain, warm, smoothstep(0.25, 0.75, va.x)) * (0.27 + 0.53 * va.y) * vFade;
  if (alpha < 0.005) discard;
  gl_FragColor = vec4(mix(vec3(0.76, 0.90, 1.0), vec3(1.0, 0.78, 0.45), va.x), alpha);
}
`;
