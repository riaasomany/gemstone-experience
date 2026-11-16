// =========================================================================
//  Gem.js — a presented object. Owns the physical feel of the stone:
//  a slow float, heavy inertial rotation driven by the hand, a pinch-grab
//  that follows the hand through a spring (never snapping), and a gentle
//  settle back to its presentation position when released.
// =========================================================================

import * as THREE from "three";
import { Spring3, Spring, damp, clamp } from "./utils.js";
import { GESTURE } from "./config.js";

const _q = new THREE.Quaternion();
const _axisY = new THREE.Vector3(0, 1, 0);
const _axisX = new THREE.Vector3(1, 0, 0);

export class GemActor {
  constructor(group, stage) {
    this.group = group;
    this.stage = stage;
    this.def = group.userData.def || null;
    this.radius = group.userData.radius || 0.9;
    this.home = new THREE.Vector3(0, 0, 0);
    this.posSpring = new Spring3(this.home, GESTURE.settleStiffness, GESTURE.settleDamping);
    this.scaleSpring = new Spring(1, 10, 5.5);
    this.vRotY = 0; this.vRotX = 0;
    this.idleSpin = 0.11;        // rad/s
    this.floatAmp = 0.045;
    this.floatPhase = Math.random() * Math.PI * 2;
    this.grabbed = false;
    this.paused = false;         // story beats pause the spin
    this.t = 0;
    this.opacity = 1;
    this.visible = true;
    this._lastHand = null;
  }

  setHome(v, immediate = false) {
    this.home.copy(v);
    this.posSpring.target.copy(v);
    if (immediate) this.posSpring.set(v);
  }

  setScale(s, immediate = false) { this.scaleSpring.target = s; if (immediate) this.scaleSpring.set(s); }

  // Hand travel (normalized screen delta) → rotation. The stone follows the
  // hand directly, then carries a little momentum when the hand stops.
  rotateBy(dx, dy) {
    if (Math.abs(dx) < GESTURE.rotateDeadzone) dx = 0;
    if (Math.abs(dy) < GESTURE.rotateDeadzone) dy = 0;
    if (dx || dy) this.lastRotateAt = this.t;
    if (dx) { _q.setFromAxisAngle(_axisY, dx * GESTURE.rotateDirect); this.group.quaternion.premultiply(_q); }
    if (dy) { _q.setFromAxisAngle(_axisX, dy * GESTURE.rotateDirect * 0.6); this.group.quaternion.premultiply(_q); }
    const cap = 1.2;
    this.vRotY = clamp(this.vRotY + dx * GESTURE.rotateGain, -cap, cap);
    this.vRotX = clamp(this.vRotX + dy * GESTURE.rotateGain * 0.55, -cap * 0.6, cap * 0.6);
  }

  grab(worldTarget) {
    if (!this.grabbed) {
      this.grabbed = true;
      this.posSpring.k = GESTURE.grabStiffness; this.posSpring.c = GESTURE.grabDamping;
    }
    this.posSpring.target.copy(worldTarget);
  }

  release() {
    if (!this.grabbed) return;
    this.grabbed = false;
    this.posSpring.k = GESTURE.settleStiffness; this.posSpring.c = GESTURE.settleDamping;
    this.posSpring.target.copy(this.home);
  }

  // Fade support — raw and cut materials both go through here.
  setOpacity(o) {
    this.opacity = o;
    this.group.traverse((obj) => {
      if (!obj.isMesh) return;
      const m = obj.material;
      if (o < 0.999) { m.transparent = true; m.opacity = o; m.depthWrite = o > 0.5; }
      else { m.transparent = false; m.opacity = 1; m.depthWrite = true; }
    });
    this.group.visible = o > 0.002 && this.visible;
  }

  setVisible(v) { this.visible = v; this.group.visible = v && this.opacity > 0.002; }

  update(dt, hand) {
    this.t += dt;
    // rotation — hand impulses decay slowly; idle spin resumes underneath
    const decay = Math.exp(-dt * 3.4);
    this.vRotY *= decay; this.vRotX *= decay;
    const idle = this.paused || this.grabbed ? 0 : this.idleSpin;
    const wy = this.vRotY + idle * (1 - clamp(Math.abs(this.vRotY) * 2, 0, 1));
    if (wy) { _q.setFromAxisAngle(_axisY, wy * dt); this.group.quaternion.premultiply(_q); }
    if (this.vRotX) { _q.setFromAxisAngle(_axisX, this.vRotX * dt); this.group.quaternion.premultiply(_q); }
    // a gentle tendency to level out, so the stone never rests upside down
    const e = new THREE.Euler().setFromQuaternion(this.group.quaternion, "YXZ");
    if (!this.grabbed && Math.abs(this.vRotX) < 0.05 && this.t - (this.lastRotateAt ?? -9) > 2.5) {
      e.x = damp(e.x, 0, 0.35, dt); e.z = damp(e.z, 0, 0.35, dt);
      this.group.quaternion.setFromEuler(e);
    }

    // position — spring toward hand or home, plus float
    const p = this.posSpring.update(dt);
    const floatY = Math.sin(this.t * 0.55 + this.floatPhase) * this.floatAmp * (this.grabbed ? 0.2 : 1);
    const floatX = Math.sin(this.t * 0.31 + this.floatPhase * 1.7) * this.floatAmp * 0.35;
    this.group.position.set(p.x + floatX, p.y + floatY, p.z);
    const s = this.scaleSpring.update(dt);
    this.group.scale.setScalar(Math.max(0.0001, s));
  }
}
