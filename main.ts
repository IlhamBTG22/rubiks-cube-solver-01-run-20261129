// Rubik's Cube solver for make.fun bounty rubiks-cube-solver-01-run-20261129.
//
// Kociemba's two-phase algorithm, implemented from scratch in this file:
//   phase 1 drives the cube into the subgroup G1 (corners and edges oriented,
//   the four slice edges FR/FL/BL/BR in the slice) using coordinates
//   twist (3^7), flip (2^11) and slice (C(12,4)), pruned by BFS distance
//   tables over (twist, slice), (flip, slice) and (twist, flip);
//   phase 2 solves inside G1 with U/D quarter turns and R/L/F/B half turns
//   using corner permutation (8!), UD-edge permutation (8!) and slice-edge
//   permutation (4!).
// Phase 1 runs as IDA* over its depth limit and hands every G1 state to an
// optimal phase 2, keeping the shortest total; the inverse cube is solved
// too and the shorter of the two solutions wins. Move and pruning tables
// are generated at startup from the cubie model. The search budgets work
// in nodes, never by the clock, and the move order is fixed, so two runs
// write identical bytes.
//
// Input:  /input/<id>/cube.txt   54-letter facelet string (faces U R F D L B)
// Output: /output/<id>/solution.txt   moves (U, U2, U', ...) space separated
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/* ---------------- cube model ----------------
 * Corners: 0 URF, 1 UFL, 2 ULB, 3 UBR, 4 DFR, 5 DLF, 6 DBL, 7 DRB
 * Edges:   0 UR, 1 UF, 2 UL, 3 UB, 4 DR, 5 DF, 6 DL, 7 DB,
 *          8 FR, 9 FL, 10 BL, 11 BR
 * A cubie state is {cp, co, ep, eo}: cp[i] is the corner cubie at position i,
 * co[i] its orientation (index of its U/D sticker in the position's facelet
 * list), likewise ep/eo for edges (eo 0 when the cubie's first colour sits
 * on the position's first facelet).
 * A move table m applies as newCp[i] = cp[m.cp[i]],
 * newCo[i] = (co[m.cp[i]] + m.co[i]) % 3, and likewise for edges. */

const FACES = 'URFDLB';
const fi = (face, n) => 9 * FACES.indexOf(face) + n - 1;
// Facelets of each corner/edge position, read off the net
//   U1 U2 U3 / U4 U5 U6 / U7 U8 U9 with F at the bottom of U's picture,
//   L F R B in a row, D1..D9 below F with F at the top of D's picture.
const CORNER_FACELET = [
  [fi('U', 9), fi('R', 1), fi('F', 3)], [fi('U', 7), fi('F', 1), fi('L', 3)],
  [fi('U', 1), fi('L', 1), fi('B', 3)], [fi('U', 3), fi('B', 1), fi('R', 3)],
  [fi('D', 3), fi('F', 9), fi('R', 7)], [fi('D', 1), fi('L', 9), fi('F', 7)],
  [fi('D', 7), fi('B', 9), fi('L', 7)], [fi('D', 9), fi('R', 9), fi('B', 7)],
];
const EDGE_FACELET = [
  [fi('U', 6), fi('R', 2)], [fi('U', 8), fi('F', 2)], [fi('U', 4), fi('L', 2)], [fi('U', 2), fi('B', 2)],
  [fi('D', 6), fi('R', 8)], [fi('D', 2), fi('F', 8)], [fi('D', 4), fi('L', 8)], [fi('D', 8), fi('B', 8)],
  [fi('F', 6), fi('R', 4)], [fi('F', 4), fi('L', 6)], [fi('B', 6), fi('L', 4)], [fi('B', 4), fi('R', 6)],
];
// Colours of each cubie in the order of its home position's facelet list.
const CORNER_COLORS = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLORS = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

