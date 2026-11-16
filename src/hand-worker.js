// =========================================================================
//  hand-worker.js — runs MediaPipe Hand Landmarker off the main thread.
//  The page posts video frames as ImageBitmaps; the worker answers with
//  landmarks + handedness. Rendering never waits on detection.
//  (Classic worker: MediaPipe loads its wasm via importScripts.)
// =========================================================================

let landmarker = null;
let vision = null;

self.onmessage = async (e) => {
  const msg = e.data;
  if (msg.type === "init") {
    try {
      vision = await import(msg.tasksVision);
      const fileset = await vision.FilesetResolver.forVisionTasks(msg.wasmRoot);
      const make = (delegate) => vision.HandLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: msg.modelUrl, delegate },
        runningMode: "VIDEO", numHands: 2,
        minHandDetectionConfidence: 0.6, minHandPresenceConfidence: 0.6, minTrackingConfidence: 0.55,
      });
      // CPU first: in a worker it costs no main-thread time and, unlike the
      // GPU delegate, it does not compete with the renderer for the GPU.
      let delegate = msg.prefer === "GPU" ? "GPU" : "CPU";
      try { landmarker = await make(delegate); } catch (err) { delegate = delegate === "CPU" ? "GPU" : "CPU"; landmarker = await make(delegate); }
      // warm up: the first detection compiles shaders and can take seconds —
      // do it here on a blank frame so the guest never waits on it
      try {
        const c = new OffscreenCanvas(320, 240); c.getContext("2d").fillRect(0, 0, 320, 240);
        const bmp = await createImageBitmap(c); landmarker.detectForVideo(bmp, performance.now()); bmp.close();
      } catch (_) { /* warm-up is best effort */ }
      self.postMessage({ type: "ready", delegate });
    } catch (err) {
      self.postMessage({ type: "error", message: String(err?.message || err) });
    }
    return;
  }
  if (msg.type === "frame") {
    const bitmap = msg.bitmap;
    if (!landmarker) { bitmap.close(); self.postMessage({ type: "result", t: msg.t, landmarks: [], handedness: [], ms: 0 }); return; }
    const t0 = performance.now();
    let res = null;
    try { res = landmarker.detectForVideo(bitmap, msg.t); } catch (_) { /* transient */ }
    bitmap.close();
    self.postMessage({ type: "result", t: msg.t, landmarks: res?.landmarks || [], handedness: res?.handedness || [], ms: performance.now() - t0 });
  }
};
