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
  show-position.cjs        print a position: board, hands, moves in notation
  show-pv.cjs              replay a variation move by move, notation + hands
  lib/review.cjs           record parsing + USI engine driver
  lib/notation.cjs         position-aware USI -> Japanese notation, PV replayer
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

# rank the candidates at one position: was the played move 2nd best, or bad?
node scripts/verify-moves.cjs game.kif 77 --nodes=50000000 --multipv=5

# look at a position: board, both hands, and the move in Japanese notation
node scripts/show-position.cjs game.kif 77 85
node scripts/show-position.cjs --sfen="l3g1b1l/1ks1g1Gb1/1pn2+R1p1/p1p2sp1p/3p5/PPP1ppS1P/1K1P2P2/2S1GR3/LN6L b Nn3p 1"

# replay a variation, printing notation and the hands after every move
node scripts/show-pv.cjs game.kif --ply=77 --pv="4c2c 3d3e 3b2b 3a6d 2c3d 6d5e B*7g"
node scripts/show-pv.cjs game.kif --ply=85 --pv="4f4d 5d4d 4h4d" --board
```

Supported input formats: **KIF** (`.kif`), **KI2** (`.ki2`), **CSA** (`.csa`).

### Reading positions and variations

Two rules that keep reviews honest, both enforced by the scripts above:

1. **Never decode SFEN by eye.** `show-position.cjs` prints the board and both
   hands. Hands include *captured enemy* pieces, so "full set minus what is on
   the board" gives wrong answers as soon as anyone captures anything.
2. **Never hand-translate USI into Japanese notation.** `4c2c` is ２三龍, not
   ２三と (と is a promoted *pawn*); `3a6d` is ６四角, not 馬 (6四 is outside
   the bishop's promotion zone). `show-pv.cjs` derives every name from the
   actual position and shows the hands after each move, so you also cannot
   misattribute a captured piece.

`lib/notation.cjs` is reusable: `positionOf(sfen)`, `describeMove(pos, usi)`,
`handsText(pos)`, `renderPv(sfen, pv)`.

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
