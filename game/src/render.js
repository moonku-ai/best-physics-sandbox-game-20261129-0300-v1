// RUNTUH! — Canvas 2D renderer: textured materials, particles, camera, sky.
import { CONFIG } from './config.js';

export class Particles {
  constructor() { this.list = []; }
  spawn(x, y, opts = {}) {
    if (this.list.length >= CONFIG.maxParticles) this.list.splice(0, 8);
    const n = opts.n ?? 10;
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = (opts.speed ?? 260) * (0.3 + Math.random() * 0.9);
      this.list.push({
        x, y,
        vx: Math.cos(a) * sp + (opts.vx ?? 0),
        vy: Math.sin(a) * sp + (opts.vy ?? 0) - (opts.up ?? 60),
        life: 0, maxLife: (opts.life ?? 0.7) * (0.6 + Math.random() * 0.8),
        size: (opts.size ?? 5) * (0.6 + Math.random() * 0.8),
        color: opts.color ?? '#c9a06a',
        grav: opts.grav ?? 900,
        fade: opts.fade ?? true,
      });
    }
  }
  update(dt) {
    for (let i = this.list.length - 1; i >= 0; i--) {
      const p = this.list[i];
      p.life += dt;
      if (p.life >= p.maxLife) { this.list.splice(i, 1); continue; }
      p.vy += p.grav * dt;
      p.x += p.vx * dt; p.y += p.vy * dt;
      p.vx *= Math.max(0, 1 - 0.6 * dt);
    }
  }
  draw(ctx) {
    for (const p of this.list) {
      const t = 1 - p.life / p.maxLife;
      ctx.globalAlpha = p.fade ? t : 1;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, Math.max(0.5, p.size * (0.5 + t * 0.5)), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }
}

