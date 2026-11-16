// =========================================================================
//  shaders.js — GLSL for the Ruby journey (2.5D: textured planes, a
//  procedural rock layer, dust, and the stone's transformations).
//  All colour maths is linear; OutputPass does the sRGB encode.
// =========================================================================

export const NOISE = /* glsl */`
  float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p){
    vec2 i = floor(p), f = fract(p);
    float a = hash(i), b = hash(i + vec2(1.0, 0.0)), c = hash(i + vec2(0.0, 1.0)), d = hash(i + vec2(1.0, 1.0));
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(a, b, u.x) + (c - a) * u.y * (1.0 - u.x) + (d - b) * u.x * u.y;
  }
  float fbm(vec2 p){ float v = 0.0, a = 0.5; for (int i = 0; i < 5; i++){ v += a * noise(p); p = p * 2.03 + 17.1; a *= 0.5; } return v; }
`;

const VERT = /* glsl */`
  varying vec2 vUv;
  void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
`;

// ------------------------------------------------------------- liquid
// The Cartier cross-dissolve front, shared by every layer that belongs to a
// place (plates and the stones resting in it), so they dissolve together.
// Returns the incoming mask m (0 = outgoing, 1 = incoming); also the lit
// seam and the flow displacement at this pixel.
export const LIQUID = /* glsl */`
  float liquidFront(vec2 fragCoord, vec2 res, float p, float dir, float soft, float distortion, float time, out float edge, out vec2 disp){
    vec2 sc = fragCoord / res;
    vec2 q = vec2(sc.x * res.x / res.y, sc.y);
    float warp = fbm(q * 1.8 + vec2(0.0, time * 0.04));
    float field = fbm(q * 1.4 + warp * 1.6 - vec2(0.0, time * 0.02));
    float along = dir > 0.0 ? 1.0 - sc.y : sc.y;          // rises from below going down, pours from above going up
    float g = along * 0.55 + field * 0.45;
    float w = soft > 0.0 ? soft : 0.06 + 0.10 * distortion;
    float t = mix(1.0 + w, -w, p);
    float mid = sin(p * 3.14159);
    edge = pow(1.0 - smoothstep(0.0, w * 1.1, abs(g - t)), 2.0) * step(0.001, mid);
    vec2 flow = vec2(cos(warp * 6.2831), sin(warp * 6.2831));
    disp = flow * distortion * 0.05 * (edge + mid * 0.35);
    return smoothstep(t - w, t + w, g);
  }
`;

