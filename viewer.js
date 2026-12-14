import * as THREE from './engine.js';
import { GLTFLoader } from './engine.js';
import { MeshoptDecoder } from './engine.js';
import { RoomEnvironment } from './engine.js';

const { clamp, lerp, degToRad } = THREE.MathUtils;
// Y is up; the nose points along +X. Yaw zero shows the right flank.
const views = {
  'three-quarter': { yaw: 37, pitch: 12, zoom: 1 },
  side: { yaw: 0, pitch: 2, zoom: 1 },
  front: { yaw: 90, pitch: 6, zoom: 1 },
  detail: { yaw: 17, pitch: 10, zoom: 2.3 },
};

function release(root) {
  if (!root) return;
  root.removeFromParent();
  const resources = new Set(), bitmaps = new Set();
  root.traverse(node => {
    if (node.geometry) resources.add(node.geometry);
    if (!node.material) return;
    for (const mat of [node.material].flat()) {
      if (resources.has(mat)) continue;
      resources.add(mat);
      for (const item of Object.values(mat)) {
        if (!item?.isTexture) continue;
        resources.add(item);
        if (item.image?.close) bitmaps.add(item.image);
      }
    }
  });
  for (const resource of resources) resource.dispose();
  for (const image of bitmaps) image.close();
}

function paint(width, height, draw) {
  const surface = document.createElement('canvas');
  surface.width = width;
  surface.height = height;
  draw(surface.getContext('2d'));
  const texture = new THREE.CanvasTexture(surface);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function lightStudio(scene, renderer) {
  scene.background = paint(8, 512, ctx => {
    const ramp = ctx.createLinearGradient(0, 0, 0, 512);
    for (const [stop, color] of [
      [0, '#393939'], [.23, '#414141'], [.40, '#606060'],
      [.49, '#c6c6c6'], [.60, '#eeeeee'], [1, '#e1dfe0'],
    ]) ramp.addColorStop(stop, color);
    ctx.fillStyle = ramp;
    ctx.fillRect(0, 0, 8, 512);
  });
  const pmrem = new THREE.PMREMGenerator(renderer);
  const room = new RoomEnvironment();
  let reflections;
  try {
    reflections = pmrem.fromScene(room, .04, .1, 100, { size: 128 });
    scene.environment = reflections.texture;
  } finally {
    room.dispose();
    room.traverse(node => { if (node.isInstancedMesh) node.dispose(); });
    pmrem.dispose();
  }
  scene.environmentIntensity = .36;
  const key = new THREE.DirectionalLight(0xfffcf8, 1.85);
  const rim = new THREE.DirectionalLight(0xf1f6ff, 2.2);
  rim.position.set(-2, 2, -4);
  scene.add(key, key.target, rim, new THREE.HemisphereLight(0xffffff, 0xc8c8cd, .17));
  // Only the camera moves. Compute self-shadows once per bike, not per frame.
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.autoUpdate = false;
  key.castShadow = true;
  key.shadow.mapSize.set(1280, 1280);
  key.shadow.radius = 2.4;
  key.shadow.bias = -.00012;
  return {
    illuminate({ center, size, model }) {
      const span = size.length() * .52;
      key.target.position.copy(center);
      key.position.set(4, 7, 2).setLength(span * 2).add(center);
      key.shadow.normalBias = span * .0009;
      Object.assign(key.shadow.camera, {
        left: -span, right: span, top: span, bottom: -span, near: span * .9, far: span * 3.1,
      });
      key.shadow.camera.updateProjectionMatrix();
      model.traverse(node => {
        if (!node.isMesh) return;
        node.castShadow = !node.material.transparent;
        node.receiveShadow = true;
      });
      renderer.shadowMap.needsUpdate = true;
    },
    dispose() {
      key.shadow.dispose();
      reflections.dispose();
    },
  };
}

// A static matte with two contact patches avoids a shadow pass over millions
// of triangles on every movement. The GLB itself stays untouched.
function ground(center, size, contacts) {
  const map = paint(1024, 512, ctx => {
    const shade = (x, y, w, h, opacity) => {
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(w, h);
      const gradient = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
      gradient.addColorStop(0, `rgba(15, 13, 16, ${opacity})`);
      gradient.addColorStop(.48, `rgba(15, 13, 16, ${opacity * .43})`);
      gradient.addColorStop(1, 'rgba(15, 13, 16, 0)');
      ctx.fillStyle = gradient;
      ctx.fillRect(-1, -1, 2, 2);
      ctx.restore();
    };
    shade(480, 247, 480, 224, .18);
    shade(511, 256, 364, 99, .28);
    for (const point of contacts) {
      const x = 512 + 640 * (point.x - center.x) / size.x;
      const z = 256 + 640 * (point.z - center.z) / size.x;
      shade(x, z, 103, 50, .33);
      shade(x, z, 46, 26, .63);
      shade(x, z, 29, 15, .96);
    }
  });
  const plane = new THREE.Mesh(
    new THREE.PlaneGeometry(size.x * 1.6, size.x * .8),
    new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, toneMapped: false }),
  );
  plane.rotation.x = -Math.PI / 2;
  plane.position.copy(center);
  plane.position.y -= size.y * .5001;
  plane.renderOrder = -1;
  return plane;
}

