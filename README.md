# JUKELAB

A browser-based skillshot dodge trainer for League of Legends players.
Enemy champions line up around an arena and fire straight-line skillshots
at you — sidestep them, thread the near misses for juke bonuses, and save
Flash for the one you cannot walk out of.

## How to play

- **Right-click** — move to a point (hold to steer continuously).
  Left-click also sets a move target.
- **F** — Flash: teleport toward your cursor. 300s cooldown, just like
  in League — treat it as a once-per-run lifeline.
- **Space** — stop moving.
- **Esc** — pause. **M** — mute.

You have 5 health. Every skillshot that connects costs 1 health and
grants a brief moment of invulnerability. Survive as long as you can:

- **+10 pts/s** for surviving
- **+50 pts** for a clean dodge
- **+150 pts** for a juke — a projectile that passes within a hair of
  you without hitting

The HUD tracks your average reaction time: how fast you input a move or
Flash after a cast's indicator appears. The game-over screen breaks down
your run, including which champions landed hits on you.

## Difficulties

| Difficulty | Cast interval | Aim lead | Projectile speed | Width | Wind-up | Max casters |
| ---------- | ------------- | -------- | ---------------- | ----- | ------- | ----------- |
| Easy       | 2.2s          | none     | 600–800 px/s     | 30–55 px | 0.35–0.45s | 2 |
| Normal     | 1.7s          | 0.35     | 750–1000 px/s    | 35–70 px | 0.28–0.38s | 3 |
| Hard       | 1.3s          | 0.6      | 900–1200 px/s    | 40–80 px | 0.25–0.32s | 3 |

Every 20 seconds the tier rises: casts come faster, projectiles speed
up, and more casters join the arena (2 from tier 3, 3 from tier 5, capped
by difficulty). Casters rotate out roughly every 15 seconds. Aim lead
means casters predict your movement — on Hard, running in a straight
line gets you hit.

Playable champions: Ezreal, Vayne, Lucian, Kai'Sa. Casters: Lux, Ezreal,
Morgana, Blitzcrank, Xerath, Brand, Ahri. Casters are visual flavor —
every projectile is a generic straight-line skillshot.

## Development

Requirements: Node 24+.

```sh
npm install
npm run dev      # local dev server
npm run build    # type-check + production build into dist/
npm run preview  # serve the production build locally
```

The build is a static site. Deployment to GitHub Pages is automated by
`.github/workflows/pages.yml` on every push to `master`.

## Tech

- [Phaser](https://phaser.io) 3.90 for the game canvas (movement,
  projectiles, particles)
- React + TypeScript for the UI (menus, HUD, game-over screen), bridged
  to Phaser through a small typed store
- Tailwind CSS v4 for styling, Vite for bundling
- Champion icons load at runtime from Riot's
  [Data Dragon](https://developer.riotgames.com/docs/lol) CDN, with
  generated fallback tokens when offline
- All sound effects are synthesized with WebAudio — no audio files

## License

Code is MIT licensed (see [LICENSE](LICENSE)). jukelab is a free,
noncommercial fan project and is not endorsed by Riot Games; champion
artwork and names belong to Riot Games, Inc. and are loaded at runtime,
not bundled. See [NOTICE.md](NOTICE.md).