// ------------------------------------------------------------- plate
// An environment photograph laid over the Figma frame gradient at the
// storyboard's opacity. How one place becomes the next:
//
//   liquid   (surface ↔ underground) the Cartier cross-dissolve: the next
//            world rises through this one on a domain-warped front with a
//            luminous seam, a chromatic shimmer and a dreamy veil of light,
//            while the camera sinks (push / settle, drift) — scrubbed by scroll
//   morph    (underground: one cave, evolving) the same front, broad and soft,
//            in place — no travel, a faint seam (uLiqSoft, uLiqDisp, uSeamGain)
//   reveal   one plate polishes outward from a point (the refined floor)
//   red      the story's colour, rising as the ruby is revealed (uRed)
export const plateShader = {
  vertexShader: VERT,
  fragmentShader: /* glsl */`
    precision highp float;
    uniform sampler2D map;
    uniform vec2 uUvScale;          // cover crop of the image inside the plate box
    uniform float uOp, uReveal, uHeat, uTime, uAlpha, uVeil;
    uniform float uLiq, uLiqRole, uLiqDir, uDistortion, uLiqSoft, uLiqDisp, uSeamGain, uRed;
    uniform vec3 uGradMid, uTint, uSeam;
    uniform vec2 uRes, uRevealC;    // px
    uniform float uBlur;            // 0..1: the hero softened behind the birthstone months
    uniform vec2 uPar;              // depth parallax (uv): pointer / drift / scroll inertia
    uniform float uDolly;           // the scroll-driven push-in
    uniform vec3 uLight;            // the guest's light: screen xy (0..1), strength
    varying vec2 vUv;
    ${NOISE}
    ${LIQUID}
    void main(){
      vec2 uv = 0.5 + (vUv - 0.5) * uUvScale;
      // ---- depth: a 2.5D parallax — the floor (low in the frame) is near and
      // moves most, the far wall least — and a slow push-in with the scroll.
      // (Journey._warp mirrors this for things resting on a plate.)
      float near = smoothstep(0.62, 0.0, vUv.y);
      uv = 0.5 + (uv - 0.5) / (1.0 + uDolly * (0.6 + 0.4 * near));
      uv += uPar * (0.3 + 0.7 * near) * uUvScale;

      // ---- liquid front (screen space, so every layer of a place agrees on it)
      float m = 1.0, edge = 0.0; vec2 disp = vec2(0.0), ca = vec2(0.0);
      if (uLiqRole > 0.5) {
        m = liquidFront(gl_FragCoord.xy, uRes, uLiq, uLiqDir, uLiqSoft, uDistortion, uTime, edge, disp);
        disp *= uLiqDisp;
        uv += uLiqRole > 1.5 ? disp * (1.0 - m) : -disp * m;
        // a chromatic shimmer where the two worlds meet
        vec2 sc = gl_FragCoord.xy / uRes - 0.5;
        ca = normalize(sc + 1e-4) * 0.0035 * uLiqDisp * (edge + sin(uLiq * 3.14159) * 0.25);
      }

      // heat shimmer, strongest low in the frame where the ground is hot
      float hs = uHeat * 0.0035 * smoothstep(0.75, 0.0, vUv.y);
      uv += vec2(sin(vUv.y * 90.0 + uTime * 2.3) + sin(vUv.y * 37.0 - uTime * 1.7), cos(vUv.x * 60.0 + uTime * 1.9)) * hs;
      vec2 c0 = clamp(uv, 0.001, 0.999);
      vec3 tex = vec3(texture2D(map, clamp(uv + ca, 0.001, 0.999)).r, texture2D(map, c0).g, texture2D(map, clamp(uv - ca, 0.001, 0.999)).b);
      if (uBlur > 0.001) {
        // a ring of mip-biased taps (the hero plate has mips): cheap, smooth, wide
        vec3 acc = texture2D(map, c0, uBlur * 3.6).rgb;
        for (int i = 0; i < 10; i++) {
          float fi = float(i), r = sqrt((fi + 0.5) / 10.0) * 0.008 * uBlur;
          float an = fi * 2.39996;
          acc += texture2D(map, clamp(c0 + vec2(cos(an), sin(an) * uRes.x / uRes.y) * r, 0.001, 0.999), uBlur * 3.6).rgb;
        }
        tex = mix(tex, acc / 11.0, smoothstep(0.0, 0.25, uBlur)) * (1.0 - 0.18 * uBlur);   // …and a touch darker, so the stones lead
      }
      // Figma frame background: #020000 → mid (52.6%) → #030000
      float y = 1.0 - vUv.y;
      vec3 g0 = vec3(0.0006, 0.0, 0.0), g2 = vec3(0.0009, 0.0, 0.0);
      vec3 grad = y < 0.526 ? mix(g0, uGradMid, y / 0.526) : mix(uGradMid, g2, (y - 0.526) / 0.474);
      // Figma composites layer opacity in sRGB: blend there so a 50 % plate
      // reads as dark as it does in the file (a linear blend looks milky)
      vec3 col = pow(mix(pow(grad, vec3(1.0 / 2.2)), pow(tex, vec3(1.0 / 2.2)), uOp), vec3(2.2)) * uTint;

      // ---- the light lives: bright passages (rays, glints) swell and ebb slowly…
      float lum0 = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col *= 1.0 + 0.09 * sin(uTime * 0.55 + vUv.x * 7.0 - vUv.y * 3.0) * smoothstep(0.06, 0.45, lum0);
      // …and a soft warm light follows the guest's pointer / hand
      if (uLight.z > 0.002) {
        vec2 dl = (gl_FragCoord.xy / uRes - uLight.xy) * vec2(uRes.x / uRes.y, 1.0);
        float lk = exp(-dot(dl, dl) * 6.0);
        col += (col * 0.55 + vec3(0.018, 0.008, 0.004)) * lk * uLight.z;
      }

      // the story's red: as the ruby is revealed the cave takes on its colour —
      // luminance kept, hue pulled towards ruby, the shadows warmed first
      if (uRed > 0.0) {
        float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
        vec3 ruby = vec3(l * 2.1, l * 0.32, l * 0.34);
        col = mix(col, ruby, uRed * 0.3);           // (gentle: the Figma plates carry their own red)
        col += vec3(0.012, 0.0, 0.001) * uRed * (1.0 - smoothstep(0.0, 0.08, l));
      }
      // the dream: mid-descent the light blooms softly over everything
      col = mix(col, col * 1.35 + vec3(0.03, 0.022, 0.018), uVeil);

      float a = uAlpha;
      if (uLiqRole > 0.5 && uLiqRole < 1.5) {
        a *= m;                                                     // incoming: only where the front has passed
        col += (uSeam * 0.55 + 0.45) * edge * 0.09 * uSeamGain;     // the luminous seam
        col *= 1.0 + edge * 0.25 * uSeamGain;
      }
      if (uReveal < 0.999) {
        vec2 q = (gl_FragCoord.xy - uRevealC) / uRes.y;
        float d = length(q * vec2(0.8, 1.0)) + (fbm(q * 3.0 + uTime * 0.03) - 0.5) * 0.35;
        float mr = smoothstep(0.0, 0.14, uReveal * 1.9 - d);
        // the travelling front glows warm, like light spreading across stone
        col += vec3(1.0, 0.45, 0.2) * (mr * (1.0 - mr)) * 0.9 * step(0.001, uReveal);
        a *= mr;
      }
      // never hand the bloom a NaN/negative texel (it would smear across the frame)
      col = max(col, vec3(0.0));
      if (!(col.r == col.r && col.g == col.g && col.b == col.b)) col = vec3(0.0);
      gl_FragColor = vec4(col * a, a);
    }
  `,
};

