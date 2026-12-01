// 3D picture only: it reads the world from sim.js and draws it. It never moves a box by itself.
import * as THREE from './lib/three.module.min.js';
import { OrbitControls } from './lib/OrbitControls.js';
import { BEAM_REACH, SWITCH_EYE_BEFORE, pathLength, poseOnPath, boxPose } from 'app/sim';

const BELT_TOP = 0.8;    // height of the belt surface
const BELT_WIDTH = 1.0;
const BUTTON_STRIP = 80;     // pixels at the bottom covered by the buttons
const PATH_LINE = 0xffd23f;  // colour of the path line
const PATH_LINE_WIDTH = 0.045;
const MARK_THICKNESS = 0.03;  // line width of a flat frame on the belt
const HIT_COLOUR = 0xd9362b; // a box that has hit another one
const RUNNING = 0x2f6fb5;    // frame colour of a running conveyor
const STANDING = 0x8d97a6;
const SELECTED = 0xff9f1a;   // frame of the part being edited
const EYE_ON = 0x19d267;     // light beam of a blocked photo eye
const EYE_OFF = 0xc9453c;
const READER_OFF = 0x3b82c4; // beam of a box reader that sees nothing
const SWITCH_ON = '#ff9f1a';  // name plate of a divert switch that sends the next box off
// box colours by the number a box reader tells: [body, edges]
const BOX_LOOKS = { 1: [0xd9453a, 0x6d150e], 2: [0x3a7bd0, 0x10335f], 3: [0x4ca34c, 0x1a4a1a], 4: [0xf0c419, 0x7a5f00],
  5: [0x9b59d0, 0x4b1f70], 6: [0x22b3c2, 0x0b5560] };
const RAIL = 0xdde3ea;       // side rails of the line belt
// a colour of its own (a number of 24 bits) with darker edges, or the look of a box colour number
const darker = (colour) => new THREE.Color(colour).multiplyScalar(0.35).getHex();
const lookOf = (box) => (box.paint !== undefined ? [box.paint, darker(box.paint)] : BOX_LOOKS[box.colour]);
// rails of a side belt: a box colour number, or a colour of its own
const railColour = (rail) => (rail === undefined ? RAIL : BOX_LOOKS[rail]?.[0] ?? rail);

// coveredTop: how many pixels at the top a tall screen has covered by the card
// The small pictures with writing (name plates, box labels) stay in normal memory, not in the
// graphics card: after a reset of the graphics card (another heavy 3D program, a driver update)
// the 3D drawing sends them again. Kept in the card, they came back black or empty.
const KEPT_IN_MEMORY = { willReadFrequently: true };

