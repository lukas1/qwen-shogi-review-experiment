// Show a position from a record (or a bare SFEN): ASCII board, hands read from
// the SFEN hand field, and the played move in Japanese notation.
//
// Why this exists: reading SFEN by eye is error-prone — digit runs, promoted
// "+R" pairs, and hands that contain *captured enemy* pieces (so "full set minus
// what's on the board" is the wrong formula). This prints the ground truth, so
// a review never describes a piece that isn't where it claims.
//
// Usage:
//   node scripts/show-position.cjs <record> <ply> [ply...]
//   node scripts/show-position.cjs --sfen="<fen>"
//
// Options:
//   --compact   one line per position, no board
//
// Board orientation matches standard shogi diagrams: file 9 on the left,
// rank 1 (gote's back rank) at the top, sente at the bottom. Gote pieces
// carry a ＊ marker.

const path = require("node:path");
const { Square, Color } = require("../vendor/tsshogi");
const { parseRecord } = require("./lib/review.cjs");
const { positionOf, handsText, describeMove, KANJI } = require("./lib/notation.cjs");

const RANK_LABEL = ["一", "二", "三", "四", "五", "六", "七", "八", "九"];
const FULLWIDTH = { 1: "１", 2: "２", 3: "３", 4: "４", 5: "５", 6: "６", 7: "７", 8: "８", 9: "９" };
const EMPTY = "・　";
const SENTE_MARK = "　";
const GOTE_MARK = "＊";

function parseArgs(argv) {
  const out = { plies: [], sfen: null, compact: false, record: null };
  for (const a of argv) {
    if (a === "--compact") out.compact = true;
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

function boardText(sfen) {
  const pos = positionOf(sfen);
  // Cells are two full-width characters wide, so the ruler uses full-width
  // digits and a six-column indent to line up with the rank labels below.
  const header = "      " + [9, 8, 7, 6, 5, 4, 3, 2, 1].map((f) => FULLWIDTH[f] + "　").join("");
  const lines = [header];
  for (let rank = 1; rank <= 9; rank++) {
    let row = "  " + RANK_LABEL[rank - 1] + "　";
    for (let file = 9; file >= 1; file--) {
      // Square.newByXY takes (x, y) where x = 9 - file and y = rank - 1.
      const piece = pos.board.at(Square.newByXY(9 - file, rank - 1));
      if (!piece) {
        row += EMPTY;
        continue;
      }
      const mark = piece.color === Color.WHITE ? GOTE_MARK : SENTE_MARK;
      row += (KANJI[piece.type] ?? "?") + mark;
    }
    lines.push(row);
  }
  lines.push(header);
  return lines.join("\n");
}

function report(sfen, title, compact) {
  const pos = positionOf(sfen);
  const hands = handsText(pos);
  console.log("\n=== " + title + " ===");
  if (!compact) {
    console.log(boardText(sfen));
    console.log("    (＊ = 後手/gote, 　= 先手/sente)");
  }
  console.log(
    `手番: ${pos.color === Color.BLACK ? "先手 (sente)" : "後手 (gote)"}   ` +
      `先手手持: ${hands.black}   後手手持: ${hands.white}`,
  );
}

function main() {
  const args = parseArgs(process.argv.slice(2));

  if (args.sfen) {
    report(args.sfen, `SFEN ${args.sfen}`, args.compact);
    return;
  }
  if (!args.record || args.plies.length === 0) {
    console.error(
      "usage: node scripts/show-position.cjs <record> <ply> [ply...] [--compact]\n" +
        '       node scripts/show-position.cjs --sfen="<fen>" [--compact]',
    );
    process.exit(1);
  }

  const { sfens, moves, kifTexts, nodePlies } = parseRecord(path.resolve(args.record));
  for (const ply of args.plies) {
    const idx = nodePlies.indexOf(ply);
    if (idx < 0) {
      console.error(`ply ${ply} not found in record`);
      continue;
    }
    // sfens[idx] is the position BEFORE move idx; nodePlies[idx] is its ply.
    const before = sfens[idx];
    let title = `ply ${ply} — position before this move`;
    if (moves[idx]) {
      const d = describeMove(positionOf(before), moves[idx]);
      title = `ply ${ply} — played ${kifTexts[idx]} (${moves[idx]})` + (d ? `  =  ${d.text}` : "");
    }
    report(before, title, args.compact);
  }
}

if (require.main === module) main();

module.exports = { boardText, report };
