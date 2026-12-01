# JUKELAB

[![Deploy to GitHub Pages](https://github.com/Reim-developer/jukelab/actions/workflows/pages.yml/badge.svg)](https://github.com/Reim-developer/jukelab/actions/workflows/pages.yml)

A browser-based skillshot dodge trainer for League of Legends players.
Enemy champions cast their real signature skills at you — sidestep the
bindings, juke the hooks, step out of the AoEs, and save your Flash for
the one you cannot walk away from.

**Play it:** https://reim-developer.github.io/jukelab/

## How to play

- **Right-click** to move (hold to steer); left-click also moves.
- **F** — Flash toward the cursor (300s cooldown, once per run in
  practice).
- **Space** — stop. **Esc** — pause. **M** — mute.
- You have 5 HP. Each skill that connects costs 1 HP and grants 0.6s
  of invulnerability.
- Dodge cleanly for +50, thread a near miss for a **JUKE!** +150, and
  earn +10 per second survived.
- Your reaction time is measured from the moment a telegraph appears
  to your first new input after it.

## The skills

Each caster throws only its signature skill, with its real effect:

| Champion    | Skill            | Effect                                    |
| ----------- | ---------------- | ----------------------------------------- |
| Lux         | Q Light Binding  | Root 0.9s                                 |
| Ezreal      | Q Mystic Shot    | Fast, thin bolt                           |
| Morgana     | Q Dark Binding   | Slow, wide, root 1.3s                     |
| Blitzcrank  | Q Rocket Grab    | Pulls you to the caster                   |
| Thresh      | Q Death Sentence | Drags you toward the caster in two steps  |
| Xerath      | W Eye of Destruction | Ground AoE, 0.75s delay               |
| Brand       | W Pillar of Flame | Ground AoE, 0.55s delay                  |
| Ahri        | Q Orb of Deception | Flies out and back; can hit on each pass |

Skill effects are hand-drawn particles generated in code — light
motes, smoke, chain links, lightning, flame and hearts — with
synthesized per-skill sounds.

## The arena and the ramp

The arena is a hand-drawn, Summoner's-Rift-inspired mid lane: a stone
lane crossed by a river, brush along the banks, and broken turrets at
both ends. Every 15 seconds the run steps up a tier — casts come
faster, projectiles speed up, wind-ups shrink, more casters join, and
from tier 3 casters sometimes combo a second cast at your new
position. Casters aim with a lead based on your current movement, so
running in a straight line is not a free dodge.

## Project structure

```
jukelab/
├── packages/
│   ├── game-core/   @jukelab/game-core — pure TypeScript game logic
│   │   ├── src/     skill data, difficulty math, geometry, reaction
│   │   │            sampling, spawn logic (zero runtime dependencies)
│   │   └── tests/   vitest unit tests
│   └── web/         @jukelab/web — the playable app
│       ├── public/  favicon
│       └── src/     Phaser scenes, React UI, Data Dragon loading
├── .github/workflows/pages.yml   GitHub Pages deploy
└── package.json     npm workspaces root
```

The web app renders with Phaser 3 and React + Tailwind CSS; all
scoring, collision, difficulty and reaction rules live in game-core so
they can be unit-tested without a browser.

## Development

```bash
npm install        # install all workspaces (run at the repo root)
npm run dev        # build game-core, then start the Vite dev server
npm test           # game-core unit tests (vitest)
npm run build      # production build -> packages/web/dist
```

### Scripts

| Script              | What it does                                  |
| ------------------- | --------------------------------------------- |
| `npm run dev`       | Build game-core and start the dev server      |
| `npm run build`     | Build game-core, then the web production dist |
| `npm run preview`   | Preview the production build locally          |
| `npm test`          | Run the game-core unit tests                  |
| `npm run typecheck` | Type-check both packages                      |
| `npm run lint`      | ESLint over the whole repo                    |
| `npm run format`    | Prettier over sources and tests               |

## Assets and licensing

The source code is MIT-licensed (see LICENSE). This repository
contains no Riot Games assets: champion icons, ability icons, splash
art and the Flash icon are loaded at runtime from Riot's Data Dragon
CDN, and the arena map and skill animations are original vector
drawings. jukelab is a free, noncommercial fan project under Riot
Games' "Legal Jibber Jabber" policy and is not endorsed by Riot Games
(see NOTICE.md).
