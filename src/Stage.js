// =========================================================================
//  Stage.js — renderer, scene, studio lighting, environment reflections,
//  atmosphere (haze + particles), post-processing and adaptive quality.
//
//  The lighting is a photographic three-point studio: a large soft key,
//  a cool rim from behind, a dim fill, plus an image-based environment
//  built from emissive softboxes so reflections read as a real studio.
// =========================================================================

import * as THREE from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { LiquidTransitionPass } from "./LiquidTransition.js";
import { QUALITY_TIERS } from "./config.js";
import { damp, clamp, viewport } from "./utils.js";

export class Stage {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance", alpha: false, stencil: false });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.VSMShadowMap;

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(0x0a0809, 0.035);
    this.camera = new THREE.PerspectiveCamera(32, 1, 0.05, 100);
    this.camera.position.set(0, 0.15, 5.2);

    this.time = 0;
    this.tier = "high";
    this.quality = QUALITY_TIERS.high;
    this.exposureTarget = 1.0;
    this.hand = { world: new THREE.Vector3(0, 0, 0), strength: 0 };

    this._buildEnvironment();
    this._buildLights();
    this._buildBackground();
    this._buildImageBackdrop("assets/backdrop/canyon.jpg", 16 / 9);
    this._buildParticles();
    this._buildPost();
    this._initQualityMonitor();