// Build a small conservative outline once. A single axis-aligned box would
// leave large empty corners above the wheels, especially in the 3/4 view.
function measure(model) {
  const box = new THREE.Box3().setFromObject(model);
  const center = box.getCenter(new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3());
  if (!Number.isFinite(size.length()) || size.x <= 0 || size.y <= 0) {
    throw new Error('Empty or invalid motorcycle bounds');
  }
  const cells = new Map(), p = new THREE.Vector3();
  const wheels = [new THREE.Box3(), new THREE.Box3()];
  model.traverse(node => {
    if (!node.isMesh) return;
    const positions = node.geometry.attributes.position;
    for (let i = 0; i < positions.count; i++) {
      p.fromBufferAttribute(positions, i).applyMatrix4(node.matrixWorld);
      const x = Math.floor(24 * (p.x - box.min.x) / size.x);
      const y = Math.floor(12 * (p.y - box.min.y) / size.y);
      const key = 32 * y + x;
      if (!cells.has(key)) cells.set(key, new THREE.Box3());
      cells.get(key).expandByPoint(p);
      if (p.y < box.min.y + .008 * size.y) wheels[Number(p.x > center.x)].expandByPoint(p);
    }
  });
  const points = [];
  for (const { min, max } of cells.values()) {
    for (const x of [min.x, max.x]) for (const y of [min.y, max.y]) for (const z of [min.z, max.z]) {
      points.push(new THREE.Vector3(x, y, z).sub(center));
    }
  }
  if (!points.length) throw new Error('No motorcycle geometry');
  const contacts = wheels.filter(wheel => !wheel.isEmpty()).map(wheel => wheel.getCenter(new THREE.Vector3()));
  return { model, center, size, points, floor: ground(center, size, contacts) };
}

function frame(camera, bike, pose) {
  const axis = new THREE.Vector3().setFromSphericalCoords(1, degToRad(90 - pose.pitch), degToRad(pose.yaw));
  const right = new THREE.Vector3().crossVectors(camera.up, axis).normalize();
  const up = new THREE.Vector3().crossVectors(axis, right);
  // Solve the four frustum planes for distance AND screen-space centering.
  // This includes perspective, not just projected width and height.
  const sy = Math.tan(degToRad(camera.fov / 2)) * .84;
  const sx = sy * camera.aspect;
  let left = -Infinity, top = -Infinity, bottom = -Infinity, east = -Infinity;
  for (const point of bike.points) {
    const z = point.dot(axis), x = point.dot(right), y = point.dot(up);
    left = Math.max(left, z * sx - x);
    east = Math.max(east, z * sx + x);
    bottom = Math.max(bottom, z * sy - y);
    top = Math.max(top, z * sy + y);
  }
  const distance = Math.max((left + east) / (2 * sx), (top + bottom) / (2 * sy));
  const target = bike.center.clone()
    .addScaledVector(right, (east - left) / 2)
    .addScaledVector(up, (top - bottom) / 2);
  camera.position.copy(target).addScaledVector(axis, distance);
  camera.lookAt(target);
  camera.zoom = pose.zoom;
  camera.near = Math.max(bike.size.x * .01, distance - bike.size.length());
  camera.far = distance + bike.size.length() * 2;
  camera.updateProjectionMatrix();
}

