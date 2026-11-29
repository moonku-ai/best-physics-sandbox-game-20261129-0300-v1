// RUNTUH! — DOM interface: toolbar, challenge panel, HUD, toasts, modal.
// The canvas draws the world; this module owns everything drawn in DOM.
import { CONFIG } from './config.js';

export const TOOLS = [
  { id: 'move',   label: 'Move',       key: '1', icon: '<path d="M7 11V5a2 2 0 1 1 4 0v5h1l1-2a2 2 0 1 1 4 0v1l3 2a2 2 0 0 1 1 2v4a4 4 0 0 1-4 4h-6a4 4 0 0 1-4-4v-4a2 2 0 0 1 2-2z" fill="none" stroke="currentColor" stroke-width="1.8"/>' },
  { id: 'wood',   label: 'Wood Beam',  key: '2', icon: '<rect x="3" y="9" width="18" height="6" rx="1" fill="#b07a3f" stroke="#7d5426"/>' },
  { id: 'steel',  label: 'Steel Beam', key: '3', icon: '<rect x="3" y="9" width="18" height="6" rx="1" fill="#7d8ea3" stroke="#4d5d70"/><circle cx="7" cy="12" r="1.2" fill="#3d4a58"/><circle cx="17" cy="12" r="1.2" fill="#3d4a58"/>' },
  { id: 'glass',  label: 'Glass Pane', key: '4', icon: '<rect x="3" y="8" width="18" height="8" rx="1" fill="#bfe3ea" stroke="#7fb3c0"/><path d="M6 16 L14 8" stroke="#fff" stroke-width="1.5"/>' },
  { id: 'ball',   label: 'Ball',       key: '5', icon: '<circle cx="12" cy="12" r="8" fill="#e8722a" stroke="#a84e14"/><circle cx="9" cy="9" r="2.5" fill="#fff" opacity="0.7"/>' },
  { id: 'wheel',  label: 'Wheel',      key: '6', icon: '<circle cx="12" cy="12" r="8" fill="#2b2f36" stroke="#14171b"/><circle cx="12" cy="12" r="3" fill="#c8ccd2"/>' },
  { id: 'rope',   label: 'Rope',       key: '7', icon: '<path d="M4 18 C 8 6, 16 6, 20 12" fill="none" stroke="#d9b380" stroke-width="2.5"/><circle cx="4" cy="18" r="2" fill="#a8824f"/><circle cx="20" cy="12" r="2" fill="#a8824f"/>' },
  { id: 'rocket', label: 'Rocket',     key: '8', icon: '<path d="M12 3c3 2 4 6 3 9l3 3-4 1c-1 2-3 3-5 3s-2-4-1-6l-3-3 3-1c0-3 1-5 4-6z" fill="#e8722a" stroke="#a84e14"/>' },
  { id: 'bomb',   label: 'Bomb',       key: '9', icon: '<circle cx="12" cy="14" r="7" fill="#2b2f36"/><rect x="11" y="4" width="2" height="4" fill="#9fb2bf"/><path d="M13 4c2-2 4-1 4 1" fill="none" stroke="#f2b234" stroke-width="1.6"/>' },
  { id: 'erase',  label: 'Erase',      key: '0', icon: '<path d="M5 5l14 14M19 5L5 19" stroke="#e84a3f" stroke-width="2.4" stroke-linecap="round"/>' },
];

export class UI {
  constructor(callbacks) {
    this.cb = callbacks; // {onTool, onMode, onPreset, onPause, onSound, onHelp, onClear, onUndo, onTestCar, onGravity, onWind}
    this.tool = 'move';
    this.mode = 'sandbox';
    this.muted = false;
    this.paused = false;
    this.toastTimer = null;
    this.lastStats = {};
    this.buildToolbar();
    this.bind();
  }

