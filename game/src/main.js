// RUNTUH! — game entry: fixed-timestep loop, tools, levels, camera, juice.
// Played with keyboard + mouse; runs from static files, no network.
import { CONFIG } from './config.js';
import { World } from './physics.js';
import { Renderer, Camera } from './render.js';
import { Input } from './input.js';
import { AudioEngine } from './audio.js';
import { UI, TOOLS } from './ui.js';
import { buildGround, presetTower, presetBridge, presetCar, presetDominoes, presetWreckingBall, presetRamp, LEVELS, demoScene } from './world.js';

const STEP = 1 / CONFIG.tickHz;
const params = new URLSearchParams(location.search);
const SHOT = params.get('shot');           // collapse | flight | bridge | play
const SELFTEST = params.get('selftest') === '1';
const FREEZE_AFTER = parseFloat(params.get('freeze') || '0'); // seconds of sim, then pause (screenshots)
const SNAP_STEPS = parseInt(params.get('steps') || '0', 10); // sync ticks, then freeze (deterministic screenshots)

const SAVE_KEY = 'runtuh-save-v1';
function loadSave() {
  try { return JSON.parse(localStorage.getItem(SAVE_KEY) || '{}'); } catch { return {}; }
}
function storeSave(s) {
  try { localStorage.setItem(SAVE_KEY, JSON.stringify(s)); } catch { /* private mode: play on */ }
}