export class Camera {
  constructor(viewW, viewH) {
    this.x = 0; this.y = 0;
    this.viewW = viewW; this.viewH = viewH;
    this.trauma = 0;
    this.t = 0;
  }
  // focus: {x, y} world point to keep in view
  follow(focus, dt, worldW, worldH) {
    const tx = Math.max(0, Math.min(worldW - this.viewW, focus.x - this.viewW * 0.5));
    const ty = Math.max(0, Math.min(worldH - this.viewH, focus.y - this.viewH * 0.55));
    const k = 1 - Math.pow(0.001, dt); // smooth lerp
    this.x += (tx - this.x) * k;
    this.y += (ty - this.y) * k;
  }
  snap(focus, worldW, worldH) {
    this.x = Math.max(0, Math.min(worldW - this.viewW, focus.x - this.viewW * 0.5));
    this.y = Math.max(0, Math.min(worldH - this.viewH, focus.y - this.viewH * 0.55));
  }
  addTrauma(amount) { this.trauma = Math.min(1, this.trauma + amount); }
  offset(dt) {
    this.t += dt * 30;
    this.trauma = Math.max(0, this.trauma - CONFIG.shakeDecay * dt);
    const s = this.trauma * this.trauma;
    return {
      x: 12 * s * Math.sin(this.t * 1.7),
      y: 8 * s * Math.sin(this.t * 2.3),
    };
  }
}

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.particles = new Particles();
    this.clouds = [];
    for (let i = 0; i < 7; i++) {
      this.clouds.push({ x: 100 + i * 340 + Math.random() * 120, y: 60 + Math.random() * 160, s: 0.7 + Math.random() * 0.9, v: 6 + Math.random() * 10 });
    }
  }

  resize(cssW, cssH, dpr) {
    this.canvas.width = Math.round(cssW * dpr);
    this.canvas.height = Math.round(cssH * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.viewW = cssW; this.viewH = cssH;
  }

  draw(world, camera, dt, uiState) {
    const ctx = this.ctx;
    const sh = camera.offset(dt);
    const camX = camera.x + sh.x, camY = camera.y + sh.y;
    // --- sky ---
    const sky = ctx.createLinearGradient(0, 0, 0, this.viewH);
    sky.addColorStop(0, CONFIG.skyTop);
    sky.addColorStop(0.75, '#e8f0e0');
    sky.addColorStop(1, CONFIG.skyBottom);
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, this.viewW, this.viewH);
    // sun
    ctx.fillStyle = '#f7cf5a';
    ctx.beginPath(); ctx.arc(this.viewW - 150 - camX * 0.02, 110 - camY * 0.02, 46, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(247,207,90,0.25)';
    ctx.beginPath(); ctx.arc(this.viewW - 150 - camX * 0.02, 110 - camY * 0.02, 70, 0, Math.PI * 2); ctx.fill();
    // clouds (parallax)
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    for (const c of this.clouds) {
      const cx = ((c.x + world.time * c.v) % (CONFIG.worldWidth + 400)) - 200 - camX * 0.3;
      const cy = c.y - camY * 0.1;
      ctx.beginPath();
      ctx.ellipse(cx, cy, 62 * c.s, 20 * c.s, 0, 0, Math.PI * 2);
      ctx.ellipse(cx + 34 * c.s, cy + 6, 44 * c.s, 16 * c.s, 0, 0, Math.PI * 2);
      ctx.ellipse(cx - 36 * c.s, cy + 7, 40 * c.s, 14 * c.s, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    // distant hills
    ctx.fillStyle = '#a8c48a';
    ctx.beginPath();
    ctx.moveTo(0, this.viewH);
    for (let x = 0; x <= this.viewW; x += 40) {
      const wx = x + camX * 0.5;
      ctx.lineTo(x, this.viewH - 190 - Math.sin(wx * 0.004) * 46 - Math.sin(wx * 0.0013) * 60 - camY * 0.3);
    }
    ctx.lineTo(this.viewW, this.viewH);
    ctx.closePath(); ctx.fill();

    ctx.save();
    ctx.translate(-camX, -camY);

    // --- ground ---
    const g = CONFIG.groundY;
    ctx.fillStyle = '#6a9a4f';
    ctx.fillRect(-200, g, CONFIG.worldWidth + 400, 26);
    ctx.fillStyle = '#8a6a45';
    ctx.fillRect(-200, g + 26, CONFIG.worldWidth + 400, 220);
    // grass tufts
    ctx.strokeStyle = '#557d3d';
    ctx.lineWidth = 2;
    for (let x = 0; x < CONFIG.worldWidth; x += 46) {
      ctx.beginPath();
      ctx.moveTo(x, g); ctx.lineTo(x + 4, g - 9); ctx.moveTo(x + 10, g); ctx.lineTo(x + 14, g - 7);
      ctx.stroke();
    }
    // dirt speckles
    ctx.fillStyle = 'rgba(0,0,0,0.12)';
    for (let x = 20; x < CONFIG.worldWidth; x += 90) {
      ctx.fillRect(x, g + 60 + ((x * 37) % 90), 26, 8);
    }

    // --- joints (ropes + nails) ---
    for (const j of world.joints) {
      const pa = j.a.worldPoint(j.ax, j.ay);
      const pb = j.b.worldPoint(j.bx, j.by);
      if (j.a.material === 'rope' || j.b.material === 'rope') {
        ctx.strokeStyle = '#a8824f';
        ctx.lineWidth = 3;
        ctx.beginPath(); ctx.moveTo(pa.x, pa.y); ctx.lineTo(pb.x, pb.y); ctx.stroke();
      } else {
        // nail head
        ctx.fillStyle = '#2b2f36';
        ctx.beginPath(); ctx.arc((pa.x + pb.x) / 2, (pa.y + pb.y) / 2, 4, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#e8e8e8';
        ctx.beginPath(); ctx.arc((pa.x + pb.x) / 2 - 1, (pa.y + pb.y) / 2 - 1, 1.5, 0, Math.PI * 2); ctx.fill();
      }
    }

    // --- bodies ---
    for (const b of world.bodies) this.drawBody(ctx, b, world.time);

    // --- particles ---
    this.particles.draw(ctx);

    // --- grab spring / placement ghost (drawn by main via uiState) ---
    if (uiState) this.drawOverlay(ctx, uiState);

    ctx.restore();

    // --- vignette ---
    const vg = ctx.createRadialGradient(this.viewW / 2, this.viewH / 2, this.viewH * 0.45, this.viewW / 2, this.viewH / 2, this.viewH * 0.95);
    vg.addColorStop(0, 'rgba(0,0,0,0)');
    vg.addColorStop(1, 'rgba(20,30,40,0.18)');
    ctx.fillStyle = vg;
    ctx.fillRect(0, 0, this.viewW, this.viewH);
  }

  drawBody(ctx, b, time) {
    ctx.save();
    ctx.translate(b.x, b.y);
    ctx.rotate(b.angle);
    const alpha = b.sleeping ? 0.92 : 1;
    ctx.globalAlpha = alpha;
    if (b.type === 'circle') {
      if (b.material === 'wheel') {
        // tire
        ctx.fillStyle = b.color;
        ctx.beginPath(); ctx.arc(0, 0, b.r, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = b.edge; ctx.lineWidth = 3;
        ctx.stroke();
        // hub + spokes (rotate with the body, shows rolling)
        ctx.fillStyle = '#c8ccd2';
        ctx.beginPath(); ctx.arc(0, 0, b.r * 0.42, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = '#5a6068'; ctx.lineWidth = 3;
        for (let i = 0; i < 5; i++) {
          const a = (i / 5) * Math.PI * 2;
          ctx.beginPath();
          ctx.moveTo(Math.cos(a) * b.r * 0.42, Math.sin(a) * b.r * 0.42);
          ctx.lineTo(Math.cos(a) * b.r * 0.88, Math.sin(a) * b.r * 0.88);
          ctx.stroke();
        }
        if (b.motor !== 0) {
          ctx.fillStyle = '#e8722a';
          ctx.beginPath(); ctx.arc(0, 0, 5, 0, Math.PI * 2); ctx.fill();
        }
      } else {
        // shaded ball
        const grad = ctx.createRadialGradient(-b.r * 0.35, -b.r * 0.35, b.r * 0.1, 0, 0, b.r);
        grad.addColorStop(0, '#ffffff');
        grad.addColorStop(0.25, b.color);
        grad.addColorStop(1, b.edge);
        ctx.fillStyle = grad;
        ctx.beginPath(); ctx.arc(0, 0, b.r, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = b.edge; ctx.lineWidth = 2; ctx.stroke();
        if (b.label) {
          ctx.fillStyle = '#fff';
          ctx.font = `bold ${Math.round(b.r)}px system-ui, sans-serif`;
          ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          ctx.fillText(b.label, 0, 1);
        }
        if (b.thruster) {
          // rocket nozzle
          ctx.fillStyle = '#2b3644';
          ctx.fillRect(-b.r, -4, 8, 8);
        }
        if (b.fuse != null) {
          // bomb fuse: sparking stub on top
          ctx.strokeStyle = '#8a6a45'; ctx.lineWidth = 3;
          ctx.beginPath(); ctx.moveTo(0, -b.r); ctx.quadraticCurveTo(6, -b.r - 10, 12, -b.r - 8); ctx.stroke();
          const blink = Math.sin(time * 30) > 0;
          ctx.fillStyle = blink ? '#ffd94a' : '#ff7a2a';
          ctx.beginPath(); ctx.arc(12, -b.r - 8, blink ? 5 : 3.5, 0, Math.PI * 2); ctx.fill();
        }
      }
    } else {
      const hw = b.w / 2, hh = b.h / 2;
      if (b.isStatic && b.material === 'rock') {
        // ground slab / stone post: flat fill, no bevel
        ctx.fillStyle = b.color;
        ctx.fillRect(-hw, -hh, b.w, b.h);
      } else if (b.material === 'glass') {
        ctx.fillStyle = 'rgba(191,227,234,0.75)';
        ctx.fillRect(-hw, -hh, b.w, b.h);
        ctx.strokeStyle = b.edge; ctx.lineWidth = 2;
        ctx.strokeRect(-hw, -hh, b.w, b.h);
        // shine diagonal
        ctx.strokeStyle = 'rgba(255,255,255,0.8)'; ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(-hw + 8, hh - 6); ctx.lineTo(hw - 14, -hh + 6);
        ctx.stroke();
      } else if (b.material === 'steel') {
        const grad = ctx.createLinearGradient(0, -hh, 0, hh);
        grad.addColorStop(0, '#9fb0c2');
        grad.addColorStop(0.5, b.color);
        grad.addColorStop(1, '#5d6d80');
        ctx.fillStyle = grad;
        ctx.fillRect(-hw, -hh, b.w, b.h);
        ctx.strokeStyle = b.edge; ctx.lineWidth = 2;
        ctx.strokeRect(-hw, -hh, b.w, b.h);
        // rivets
        ctx.fillStyle = '#3d4a58';
        const n = Math.max(2, Math.floor(b.w / 44));
        for (let i = 0; i < n; i++) {
          const rx = -hw + 14 + (i * (b.w - 28)) / Math.max(1, n - 1);
          ctx.beginPath(); ctx.arc(rx, 0, 3, 0, Math.PI * 2); ctx.fill();
        }
      } else {
        // wood: grain lines + plank ends
        ctx.fillStyle = b.color;
        ctx.fillRect(-hw, -hh, b.w, b.h);
        ctx.strokeStyle = 'rgba(125,84,38,0.55)'; ctx.lineWidth = 1.5;
        const lines = Math.max(1, Math.floor(b.h / 9));
        for (let i = 1; i <= lines; i++) {
          const ly = -hh + (i * b.h) / (lines + 1);
          ctx.beginPath();
          ctx.moveTo(-hw + 4, ly);
          ctx.bezierCurveTo(-hw + b.w * 0.3, ly + 2, hw - b.w * 0.3, ly - 2, hw - 4, ly);
          ctx.stroke();
        }
        ctx.strokeStyle = b.edge; ctx.lineWidth = 2.5;
        ctx.strokeRect(-hw, -hh, b.w, b.h);
        // end caps
        ctx.fillStyle = 'rgba(125,84,38,0.5)';
        ctx.fillRect(-hw, -hh, 5, b.h);
        ctx.fillRect(hw - 5, -hh, 5, b.h);
      }
      if (b.label) {
        ctx.fillStyle = '#fff';
        ctx.font = `bold ${Math.round(Math.min(b.h - 6, 26))}px system-ui, sans-serif`;
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(b.label, 0, 1);
      }
      // thruster flame
      if (b.thruster && b.thrustOn) {
        const fl = 26 + Math.random() * 22;
        const fg = ctx.createLinearGradient(-hw - fl, 0, -hw, 0);
        fg.addColorStop(0, 'rgba(255,180,60,0)');
        fg.addColorStop(0.6, 'rgba(255,140,40,0.85)');
        fg.addColorStop(1, 'rgba(255,230,120,0.95)');
        ctx.fillStyle = fg;
        ctx.beginPath();
        ctx.moveTo(-hw, -9); ctx.lineTo(-hw - fl, 0); ctx.lineTo(-hw, 9);
        ctx.closePath(); ctx.fill();
      }
    }
    ctx.restore();
  }

  drawOverlay(ctx, ui) {
    // grab spring line
    if (ui.grab) {
      ctx.strokeStyle = 'rgba(232,114,42,0.9)';
      ctx.lineWidth = 3;
      ctx.setLineDash([8, 6]);
      ctx.beginPath();
      ctx.moveTo(ui.grab.mx, ui.grab.my);
      ctx.lineTo(ui.grab.bx, ui.grab.by);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = '#e8722a';
      ctx.beginPath(); ctx.arc(ui.grab.mx, ui.grab.my, 6, 0, Math.PI * 2); ctx.fill();
    }
    // placement ghost (beam drag preview)
    if (ui.ghost) {
      const g = ui.ghost;
      ctx.save();
      ctx.globalAlpha = 0.55;
      ctx.translate(g.x, g.y);
      ctx.rotate(g.angle);
      ctx.fillStyle = g.color;
      ctx.fillRect(-g.w / 2, -g.h / 2, g.w, g.h);
      ctx.strokeStyle = '#e8722a'; ctx.lineWidth = 2;
      ctx.setLineDash([6, 4]);
      ctx.strokeRect(-g.w / 2, -g.h / 2, g.w, g.h);
      ctx.restore();
    }
    // rope preview
    if (ui.ropeFrom) {
      ctx.strokeStyle = 'rgba(217,179,128,0.9)';
      ctx.lineWidth = 3;
      ctx.setLineDash([6, 5]);
      ctx.beginPath();
      ctx.moveTo(ui.ropeFrom.x, ui.ropeFrom.y);
      ctx.lineTo(ui.ropeTo.x, ui.ropeTo.y);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    // explosion flash ring
    if (ui.flash) {
      ctx.strokeStyle = `rgba(255,180,60,${ui.flash.a})`;
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.arc(ui.flash.x, ui.flash.y, ui.flash.r, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
}
