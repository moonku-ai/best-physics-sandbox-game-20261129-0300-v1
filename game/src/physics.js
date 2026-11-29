// RUNTUH! — hand-written 2D rigid-body engine.
// Circles + oriented boxes, SAT collision, sequential impulses, distance joints.
// Fixed timestep, substeps, sleeping. No libraries.
import { CONFIG } from './config.js';

let nextId = 1;

export class Body {
  constructor(opts) {
    this.id = nextId++;
    this.type = opts.type; // 'circle' | 'box'
    this.x = opts.x; this.y = opts.y;
    this.vx = opts.vx || 0; this.vy = opts.vy || 0;
    this.angle = opts.angle || 0;
    this.av = opts.av || 0; // angular velocity rad/s
    this.material = opts.material || 'wood';
    const mat = CONFIG.materials[this.material];
    this.restitution = opts.restitution ?? mat.restitution;
    this.friction = opts.friction ?? mat.friction;
    this.isStatic = !!opts.isStatic;
    this.role = opts.role || null; // 'target' | 'flag' | 'finish' | null
    this.label = opts.label || null;
    this.motor = opts.motor || 0; // -1, 0, 1 : wheel drive direction
    this.thruster = !!opts.thruster;
    this.thrustOn = false;
    this.sleeping = false;
    this.sleepTimer = 0;
    this.color = opts.color || mat.color;
    this.edge = opts.edge || mat.edge;
    this.broken = false;
    this.age = 0;
    if (this.type === 'circle') {
      this.r = opts.r;
      const m = mat.density * Math.PI * this.r * this.r;
      this.mass = m;
      this.inertia = 0.5 * m * this.r * this.r;
    } else {
      this.w = opts.w; this.h = opts.h;
      const m = mat.density * this.w * this.h;
      this.mass = m;
      this.inertia = (m * (this.w * this.w + this.h * this.h)) / 12;
    }
    if (this.isStatic) { this.mass = Infinity; this.inertia = Infinity; }
    this.invMass = this.isStatic ? 0 : 1 / this.mass;
    this.invInertia = this.isStatic ? 0 : 1 / this.inertia;
    // previous position for render interpolation
    this.px = this.x; this.py = this.y; this.pAngle = this.angle;
  }
  speed() { return Math.hypot(this.vx, this.vy); }
  wake() { this.sleeping = false; this.sleepTimer = 0; }
  // world position of a local point (lx, ly)
  worldPoint(lx, ly) {
    const c = Math.cos(this.angle), s = Math.sin(this.angle);
    return { x: this.x + lx * c - ly * s, y: this.y + lx * s + ly * c };
  }
  // corners of a box, clockwise from top-left
  corners() {
    const hw = this.w / 2, hh = this.h / 2;
    return [
      this.worldPoint(-hw, -hh), this.worldPoint(hw, -hh),
      this.worldPoint(hw, hh), this.worldPoint(-hw, hh),
    ];
  }
}

export class Joint {
  constructor(a, b, ax, ay, bx, by, opts = {}) {
    this.a = a; this.b = b;
    this.ax = ax; this.ay = ay; // local anchor on a
    this.bx = bx; this.by = by; // local anchor on b
    const pa = a.worldPoint(ax, ay), pb = b.worldPoint(bx, by);
    this.rest = opts.rest ?? Math.hypot(pb.x - pa.x, pb.y - pa.y);
    this.breakImpulse = opts.breakImpulse ?? CONFIG.nailBreakImpulse;
    this.stiff = opts.stiff ?? 1;
    this.broken = false;
    this.strain = 0; // peak strain this tick, for visuals + breakage
  }
}

export class World {
  constructor() {
    this.bodies = [];
    this.joints = [];
    this.gravity = CONFIG.gravity;
    this.wind = 0;
    this.time = 0;
    this.paused = false;
    this.contacts = [];
    this.events = []; // {kind:'impact'|'break'|'explode', x, y, strength}
    this.onEvent = null; // callback(event) — render/audio hook
  }

