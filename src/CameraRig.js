// =========================================================================
//  CameraRig.js — the cinematographer. The rig owns a target position,
//  look-at and field of view, moves toward them with slow easing, and
//  layers a barely-perceptible breathing dolly on top so the frame is
//  never perfectly still.
// =========================================================================

import * as THREE from "three";
import { Ease, tween, damp } from "./utils.js";

export class CameraRig {
  constructor(camera) {
    this.camera = camera;
    this.pos = camera.position.clone();
    this.look = new THREE.Vector3(0, 0, 0);
    this.fov = camera.fov;
    this.tPos = this.pos.clone(); this.tLook = this.look.clone(); this.tFov = this.fov;
    this.breath = 1;         // amplitude of idle breathing (0 = locked)
    this.handOffset = new THREE.Vector3(); // subtle parallax toward the guest's hand
    this.tHandOffset = new THREE.Vector3();
    this._t = 0;
    this._move = null;
  }

  // Distance so a sphere of `radius` fills `fill` of the smaller frame axis.
  fitDistance(radius, fill = 0.5, fov = this.tFov) {
    const aspect = this.camera.aspect;
    const vFov = THREE.MathUtils.degToRad(fov);
    const hFov = 2 * Math.atan(Math.tan(vFov / 2) * aspect);
    const f = Math.min(vFov, hFov);
    return radius / Math.sin(f / 2) / fill;
  }

  // Ease to a new shot. Returns a promise that resolves when it lands.
  moveTo({ pos, look, fov, duration = 3.2, ease = Ease.inOutCubic }) {
    this._move?.cancel();
    const p0 = this.tPos.clone(), l0 = this.tLook.clone(), f0 = this.tFov;
    const p1 = pos ? new THREE.Vector3().copy(pos) : p0.clone();
    const l1 = look ? new THREE.Vector3().copy(look) : l0.clone();
    const f1 = fov ?? f0;
    this._move = tween({
      duration, ease,
      onUpdate: (k) => {
        this.tPos.lerpVectors(p0, p1, k);
        this.tLook.lerpVectors(l0, l1, k);
        this.tFov = f0 + (f1 - f0) * k;
      },
    });
    return this._move.promise;
  }

  snap({ pos, look, fov }) {
    if (pos) { this.tPos.copy(pos); this.pos.copy(pos); }
    if (look) { this.tLook.copy(look); this.look.copy(look); }
    if (fov != null) { this.tFov = fov; this.fov = fov; }
  }

  update(dt) {
    this._t += dt;
    // the tween sets targets; the rig follows them with a heavy, damped lag
    this.pos.x = damp(this.pos.x, this.tPos.x, 3.2, dt);
    this.pos.y = damp(this.pos.y, this.tPos.y, 3.2, dt);
    this.pos.z = damp(this.pos.z, this.tPos.z, 3.2, dt);
    this.look.x = damp(this.look.x, this.tLook.x, 3.2, dt);
    this.look.y = damp(this.look.y, this.tLook.y, 3.2, dt);
    this.look.z = damp(this.look.z, this.tLook.z, 3.2, dt);
    this.fov = damp(this.fov, this.tFov, 3.0, dt);
    this.handOffset.x = damp(this.handOffset.x, this.tHandOffset.x, 1.6, dt);
    this.handOffset.y = damp(this.handOffset.y, this.tHandOffset.y, 1.6, dt);

    // breathing: a very slow dolly + a whisper of orbit
    const b = this.breath;
    const bx = Math.sin(this._t * 0.13) * 0.06 * b + this.handOffset.x;
    const by = Math.sin(this._t * 0.09 + 1.3) * 0.035 * b + this.handOffset.y;
    const bz = Math.sin(this._t * 0.07 + 0.4) * 0.09 * b;

    this.camera.position.set(this.pos.x + bx, this.pos.y + by, this.pos.z + bz);
    this.camera.lookAt(this.look);
    if (Math.abs(this.camera.fov - this.fov) > 0.01) { this.camera.fov = this.fov; this.camera.updateProjectionMatrix(); }
  }
}
