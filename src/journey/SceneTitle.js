// =========================================================================
//  SceneTitle.js — a title that lives INSIDE the 3D scene, so a stone can
//  stand in front of it (DOM type always draws above the canvas).
//
//  Used for CORUNDUM: the word is drawn to a canvas in its Figma type
//  (Richmond Display Light 100 px, tracking animating in), filled with the
//  corundum texture, and shown on a plane behind the stone. The plane sits in
//  three's opaque list (premultiplied blending set explicitly) so it renders
//  before the crystal — and the crystal's transmission refracts it.
// =========================================================================

import * as THREE from "three";

const FW = 1440, FH = 1024;

export class SceneTitle {
  /**
   * @param {THREE.Scene} scene
   * @param {{text:string, fontPx:number, top:number, fill?:string, font?:string}} o  (design px)
   */
  constructor(scene, o) {
    this.o = { font: '300 {px}px "Richmond Display", "Cormorant Garamond", Georgia, serif', ...o };
    this.canvas = document.createElement("canvas");
    this.ctx = this.canvas.getContext("2d");
    this.tex = new THREE.CanvasTexture(this.canvas);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.tex.minFilter = THREE.LinearFilter; this.tex.generateMipmaps = false;
    this.u = { map: { value: this.tex }, uOpacity: { value: 0 }, uWipe: { value: 0 }, uSpan: { value: 1 } };
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({
      uniforms: this.u, transparent: false, depthTest: false, depthWrite: false,
      blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `
        uniform sampler2D map; uniform float uOpacity, uWipe, uSpan; varying vec2 vUv;
        void main(){
          vec4 c = texture2D(map, vUv);
          // written on left → right (the same soft wipe the DOM titles use)
          float w = smoothstep(uWipe, uWipe - 0.12 * uSpan, vUv.x);
          float a = c.a * uOpacity * w;
          gl_FragColor = vec4(c.rgb * a, a);
        }`,
    }));
    this.mesh.renderOrder = 15; this.mesh.frustumCulled = false; this.mesh.visible = false;
    scene.add(this.mesh);
    this.fill = null;
    if (o.fill) { const img = new Image(); img.onload = () => { this.fill = img; this._ls = null; }; img.src = o.fill; }
    this._ls = null;
    document.fonts?.load(this.o.font.replace("{px}", o.fontPx)).then(() => { this._ls = null; }).catch(() => {});
  }

  // re-draw only when the tracking changes (it animates only while entering)
  _draw(ls) {
    const key = Math.round(ls * 2) / 2 + (this.fill ? "f" : "");
    if (this._ls === key) return;
    this._ls = key;
    const o = this.o, s = 2, px = o.fontPx;
    const W = 1400, H = Math.round(px * 1.4);
    this.canvas.width = W * s; this.canvas.height = H * s;
    const c = this.ctx;
    c.setTransform(s, 0, 0, s, 0, 0);
    c.clearRect(0, 0, W, H);
    c.font = o.font.replace("{px}", px);
    c.letterSpacing = `${ls}px`;
    c.textAlign = "center"; c.textBaseline = "top";
    const tw = c.measureText(o.text).width;
    c.fillStyle = "#fff";
    c.fillText(o.text, W / 2 + ls / 2, (H - px) / 2);       // (tracking adds a trailing space: re-centre)
    if (this.fill) {                                           // the texture fill, stretched to the word (as background-size 100% 100%)
      c.globalCompositeOperation = "source-in";
      c.drawImage(this.fill, W / 2 - tw / 2, (H - px) / 2, tw, px);
      c.globalCompositeOperation = "source-over";
    }
    this.tex.needsUpdate = true;
    this.size = [W, H];
    this.textU = [(W / 2 - tw / 2) / W, (W / 2 + tw / 2) / W];   // the word's extent across the canvas (for the wipe)
  }

  /** state: opacity 0..1, dy (design px), letter-spacing (px), wipe 0..1 */
  update({ opacity, dy, ls, wipe }, layout) {
    this.mesh.visible = opacity > 0.002;
    if (!this.mesh.visible) return;
    this._draw(ls);
    const fs = layout.fs, [W, H] = this.size;
    const [u0, u1] = this.textU;
    this.u.uOpacity.value = opacity; this.u.uWipe.value = u0 + (u1 - u0) * wipe; this.u.uSpan.value = u1 - u0;
    this.mesh.scale.set(W * fs, H * fs, 1);
    this.mesh.position.set(0, (FH / 2 - (this.o.top + this.o.fontPx / 2) - dy) * fs, -1);
  }
}
