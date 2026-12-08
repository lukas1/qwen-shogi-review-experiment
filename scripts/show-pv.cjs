// Replay an engine PV move by move, printing Japanese notation and the hands
// after every move.
//
// Why this exists: describing a variation from the raw USI line is where
// reviews go wrong. Hand-translating "3a6d" invites 角/馬 mistakes, and
// claiming "he has a rook in hand" without replaying the line invites state
// mistakes (a captured piece changes hands mid-PV, and a drop can *use* a
// piece that only arrived two moves earlier). This script walks the position
// forward so every statement about a piece or a hand is read off the board.
//
// Usage:
//   node scripts/show-pv.cjs <record> --ply=N --pv="4c2c 3d3e 3b2b ..."
//   node scripts/show-pv.cjs --sfen="<fen>" --pv="..."
//
// Options:
//   --pv="..."   space-separated USI moves (required)
//   --ply=N      start from the position before this ply of <record>
//   --sfen=".."  start from this SFEN instead of a record
//   --board      also print the board after the last move
//   --keep-going do not stop at the first unplayable move
//
// Exits non-zero if the PV could not be played to the end, so a caller can
// tell "I stopped early" from "this is the whole line".

const path = require("node:path");
const { parseRecord } = require("./lib/review.cjs");
const { positionOf, renderPv, handsText } = require("./lib/notation.cjs");
const { boardText } = require("./show-position.cjs");

function parseArgs(argv) {
  const out = { plies: [], sfen: null, pv: null, board: false, keepGoing: false, record: null };
  for (const a of argv) {
    if (a === "--board") out.board = true;
    else if (a === "--keep-going") out.keepGoing = true;
    else if (a.startsWith("--pv=")) out.pv = a.slice("--pv=".length);
    else if (a.startsWith("--ply=")) out.plies.push(Number(a.slice("--ply=".length)));
    else if (a.startsWith("--sfen=")) out.sfen = a.slice("--sfen=".length);
    else if (/^\d+$/.test(a)) out.plies.push(Number(a));
    else if (!out.record) out.record = a;
    else {
      console.error(`unknown argument: ${a}`);
      process.exit(1);
    }
  }
  return out;
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!args.pv) {
    console.error(
      "usage: node scripts/show-pv.cjs <record> --ply=N --pv=\"<usi moves>\" [--board]\n" +
        '       node scripts/show-pv.cjs --sfen="<fen>" --pv="<usi moves>" [--board]',
    );
    process.exit(1);
  }

  let sfen;
  let label;
  if (args.sfen) {
    sfen = args.sfen;
    label = `SFEN ${sfen}`;
  } else {
    if (!args.record || args.plies.length === 0) {
      console.error("give <record> --ply=N, or --sfen=...");
      process.exit(1);
    }
    const ply = args.plies[0];
    const { sfens, moves, kifTexts, nodePlies } = parseRecord(path.resolve(args.record));
    const idx = nodePlies.indexOf(ply);
    if (idx < 0) {
      console.error(`ply ${ply} not found in record`);
      process.exit(1);
    }
    sfen = sfens[idx];
    const played = moves[idx] ? `${kifTexts[idx]} (${moves[idx]})` : "end of game";
    label = `position before ply ${ply} (played ${played})`;
  }

  const start = positionOf(sfen);
  const startHands = handsText(start);
  console.log(`\n### ${label}`);
  console.log(`SFEN: ${sfen}`);
  console.log(
    `手番: ${start.color === "black" ? "先手" : "後手"}   ` +
      `先手手持: ${startHands.black}   後手手持: ${startHands.white}`,
  );

  const { steps, finalSfen } = renderPv(sfen, args.pv, { stopOnIllegal: !args.keepGoing });
  console.log("");
  for (const s of steps) {
    if (s.error) {
      console.log(`  ${String(s.n).padStart(2)}. ${s.side} ${s.text}`);
      continue;
    }
    const hands = `先[${s.handsAfter.black}] 後[${s.handsAfter.white}]`;
    console.log(
      `  ${String(s.n).padStart(2)}. ${s.side} ${s.text.padEnd(18)} ${s.usi.padEnd(7)} ${hands}`,
    );
  }
  const tokens = args.pv.trim().split(/\s+/).filter(Boolean);
  const truncated = steps.length < tokens.length;
  const hadError = steps.some((s) => s.error);
  if (truncated) console.log(`\n  ... stopped after ${steps.length} of ${tokens.length} moves`);
  console.log(`\nfinal SFEN: ${finalSfen}`);
  if (args.board) console.log("\n" + boardText(finalSfen));
  process.exit(truncated || hadError ? 2 : 0);
}

if (require.main === module) main();
module.exports = { parseArgs };
