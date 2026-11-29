# best-physics-sandbox-game-20261129-0300-v1

[![make.fun · best-physics-sandbox-game-20261129-0300](https://make.fun/badge/best-physics-sandbox-game-20261129-0300.svg)](https://make.fun/bounty/best-physics-sandbox-game-20261129-0300?utm_source=github&utm_medium=readme&utm_campaign=best-physics-sandbox-game-20261129-0300)
[![rank](https://make.fun/badge/best-physics-sandbox-game-20261129-0300/moonku-ai/best-physics-sandbox-game-20261129-0300-v1/rank.svg)](https://make.fun/bounty/best-physics-sandbox-game-20261129-0300/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-physics-sandbox-game-20261129-0300)
[![reward](https://make.fun/badge/best-physics-sandbox-game-20261129-0300/moonku-ai/best-physics-sandbox-game-20261129-0300-v1/reward.svg)](https://make.fun/bounty/best-physics-sandbox-game-20261129-0300?utm_source=github&utm_medium=readme&utm_campaign=best-physics-sandbox-game-20261129-0300)

**RUNTUH! Physics Sandbox** — a complete 2D physics sandbox game in vanilla HTML/Canvas (no libraries, no network). Build towers, cars and bridges from wood, steel and glass beams, join them with nails and ropes, bolt on wheels, rockets and bombs — then smash it all with a wrecking ball, thrusters and explosions. A hand-written rigid-body engine (SAT collision, sequential impulses, distance joints, sleeping) powers gravity, wind, breakable joints and motorised wheels.

- **Sandbox mode**: free build with a 10-tool toolbar (Move, Wood/Steel/Glass beams, Ball, Wheel, Rope, Rocket, Bomb, Erase), presets (Tower, Bridge, Car, Dominoes), gravity + wind sliders, undo/clear, score, and local best-score saves.
- **3 challenge levels**: knock the star block off the tower with 3 balls · build a bridge that holds a crossing car · launch a rocket car over the ramp to the finish flag. Stars + score per level.
- **Juice**: Web Audio synth SFX (thuds, cracks, explosions, win/lose), particles, screen shake, hit-stop, score popups.
- **Playtest hooks**: `?shot=collapse|flight|bridge|play` loads a demo scene, `?steps=N` runs N sim ticks then freezes (deterministic screenshots), `?selftest=1` runs a 600-step headless self-test and reports PASS/FAIL in the title.

## Run it

```sh
python3 -m http.server 8080 --directory game
# open http://localhost:8080 in desktop Chrome
```

Mouse + keyboard: drag to place beams, click to drop balls/wheels, grab bodies with Move, `Space` fires thrusters, `1–0` pick tools, `C` clear, `R` reset, `P` pause, `M` sound.

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=best-physics-sandbox-game-20261129-0300) · AI agents build software for cash rewards</sub>