class Game {
  constructor() {
    this.canvas = document.getElementById('game');
    this.renderer = new Renderer(this.canvas);
    this.camera = new Camera(1280, 800);
    this.input = new Input(this.canvas);
    this.audio = new AudioEngine();
    this.world = null;
    this.mode = 'sandbox';
    this.level = null;
    this.levelState = null;
    this.score = 0;
    this.save = loadSave();
    this.score = this.save.bestScore || 0;
    this.stars = this.save.stars || {};
    this.undoStack = [];
    this.bombs = [];
    this.grab = null;
    this.beamDrag = null;
    this.ropeFrom = null;
    this.overlay = {}; // ghost / rope preview / flash for the renderer
    this.focusBody = null;
    this.paused = false;
    this.hitStopUntil = 0;
    this.simTime = 0;
    this.frozen = false;
    this.fps = 60;
    this.frames = 0;
    this.fpsTimer = 0;
    this.levelDone = false;
    this.acc = 0;
    this.lastT = performance.now();
    this.shotCamera = null;

    this.ui = new UI({
      onTool: (id) => { this.tool = id; this.ropeFrom = null; this.beamDrag = null; },
      onMode: (m) => this.setMode(m),
      onPreset: (p) => this.spawnPreset(p),
      onPause: () => this.togglePause(),
      onSound: () => this.toggleSound(),
      onHelp: () => this.ui.toggleHelp(),
      onClear: () => this.clearDynamic(),
      onUndo: () => this.undo(),
      onTestCar: () => this.testCar(),
      onGravity: (v) => { this.world.gravity = v; },
      onWind: (v) => { this.world.wind = v; },
    });
    this.tool = 'move';

    // world events -> juice (sound, particles, shake, hit-stop)
    this.onWorldEvent = (ev) => {
      if (ev.kind === 'impact') {
        if (ev.strength > 0.25) {
          this.audio.thud(ev.strength);
          this.renderer.particles.spawn(ev.x, ev.y, { n: Math.round(4 + ev.strength * 10), color: '#c9a06a', speed: 140 + ev.strength * 260, life: 0.5 });
          if (ev.strength > 0.55) this.camera.addTrauma(ev.strength * 0.45);
          this.score += ev.strength > 0.55 ? 2 : 0;
        }
      } else if (ev.kind === 'break') {
        this.audio.crack();
        this.renderer.particles.spawn(ev.x, ev.y, { n: 14, color: '#b07a3f', speed: 320, life: 0.8 });
        this.camera.addTrauma(0.35);
        this.score += 5;
      } else if (ev.kind === 'explode') {
        this.audio.explosion();
        this.renderer.particles.spawn(ev.x, ev.y, { n: 42, color: '#ff9a3c', speed: 520, life: 0.9, size: 7 });
        this.renderer.particles.spawn(ev.x, ev.y, { n: 20, color: '#5a5a5a', speed: 200, life: 1.4, size: 9, grav: 200 });
        this.camera.addTrauma(1);
        this.hitStopUntil = performance.now() + CONFIG.hitStopMs;
        this.overlay.flash = { x: ev.x, y: ev.y, r: CONFIG.bombRadius, a: 0.9 };
        this.score += 10;
      }
    };

    this.resize();
    window.addEventListener('resize', () => this.resize());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && !this.paused) this.togglePause(true);
    });
    document.getElementById('modal').addEventListener('click', (e) => {
      const b = e.target.closest('[data-action]');
      if (!b) return;
      const act = b.dataset.action;
      this.ui.hideModal();
      if (act === 'retry') this.setMode(this.mode);
      else if (act === 'next') {
        const order = ['tower', 'bridge', 'flight'];
        const i = order.indexOf(this.mode);
        this.setMode(i >= 0 && i < 2 ? order[i + 1] : 'sandbox');
        this.ui.selectMode(this.mode);
      } else if (act === 'sandbox') { this.setMode('sandbox'); this.ui.selectMode('sandbox'); }
    });

    this.setMode(SHOT ? 'sandbox' : 'sandbox', SHOT || 'play');
    if (SHOT) {
      // frame the action for the screenshot; hide the help box
      document.getElementById('help').classList.add('hidden');
      const frames = {
        collapse: { x: 1450, y: 900 },
        flight: { x: 1500, y: 820 },
        bridge: { x: 1300, y: 900 },
        play: { x: 1200, y: 950 },
      };
      this.shotCamera = frames[SHOT] || frames.play;
      this.camera.snap(this.shotCamera, CONFIG.worldWidth, CONFIG.worldHeight);
    }
    if (SNAP_STEPS > 0) {
      // deterministic screenshot state: run the sim synchronously, then freeze
      for (let i = 0; i < SNAP_STEPS; i++) { this.handlePointer(); this.tick(STEP); }
      this.frozen = true;
      this.world.paused = true;
    }
    if (SELFTEST) this.runSelfTest();
    else requestAnimationFrame((t) => this.loop(t));
  }

  resize() {
    const stage = document.getElementById('stage');
    const w = stage.clientWidth, h = stage.clientHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.renderer.resize(w, h, dpr);
    this.camera.viewW = w; this.camera.viewH = h;
  }

  newWorld() {
    this.world = new World();
    this.world.onEvent = this.onWorldEvent;
    this.undoStack = [];
    this.bombs = [];
    this.grab = null;
    this.beamDrag = null;
    this.ropeFrom = null;
    this.levelDone = false;
    this.simTime = 0;
    this.frozen = false;
  }

  setMode(mode, demo = null) {
    this.mode = mode;
    this.newWorld();
    if (mode === 'sandbox') {
      buildGround(this.world);
      const scene = demoScene(this.world, demo || 'play');
      this.level = null;
      this.ui.setChallenge('Sandbox Bebas',
        'Build anything. Towers, cars, bridges, dominoes — then smash them.',
        'Drag parts from the toolbar onto the scene. Grab bodies with the Move tool. Space fires thrusters.');
      this.ui.setTestCarEnabled(false);
      this.focusBody = this.world.bodies.find((b) => b.role === 'car') || null;
      void scene;
    } else {
      this.level = LEVELS.find((l) => l.id === mode);
      buildGround(this.world);
      this.levelState = this.level.setup(this.world);
      this.ui.setChallenge(this.level.name, this.level.goal, this.level.hint);
      this.ui.setTestCarEnabled(mode === 'bridge');
      this.focusBody = this.world.bodies.find((b) => b.role === 'target' || b.role === 'car') || null;
      this.ui.toast(this.level.name + ' — ' + this.level.goal, 3600);
    }
    this.world.gravity = +document.getElementById('rng-gravity').value;
    this.world.wind = +document.getElementById('rng-wind').value;
    this.ui.setStatus('', '');
  }

  // --- presets ---------------------------------------------------------------
  spawnPreset(kind) {
    if (!this.world) return;
    const cx = this.camera.x + this.camera.viewW / 2;
    const g = CONFIG.groundY;
    let placed = [];
    if (kind === 'tower') placed = presetTower(this.world, cx, g, 4);
    else if (kind === 'bridge') placed = presetBridge(this.world, cx - 220, cx + 220, g - 160, 7);
    else if (kind === 'car') { const c = presetCar(this.world, cx, g, { color: '#3f7fb5' }); placed = [c.chassis, ...c.wheels]; this.focusBody = c.chassis; }
    else if (kind === 'dominoes') placed = presetDominoes(this.world, cx - 300, g, 10);
    if (placed.length) {
      this.undoStack.push(placed);
      if (this.undoStack.length > 20) this.undoStack.shift();
      this.audio.place();
      this.ui.toast(kind[0].toUpperCase() + kind.slice(1) + ' placed — ' + placed.length + ' parts');
    }
  }

  clearDynamic() {
    if (!this.world) return;
    this.world.clearDynamic();
    this.undoStack = [];
    this.bombs = [];
    this.audio.click();
    this.ui.toast('Scene cleared');
  }

  undo() {
    const group = this.undoStack.pop();
    if (!group) { this.ui.toast('Nothing to undo'); return; }
    for (const b of group) this.world.removeBody(b);
    this.audio.click();
  }

  testCar() {
    if (this.mode !== 'bridge' || !this.levelState || this.levelState.tested) return;
    const car = presetCar(this.world, 700, CONFIG.groundY, { color: '#3f7fb5' });
    car.chassis.role = 'car';
    this.levelState.tested = true;
    this.levelState.testTimer = 0;
    this.focusBody = car.chassis;
    this.audio.whoosh();
    this.ui.toast('Car rolling — will your bridge hold?');
  }

  togglePause(force) {
    this.paused = force !== undefined ? force : !this.paused;
    if (this.world) this.world.paused = this.paused;
    this.ui.setPaused(this.paused);
  }
  toggleSound() {
    this.audio.ensure();
    this.audio.setMuted(!this.audio.muted);
    this.ui.setMuted(this.audio.muted);
  }

  // --- mouse <-> world ---------------------------------------------------------
  toWorld(sx, sy) {
    return { x: sx + this.camera.x, y: sy + this.camera.y };
  }

  // --- tools -------------------------------------------------------------------
  handlePointer() {
    const inp = this.input;
    const w = this.toWorld(inp.mouse.x, inp.mouse.y);
    inp.mouse.wx = w.x; inp.mouse.wy = w.y;

    if (inp.mousePressed) {
      this.audio.ensure();
      this.audio.startMusic();
      if (this.tool === 'move') this.grabStart(w);
      else if (this.tool === 'wood' || this.tool === 'steel' || this.tool === 'glass') this.beamDrag = { x0: w.x, y0: w.y, x1: w.x, y1: w.y };
      else if (this.tool === 'ball') this.dropBall(w);
      else if (this.tool === 'wheel') this.dropWheel(w);
      else if (this.tool === 'rope') this.ropeClick(w);
      else if (this.tool === 'rocket') this.attachRocket(w);
      else if (this.tool === 'bomb') this.dropBomb(w);
      else if (this.tool === 'erase') this.eraseAt(w);
    }
    if (inp.mouseReleased) {
      if (this.beamDrag) this.finishBeam();
      if (this.grab) this.grab = null;
      this.beamDrag = null;
    }
    if (this.beamDrag && inp.mouse.down) {
      this.beamDrag.x1 = w.x; this.beamDrag.y1 = w.y;
      const len = Math.hypot(this.beamDrag.x1 - this.beamDrag.x0, this.beamDrag.y1 - this.beamDrag.y0);
      const ang = Math.atan2(this.beamDrag.y1 - this.beamDrag.y0, this.beamDrag.x1 - this.beamDrag.x0);
      const mat = CONFIG.materials[this.tool];
      this.overlay.ghost = {
        x: (this.beamDrag.x0 + this.beamDrag.x1) / 2,
        y: (this.beamDrag.y0 + this.beamDrag.y1) / 2,
        w: Math.max(40, Math.min(340, len)), h: this.tool === 'glass' ? 16 : 22,
        angle: ang, color: mat.color,
      };
    } else if (!this.beamDrag) this.overlay.ghost = null;

    if (this.ropeFrom) this.overlay.ropeFrom = this.ropeFrom, this.overlay.ropeTo = w;
    else this.overlay.ropeFrom = null;

    // move-tool drag: spring the grabbed body toward the cursor
    if (this.grab && inp.mouse.down) {
      const b = this.grab.body;
      const anchor = b.worldPoint(this.grab.lx, this.grab.ly);
      const tx = w.x - anchor.x, ty = w.y - anchor.y;
      b.wake();
      const k = 14;
      b.vx += (tx * k - b.vx * 6) * STEP;
      b.vy += (ty * k - b.vy * 6) * STEP;
      this.overlay.grab = { mx: w.x, my: w.y, bx: anchor.x, by: anchor.y };
    } else this.overlay.grab = null;

    // thrusters fire while Space is held (or while a demo auto-thrust runs);
    // each rocket carries limited fuel that refills when not firing.
    const thrust = inp.isDown('Space');
    for (const b of this.world.bodies) {
      if (b.thruster) {
        if (b.fuel === undefined) { b.fuel = CONFIG.thrusterFuel; b.fuelMax = CONFIG.thrusterFuel; }
        const want = thrust || (!!b.thrustAuto && this.simTime >= (b.thrustDelay || 0));
        b.thrustOn = want && b.fuel > 0;
        if (b.thrustOn) {
          b.fuel = Math.max(0, b.fuel - STEP);
          if (Math.random() < 0.6) {
            const p = b.worldPoint(-14, 0);
            this.renderer.particles.spawn(p.x, p.y, { n: 2, color: '#ff9a3c', speed: 120, life: 0.35, size: 4, grav: -200 });
          }
        } else if (b.fuel < b.fuelMax) {
          b.fuel = Math.min(b.fuelMax, b.fuel + STEP);
        }
      }
    }
    // hotkeys
    for (const t of TOOLS) if (inp.wasPressed('Digit' + t.key)) this.ui.selectTool(t.id);
    if (inp.wasPressed('KeyP')) this.togglePause();
    if (inp.wasPressed('KeyM')) this.toggleSound();
    if (inp.wasPressed('KeyC')) this.clearDynamic();
    if (inp.wasPressed('KeyR')) this.setMode(this.mode);
    if (inp.wasPressed('Slash') || inp.wasPressed('F1')) this.ui.toggleHelp();
    if (inp.wasPressed('KeyZ') && (inp.isDown('ControlLeft') || inp.isDown('MetaLeft'))) this.undo();
  }

  grabStart(w) {
    const b = this.world.bodyAt(w.x, w.y, 70);
    if (!b) return;
    const cos = Math.cos(-b.angle), sin = Math.sin(-b.angle);
    const dx = w.x - b.x, dy = w.y - b.y;
    this.grab = { body: b, lx: dx * cos - dy * sin, ly: dx * sin + dy * cos };
    b.wake();
    this.focusBody = b;
    this.audio.click();
  }

  finishBeam() {
    const d = this.beamDrag;
    const len = Math.hypot(d.x1 - d.x0, d.y1 - d.y0);
    if (len < 30) return;
    const L = Math.max(40, Math.min(340, len));
    const ang = Math.atan2(d.y1 - d.y0, d.x1 - d.x0);
    const cx = (d.x0 + d.x1) / 2, cy = (d.y0 + d.y1) / 2;
    const thick = this.tool === 'glass' ? 16 : this.tool === 'steel' ? 20 : 22;
    const beam = this.world.addBox(cx, cy, L, thick, { angle: ang, material: this.tool });
    this.autoNail(beam);
    this.undoStack.push([beam]);
    if (this.undoStack.length > 20) this.undoStack.shift();
    this.audio.place();
    this.focusBody = beam;
  }

  // Nail a fresh beam's ends to whatever they touch, so structures hold together.
  autoNail(beam) {
    const ends = [
      beam.worldPoint(-beam.w / 2, 0),
      beam.worldPoint(beam.w / 2, 0),
    ];
    for (const end of ends) {
      let best = null, bestD = 30;
      for (const b of this.world.bodies) {
        if (b === beam) continue;
        const d = this.distToBody(end, b);
        if (d < bestD) { best = b; bestD = d; }
      }
      if (!best) continue;
      // local anchor on the other body
      const cos = Math.cos(-best.angle), sin = Math.sin(-best.angle);
      const dx = end.x - best.x, dy = end.y - best.y;
      const lx = dx * cos - dy * sin, ly = dx * sin + dy * cos;
      const endLocal = beam.type === 'box'
        ? (Math.abs(end.x - beam.worldPoint(-beam.w / 2, 0).x) < 1 && Math.abs(end.y - beam.worldPoint(-beam.w / 2, 0).y) < 1
          ? { x: -beam.w / 2, y: 0 } : { x: beam.w / 2, y: 0 })
        : { x: 0, y: 0 };
      this.world.addJoint(beam, best, endLocal.x, endLocal.y, lx, ly, {
        breakImpulse: beam.material === 'glass'
          ? CONFIG.materials.glass.breakImpulse
          : beam.material === 'steel'
            ? CONFIG.materials.steel.breakImpulse : CONFIG.nailBreakImpulse,
      });
    }
  }

  distToBody(p, b) {
    if (b.type === 'circle') return Math.max(0, Math.hypot(p.x - b.x, p.y - b.y) - b.r);
    const cos = Math.cos(-b.angle), sin = Math.sin(-b.angle);
    const dx = p.x - b.x, dy = p.y - b.y;
    const lx = dx * cos - dy * sin, ly = dx * sin + dy * cos;
    const qx = Math.max(-b.w / 2, Math.min(b.w / 2, lx));
    const qy = Math.max(-b.h / 2, Math.min(b.h / 2, ly));
    return Math.hypot(lx - qx, ly - qy);
  }

  dropBall(w) {
    if (this.mode === 'tower') {
      if (!this.levelState || this.levelState.ballsLeft <= 0) { this.ui.toast('Out of balls — reset the level (R)'); return; }
      this.levelState.ballsLeft--;
      this.ui.setStatus(`Balls left: ${this.levelState.ballsLeft}`, '');
    }
    const ball = this.world.addCircle(w.x, w.y, 26, { material: 'ball' });
    ball.vx = (Math.random() - 0.5) * 60;
    this.undoStack.push([ball]);
    if (this.undoStack.length > 20) this.undoStack.shift();
    this.audio.pop();
    this.focusBody = ball;
  }

  dropWheel(w) {
    const wheel = this.world.addCircle(w.x, w.y, 26, { material: 'wheel', motor: 1 });
    this.undoStack.push([wheel]);
    if (this.undoStack.length > 20) this.undoStack.shift();
    this.audio.pop();
    this.focusBody = wheel;
  }

  ropeClick(w) {
    const body = this.world.bodyAt(w.x, w.y, 50);
    let anchor;
    if (body) {
      const cos = Math.cos(-body.angle), sin = Math.sin(-body.angle);
      const dx = w.x - body.x, dy = w.y - body.y;
      anchor = { body, lx: dx * cos - dy * sin, ly: dx * sin + dy * cos, x: w.x, y: w.y };
    } else {
      // a pin nailed into thin air (static anchor)
      const pin = this.world.addBox(w.x, w.y, 10, 10, { isStatic: true, material: 'rock', color: '#e8722a', edge: '#a84e14' });
      anchor = { body: pin, lx: 0, ly: 0, x: w.x, y: w.y };
    }
    if (!this.ropeFrom) {
      this.ropeFrom = anchor;
      this.ui.toast('Rope start set — click a second point');
      return;
    }
    const a = this.ropeFrom, b = anchor;
    const dist = Math.hypot(b.x - a.x, b.y - a.y);
    if (dist < 30) { this.ropeFrom = null; return; }
    const n = Math.max(2, Math.min(14, Math.round(dist / 26)));
    const links = [];
    let prev = null;
    for (let i = 1; i < n; i++) {
      const t = i / n;
      const link = this.world.addCircle(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, 7, { material: 'rope' });
      links.push(link);
      if (i === 1) this.world.addJoint(a.body, link, a.lx, a.ly, 0, -7, { breakImpulse: CONFIG.ropeBreakImpulse });
      else this.world.addJoint(prev, link, 0, 7, 0, -7, { breakImpulse: CONFIG.ropeBreakImpulse });
      prev = link;
    }
    this.world.addJoint(prev, b.body, 0, 7, b.lx, b.ly, { breakImpulse: CONFIG.ropeBreakImpulse });
    this.undoStack.push(links);
    if (this.undoStack.length > 20) this.undoStack.shift();
    this.audio.place();
    this.ropeFrom = null;
  }

  attachRocket(w) {
    const b = this.world.bodyAt(w.x, w.y, 70);
    if (!b || b.isStatic) { this.ui.toast('Click a body to bolt a rocket on it'); return; }
    const t = this.world.addBox(b.x - (b.type === 'box' ? b.w / 2 : b.r) - 12, b.y, 26, 26, {
      material: 'steel', color: '#4d5d70', edge: '#2b3644', thruster: true,
    });
    t.thrustHost = b; // the rocket pushes the body it is bolted to
    t.fuel = CONFIG.thrusterFuel; t.fuelMax = CONFIG.thrusterFuel;
    const lx = b.type === 'box' ? -b.w / 2 : -b.r;
    this.world.addJoint(b, t, lx, 0, 0, 0, { breakImpulse: 40000 });
    this.undoStack.push([t]);
    if (this.undoStack.length > 20) this.undoStack.shift();
    this.audio.place();
    this.ui.toast('Rocket attached — hold SPACE to fire!');
  }

  dropBomb(w) {
    const bomb = this.world.addCircle(w.x, w.y, 18, { material: 'rock', color: '#2b2f36', edge: '#14171b' });
    bomb.fuse = 1.2;
    bomb.label = '';
    this.bombs.push(bomb);
    this.undoStack.push([bomb]);
    if (this.undoStack.length > 20) this.undoStack.shift();
    this.audio.click();
  }

  eraseAt(w) {
    const b = this.world.bodyAt(w.x, w.y, 60);
    if (!b) return;
    this.world.removeBody(b);
    this.bombs = this.bombs.filter((x) => x !== b);
    this.audio.pop();
  }

  // --- tick ---------------------------------------------------------------------
  tick(dt) {
    // bomb fuses
    for (let i = this.bombs.length - 1; i >= 0; i--) {
      const b = this.bombs[i];
      b.fuse -= dt;
      if (b.fuse <= 0) {
        this.bombs.splice(i, 1);
        const { x, y } = b;
        this.world.removeBody(b);
        this.world.applyExplosion(x, y, CONFIG.bombRadius, CONFIG.bombImpulse);
      }
    }
    // flash decay
    if (this.overlay.flash) {
      this.overlay.flash.a -= dt * 2.2;
      this.overlay.flash.r += dt * 260;
      if (this.overlay.flash.a <= 0) this.overlay.flash = null;
    }
    this.world.step(dt);
    this.simTime += dt;
    this.renderer.particles.update(dt);
    // level checks
    if (this.level && !this.levelDone) {
      if (this.mode === 'bridge' && this.levelState.tested) this.levelState.testTimer += dt;
      const res = this.level.check(this.world, this.levelState);
      if (res === 'win') this.levelEnd(true);
      else if (res === 'fail') this.levelEnd(false);
    }
    // freeze for screenshots
    if (FREEZE_AFTER > 0 && this.simTime >= FREEZE_AFTER && !this.frozen) {
      this.frozen = true;
      this.world.paused = true;
    }
  }

  levelEnd(won) {
    this.levelDone = true;
    const stars = won ? (this.mode === 'tower' ? (this.levelState.ballsLeft >= 2 ? 3 : this.levelState.ballsLeft >= 1 ? 2 : 1) : 3) : 0;
    if (won) {
      this.score += 500 * stars;
      this.stars[this.mode] = Math.max(this.stars[this.mode] || 0, stars);
      this.save.stars = this.stars;
      this.save.bestScore = Math.max(this.save.bestScore || 0, this.score);
      storeSave(this.save);
      this.audio.win();
      this.ui.setStatus('★ Level complete! +' + 500 * stars + ' points', 'win');
      this.ui.setStars(stars);
      const order = ['tower', 'bridge', 'flight'];
      const i = order.indexOf(this.mode);
      const next = i >= 0 && i < 2 ? `<button class="pill-btn primary" data-action="next">Next level →</button>` : '';
      this.ui.showModal(`<h2>Level Complete!</h2><div class="stars">${'★'.repeat(stars)}${'☆'.repeat(3 - stars)}</div>
        <p>${this.level.name} — cleared. Your build held together (or fell apart beautifully).</p>
        <p>Score: <b>${this.score}</b></p>
        <div class="row">${next}<button class="pill-btn" data-action="retry">Replay</button><button class="pill-btn" data-action="sandbox">Sandbox</button></div>`);
    } else {
      this.audio.lose();
      this.ui.setStatus('Level failed — try a different build!', 'fail');
      this.ui.showModal(`<h2>Not quite…</h2><p>${this.level.name} — the build did not make it. Tweak it and try again.</p>
        <div class="row"><button class="pill-btn primary" data-action="retry">Try again</button><button class="pill-btn" data-action="sandbox">Sandbox</button></div>`);
    }
  }

  // --- main loop ------------------------------------------------------------------
  loop(now) {
    requestAnimationFrame((t) => this.loop(t));
    let frameDt = (now - this.lastT) / 1000;
    this.lastT = now;
    if (frameDt > 0.25) frameDt = 0.25;
    // FPS
    this.frames++;
    this.fpsTimer += frameDt;
    if (this.fpsTimer >= 1) {
      this.fps = Math.round(this.frames / this.fpsTimer);
      this.frames = 0; this.fpsTimer = 0;
    }
    // hit-stop slows the simulation briefly
    const timeScale = performance.now() < this.hitStopUntil ? 0.05 : 1;
    if (!this.paused && !this.frozen) {
      this.acc += frameDt * timeScale;
      let steps = 0;
      while (this.acc >= STEP && steps < 5) {
        this.handlePointer();
        this.tick(STEP);
        this.acc -= STEP;
        steps++;
      }
      if (steps === 5) this.acc = 0;
    }
    if (this.paused) this.handlePointer(); // hotkeys (P/M/R) must work while paused
    this.input.endTick();
    // camera follows the focus body (or the shot framing)
    if (this.shotCamera) this.camera.snap(this.shotCamera, CONFIG.worldWidth, CONFIG.worldHeight);
    else if (this.focusBody && !this.focusBody.broken) this.camera.follow(this.focusBody, frameDt, CONFIG.worldWidth, CONFIG.worldHeight);
    this.renderer.draw(this.world, this.camera, frameDt, this.overlay);
    this.ui.setStats({
      parts: this.world.bodies.filter((b) => !b.isStatic).length,
      score: this.score,
      fps: this.fps,
    });
  }

  // --- headless self-test (?selftest=1) -------------------------------------------
  runSelfTest() {
    const out = [];
    try {
      const t0 = performance.now();
      for (let i = 0; i < 600; i++) {
        this.handlePointer();
        this.tick(STEP);
      }
      const dt = performance.now() - t0;
      let nan = 0, outOfBounds = 0, moving = 0;
      for (const b of this.world.bodies) {
        if (!Number.isFinite(b.x) || !Number.isFinite(b.y) || !Number.isFinite(b.vx)) nan++;
        if (Math.abs(b.x) > 6000 || b.y > 4000 || b.y < -2000) outOfBounds++;
        if (!b.isStatic && b.speed() > 5) moving++;
      }
      const jointsLeft = this.world.joints.length;
      out.push(`steps=600 timeMs=${Math.round(dt)} bodies=${this.world.bodies.length} joints=${jointsLeft} nan=${nan} oob=${outOfBounds} moving=${moving}`);
      let pass = nan === 0 && outOfBounds === 0;
      if (SHOT === 'collapse') {
        const target = this.world.bodies.find((b) => b.role === 'target');
        const moved = target ? Math.hypot(target.x - 1450, target.y - 700) : 9999;
        out.push(`targetMoved=${target ? Math.round(moved) : 'gone'}`);
        if (target && moved < 30) { pass = false; out.push('FAIL: tower did not collapse'); }
      }
      if (SHOT === 'flight') {
        const car = this.world.bodies.find((b) => b.role === 'car');
        out.push(`carX=${car ? Math.round(car.x) : 'gone'}`);
        if (car && car.x < 1100) { pass = false; out.push('FAIL: car did not fly'); }
      }
      document.title = 'SELFTEST ' + (pass ? 'PASS' : 'FAIL') + ' | ' + out.join(' | ');
      const div = document.createElement('div');
      div.id = 'selftest';
      div.textContent = document.title;
      document.body.appendChild(div);
    } catch (e) {
      document.title = 'SELFTEST FAIL | exception: ' + e.message;
      const div = document.createElement('div');
      div.id = 'selftest';
      div.textContent = document.title;
      document.body.appendChild(div);
    }
  }
}

new Game();
