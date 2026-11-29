// RUNTUH! — world building: ground, presets, vehicles and challenge levels.
import { CONFIG } from './config.js';
import { mulberry32, range } from './random.js';

export const WORLD = {
  width: CONFIG.worldWidth,
  height: CONFIG.worldHeight,
  groundY: CONFIG.groundY,
};

// Static ground + walls. Called once per world reset.
export function buildGround(world) {
  const g = CONFIG.groundY;
  world.addBox(WORLD.width / 2, g + 60, WORLD.width, 120, { isStatic: true, material: 'rock', color: '#6a9a4f', edge: '#4d7038' });
  // dirt band under the grass (visual only, same static body is fine — draw it in render)
  world.addBox(-60, WORLD.height / 2, 120, WORLD.height, { isStatic: true, material: 'rock' });
  world.addBox(WORLD.width + 60, WORLD.height / 2, 120, WORLD.height, { isStatic: true, material: 'rock' });
  return g;
}

// --- helpers -----------------------------------------------------------------
function beam(world, x, y, w, h, angle, material) {
  return world.addBox(x, y, w, h, { angle, material });
}
function nail(world, a, b, ax, ay, bx, by, material = 'wood') {
  const brk = material === 'glass' ? CONFIG.materials.glass.breakImpulse
    : material === 'steel' ? CONFIG.materials.steel.breakImpulse
    : CONFIG.nailBreakImpulse;
  return world.addJoint(a, b, ax, ay, bx, by, { breakImpulse: brk });
}

// --- presets -----------------------------------------------------------------
// A nailed wooden tower: stacked beams + cross braces. `levels` floors high.
// Geometry is exact-touch: posts stand on the beam below, beams sit on the
// post tops — no overlapping bodies, so the contact solver never fights
// the nails. Floor pitch is 90 px (64 post + 26 beam).
export function presetTower(world, x, groundY, levels = 5) {
  const bw = 170, bh = 26, postH = 64, pitch = 90;
  const bodies = [];
  let prevBeam = null;
  for (let i = 0; i < levels; i++) {
    const postY = groundY - 32 - i * pitch;      // post centre
    const beamY = postY - 32 - bh / 2;           // beam centre: on the post tops
    const left = beam(world, x - bw / 2 + 14, postY, 26, postH, 0, 'wood');
    const right = beam(world, x + bw / 2 - 14, postY, 26, postH, 0, 'wood');
    const top = beam(world, x, beamY, bw, bh, 0, 'wood');
    bodies.push(left, right, top);
    // nail the floor beams to the post tops (anchors meet exactly)
    nail(world, left, top, 0, -postH / 2, -bw / 2 + 14, bh / 2);
    nail(world, right, top, 0, -postH / 2, bw / 2 - 14, bh / 2);
    if (prevBeam) {
      // nail this floor's post bottoms to the previous floor's beam top
      nail(world, prevBeam, left, -bw / 2 + 14, -bh / 2, 0, postH / 2);
      nail(world, prevBeam, right, bw / 2 - 14, -bh / 2, 0, postH / 2);
    }
    prevBeam = top;
  }
  // a golden flag block on top — the target in level 1
  const topBeamY = groundY - 32 - (levels - 1) * pitch - 32 - bh / 2;
  const flag = world.addBox(x, topBeamY - bh / 2 - 23, 46, 46, {
    material: 'ball', color: '#f2b234', edge: '#a87c14', role: 'target', label: '★',
  });
  bodies.push(flag);
  return bodies;
}