export async function createViewer(canvas) {
  if (!MeshoptDecoder.supported) throw new Error('Meshopt decoding unavailable');
  await MeshoptDecoder.ready;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false });
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = .78;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(32);
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  let bike, pending, animation, ticket, studio, disposed = false;
  let pose = { ...views['three-quarter'] };
  const events = new AbortController();
  const pointers = new Map();
  const previousTouch = canvas.style.touchAction;
  const observer = new ResizeObserver(resize);

  function invalidate() {
    if (!disposed && bike && !ticket) ticket = requestAnimationFrame(draw);
  }

  function draw(time) {
    ticket = undefined;
    if (disposed || !bike) return;
    if (animation) {
      const { from, to, start } = animation;
      const t = reduced.matches ? 1 : clamp((time - start) / 420, 0, 1);
      const ease = t * t * (3 - 2 * t);
      for (const key of ['yaw', 'pitch', 'zoom']) pose[key] = lerp(from[key], to[key], ease);
      if (t < 1) invalidate();
      else animation = null;
    }
    frame(camera, bike, pose);
    scene.background.offset.y = clamp((12 - pose.pitch) / 40, -.65, .16);
    renderer.render(scene, camera);
  }

  function resize() {
    if (disposed) return;
    // The poster may still be covering a hidden canvas during the first frame.
    const width = canvas.clientWidth || canvas.parentElement?.clientWidth || 640;
    const height = canvas.clientHeight || canvas.parentElement?.clientHeight || width * 9 / 16;
    const dpr = Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(2304000 / (width * height)));
    camera.aspect = width / height;
    renderer.setSize(Math.max(1, Math.round(width * dpr)), Math.max(1, Math.round(height * dpr)), false);
    invalidate();
  }

  function setView(name) {
    if (disposed || !Object.hasOwn(views, name)) return;
    const to = { ...views[name] };
    to.yaw += 360 * Math.round((pose.yaw - to.yaw) / 360);
    animation = null;
    if (!bike || reduced.matches) pose = to;
    else if (Object.keys(to).some(key => to[key] !== pose[key])) {
      animation = { from: { ...pose }, to, start: performance.now() };
    }
    invalidate();
  }

  function zoomBy(factor) {
    animation = null;
    pose.zoom = clamp(pose.zoom * factor, .72, 4.5);
    invalidate();
  }

  function move(event) {
    const point = pointers.get(event.pointerId);
    if (!point) return;
    animation = null;
    const next = new THREE.Vector2(event.clientX, event.clientY);
    if (pointers.size === 2) {
      const [a, b] = pointers.values();
      const other = point === a ? b : a;
      zoomBy(Math.max(1, next.distanceTo(other)) / Math.max(1, point.distanceTo(other)));
    } else {
      const speed = 180 / Math.max(200, Math.min(canvas.clientWidth, canvas.clientHeight));
      pose.yaw -= (next.x - point.x) * speed;
      pose.pitch = clamp(pose.pitch + (next.y - point.y) * speed, 1, 76);
      invalidate();
    }
    point.copy(next);
  }

  function clearModel() {
    cancelAnimationFrame(ticket);
    ticket = animation = undefined;
    for (const id of pointers.keys()) if (canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id);
    pointers.clear();
    if (bike) {
      release(bike.model);
      release(bike.floor);
      bike = undefined;
      renderer.renderLists.dispose();
    }
  }

  async function load(url, progress) {
    if (disposed) throw new DOMException('Viewer disposed', 'AbortError');
    pending?.abort();
    const request = pending = new AbortController();
    const { signal } = request;
    clearModel();
    let model;
    try {
      const response = await fetch(url, { signal });
      if (!response.ok) throw new Error(`Model HTTP ${response.status}`);
      const length = Number(response.headers.get('Content-Length'));
      let bytes;
      if (response.body && length > 0 && length < 64e6 && !response.headers.get('Content-Encoding')) {
        const buf = new Uint8Array(length);
        const reader = response.body.getReader();
        let offset = 0;
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          buf.set(value, offset);
          offset += value.length;
          progress?.(Math.floor(100 * offset / length));
        }
        if (offset !== length) throw new Error('Incomplete model');
        bytes = buf.buffer;
      } else {
        bytes = await response.arrayBuffer();
      }
      progress?.(100);
      signal.throwIfAborted();
      // GLTFLoader otherwise swallows a failed texture decode and shows a
      // partially untextured mesh. Keep this failure local to this load.
      const manager = new THREE.LoadingManager();
      let textureError;
      manager.onError = source => {
        if (source.startsWith('blob:')) URL.revokeObjectURL(source);
        textureError = new Error('Model texture decode failed');
      };
      const loader = new GLTFLoader(manager).setMeshoptDecoder(MeshoptDecoder);
      const gltf = await loader.parseAsync(bytes, new URL('.', response.url || new URL(url, document.baseURI)).href);
      model = gltf.scene;
      signal.throwIfAborted();
      if (textureError) throw textureError;
      if (renderer.getContext().isContextLost()) throw new Error('WebGL context lost');
      bike = measure(model);
      model = null; // ownership passes to clearModel
      scene.add(bike.floor, bike.model);
      studio.illuminate(bike);
      pose = { ...views['three-quarter'] };
      draw(performance.now());
      if (renderer.getContext().isContextLost()) throw new Error('WebGL context lost');
    } catch (error) {
      release(model);
      if (pending === request) clearModel();
      signal.throwIfAborted();
      throw error;
    } finally {
      if (pending === request) pending = undefined;
    }
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    pending?.abort();
    events.abort();
    observer.disconnect();
    clearModel();
    canvas.style.touchAction = previousTouch;
    scene.background?.dispose();
    studio?.dispose();
    // The next bike may reuse this exact WebGL2 context. Clear pixel-store
    // state, notably UNPACK_FLIP_Y_WEBGL, before 3D textures are allocated.
    if (!renderer.getContext().isContextLost()) renderer.resetState();
    renderer.dispose();
  }

  try {
    resize();
    studio = lightStudio(scene, renderer);
    canvas.style.touchAction = 'none';
    const { signal } = events;
    observer.observe(canvas);
    window.addEventListener('resize', resize, { signal });
    canvas.addEventListener('pointerdown', event => {
      if (!bike || pointers.size >= 2 || event.button !== 0) return;
      canvas.setPointerCapture(event.pointerId);
      pointers.set(event.pointerId, new THREE.Vector2(event.clientX, event.clientY));
    }, { signal });
    canvas.addEventListener('pointermove', move, { signal });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
      canvas.addEventListener(type, event => pointers.delete(event.pointerId), { signal });
    }
    canvas.addEventListener('wheel', event => {
      if (!bike) return;
      event.preventDefault();
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? canvas.clientHeight : 1;
      zoomBy(Math.exp(clamp(-event.deltaY * unit * .0016, -1, 1)));
    }, { passive: false, signal });
    canvas.addEventListener('keydown', event => {
      if (!bike || event.altKey || event.ctrlKey || event.metaKey) return;
      const key = event.key;
      if (!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','+','=','-','Home'].includes(key)) return;
      event.preventDefault();
      animation = null;
      if (key === 'Home') setView('three-quarter');
      else if (key === '-' || key === '+' || key === '=') zoomBy(key === '-' ? 1/1.15 : 1.15);
      else {
        if (key === 'ArrowLeft') pose.yaw -= 8;
        if (key === 'ArrowRight') pose.yaw += 8;
        if (key === 'ArrowUp') pose.pitch = Math.min(80, pose.pitch+5);
        if (key === 'ArrowDown') pose.pitch = Math.max(0, pose.pitch-5);
        invalidate();
      }
    }, { signal });
    return { load, setView, dispose };
  } catch (error) {
    dispose();
    throw error;
  }
}