  buildToolbar() {
    const bar = document.getElementById('toolbar');
    const title = document.createElement('div');
    title.className = 'tb-title';
    title.textContent = 'Build / Spawn';
    bar.appendChild(title);
    for (const t of TOOLS) {
      const btn = document.createElement('button');
      btn.className = 'tool';
      btn.dataset.tool = t.id;
      btn.title = `${t.label} (${t.key})`;
      btn.innerHTML = `<svg width="22" height="22" viewBox="0 0 24 24">${t.icon}</svg><span>${t.label}</span><span class="key">${t.key}</span>`;
      btn.addEventListener('click', () => this.selectTool(t.id));
      bar.appendChild(btn);
    }
    this.refreshToolButtons();
  }

  bind() {
    document.querySelectorAll('.mode-btn').forEach((b) => {
      b.addEventListener('click', () => this.selectMode(b.dataset.mode));
    });
    document.querySelectorAll('[data-preset]').forEach((b) => {
      b.addEventListener('click', () => this.cb.onPreset(b.dataset.preset));
    });
    document.getElementById('btn-pause').addEventListener('click', () => this.cb.onPause());
    document.getElementById('btn-sound').addEventListener('click', () => this.cb.onSound());
    document.getElementById('btn-help').addEventListener('click', () => this.cb.onHelp());
    document.getElementById('btn-clear').addEventListener('click', () => this.cb.onClear());
    document.getElementById('btn-undo').addEventListener('click', () => this.cb.onUndo());
    document.getElementById('btn-test-car').addEventListener('click', () => this.cb.onTestCar());
    document.getElementById('rng-gravity').addEventListener('input', (e) => this.cb.onGravity(+e.target.value));
    document.getElementById('rng-wind').addEventListener('input', (e) => this.cb.onWind(+e.target.value));
  }

  selectTool(id) {
    this.tool = id;
    this.refreshToolButtons();
    this.cb.onTool(id);
  }
  refreshToolButtons() {
    document.querySelectorAll('.tool').forEach((b) => {
      b.classList.toggle('active', b.dataset.tool === this.tool);
    });
  }

  selectMode(mode) {
    this.mode = mode;
    document.querySelectorAll('.mode-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.mode === mode);
    });
    this.cb.onMode(mode);
  }

  setPaused(p) {
    this.paused = p;
    const btn = document.getElementById('btn-pause');
    btn.textContent = p ? '▶' : '⏸';
    btn.classList.toggle('active', p);
  }
  setMuted(m) {
    this.muted = m;
    document.getElementById('btn-sound').classList.toggle('active', m);
    document.getElementById('btn-sound').textContent = m ? '✕' : '♪';
  }
  setTestCarEnabled(on) {
    document.getElementById('btn-test-car').disabled = !on;
  }

  setChallenge(name, goal, hint) {
    document.getElementById('ch-name').textContent = name;
    document.getElementById('ch-goal').textContent = goal;
    document.getElementById('ch-hint').textContent = hint;
    this.setStatus('', '');
    document.getElementById('ch-stars').textContent = '';
  }
  setStatus(text, kind) {
    const el = document.getElementById('ch-status');
    el.textContent = text;
    el.className = 'status' + (kind ? ' ' + kind : '');
  }
  setStars(n) {
    document.getElementById('ch-stars').textContent = '★'.repeat(n) + '☆'.repeat(Math.max(0, 3 - n));
  }

  // HUD numbers update only when they change (no DOM churn in the loop).
  setStats({ parts, score, fps }) {
    if (parts !== this.lastStats.parts) {
      document.getElementById('st-parts').textContent = parts;
      this.lastStats.parts = parts;
    }
    if (score !== this.lastStats.score) {
      document.getElementById('st-score').textContent = score;
      this.lastStats.score = score;
    }
    if (fps !== this.lastStats.fps) {
      document.getElementById('st-fps').textContent = fps;
      this.lastStats.fps = fps;
    }
  }

  toast(msg, ms = 2600) {
    const el = document.getElementById('toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => el.classList.remove('show'), ms);
  }

  showModal(html) {
    document.getElementById('modal-card').innerHTML = html;
    document.getElementById('modal').classList.add('show');
  }
  hideModal() {
    document.getElementById('modal').classList.remove('show');
  }
  toggleHelp() {
    document.getElementById('help').classList.toggle('hidden');
  }
}
