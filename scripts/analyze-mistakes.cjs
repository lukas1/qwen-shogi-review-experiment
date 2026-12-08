// Analyze a shogi game record (KIF/KI2) and rank the biggest mistakes.
//
// Method: analyze every position of the game once with the engine, then
// compute the "loss" of each move as:
//   loss = eval(before) - (-eval(after))
// i.e. how much of the side-to-move's advantage vanished after the move
// (the opponent is assumed to reply best, since eval(after) is searched
// with the opponent to move).
//
// Search limit modes (engine stops at whichever limit hits first):
//   --depth=20              pure depth   (default; most accurate, slowest)
//   --nodes=2000000         pure nodes   (uniform cost per position, fast)
//   --nodes=20000000 --depth=24   hybrid
//
// Usage: node scripts/analyze-mistakes.cjs <record.kif|record.ki2|record.csa> [options]
//   --depth=N         search to depth N (default 20; a full game takes ~30 min)
//   --nodes=N         search N nodes per position (quick iteration runs)
//   --player=COLOR    restrict the printed lists to one player's moves
//                     (black|white; full JSON always contains both)
//   --out=file        write full JSON results here (default /tmp/mistakes.json)
//
// Notes:
//   - The engine's cp scale is inflated and explodes (±35000) in forced-win
//     positions; entries with |eval| > 2500 or played-move==best-move are
//     flagged `suspect` (likely search artifacts, not mistakes) and excluded
//     from the "contested" top list. Confirm candidates with verify-moves.cjs.
const fs = require("node:fs");
const path = require("node:path");
const { parseRecord, startEngine } = require("./lib/review.cjs");
const { positionOf, describeMove } = require("./lib/notation.cjs");

const args = process.argv.slice(2);
let RECORD;
let depth;
let nodes;
let player; // "black" | "white" | undefined
let OUT = "/tmp/mistakes.json";
for (const a of args) {
  if (a.startsWith("--depth=")) depth = Number(a.slice("--depth=".length));
  else if (a.startsWith("--nodes=")) nodes = Number(a.slice("--nodes=".length));
  else if (a.startsWith("--player=")) {
    player = a.slice("--player=".length).toLowerCase();
    if (player !== "black" && player !== "white") {
      console.error("--player must be black or white");
      process.exit(1);
    }
  } else if (a.startsWith("--out=")) OUT = a.slice("--out=".length);
  else if (!RECORD) RECORD = a;
  else {
    console.error(`unknown argument: ${a}`);
    process.exit(1);
  }
}
if (!depth && !nodes) depth = 20; // default: high fixed depth for accuracy
const LIMITS = { depth, nodes };
const limitLabel = [nodes && `nodes=${nodes}`, depth && `depth=${depth}`].filter(Boolean).join(" ");

if (!RECORD) {
  console.error(
    "usage: node scripts/analyze-mistakes.cjs <record> [--depth=N] [--nodes=N] [--player=black|white] [--out=file.json]",
  );
  process.exit(1);
}

async function main() {
  const { sfens, moves, kifTexts, nodePlies } = parseRecord(RECORD);
  console.error(`Parsed ${moves.length} moves from ${path.basename(RECORD)}`);
  console.error(`Search limits: ${limitLabel}`);

  const { engine, analyze } = await startEngine();
  const results = [];
  // Positions are built lazily and cached, so the notation lookup never
  // re-parses an SFEN it has already seen.
  const posCache = new Map();
  const posOf = (sfen) => {
    if (!posCache.has(sfen)) posCache.set(sfen, positionOf(sfen));
    return posCache.get(sfen);
  };
  for (let i = 0; i < sfens.length; i++) {
    const a = await analyze(sfens[i], LIMITS);
    results.push({ ply: nodePlies[i] ?? null, move: moves[i] ?? null, kif: kifTexts[i] ?? null, sfen: sfens[i], scoreRaw: a.raw, ...a });
    console.error(
      `[${i + 1}/${sfens.length}] ${kifTexts[i] ?? "(final position)"} (${moves[i] ?? "-"}) d=${a.depth} cp=${a.cp} best=${a.bestmove}`,
    );
  }
  engine.terminate();

  const losses = [];
  for (let k = 0; k < results.length - 1; k++) {
    const before = results[k];
    const after = results[k + 1];
    // In forced-win positions (|eval| explodes) or when the played move IS the
    // engine's best, a large "loss" is usually a search-horizon artifact,
    // not a real mistake. Flag such entries; confirm with verify-moves.cjs.
    const suspect = Math.abs(before.cp) > 2500 || before.bestmove === before.move;
    // a "missed mate": the engine already saw a forced mate before the move,
    // and the move played threw a large part of it away
    const missedMate = /^mate/.test(before.scoreRaw ?? "") && before.cp + after.cp > 300;
    losses.push({
      ply: before.ply,
      move: before.move,
      kif: before.kif,
      sfenBefore: before.sfen,
      color: before.ply % 2 === 1 ? "Black" : "White",
      evalBefore: before.cp, // side-to-move perspective before the move
      evalAfter: -after.cp, // side-to-move perspective after the move
      scoreRawBefore: before.scoreRaw,
      scoreRawAfter: after.scoreRaw,
      loss: before.cp + after.cp,
      engineBest: before.bestmove,
      engineBestText: before.bestmove
        ? describeMove(posOf(before.sfen), before.bestmove)?.text ?? null
        : null,
      enginePv: before.pv,
      suspect,
      missedMate,
    });
  }
  losses.sort((a, b) => b.loss - a.loss);

  const contested = losses.filter((l) => !l.suspect);
  const mine = (list) => (player ? list.filter((l) => l.color === player[0].toUpperCase() + player.slice(1)) : list);
  const out = {
    record: path.basename(RECORD),
    limits: LIMITS,
    player,
    worst: losses.slice(0, 10),
    worstContested: contested.slice(0, 10),
    losses,
  };
  fs.writeFileSync(OUT, JSON.stringify(out, null, 2));
  const label = player ? ` for ${player}` : "";
  console.log(`=== top 10 raw losses${label} (may include forced-win artifacts) ===`);
  console.log(JSON.stringify(mine(out.worst), null, 2));
  console.log(`=== top 10 losses in contested positions${label} (suspect entries filtered) ===`);
  console.log(JSON.stringify(mine(out.worstContested), null, 2));
  console.error(`\nfull results written to ${OUT}`);
  process.exit(0); // the WASM worker thread keeps the event loop alive otherwise
}

main().catch((e) => {
  console.error("FATAL", e);
  process.exit(1);
});