// ------------------------------------------------------------- dust
export const dustShader = {
  vertexShader: /* glsl */`
    attribute vec4 aSeed;            // x, y, depth, phase
    uniform float uTime, uCamY, uVW, uVH, uPR, uAmount;
    uniform vec2 uPointer;
    varying float vA; varying float vSoft;
    void main(){
      float d = aSeed.z;
      float span = uVH * 1.3;
      float y = mod(aSeed.y * span - uCamY * d + uTime * (6.0 + 10.0 * aSeed.w) * d, span) - span * 0.5;
      float x = (aSeed.x - 0.5) * uVW * 1.1 + sin(uTime * 0.21 + aSeed.w * 6.28) * 24.0 * d - uPointer.x * 10.0 * d;
      y += cos(uTime * 0.17 + aSeed.w * 9.0) * 10.0 * d + uPointer.y * 8.0 * d;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(x, y, 0.0, 1.0);
      float near = smoothstep(1.5, 2.3, d);
      gl_PointSize = (1.2 + d * 1.6 + near * 7.0) * uPR;
      vSoft = near;
      // brighter inside the light shaft falling from the top centre
      float shaft = exp(-pow(x / (uVW * 0.13 + (uVH * 0.5 - y) * 0.32), 2.0));
      float tw = 0.55 + 0.45 * sin(uTime * (0.6 + aSeed.w) + aSeed.x * 40.0);
      vA = uAmount * tw * (0.25 + 0.75 * shaft) * mix(1.0, 0.35, near);
    }
  `,
  fragmentShader: /* glsl */`
    precision highp float;
    uniform vec3 uColor;
    varying float vA; varying float vSoft;
    void main(){
      float r = length(gl_PointCoord - 0.5);
      float a = mix(pow(smoothstep(0.5, 0.0, r), 2.4), smoothstep(0.5, 0.1, r), vSoft) * vA;
      gl_FragColor = vec4(uColor * a, a);
    }
  `,
};

