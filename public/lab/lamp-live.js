import {
  AnimationMixer, Box3, DirectionalLight, GLTFLoader, LoopOnce, Mesh, NeutralToneMapping, PCFSoftShadowMap, PerspectiveCamera,
  PlaneGeometry, PMREMGenerator, Quaternion, RoomEnvironment, Scene, ShadowMaterial, Sphere, SpotLight, Vector3, WebGLRenderer,
} from "./vendor/three-lamp.js";

const MODEL = "/lab/lamp/desk-lamp.glb";
const CAMERA = { from: [-1.2, 0.55, 0.5], target: [0, 0.23, 0.06], fov: 24, margin: 1.06 };
const REST = { swivel: 0.5, shoulder: 0.7, elbow: 1.0, wrist: 0.25, light: 0 };
const POSES = {
  parked: {},
  swivelled: { swivel: 0.8 },
  raised: { swivel: 0.8, shoulder: 0.3, elbow: 0.75 },
  reading: { swivel: 0.68, shoulder: 0.3, elbow: 0.75, wrist: 0.5625, light: 1 },
};
const START = "reading";
const TWEEN_MS = 900;
const YAW_LIMIT = 0.7;

const clamp01 = (v) => Math.min(1, Math.max(0, v));
const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const fullPose = (name) => ({ ...REST, ...POSES[name] });
const mix = (a, b, t) => Object.fromEntries(Object.keys(a).map((k) => [k, a[k] + (b[k] - a[k]) * t]));

const makeRenderer = (canvas) => {
  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.toneMapping = NeutralToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFSoftShadowMap;
  return renderer;
};

const makeScene = (renderer) => {
  const scene = new Scene();
  scene.environment = new PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.7;

  const key = new DirectionalLight(0xfff4e6, 1.6);
  key.position.set(-0.7, 2.6, -0.9);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  key.shadow.camera.left = key.shadow.camera.bottom = -0.6;
  key.shadow.camera.right = key.shadow.camera.top = 0.6;
  key.shadow.radius = 6;

  const ground = new Mesh(new PlaneGeometry(4, 4), new ShadowMaterial({ opacity: 0.14 }));
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;

  scene.add(key, ground);
  return scene;
};

const bindActions = (gltf) => {
  const mixer = new AnimationMixer(gltf.scene);
  const actions = gltf.animations.map((clip) => {
    const action = mixer.clipAction(clip);
    action.setLoop(LoopOnce, 1);
    action.clampWhenFinished = true;
    action.play();
    action.paused = true;
    return { name: clip.name, action, duration: clip.duration };
  });
  return { mixer, actions };
};

const bulbMaterials = (model) => {
  const found = [];
  model.traverse((o) => o.isMesh && o.material.name === "bulb" && found.push(o.material));
  return found;
};

const fitDistance = (radius, camera) => {
  const vfov = (camera.fov * Math.PI) / 180;
  const hfov = 2 * Math.atan(Math.tan(vfov / 2) * camera.aspect);
  return (radius * CAMERA.margin) / Math.sin(Math.min(vfov, hfov) / 2);
};

export const createLamp = async (canvas) => {
  const renderer = makeRenderer(canvas);
  const scene = makeScene(renderer);
  const camera = new PerspectiveCamera(CAMERA.fov, 1, 0.05, 20);
  const gltf = await new GLTFLoader().loadAsync(MODEL);
  const model = gltf.scene;
  model.traverse((o) => o.isMesh && (o.castShadow = o.receiveShadow = true));
  scene.add(model);

  const { mixer, actions } = bindActions(gltf);
  const bulbs = bulbMaterials(model);
  const bulbBase = bulbs[0]?.emissiveIntensity ?? 1;
  const anchor = model.getObjectByName("light_anchor");
  const spot = new SpotLight(0xffcf8f, 0, 3, 0.62, 0.7, 2);
  spot.castShadow = true;
  spot.shadow.mapSize.set(512, 512);
  scene.add(spot, spot.target);

  let current = fullPose(START);
  let tween = 0;
  let queued = false;

  const draw = () => {
    queued = false;
    if (anchor) {
      const q = new Quaternion();
      anchor.getWorldPosition(spot.position);
      spot.target.position.copy(spot.position).add(new Vector3(0, 1, 0).applyQuaternion(anchor.getWorldQuaternion(q)));
    }
    renderer.render(scene, camera);
  };
  const render = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(draw);
  };

  const apply = (pose) => {
    for (const { name, action, duration } of actions) {
      action.time = Math.min(clamp01(pose[name] ?? REST[name] ?? 0) * duration, duration - 1e-4);
    }
    mixer.update(0);
    model.updateMatrixWorld(true);
    const light = clamp01(pose.light ?? 0);
    spot.intensity = light * 2.2;
    for (const m of bulbs) m.emissiveIntensity = bulbBase * (0.08 + 0.92 * light);
    current = pose;
  };

  const sphere = Object.keys(POSES).reduce((box, name) => {
    apply(fullPose(name));
    return box.expandByObject(model);
  }, new Box3()).getBoundingSphere(new Sphere());
  apply(fullPose(START));

  const target = new Vector3(...CAMERA.target);
  const direction = new Vector3(...CAMERA.from).sub(target).normalize();
  const frame = () => {
    const { clientWidth: w, clientHeight: h } = canvas;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    camera.position.copy(sphere.center).addScaledVector(direction, fitDistance(sphere.radius, camera));
    camera.lookAt(sphere.center);
    render();
  };
  new ResizeObserver(frame).observe(canvas);
  frame();

  let grab = null;
  canvas.addEventListener("pointerdown", (e) => {
    grab = { x: e.clientX, yaw: model.rotation.y };
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener("pointermove", (e) => {
    if (!grab) return;
    model.rotation.y = Math.max(-YAW_LIMIT, Math.min(YAW_LIMIT, grab.yaw + (e.clientX - grab.x) * 0.006));
    render();
  });
  const release = () => (grab = null);
  canvas.addEventListener("pointerup", release);
  canvas.addEventListener("pointercancel", release);
  canvas.addEventListener("dblclick", () => {
    model.rotation.y = 0;
    render();
  });
  canvas.addEventListener("webglcontextlost", () => document.documentElement.classList.remove("lamp-live"));

  const pose = (name, { animate = true } = {}) => {
    cancelAnimationFrame(tween);
    const from = current;
    const to = fullPose(name);
    if (!animate) {
      apply(to);
      render();
      return;
    }
    const started = performance.now();
    const step = (now) => {
      const t = Math.min(1, (now - started) / TWEEN_MS);
      apply(mix(from, to, easeInOut(t)));
      draw();
      tween = t < 1 ? requestAnimationFrame(step) : 0;
    };
    tween = requestAnimationFrame(step);
  };

  await new Promise((resolve) => requestAnimationFrame(resolve));
  draw();
  return { pose, clips: actions.map((a) => a.name), current: () => current };
};
