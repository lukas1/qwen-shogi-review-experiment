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
//   node scripts/verify-moves.cjs game.kif 77 --nodes=50000000 --multipv=5
const { parseRecord, startEngine } = require("./lib/review.cjs");
const { positionOf, describeMove } = require("./lib/notation.cjs");

const args = process.argv.slice(2);
let RECORD;
let depth;
let nodes;
let multipv = 1;
const plies = [];
for (const a of args) {
  if (a.startsWith("--depth=")) depth = Number(a.slice("--depth=".length));
  else if (a.startsWith("--nodes=")) nodes = Number(a.slice("--nodes=".length));
  else if (a.startsWith("--multipv=")) multipv = Number(a.slice("--multipv=".length));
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
    "usage: node scripts/verify-moves.cjs <record> <ply> [ply...] [--depth=N] [--nodes=N] [--multipv=N]",
  );
  process.exit(1);
}

async function main() {
  const { sfens, moves, kifTexts, nodePlies } = parseRecord(RECORD);
  console.error(`Search limits: ${limitLabel}`);
  const { engine, analyze, analyzeMulti } = await startEngine();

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
    const label = `position #${idx} (${idx % 2 === 0 ? "Black" : "White"} to move)`;
    const played = moves[idx] ? `played next: ${kifTexts[idx]} (${moves[idx]})` : "end of game";
    if (multipv > 1) {
      // Rank the candidates: this is what separates "my move was second best"
      // from "my move was off a cliff" — a bare loss number cannot tell you.
      const { lines } = await analyzeMulti(sfens[idx], LIMITS, multipv);
      console.log(`${label} | ${played}`);
      for (const l of lines) {
        const first = l.pv.split(" ")[0];
        const d = first ? describeMove(positionOf(sfens[idx]), first) : null;
        const tag = first && first === moves[idx] ? "   <-- played" : "";
        console.log(
          `   ${l.rank}. ${l.raw.padEnd(8)} ${(d ? d.text : "?").padEnd(16)}` +
            ` ${l.pv.split(" ").slice(0, 10).join(" ")}${tag}`,
        );
      }
      continue;
    }
    const a = await analyze(sfens[idx], LIMITS);
    const d = describeMove(positionOf(sfens[idx]), a.bestmove);
    console.log(
      `${label} score=${a.cp} best=${a.bestmove}${d ? ` (${d.text})` : ""} | ${played}`,
    );
    console.log(`   pv: ${a.pv}`);
  }
  engine.terminate();
  process.exit(0); // the WASM worker thread keeps the event loop alive otherwise
}

main().catch((e) => {
  console.error("FATAL", e);
  process.exit(1);
});