// ------------------------------------------------------------- stone
// The protagonist's surface, shared by the flat stone and the 3D stone.
// Two forms at once (A → B):
//   bloom   chromium red spreads from the core outward (corundum → ruby)
//   swap    at the peak of the cleavage glow the rough gives way to its
//           fragments (form 4), which then part along wedge planes
// plus a discovery glint, heat shimmer and cleavage lines.
// stoneSurface(p) takes p in stone heights (centre 0) and returns
// premultiplied colour.
const STONE_LIB = /* glsl */`
  uniform sampler2D tA, tB;
  uniform float uAspA, uAspB, uMix, uSwap, uCrack, uShatter, uGlint, uHeat, uTime, uOpacity, uFlash, uSparkle;
  ${NOISE}

  vec2 voronoi(vec2 x){           // (distance to edge, cell id)
    vec2 n = floor(x), f = fract(x); vec2 mg, mr; float md = 8.0;
    for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++){
      vec2 g = vec2(float(i), float(j)); vec2 o = vec2(hash(n + g), hash(n + g + 7.3));
      vec2 r = g + o - f; float d = dot(r, r); if (d < md){ md = d; mr = r; mg = g; }
    }
    md = 8.0;
    for (int j = -2; j <= 2; j++) for (int i = -2; i <= 2; i++){
      vec2 g = mg + vec2(float(i), float(j)); vec2 o = vec2(hash(n + g), hash(n + g + 7.3));
      vec2 r = g + o - f;
      if (dot(mr - r, mr - r) > 0.00001) md = min(md, dot(0.5 * (mr + r), normalize(r - mr)));
    }
    return vec2(md, hash(n + mg));
  }

  // sample unconditionally (a texture read inside a branch loses its mip
  // derivatives and smears a line along the image edge), then mask
  vec4 form(sampler2D t, float asp, vec2 p){
    vec2 uv = vec2(p.x / asp, p.y) * 0.97 + 0.5;
    vec4 c = texture2D(t, clamp(uv, 0.0, 1.0));
    vec2 in2 = step(vec2(0.0), uv) * step(uv, vec2(1.0));
    return c * in2.x * in2.y;
  }

  vec4 stoneSurface(vec2 p){
    p += vec2(sin(p.y * 38.0 + uTime * 5.0), 0.0) * 0.0035 * uHeat;

    // ---- form A (with cleavage lines when cracking)
    vec2 pa = p;
    vec2 vo = voronoi(p * 3.4 + 3.0);
    if (uCrack > 0.0) pa += (vec2(hash(vec2(vo.y, 1.0)), hash(vec2(vo.y, 2.0))) - 0.5) * 0.012 * uCrack;
    vec4 A = form(tA, uAspA, pa);

    // ---- form B (fragments part along wedges when shattering)
    vec2 pb = p;
    float r = length(p), ang = atan(p.y, p.x);
    float sec = floor((ang + 3.14159) / 6.28318 * 11.0 + fbm(p * 4.0) * 1.6);
    float rnd = hash(vec2(sec, 4.0));
    if (uShatter > 0.0) {
      float off = uShatter * (0.04 + 0.5 * rnd * rnd);
      float rot = uShatter * (rnd - 0.5) * 0.5;
      pb = vec2(cos(ang - rot), sin(ang - rot)) * max(0.0, r - off);
    }
    vec4 B = form(tB, uAspB, pb);
    if (uShatter > 0.0) B *= 1.0 - smoothstep(0.55, 1.0, uShatter * (0.55 + rnd * 0.7));

    // ---- combine
    float m;
    if (uSwap > 0.5) m = uMix;
    else {
      float field = length(p * vec2(1.6, 1.0)) * 0.9 + (fbm(p * 5.0 + 2.0) - 0.5) * 0.45;
      m = smoothstep(field - 0.1, field + 0.1, uMix * 1.35 - 0.12);
    }
    vec4 c = mix(A, B, m);
    vec3 rgb = c.rgb * c.a; float a = c.a;           // premultiplied from here on
    // the bloom front: a thin red luminescence where chromium arrives
    if (uSwap < 0.5 && uMix > 0.0 && uMix < 1.0) rgb += vec3(1.0, 0.05, 0.1) * m * (1.0 - m) * 1.6 * a;

    // cleavage lines glowing from within
    if (uCrack > 0.0) {
      float reach = length(p) * 1.1 + (hash(vec2(vo.y, 9.0)) - 0.5) * 0.3;
      float on = smoothstep(reach, reach + 0.08, uCrack * 1.3);
      float line = 1.0 - smoothstep(0.0, 0.006 + 0.006 * uCrack, vo.x);
      rgb += vec3(1.0, 0.32, 0.38) * line * on * A.a * (1.0 - m) * (0.8 + 1.6 * uCrack);
    }
    // discovery glint: one diagonal band of red-white light crosses the stone
    if (uGlint > 0.001 && uGlint < 0.999) {
      float g = exp(-pow((dot(p, normalize(vec2(1.0, -0.55))) - (uGlint * 1.5 - 0.75)) / 0.05, 2.0));
      rgb += vec3(1.0, 0.55, 0.6) * g * a * 1.4;
    }
    // occasional facet sparkle on the finished stone
    if (uSparkle > 0.0) {
      float ph = fract(uTime / 6.5);
      float g = exp(-pow((dot(p, normalize(vec2(1.0, 0.8))) - (ph * 2.4 - 1.2)) / 0.025, 2.0));
      rgb += vec3(1.0, 0.85, 0.85) * g * a * 0.3 * uSparkle * c.r;
      rgb *= 1.0 + uFlash * 0.5;
    }
    rgb *= 1.0 + uFlash * 0.25;
    return vec4(rgb, a);
  }
`;

