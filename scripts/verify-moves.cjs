// Verify specific moves of a game record at a deeper/stronger search budget.
//
// For each ply given, analyzes the position BEFORE that move and the position
// AFTER it, printing the engine score, best move, and PV. Useful to confirm
// that a "mistake" flagged by analyze-mistakes.cjs is real and not a
// depth-limited eval artifact (especially in wild/forced-win positions where
// the engine's cp scale explodes).
//
// Search limit modes (engine stops at whichever limit hits first):
//   --depth=24                 pure depth (default)
//   --nodes=50000000           pure nodes
//   --nodes=50000000 --depth=24   hybrid
//
// Usage: node scripts/verify-moves.cjs <record.kif|record.ki2> <ply> [ply...] [options]
//   node scripts/verify-moves.cjs game.kif 58 101 --depth=24
const { parseRecord, startEngine } = require("./lib/review.cjs");

const args = process.argv.slice(2);
let RECORD;
let depth;
let nodes;
const plies = [];
for (const a of args) {
  if (a.startsWith("--depth=")) depth = Number(a.slice("--depth=".length));
  else if (a.startsWith("--nodes=")) nodes = Number(a.slice("--nodes=".length));
  else if (/^\d+$/.test(a)) plies.push(Number(a));
  else if (!RECORD) RECORD = a;
  else {
    console.error(`unknown argument: ${a}`);
    process.exit(1);
  }
}
if (!depth && !nodes) depth = 24;
const LIMITS = { depth, nodes };
const limitLabel = [nodes && `nodes=${nodes}`, depth && `depth=${depth}`].filter(Boolean).join(" ");

if (!RECORD || plies.length === 0) {
  console.error(
    "usage: node scripts/verify-moves.cjs <record> <ply> [ply...] [--depth=N] [--nodes=N]",
  );
  process.exit(1);
}

async function main() {
  const { sfens, moves, kifTexts, nodePlies } = parseRecord(RECORD);
  console.error(`Search limits: ${limitLabel}`);
  const { engine, analyze } = await startEngine();

  // positions to analyze: before (index of the move) and after each requested ply
  const targets = new Set();
  for (const p of plies) {
    const idx = nodePlies.indexOf(p);
    if (idx < 0) {
      console.error(`ply ${p} not found in record`);
      continue;
    }
    targets.add(idx); // before the move
    if (idx + 1 < sfens.length) targets.add(idx + 1); // after the move
  }

  for (const idx of [...targets].sort((a, b) => a - b)) {
    const a = await analyze(sfens[idx], LIMITS);
    const label = `position #${idx} (${idx % 2 === 0 ? "Black" : "White"} to move)`;
    const played = moves[idx] ? `played next: ${kifTexts[idx]} (${moves[idx]})` : "end of game";
    console.log(`${label} score=${a.cp} best=${a.bestmove} | ${played}`);
    console.log(`   pv: ${a.pv}`);
  }
  engine.terminate();
  process.exit(0); // the WASM worker thread keeps the event loop alive otherwise
}

main().catch((e) => {
  console.error("FATAL", e);
  process.exit(1);
});
