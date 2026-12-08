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
with `evalBefore`, `evalAfter`, `loss`, `engineBest`, `engineBestText`
(the engine's best move in Japanese notation), `enginePv`,
`scoreRawBefore/After`, `sfenBefore`, `suspect`, `missedMate`.

Use a deeper run only when the user asks for maximum accuracy or the game is
short: `--depth=20` (no `--nodes`) takes ~30 min for a full game.

### 3. Look at the position — with a tool, never by eye

Do **not** decode `sfenBefore` by hand. SFEN digit runs, promoted `+R` pairs,
and hands containing *captured enemy* pieces make eyeballing unreliable; every
positional claim in a review should come from this:

```sh
node SKILL/scripts/show-position.cjs RECORD 77 85      # board + hands + move in notation
node SKILL/scripts/show-position.cjs --sfen="<fen>"   # a bare position
```

It prints the board (file 9 left, rank 1 top, gote marked ＊), both hands read
from the SFEN hand field, and the played move in Japanese notation.

### 4. Verify candidates before reporting (do not skip)

Shallow evals produce false positives, especially in wild positions. For each
mistake you plan to report, re-check it deeper:

```sh
node SKILL/scripts/verify-moves.cjs RECORD PLY1 PLY2 --depth=22
```

(or `--nodes=50000000 --depth=24` for a hard cap). It prints the score, best
move (in notation too), and PV for the position before and after each ply. A
real mistake keeps its shape: `evalBefore` decent for the user, `evalAfter`
clearly worse, and `engineBest` different from the played move. If the loss
evaporates at the deeper budget, it was an artifact — do not report it as a
mistake.

Add `--multipv=N` to see **where the played move ranked**:

```sh
node SKILL/scripts/verify-moves.cjs RECORD 77 --nodes=50000000 --multipv=5
```

This is the difference between "second best" and "off a cliff", which a bare
`loss` number cannot tell you. It marks the played line with `<-- played`.

### 5. Render any line you quote (do not hand-translate USI)

Before describing a variation in words, walk it with the tool:

```sh
node SKILL/scripts/show-pv.cjs RECORD --ply=77 --pv="4c2c 3d3e 3b2b 3a6d ..."
```

It replays the PV and prints, for every move: the side, the move in Japanese
notation, the USI, and **both hands after that move**. Exit code is non-zero if
the line could not be played to the end. Use its output verbatim in the report.

### 6. Missed mates and wins

In the JSON, look for entries with `missedMate: true` (engine saw a forced
mate before the move and the move threw it away) or `scoreRawBefore` starting
with `mate`, or a high `evalBefore` combined with a large `loss`. Confirm the
mate distance with verify-moves at a deep budget and report it ("you had
mate-in-N with BESTMOVE instead of the played move").

### 7. Build the hints

For each confirmed mistake, use `enginePv`, the position from `show-position`,
and your own shogi knowledge to explain:

- what the engine's best move does and why the played move fails;
- the pattern that was missed (exposed king, a dangerous drop square,
  a pawn grab, tempo, king position, hand-piece management, ...);
- a concrete "next time" cue: what the user should notice on the board to
  find the right move themselves (e.g. "when your king is still in the
  center, before pushing a piece forward, scan for bishop/rook drops with
  check", "before capturing, check what the opponent gains after the
  forced recapture").

Do not just dump the PV — translate it into a lesson.

### 8. Report

Give: a one-paragraph game summary (who was better when, how it turned),
then one section per major mistake (move number, original notation, eval
swing, engine's best move + key PV line, explanation, hint). Mention the
result (win/loss/resignation move) if relevant. Rank by how much the mistake
mattered, not just raw eval drop — a 500-point slip in an even game matters
more than one in a lost position.

## Notation rules (read these before writing any move in Japanese)

Engines speak USI (`4c2c`, `B*7g`). Translating that by hand is the single
most common source of wrong reviews. **Always take notation from
`engineBestText`, `show-position`, or `show-pv`.** The traps:

- **と is a promoted pawn, and nothing else.** A promoted rook is 龍, a
  promoted bishop is 馬, a promoted knight is 圭, a promoted lance is 杏.
  Writing "２三と" for a dragon move is flatly wrong.
- **A bishop/rook only becomes 馬/龍 when the move promotes.** A bishop
  moving *within* the board (e.g. 3一→6四) stays 角, because 6四 is outside
  its promotion zone. Read the promotion flag off the position, not off vibes.
- **A move that promotes is written 成** (４三飛成); a piece that is *already*
  promoted keeps its promoted name (５四龍).
- **Hands contain captured enemy pieces.** "Full set minus what is on the
  board" is the wrong formula for a hand. Read the hand field (`show-position`)
  or replay the line (`show-pv`).
- **A capture changes hands immediately.** In a PV, a piece captured on move 3
  can be *dropped* on move 7 — and it is the capturer who drops it. Never say
  "the bishop he just won" without checking whose gold took it.
- 81Dojo writes an already-promoted knight as 成桂; the standard short form is
  圭. Both are correct; `show-pv` uses 圭.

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
  with search order. This is why the verification step matters.
- verify-moves at depth 22+ can take minutes per chaotic position; run it
  with a generous timeout and only for the plies you need.
- Evals in sharp positions with many hand pieces are noisy for *both* sides.
  If the opponent shows equally huge "losses" in the same phase, say so in the
  report rather than presenting the swing as precise.

## Inputs

- `.kif` (KIF), `.ki2` (KI2), `.csa` (CSA V2/V3) files.
- Some export tools emit a slightly wrong from-square in a move (81Dojo has
  done this once: `５二成桂(52)` where the piece stood on 5一). `parseRecord`
  fails hard on such a record; the fix is to correct the from-square in the
  `.kif` and re-run, after checking it makes the whole record legal.
- For a bare position the user pastes as SFEN, use
  `scripts/show-position.cjs --sfen=...`, or the scripts' building blocks
  (`scripts/lib/review.cjs` exports `parseRecord` and `startEngine`; `scripts/lib/notation.cjs`
  exports `positionOf`, `describeMove`, `renderPv`) if a custom check is needed.
