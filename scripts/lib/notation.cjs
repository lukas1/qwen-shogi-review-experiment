// Position-aware USI -> Japanese (KIF-style) move notation, plus a PV replayer.
//
// Why this exists: engines speak USI ("4c2c", "B*7g"). Translating that to
// Japanese notation by hand is where reviews go wrong — と/龍 confusion,
// 角/馬 confusion, and "whose hand did the captured piece go to" errors.
// Every function here derives the piece from the actual position, so the
// notation cannot disagree with the board.
//
// Conventions used:
//   - plain move:        ５四龍        (destination square + piece)
//   - promoting move:    ４三飛成      (destination + base piece + 成)
//   - already-promoted:  ５四龍 / ５二圭 / と  (the promoted piece's own name)
//   - capture:           ３二金×２二角  (moving piece, then ×captured piece)
//   - drop:              ７一角打
const { Position, Color, PieceType, unpromotedPieceType } = require("../../vendor/tsshogi");

const KANJI = {
  [PieceType.PAWN]: "歩",
  [PieceType.LANCE]: "香",
  [PieceType.KNIGHT]: "桂",
  [PieceType.SILVER]: "銀",
  [PieceType.GOLD]: "金",
  [PieceType.BISHOP]: "角",
  [PieceType.ROOK]: "飛",
  [PieceType.KING]: "玉",
  [PieceType.PROM_PAWN]: "と",
  [PieceType.PROM_LANCE]: "杏",
  [PieceType.PROM_KNIGHT]: "圭",
  [PieceType.PROM_SILVER]: "全",
  [PieceType.HORSE]: "馬",
  [PieceType.DRAGON]: "龍",
};

// Hand display order: rook, bishop, gold, silver, knight, lance, pawn.
const HAND_ORDER = [
  PieceType.ROOK,
  PieceType.BISHOP,
  PieceType.GOLD,
  PieceType.SILVER,
  PieceType.KNIGHT,
  PieceType.LANCE,
  PieceType.PAWN,
];

const RANK_KANJI = ["", "一", "二", "三", "四", "五", "六", "七", "八", "九"];
const FULLWIDTH_DIGIT = ["", "１", "２", "３", "４", "５", "６", "７", "８", "９"];

/** "5四"-style square, full-width file digit. */
function squareText(square) {
  const file = FULLWIDTH_DIGIT[square.file] ?? String(square.file);
  const rank = RANK_KANJI[square.rank] ?? String(square.rank);
  return file + rank;
}

/** Build a Position from an SFEN string. Throws on malformed SFEN. */
function positionOf(sfen) {
  const pos = new Position();
  if (!pos.resetBySFEN(sfen)) throw new Error(`notation: invalid SFEN: ${sfen}`);
  return pos;
}

/**
 * Describe one USI move in the position `pos` (the position BEFORE the move).
 * Returns null if the move is not parseable. Shape:
 *   { usi, side, text, piece, promoted, captures, from, to }
 * `text` is the notation; `captures` is the captured piece's kanji or null.
 */
function describeMove(pos, usi) {
  const move = pos.createMoveByUSI(usi);
  if (!move) return null;
  const isDrop = typeof move.from === "string"; // PieceType enum values are strings

  // USI carries no colour, so the mover is the piece standing on `from` (or, for
  // a drop, the side to move). Never trust move.color: it just echoes the turn.
  const piece = isDrop ? null : pos.board.at(move.from);
  if (!isDrop && !piece) return null;
  const moverColor = isDrop ? pos.color : piece.color;

  const target = pos.board.at(move.to);
  const captures = target && target.color !== moverColor ? KANJI[target.type] ?? null : null;

  let text;
  let pieceType;
  let promoted = false;
  if (isDrop) {
    pieceType = move.from;
    text = squareText(move.to) + (KANJI[pieceType] ?? "?") + "打";
  } else {
    pieceType = piece.type;
    if (move.promote) {
      promoted = true;
      text = squareText(move.to) + (KANJI[unpromotedPieceType(piece.type)] ?? "?") + "成";
    } else {
      text = squareText(move.to) + (KANJI[piece.type] ?? "?");
    }
  }
  if (captures) text += "×" + captures;

  return {
    usi,
    side: moverColor === Color.BLACK ? "先" : "後",
    sideColor: moverColor,
    text,
    piece: KANJI[pieceType] ?? "?",
    pieceType,
    promoted,
    captures,
    isDrop,
    // true when the move does not belong to the side to move / target is occupied
    illegal: isDrop ? Boolean(target) : piece.color !== pos.color,
    from: isDrop ? null : move.from.usi,
    to: move.to.usi,
  };
}

/** Both hands as display strings, e.g. { black: "角桂2歩", white: "なし" }. */
function handsText(pos) {
  const fmt = (hand) => {
    const parts = [];
    for (const type of HAND_ORDER) {
      const n = hand.count(type);
      if (n > 0) parts.push((n > 1 ? String(n) : "") + (KANJI[type] ?? "?"));
    }
    return parts.length ? parts.join("") : "なし";
  };
  return { black: fmt(pos.blackHand), white: fmt(pos.whiteHand) };
}

/** One-line hand summary: "先手 角桂2歩 / 後手 金桂2歩". */
function handsLine(sfen) {
  const h = handsText(positionOf(sfen));
  return `先手手持: ${h.black}   後手手持: ${h.white}`;
}

/**
 * Replay a PV (space-separated USI moves) from `sfen`, one step at a time.
 * Returns an array of steps, each with the notation, the side to move, the
 * hands AFTER the move, and the SFEN after the move — so a report can never
 * claim a piece is "in hand" that is not there any more.
 */
function renderPv(sfen, pv, { stopOnIllegal = true } = {}) {
  const pos = positionOf(sfen);
  const steps = [];
  const tokens = String(pv || "").trim().split(/\s+/).filter(Boolean);
  for (let i = 0; i < tokens.length; i++) {
    const usi = tokens[i];
    const desc = describeMove(pos, usi);
    const move = desc ? pos.createMoveByUSI(usi) : null;
    const legal = Boolean(move) && pos.isValidMove(move) && !desc.illegal;
    if (!desc || !legal) {
      steps.push({
        n: i + 1,
        usi,
        side: desc ? desc.side : "?",
        text: `(not playable here: ${usi})`,
        error: true,
      });
      if (stopOnIllegal) break;
      continue;
    }
    pos.doMove(move);
    steps.push({
      n: i + 1,
      usi,
      side: desc.side,
      text: desc.text,
      captures: desc.captures,
      isDrop: desc.isDrop,
      handsAfter: handsText(pos),
      sfenAfter: pos.sfen,
    });
  }
  return { steps, finalSfen: pos.sfen };
}

module.exports = {
  KANJI,
  HAND_ORDER,
  squareText,
  positionOf,
  describeMove,
  handsText,
  handsLine,
  renderPv,
};
