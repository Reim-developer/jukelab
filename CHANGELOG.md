# Changelog

All notable changes to jukelab are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [2.3.0] - 2026-12-01

### Added

- Ambush mode: a second way to play, chosen on the menu next to
  Trainer. You start in the arena and enemy champions ambush at
  random — a red danger ping marks where the next one arrives about
  a second ahead, each ambusher casts for 6-12 seconds then leaves,
  and the pressure (spawn rate and concurrency) grows the longer
  you survive. You have 100 HP with per-skill damage (10-35, Xerath
  W hits harder in the center), health regen after 5s untouched,
  floating damage numbers, and no Flash — dodging is movement-only.
  LoL-style pings (missing "?", danger, on-my-way, assist, retreat)
  appear near you with their sounds, including occasional "?" spam
  bursts; only the danger ping carries real information. Best
  scores are tracked separately per mode, and the Ambush game-over
  screen breaks down damage taken by skill. Trainer mode is
  unchanged.

## [2.2.1] - 2026-12-01

### Fixed

- Visual tuning from a 29-run spot-check: Morgana's smoke trail,
  Lux's light motes and Ahri's heart trail were too faint to read
  in play — all three are now denser, larger and more opaque
  (trails still render below telegraphs, so indicators stay
  readable). Xerath's lightning column now stays visible for
  ~340 ms instead of vanishing within ~150 ms, with a longer
  ground scorch. Telegraph aim lines are 1 px thicker and
  brighter so they read over grass, stone and river alike. No
  gameplay numbers changed.

## [2.2.0] - 2026-12-01

### Added

- Desktop app for Windows, macOS and Linux (Electron shell around
  the same web build), published as installers on GitHub Releases
  from version tags: NSIS installer, universal dmg, AppImage and
  deb. Single-instance window at the game's native 1280x720, F11
  fullscreen, native menu. The app works offline after the first
  launch — Data Dragon icons and splash art persist in the local
  cache, and a first launch without network uses fallback tokens.
  Builds are unsigned for now, so Windows SmartScreen and macOS
  Gatekeeper warn on first run.

### Fixed

- The resolved Data Dragon version is remembered between launches,
  so cached icon URLs keep hitting when offline; icon loading also
  has a 10-second cap so a stalled CDN can no longer hang the boot
  screen.

## [2.1.1] - 2026-12-01

### Fixed

- Casters no longer spawn at top-center over the score HUD: top
  spawns are offset left/right like the bottom ones, and spawn
  filtering now excludes the top HUD strip as well as the ability
  bar (with unit tests pinning both exclusions).
- Enemy tokens and name labels no longer ghost through the defeat
  screen's translucent backdrop: casters hide when the run ends.

## [2.1.0] - 2026-12-01

### Changed

- Animation and sound fidelity pass: every skill now carries
  hand-drawn particle effects generated in code — Lux Q leaves golden
  light motes and cages you in light bars, Ezreal Q sheds golden
  sparkles, Morgana Q trails dark smoke and wraps you in turning
  chain links, Blitzcrank Q and Thresh Q fly on chains of link
  sprites (Thresh's drag pulses on each tug), Xerath W detonates as a
  jagged lightning column, Brand W erupts as a pillar of flame with
  embers, and Ahri Q trails pink hearts with a brighter return pass.
  Casters gather converging charge particles while winding up.
- Per-skill synthesized sounds: pitched cast whooshes, Xerath's
  electric zap, Brand's fire swell, metallic hook clanks, root
  chimes, and Ahri's return chime — all WebAudio synthesis, no audio
  files.

## [2.0.1] - 2026-12-01

### Fixed

- Reaction-sample floor raised from 40 ms to 80 ms: a real run
  recorded a 50 ms "best reaction", which is below the physiological
  minimum for a visual stimulus to become a motor response — click
  density during wind-up, not reaction. Samples under 80 ms are now
  discarded as pre-inputs.

## [2.0.0] - 2026-12-01

### Added

- Real champion skills: each caster throws its signature skillshot with
  its own animation — Lux Q and Morgana Q root, Blitzcrank Q pulls,
  Thresh Q drags, Xerath W and Brand W detonate as ground AoEs, Ezreal Q
  is a fast bolt, Ahri Q flies out and back. Casters glow and show a
  cast bar during wind-up.
- Summoner's-Rift-inspired mid-lane arena: diagonal stone lane, river
  crossing, brush patches, broken turrets (all hand-drawn vector art).
- Harder difficulty ramp: tiers every 15s, casters arrive sooner, and
  from tier 3 casters sometimes combo a second cast.
- Data Dragon ability icons (cast bar and game-over hit rows) and splash
  art backdrops on the menu and defeat screens, loaded at runtime.
- Monorepo restructure into `@jukelab/game-core` (pure game logic with
  unit tests) and `@jukelab/web` (Phaser + React app).

### Fixed

- Best reaction no longer shows 0 ms: reaction samples now require a
  new input strictly after the telegraph starts, and sub-40 ms
  pre-inputs are discarded.
- No champion token renders behind the menu anymore, and the menu panel
  is solid.
- Casters no longer spawn behind the bottom-center Flash HUD panel.
- The game-over and pause panels sit on a full dim backdrop.

## [1.0.0] - 2026-12-01

### Added

- Initial release: dodge generic skillshots from seven caster
  champions, Flash on a 300s cooldown, juke scoring, reaction-time
  stats, three difficulties, champion select with Data Dragon icons.