// A bridge of planks across a gap, anchored at both ends.
export function presetBridge(world, x0, x1, y, planks = 9) {
  const span = (x1 - x0) / planks;
  const bodies = [];
  let prev = null;
  for (let i = 0; i < planks; i++) {
    const p = beam(world, x0 + span * (i + 0.5), y, span, 20, 0, 'wood'); // exact-touch: no overlap with its neighbour
    bodies.push(p);
    // TWO nails per joint (top + bottom of the touching ends), stiff:
    // one nail is a hinge and the bridge folds like a chain under a car;
    // the second nail resists rotation, and stiff 3 keeps the correction
    // ahead of gravity's per-substep stretch so the deck stays crossable
    if (prev) {
      world.addJoint(prev, p, span / 2, -8, -span / 2, -8, { breakImpulse: CONFIG.materials.steel.breakImpulse, stiff: 3 });
      world.addJoint(prev, p, span / 2, 8, -span / 2, 8, { breakImpulse: CONFIG.materials.steel.breakImpulse, stiff: 3 });
    }
    prev = p;
  }
  // anchor posts (static) at both ends
  const aL = world.addBox(x0 - 20, y + 30, 40, 90, { isStatic: true, material: 'rock', color: '#8d8578', edge: '#5f594f' });
  const aR = world.addBox(x1 + 20, y + 30, 40, 90, { isStatic: true, material: 'rock', color: '#8d8578', edge: '#5f594f' });
  world.addJoint(aL, bodies[0], 20, -38, -span / 2, -8, { breakImpulse: CONFIG.materials.steel.breakImpulse, stiff: 3 });
  world.addJoint(aL, bodies[0], 20, -22, -span / 2, 8, { breakImpulse: CONFIG.materials.steel.breakImpulse, stiff: 3 });
  world.addJoint(aR, bodies[bodies.length - 1], -20, -38, span / 2, -8, { breakImpulse: CONFIG.materials.steel.breakImpulse, stiff: 3 });
  world.addJoint(aR, bodies[bodies.length - 1], -20, -22, span / 2, 8, { breakImpulse: CONFIG.materials.steel.breakImpulse, stiff: 3 });
  return bodies;
}

// A drivable car: chassis + two motor wheels, jointed like a real suspension.
export function presetCar(world, x, groundY, opts = {}) {
  const chassis = world.addBox(x, groundY - 62, 150, 34, {
    material: 'steel', color: opts.color || '#e8722a', edge: '#a84e14',
  });
  const wL = world.addCircle(x - 48, groundY - 22, 26, { material: 'wheel', motor: 1 });
  const wR = world.addCircle(x + 48, groundY - 22, 26, { material: 'wheel', motor: 1 });
  // axle joints: TWO anchors per wheel (top + bottom of the chassis
  // corner). One distance joint lets the wheel orbit its anchor like a
  // pendulum — in free fall it drifts over the chassis; the second
  // anchor triangulates it so the wheel stays put under the car.
  world.addJoint(chassis, wL, -48, 12, 0, 0, { breakImpulse: 40000 });
  world.addJoint(chassis, wL, -48, -12, 0, 0, { breakImpulse: 40000 });
  world.addJoint(chassis, wR, 48, 12, 0, 0, { breakImpulse: 40000 });
  world.addJoint(chassis, wR, 48, -12, 0, 0, { breakImpulse: 40000 });
  if (opts.thruster) {
    const t = world.addBox(x - 70, groundY - 62, 26, 26, {
      material: 'steel', color: '#4d5d70', edge: '#2b3644', thruster: true,
    });
    t.thrustHost = chassis; // the rocket pushes the whole car, not itself
    t.fuel = CONFIG.thrusterFuel; t.fuelMax = CONFIG.thrusterFuel;
    // two coincident-point joints (top + bottom): they lock the rocket
    // rigidly to the rear of the chassis instead of letting it dangle
    world.addJoint(chassis, t, -70, -10, 0, -10, { breakImpulse: 40000 });
    world.addJoint(chassis, t, -70, 10, 0, 10, { breakImpulse: 40000 });
    chassis.thrusterBody = t;
  }
  return { chassis, wheels: [wL, wR] };
}

// A wrecking ball on a rope from a crane arm (static gantry).
export function presetWreckingBall(world, x, groundY) {
  const armY = 260;
  world.addBox(x, armY - 20, 420, 30, { isStatic: true, material: 'steel', color: '#7d8ea3', edge: '#4d5d70' });
  world.addBox(x - 190, armY + 120, 40, 320, { isStatic: true, material: 'steel', color: '#7d8ea3', edge: '#4d5d70' });
  const ball = world.addCircle(x + 150, armY + 330, 42, { material: 'rock', color: '#5f594f', edge: '#3d382f' });
  // rope: chain of small links from the arm to the ball
  const links = 7;
  let prevBody = null, prevLocal = { x: 0, y: 0 };
  const topY = armY - 5;
  for (let i = 0; i < links; i++) {
    const ly = topY + ((ball.y - 30 - topY) / links) * (i + 0.5);
    const link = world.addCircle(x + 150, ly, 7, { material: 'rope' });
    if (i === 0) {
      // pin the first link to the static arm via a joint to a static anchor body
      const anchor = world.addBox(x + 150, topY, 10, 10, { isStatic: true, material: 'rock' });
      world.addJoint(anchor, link, 0, 0, 0, -7, { breakImpulse: 40000 });
    } else {
      world.addJoint(prevBody, link, 0, 7, 0, -7, { breakImpulse: CONFIG.ropeBreakImpulse });
    }
    prevBody = link;
  }
  world.addJoint(prevBody, ball, 0, 7, 0, -30, { breakImpulse: CONFIG.ropeBreakImpulse });
  ball.vx = 420; // swinging in
  return ball;
}