// the flat stone (the fragments, the cut stone) — and, behind the 3D stone,
// just its glow (uGlowOnly)
export const stoneShader = {
  vertexShader: VERT,
  fragmentShader: /* glsl */`
    precision highp float;
    uniform float uTurn, uGlow, uGlowOnly;
    uniform vec2 uQuad;             // quad size in stone heights
    uniform vec3 uGlowCol;
    varying vec2 vUv;
    ${STONE_LIB}
    void main(){
      vec2 p = (vUv - 0.5) * uQuad;                        // centred, in stone heights
      float turn = sin(uTurn * 3.14159);
      vec3 rgb = vec3(0.0); float a = 0.0;
      if (uGlowOnly < 0.5) {
        vec2 q = p; q.x /= 1.0 - 0.28 * turn;               // fake orbit: the silhouette narrows as it turns
        vec4 c = stoneSurface(q);
        rgb = c.rgb; a = c.a;
        rgb += vec3(1.0, 0.75, 0.75) * exp(-pow((q.x + 0.25 - uTurn * 0.5) / 0.12, 2.0)) * turn * a * 0.12;
        a *= uOpacity; rgb *= uOpacity;
      }
      // glow behind: #FA0A42 ellipse (Figma "ruby glow"), plus the flash burst
      float r2 = length(p * vec2(0.9, 1.1));
      float edgeFade = smoothstep(0.5, 0.3, length(vUv - 0.5));
      float glow = (exp(-r2 * r2 * 12.0) * uGlow * 0.3 + exp(-r2 * r2 * 9.0) * uFlash * 0.6) * edgeFade * (uGlowOnly > 0.5 ? uOpacity : 1.0);
      gl_FragColor = vec4(rgb + uGlowCol * glow * (1.0 - a), a);
    }
  `,
};