  addBody(b) { this.bodies.push(b); return b; }
  addCircle(x, y, r, opts = {}) {
    return this.addBody(new Body({ type: 'circle', x, y, r, ...opts }));
  }
  addBox(x, y, w, h, opts = {}) {
    return this.addBody(new Body({ type: 'box', x, y, w, h, ...opts }));
  }
  addJoint(a, b, ax, ay, bx, by, opts) {
    const j = new Joint(a, b, ax, ay, bx, by, opts);
    this.joints.push(j);
    return j;
  }
  removeBody(b) {
    b.broken = true;
    this.bodies = this.bodies.filter((x) => x !== b);
    this.joints = this.joints.filter((j) => j.a !== b && j.b !== b);
  }
  removeJoint(j) { j.broken = true; this.joints = this.joints.filter((x) => x !== j); }

  // --- forces -------------------------------------------------------------
  applyExplosion(x, y, radius, impulse) {
    this.emit({ kind: 'explode', x, y, strength: 1 });
    for (const b of this.bodies) {
      if (b.isStatic) continue;
      const dx = b.x - x, dy = b.y - y;
      const d = Math.hypot(dx, dy);
      if (d > radius + Math.max(b.type === 'circle' ? b.r : Math.max(b.w, b.h), 10)) continue;
      const fall = 1 - Math.min(d / radius, 1);
      const nx = d > 0.01 ? dx / d : 0, ny = d > 0.01 ? dy / d : -1;
      const imp = impulse * fall;
      b.wake();
      b.vx += nx * imp * b.invMass;
      b.vy += ny * imp * b.invMass - 120 * fall;
      b.av += (Math.random() - 0.5) * 6 * fall;
    }
  }

  emit(ev) {
    this.events.push(ev);
    if (this.onEvent) this.onEvent(ev);
  }

  // --- main step ----------------------------------------------------------
  step(dt) {
    if (this.paused) return;
    const sub = CONFIG.substeps;
    const h = dt / sub;
    for (let s = 0; s < sub; s++) {
      this.integrate(h);
      this.solveJoints(h);
      this.collide(h);
    }
    this.time += dt;
    this.updateSleep(dt);
    // cull bodies flung far outside the world so they stop costing
    // simulation time and never come back as NaN/out-of-bounds strays
    for (const b of [...this.bodies]) {
      if (!b.isStatic && (Math.abs(b.x) > 6000 || b.y > 4000 || b.y < -2000)) {
        this.removeBody(b);
      }
    }
    // age + cleanup of debris is the caller's job
  }

  integrate(h) {
    for (const b of this.bodies) {
      if (b.isStatic || b.sleeping) continue;
      b.px = b.x; b.py = b.y; b.pAngle = b.angle;
      // gravity + wind
      b.vy += this.gravity * h;
      b.vx += this.wind * h;
      // thruster: pushes along the HOST body's local up (the body the
      // rocket is bolted to). The push acts through the host's centre:
      // an off-centre nozzle torqued light cars into flips, so the
      // flame is drawn at the nozzle but the force has no torque arm.
      if (b.thruster && b.thrustOn) {
        const host = b.thrustHost || b;
        if (!host.isStatic) {
          const fx = -Math.sin(host.angle), fy = -Math.cos(host.angle);
          const ix = fx * CONFIG.thrusterAccel * host.mass * h;
          const iy = fy * CONFIG.thrusterAccel * host.mass * h;
          host.vx += ix * host.invMass; host.vy += iy * host.invMass;
        }
      }
      // wheel motor: drive angular velocity toward target
      if (b.motor !== 0 && b.type === 'circle') {
        const target = b.motor * CONFIG.motorMaxSpeed;
        const diff = target - b.av;
        b.av += Math.max(-CONFIG.motorTorque * b.invInertia * h, Math.min(CONFIG.motorTorque * b.invInertia * h, diff));
      }
      // damping
      const ld = Math.max(0, 1 - CONFIG.linearDamping * h);
      const ad = Math.max(0, 1 - CONFIG.angularDamping * h);
      b.vx *= ld; b.vy *= ld; b.av *= ad;
      // speed clamp (tunnelling guard: speed/tick < thinnest wall)
      const sp = Math.hypot(b.vx, b.vy);
      if (sp > CONFIG.maxSpeed) { b.vx *= CONFIG.maxSpeed / sp; b.vy *= CONFIG.maxSpeed / sp; }
      b.x += b.vx * h;
      b.y += b.vy * h;
      b.angle += b.av * h;
      b.age += h;
    }
  }