    addEventListener("resize", () => this.resize());
    this.resize();
  }

  // ----------------------------------------------------------- environment
  _buildEnvironment() {
    // A dark studio with three softboxes. Baked via PMREM into the
    // environment map that every physical material reflects.
    const env = new THREE.Scene();
    env.background = new THREE.Color(0x050505);
    const box = (w, h, color, intensity, pos, look) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(intensity), side: THREE.DoubleSide }));
      m.position.copy(pos); m.lookAt(look || new THREE.Vector3(0, 0, 0)); env.add(m);
    };
    box(6, 4, 0xfff2e2, 9, new THREE.Vector3(-4, 4.5, 3));          // key — large, warm, upper left
    box(2.2, 5, 0xdfe6ff, 5, new THREE.Vector3(4, 1.5, -4.5));       // rim — cool strip behind right
    box(4, 3, 0xffffff, 1.4, new THREE.Vector3(5, -0.5, 3));         // fill — dim right
    box(10, 0.5, 0xfff8ee, 3, new THREE.Vector3(0, 6, -1));           // hair-line top strip
    box(12, 12, 0x141414, 1, new THREE.Vector3(0, -6, 0));            // dark floor bounce
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.envMap = pmrem.fromScene(env, 0.02).texture;

    // A second environment for cut stones only: a dark room ringed with
    // narrow bright strips, so facets flash as the stone turns (the way a
    // jeweller's light box makes a stone sparkle) while the room stays dark.
    const sparkle = new THREE.Scene();
    sparkle.background = new THREE.Color(0x030303);
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2 + (i % 2) * 0.13;
      const y = ((i % 3) - 1) * 2.2 + Math.sin(i * 1.7) * 0.6;
      const warm = i % 3 === 0;
      const m = new THREE.Mesh(new THREE.PlaneGeometry(0.35 + (i % 2) * 0.3, 2.6 + (i % 4) * 0.5), new THREE.MeshBasicMaterial({ color: new THREE.Color(warm ? 0xfff0d8 : 0xffffff).multiplyScalar(3 + (i % 3) * 1.5), side: THREE.DoubleSide }));
      m.position.set(Math.cos(a) * 6, y, Math.sin(a) * 6); m.lookAt(0, 0, 0); sparkle.add(m);
    }
    const top = new THREE.Mesh(new THREE.PlaneGeometry(5, 2.5), new THREE.MeshBasicMaterial({ color: new THREE.Color(0xfff4e4).multiplyScalar(6), side: THREE.DoubleSide }));
    top.position.set(-1.5, 6, 2); top.lookAt(0, 0, 0); sparkle.add(top);
    this.sparkleEnv = pmrem.fromScene(sparkle, 0.01).texture;
    pmrem.dispose();
    this.scene.environment = this.envMap;
    this.scene.environmentIntensity = 1.0;
    this.scene.environmentRotation = new THREE.Euler(0, 0, 0);
  }

  _buildLights() {
    const key = new THREE.SpotLight(0xfff1e0, 55, 0, 0.55, 0.85, 2);
    key.position.set(2.6, 3.6, 2.8);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.bias = -0.0006;
    key.shadow.normalBias = 0.02;
    key.shadow.radius = 9;
    key.shadow.blurSamples = 8;
    key.shadow.camera.near = 1; key.shadow.camera.far = 12;
    this.scene.add(key); this.scene.add(key.target);

    const rim = new THREE.DirectionalLight(0xc9d4ff, 2.4);
    rim.position.set(-2.4, 1.6, -3.2);
    this.scene.add(rim);

    const fill = new THREE.DirectionalLight(0xffffff, 0.45);
    fill.position.set(3.5, -0.5, 2.5);
    this.scene.add(fill);

    // A sweeping accent — travels across the stone every so often so it
    // catches a highlight the way a stone does when you turn it in daylight.
    const sweep = new THREE.SpotLight(0xffffff, 0, 0, 0.35, 1, 2);
    sweep.position.set(-3, 3, 3);
    this.scene.add(sweep); this.scene.add(sweep.target);

    // shadow catcher — the stone floats, so its shadow lands softly beneath
    // small, so its edge-on rim never draws a line across the backdrop plate
    const catcher = new THREE.Mesh(new THREE.CircleGeometry(1.7, 48), new THREE.ShadowMaterial({ opacity: 0.35, color: 0x000000 }));
    catcher.rotation.x = -Math.PI / 2;
    catcher.position.y = -1.25;
    catcher.receiveShadow = true;
    this.scene.add(catcher);

    this.lights = { key, rim, fill, sweep, catcher };
    this._keyBase = { pos: key.position.clone(), intensity: key.intensity };
    this._sweepClock = 8;
  }

  // Backdrop: near-black charcoal with a soft pool of light behind the
  // object and a slowly breathing haze. Rendered on an inverted sphere so
  // it wraps every camera move.
  _buildBackground() {
    this.bgUniforms = {
      uTime: { value: 0 },
      uBase: { value: new THREE.Color(0x07060a) },
      uHaze: { value: new THREE.Color(0x1a1522) },
      uPool: { value: new THREE.Color(0x2a2040) },
      uPoolPos: { value: new THREE.Vector2(0.5, 0.55) },
      uPoolStrength: { value: 0.75 },
      uHazeStrength: { value: 0.6 },
    };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.bgUniforms,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      vertexShader: /* glsl */`
        varying vec3 vDir;
        void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
      `,
      fragmentShader: /* glsl */`
        uniform float uTime; uniform vec3 uBase, uHaze, uPool; uniform vec2 uPoolPos; uniform float uPoolStrength, uHazeStrength;
        varying vec3 vDir;
        float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); }
        float noise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
          return mix(mix(hash(i),hash(i+vec2(1,0)),f.x), mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x), f.y); }
        float fbm(vec2 p){ float v=0.0, a=0.5; for(int i=0;i<4;i++){ v+=a*noise(p); p*=2.03; a*=0.5; } return v; }
        void main(){
          vec3 d = vDir;
          // equirect-ish coords, pool centred on the -z axis (behind the object)
          float u = atan(d.x, -d.z) / 3.14159 * 0.5 + 0.5;
          float v = d.y * 0.5 + 0.5;
          vec2 uv = vec2(u, v);
          float pool = exp(-pow(length((uv - uPoolPos) * vec2(2.6, 2.2)), 2.0) * 4.5) * uPoolStrength;
          float haze = fbm(uv * vec2(3.0, 2.0) + vec2(uTime * 0.008, uTime * 0.005)) * uHazeStrength;
          haze *= smoothstep(0.0, 0.5, 1.0 - abs(v - 0.5) * 1.6);
          vec3 col = uBase + uHaze * haze * 0.9 + uPool * pool;
          // subtle grain to avoid banding in the near-black
          col += (hash(gl_FragCoord.xy + uTime) - 0.5) * 0.008;
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    this.backdrop = new THREE.Mesh(new THREE.SphereGeometry(40, 48, 32), mat);
    this.scene.add(this.backdrop);
  }

  // Photographic backdrop plate: a canyon with a rock pedestal. The plate is
  // locked to the camera at a fixed depth and cover-fitted to the frustum,
  // so the pedestal stays under the stone through every camera move.
  _buildImageBackdrop(url, imageAspect) {
    const tex = new THREE.TextureLoader().load(url, () => { this.backdrop.visible = false; this.plate.visible = true; });
    tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
    const mat = new THREE.MeshBasicMaterial({ map: tex, fog: false, toneMapped: false, depthWrite: false, depthTest: false, color: 0xffffff });
    this.plate = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat);
    this.plate.visible = false; this.plate.renderOrder = -10; this.plate.frustumCulled = false;
    this.plateAspect = imageAspect; this.plateDepth = 14;
    this.plateTint = new THREE.Color(0xf2f0ec); this.plateTintTarget = this.plateTint.clone();
    this.scene.add(this.plate);
  }
  _placePlate() {
    if (!this.plate) return;
    const cam = this.camera, D = this.plateDepth;
    const h = 2 * D * Math.tan(THREE.MathUtils.degToRad(cam.fov) / 2) * 1.04;
    const w = h * cam.aspect;
    // cover-fit: the plate must exceed the frustum in both directions
    let pw = w, ph = w / this.plateAspect;
    if (ph < h) { ph = h; pw = h * this.plateAspect; }
    this.plate.scale.set(pw, ph, 1);
    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion);
    this.plate.position.copy(cam.position).addScaledVector(fwd, D);
    // the pedestal sits low in the frame; lift the plate a little so it reads
    // as the stone's resting place rather than a floor
    this.plate.position.addScaledVector(new THREE.Vector3(0, 1, 0).applyQuaternion(cam.quaternion), -ph * 0.06);
    this.plate.quaternion.copy(cam.quaternion);
    this.plate.material.color.lerp(this.plateTintTarget, 0.04);
  }

  // Atmospheric particles — a slow, sparse drift of dust in the light.
  _buildParticles() {
    const N = QUALITY_TIERS.high.particles;
    const pos = new Float32Array(N * 3), seed = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) {
      pos[i * 3] = (Math.random() - 0.5) * 4.5; pos[i * 3 + 1] = (Math.random() - 0.5) * 3; pos[i * 3 + 2] = (Math.random() - 0.5) * 3 + 0.4;
      seed[i * 3] = Math.random(); seed[i * 3 + 1] = Math.random(); seed[i * 3 + 2] = Math.random();
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    g.setAttribute("aSeed", new THREE.BufferAttribute(seed, 3));
    this.particleUniforms = {
      uTime: { value: 0 }, uColor: { value: new THREE.Color(0xd8c8ff) }, uOpacity: { value: 0.14 },
      uHand: { value: new THREE.Vector3(0, 0, 0) }, uHandStrength: { value: 0 }, uPixelRatio: { value: 1 },
    };
    const m = new THREE.ShaderMaterial({
      uniforms: this.particleUniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
      vertexShader: /* glsl */`
        attribute vec3 aSeed; uniform float uTime, uPixelRatio, uHandStrength; uniform vec3 uHand;
        varying float vAlpha;
        void main(){
          vec3 p = position;
          float t = uTime * 0.05;
          p.x += sin(t * (0.6 + aSeed.x) + aSeed.y * 6.283) * 0.35;
          p.y += sin(t * (0.4 + aSeed.y) + aSeed.z * 6.283) * 0.25 + fract(aSeed.z + uTime * 0.004) * 0.4 - 0.2;
          p.z += cos(t * (0.5 + aSeed.z) + aSeed.x * 6.283) * 0.3;
          // the guest's hand gently parts the dust
          vec3 toHand = p - uHand; float dH = length(toHand);
          p += normalize(toHand + 1e-4) * uHandStrength * 0.6 * exp(-dH * dH * 1.2);
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          float size = (2.2 + aSeed.x * 4.0) * uPixelRatio;
          gl_PointSize = size * (26.0 / -mv.z);
          vAlpha = 0.35 + 0.65 * sin(uTime * (0.3 + aSeed.y) + aSeed.x * 6.283) * 0.5 + 0.5;
          vAlpha *= smoothstep(9.0, 3.0, -mv.z);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */`
        uniform vec3 uColor; uniform float uOpacity; varying float vAlpha;
        void main(){ float d = length(gl_PointCoord - 0.5); float a = pow(smoothstep(0.5, 0.0, d), 2.2); gl_FragColor = vec4(uColor, a * vAlpha * uOpacity); }
      `,
    });
    this.particles = new THREE.Points(g, m);
    this.particles.frustumCulled = false;
    this.scene.add(this.particles);
  }

  _buildPost() {
    const size = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    this.renderTarget = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: this.quality.msaa });
    this.composer = new EffectComposer(this.renderer, this.renderTarget);
    this.renderPass = new RenderPass(this.scene, this.camera);
    this.bloom = new UnrealBloomPass(size, 0.26, 0.6, 0.9);
    this.output = new OutputPass();
    this.grade = new ShaderPass({
      uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uVignette: { value: 0.32 }, uGrain: { value: 0.035 }, uFade: { value: 0 } },
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: /* glsl */`
        uniform sampler2D tDiffuse; uniform float uTime, uVignette, uGrain, uFade; varying vec2 vUv;
        float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233)) + uTime) * 43758.5453); }
        void main(){
          vec3 c = texture2D(tDiffuse, vUv).rgb;
          vec2 q = vUv - 0.5; float v = 1.0 - dot(q, q) * uVignette * 2.4;
          c *= clamp(v, 0.0, 1.0);
          c += (hash(vUv * 1000.0) - 0.5) * uGrain * (1.0 - c.g * 0.6);
          c *= 1.0 - uFade;
          gl_FragColor = vec4(c, 1.0);
        }
      `,
    });
    this.composer.addPass(this.renderPass);
    this.composer.addPass(this.bloom);
    this.composer.addPass(this.output);
    // liquid cross-dissolve between moments (see LiquidTransition.js); sits
    // before the grade so vignette + grain stay on top of every cut
    this.fx = new LiquidTransitionPass();
    this.composer.addPass(this.fx);
    this.composer.addPass(this.grade);
  }

  // --------------------------------------------------------------- quality
  _initQualityMonitor() {
    this._fpsSamples = []; this._fpsWindow = 0; this._tierCooldown = 6;
    this._applyTier("medium");
  }

  _applyTier(name) {
    const q = QUALITY_TIERS[name]; if (!q) return;
    this.tier = name; this.quality = q;
    this.renderer.setPixelRatio(this._pixelRatio());
    this.bloom.enabled = q.bloom;
    const sm = this.lights.key.shadow;
    if (sm.mapSize.x !== q.shadow) { sm.mapSize.set(q.shadow, q.shadow); if (sm.map) { sm.map.dispose(); sm.map = null; } }
    this.particles.geometry.setDrawRange(0, q.particles);
    this.particleUniforms.uPixelRatio.value = this.renderer.getPixelRatio();
    this.onQualityChange?.(q);
    this.resize();
  }

  // Pixel ratio: limited by the tier and a total-pixel budget — unless a
  // mode that is cheap to draw (the Ruby journey: a few textured planes)
  // asks for the display's full density with setResolution().
  _pixelRatio() {
    const { w, h } = viewport(), q = this.resOverride || this.quality;
    return Math.max(0.6, Math.min(devicePixelRatio, q.pixelRatio, Math.sqrt(q.maxPixels / (w * h))));
  }
  /** { pixelRatio, maxPixels, msaa } to override the tiers, or null to restore them. */
  setResolution(o) { this.resOverride = o; this.resize(); }

  _monitorFps(dt) {
    const raw = this.rawDt ?? dt;
    if (raw > 0.25) return; // a stall (tab hidden, load hitch) is not representative
    this._fpsSamples.push(raw); this._fpsWindow += raw;
    if (this._fpsWindow < 2.5) return;
    const avg = this._fpsSamples.reduce((a, b) => a + b, 0) / this._fpsSamples.length;
    const fps = 1 / avg;
    this._fpsSamples.length = 0; this._fpsWindow = 0;
    this.fps = fps;
    this._tierCooldown -= 2.5;
    if (this._tierCooldown > 0) return;
    if (fps < 42 && this.tier === "high") { this._applyTier("medium"); this._tierCooldown = 8; }
    else if (fps < 34 && this.tier === "medium") { this._applyTier("low"); this._tierCooldown = 12; }
    else if (fps > 58 && this.tier === "low") { this._applyTier("medium"); this._tierCooldown = 15; }
    else if (fps > 59 && this.tier === "medium") { this._applyTier("high"); this._tierCooldown = 20; }
  }

  // -------------------------------------------------------------- look dev
  // Cross-fade the whole atmosphere to a gemstone's presentation environment.
  setEnvironment(env, duration = 2.4) {
    const from = {
      haze: this.bgUniforms.uHaze.value.clone(), pool: this.bgUniforms.uPool.value.clone(),
      key: this.lights.key.color.clone(), rim: this.lights.rim.color.clone(),
      particle: this.particleUniforms.uColor.value.clone(), fog: this.scene.fog.color.clone(),
    };
    const to = {
      haze: new THREE.Color(env.haze), pool: new THREE.Color(env.pool), key: new THREE.Color(env.key), rim: new THREE.Color(env.rim),
      particle: new THREE.Color(env.particle), fog: new THREE.Color(env.fog),
    };
    if (this.plate) this.plateTintTarget = new THREE.Color(0xf2f0ec).lerp(new THREE.Color(env.rim), 0.12);
    this._envBlend?.cancel?.();
    let t = 0; const self = this;
    this._envBlend = {
      cancel() { self._envBlend = null; },
      step(dt) {
        t = Math.min(1, t + dt / duration); const k = 1 - Math.pow(1 - t, 3);
        self.bgUniforms.uHaze.value.lerpColors(from.haze, to.haze, k);
        self.bgUniforms.uPool.value.lerpColors(from.pool, to.pool, k);
        self.lights.key.color.lerpColors(from.key, to.key, k);
        self.lights.rim.color.lerpColors(from.rim, to.rim, k);
        self.particleUniforms.uColor.value.lerpColors(from.particle, to.particle, k);
        self.scene.fog.color.lerpColors(from.fog, to.fog, k);
        self.bgUniforms.uBase.value.copy(to.fog).multiplyScalar(0.9);
        if (t >= 1) self._envBlend = null;
      },
    };
  }

  // Mood dials, all damped in update(): 0..1 quietness dims the room for
  // storytelling; poolStrength positions light behind the hero.
  setMood({ quiet = 0, exposure = 1.0, pool = 0.75, haze = 0.6, particles = 0.32, bloom = 0.26 } = {}) {
    this._mood = { quiet, exposure, pool, haze, particles, bloom };
  }

  triggerSweep() { this._sweepClock = 0; }

  // ---------------------------------------------------------------- frame
  update(dt) {
    this.time += dt;
    this._monitorFps(dt);
    this._envBlend?.step(dt);
    const m = this._mood || (this._mood = { quiet: 0, exposure: 1, pool: 0.75, haze: 0.6, particles: 0.32, bloom: 0.26 });

    // slow drift of the environment so reflections travel across facets
    this.scene.environmentRotation.y = this.time * 0.045;

    // key light breathes on a slow arc
    const k = this.lights.key, kb = this._keyBase;
    const arc = Math.sin(this.time * 0.11) * 0.9;
    k.position.set(kb.pos.x + arc, kb.pos.y + Math.sin(this.time * 0.07) * 0.35, kb.pos.z + Math.cos(this.time * 0.11) * 0.4);
    const quietK = 1 - m.quiet * 0.55;
    k.intensity = damp(k.intensity, kb.intensity * quietK, 2, dt);
    this.lights.rim.intensity = damp(this.lights.rim.intensity, 2.4 * (1 - m.quiet * 0.3) , 2, dt);
    this.lights.fill.intensity = damp(this.lights.fill.intensity, 0.45 * (1 - m.quiet * 0.7), 2, dt);
    this.scene.environmentIntensity = damp(this.scene.environmentIntensity, 1 - m.quiet * 0.35, 2, dt);
    this.renderer.toneMappingExposure = damp(this.renderer.toneMappingExposure, m.exposure, 1.5, dt);

    // occasional highlight sweep across the stone (~every 18 s)
    this._sweepClock += dt;
    const s = this.lights.sweep;
    if (this._sweepClock < 3.2) {
      const p = this._sweepClock / 3.2;
      s.intensity = Math.sin(p * Math.PI) * 38 * (1 - m.quiet * 0.5);
      s.position.set(-3.5 + p * 7, 2.6 + Math.sin(p * Math.PI) * 0.6, 2.4);
    } else {
      s.intensity = 0;
      if (this._sweepClock > 18 + Math.sin(this.time) * 4) this._sweepClock = 0;
    }

    // backdrop + particles
    this.bgUniforms.uTime.value = this.time;
    this.bgUniforms.uPoolStrength.value = damp(this.bgUniforms.uPoolStrength.value, m.pool, 1.5, dt);
    this.bgUniforms.uHazeStrength.value = damp(this.bgUniforms.uHazeStrength.value, m.haze, 1.5, dt);
    this.particleUniforms.uTime.value = this.time;
    this.particleUniforms.uOpacity.value = damp(this.particleUniforms.uOpacity.value, m.particles * 0.16, 1.5, dt);
    this.particleUniforms.uHand.value.copy(this.hand.world);
    this.particleUniforms.uHandStrength.value = damp(this.particleUniforms.uHandStrength.value, this.hand.strength, 3, dt);
    this.bloom.strength = damp(this.bloom.strength, m.bloom, 1.5, dt);
    this.grade.uniforms.uTime.value = this.time;
    this.fx.update(dt, this.time);

    // keep the backdrop centred on the camera so the pool stays behind the hero
    this.backdrop.position.copy(this.camera.position);
    this._placePlate();
  }

  render() { this.composer.render(); }

  // Render an object alone to a transparent square image (data URL) — used
  // for the medallions beside the presented stone (the ring, the crystal).
  renderThumb(object, { size = 512, fill = 0.78, view = [0.35, 0.3, 1], envIntensity = 2.4 } = {}) {
    const rt = new THREE.WebGLRenderTarget(size, size, { samples: 4, type: THREE.HalfFloatType });
    const scene = new THREE.Scene();
    scene.environment = this.envMap; scene.environmentIntensity = envIntensity;
    scene.add(object);
    object.updateWorldMatrix(true, true);
    const sphere = new THREE.Box3().setFromObject(object).getBoundingSphere(new THREE.Sphere());
    const cam = new THREE.PerspectiveCamera(28, 1, 0.01, 100);
    const d = sphere.radius / Math.sin(THREE.MathUtils.degToRad(14)) / fill;
    cam.position.copy(sphere.center).addScaledVector(new THREE.Vector3(...view).normalize(), d);
    cam.lookAt(sphere.center);
    const key = new THREE.DirectionalLight(0xfff1e0, 6); key.position.copy(sphere.center).add(new THREE.Vector3(2, 3, 2.5)); scene.add(key);
    const rim = new THREE.DirectionalLight(0xc9d4ff, 3); rim.position.copy(sphere.center).add(new THREE.Vector3(-2.5, 1.5, -2)); scene.add(rim);
    const prevRT = this.renderer.getRenderTarget(); const prevClear = new THREE.Color(); this.renderer.getClearColor(prevClear); const prevAlpha = this.renderer.getClearAlpha();
    this.renderer.setRenderTarget(rt); this.renderer.setClearColor(0x000000, 0); this.renderer.clear();
    this.renderer.render(scene, cam);
    const px = new Uint16Array(size * size * 4);
    const out = new Uint8ClampedArray(size * size * 4);
    try {
      this.renderer.readRenderTargetPixels(rt, 0, 0, size, size, px);
      // half floats → 8-bit, flipped vertically (GL origin is bottom-left)
      const h2f = (h) => { const e = (h >> 10) & 0x1f, m = h & 0x3ff, sgn = h >> 15 ? -1 : 1; if (e === 0) return sgn * Math.pow(2, -14) * (m / 1024); if (e === 31) return m ? NaN : sgn * Infinity; return sgn * Math.pow(2, e - 15) * (1 + m / 1024); };
      // render targets receive linear, un-tonemapped colour: apply a filmic
      // curve and the sRGB transfer so the thumbnail matches the screen
      const enc = (v) => { v = Math.max(0, v); v = (v * (2.51 * v + 0.03)) / (v * (2.43 * v + 0.59) + 0.14); v = Math.min(1, v); return v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055; };
      for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
        const i = ((size - 1 - y) * size + x) * 4, o = (y * size + x) * 4;
        for (let k = 0; k < 3; k++) out[o + k] = Math.round(enc(h2f(px[i + k]) * 1.15) * 255);
        out[o + 3] = Math.round(Math.min(1, Math.max(0, h2f(px[i + 3]))) * 255);
      }
    } catch (err) { console.warn("thumb readback failed", err); }
    this.renderer.setRenderTarget(prevRT); this.renderer.setClearColor(prevClear, prevAlpha);
    scene.remove(object); rt.dispose();
    const c = document.createElement("canvas"); c.width = size; c.height = size;
    c.getContext("2d").putImageData(new ImageData(out, size, size), 0, 0);
    return c.toDataURL("image/png");
  }

  resize() {
    const { w, h } = viewport();
    const ratio = this._pixelRatio();
    if (Math.abs(this.renderer.getPixelRatio() - ratio) > 0.01) this.renderer.setPixelRatio(ratio);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
    const size = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    this.composer.setSize(size.x, size.y);
    const msaa = this.resOverride?.msaa ?? this.quality.msaa;
    if (this.renderTarget.samples !== msaa) { this.renderTarget.samples = msaa; this.renderTarget.dispose(); }
    this.bloom.setSize(size.x, size.y);
  }

  // world → normalized screen (0..1), for the typographic annotation layer
  project(v, out = new THREE.Vector3()) {
    out.copy(v).project(this.camera);
    return { x: (out.x + 1) / 2, y: (1 - out.y) / 2, z: out.z, visible: out.z < 1 };
  }

  // normalized screen (0..1) → world point on the plane z = planeZ facing camera
  unproject(nx, ny, planeZ = 0, out = new THREE.Vector3()) {
    const ndc = new THREE.Vector3(nx * 2 - 1, (1 - ny) * 2 - 1, 0.5).unproject(this.camera);
    const dir = ndc.sub(this.camera.position).normalize();
    const t = (planeZ - this.camera.position.z) / (dir.z || -1e-6);
    return out.copy(this.camera.position).addScaledVector(dir, Math.max(0.1, t));
  }
}
