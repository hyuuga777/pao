import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import Lenis from 'lenis';

export interface Pose {
  x: number;
  y: number;
  h: number;
  roll: number;
  pitch: number;
}

const DESKTOP_POSES: Pose[] = [
  { x: 0.5, y: 0.47, h: 0.5, roll: 7, pitch: 16 },
  { x: 0.73, y: 0.6, h: 0.74, roll: 12, pitch: 10 },
  { x: 0.27, y: 0.5, h: 0.56, roll: -5, pitch: -4 },
  { x: 0.7, y: 0.55, h: 0.66, roll: 20, pitch: -14 },
];

const SMALL_POSES: Pose[] = [
  { x: 0.6, y: 0.33, h: 0.27, roll: 7, pitch: 16 },
  { x: 0.55, y: 0.74, h: 0.34, roll: 12, pitch: 10 },
  { x: 0.45, y: 0.72, h: 0.31, roll: -5, pitch: -4 },
  { x: 0.55, y: 0.75, h: 0.34, roll: 20, pitch: -14 },
];

const DEG2RAD = Math.PI / 180;
const BASE_SPIN_SPEED = (Math.PI * 2) / 4; // 1 full turn every 4s
const FOV = 28;
const CAMERA_Z = 10;

// Reusable math objects (zero GC in render loop)
const _origin = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _box = new THREE.Box3();
const _size = new THREE.Vector3();
const _center = new THREE.Vector3();

function isSmallScreen(): boolean {
  return window.innerWidth < 820 || window.innerWidth / window.innerHeight < 0.8;
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - t, 3);
}

function detectSoftwareGl(): boolean {
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return false;
  }
}

function createLabelTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 1024;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, size, size);
    // Round sticker plate (#FFF0F3)
    const r = size * 0.49;
    ctx.fillStyle = '#FFF0F3';
    ctx.beginPath();
    ctx.arc(size / 2, size / 2, r, 0, Math.PI * 2);
    ctx.fill();

    // Subtle crisp edge shadow/rim inside circle
    ctx.strokeStyle = 'rgba(122, 31, 61, 0.12)';
    ctx.lineWidth = 6;
    ctx.stroke();

    // "Kumo" wordmark in Sour Gummy 900, #7A1F3D, rotated -0.05 rad, ~72% width
    ctx.save();
    ctx.translate(size / 2, size / 2);
    ctx.rotate(-0.05);
    ctx.fillStyle = '#7A1F3D';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const fontFamily = '"Sour Gummy", system-ui, sans-serif';
    let fontSize = 260;
    ctx.font = `900 ${fontSize}px ${fontFamily}`;
    const measured = ctx.measureText('Kumo').width;
    if (measured > 0) {
      fontSize = Math.round(fontSize * ((size * 0.72) / measured));
    }
    ctx.font = `900 ${fontSize}px ${fontFamily}`;
    ctx.fillText('Kumo', 0, fontSize * 0.04);
    ctx.restore();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

