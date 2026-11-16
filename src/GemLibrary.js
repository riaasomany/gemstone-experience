// =========================================================================
//  GemLibrary.js — loads the supplied raw gemstone models and dresses them
//  in physically based materials that keep their geological character:
//  the base colour and normal detail are preserved, the (incorrect)
//  metallic flag from the generators is removed, and a thin clearcoat plus
//  optional transmission makes the crystal faces read as mineral rather
//  than plastic. Also builds the cut-gemstone material, the lattice and the
//  jewellery piece.
// =========================================================================

import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { ASSET_ROOT } from "./config.js";
import { makeCutGem, makeLattice } from "./Geometry.js";

export class GemLibrary {
  constructor(stage) {
    this.stage = stage;
    this.loader = new GLTFLoader();
    this.cache = new Map();
    this.transmissionAllowed = true;
    this.rawMaterials = new Set();
    this.cutGeometry = makeCutGem(0.8, 11);
  }

  async preload(gems, onProgress) {
    let done = 0;
    await Promise.all(gems.map(async (g) => { await this.load(g); done++; onProgress?.(done / gems.length); }));
  }

  // Loads (once) and returns a fresh presentation group for a gem.
  async load(def) {
    if (!this.cache.has(def.key)) {
      this.cache.set(def.key, this._loadRaw(def));
    }
    const src = await this.cache.get(def.key);
    return this._instance(def, src);
  }

  async _loadRaw(def) {
    const gltf = await this.loader.loadAsync(ASSET_ROOT + def.file);
    let mesh = null;
    gltf.scene.traverse((o) => { if (o.isMesh && !mesh) mesh = o; });
    mesh.geometry.computeBoundingBox(); mesh.geometry.computeBoundingSphere();
    const bs = mesh.geometry.boundingSphere;
    const orig = mesh.material;
    const map = orig.map || null;
    if (map) { map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8; }
    const normalMap = orig.normalMap || null;
    return { geometry: mesh.geometry, map, normalMap, centre: bs.center.clone(), radius: bs.radius, worldMatrix: mesh.matrixWorld.clone() };
  }

  _instance(def, src) {
    const r = def.raw;
    const material = new THREE.MeshPhysicalMaterial({
      map: src.map,
      normalMap: src.normalMap,
      normalScale: new THREE.Vector2(r.normalScale, r.normalScale),
      color: 0xffffff,
      metalness: 0,
      roughness: r.roughness,
      clearcoat: r.clearcoat,
      clearcoatRoughness: r.clearcoatRoughness,
      envMapIntensity: r.envIntensity,
      ior: def.ior,
      specularIntensity: 1.0,
      transmission: this.transmissionAllowed ? r.transmission : 0,
      thickness: r.thickness,
      attenuationColor: new THREE.Color(def.colour),
      attenuationDistance: 1.2,
      side: THREE.FrontSide,
    });
    material.userData.baseTransmission = r.transmission;
    this.rawMaterials.add(material);

    const mesh = new THREE.Mesh(src.geometry, material);
    mesh.castShadow = true; mesh.receiveShadow = false;
    // centre + normalise so every stone presents at the same scale
    const scale = (0.95 / src.radius) * def.baseScale;
    const pivot = new THREE.Group();
    mesh.position.copy(src.centre).multiplyScalar(-1);
    pivot.add(mesh);
    pivot.scale.setScalar(scale);
    pivot.rotation.set(...def.baseRotation);
    const group = new THREE.Group();
    group.add(pivot);
    group.userData = { def, mesh, material, pivot, radius: 0.95 * def.baseScale };
    return group;
  }

  // Quality tiers may switch transmission off; keep raw stones consistent.
  setTransmissionAllowed(allowed) {
    this.transmissionAllowed = allowed;
    for (const m of this.rawMaterials) {
      const t = allowed ? m.userData.baseTransmission : 0;
      if (m.transmission !== t) { m.transmission = t; m.needsUpdate = true; }
    }
  }

