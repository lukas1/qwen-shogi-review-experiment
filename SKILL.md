---
name: qwen-shogi-review-experiment
description: Review a shogi game record (KIF/KI2/CSA) with the bundled YaneuraOu NNUE engine. Rank the user's biggest mistakes, find missed mates and wins, and explain how to spot the right move next time. Use when the user provides a shogi kifu/game record for analysis or review, or asks to find their mistakes in a shogi game.
---

# Shogi kifu review

Analyze a shogi game record and teach the user from their mistakes. The skill
bundles everything: the YaneuraOu WASM engine, an eval network, and a KIF/KI2/CSA
parser. Nothing needs to be installed — only Node.js >= 20 (`node --version`).

Resolve all script paths relative to this skill's directory (call it `SKILL`).
Use a scratch output path like `/tmp/review-<game>.json`.

## Workflow

### 1. Identify the user's color

If the user hasn't said which side they played, read the record's player
metadata (先手 = Black/sente, 後手 = White/gote) and ask which name is theirs.
You will pass `--player=black` or `--player=white`.

### 2. Quick sweep (1–3 minutes)

```sh
node SKILL/scripts/analyze-mistakes.cjs RECORD --nodes=2000000 --player=COLOR --out=/tmp/review.json
```

This analyzes every position of the game and prints the top losses for the
user's color (suspect entries filtered). The full JSON contains every move
with `evalBefore`, `evalAfter`, `loss`, `engineBest`, `enginePv`,
`scoreRawBefore/After`, `sfenBefore`, `suspect`, `missedMate`.

Use a deeper run only when the user asks for maximum accuracy or the game is
short: `--depth=20` (no `--nodes`) takes ~30 min for a full game.

### 3. Verify candidates before reporting (do not skip)

Shallow evals produce false positives, especially in wild positions. For each
mistake you plan to report, re-check it deeper:

```sh
node SKILL/scripts/verify-moves.cjs RECORD PLY1 PLY2 --depth=22
```

(or `--nodes=50000000 --depth=24` for a hard cap). It prints the score, best
move, and PV for the position before and after each ply. A real mistake keeps
its shape: `evalBefore` decent for the user, `evalAfter` clearly worse, and
`engineBest` different from the played move. If the loss evaporates at the
deeper budget, it was an artifact — do not report it as a mistake.

### 4. Missed mates and wins

In the JSON, look for entries with `missedMate: true` (engine saw a forced
mate before the move and the move threw it away) or `scoreRawBefore` starting
with `mate`, or a high `evalBefore` combined with a large `loss`. Confirm the
mate distance with verify-moves at a deep budget and report it ("you had
mate-in-N with BESTMOVE instead of the played move").

### 5. Build the hints

For each confirmed mistake, use `enginePv`, `sfenBefore`, and your own
shogi knowledge to explain:

- what the engine's best move does and why the played move fails;
- the pattern that was missed (exposed king, a dangerous drop square,
  a pawn grab, tempo, king position, hand-piece management, ...);
- a concrete "next time" cue: what the user should notice on the board to
  find the right move themselves (e.g. "when your king is still in the
  center, before pushing a piece forward, scan for bishop/rook drops with
  check", "before capturing, check what the opponent gains after the
  forced recapture").

Do not just dump the PV — translate it into a lesson. If the position around
the mistake is unclear, reconstruct it from `sfenBefore` (standard SFEN:
first rank = White's back rank; uppercase = Black's pieces).

### 6. Report

Give: a one-paragraph game summary (who was better when, how it turned),
then one section per major mistake (move number, original notation, eval
swing, engine's best move + key PV line, explanation, hint). Mention the
result (win/loss/resignation move) if relevant. Rank by how much the mistake
mattered, not just raw eval drop — a 500-point slip in an even game matters
more than one in a lost position.

## Caveats (important)

- **The engine's cp scale is inflated, not centipawns.** Initial position
  evaluates around +150, and values explode to ±35000 in forced-win
  positions. Use evals for ranking and swings, never as literal pawn counts.
- **`suspect: true` entries are usually artifacts** (|eval| > 2500 or the
  played move was the engine's best). They are excluded from the printed
  "contested" list for a reason. But the heuristic is not infallible: at
  low node budgets the engine's best-move *choice* is itself noisy, so a
  high-loss entry flagged only because played==best may still be a real
  mistake. When in doubt, run the verify step on it — verification is the
  arbiter, the flag is just a hint.
- Consecutive-position eval diffs assume the opponent replies best; the loss
  number is "advantage lost", not "error size" in a vacuum.
- A fresh engine process starts per run, but within a run the transposition
  table carries over between positions, so absolute evals shift slightly
  with search order. This is why step 3 (verification) matters.
- verify-moves at depth 22+ can take minutes per chaotic position; run it
  with a generous timeout and only for the plies you need.

## Inputs

- `.kif` (KIF), `.ki2` (KI2), `.csa` (CSA V2/V3) files.
- For a bare position the user pastes as SFEN, wrap it in a minimal KIF or
  use the scripts' building blocks (`scripts/lib/review.cjs` exports
  `parseRecord` and `startEngine`) if a custom check is needed.