function buildCurvedLabel(
  modelWrap: THREE.Object3D,
  modelW: number,
  modelH: number,
  modelD: number,
  maxAnisotropy: number,
): THREE.Mesh {
  const raycaster = new THREE.Raycaster();
  const yL = -modelH / 2 + 0.36 * modelH;
  const dist = Math.max(modelW, modelD) * 2.5;

  const castAt = (ox: number, oy: number, oz: number, dx: number, dy: number, dz: number) => {
    _origin.set(ox, oy, oz);
    _dir.set(dx, dy, dz).normalize();
    raycaster.set(_origin, _dir);
    const hits = raycaster.intersectObject(modelWrap, true);
    return hits.length > 0 ? hits[0].point : null;
  };

  modelWrap.updateMatrixWorld(true);

  const hitPZ = castAt(0, yL, dist, 0, 0, -1);
  const hitNZ = castAt(0, yL, -dist, 0, 0, 1);
  const hitPX = castAt(dist, yL, 0, -1, 0, 0);
  const hitNX = castAt(-dist, yL, 0, 1, 0, 0);

  const pz = hitPZ ? hitPZ.z : modelD * 0.45;
  const nz = hitNZ ? hitNZ.z : -modelD * 0.45;
  const px = hitPX ? hitPX.x : modelW * 0.45;
  const nx = hitNX ? hitNX.x : -modelW * 0.45;

  const cx = (px + nx) * 0.5;
  const cz = (pz + nz) * 0.5;

  const W = 0.44 * modelW;
  const H = W;
  const rFront = Math.max(0.05, Math.abs(pz - cz));
  const arcAngle = Math.min(Math.PI * 0.72, W / rFront);

  let rTop = rFront;
  let rBottom = rFront;
  const cols = 9;
  const rows = 5;
  let maxTop = 0;
  let maxBot = 0;

  for (let r = 0; r < rows; r++) {
    const ty = r / (rows - 1);
    const y = yL + (ty - 0.5) * H;
    for (let c = 0; c < cols; c++) {
      const tx = c / (cols - 1);
      const theta = (tx - 0.5) * arcAngle;
      const sx = Math.sin(theta);
      const sz = Math.cos(theta);
      const hit = castAt(cx + sx * dist, y, cz + sz * dist, -sx, 0, -sz);
      if (hit) {
        const rad = Math.hypot(hit.x - cx, hit.z - cz);
        if (rad > rFront * 0.65 && rad < rFront * 1.45) {
          if (y >= yL) {
            if (rad > maxTop) maxTop = rad;
          }
          if (y <= yL) {
            if (rad > maxBot) maxBot = rad;
          }
        }
      }
    }
  }

  if (maxTop > 0) rTop = maxTop;
  if (maxBot > 0) rBottom = maxBot;
  rTop *= 1.02;
  rBottom *= 1.02;

  const geo = new THREE.CylinderGeometry(rTop, rBottom, H, 64, 1, true, -arcAngle / 2, arcAngle);
  const tex = createLabelTexture(maxAnisotropy);
  const mat = new THREE.MeshStandardMaterial({
    map: tex,
    transparent: true,
    roughness: 0.45,
    metalness: 0,
    envMapIntensity: 1.1,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
    depthWrite: false,
  });

  const labelMesh = new THREE.Mesh(geo, mat);
  labelMesh.position.set(cx, yL, cz);
  labelMesh.name = 'kumo_curved_label';
  return labelMesh;
}

function renderThumbnail1(
  modelWrap: THREE.Object3D,
  labelMesh: THREE.Mesh,
  modelH: number,
  isSoftwareGl: boolean,
): string | null {
  try {
    const thumbSize = 160;
    const offRenderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      alpha: false,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: true,
    });
    offRenderer.setSize(thumbSize, thumbSize);
    offRenderer.setPixelRatio(1);
    offRenderer.outputColorSpace = THREE.SRGBColorSpace;
    offRenderer.toneMapping = THREE.ACESFilmicToneMapping;
    offRenderer.toneMappingExposure = 1.15;

    const thumbScene = new THREE.Scene();
    thumbScene.background = new THREE.Color('#EDE6D6');

    const pmrem = new THREE.PMREMGenerator(offRenderer);
    const envTarget = pmrem.fromScene(new RoomEnvironment(), 0.04);
    thumbScene.environment = envTarget.texture;
    pmrem.dispose();

    const key = new THREE.DirectionalLight(0xffffff, 1.2);
    key.position.set(2, 3, 4);
    thumbScene.add(key);

    const rim = new THREE.DirectionalLight(0x9ec0ff, 0.9);
    rim.position.set(-3, 1.5, -2);
    thumbScene.add(rim);

    const cloneGroup = new THREE.Group();
    const cupClone = modelWrap.clone(true);
    const labelClone = labelMesh.clone(false);
    cloneGroup.add(cupClone);
    cloneGroup.add(labelClone);

    const s = 1.55 / (modelH || 1);
    cloneGroup.scale.setScalar(s);
    cloneGroup.rotation.set(0.1, 0, 0);
    thumbScene.add(cloneGroup);

    const cam = new THREE.PerspectiveCamera(FOV, 1, 0.1, 50);
    cam.position.set(0, 1.1, 4.2);
    cam.lookAt(0, 0, 0);

    offRenderer.render(thumbScene, cam);
    const dataUrl = offRenderer.domElement.toDataURL('image/png');

    envTarget.dispose();
    offRenderer.dispose();
    const lose = offRenderer.getContext().getExtension('WEBGL_lose_context');
    lose?.loseContext();
    return dataUrl;
  } catch {
    return null;
  }
}

export interface KumoController {
  nudge: (dir: 1 | -1) => void;
  startDrag: (e: PointerEvent) => void;
  scrollToSection: (selector: string) => void;
  dispose: () => void;
}

