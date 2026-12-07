# Shogi Kifu Review — an AI agent skill

A portable [Agent Skills](https://agentskills.io)-compatible skill that lets an
AI coding agent (Pi, Claude Code, or anything else that reads `SKILL.md`)
review shogi game records: it finds the user's biggest mistakes, missed
mates, and explains how to spot the right move next time — with actionable
hints, not just engine dumps.

Everything is bundled and self-contained: the YaneuraOu NNUE engine compiled
to WASM, its eval network, and a KIF/KI2/CSA parser. **No dependencies to
install** — you only need Node.js ≥ 20.

## Install

```sh
git clone https://github.com/lukas1/qwen-shogi-review-experiment.git
./qwen-shogi-review-experiment/install.sh   # symlinks into ~/.agents/skills/
```

`install.sh` creates a symlink at `~/.agents/skills/qwen-shogi-review-experiment`
(point it at a different location with `./install.sh /path/to/skills`, or copy
the directory instead of symlinking if your agent doesn't follow symlinks).
Restart your agent or reload skills afterwards.

Then just hand the agent a kifu:

> "Here's my game, I played White — where did I go wrong?"

The agent will read `SKILL.md` and follow the review workflow: quick engine
sweep → deeper verification of candidates → missed-mate detection → hints.

## What's inside

```
SKILL.md                   agent instructions (the actual "skill")
scripts/
  analyze-mistakes.cjs     rank mistakes over a whole game
  verify-moves.cjs         re-check specific moves at a stronger budget
  lib/review.cjs           record parsing + USI engine driver
vendor/
  tsshogi/                 KIF/KI2/CSA parser (vendored npm package, MIT)
  yaneuraou-wasm/          YaneuraOu 9.96 WASM build (GPL-3.0) + nn.bin
install.sh                 symlink this repo into ~/.agents/skills/
```

## CLI usage (works without any AI agent too)

```sh
# analyze a whole game; default is pure depth 20 (~30 min for a full game)
node scripts/analyze-mistakes.cjs game.kif

# quick run: uniform node budget per position (~1-2 min)
node scripts/analyze-mistakes.cjs game.kif --nodes=2000000

# focus on one player's moves (black|white)
node scripts/analyze-mistakes.cjs game.kif --nodes=2000000 --player=white

# hybrid limit: stop at whichever hits first
node scripts/analyze-mistakes.cjs game.ki2 --nodes=20000000 --depth=24

# custom output path (default /tmp/mistakes.json)
node scripts/analyze-mistakes.cjs game.kif --out=/tmp/result.json

# verify specific moves at a stronger budget (default depth 24)
node scripts/verify-moves.cjs game.kif 58 101
node scripts/verify-moves.cjs game.kif 58 --nodes=50000000 --depth=26
```

Supported input formats: **KIF** (`.kif`), **KI2** (`.ki2`), **CSA** (`.csa`).

### Search limit modes

| mode | flags | when to use |
|---|---|---|
| pure depth | `--depth=N` | final/authoritative runs; consistent ply horizon |
| pure nodes | `--nodes=N` | fast iteration; uniform cost, no position can blow up |
| hybrid | both | bounded worst case with a deep horizon in quiet positions |

## How mistakes are measured

Every position of the game is analyzed once with the engine. Engine evals are
always from the side-to-move's perspective, so for the move played at position
*i*:

```
loss = eval(i) - (-eval(i+1))
```

i.e. how much of the mover's advantage disappeared after the move, assuming
the opponent replies with their best. Entries with |eval| > 2500 or where the
played move *was* the engine's best are flagged `suspect` and excluded from
the "contested" top list — in forced-win positions the engine's cp scale
explodes and consecutive-position diffs are mostly search artifacts. Confirm
any candidate with `verify-moves.cjs` at a deeper budget before reporting it.

### Caveats

- The engine's `cp` values are **not centipawns** — this YaneuraOu build
  reports an inflated scale (initial position ≈ +150). Use them for ranking
  and swings, not as literal pawn counts.
- Mate scores are converted to a capped ±3000 cp for comparability; the raw
  `score mate N` is preserved in the JSON (`scoreRawBefore/After`).
- Within one run the engine's transposition table carries over between
  positions, which shifts absolute evals slightly. The verify step exists
  for this reason.

## License and attribution

- This repository: **GPL-3.0** (see `LICENSE`), because it redistributes a
  compiled YaneuraOu binary.
- [YaneuraOu](https://github.com/yaneurao/YaneuraOu) — GPLv3 engine; the
  bundled WASM build (version 9.96, "halfKP.noeval" tournament edition) and
  its `nn.bin` eval file come from YaneuraOu's build tooling. See
  `vendor/yaneuraou-wasm/LICENSE-YaneuraOu`.
- [tsshogi](https://github.com/sunfish-shogi/tsshogi) — MIT, vendored
  (license in `vendor/tsshogi/LICENSE`).