export function createView(container, world, coveredTop = () => 0) {
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xdfe6ee);
  const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 300);

  const sun = addLights(scene);
  addFloor(scene);

  const important = new THREE.Box3();    // everything the camera has to keep in sight
  const frames = new Map();    // motor id -> material of its frame
  const beams = new Map();     // sensor id -> { beam, posts }: the materials that change colour
  const switches = [];         // divert switches: { name, plain, turned } name plates
  let machine = null;          // everything that belongs to one machine, replaced as a whole

  function buildMachine() {
    machine = new THREE.Group();
    scene.add(machine);
    important.makeEmpty();
    frames.clear();
    beams.clear();
    switches.length = 0;
    const taken = takenPlaces(world);
    for (const conveyor of world.conveyors) {
      const { model, frame } = buildConveyor(world.path, conveyor, taken);
      machine.add(model);
      important.expandByObject(model);
      // a conveyor takes the frame colour of its motor (normally the motor with its own name)
      if (frame) frames.set(conveyor.id, { material: frame, motor: conveyor.motor ?? conveyor.id });
    }
    important.max.y = BELT_TOP + 0.8;    // room for a box on the belt
    aimSun(sun, important);

    if (world.stopPlate !== false) {
      const endPose = poseOnPath(world.path, pathLength(world.path) + 0.045);
      const stopPlate = block(0.08, 0.34, BELT_WIDTH, 0xd9362b);
      stopPlate.position.set(endPose.x, BELT_TOP + 0.13, endPose.z);
      stopPlate.rotation.y = -endPose.angle;
      machine.add(stopPlate);
    }

    // signs that say where boxes go, e.g. 出口 1 beyond the end of its belt; they are no part of
    // the framing of the view
    for (const sign of world.signs ?? []) {
      const plate = namePlate(sign.text, sign.colour, true);
      plate.position.set(...beside(poseOnPath(sign.path ?? world.path, sign.at), 0, BELT_TOP + sign.lift));
      machine.add(plate);
    }

    for (const sensor of world.sensors) {
      const { model, ...parts } = buildSensor(sensor.path ?? world.path, sensor);
      machine.add(model);
      beams.set(sensor.id, parts);
    }
    for (const reader of world.readers ?? []) {
      const { model, ...parts } = buildSensor(reader.path ?? world.path, reader, true);
      machine.add(model);
      beams.set(reader.id, parts);
    }
    for (const divert of world.diverts ?? []) {
      // the eye just before the parting place, named like the switch
      const { model, plate, ...parts } = buildSensor(world.path, { id: divert.name, at: divert.leaveS - SWITCH_EYE_BEFORE });
      machine.add(model);
      beams.set(`${divert.name}_At`, parts);
      // the switch shows on its name plate: orange while the next box turns off
      const turned = namePlate(divert.name, SWITCH_ON);
      turned.position.copy(plate.position);
      model.add(turned);
      switches.push({ name: divert.name, plain: plate, turned });
      if (divert.stopPlate) {
        const endPose = poseOnPath(divert.way, pathLength(divert.way) + 0.045);
        const plate = block(0.08, 0.34, BELT_WIDTH, 0xd9362b);
        plate.position.set(endPose.x, BELT_TOP + 0.13, endPose.z);
        plate.rotation.y = -endPose.angle;
        machine.add(plate);
      }
    }
  }
  buildMachine();

  const boxModels = new Map();    // box id -> its 3D model
  const boxShapes = new Map();    // box length and width -> one model to copy from
  const hitMaterial = new THREE.MeshStandardMaterial({ color: HIT_COLOUR, roughness: 0.65 });
  let leaving = [];               // boxes being lifted off the line

  // one model per box: made when the box appears, lifted away when it is gone
  function matchBoxModels(boxes) {
    const present = new Set();
    for (const box of boxes) {
      present.add(box.id);
      if (boxModels.has(box.id)) continue;
      const width = box.width ?? box.size;
      const shape = `${box.size}x${width}x${box.paint ?? box.colour ?? 0}`;
      if (!boxShapes.has(shape)) boxShapes.set(shape, buildBox(box.size, width, lookOf(box)));
      const model = boxShapes.get(shape).clone();
      if (box.dest || box.text) {    // its information, written on top
        const label = buildLabel(box, width);
        model.add(label);
        model.userData.label = label;
      }
      boxModels.set(box.id, model);
      scene.add(model);
    }
    for (const [id, model] of boxModels) {
      if (present.has(id)) continue;
      boxModels.delete(id);
      leaving.push({ model, since: performance.now(), height: model.position.y });
    }
  }

  // a label has its own picture and a hit frame its own bars: given back when the box is gone
  function forget(model) {
    const { label, frame } = model.userData;
    if (label) {
      label.geometry.dispose();
      label.material.map.dispose();
      label.material.dispose();
    }
    frame?.traverse((bar) => { bar.geometry?.dispose(); bar.material?.dispose(); });
  }

  function liftLeavingBoxes() {
    leaving = leaving.filter(({ model, since, height }) => {
      const part = (performance.now() - since) / 450;
      if (part >= 1) {
        scene.remove(model);
        forget(model);
        return false;
      }
      model.position.y = height + part * 1.1;
      model.scale.setScalar(1 - part * 0.85);
      return true;
    });
  }

  // Flat frames on the belt, e.g. booked places. world.marks: { from, to (metres along path),
  // width, colour, path, lift }. The same few bars are moved and stretched, nothing is rebuilt.
  const markPool = [];
  const markShape = new THREE.BoxGeometry(1, 0.004, 1);
  const markColours = new Map();
  function drawMarks(worldNow) {
    const marks = worldNow.marks ?? [];
    while (markPool.length < marks.length) {
      const frame = new THREE.Group();
      for (let i = 0; i < 4; i++) frame.add(new THREE.Mesh(markShape));
      scene.add(frame);
      markPool.push(frame);
    }
    markPool.forEach((frame, i) => {
      const mark = marks[i];
      frame.visible = Boolean(mark) && mark.to > mark.from;
      if (!frame.visible) return;
      const length = mark.to - mark.from;
      const pose = poseOnPath(mark.path ?? worldNow.path, (mark.from + mark.to) / 2);    // meant for straight belt
      frame.position.set(pose.x, BELT_TOP + 0.008 + (mark.lift ?? 0), pose.z);
      frame.rotation.y = -pose.angle;
      if (!markColours.has(mark.colour)) markColours.set(mark.colour, new THREE.MeshBasicMaterial({ color: mark.colour }));
      const [oneSide, otherSide, frontEnd, rearEnd] = frame.children;
      for (const bar of frame.children) bar.material = markColours.get(mark.colour);
      for (const [bar, across] of [[oneSide, 1], [otherSide, -1]]) {
        bar.scale.set(length, 1, MARK_THICKNESS);
        bar.position.set(0, 0, (across * mark.width) / 2);
      }
      for (const [bar, along] of [[frontEnd, 1], [rearEnd, -1]]) {
        bar.scale.set(MARK_THICKNESS, 1, mark.width + MARK_THICKNESS);
        bar.position.set((along * (length - MARK_THICKNESS)) / 2, 0, 0);
      }
    });
  }

  // fingers: one drags to turn, two pinch to zoom and drag to move
  // mouse: left drag turns, right drag (or Shift + left drag) moves, wheel zooms
  const controls = new OrbitControls(camera, renderer.domElement);
  // Drawing is the costly part, so a picture that would look the same is not drawn again.
  // stale: the size or the middle of the picture changed. shownKey: what the last drawing showed.
  let stale = true;
  let shownKey = '';
  let shownAt = 0;
  const AT_LEAST_EVERY = 1000;    // milliseconds: drawn anyway, should a change ever go unnoticed
  controls.enableDamping = true;
  controls.screenSpacePanning = false;             // moving slides over the floor, like a map
  controls.maxPolarAngle = Math.PI / 2 - 0.1;      // never under the floor
  controls.minDistance = 3;
  let userHasMoved = false;
  controls.addEventListener('start', () => { userHasMoved = true; });

  // pixels covered by buttons or a panel; a catalogue picture has nothing over it
  const strip = () => world.bottomStrip ?? BUTTON_STRIP;
  const side = () => world.rightStrip ?? 0;
  let wasTall = null;
  function resize() {
    const width = container.clientWidth;
    const height = container.clientHeight;
    renderer.setSize(width, height);
    camera.aspect = width / height;
    const tall = camera.aspect < 1;
    aim(width, height);

    // keep the viewer's own angle, unless the phone was turned
    if (userHasMoved && tall === wasTall) return;
    userHasMoved = false;
    wasTall = tall;
    fit();
  }

  // a short phone: the card covers so much that a part of the line would be behind it
  const crowded = (height) => world.topStrip === undefined && camera.aspect < 1 && coveredTop() > height * 0.4;

  // places the middle of the picture in the part of the screen that is not covered
  function aim(width, height) {
    let down;
    if (world.topStrip !== undefined) {
      down = world.topStrip / 2;    // exactly between the covered top and the covered bottom
    } else if (crowded(height)) {
      down = coveredTop() * 0.38;    // a little high: the near end of the line looks longer
    } else {
      // the buttons cover the bottom strip: move the picture up by half of it. On a tall screen the
      // card covers the top, so the picture goes down again by a quarter of that. Its size stays.
      down = camera.aspect < 1 ? Math.min(coveredTop(), height * 0.35) / 4 : 0;
    }
    camera.setViewOffset(width, height, side() / 2, strip() / 2 - down, width, height);
    camera.updateProjectionMatrix();
    stale = true;
  }

  // everything on the picture that can change, in one line: the same line = the same picture
  function pictureKey() {
    // The camera is read here itself: the controls' own 'change' event keeps quiet about the small
    // last steps of the glide after a turn, which together are more than a pixel
    const { position: eye, quaternion: look } = camera;
    // (9 places: thin floor lines and shadow edges change with the smallest move of the camera)
    let key = [eye.x, eye.y, eye.z, look.x, look.y, look.z, look.w].map((v) => v.toFixed(9)).join();
    for (const { material } of frames.values()) key += `,${material.color.getHex()}`;
    for (const { beam, posts } of beams.values()) key += `,${beam.color.getHex()},${posts[0].color.getHex()}`;
    for (const { turned } of switches) key += turned.visible ? 'T' : 'F';
    for (const [id, { position, rotation, userData }] of boxModels) {
      key += `;${id},${position.x.toFixed(4)},${position.z.toFixed(4)},${rotation.y.toFixed(4)},${userData.hit ? 1 : 0}`;
    }
    for (const mark of markPool) {
      if (!mark.visible) continue;
      const [longBar, , endBar] = mark.children;
      const { x, y, z } = mark.position;
      key += `|${x.toFixed(4)},${y.toFixed(4)},${z.toFixed(4)},${mark.rotation.y.toFixed(4)},${longBar.scale.x.toFixed(4)},${endBar.scale.z.toFixed(4)},${longBar.material.color.getHex()}`;
    }
    return key;
  }

  // the part of the screen the line may use: [height, width] as shares of the whole
  function freeShare() {
    const height = container.clientHeight;
    const width = container.clientWidth;
    // on a crowded phone half the card is enough: seen from this angle the line is narrow at its far
    // end, and shrinking by the whole card would make it too small to see
    const cut = world.topStrip ?? (crowded(height) ? coveredTop() / 2 : 0);
    return [Math.max(0.2, (height - strip() - cut) / height), (width - side()) / width];
  }

  // stand back far enough to see the whole line; direction: keep this viewing angle; zoom: 1 = the
  // line just fits, less = from farther away, more = closer
  function fit(direction, zoom) {
    const [freeHeight, freeWidth] = freeShare();
    const toCamera = direction ?? startDirection(camera, world);
    const distance = fitDistance(camera, important, toCamera, freeHeight, freeWidth);
    const share = zoom ?? (camera.aspect < 1 ? world.tallZoom : world.wideZoom) ?? 1;
    important.getCenter(controls.target);
    camera.position.copy(controls.target).addScaledVector(toCamera, distance / share);
    camera.lookAt(controls.target);
    controls.maxDistance = Math.max(distance * 2.5, (distance / share) * 1.2);
    // the point looked at stays within half the size of the line, so the line cannot be moved out of reach
    controls.cursor.copy(controls.target);
    controls.maxTargetRadius = important.getSize(new THREE.Vector3()).length() / 2;
    controls.update();
  }
  // the zoom of the view now, against the distance at which the line just fits at this angle
  function zoomNow() {
    const [freeHeight, freeWidth] = freeShare();
    const toCamera = camera.position.clone().sub(controls.target);
    const away = toCamera.length();
    return fitDistance(camera, important, toCamera.divideScalar(away), freeHeight, freeWidth) / away;
  }
  window.addEventListener('resize', resize);
  resize();

  return {
    camera,
    boxModels,
    // the angle of the view in degrees: x looks down or up, y turns round, z leans (stays 0)
    angles() {
      const euler = new THREE.Euler().setFromQuaternion(camera.quaternion, 'YXZ');
      const degrees = (radians) => Math.round(THREE.MathUtils.radToDeg(radians)) + 0;
      return { x: degrees(euler.x), y: degrees(euler.y), z: degrees(euler.z) };
    },
    // the zoom in percent: 100 = the whole line just fits at the angle now
    zoom: () => Math.round(zoomNow() * 100),
    // for checking: the colours a photo eye or reader shows now, [beam, first post]
    sensorColours: () => Object.fromEntries([...beams].map(([id, { beam, posts }]) => [id, [beam.color.getHex(), posts[0].color.getHex()]])),
    // takes the picture away again (used when a scene is built anew)
    dispose() {
      window.removeEventListener('resize', resize);
      controls.dispose();
      renderer.dispose();
      renderer.forceContextLoss();    // a browser allows only a few 3D drawings at once
      renderer.domElement.remove();
    },
    // the picture as a PNG; call it straight after draw()
    picture() {
      renderer.render(scene, camera);    // a PNG can only be taken in the same step as a drawing
      return renderer.domElement.toDataURL('image/png');
    },
    // for checking: how many pictures have been drawn so far
    drawings: () => renderer.info.render.frame,
    // shows another machine; a viewer who has turned the picture keeps that angle
    setWorld(next) {
      scene.remove(machine);
      machine.traverse((part) => {
        part.geometry?.dispose();
        if (part.material) { part.material.map?.dispose(); part.material.dispose(); }
      });
      for (const model of boxModels.values()) { scene.remove(model); forget(model); }
      boxModels.clear();
      for (const { model } of leaving) { scene.remove(model); forget(model); }
      leaving = [];
      world = next;
      buildMachine();
      this.refit();
    },
    // fits the line again, e.g. after a panel changed its size; a viewer's angle and zoom stay
    refit() {
      const direction = userHasMoved ? camera.position.clone().sub(controls.target).normalize() : null;
      const zoom = userHasMoved ? zoomNow() : undefined;
      aim(container.clientWidth, container.clientHeight);
      controls.enableDamping = false;    // no leftover glide into the new picture
      controls.update();
      fit(direction, zoom);
      controls.enableDamping = true;
    },
    // back to the start view
    resetView() {
      controls.enableDamping = false;    // one update without damping stops the leftover glide
      controls.update();
      userHasMoved = false;
      wasTall = null;
      resize();
      controls.enableDamping = true;
    },
    // between: how far the time is between the last scan and the next one (0..1)
    draw(worldNow, between) {
      for (const { material, motor } of frames.values()) {
        material.color.setHex(worldNow.selected === motor ? SELECTED
          : worldNow.io.outputs[`${motor}_Run`] ? RUNNING : STANDING);
      }
      // a photo eye shows what is really in its beam (its signal may be wired the other way round):
      // the beam and its posts turn green when something touches it
      for (const [id, { beam, posts }] of beams) {
        const on = worldNow.blocked?.[id] ?? worldNow.io.inputs[id];
        beam.color.setHex(on ? EYE_ON : beam.userData.off ?? EYE_OFF);
        for (const post of posts) post.color.setHex(on ? EYE_ON : post.userData.base);
      }
      for (const { name, plain, turned } of switches) {
        turned.visible = Boolean(worldNow.io.outputs[name]);
        plain.visible = !turned.visible;
      }
      matchBoxModels(worldNow.boxes);
      for (const box of worldNow.boxes) {
        const s = box.prevS + (box.s - box.prevS) * between;
        const pose = boxPose(box.path ?? worldNow.path, s, box.size);
        const model = boxModels.get(box.id);
        if ((box.hit || box.switched) && !model.userData.hit) {    // hit, or a switch moved under it
          model.userData.hit = true;
          if (!box.colour && box.paint === undefined) model.material = hitMaterial;    // plain cardboard turns red
          model.userData.frame = hitFrame(box.size, box.width ?? box.size);
          model.add(model.userData.frame);    // and every hit box gets a black frame on top
        }
        model.position.set(pose.x, BELT_TOP + box.size / 2, pose.z);
        model.rotation.y = -pose.angle;
      }
      drawMarks(worldNow);
      const lifting = leaving.length > 0;    // asked first: the last step of a lift removes the box
      liftLeavingBoxes();
      controls.update();
      const key = pictureKey();
      const now = performance.now();
      if (!stale && !lifting && key === shownKey && now - shownAt < AT_LEAST_EVERY) return;
      renderer.render(scene, camera);
      stale = false;
      shownKey = key;
      shownAt = now;
    },
  };
}