export interface KumoSceneOptions {
  canvas: HTMLCanvasElement;
  sectionIds: [string, string, string, string];
  reducedMotion: boolean;
  onReady: () => void;
  onThumbnailReady: (dataUrl: string) => void;
  ribbonTextPath?: SVGTextPathElement | null;
}

export function initKumoScene(opts: KumoSceneOptions): KumoController {
  const { canvas, sectionIds, reducedMotion, onReady, onThumbnailReady } = opts;
  const isSoftwareGl = detectSoftwareGl();

  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: !isSoftwareGl,
    alpha: true,
    powerPreference: 'high-performance',
  });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;
  renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(window.innerWidth, window.innerHeight, false);

  const scene = new THREE.Scene();

  const pmrem = new THREE.PMREMGenerator(renderer);
  const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environment = envTex;
  pmrem.dispose();

  const keyLight = new THREE.DirectionalLight(0xffffff, 1.2);
  keyLight.position.set(2, 3, 4);
  scene.add(keyLight);

  const rimLight = new THREE.DirectionalLight(0x9ec0ff, 0.9);
  rimLight.position.set(-3, 1.5, -2);
  scene.add(rimLight);

  const camera = new THREE.PerspectiveCamera(FOV, window.innerWidth / window.innerHeight, 0.1, 100);
  camera.position.set(0, 0, CAMERA_Z);

  const place = new THREE.Group();
  const spin = new THREE.Group();
  place.add(spin);
  scene.add(place);

  let modelH = 1;
  let modelReady = false;
  let disposed = false;

  // WebGL context loss safety
  const handleContextLost = (e: Event) => {
    e.preventDefault();
  };
  canvas.addEventListener('webglcontextlost', handleContextLost, false);

  // Turntable & interaction state
  let spinSpeed = reducedMotion ? 0 : BASE_SPIN_SPEED;
  let nudgeRemaining = 0;
  let isDragging = false;
  let lastPointerX = 0;
  let activePointerId: number | null = null;
  let dragTargetEl: HTMLElement | null = null;

  // Pose state (start at current section pose)
  const initialPose = (isSmallScreen() ? SMALL_POSES : DESKTOP_POSES)[0];
  const currentPose: Pose = { ...initialPose };
  const targetPose: Pose = { ...initialPose };

  // Opening rise animation state
  let riseStartTime: number | null = null;
  const RISE_DELAY = 0.3;
  const RISE_DURATION = 0.75; // 0.30 -> 1.05s

  // Lenis smooth scroll (disabled when reducedMotion is true)
  const lenis = reducedMotion
    ? null
    : new Lenis({
        duration: 1.15,
        easing: (t) => Math.min(1, 1.001 - Math.pow(2, -10 * t)),
        smoothWheel: true,
      });

  // Ribbon marquee state
  let phraseLength = 0;
  let ribbonOffset = 0;
  const updatePhraseLength = () => {
    if (!opts.ribbonTextPath) return;
    try {
      const len = opts.ribbonTextPath.getComputedTextLength();
      if (len > 0) phraseLength = len / 5;
    } catch {
      // ignore if SVG not yet laid out
    }
  };
  document.fonts?.ready.then(() => {
    if (!disposed) updatePhraseLength();
  });

  // Load 3D GLB model
  const triggerReady = () => {
    if (riseStartTime === null && !reducedMotion) {
      riseStartTime = performance.now() / 1000;
    }
    onReady();
  };

  let readyFired = false;
  const fireReadyOnce = () => {
    if (readyFired || disposed) return;
    readyFired = true;
    triggerReady();
  };

  // Failsafe start after 6s
  const failsafeId = window.setTimeout(fireReadyOnce, 6000);

  const loadModel = async () => {
    try {
      await MeshoptDecoder.ready;
    } catch {
      // continue if already ready
    }

    const loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);

    loader.load(
      '/assets/product.glb',
      async (gltf) => {
        if (disposed) return;

        const root = gltf.scene;
        // Rotate 240 deg about Y so front faces +Z
        root.rotation.y = 240 * DEG2RAD;
        root.updateMatrixWorld(true);

        _box.setFromObject(root);
        _box.getCenter(_center);
        _box.getSize(_size);

        const modelWrap = new THREE.Group();
        root.position.sub(_center);
        modelWrap.add(root);

        modelH = _size.y || 1;

        root.traverse((child) => {
          if ((child as THREE.Mesh).isMesh) {
            const mesh = child as THREE.Mesh;
            const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
            for (const mat of mats) {
              const std = mat as THREE.MeshStandardMaterial;
              if (std && std.isMeshStandardMaterial) {
                std.envMapIntensity = 1.25;
                std.metalness = 1;
                std.roughness = 1;
                std.needsUpdate = true;
              }
            }
          }
        });

        spin.add(modelWrap);
        spin.rotation.y = 0;

        // Wait for Sour Gummy font before painting curved label
        try {
          await document.fonts.load('900 100px "Sour Gummy"');
          await document.fonts.ready;
        } catch {
          // proceed with fallback font if unavailable
        }
        if (disposed) return;

        const maxAniso = renderer.capabilities.getMaxAnisotropy();
        const labelMesh = buildCurvedLabel(modelWrap, _size.x || 1, modelH, _size.z || 1, maxAniso);
        spin.add(labelMesh);

        // Render thumbnail 1 offscreen once
        const thumbUrl = renderThumbnail1(modelWrap, labelMesh, modelH, isSoftwareGl);
        if (thumbUrl && !disposed) {
          onThumbnailReady(thumbUrl);
        }

        if (!isSoftwareGl) {
          renderer.compile(scene, camera);
        }

        modelReady = true;
        window.clearTimeout(failsafeId);
        fireReadyOnce();
      },
      undefined,
      () => {
        window.clearTimeout(failsafeId);
        fireReadyOnce();
      },
    );
  };

  loadModel();

  // Compute section offsetTops safely
  const getSectionTops = (): number[] => {
    return sectionIds.map((id) => {
      const el = document.getElementById(id);
      return el ? el.offsetTop : 0;
    });
  };

  const computeTargetPose = () => {
    const poses = isSmallScreen() ? SMALL_POSES : DESKTOP_POSES;
    const tops = getSectionTops();
    const yScroll = lenis ? lenis.scroll : window.scrollY;

    let seg = 0;
    if (yScroll >= tops[2]) seg = 2;
    else if (yScroll >= tops[1]) seg = 1;
    else seg = 0;

    const span = Math.max(1, tops[seg + 1] - tops[seg]);
    const u = clamp01((yScroll - tops[seg]) / span);
    const k = easeInOutCubic(clamp01((u - 0.04) / 0.68));

    const a = poses[seg];
    const b = poses[seg + 1];

    targetPose.x = a.x + (b.x - a.x) * k;
    targetPose.y = a.y + (b.y - a.y) * k;
    targetPose.h = a.h + (b.h - a.h) * k;
    targetPose.roll = a.roll + (b.roll - a.roll) * k;
    targetPose.pitch = a.pitch + (b.pitch - a.pitch) * k;

    if (yScroll > tops[3]) {
      targetPose.y -= (yScroll - tops[3]) / window.innerHeight;
    }
  };

  // Drag handlers
  const onPointerMove = (e: PointerEvent) => {
    if (!isDragging || e.pointerId !== activePointerId) return;
    const dx = e.clientX - lastPointerX;
    lastPointerX = e.clientX;
    spin.rotation.y += dx * 0.012;
    spinSpeed = dx * 0.012 * 60;
  };

  const onPointerUp = (e: PointerEvent) => {
    if (!isDragging || e.pointerId !== activePointerId) return;
    isDragging = false;
    if (dragTargetEl) {
      try {
        dragTargetEl.releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }
      dragTargetEl = null;
    }
    activePointerId = null;
  };

  window.addEventListener('pointermove', onPointerMove);
  window.addEventListener('pointerup', onPointerUp);
  window.addEventListener('pointercancel', onPointerUp);

  // Resize handler
  const onResize = () => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(w, h, false);
    updatePhraseLength();
  };
  window.addEventListener('resize', onResize);

  // Animation loop with software WebGL pacing
  let frameId = 0;
  let lastNow = performance.now();

  function afterDraw(cb: () => void) {
    const gl = renderer.getContext() as WebGL2RenderingContext;
    if (typeof gl.fenceSync !== 'function') {
      frameId = window.setTimeout(cb, 80);
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (disposed) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        frameId = window.setTimeout(cb, 80);
      }
    };
    frameId = window.setTimeout(poll, 5);
  }

  function tick(now: number) {
    if (disposed) return;

    const dt = Math.min(0.05, Math.max(0.001, (now - lastNow) / 1000));
    lastNow = now;

    if (lenis) {
      lenis.raf(now);
    }

    // Ribbon marquee continuous curve flow
    if (!reducedMotion && opts.ribbonTextPath && phraseLength > 0) {
      ribbonOffset -= 70 * dt;
      while (ribbonOffset <= -phraseLength) ribbonOffset += phraseLength;
      while (ribbonOffset > 0) ribbonOffset -= phraseLength;
      opts.ribbonTextPath.setAttribute('startOffset', `${ribbonOffset.toFixed(2)}px`);
    }

    // Pose interpolation
    computeTargetPose();
    const dampFactor = reducedMotion ? 1 : 1 - Math.exp(-dt * 7.5);
    currentPose.x += (targetPose.x - currentPose.x) * dampFactor;
    currentPose.y += (targetPose.y - currentPose.y) * dampFactor;
    currentPose.h += (targetPose.h - currentPose.h) * dampFactor;
    currentPose.roll += (targetPose.roll - currentPose.roll) * dampFactor;
    currentPose.pitch += (targetPose.pitch - currentPose.pitch) * dampFactor;

    // Opening rise offset (0.95 vh below hero pose)
    let riseOffsetY = 0;
    if (!reducedMotion) {
      if (riseStartTime === null) {
        riseOffsetY = 0.95;
      } else {
        const elapsed = now / 1000 - riseStartTime;
        if (elapsed < RISE_DELAY) {
          riseOffsetY = 0.95;
        } else if (elapsed < RISE_DELAY + RISE_DURATION) {
          const p = (elapsed - RISE_DELAY) / RISE_DURATION;
          riseOffsetY = 0.95 * (1 - easeOutCubic(p));
        } else {
          riseOffsetY = 0;
        }
      }
    }

    // Convert screen-space pose to world space
    const vh = 2 * Math.tan((FOV * DEG2RAD) / 2) * CAMERA_Z;
    const vw = vh * (window.innerWidth / window.innerHeight);

    const displayY = currentPose.y + riseOffsetY;
    place.position.set((currentPose.x - 0.5) * vw, -(displayY - 0.5) * vh, 0);
    place.scale.setScalar((currentPose.h * vh) / modelH);
    place.rotation.set(currentPose.pitch * DEG2RAD, 0, currentPose.roll * DEG2RAD);

    // Turntable spin + drag coast + arrow nudge
    if (modelReady) {
      if (!isDragging) {
        const targetSpeed = reducedMotion ? 0 : BASE_SPIN_SPEED;
        spinSpeed += (targetSpeed - spinSpeed) * (1 - Math.exp(-dt * 2.2));
        spin.rotation.y += spinSpeed * dt;
      }

      if (Math.abs(nudgeRemaining) > 0.0005) {
        const step = nudgeRemaining * (1 - Math.exp(-dt * 6));
        spin.rotation.y += step;
        nudgeRemaining -= step;
      }
    }

    renderer.render(scene, camera);

    if (isSoftwareGl) {
      afterDraw(() => tick(performance.now()));
    } else {
      frameId = requestAnimationFrame(tick);
    }
  }

  frameId = requestAnimationFrame(tick);

  return {
    nudge(dir: 1 | -1) {
      nudgeRemaining += dir * (Math.PI / 2);
    },
    startDrag(e: PointerEvent) {
      isDragging = true;
      activePointerId = e.pointerId;
      lastPointerX = e.clientX;
      dragTargetEl = e.currentTarget as HTMLElement;
      try {
        dragTargetEl.setPointerCapture(e.pointerId);
      } catch {
        // ignore
      }
    },
    scrollToSection(selector: string) {
      const target = document.querySelector(selector) as HTMLElement | null;
      if (!target) return;
      if (lenis && !reducedMotion) {
        lenis.scrollTo(target, { duration: 1.6 });
      } else {
        target.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth' });
      }
    },
    dispose() {
      disposed = true;
      window.clearTimeout(failsafeId);
      cancelAnimationFrame(frameId);
      window.clearTimeout(frameId);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
      window.removeEventListener('resize', onResize);
      canvas.removeEventListener('webglcontextlost', handleContextLost);
      lenis?.destroy();

      scene.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const mesh = obj as THREE.Mesh;
          mesh.geometry?.dispose();
          const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
          mats.forEach((m) => {
            const std = m as THREE.MeshStandardMaterial;
            std.map?.dispose();
            std.normalMap?.dispose();
            std.roughnessMap?.dispose();
            std.metalnessMap?.dispose();
            std.aoMap?.dispose();
            m.dispose();
          });
        }
      });
      envTex.dispose();
      renderer.dispose();
    },
  };
}