// A domino run: a row of standing slabs, first one tipped by a ball.
export function presetDominoes(world, x0, groundY, count = 12) {
  const rand = mulberry32(7);
  const bodies = [];
  for (let i = 0; i < count; i++) {
    const x = x0 + i * 62;
    const h = 84 + range(rand, -8, 22);
    bodies.push(world.addBox(x, groundY - h / 2 - 2, 16, h, {
      material: 'wood', color: i % 3 === 0 ? '#e8722a' : '#b07a3f',
    }));
  }
  return bodies;
}

// A launch ramp + finish flag for the flight challenge.
export function presetRamp(world, x, groundY) {
  const ramp = world.addBox(x, groundY - 60, 320, 26, {
    isStatic: true, angle: -0.42, material: 'steel', color: '#7d8ea3', edge: '#4d5d70',
  });
  const post = world.addBox(x - 130, groundY - 30, 30, 90, { isStatic: true, material: 'rock', color: '#8d8578', edge: '#5f594f' });
  const flag = world.addBox(x + 620, groundY - 90, 16, 180, {
    isStatic: true, material: 'steel', color: '#f2b234', edge: '#a87c14', role: 'finish',
  });
  return { ramp, post, flag };
}

// --- challenge levels ---------------------------------------------------------
// Each level: { id, name, goal, hint, setup(world), check(world) -> 'win'|'fail'|null, par }
export const LEVELS = [
  {
    id: 'tower',
    name: '1 · Robohkan Menara',
    goal: 'Jatuhkan blok emas ★ dari menara dengan 3 bola.',
    hint: 'Klik tombol Bola, lalu klik di langit untuk menjatuhkan bola. Bidik dari samping!',
    balls: 3,
    setup(world) {
      const g = CONFIG.groundY;
      presetTower(world, 1500, g, 5);
      // a small pile of spare blocks on the left for fun
      presetDominoes(world, 500, g, 6);
      return { ballsLeft: 3 };
    },
    check(world, state) {
      const target = world.bodies.find((b) => b.role === 'target');
      if (!target) return 'win';
      if (target.y > CONFIG.groundY - 40 || Math.abs(target.x - 1500) > 260) return 'win';
      if (state.ballsLeft <= 0 && world.bodies.every((b) => b.sleeping || b.isStatic)) return 'fail';
      return null;
    },
  },
  {
    id: 'bridge',
    name: '2 · Jembatan Baja',
    goal: 'Bangun jembatan di atas jurang, lalu uji dengan mobil.',
    hint: 'Pakai Balok Kayu/Baja + paku otomatis. Klik "Uji Mobil" saat jembatanmu selesai.',
    setup(world) {
      const g = CONFIG.groundY;
      // a gap in the ground: two ground slabs with a hole between x 1050..1550
      world.bodies = world.bodies.filter((b) => !b.isStatic);
      world.addBox(525, g + 60, 1050, 120, { isStatic: true, material: 'rock', color: '#6a9a4f', edge: '#4d7038' });
      world.addBox(1925, g + 60, 950, 120, { isStatic: true, material: 'rock', color: '#6a9a4f', edge: '#4d7038' });
      world.addBox(-60, WORLD.height / 2, 120, WORLD.height, { isStatic: true, material: 'rock' });
      world.addBox(WORLD.width + 60, WORLD.height / 2, 120, WORLD.height, { isStatic: true, material: 'rock' });
      // anchor ledges
      world.addBox(1030, g - 8, 60, 40, { isStatic: true, material: 'rock', color: '#8d8578', edge: '#5f594f' });
      world.addBox(1570, g - 8, 60, 40, { isStatic: true, material: 'rock', color: '#8d8578', edge: '#5f594f' });
      // a few starter planks on the left bank
      for (let i = 0; i < 3; i++) {
        world.addBox(700 + i * 130, g - 16, 120, 20, { material: 'wood' });
      }
      return { tested: false, testTimer: 0 };
    },
    check(world, state) {
      if (!state.tested) return null;
      const car = world.bodies.find((b) => b.role === 'car');
      if (!car) return null;
      if (car.x > 1650) return 'win';
      if (car.y > CONFIG.groundY + 60) return 'fail';
      if (state.testTimer > 12) return 'fail';
      return null;
    },
  },
  {
    id: 'flight',
    name: '3 · Terbang ke Garis Finish',
    goal: 'Rakit kendaraan beroda + roket, lewati tanjakan, capai bendera.',
    hint: 'Tempel Roket di belakang mobil (klik Roket lalu klik mobil). Nyalakan dengan Spasi!',
    setup(world) {
      const g = CONFIG.groundY;
      presetRamp(world, 1500, g);
      const car = presetCar(world, 700, g, { thruster: true, color: '#3f7fb5' });
      car.chassis.role = 'car';
      return {};
    },
    check(world) {
      const car = world.bodies.find((b) => b.role === 'car');
      if (!car) return null;
      if (car.x > 2080) return 'win';
      return null;
    },
  },
];