// the start view: turn = round the line, lift = how steeply from above (the shown angle X is -lift,
// Y is turn); each for a tall and for a wide screen. Returns the direction from the line to the eye.
function startDirection(camera, world) {
  const tall = camera.aspect < 1;
  const turn = THREE.MathUtils.degToRad((tall ? world.tallTurn : world.wideTurn) ?? (tall ? -72 : -25));    // tall screen: look more along the line
  const lift = THREE.MathUtils.degToRad((tall ? world.tallLift : world.wideLift) ?? (tall ? 44 : 36));
  return new THREE.Vector3(Math.sin(turn) * Math.cos(lift), Math.sin(lift), Math.cos(turn) * Math.cos(lift));
}

// How far from the middle of the area the eye must be, in this direction, so that the whole area
// just fits, on a wide PC screen and on a tall phone.
function fitDistance(camera, area, toCamera, freeHeight, freeWidth = 1) {
  const right = new THREE.Vector3(0, 1, 0).cross(toCamera).normalize();
  const up = toCamera.clone().cross(right);
  const middle = area.getCenter(new THREE.Vector3());
  const tanUp = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  const tanSide = tanUp * camera.aspect * freeWidth;
  const tanFree = tanUp * freeHeight;    // only the part above the buttons counts

  // each corner of the area needs its own minimum distance; the largest one wins
  let distance = 0;
  for (const x of [area.min.x, area.max.x]) {
    for (const y of [area.min.y, area.max.y]) {
      for (const z of [area.min.z, area.max.z]) {
        const corner = new THREE.Vector3(x, y, z).sub(middle);
        const near = corner.dot(toCamera);
        distance = Math.max(
          distance,
          near + Math.abs(corner.dot(right)) / tanSide,
          near + Math.abs(corner.dot(up)) / tanFree,
        );
      }
    }
  }
  return distance * 1.1;    // some free edge
}