// the 3D stone (corundum → rough ruby): a relief mesh reconstructed from the
// photographs (StoneMesh.js). The photo is projected onto it front-on (the
// back shows it mirrored); on top: soft key light, a travelling specular and
// a warm fresnel rim, so it reads as a solid crystal when it turns.
export const stone3dShader = {
  vertexShader: /* glsl */`
    attribute float aBack;
    varying vec2 vP; varying vec3 vN; varying vec3 vV; varying float vBack;
    void main(){
      vP = position.xy; vBack = aBack;
      vec4 wp = modelMatrix * vec4(position, 1.0);
      vN = normalize(mat3(modelMatrix) * normal);
      vV = normalize(cameraPosition - wp.xyz);
      gl_Position = projectionMatrix * viewMatrix * wp;
    }
  `,
  fragmentShader: /* glsl */`
    precision highp float;
    uniform vec3 uRim; uniform float uSpec;
    varying vec2 vP; varying vec3 vN; varying vec3 vV; varying float vBack;
    ${STONE_LIB}
    void main(){
      vec2 p = vP; if (vBack > 0.5) p.x = -p.x;             // the far side: the photo, mirrored
      vec4 c = stoneSurface(p);
      if (c.a < 0.03) discard;
      vec3 N = normalize(vN); if (!gl_FrontFacing) N = -N;
      vec3 V = normalize(vV), L = normalize(vec3(-0.45, 0.65, 0.75));
      float ndl = dot(N, L) * 0.5 + 0.5;
      float spec = pow(max(dot(N, normalize(L + V)), 0.0), 70.0);
      float fres = pow(1.0 - max(dot(N, V), 0.0), 3.0);
      vec3 rgb = c.rgb * mix(0.72, 1.12, ndl);
      rgb += (vec3(1.0, 0.88, 0.88) * spec * uSpec + uRim * fres * 0.4) * c.a;
      gl_FragColor = vec4(rgb * uOpacity, c.a * uOpacity);
    }
  `,
};

// ------------------------------------------------------------- map
// The world map illustrated: its line work is traced on as vectors (the type
// layer), and the land fills in together with it, in the same west → east
// order, a warm edge leading the wash. uFill 0 → 1 (scrubbed by scroll, so
// scrolling back un-draws it).
export const mapShader = {
  vertexShader: VERT,
  fragmentShader: /* glsl */`
    precision highp float;
    uniform sampler2D map, tLines;
    uniform float uOpacity, uDraw, uFill, uTime;
    varying vec2 vUv;
    ${NOISE}
    void main(){
      vec4 fill = texture2D(map, vUv), line = texture2D(tLines, vUv);
      // the land is drawn WITH the traced lines (JourneyText: map-trace), in
      // their order — west → east, a stroke starting near 0.72·x (+ up to 0.1)
      // — so each coast fills in just behind the pen that draws it
      float order = vUv.x * 0.72 + 0.06 + (fbm(vUv * vec2(6.0, 4.0)) - 0.5) * 0.12;
      float t = uFill * 1.12;
      float fa = smoothstep(order - 0.01, order + 0.05, t);
      float edge = fa * (1.0 - fa) * 4.0 * step(t, 1.1);            // the wash's leading edge, lit warm
      float fillA = smoothstep(0.04, 0.4, fill.a) * fa;               // continents opaque (the ruby sits behind)
      float la = line.a * fa;
      vec3 rgb = fill.rgb * fillA + line.rgb * la * (1.0 - fillA);
      rgb += vec3(1.0, 0.8, 0.58) * edge * 0.18 * smoothstep(0.04, 0.4, fill.a);
      float a = fillA + la * (1.0 - fillA);
      gl_FragColor = vec4(rgb * uOpacity, a * uOpacity);
    }
  `,
};

