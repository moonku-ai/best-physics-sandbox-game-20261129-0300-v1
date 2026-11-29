// RUNTUH! — input as state, not events: keyboard / mouse / touch write into
// one object; the game loop reads it. Works for desktop and touch alike.
export class Input {
  constructor(canvas) {
    this.canvas = canvas;
    this.keys = new Set();
    this.pressed = new Set(); // keys pressed this tick (consumed by the loop)
    this.mouse = { x: 0, y: 0, down: false, rightDown: false, wx: 0, wy: 0 };
    this.mousePressed = false;   // left button went down this tick
    this.mouseReleased = false;  // left button went up this tick
    this.wheel = 0;
    this.touch = { active: false, x: 0, y: 0, startX: 0, startY: 0 };
    this.isTouch = false;

    window.addEventListener('keydown', (e) => {
      if (e.repeat) return;
      this.keys.add(e.code);
      this.pressed.add(e.code);
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => { this.keys.clear(); this.mouse.down = false; });

    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    canvas.addEventListener('mousedown', (e) => {
      const p = this.toLocal(e);
      this.mouse.x = p.x; this.mouse.y = p.y;
      if (e.button === 0) { this.mouse.down = true; this.mousePressed = true; }
      if (e.button === 2) this.mouse.rightDown = true;
    });
    window.addEventListener('mouseup', (e) => {
      if (e.button === 0) { this.mouse.down = false; this.mouseReleased = true; }
      if (e.button === 2) this.mouse.rightDown = false;
    });
    canvas.addEventListener('mousemove', (e) => {
      const p = this.toLocal(e);
      this.mouse.x = p.x; this.mouse.y = p.y;
    });
    canvas.addEventListener('wheel', (e) => { this.wheel += e.deltaY; e.preventDefault(); }, { passive: false });

    // touch: one finger drags / places; two-finger tap = right-click (erase)
    canvas.addEventListener('touchstart', (e) => {
      this.isTouch = true;
      e.preventDefault();
      const t = e.touches[0];
      const p = this.toLocal(t);
      this.touch.active = true;
      this.touch.x = p.x; this.touch.y = p.y;
      this.touch.startX = p.x; this.touch.startY = p.y;
      this.mouse.x = p.x; this.mouse.y = p.y;
      this.mouse.down = true; this.mousePressed = true;
    }, { passive: false });
    canvas.addEventListener('touchmove', (e) => {
      e.preventDefault();
      const t = e.touches[0];
      const p = this.toLocal(t);
      this.touch.x = p.x; this.touch.y = p.y;
      this.mouse.x = p.x; this.mouse.y = p.y;
    }, { passive: false });
    canvas.addEventListener('touchend', (e) => {
      e.preventDefault();
      this.touch.active = false;
      this.mouse.down = false; this.mouseReleased = true;
    }, { passive: false });
  }

  toLocal(e) {
    const r = this.canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  wasPressed(code) { return this.pressed.has(code); }
  isDown(code) { return this.keys.has(code); }

  // call at the end of each tick: one-frame flags reset
  endTick() {
    this.pressed.clear();
    this.mousePressed = false;
    this.mouseReleased = false;
    this.wheel = 0;
  }
}