  // ------------------------------------------------------------- polished
  makeCutMaterial({ colour, ior = 1.6, dispersion = 0.02 }) {
    const c = new THREE.Color(colour);
    const isWhite = c.r > 0.85 && c.g > 0.85 && c.b > 0.85;
    // A dark studio gives a transmissive stone little to refract, so the
    // body colour is carried by gentle absorption plus a faint inner glow.
    const m = new THREE.MeshPhysicalMaterial({
      color: isWhite ? 0xffffff : c.clone().lerp(new THREE.Color(0xffffff), 0.22),
      metalness: 0, roughness: 0.06,
      transmission: 0.62, ior, thickness: 1.0,
      attenuationColor: isWhite ? new THREE.Color(0xffffff) : c.clone(),
      attenuationDistance: isWhite ? 10 : 0.9,
      dispersion,
      emissive: isWhite ? new THREE.Color(0x000000) : c.clone(),
      emissiveIntensity: isWhite ? 0 : 0.14,
      clearcoat: 1, clearcoatRoughness: 0.02,
      specularIntensity: 1.0,
      envMap: this.stage.sparkleEnv || null, envMapIntensity: isWhite ? 1.3 : 1.4,
      side: THREE.FrontSide,
    });
    return m;
  }

  makeCutGem(spec, radius = 0.8) {
    const mesh = new THREE.Mesh(this.cutGeometry, this.makeCutMaterial(spec));
    mesh.castShadow = true;
    mesh.scale.setScalar(radius / 0.8);
    const group = new THREE.Group();
    group.add(mesh);
    group.userData = { mesh, material: mesh.material, radius };
    return group;
  }

  // Faint internal crystal lattice for the "structure" beat.
  makeLatticeObject(colour) {
    const { lines, points } = makeLattice(0.66, 0.19, 5);
    const lineMat = new THREE.LineBasicMaterial({ color: new THREE.Color(colour).lerp(new THREE.Color(0xfff3dc), 0.5), transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending });
    const ptMat = new THREE.PointsMaterial({ color: 0xfff3dc, size: 0.014, transparent: true, opacity: 0, depthWrite: false, sizeAttenuation: true, blending: THREE.AdditiveBlending });
    const g = new THREE.Group();
    g.add(new THREE.LineSegments(lines, lineMat));
    g.add(new THREE.Points(points, ptMat));
    g.userData = { lineMat, ptMat };
    return g;
  }

  // --------------------------------------------------------------- jewellery
  async loadRing(gemSpec) {
    if (!this._ring) this._ring = this.loader.loadAsync(ASSET_ROOT + "ring.glb");
    const gltf = await this._ring;
    const root = gltf.scene.clone(true);
    const metal = new THREE.MeshPhysicalMaterial({ color: 0xd9b98a, metalness: 1, roughness: 0.18, envMapIntensity: 1.6, clearcoat: 0.3, clearcoatRoughness: 0.1 });
    const diamond = this.makeCutMaterial({ colour: 0xffffff, ior: 2.42, dispersion: 0.044 });
    diamond.thickness = 0.3;
    const stone = this.makeCutMaterial(gemSpec);
    stone.thickness = 0.6;
    // metals → gold. The centre stone is a single cut (few triangles); the
    // pavé is one merged mesh of many small stones (many triangles) → diamond.
    let main = null, mainTris = Infinity;
    root.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = true;
      const n = (o.name || "").toUpperCase();
      if (n.startsWith("M")) { o.material = metal; return; }
      o.material = diamond;
      const tris = (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3;
      if (tris < mainTris) { mainTris = tris; main = o; }
    });
    if (main) main.material = stone;
    const box = new THREE.Box3().setFromObject(root);
    const sphere = box.getBoundingSphere(new THREE.Sphere());
    const pivot = new THREE.Group();
    root.position.copy(sphere.center).multiplyScalar(-1);
    pivot.add(root);
    pivot.scale.setScalar(1.0 / sphere.radius);
    const group = new THREE.Group();
    group.add(pivot);
    group.userData = { pivot, radius: 1.0, materials: { metal, diamond, stone } };
    return group;
  }
}