// --- demo scenes for screenshots ----------------------------------------------
// Each returns {label} and builds a world mid-action. The game auto-plays them.
export function demoScene(world, name) {
  const g = CONFIG.groundY;
  buildGround(world);
  if (name === 'collapse') {
    presetTower(world, 1450, g, 6);
    const ball = presetWreckingBall(world, 1050, g);
    ball.vx = 520;
    presetDominoes(world, 350, g, 8);
    // a half-built car on the left, mid-assembly
    presetCar(world, 620, g, { color: '#3f7fb5' });
    return { label: 'Menara runtuh oleh bola penghancur' };
  }
  if (name === 'flight') {
    presetRamp(world, 1250, g);
    // launch the car through the air just past the ramp tip: it arcs
    // right over the ramp toward the tower, rocket lit, never touching
    // the post or the slope (a ground launch tumbles on the ramp)
    const car = presetCar(world, 1450, g - 200, { thruster: true, color: '#e8722a' });
    car.chassis.role = 'car';
    for (const b of [car.chassis, ...car.wheels]) { b.vx = 560; b.vy = -120; }
    if (car.chassis.thrusterBody) { car.chassis.thrusterBody.thrustAuto = true; car.chassis.thrusterBody.thrustDelay = 0.2; }
    presetTower(world, 2050, g, 4);
    return { label: 'Mobil roket melayang di atas tanjakan' };
  }
  if (name === 'bridge') {
    // gap world like level 2, bridge half-built, car crossing mid-span
    world.bodies = world.bodies.filter((b) => !b.isStatic);
    world.addBox(525, g + 60, 1050, 120, { isStatic: true, material: 'rock', color: '#6a9a4f', edge: '#4d7038' });
    world.addBox(1925, g + 60, 950, 120, { isStatic: true, material: 'rock', color: '#6a9a4f', edge: '#4d7038' });
    world.addBox(-60, WORLD.height / 2, 120, WORLD.height, { isStatic: true, material: 'rock' });
    world.addBox(WORLD.width + 60, WORLD.height / 2, 120, WORLD.height, { isStatic: true, material: 'rock' });
    presetBridge(world, 1050, 1550, g - 40, 3);
    const car = presetCar(world, 1280, g - 60, { color: '#3f7fb5' });
    car.chassis.role = 'car';
    car.chassis.vx = 260;
    presetDominoes(world, 300, g, 6);
    return { label: 'Jembatan kayu menahan mobil yang melintas' };
  }
  // 'play': free sandbox with a lively pre-built scene
  presetTower(world, 1700, g, 5);
  presetDominoes(world, 400, g, 10);
  const car = presetCar(world, 950, g, { thruster: true, color: '#7ec850' });
  car.chassis.role = 'car';
  // a rope swing hanging from a gantry (kept low so it stays in the
  // screenshot camera's frame with the ground: gantry near the top edge)
  const gantry = world.addBox(1250, 620, 300, 24, { isStatic: true, material: 'steel', color: '#7d8ea3', edge: '#4d5d70' });
  const anchor = world.addBox(1250, 636, 10, 10, { isStatic: true, material: 'rock' });
  let prev = null;
  for (let i = 0; i < 6; i++) {
    const link = world.addCircle(1250, 650 + i * 26, 7, { material: 'rope' });
    // sturdier than a player rope: the demo swing must survive its own swing
    if (i === 0) world.addJoint(anchor, link, 0, 0, 0, -7, { breakImpulse: 40000 });
    else world.addJoint(prev, link, 0, 7, 0, -7, { breakImpulse: 60000 });
    prev = link;
  }
  const swingBall = world.addCircle(1250, 820, 30, { material: 'ball', color: '#f2b234', edge: '#a87c14' });
  world.addJoint(prev, swingBall, 0, 7, 0, -22, { breakImpulse: 60000 });
  swingBall.vx = 140;
  void gantry;
  return { label: 'Sandbox bebas: menara, domino, mobil roket, ayunan tali' };
}