  // --- joints ---------------------------------------------------------------
  solveJoints(h) {
    for (let iter = 0; iter < CONFIG.constraintIterations; iter++) {
      for (const j of this.joints) {
        if (j.broken) continue;
        const a = j.a, b = j.b;
        if (a.isStatic && b.isStatic) continue;
        const pa = a.worldPoint(j.ax, j.ay);
        const pb = b.worldPoint(j.bx, j.by);
        let dx = pb.x - pa.x, dy = pb.y - pa.y;
        const dist = Math.hypot(dx, dy) || 0.0001;
        const nx = dx / dist, ny = dy / dist;
        const err = dist - j.rest;
        j.strain = Math.max(j.strain, Math.abs(err));
        // break check: a joint stretched far in one pass is under real stress
        // (position correction converges small errors to ~0, so a large err
        // here means a blast, a hard drop or a collapse is tearing it apart).
        const breakPx = j.breakImpulse / 3000;
        if (iter === 0 && Math.abs(err) > breakPx) {
          j.broken = true;
          this.emit({ kind: 'break', x: (pa.x + pb.x) / 2, y: (pa.y + pb.y) / 2, strength: Math.min(1, Math.abs(err) / 40) });
          continue;
        }
        // lever arms
        const rax = pa.x - a.x, ray = pa.y - a.y;
        const rbx = pb.x - b.x, rby = pb.y - b.y;
        const rnA = rax * ny - ray * nx;
        const rnB = rbx * ny - rby * nx;
        const effMass = a.invMass + b.invMass
          + a.invInertia * rnA * rnA + b.invInertia * rnB * rnB;
        if (effMass <= 0) continue;
        const lambda = (-err * j.stiff * CONFIG.positionCorrection) / effMass;
        const ix = nx * lambda, iy = ny * lambda;
        if (!a.isStatic && !a.sleeping) {
          a.x -= ix * a.invMass; a.y -= iy * a.invMass;
          a.angle -= a.invInertia * (rax * iy - ray * ix);
        }
        if (!b.isStatic && !b.sleeping) {
          b.x += ix * b.invMass; b.y += iy * b.invMass;
          b.angle += b.invInertia * (rbx * iy - rby * ix);
        }
      }
    }
    this.joints = this.joints.filter((j) => !j.broken);
    for (const j of this.joints) j.strain = 0;
  }

  // Velocity-level joint pass, split out so collide() can interleave it with
  // contact solving: joints and contacts must be solved in ONE loop, or a
  // joint equalises a beam's fall speed with its post's before the contact
  // ever sees relative motion — the beam's weight then never reaches the
  // ground and the whole stack sinks. Interleaving lets impulses propagate
  // through the stack within a single substep.
  solveJointVelocities() {
    // a position-only joint lets a hanging body quietly accumulate fall
    // speed while its position is pinned (hidden kinetic energy that
    // explodes out when the joint breaks). Constrain the anchors' relative
    // velocity too. A joint whose rest is ~0 pins its anchors together, so
    // it constrains both axes (a 2x2 point constraint); a longer joint only
    // constrains the distance along its axis.
    for (const j of this.joints) {
      const a = j.a, b = j.b;
      if (a.isStatic && b.isStatic) continue;
      const pa = a.worldPoint(j.ax, j.ay);
      const pb = b.worldPoint(j.bx, j.by);
      const rax = pa.x - a.x, ray = pa.y - a.y;
      const rbx = pb.x - b.x, rby = pb.y - b.y;
      const rvx = (b.vx - b.av * rby) - (a.vx - a.av * ray);
      const rvy = (b.vy + b.av * rbx) - (a.vy + a.av * rax);
      if (Math.hypot(rvx, rvy) > 60) { a.wake(); b.wake(); }
      if (j.rest < 0.5) {
        // 2x2 point constraint: K * lambda = -rv
        const invM = a.invMass + b.invMass;
        const kxx = invM + a.invInertia * ray * ray + b.invInertia * rby * rby;
        const kyy = invM + a.invInertia * rax * rax + b.invInertia * rbx * rbx;
        const kxy = -(a.invInertia * rax * ray + b.invInertia * rbx * rby);
        const det = kxx * kyy - kxy * kxy;
        if (Math.abs(det) < 1e-9) continue;
        const lx = (-rvx * kyy + rvy * kxy) / det;
        const ly = (rvx * kxy - rvy * kxx) / det;
        this.applyImpulse(a, -lx, -ly, rax, ray);
        this.applyImpulse(b, lx, ly, rbx, rby);
      } else {
        let dx = pb.x - pa.x, dy = pb.y - pa.y;
        const dist = Math.hypot(dx, dy) || 0.0001;
        const nx = dx / dist, ny = dy / dist;
        const rnA = rax * ny - ray * nx;
        const rnB = rbx * ny - rby * nx;
        const eff = a.invMass + b.invMass + a.invInertia * rnA * rnA + b.invInertia * rnB * rnB;
        if (eff <= 0) continue;
        const vn = rvx * nx + rvy * ny;
        const lambda = -vn / eff;
        this.applyImpulse(a, -nx * lambda, -ny * lambda, rax, ray);
        this.applyImpulse(b, nx * lambda, ny * lambda, rbx, rby);
      }
    }
  }

