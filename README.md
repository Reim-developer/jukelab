# JUKELAB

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
- In Trainer you have 5 HP; each skill that connects costs 1 HP and
  grants 0.6s of invulnerability (Ambush uses 100 HP — see Modes).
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

## Modes

- **Trainer** — the structured ramp above: 5 HP, Flash on a 300s
  cooldown, casters joining tier by tier.
- **Ambush** — you start in the arena and enemy champions gank at
  random. A red danger ping marks where the next one arrives about
  a second ahead; each ambusher casts for a few seconds, then
  leaves. You have 100 HP, every skill deals its own damage
  (10-35), health regenerates after 5s untouched, and there is no
  Flash. Expect LoL-style pings near you — including the occasional
  "?" spam — while you dodge.

## The arena and the ramp

The arena is a hand-drawn, Summoner's-Rift-inspired mid lane: a stone
lane crossed by a river, brush along the banks, and broken turrets at
both ends. Every 15 seconds the run steps up a tier — casts come
faster, projectiles speed up, wind-ups shrink, more casters join, and
from tier 3 casters sometimes combo a second cast at your new
position. Casters aim with a lead based on your current movement, so
running in a straight line is not a free dodge.

## Desktop app

Prefer a window of its own? Download the installer for Windows,
macOS or Linux from
[GitHub Releases](https://github.com/Reim-developer/jukelab/releases).
It is the same game (F11 toggles fullscreen), and it works offline
after the first launch: champion icons and splash art are cached on
your machine, and gameplay never needs a network connection. The
builds are not code-signed yet, so Windows SmartScreen may warn
(choose "More info", then "Run anyway") and macOS may ask you to
right-click the app and choose Open the first time.

## Development

```bash
npm install        # install dependencies (run at the repo root)
npm run dev        # start the dev server
npm test           # unit tests
npm run build      # production build
npm run dev:desktop    # run the desktop app
npm run build:desktop  # desktop installers for this OS
```

## Assets and licensing

The source code is MIT-licensed (see LICENSE). This repository
contains no Riot Games assets: champion icons, ability icons, splash
art and the Flash icon are loaded at runtime from Riot's Data Dragon
CDN, and the arena map and skill animations are original drawings.
jukelab is a free, noncommercial fan project under Riot Games' "Legal
Jibber Jabber" policy and is not endorsed by Riot Games (see
NOTICE.md).