function addLights(scene) {
  scene.add(new THREE.HemisphereLight(0xffffff, 0x7d8797, 1.4));

  const sun = new THREE.DirectionalLight(0xffffff, 1.8);
  sun.position.copy(SUN_FROM);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.normalBias = 0.03;    // no wavy shadow stripes on the box tops
  scene.add(sun);
  return sun;
}

// the sun's shadows must reach the whole line: their area sits on it and follows its size
const SUN_FROM = new THREE.Vector3(4, 10, 6);    // where the light comes from
function aimSun(sun, area) {
  const middle = area.getCenter(new THREE.Vector3());
  const reach = area.getSize(new THREE.Vector3()).length() / 2 + 1;
  const away = SUN_FROM.clone().setLength(Math.max(SUN_FROM.length(), reach + 3));
  sun.target.position.copy(middle);
  sun.target.updateMatrixWorld();
  sun.position.copy(middle).add(away);
  Object.assign(sun.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach, near: 1, far: away.length() + reach + 5 });
  sun.shadow.camera.updateProjectionMatrix();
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

// A point beside the path: offset to the side of the middle line, at a height.
function beside(pose, offset, height) {
  return [pose.x - Math.sin(pose.angle) * offset, height, pose.z + Math.cos(pose.angle) * offset];
}