  // --- collisions -----------------------------------------------------------
  collide(h) {
    const list = this.bodies;
    const contacts = [];
    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      for (let k = i + 1; k < list.length; k++) {
        const b = list[k];
        if (a.isStatic && b.isStatic) continue;
        if (a.sleeping && b.sleeping) continue;
        const c = this.detect(a, b);
        if (c) contacts.push(c);
      }
    }
    // solve contacts + joint velocities interleaved (several passes for
    // stacks): impulses must propagate through joints AND contacts together
    for (let iter = 0; iter < CONFIG.constraintIterations; iter++) {
      this.solveJointVelocities();
      for (const c of contacts) this.solveContact(c, iter === 0);
    }
    // wake sleeping bodies hit by a moving one
    for (const c of contacts) {
      const a = c.a, b = c.b;
      if (a.sleeping && !b.sleeping && b.speed() > 60) a.wake();
      if (b.sleeping && !a.sleeping && a.speed() > 60) b.wake();
    }
    // safety clamp: a bad contact must never launch a body out of the world
    for (const b of this.bodies) {
      if (b.isStatic) continue;
      const sp = Math.hypot(b.vx, b.vy);
      if (sp > CONFIG.maxSpeed) { b.vx *= CONFIG.maxSpeed / sp; b.vy *= CONFIG.maxSpeed / sp; }
      if (Math.abs(b.av) > 40) b.av = Math.sign(b.av) * 40;
    }
    this.contacts = contacts;
  }

  detect(a, b) {
    if (a.type === 'circle' && b.type === 'circle') return this.circleCircle(a, b);
    if (a.type === 'circle' && b.type === 'box') return this.circleBox(a, b);
    if (a.type === 'box' && b.type === 'circle') {
      const c = this.circleBox(b, a);
      if (c) { const t = c.a; c.a = c.b; c.b = t; c.nx = -c.nx; c.ny = -c.ny; }
      return c;
    }
    return this.boxBox(a, b);
  }

  circleCircle(a, b) {
    const dx = b.x - a.x, dy = b.y - a.y;
    const d = Math.hypot(dx, dy);
    const pen = a.r + b.r - d;
    if (pen <= 0) return null;
    const nx = d > 0.001 ? dx / d : 1, ny = d > 0.001 ? dy / d : 0;
    return { a, b, nx, ny, pen, px: a.x + nx * (a.r - pen / 2), py: a.y + ny * (a.r - pen / 2) };
  }

  circleBox(c, box) {
    // closest point on the (rotated) box to the circle centre, in box local space
    const cos = Math.cos(-box.angle), sin = Math.sin(-box.angle);
    const dx = c.x - box.x, dy = c.y - box.y;
    const lx = dx * cos - dy * sin, ly = dx * sin + dy * cos;
    const hw = box.w / 2, hh = box.h / 2;
    const cx = Math.max(-hw, Math.min(hw, lx));
    const cy = Math.max(-hh, Math.min(hh, ly));
    let nx, ny, pen, px, py;
    if (cx === lx && cy === ly) {
      // centre inside the box: push out along the smallest exit. The exit
      // direction runs box -> circle, so negate it: the normal must point
      // from the circle to the box (like boxBox).
      const ex = hw - Math.abs(lx), ey = hh - Math.abs(ly);
      const c2 = Math.cos(box.angle), s2 = Math.sin(box.angle);
      if (ex < ey) {
        const sgn = lx >= 0 ? 1 : -1;
        nx = -c2 * sgn; ny = -s2 * sgn; pen = ex + c.r;
        px = c.x; py = c.y;
      } else {
        const sgn = ly >= 0 ? 1 : -1;
        nx = s2 * sgn; ny = -c2 * sgn; pen = ey + c.r;
        px = c.x; py = c.y;
      }
    } else {
      const ddx = lx - cx, ddy = ly - cy;
      const d = Math.hypot(ddx, ddy);
      pen = c.r - d;
      if (pen <= 0) return null;
      const c2 = Math.cos(box.angle), s2 = Math.sin(box.angle);
      // normal must point from the circle to the box (like boxBox): the
      // closest-point offset runs box -> circle, so negate it. (The old
      // sign made solveContact's positional correction shove resting
      // circles INTO the box — wheels sank into the ground and spun
      // in place instead of rolling.)
      nx = -((ddx / d) * c2 - (ddy / d) * s2);
      ny = -((ddx / d) * s2 + (ddy / d) * c2);
      px = box.x + cx * c2 - cy * s2;
      py = box.y + cx * s2 + cy * c2;
    }
    return { a: c, b: box, nx, ny, pen, px, py };
  }

  boxBox(a, b) {
    // SAT on the 4 axes (2 per box); smallest penetration wins.
    const axes = [];
    for (const body of [a, b]) {
      const c = Math.cos(body.angle), s = Math.sin(body.angle);
      axes.push({ x: c, y: s });
      axes.push({ x: -s, y: c });
    }
    const ca = a.corners(), cb = b.corners();
    let minPen = Infinity, best = null;
    for (const ax of axes) {
      let minA = Infinity, maxA = -Infinity, minB = Infinity, maxB = -Infinity;
      for (const p of ca) { const v = p.x * ax.x + p.y * ax.y; minA = Math.min(minA, v); maxA = Math.max(maxA, v); }
      for (const p of cb) { const v = p.x * ax.x + p.y * ax.y; minB = Math.min(minB, v); maxB = Math.max(maxB, v); }
      const overlap = Math.min(maxA, maxB) - Math.max(minA, minB);
      if (overlap <= 0) return null;
      if (overlap < minPen) { minPen = overlap; best = ax; }
    }
    // normal must point from a to b
    let nx = best.x, ny = best.y;
    if ((b.x - a.x) * nx + (b.y - a.y) * ny < 0) { nx = -nx; ny = -ny; }
    // contact point: average of every corner of either box that lies inside
    // the other box — the contact face's own points from both sides. (One
    // side alone lands the point at a corner and injects phantom torque:
    // a beam on two posts would tip from a single corner contact.)
    let sx = 0, sy = 0, found = 0;
    for (const p of cb) if (this.pointInBox(p, a)) { sx += p.x; sy += p.y; found++; }
    for (const p of ca) if (this.pointInBox(p, b)) { sx += p.x; sy += p.y; found++; }
    let px = (a.x + b.x) / 2, py = (a.y + b.y) / 2;
    if (found > 0) { px = sx / found; py = sy / found; }
    return { a, b, nx, ny, pen: minPen, px, py };
  }

  pointInBox(p, box) {
    const cos = Math.cos(-box.angle), sin = Math.sin(-box.angle);
    const dx = p.x - box.x, dy = p.y - box.y;
    const lx = dx * cos - dy * sin, ly = dx * sin + dy * cos;
    return Math.abs(lx) <= box.w / 2 + 1 && Math.abs(ly) <= box.h / 2 + 1;
  }

  solveContact(c, firstPass) {
    const { a, b } = c;
    const rax = c.px - a.x, ray = c.py - a.y;
    const rbx = c.px - b.x, rby = c.py - b.y;
    // relative velocity at contact
    const rvx = (b.vx + -b.av * rby) - (a.vx + -a.av * ray);
    const rvy = (b.vy + b.av * rbx) - (a.vy + a.av * rax);
    const vn = rvx * c.nx + rvy * c.ny;
    const rnA = rax * c.ny - ray * c.nx;
    const rnB = rbx * c.ny - rby * c.nx;
    const effMass = a.invMass + b.invMass + a.invInertia * rnA * rnA + b.invInertia * rnB * rnB;
    if (effMass <= 0) return;
    // normal impulse with restitution (only on a real approach)
    const rest = vn < -80 ? Math.max(a.restitution, b.restitution) : 0;
    let jn = -(vn * (1 + rest)) / effMass;
    if (firstPass && vn < -260) {
      // hard impact: juice event (sound / shake / particles)
      this.emit({ kind: 'impact', x: c.px, y: c.py, strength: Math.min(1, -vn / 1200) });
    }
    // friction impulse, clamped by Coulomb limit
    const tx = -c.ny, ty = c.nx;
    const vt = rvx * tx + rvy * ty;
    const mu = Math.sqrt(a.friction * b.friction);
    let jt = -vt / effMass;
    const maxFriction = Math.abs(jn) * mu;
    jt = Math.max(-maxFriction, Math.min(maxFriction, jt));
    const ix = c.nx * jn + tx * jt;
    const iy = c.ny * jn + ty * jt;
    this.applyImpulse(a, -ix, -iy, rax, ray);
    this.applyImpulse(b, ix, iy, rbx, rby);
    // positional correction (split by inverse mass, and split across the
    // solver iterations: the contact list is computed once per substep, so
    // the full correction must be spread over the passes, not re-applied
    // whole every pass — that would shove bodies apart 8x too far).
    const corr = Math.max(c.pen - CONFIG.slop, 0) * CONFIG.positionCorrection / CONFIG.constraintIterations / (a.invMass + b.invMass || 1);
    if (!a.isStatic && !a.sleeping) { a.x -= c.nx * corr * a.invMass; a.y -= c.ny * corr * a.invMass; }
    if (!b.isStatic && !b.sleeping) { b.x += c.nx * corr * b.invMass; b.y += c.ny * corr * b.invMass; }
  }

  applyImpulse(body, ix, iy, rx, ry) {
    if (body.isStatic || body.sleeping) return;
    body.vx += ix * body.invMass;
    body.vy += iy * body.invMass;
    body.av += body.invInertia * (rx * iy - ry * ix);
  }

  updateSleep(dt) {
    // Motorised wheels (and whatever is bolted to them) never sleep: a
    // sleeping wheel's motor never runs in integrate(), so a preset car
    // would sit dead on the ground forever instead of driving off.
    const driven = new Set();
    for (const b of this.bodies) if (b.motor) driven.add(b);
    for (const j of this.joints) {
      if (driven.has(j.a)) driven.add(j.b);
      if (driven.has(j.b)) driven.add(j.a);
    }
    for (const b of this.bodies) {
      if (b.isStatic) continue;
      if (driven.has(b)) { b.wake(); continue; }
      if (b.sleeping) continue;
      const calm = b.speed() < CONFIG.sleepSpeed && Math.abs(b.av) < 0.4;
      if (calm) {
        b.sleepTimer += dt;
        if (b.sleepTimer > CONFIG.sleepTime) {
          b.sleeping = true;
          b.vx = 0; b.vy = 0; b.av = 0;
        }
      } else b.sleepTimer = 0;
    }
  }

  // --- queries ---------------------------------------------------------------
  bodyAt(x, y, maxDist = 60) {
    let best = null, bestD = maxDist;
    for (const b of this.bodies) {
      if (b.isStatic) continue;
      const d = Math.hypot(b.x - x, b.y - y);
      const reach = (b.type === 'circle' ? b.r : Math.max(b.w, b.h) / 2) + 10;
      if (d < reach && d < bestD) { best = b; bestD = d; }
    }
    return best;
  }

  clearDynamic() {
    this.bodies = this.bodies.filter((b) => b.isStatic);
    this.joints = [];
  }
}
