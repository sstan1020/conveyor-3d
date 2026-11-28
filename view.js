// 3D picture only: it reads the world from sim.js and draws it. It never moves a box by itself.
import * as THREE from './lib/three.module.min.js';
import { OrbitControls } from './lib/OrbitControls.js';
import { findConveyor, pathLength, poseOnPath, boxPose } from './sim.js';

const BELT_TOP = 0.8;    // height of the belt surface
const BELT_WIDTH = 1.0;

export function createView(container, world) {
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xdfe6ee);
  const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 300);

  addLights(scene);
  addFloor(scene);

  // everything the camera has to keep in sight
  const important = new THREE.Box3();
  const stopBars = new Map();
  for (const conveyor of world.conveyors) {
    const model = buildConveyor(conveyor);
    scene.add(model);
    important.expandByObject(model);

    const end = poseOnPath(conveyor.path, pathLength(conveyor.path) + 0.05);
    const bar = block(0.08, 0.34, BELT_WIDTH, 0xd9362b);
    bar.position.set(end.x, 0, end.z);
    bar.rotation.y = -end.angle;
    scene.add(bar);
    stopBars.set(conveyor.id, bar);
  }
  important.max.y = BELT_TOP + 0.8;   // room for a box on the belt

  const boxModels = new Map();    // box id -> its 3D model
  const boxShapes = new Map();    // box size -> one model to copy from

  // one model per box: made when the box appears, removed when it is gone
  function matchBoxModels(boxes) {
    const present = new Set();
    for (const box of boxes) {
      present.add(box.id);
      if (boxModels.has(box.id)) continue;
      if (!boxShapes.has(box.size)) boxShapes.set(box.size, buildBox(box.size));
      const model = boxShapes.get(box.size).clone();
      boxModels.set(box.id, model);
      scene.add(model);
    }
    for (const [id, model] of boxModels) {
      if (present.has(id)) continue;
      scene.remove(model);
      boxModels.delete(id);
    }
  }

  // fingers: one drags to turn, two pinch to zoom (mouse: drag and wheel)
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.enablePan = false;                      // the line cannot be pushed out of sight
  controls.maxPolarAngle = Math.PI / 2 - 0.1;      // never under the floor
  controls.minDistance = 3;
  let userHasMoved = false;
  controls.addEventListener('start', () => { userHasMoved = true; });

  let wasTall = null;
  function resize() {
    const width = container.clientWidth;
    const height = container.clientHeight;
    renderer.setSize(width, height);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();

    const tall = camera.aspect < 1;
    // keep the viewer's own angle, unless the phone was turned
    if (userHasMoved && tall === wasTall) return;
    userHasMoved = false;
    wasTall = tall;
    const distance = fitCamera(camera, important, controls.target);
    controls.maxDistance = distance * 2.5;
    controls.update();
  }
  window.addEventListener('resize', resize);
  resize();

  return {
    camera,
    draw(worldNow) {
      // stop bar: up when it holds, down under the belt surface when it lets boxes pass
      for (const conveyor of worldNow.conveyors) {
        stopBars.get(conveyor.id).position.y = conveyor.stopper.closed ? BELT_TOP + 0.13 : BELT_TOP - 0.19;
      }
      matchBoxModels(worldNow.boxes);
      for (const box of worldNow.boxes) {
        const pose = boxPose(findConveyor(worldNow, box.conveyorId), box.s, box.size);
        const model = boxModels.get(box.id);
        model.position.set(pose.x, BELT_TOP + box.size / 2, pose.z);
        model.rotation.y = -pose.angle;
      }
      controls.update();
      renderer.render(scene, camera);
    },
  };
}

// Stand just far enough back that the whole line fits, on a wide PC screen and on a tall phone.
function fitCamera(camera, area, target) {
  const tall = camera.aspect < 1;
  const turn = THREE.MathUtils.degToRad(tall ? -72 : -25);   // tall screen: look more along the line
  const lift = THREE.MathUtils.degToRad(tall ? 44 : 36);
  const toCamera = new THREE.Vector3(
    Math.sin(turn) * Math.cos(lift),
    Math.sin(lift),
    Math.cos(turn) * Math.cos(lift),
  );
  const right = new THREE.Vector3(0, 1, 0).cross(toCamera).normalize();
  const up = toCamera.clone().cross(right);

  area.getCenter(target);
  const tanUp = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  const tanSide = tanUp * camera.aspect;

  // each corner of the area needs its own minimum distance; the largest one wins
  let distance = 0;
  for (const x of [area.min.x, area.max.x]) {
    for (const y of [area.min.y, area.max.y]) {
      for (const z of [area.min.z, area.max.z]) {
        const corner = new THREE.Vector3(x, y, z).sub(target);
        const near = corner.dot(toCamera);
        distance = Math.max(
          distance,
          near + Math.abs(corner.dot(right)) / tanSide,
          near + Math.abs(corner.dot(up)) / tanUp,
        );
      }
    }
  }
  distance *= 1.1;   // some free edge

  camera.position.copy(target).addScaledVector(toCamera, distance);
  camera.lookAt(target);
  return distance;
}