// A bar with a rectangular cross section that follows the path from `from` to `to`.
function barAlongPath(path, from, to, side, width, bottom, top, color) {
  const steps = Math.ceil((to - from) / 0.08);

  // four corners of the cross section at every step
  const rings = [];
  for (let i = 0; i <= steps; i++) {
    const pose = poseOnPath(path, from + ((to - from) * i) / steps);
    rings.push([
      beside(pose, side - width / 2, bottom),
      beside(pose, side + width / 2, bottom),
      beside(pose, side + width / 2, top),
      beside(pose, side - width / 2, top),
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

// A small name plate that always faces the viewer. big: a sign, e.g. 出口 1.
function namePlate(text, background = '#ffffff', big = false) {
  const canvas = document.createElement('canvas');
  canvas.width = big ? 192 : 128;
  canvas.height = big ? 80 : 72;
  const pen = canvas.getContext('2d', KEPT_IN_MEMORY);
  pen.fillStyle = background;
  pen.fillRect(0, 0, canvas.width, canvas.height);
  // dark writing on a light plate, white on a dark one
  const [red, green, blue] = [1, 3, 5].map((at) => parseInt(background.slice(at, at + 2), 16));
  pen.fillStyle = red * 0.3 + green * 0.59 + blue * 0.11 > 150 ? '#1d2733' : '#ffffff';
  pen.font = big ? 'bold 50px system-ui, "Microsoft YaHei", sans-serif' : 'bold 44px system-ui, sans-serif';
  pen.textAlign = 'center';
  pen.textBaseline = 'middle';
  pen.fillText(text, canvas.width / 2, canvas.height / 2 + 3);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  // a sign is drawn over everything: a box passing in front never hides it
  const plate = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, depthTest: !big }));
  if (big) plate.renderOrder = 10;
  plate.scale.set(big ? 0.86 : 0.46, big ? 0.36 : 0.26, 1);
  return plate;
}

// What a name plate on a frame must keep clear of: the belts beside the line, and the posts and
// name plates of the photo eyes, readers and divert switches. clear: metres from that place.
function takenPlaces(world) {
  const belts = world.conveyors.filter((c) => c.path && !c.lineOnly).flatMap((c) => {
    const places = [];
    for (let s = c.from; s <= Math.min(c.to, pathLength(c.path)); s += 0.1) places.push({ ...poseOnPath(c.path, s), clear: 0.82 });
    return places;
  });
  const switchEyes = (world.diverts ?? []).map((divert) => ({ at: divert.leaveS - SWITCH_EYE_BEFORE }));
  const eyes = [...world.sensors, ...(world.readers ?? []), ...switchEyes].flatMap((eye) => {
    const pose = poseOnPath(eye.path ?? world.path, eye.at);
    // its two posts and its name plate
    return [[-BEAM_REACH, 0.5], [BEAM_REACH, 0.5], [-(BEAM_REACH + 0.15), 0.8]].map(([across, clear]) => {
      const [x, , z] = beside(pose, across, 0);
      return { x, z, clear };
    });
  });
  return [...belts, ...eyes];
}

// Where the name plate of a line belt goes: on the side of its frame that faces the start view,
// like a name plate on the real machine; moved along the belt while that place is taken.
// shares of the belt's length: the middle first, then a small step further to either side each time
const PLATE_PLACES = [0.5, ...Array.from({ length: 10 }, (_, k) => (k + 1) * 0.042).flatMap((step) => [0.5 + step, 0.5 - step])];
function framePlate(path, conveyor, from, to, taken) {
  const places = PLATE_PLACES.map((share) => {
    const pose = poseOnPath(path, from + share * (to - from));
    const side = conveyor.plateSide ?? (Math.cos(pose.angle) - Math.sin(pose.angle) >= -0.01 ? 1 : -1);
    return beside(pose, side * (BELT_WIDTH / 2 + 0.16), BELT_TOP - 0.34);
  });
  const free = ([x, , z]) => taken.every((p) => Math.hypot(p.x - x, p.z - z) > p.clear);
  return places.find(free) ?? places[0];
}

function buildConveyor(sharedPath, conveyor, taken = []) {
  const path = conveyor.path ?? sharedPath;
  const model = new THREE.Group();
  if (conveyor.lineOnly) {    // only the path line, e.g. a join drawn over the belt it joins
    if (conveyor.to - conveyor.from < 0.02) return { model, frame: null };    // nothing to draw
    const only = barAlongPath(path, conveyor.from, conveyor.to, 0, PATH_LINE_WIDTH, BELT_TOP, BELT_TOP + 0.006, PATH_LINE);
    only.castShadow = false;
    only.material = new THREE.MeshBasicMaterial({ color: PATH_LINE, side: THREE.DoubleSide });
    model.add(only);
    return { model, frame: null };
  }
  const from = conveyor.from + 0.012;    // a thin joint shows where one motor ends
  const to = conveyor.to - 0.012;
  // a belt that ends over another one is drawn a hair lower, so the two surfaces do not flicker
  const top = BELT_TOP - (conveyor.lower ?? 0);

  model.add(barAlongPath(path, from, to, 0, BELT_WIDTH, top - 0.1, top, 0x333a44));    // belt
  // the path line in the middle of the belt: the centre of every box follows it
  const line = barAlongPath(path, from, to, 0, PATH_LINE_WIDTH, top, top + 0.004, PATH_LINE);
  line.castShadow = false;
  line.material = new THREE.MeshBasicMaterial({ color: PATH_LINE, side: THREE.DoubleSide });    // same bright colour everywhere
  model.add(line);
  const frameBar = barAlongPath(path, from, to, 0, BELT_WIDTH + 0.08, top - 0.26, top - 0.1, RUNNING);
  model.add(frameBar);
  for (const side of [-1, 1]) {
    // a belt that comes in at an angle: each of its rails ends where it meets the line
    const railEnd = Math.min(to, conveyor.railTo?.[side] ?? to);
    // a belt that leaves at an angle: each of its rails starts where it comes off the line
    const railStart = Math.max(from, conveyor.railFrom?.[side] ?? from);
    // a side rail is left open where another belt joins this one; an opening can reach over
    // the end of this motor, or lie on another one
    const openings = (conveyor.openings ?? []).filter((gap) => gap.side === side).sort((a, b) => a.from - b.from);
    let start = railStart;
    for (const gap of [...openings, { from: railEnd, to: railEnd }]) {
      const upTo = Math.min(gap.from, railEnd);
      if (upTo > start) {
        model.add(barAlongPath(path, start, upTo, side * (BELT_WIDTH / 2 + 0.03), 0.06, top - 0.04, top + 0.08, railColour(conveyor.rail)));
      }
      start = Math.max(start, gap.to);
    }
  }

  const length = to - from;
  const legHeight = BELT_TOP - 0.26;
  const pairs = Math.max(2, Math.round(length / 1.7) + 1);
  for (let i = 0; i < pairs; i++) {
    const pose = poseOnPath(path, from + 0.15 + (i * (length - 0.3)) / (pairs - 1));
    for (const side of [-1, 1]) {
      const leg = block(0.1, legHeight, 0.1, 0x6b7584);
      leg.position.set(...beside(pose, side * (BELT_WIDTH / 2 - 0.08), legHeight / 2));
      leg.rotation.y = -pose.angle;
      model.add(leg);
    }
  }

  const plate = namePlate(conveyor.id, conveyor.plateColour);    // coloured like its memory frames
  if (conveyor.plateAtStart || conveyor.plateAtEnd) {    // beyond the free end of the belt, where nothing stands in front of it
    plate.position.set(...beside(poseOnPath(path, conveyor.plateAtStart ? -0.3 : pathLength(path) + 0.35), 0, BELT_TOP + 0.2));
  } else {
    plate.position.set(...framePlate(path, conveyor, from, to, taken));
  }
  model.add(plate);

  return { model, frame: frameBar.material };
}

// a photo eye, or with reader = true a box reader: the same beam, with a reading head above
function buildSensor(path, sensor, reader = false) {
  const model = new THREE.Group();
  const pose = poseOnPath(path, sensor.at);
  const reach = BEAM_REACH;

  const posts = [];    // their materials turn green with the beam
  const keepColour = (mesh) => { mesh.material.userData.base = mesh.material.color.getHex(); posts.push(mesh.material); };
  for (const side of [-1, 1]) {
    const post = reader ? block(0.07, 1.16, 0.07, 0x2a4d78) : block(0.08, 0.62, 0.08, 0x454e5c);
    post.position.set(...beside(pose, side * reach, BELT_TOP + (reader ? 0.32 : 0.05)));
    post.rotation.y = -pose.angle;
    keepColour(post);
    model.add(post);
  }
  if (reader) {    // the bar across and the head, high enough for a box to pass under
    for (const [length, height, width, y] of [[0.07, 0.07, reach * 2 + 0.07, 0.9], [0.24, 0.12, 0.34, 0.81]]) {
      const part = block(length, height, width, 0x2a4d78);
      part.position.set(pose.x, BELT_TOP + y, pose.z);
      part.rotation.y = -pose.angle;
      keepColour(part);
      model.add(part);
    }
  }

  const beam = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.03, reach * 2),
    new THREE.MeshBasicMaterial({ color: reader ? READER_OFF : EYE_OFF }));
  if (reader) beam.material.userData.off = READER_OFF;
  beam.position.set(pose.x, BELT_TOP + 0.3, pose.z);
  beam.rotation.y = -pose.angle;
  model.add(beam);

  const plate = namePlate(sensor.id);
  plate.position.set(...beside(pose, -(reach + 0.15), BELT_TOP + (reader ? 1.06 : 0.62)));
  model.add(plate);

  return { model, beam: beam.material, posts, plate };
}

