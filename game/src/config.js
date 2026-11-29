// RUNTUH! Physics Sandbox — every tunable number lives here.
// Units are pixels, seconds and kilograms-ish (mass is relative, not SI).
export const CONFIG = {
  // --- simulation ---
  gravity: 1400,            // px/s^2 downward
  tickHz: 60,               // fixed simulation rate
  substeps: 4,              // physics substeps per tick (stability for stacks; 2 was too few — 5-floor towers crept down and nails broke)
  constraintIterations: 12,  // joint + contact solver passes per substep (8 left tall stacks unconverged)
  maxSpeed: 2600,           // px/s clamp, keeps speed/tick below thinnest wall
  linearDamping: 0.12,      // air drag per second (velocity *= 1 - damp*dt)
  angularDamping: 0.25,
  sleepSpeed: 14,           // below this speed a body may fall asleep
  sleepTime: 0.6,           // seconds of calm before sleeping
  positionCorrection: 0.6,  // Baumgarte-ish positional push-out per iteration
  slop: 0.5,                // allowed penetration before correction (px)

  // --- world ---
  worldWidth: 2400,
  worldHeight: 1400,
  groundY: 1180,
  skyTop: '#bfe0f2',
  skyBottom: '#f6e7c8',

  // --- materials (mass is density * area; restitution 0..1; friction 0..1) ---
  materials: {
    wood:  { density: 0.0016, restitution: 0.15, friction: 0.55, breakImpulse: 9000,  color: '#b07a3f', edge: '#7d5426' },
    steel: { density: 0.0042, restitution: 0.08, friction: 0.35, breakImpulse: 26000, color: '#7d8ea3', edge: '#4d5d70' },
    glass: { density: 0.0012, restitution: 0.25, friction: 0.20, breakImpulse: 2600,  color: '#bfe3ea', edge: '#7fb3c0' },
    ball:  { density: 0.0022, restitution: 0.55, friction: 0.40, breakImpulse: 1e9,   color: '#e8722a', edge: '#a84e14' },
    wheel: { density: 0.0028, restitution: 0.30, friction: 0.90, breakImpulse: 1e9,   color: '#2b2f36', edge: '#14171b' },
    rope:  { density: 0.0009, restitution: 0.05, friction: 0.30, breakImpulse: 5200,  color: '#d9b380', edge: '#a8824f' },
    rock:  { density: 0.0030, restitution: 0.10, friction: 0.70, breakImpulse: 1e9,   color: '#8d8578', edge: '#5f594f' },
  },

  // --- joints ---
  nailBreakImpulse: 7000,   // a nailed beam joint snaps above this strain
  ropeBreakImpulse: 5200,
  motorTorque: 600000,       // wheel motor strength: must beat the contact-friction brake on the spin (900 -> 0.8 rad/s, 120k -> 2 rad/s); 600k rolls a car at ~200 px/s
  motorMaxSpeed: 9,         // rad/s wheel target speed

  // --- tools ---
  bombRadius: 170,
  bombImpulse: 150000,
  thrusterAccel: 2000,     // rocket thrust as acceleration on the host body (mass-independent: a light beam and a heavy car get the same push, so the bolt never has to transmit a huge force)
  thrusterFuel: 1.6,       // seconds of burn per rocket; refills when not firing
  grabStiffness: 0.25,

  // --- juice ---
  maxParticles: 600,
  shakeDecay: 1.4,
  hitStopMs: 55,

  // --- palette / UI ---
  ui: {
    panel: '#1f2a33',
    panelEdge: '#31424f',
    accent: '#e8722a',
    accentText: '#ffffff',
    text: '#eef3f6',
    muted: '#9fb2bf',
    good: '#7ec850',
    warn: '#f2b234',
    danger: '#e84a3f',
    sky: '#bfe0f2',
  },
};