function addLights(scene) {
  scene.add(new THREE.HemisphereLight(0xffffff, 0x7d8797, 1.4));

  const sun = new THREE.DirectionalLight(0xffffff, 1.8);
  sun.position.set(4, 10, 6);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.normalBias = 0.03;    // no wavy shadow stripes on the box tops
  Object.assign(sun.shadow.camera, { left: -10, right: 10, top: 10, bottom: -10, near: 1, far: 30 });
  scene.add(sun);
}

function addFloor(scene) {
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(80, 80),
    new THREE.MeshStandardMaterial({ color: 0xc2cad4, roughness: 0.95 }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);

  const grid = new THREE.GridHelper(80, 80, 0xaab4c1, 0xaab4c1);
  grid.position.y = 0.002;
  scene.add(grid);
}

function solid(geometry, color) {
  const mesh = new THREE.Mesh(
    geometry,
    new THREE.MeshStandardMaterial({ color, roughness: 0.65, side: THREE.DoubleSide }),
  );
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

// one cuboid with shadow
function block(width, height, depth, color) {
  return solid(new THREE.BoxGeometry(width, height, depth), color);
}

// A bar with a rectangular cross section that follows the path.
// side = how far from the middle line, bottom and top = heights.
function barAlongPath(path, side, width, bottom, top, color) {
  const length = pathLength(path);
  const steps = Math.ceil(length / 0.08);

  // four corners of the cross section at every step
  const rings = [];
  for (let i = 0; i <= steps; i++) {
    const pose = poseOnPath(path, (length * i) / steps);
    const corner = (offset, height) => [
      pose.x - Math.sin(pose.angle) * offset,
      height,
      pose.z + Math.cos(pose.angle) * offset,
    ];
    rings.push([
      corner(side - width / 2, bottom),
      corner(side + width / 2, bottom),
      corner(side + width / 2, top),
      corner(side - width / 2, top),
    ]);
  }

  const points = [];
  const face = (a, b, c, d) => points.push(...a, ...b, ...c, ...a, ...c, ...d);
  for (let i = 0; i < steps; i++) {
    for (let k = 0; k < 4; k++) {
      face(rings[i][k], rings[i][(k + 1) % 4], rings[i + 1][(k + 1) % 4], rings[i + 1][k]);
    }
  }
  face(...rings[0]);
  face(...rings[steps]);

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  geometry.computeVertexNormals();
  return solid(geometry, color);
}

function buildConveyor(conveyor) {
  const path = conveyor.path;
  const model = new THREE.Group();

  model.add(barAlongPath(path, 0, BELT_WIDTH, BELT_TOP - 0.1, BELT_TOP, 0x333a44));               // belt
  model.add(barAlongPath(path, 0, BELT_WIDTH + 0.08, BELT_TOP - 0.26, BELT_TOP - 0.1, 0x2f6fb5));  // frame
  for (const side of [-1, 1]) {
    model.add(barAlongPath(path, side * (BELT_WIDTH / 2 + 0.03), 0.06, BELT_TOP - 0.04, BELT_TOP + 0.08, 0xdde3ea));
  }

  const length = pathLength(path);
  const legHeight = BELT_TOP - 0.26;
  const pairs = Math.round(length / 1.7) + 1;
  for (let i = 0; i < pairs; i++) {
    const pose = poseOnPath(path, 0.15 + (i * (length - 0.3)) / (pairs - 1));
    for (const side of [-1, 1]) {
      const offset = side * (BELT_WIDTH / 2 - 0.08);
      const leg = block(0.1, legHeight, 0.1, 0x6b7584);
      leg.position.set(pose.x - Math.sin(pose.angle) * offset, legHeight / 2, pose.z + Math.cos(pose.angle) * offset);
      leg.rotation.y = -pose.angle;
      model.add(leg);
    }
  }
  return model;
}

function buildBox(size) {
  const model = block(size, size, size, 0xe0953f);
  const edges = new THREE.LineSegments(
    new THREE.EdgesGeometry(model.geometry),
    new THREE.LineBasicMaterial({ color: 0x5e3608 }),
  );
  model.add(edges);
  return model;
}