// ------------------------------------------------------------- sprite
// hero gems, the map, reflections: a texture with opacity and a soft
// vertical fade (used for reflections on the polished floor)
export const spriteShader = {
  vertexShader: VERT,
  fragmentShader: /* glsl */`
    precision highp float;
    uniform sampler2D map;
    uniform float uOpacity, uBright, uFade, uFlipY, uSparkle, uTime, uSolid;
    uniform vec3 uGlowCol; uniform float uGlow;
    uniform vec2 uInset;          // image area inside the quad (quad is padded for the glow)
    uniform float uLiq, uLiqRole, uLiqDir, uDistortion, uLiqTime;  // dissolve with the place it rests in
    uniform vec2 uRes;
    uniform float uBlur;          // 0..1: softened with the world (the birthstone months)
    varying vec2 vUv;
    ${NOISE}
    ${LIQUID}
    void main(){
      vec2 uv = (vUv - 0.5) / uInset + 0.5;
      if (uFlipY > 0.5) uv.y = 1.0 - uv.y;
      vec2 in2 = step(vec2(0.0), uv) * step(uv, vec2(1.0));
      vec4 c = texture2D(map, clamp(uv, 0.0, 1.0)) * in2.x * in2.y;
      if (uBlur > 0.001) {
        // a ring of mip-biased taps (premultiplied, so edges soften outward too)
        vec4 acc = vec4(c.rgb * c.a, c.a);
        for (int i = 0; i < 10; i++) {
          float fi = float(i), r = sqrt((fi + 0.5) / 10.0) * 0.045 * uBlur, an = fi * 2.39996;
          vec2 o = uv + vec2(cos(an), sin(an)) * r;
          vec2 k2 = step(vec2(0.0), o) * step(o, vec2(1.0));
          vec4 t = texture2D(map, clamp(o, 0.0, 1.0), uBlur * 2.5) * k2.x * k2.y;
          acc += vec4(t.rgb * t.a, t.a);
        }
        acc /= 11.0;
        c = vec4(acc.a > 0.0 ? acc.rgb / acc.a : vec3(0.0), acc.a);
      }
      // uSolid: make the image's soft land areas opaque (the map as an overlay
      // must hide what sits behind it, not let it glow through)
      float ca = uSolid > 0.0 ? mix(c.a, smoothstep(0.04, 0.4, c.a), uSolid) : c.a;
      float a = ca * uOpacity;
      if (uFade > 0.0) a *= pow(clamp(vUv.y, 0.0, 1.0), 1.6) * uFade;
      vec3 rgb = c.rgb * uBright;
      if (uSparkle > 0.0) {
        vec2 p = vUv - 0.5;
        float ph = fract(uTime / 7.0 + uSparkle * 3.1);
        rgb += vec3(1.0, 0.92, 0.9) * exp(-pow((dot(p, vec2(0.8, 0.6)) - (ph * 2.2 - 1.1)) / 0.025, 2.0)) * 0.25 * c.r;
      }
      vec2 q = (vUv - 0.5) * vec2(1.0, 1.2);
      float g = exp(-dot(q, q) * 9.0) * uGlow;
      if (uLiqRole > 0.5) {
        float e; vec2 d;
        float m = liquidFront(gl_FragCoord.xy, uRes, uLiq, uLiqDir, 0.0, uDistortion, uLiqTime, e, d);
        float k = uLiqRole > 1.5 ? 1.0 - m : m;
        a *= k; rgb *= k; g *= k;
      }
      gl_FragColor = vec4(rgb * a + uGlowCol * g * (1.0 - a), a);
    }
  `,
};