// The six clockwise quarter turns, derived from the net geometry above.
const BASIC = [
  // U: U-layer corners/edges cycle URF->UFL->ULB->UBR (cubie at URF moves to UFL, ...)
  { cp: [3, 0, 1, 2, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  // R: URF->UBR->DRB->DFR, UR->BR->DR->FR
  { cp: [4, 1, 2, 0, 7, 5, 6, 3], co: [2, 0, 0, 1, 1, 0, 0, 2], ep: [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  // F: URF->DFR->DLF->UFL, UF->FR->DF->FL
  { cp: [1, 5, 2, 3, 0, 4, 6, 7], co: [1, 2, 0, 0, 2, 1, 0, 0], ep: [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] },
  // D: DFR->DRB->DBL->DLF, DR->DB->DL->DF
  { cp: [0, 1, 2, 3, 5, 6, 7, 4], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  // L: UFL->DLF->DBL->ULB, UL->FL->DL->BL
  { cp: [0, 2, 6, 3, 4, 1, 5, 7], co: [0, 1, 2, 0, 0, 2, 1, 0], ep: [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  // B: UBR->ULB->DBL->DRB, UB->BL->DB->BR
  { cp: [0, 1, 3, 7, 4, 5, 2, 6], co: [0, 0, 1, 2, 0, 0, 2, 1], ep: [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] },
];

function applyMoveTo(state, m) {
  const cp = new Array(8), co = new Array(8), ep = new Array(12), eo = new Array(12);
  for (let i = 0; i < 8; i++) { const s = m.cp[i]; cp[i] = state.cp[s]; co[i] = (state.co[s] + m.co[i]) % 3; }
  for (let i = 0; i < 12; i++) { const s = m.ep[i]; ep[i] = state.ep[s]; eo[i] = (state.eo[s] + m.eo[i]) & 1; }
  return { cp, co, ep, eo };
}

const IDENTITY = () => ({ cp: [0, 1, 2, 3, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] });

// 18 moves: index = face*3 + power (0 quarter, 1 half, 2 counter-quarter).
const MOVES = [];
for (let face = 0; face < 6; face++) {
  let st = IDENTITY();
  for (let power = 0; power < 3; power++) { st = applyMoveTo(st, BASIC[face]); MOVES.push(st); }
}
const moveName = (m) => FACES[(m / 3) | 0] + ['', '2', "'"][m % 3];

/** Cubie state named by a facelet string. */
function fromFacelets(s) {
  const st = IDENTITY();
  for (let i = 0; i < 8; i++) {
    const cols = CORNER_FACELET[i].map((p) => s[p]);
    const ori = cols.findIndex((c) => c === 'U' || c === 'D');
    const key = [cols[ori], cols[(ori + 1) % 3], cols[(ori + 2) % 3]].join('');
    st.cp[i] = CORNER_COLORS.indexOf(key);
    st.co[i] = ori;
  }
  for (let i = 0; i < 12; i++) {
    const a = s[EDGE_FACELET[i][0]], b = s[EDGE_FACELET[i][1]];
    let j = EDGE_COLORS.indexOf(a + b);
    if (j >= 0) { st.ep[i] = j; st.eo[i] = 0; } else { st.ep[i] = EDGE_COLORS.indexOf(b + a); st.eo[i] = 1; }
  }
  return st;
}

/* ---------------- coordinates ---------------- */
const N_TWIST = 2187, N_FLIP = 2048, N_SLICE = 495, N_CPERM = 40320, N_EPERM = 40320, N_SPERM = 24;
const C = (n, k) => { // binomial, small n
  if (k < 0 || k > n) return 0;
  let r = 1; for (let i = 0; i < k; i++) r = (r * (n - i)) / (i + 1); return r;
};

function twistOf(co) { let t = 0; for (let i = 0; i < 7; i++) t = t * 3 + co[i]; return t; }
function coFromTwist(t) {
  const co = new Array(8).fill(0); let sum = 0;
  for (let i = 6; i >= 0; i--) { co[i] = t % 3; sum += co[i]; t = (t / 3) | 0; }
  co[7] = (3 - (sum % 3)) % 3; return co;
}
function flipOf(eo) { let f = 0; for (let i = 0; i < 11; i++) f = f * 2 + eo[i]; return f; }
function eoFromFlip(f) {
  const eo = new Array(12).fill(0); let sum = 0;
  for (let i = 10; i >= 0; i--) { eo[i] = f & 1; sum += eo[i]; f >>= 1; }
  eo[11] = sum & 1; return eo;
}
// Slice coordinate: 0 when the slice edges (cubies 8..11) sit in slice positions 8..11.
function sliceOf(ep) {
  let rank = 0, k = 0;
  for (let i = 0; i < 12; i++) if (ep[i] >= 8) { k++; rank += C(i, k); }
  return 494 - rank;
}
function epFromSlice(c) {
  let rank = 494 - c; const pos = [];
  for (let k = 4; k >= 1; k--) { let p = k - 1; while (C(p + 1, k) <= rank) p++; pos[k - 1] = p; rank -= C(p, k); }
  const ep = new Array(12); let ud = 0, sl = 8;
  for (let i = 0; i < 12; i++) ep[i] = pos.includes(i) ? sl++ : ud++;
  return ep;
}
function permRank(p) { // Lehmer code
  let r = 0; const n = p.length;
  for (let i = 0; i < n; i++) { let c = 0; for (let j = i + 1; j < n; j++) if (p[j] < p[i]) c++; r = r * (n - i) + c; }
  return r;
}
function permUnrank(r, n) {
  const avail = Array.from({ length: n }, (_, i) => i); const out = new Array(n);
  for (let i = 0; i < n; i++) { const f = fact(n - 1 - i); const k = (r / f) | 0; r -= k * f; out[i] = avail.splice(k, 1)[0]; }
  return out;
}
const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];
const fact = (n) => FACT[n];
const cornerPermOf = (cp) => permRank(cp);
const udEdgePermOf = (ep) => permRank(ep.slice(0, 8));
const slicePermOf = (ep) => permRank(ep.slice(8, 12).map((x) => x - 8));

/* ---------------- generated tables ---------------- */
const twistMove = new Uint16Array(N_TWIST * 18);
const flipMove = new Uint16Array(N_FLIP * 18);
const sliceMove = new Uint16Array(N_SLICE * 18);
const cpermMove = new Uint16Array(N_CPERM * 10);
const epermMove = new Uint16Array(N_EPERM * 10);
const spermMove = new Uint8Array(N_SPERM * 10);
const PHASE2_MOVES = [0, 1, 2, 9, 10, 11, 4, 13, 7, 16]; // U U2 U' D D2 D' R2 L2 F2 B2

function buildMoveTables() {
  for (let t = 0; t < N_TWIST; t++) {
    const co = coFromTwist(t);
    for (let m = 0; m < 18; m++) {
      const mv = MOVES[m]; const nco = new Array(8);
      for (let i = 0; i < 8; i++) nco[i] = (co[mv.cp[i]] + mv.co[i]) % 3;
      twistMove[t * 18 + m] = twistOf(nco);
    }
  }
  for (let f = 0; f < N_FLIP; f++) {
    const eo = eoFromFlip(f);
    for (let m = 0; m < 18; m++) {
      const mv = MOVES[m]; const neo = new Array(12);
      for (let i = 0; i < 12; i++) neo[i] = (eo[mv.ep[i]] + mv.eo[i]) & 1;
      flipMove[f * 18 + m] = flipOf(neo);
    }
  }
  for (let c = 0; c < N_SLICE; c++) {
    const ep = epFromSlice(c);
    for (let m = 0; m < 18; m++) {
      const mv = MOVES[m]; const nep = new Array(12);
      for (let i = 0; i < 12; i++) nep[i] = ep[mv.ep[i]];
      sliceMove[c * 18 + m] = sliceOf(nep);
    }
  }
  for (let p = 0; p < N_CPERM; p++) {
    const cp = permUnrank(p, 8);
    for (let j = 0; j < 10; j++) {
      const mv = MOVES[PHASE2_MOVES[j]]; const ncp = new Array(8);
      for (let i = 0; i < 8; i++) ncp[i] = cp[mv.cp[i]];
      cpermMove[p * 10 + j] = cornerPermOf(ncp);
    }
  }
  for (let p = 0; p < N_EPERM; p++) {
    const head = permUnrank(p, 8); const ep = head.concat([8, 9, 10, 11]);
    for (let j = 0; j < 10; j++) {
      const mv = MOVES[PHASE2_MOVES[j]]; const nep = new Array(12);
      for (let i = 0; i < 12; i++) nep[i] = ep[mv.ep[i]];
      epermMove[p * 10 + j] = udEdgePermOf(nep);
    }
  }
  for (let p = 0; p < N_SPERM; p++) {
    const tail = permUnrank(p, 4).map((x) => x + 8); const ep = [0, 1, 2, 3, 4, 5, 6, 7].concat(tail);
    for (let j = 0; j < 10; j++) {
      const mv = MOVES[PHASE2_MOVES[j]]; const nep = new Array(12);
      for (let i = 0; i < 12; i++) nep[i] = ep[mv.ep[i]];
      spermMove[p * 10 + j] = slicePermOf(nep);
    }
  }
}

// BFS distance table over coordinate pairs (a, b) with move tables ta (na x nmoves), tb (nb x nmoves).
function bfsPrune(na, nb, ta, tb, nmoves) {
  const dist = new Uint8Array(na * nb).fill(255);
  const queue = new Int32Array(na * nb);
  let head = 0, tail = 0;
  dist[0] = 0; queue[tail++] = 0;
  while (head < tail) {
    const cur = queue[head++];
    const a = (cur / nb) | 0, b = cur % nb, d = dist[cur] + 1;
    for (let m = 0; m < nmoves; m++) {
      const idx = ta[a * nmoves + m] * nb + tb[b * nmoves + m];
      if (dist[idx] === 255) { dist[idx] = d; queue[tail++] = idx; }
    }
  }
  return dist;
}

let pruneTwistSlice, pruneFlipSlice, pruneTwistFlip, pruneCPermSPerm, pruneEPermSPerm;
function buildTables() {
  buildMoveTables();
  pruneTwistSlice = bfsPrune(N_TWIST, N_SLICE, twistMove, sliceMove, 18);
  pruneFlipSlice = bfsPrune(N_FLIP, N_SLICE, flipMove, sliceMove, 18);
  pruneTwistFlip = bfsPrune(N_TWIST, N_FLIP, twistMove, flipMove, 18);
  pruneCPermSPerm = bfsPrune(N_CPERM, N_SPERM, cpermMove, spermMove, 10);
  pruneEPermSPerm = bfsPrune(N_EPERM, N_SPERM, epermMove, spermMove, 10);
}

/* ---------------- search ---------------- */
// Skip a move when its face equals the previous face, or when it is on the
// same axis as the previous move with a smaller face index (opposite faces
// commute, so one canonical order suffices).
const axisOf = (face) => face % 3;
function moveAllowed(face, prevFace) {
  if (prevFace < 0) return true;
  if (face === prevFace) return false;
  if (axisOf(face) === axisOf(prevFace) && face < prevFace) return false;
  return true;
}

let nodes = 0;
let nodeBudget = Infinity;
const BUDGET_HIT = Symbol('budget');

const h2Of = (cp, ep, sp) => Math.max(pruneCPermSPerm[cp * N_SPERM + sp], pruneEPermSPerm[ep * N_SPERM + sp]);

// Phase 2: IDA* from (cp, ep, sp) to solved, at most maxDepth moves,
// children ordered by their pruning-table distance. Returns the shortest
// move list within maxDepth, or null.
function phase2(cp0, ep0, sp0, maxDepth) {
  const path = [];
  const dfs = (cp, ep, sp, depth, limit, prevFace) => {
    if (++nodes > nodeBudget) throw BUDGET_HIT;
    if (cp === 0 && ep === 0 && sp === 0) return true;
    if (depth === limit) return false;
    if (depth + h2Of(cp, ep, sp) > limit) return false;
    const kids = [];
    for (let j = 0; j < 10; j++) {
      const m = PHASE2_MOVES[j]; const face = (m / 3) | 0;
      if (!moveAllowed(face, prevFace)) continue;
      const ncp = cpermMove[cp * 10 + j], nep = epermMove[ep * 10 + j], nsp = spermMove[sp * 10 + j];
      const nh = h2Of(ncp, nep, nsp);
      if (depth + 1 + nh <= limit) kids.push([nh, m, ncp, nep, nsp, face]);
    }
    kids.sort((a, b) => a[0] - b[0]);
    for (const [, m, ncp, nep, nsp, face] of kids) {
      path.push(m);
      if (dfs(ncp, nep, nsp, depth + 1, limit, face)) return true;
      path.pop();
    }
    return false;
  };
  for (let limit = h2Of(cp0, ep0, sp0); limit <= maxDepth; limit++) {
    path.length = 0;
    if (dfs(cp0, ep0, sp0, 0, limit, -1)) return path.slice();
  }
  return null;
}

// Merge adjacent moves of the same face (powers add mod 4; 0 drops out).
function simplify(moves) {
  const out = [];
  for (const m of moves) {
    const face = (m / 3) | 0, power = (m % 3) + 1;
    const last = out[out.length - 1];
    if (last !== undefined && ((last / 3) | 0) === face) {
      const total = ((last % 3) + 1 + power) % 4;
      out.pop();
      if (total !== 0) out.push(face * 3 + total - 1);
    } else out.push(m);
  }
  return out;
}

// Solve one cubie state. Returns a list of move indices.
// Phase 1 runs as IDA* over its depth limit; every G1 state reached at
// exactly the current limit (shallower ones were handled by earlier
// iterations) goes to phase 2 with the room left under the best total
// so far, unless its phase-2 lower bound already busts that room.
function solve(state, budget, beatLen = Infinity) {
  nodes = 0; nodeBudget = budget;
  const tw0 = twistOf(state.co), fl0 = flipOf(state.eo), sl0 = sliceOf(state.ep);
  const h1Of = (tw, fl, sl) => Math.max(pruneTwistSlice[tw * N_SLICE + sl], pruneFlipSlice[fl * N_SLICE + sl], pruneTwistFlip[tw * N_FLIP + fl]);
  let best = null, bestLen = beatLen;
  const path = [];

  // G1 states already handed to phase 2, by phase-2 coordinates and the
  // last phase-1 face (the boundary merge depends on it), with the
  // shortest phase-1 length that reached them.
  const seenG1 = new Map();
  const tryPhase2 = (g) => {
    let st = state;
    for (const m of path) st = applyMoveTo(st, MOVES[m]);
    const cp = cornerPermOf(st.cp), ep = udEdgePermOf(st.ep), sp = slicePermOf(st.ep);
    if (g + h2Of(cp, ep, sp) >= bestLen) return;
    const key = ((cp * N_EPERM + ep) * N_SPERM + sp) * 7 + (g === 0 ? 0 : ((path[g - 1] / 3) | 0) + 1);
    const prev = seenG1.get(key);
    if (prev !== undefined && prev <= g) return;
    seenG1.set(key, g);
    const p2 = phase2(cp, ep, sp, Math.min(bestLen - g - 1, 24));
    if (p2 !== null) {
      const total = simplify(path.concat(p2));
      if (total.length < bestLen) { best = total; bestLen = total.length; }
    }
  };

  const dfs1 = (tw, fl, sl, depth, limit, prevFace) => {
    if (++nodes > nodeBudget) throw BUDGET_HIT;
    if (tw === 0 && fl === 0 && sl === 0) { if (depth === limit) tryPhase2(depth); return; }
    if (depth === limit) return;
    const h = h1Of(tw, fl, sl);
    if (depth + h > limit || depth + h >= bestLen) return;
    for (let m = 0; m < 18; m++) {
      const face = (m / 3) | 0;
      if (!moveAllowed(face, prevFace)) continue;
      path.push(m);
      dfs1(twistMove[tw * 18 + m], flipMove[fl * 18 + m], sliceMove[sl * 18 + m], depth + 1, limit, face);
      path.pop();
    }
  };

  try {
    for (let limit = h1Of(tw0, fl0, sl0); limit <= 12 && limit < bestLen; limit++) {
      path.length = 0;
      dfs1(tw0, fl0, sl0, 0, limit, -1);
    }
  } catch (e) {
    if (e !== BUDGET_HIT) throw e;
  }
  return best;
}

/* ---------------- inverse cube ---------------- */
// The inverse state: cubie i sits where the state puts cubie ... solving
// the inverse and reversing the moves (each inverted) solves the cube,
// and two-phase lengths differ between the two, so the shorter wins.
function invertState(st) {
  const cp = new Array(8), co = new Array(8), ep = new Array(12), eo = new Array(12);
  for (let i = 0; i < 8; i++) { cp[st.cp[i]] = i; co[st.cp[i]] = (3 - st.co[i]) % 3; }
  for (let i = 0; i < 12; i++) { ep[st.ep[i]] = i; eo[st.ep[i]] = st.eo[i]; }
  return { cp, co, ep, eo };
}
const invertMove = (m) => { const f = (m / 3) | 0, p = m % 3; return f * 3 + (p === 1 ? 1 : 2 - p); };

/* ---------------- main ---------------- */
const NODE_BUDGET_PER_CUBE = 15000000;

buildTables();
const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
for (const id of readdirSync(I).sort()) {
  const text = readFileSync(join(I, id, 'cube.txt'), 'utf8').trim();
  const state = fromFacelets(text);
  let moves = solve(state, NODE_BUDGET_PER_CUBE) ?? [];
  if (moves.length > 0) {
    const invMoves = solve(invertState(state), NODE_BUDGET_PER_CUBE, moves.length);
    if (invMoves !== null) {
      const flipped = simplify(invMoves.slice().reverse().map(invertMove));
      if (flipped.length < moves.length) moves = flipped;
    }
  }
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), moves.map(moveName).join(' ') + '\n');
}
