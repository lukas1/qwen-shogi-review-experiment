// Shared helpers: load a KIF/KI2 record into a position/move sequence,
// and drive the vendored YaneuraOu WASM engine over USI.
const fs = require("node:fs");
const path = require("node:path");
const { importKIF, importKI2, importCSA, Position, Move } = require("../../vendor/tsshogi");
const YaneuraOu = require("../../vendor/yaneuraou-wasm/yaneuraou.halfkp.noeval.js");

const WASM_LIB = path.join(__dirname, "../../vendor/yaneuraou-wasm");
const NN_FILE = path.join(WASM_LIB, "eval/nn.bin");
const MATE_CP = 3000;

/**
 * Parse a KIF, KI2 or CSA file into:
 *  - sfens[i]: SFEN of the position BEFORE move i+1 (sfens[0] = start position)
 *  - moves[i]: USI move played in sfens[i] (moves[i] is played at sfens[i])
 *  - kifTexts[i]: original move text, e.g. "７六歩"
 *  - nodePlies[i]: original ply number in the record
 */
function parseRecord(file) {
  const text = fs.readFileSync(file, "utf8");
  const ext = path.extname(file).toLowerCase();
  let record;
  if (ext === ".csa") record = importCSA(text);
  else if (ext === ".ki2" || /KI2形式/.test(text.slice(0, 4096))) record = importKI2(text);
  else record = importKIF(text);
  if (record instanceof Error) throw new Error(`record parse error: ${record.message}`);
  const pos = new Position();
  pos.resetBySFEN(record.initialPosition.sfen);
  const sfens = [pos.sfen];
  const moves = [];
  const kifTexts = [];
  const nodePlies = [];
  for (const node of record.moves) {
    if (node.move instanceof Move) {
      if (!pos.doMove(node.move)) {
        throw new Error(`illegal move ${node.move.usi} at ply ${node.ply}: ${node.displayText}`);
      }
      moves.push(node.move.usi);
      kifTexts.push(node.displayText);
      nodePlies.push(node.ply);
      sfens.push(pos.sfen);
    }
    // special nodes (start/resign/draw/...) produce no new position; skipped
  }
  return { sfens, moves, kifTexts, nodePlies, record };
}

/** Start the WASM engine in-process; returns { engine, send, waitUntil, analyze } */
async function startEngine() {
  const wasmBinary = await fs.promises.readFile(path.join(WASM_LIB, "yaneuraou.halfkp.noeval.wasm"));
  const engine = await YaneuraOu({ wasmBinary });
  engine.FS.mkdir("/eval");
  engine.FS.writeFile("/eval/nn.bin", fs.readFileSync(NN_FILE));

  const lines = [];
  engine.addMessageListener((l) => lines.push(l));
  const waitUntil = (pred, ms = 600000) =>
    new Promise((resolve, reject) => {
      const t = setInterval(() => {
        if (lines.some(pred)) {
          clearInterval(t);
          resolve();
        }
      }, 20);
      setTimeout(() => {
        clearInterval(t);
        reject(new Error("engine timeout"));
      }, ms);
    });
  const send = (c) => engine.postMessage(c);

  send("usi");
  await waitUntil((l) => l === "usiok");
  send("isready");
  await waitUntil((l) => l === "readyok");

  /**
   * Analyze a position (SFEN). Limits: pass { depth } and/or { nodes };
   * the engine stops at whichever limit is hit first (pure depth, pure
   * nodes, or hybrid). Returns { depth, cp, pv, bestmove }.
   */
  async function analyze(sfen, limits = {}) {
    const a = await analyzeMulti(sfen, limits, 1);
    return { ...a.lines[0], bestmove: a.bestmove };
  }

  /**
   * Like analyze(), but returns the top `multipv` principal variations, ranked.
   * Useful for telling "my move was second best" apart from "my move was off a
   * cliff": the loss number alone cannot show what the alternatives were worth.
   * Returns { lines: [{ rank, depth, cp, raw, pv }], bestmove }.
   */
  async function analyzeMulti(sfen, limits = {}, multipv = 3) {
    const goParts = [];
    if (limits.nodes) goParts.push(`nodes ${limits.nodes}`);
    if (limits.depth) goParts.push(`depth ${limits.depth}`);
    if (goParts.length === 0) throw new Error("analyzeMulti: no search limit given");
    // Only touch MultiPV when it differs from the engine default, so the common
    // analyze() path sends no extra commands.
    if (multipv > 1) send(`setoption name MultiPV value ${multipv}`);
    lines.length = 0;
    send(`position sfen ${sfen}`);
    send(`go ${goParts.join(" ")}`);
    await waitUntil((l) => l.startsWith("bestmove"));
    const infos = lines.filter((l) => l.startsWith("info"));
    const deepest = new Map();
    for (const info of infos) {
      const rank = Number(info.match(/multipv (\d+)/)?.[1] ?? 1);
      const depth = Number(info.match(/ depth (\d+)/)?.[1] ?? 0);
      const m = info.match(/ score (cp|mate) (-?\d+)/);
      if (!m) continue;
      const prev = deepest.get(rank);
      if (!prev || depth > prev.depth) {
        deepest.set(rank, {
          rank,
          depth,
          ...scoreOf(m),
          pv: info.split(" pv ")[1] ?? "",
        });
      }
    }
    const bm = lines.find((l) => l.startsWith("bestmove"));
    // Leave MultiPV at 1 so a later analyze() in the same run is unaffected.
    if (multipv > 1) send("setoption name MultiPV value 1");
    const out = [...deepest.values()].sort((a, b) => a.rank - b.rank);
    return { lines: out, bestmove: bm ? bm.split(/\s+/)[1] : null };
  }

  return { engine, send, waitUntil, analyze, analyzeMulti, lines };
}

/** Convert one `score <cp|mate> <n>` match into { cp, raw }. */
function scoreOf(m) {
  let cp = Number(m[2]);
  if (m[1] === "mate") {
    cp = Math.sign(cp) * (MATE_CP - (Math.abs(cp) - 1) * 10);
    cp = Math.max(-MATE_CP, Math.min(MATE_CP, cp));
  }
  return { cp, raw: `${m[1]} ${m[2]}` };
}

/** Pick the deepest info line with a score; convert mate to capped cp. */
function deepestScore(infos) {
  let best = null;
  for (const info of infos) {
    const depth = Number(info.match(/ depth (\d+)/)?.[1] ?? 0);
    const m = info.match(/ score (cp|mate) (-?\d+)/);
    if (!m) continue;
    if (!best || depth > best.depth) {
      best = { depth, ...scoreOf(m), pv: info.split(" pv ")[1] ?? "" };
    }
  }
  return best ?? { depth: 0, cp: 0, pv: "", raw: "?" };
}

module.exports = { parseRecord, startEngine, deepestScore, scoreOf, MATE_CP };