function buildBox(size, width, look) {
  const [body, edge] = look ?? [0xe0953f, 0x5e3608];
  const model = block(size, size, width, body);    // length along travel, height, width across
  if (look) {    // a coloured box lights a little in its own colour: its shaded sides stay that colour
    model.material.emissive.setHex(body);
    model.material.emissiveIntensity = 0.28;
  }
  const edges = new THREE.LineSegments(
    new THREE.EdgesGeometry(model.geometry),
    new THREE.LineBasicMaterial({ color: edge }),
  );
  model.add(edges);
  return model;
}

// thick black bars round the top of a box that has hit another one
function hitFrame(size, width) {
  const frame = new THREE.Group();
  const black = new THREE.MeshBasicMaterial({ color: 0x14110f });
  for (const [long, deep, x, z] of [[size, 0.05, 0, width / 2], [size, 0.05, 0, -width / 2], [0.05, width, size / 2, 0], [0.05, width, -size / 2, 0]]) {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(long, 0.05, deep), black);
    bar.position.set(x, size / 2, z);
    frame.add(bar);
  }
  return frame;
}

// the label on top of a box: its number, and its destination and text if it has them
function buildLabel(box, width) {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const draw = canvas.getContext('2d', KEPT_IN_MEMORY);
  draw.fillStyle = '#ffffff';
  draw.fillRect(0, 0, 256, 256);
  draw.strokeStyle = '#1d2733';
  draw.lineWidth = 8;
  draw.strokeRect(4, 4, 248, 248);
  const lines = [`#${box.id}`, ...(box.dest ? [`目的地 ${box.dest}`] : []), ...(box.text ? [box.text] : [])];
  draw.fillStyle = '#1d2733';
  draw.textAlign = 'center';
  draw.textBaseline = 'middle';
  lines.forEach((line, i) => {
    let font = 64;
    do { draw.font = `bold ${font}px system-ui, "Microsoft YaHei", sans-serif`; font -= 4; } while (draw.measureText(line).width > 226 && font > 20);
    draw.fillText(line, 128, 128 + (i - (lines.length - 1) / 2) * 76);
  });
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  const label = new THREE.Mesh(new THREE.PlaneGeometry(box.size * 0.8, width * 0.8),
    new THREE.MeshBasicMaterial({ map: texture }));
  label.rotation.x = -Math.PI / 2;
  label.position.y = box.size / 2 + 0.003;
  return label;
}
