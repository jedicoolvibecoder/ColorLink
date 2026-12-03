#!/usr/bin/env node
"use strict";

const assert = require("assert");
const path = require("path");
const CL = require(path.join(__dirname, "..", "js", "engine.js"));

let passed = 0;
let failed = 0;
const failures = [];

function test(name, fn) {
  try {
    fn();
    passed++;
  } catch (err) {
    failed++;
    failures.push({ name, error: err });
    console.error("FAIL  " + name);
    console.error("      " + (err && err.stack ? err.stack.split("\n").slice(0, 4).join("\n      ") : err));
  }
}

function eq(a, b, msg) {
  assert.strictEqual(a, b, msg);
}

function ok(v, msg) {
  assert.ok(v, msg);
}

function board10() {
  return CL.getBoard("plain10");
}

function matchOn(boardId, firstSeat, now) {
  const m = CL.createMatch({ seed: "test-seed", firstSeat: firstSeat == null ? 0 : firstSeat });
  m.boardId = boardId || "plain10";
  return CL.startRound(m, now || 0);
}

function straightPath(r1, c1, r2, c2) {
  const path = [];
  if (r1 === r2) {
    const step = c2 > c1 ? 1 : -1;
    for (let c = c1; c !== c2 + step; c += step) path.push({ r: r1, c });
  } else if (c1 === c2) {
    const step = r2 > r1 ? 1 : -1;
    for (let r = r1; r !== r2 + step; r += step) path.push({ r, c: c1 });
  } else {
    throw new Error("not a straight path");
  }
  return path;
}

function placeMany(state, moves, t0) {
  let s = state;
  let t = t0 || 0;
  for (const m of moves) {
    const r = CL.applyPlace(s, s.currentSeat, m, t);
    assert.ok(r.ok, r.error || JSON.stringify(m));
    s = r.state;
    t += 1000;
  }
  return s;
}

// ---------- boards ----------
test("14 colours A–N", () => {
  eq(CL.COLORS.join(""), "ABCDEFGHIJKLMN");
  eq(CL.COLORS.length, 14);
  CL.COLORS.forEach((c) => ok(CL.COLOR_META[c] && CL.COLOR_META[c].hex));
});

test("default board is 10×10 with no blockers", () => {
  const b = board10();
  eq(b.rows, 10);
  eq(b.cols, 10);
  eq((b.blockers || []).length, 0);
});

test("variant boards are rectangular with original X/Y patterns", () => {
  const boards = CL.getBoards();
  ok(boards.length >= 5);
  const ids = new Set();
  boards.forEach((b) => {
    ok(b.rows >= 8 && b.cols >= 8);
    ok(b.rows * b.cols >= 84, b.id + " too small for 14 paths of 6");
    ids.add(b.id);
    const cells = new Set();
    (b.blockers || []).forEach((blk) => {
      ok(blk.type === "X" || blk.type === "Y");
      ok(CL.inBounds(b, blk.r, blk.c));
      const k = CL.cellKey(blk);
      ok(!cells.has(k), "duplicate blocker");
      cells.add(k);
    });
    const free = b.rows * b.cols - (b.blockers || []).length;
    ok(free >= 84, b.id + " free=" + free);
  });
  ok(ids.has("plain10") && ids.has("posts") && ids.has("gates"));
});

test("boardForRound is deterministic and cycles variants", () => {
  const a = CL.boardForRound("seed-alpha", 0);
  const b = CL.boardForRound("seed-alpha", 0);
  eq(a.id, b.id);
  const roundIds = [0, 1, 2, 3, 4].map((i) => CL.boardForRound("seed-alpha", i).id);
  ok(new Set(roundIds).size >= 4, "should vary boards across rounds: " + roundIds.join());
});

test("coin toss is deterministic from seed", () => {
  const s1 = CL.coinTossFirstSeat("room|uidA|uidB|1");
  const s2 = CL.coinTossFirstSeat("room|uidA|uidB|1");
  eq(s1, s2);
  ok(s1 === 0 || s1 === 1);
  const seen = new Set();
  for (let i = 0; i < 40; i++) seen.add(CL.coinTossFirstSeat("seed-" + i));
  ok(seen.has(0) && seen.has(1), "hash should produce both seats across seeds");
});

// ---------- placement ----------
test("opening move must place exactly one piece", () => {
  const s = matchOn("plain10", 0, 0);
  eq(CL.expectedPlacementCount(s.pieces, true), 1);
  ok(!CL.validatePlacement(s, []).ok);
  ok(!CL.validatePlacement(s, [
    { color: "A", r: 0, c: 0 },
    { color: "B", r: 0, c: 1 }
  ]).ok);
  ok(CL.validatePlacement(s, [{ color: "A", r: 0, c: 0 }]).ok);
});

test("after opening, a turn places two different colours", () => {
  let s = matchOn("plain10", 0, 0);
  s = CL.applyPlace(s, 0, [{ color: "A", r: 0, c: 0 }], 0).state;
  eq(s.currentSeat, 1);
  eq(s.openingMove, false);
  eq(CL.expectedPlacementCount(s.pieces, false), 2);
  ok(!CL.validatePlacement(s, [{ color: "B", r: 1, c: 0 }]).ok);
  ok(!CL.validatePlacement(s, [
    { color: "B", r: 1, c: 0 },
    { color: "B", r: 1, c: 1 }
  ]).ok);
  ok(CL.validatePlacement(s, [
    { color: "B", r: 1, c: 0 },
    { color: "C", r: 1, c: 1 }
  ]).ok);
});

test("cannot place on occupied cell, off-board, or invalid colour", () => {
  let s = matchOn("plain10", 0, 0);
  s = CL.applyPlace(s, 0, [{ color: "A", r: 0, c: 0 }], 0).state;
  ok(!CL.validatePlacement(s, [
    { color: "A", r: 0, c: 0 },
    { color: "B", r: 2, c: 2 }
  ]).ok);
  ok(!CL.validatePlacement(s, [
    { color: "B", r: -1, c: 0 },
    { color: "C", r: 1, c: 1 }
  ]).ok);
  ok(!CL.validatePlacement(s, [
    { color: "Z", r: 1, c: 1 },
    { color: "C", r: 1, c: 2 }
  ]).ok);
});

test("cannot place on X or Y blockers", () => {
  const s = matchOn("posts", 0, 0);
  ok(CL.blockerAt(s.board, 2, 2) === "X");
  ok(CL.blockerAt(s.board, 4, 4) === "Y");
  ok(!CL.validatePlacement(s, [{ color: "A", r: 2, c: 2 }]).ok);
  ok(!CL.validatePlacement(s, [{ color: "A", r: 4, c: 4 }]).ok);
  ok(CL.validatePlacement(s, [{ color: "A", r: 0, c: 0 }]).ok);
});

test("at most two pieces per colour", () => {
  let s = matchOn("plain10", 0, 0);
  s = placeMany(s, [
    [{ color: "A", r: 0, c: 0 }],
    [
      { color: "A", r: 0, c: 5 },
      { color: "B", r: 1, c: 0 }
    ]
  ]);
  ok(!CL.validatePlacement(s, [
    { color: "A", r: 3, c: 3 },
    { color: "C", r: 3, c: 4 }
  ]).ok);
  eq(CL.remainingByColor(s.pieces).A, 0);
});

test("if only one colour remains, place that one piece (even if two stones left)", () => {
  const pieces = [];
  // Place both of B–N, and none of A → only colour A remains with 2 stones
  const colors = CL.COLORS.filter((c) => c !== "A");
  let r = 0, c = 0;
  colors.forEach((col) => {
    for (let n = 0; n < 2; n++) {
      pieces.push({ color: col, r, c });
      c++;
      if (c >= 10) {
        c = 0;
        r++;
      }
    }
  });
  eq(CL.colorsWithRemaining(pieces).join(""), "A");
  eq(CL.expectedPlacementCount(pieces, false), 1);
  eq(CL.totalRemaining(pieces), 2);
});

test("if exactly one stone remains, place that one", () => {
  const pieces = [];
  CL.COLORS.forEach((col, i) => {
    pieces.push({ color: col, r: 0, c: i });
    if (col !== "N") pieces.push({ color: col, r: 1, c: i });
  });
  eq(CL.totalRemaining(pieces), 1);
  eq(CL.expectedPlacementCount(pieces, false), 1);
});

test("same-turn two placements cannot share a cell", () => {
  let s = matchOn("plain10", 0, 0);
  s = CL.applyPlace(s, 0, [{ color: "A", r: 0, c: 0 }], 0).state;
  ok(!CL.validatePlacement(s, [
    { color: "B", r: 2, c: 2 },
    { color: "C", r: 2, c: 2 }
  ]).ok);
});

test("wrong seat cannot place", () => {
  const s = matchOn("plain10", 0, 0);
  const r = CL.applyPlace(s, 1, [{ color: "A", r: 0, c: 0 }], 0);
  ok(!r.ok);
});

// ---------- paths ----------
test("path shorter than 6 cells is invalid (including endpoints)", () => {
  const board = board10();
  const pieces = [
    { color: "A", r: 0, c: 0 },
    { color: "A", r: 0, c: 4 }
  ];
  const p5 = straightPath(0, 0, 0, 4); // 5 cells
  eq(p5.length, 5);
  ok(!CL.validatePath(board, pieces, p5, "A", {}).ok);
});

test("orthogonal path of exactly 6 cells is valid", () => {
  const board = board10();
  const pieces = [
    { color: "A", r: 0, c: 0 },
    { color: "A", r: 0, c: 5 }
  ];
  const p6 = straightPath(0, 0, 0, 5);
  eq(p6.length, 6);
  ok(CL.validatePath(board, pieces, p6, "A", {}).ok);
});

test("diagonal step is invalid", () => {
  const board = board10();
  const pieces = [
    { color: "A", r: 0, c: 0 },
    { color: "A", r: 5, c: 5 }
  ];
  const path = [
    { r: 0, c: 0 },
    { r: 1, c: 1 },
    { r: 2, c: 2 },
    { r: 3, c: 3 },
    { r: 4, c: 4 },
    { r: 5, c: 5 }
  ];
  const v = CL.validatePath(board, pieces, path, "A", {});
  ok(!v.ok);
  ok(/斜/.test(v.error));
});

test("path cannot revisit a cell", () => {
  const board = board10();
  const pieces = [
    { color: "A", r: 0, c: 0 },
    { color: "A", r: 0, c: 3 }
  ];
  const path = [
    { r: 0, c: 0 },
    { r: 1, c: 0 },
    { r: 1, c: 1 },
    { r: 0, c: 1 },
    { r: 0, c: 0 }, // revisit start mid-path? that's start... use other
    { r: 0, c: 2 },
    { r: 0, c: 3 }
  ];
  // cleaner loop
  const loop = [
    { r: 0, c: 0 },
    { r: 1, c: 0 },
    { r: 1, c: 1 },
    { r: 0, c: 1 },
    { r: 1, c: 1 },
    { r: 1, c: 2 },
    { r: 0, c: 2 },
    { r: 0, c: 3 }
  ];
  ok(!CL.validatePath(board, pieces, loop, "A", {}).ok);
});

test("path must start and end at the colour's two pieces", () => {
  const board = board10();
  const pieces = [
    { color: "A", r: 0, c: 0 },
    { color: "A", r: 0, c: 5 },
    { color: "B", r: 2, c: 0 }
  ];
  const path = straightPath(0, 0, 0, 5);
  path[0] = { r: 2, c: 0 };
  // not starting at A
  const broken = [{ r: 1, c: 0 }].concat(straightPath(0, 0, 0, 5).slice(0, 5));
  ok(!CL.validatePath(board, pieces, broken, "A", {}).ok);
  ok(CL.validatePath(board, pieces, straightPath(0, 0, 0, 5), "A", {}).ok);
  ok(CL.validatePath(board, pieces, straightPath(0, 5, 0, 0), "A", {}).ok);
});

test("path cannot pass through another piece", () => {
  const board = board10();
  const pieces = [
    { color: "A", r: 0, c: 0 },
    { color: "A", r: 0, c: 5 },
    { color: "B", r: 0, c: 2 }
  ];
  ok(!CL.validatePath(board, pieces, straightPath(0, 0, 0, 5), "A", {}).ok);
});

test("path cannot pass through X or Y blockers", () => {
  const board = CL.getBoard("posts");
  // X at (2,2)
  const pieces = [
    { color: "A", r: 2, c: 0 },
    { color: "A", r: 2, c: 5 }
  ];
  const path = straightPath(2, 0, 2, 5); // goes through (2,2) X
  ok(path.some((p) => p.r === 2 && p.c === 2));
  ok(!CL.validatePath(board, pieces, path, "A", {}).ok);
});

test("overlapping paths are invalid", () => {
  const board = board10();
  const pieces = [
    { color: "A", r: 0, c: 0 },
    { color: "A", r: 0, c: 5 },
    { color: "B", r: 0, c: 3 },
    { color: "B", r: 5, c: 3 }
  ];
  const pathA = straightPath(0, 0, 0, 5); // uses (0,3)
  const pathB = straightPath(0, 3, 5, 3);
  ok(CL.pathsOverlap(pathA, pathB));
  const used = {};
  pathA.forEach((p) => {
    used[CL.cellKey(p)] = "A";
  });
  ok(!CL.validatePath(board, pieces, pathB, "B", used).ok);
  const proof = CL.validateProof(board, pieces, [], { A: pathA, B: pathB });
  ok(!proof.ok);
});

test("corner crossing (isolated diagonal kiss) is invalid", () => {
  const board = board10();
  // A along row 0, B starts just past A's end and goes down: they only touch at a corner.
  const pathA = straightPath(0, 0, 0, 5);
  const pathB = straightPath(1, 6, 6, 6);
  ok(CL.crossesAtCorner(pathA, pathB));
  ok(!CL.pathsOverlap(pathA, pathB));
  const pieces = [
    { color: "A", r: 0, c: 0 },
    { color: "A", r: 0, c: 5 },
    { color: "B", r: 1, c: 6 },
    { color: "B", r: 6, c: 6 }
  ];
  const proof = CL.validateProof(board, pieces, [], { A: pathA, B: pathB });
  ok(!proof.ok, "corner cross should fail: " + (proof.error || ""));
  ok(/交叉|重疊/.test(proof.error || ""), proof.error);
});

test("non-crossing adjacent paths are allowed", () => {
  const board = board10();
  const pathA = straightPath(0, 0, 0, 5);
  const pathB = straightPath(1, 0, 1, 5);
  ok(!CL.pathsOverlap(pathA, pathB));
  ok(!CL.crossesAtCorner(pathA, pathB));
  const pieces = [
    { color: "A", r: 0, c: 0 },
    { color: "A", r: 0, c: 5 },
    { color: "B", r: 1, c: 0 },
    { color: "B", r: 1, c: 5 }
  ];
  ok(CL.validateProof(board, pieces, [], { A: pathA, B: pathB }).ok);
});

// ---------- proof with unpaired partners ----------
test("proof must place the missing partner for a singleton colour", () => {
  const board = board10();
  const pieces = [
    { color: "A", r: 0, c: 0 },
    { color: "B", r: 2, c: 0 },
    { color: "B", r: 2, c: 5 }
  ];
  const pathB = straightPath(2, 0, 2, 5);
  ok(!CL.validateProof(board, pieces, [], { B: pathB, A: straightPath(0, 0, 0, 5) }).ok);
  const extra = [{ color: "A", r: 0, c: 5 }];
  ok(CL.validateProof(board, pieces, extra, { A: straightPath(0, 0, 0, 5), B: pathB }).ok);
});

test("partner cannot be placed on blocker or occupied cell", () => {
  const board = CL.getBoard("posts");
  const pieces = [{ color: "A", r: 0, c: 0 }];
  ok(!CL.validateExtraPieces(board, pieces, [{ color: "A", r: 2, c: 2 }], false).ok);
  ok(!CL.validateExtraPieces(board, pieces, [{ color: "A", r: 0, c: 0 }], false).ok);
  ok(CL.validateExtraPieces(board, pieces, [{ color: "A", r: 0, c: 5 }], false).ok);
});

test("proof does not require placing colours that have zero pieces", () => {
  const board = board10();
  const pieces = [
    { color: "A", r: 0, c: 0 },
    { color: "A", r: 0, c: 5 }
  ];
  const v = CL.validateProof(board, pieces, [], { A: straightPath(0, 0, 0, 5) });
  ok(v.ok, v.error);
});

test("cannot add a third stone in proof for a completed pair", () => {
  const board = board10();
  const pieces = [
    { color: "A", r: 0, c: 0 },
    { color: "A", r: 0, c: 5 }
  ];
  ok(
    !CL.validateProof(board, pieces, [{ color: "A", r: 3, c: 3 }], { A: straightPath(0, 0, 0, 5) }).ok
  );
});

// ---------- declare / scoring ----------
test("cannot declare 不可能 before the opponent has placed", () => {
  const s = matchOn("plain10", 0, 0);
  eq(s.declareAvailable, false);
  ok(!CL.applyDeclareImpossible(s, 0, 0).ok);
});

test("after a placement, opponent may declare 不可能 and start a 5-minute proof", () => {
  let s = matchOn("plain10", 0, 0);
  s = CL.applyPlace(s, 0, [{ color: "A", r: 0, c: 0 }], 0).state;
  eq(s.declareAvailable, true);
  eq(s.currentSeat, 1);
  const d = CL.applyDeclareImpossible(s, 1, 1000);
  ok(d.ok, d.error);
  eq(d.state.phase, "proof");
  eq(d.state.proof.proverSeat, 0);
  eq(d.state.proof.callerSeat, 1);
  eq(d.state.timerMs, CL.PROOF_MS);
});

test("successful proof awards 1 point to the prover", () => {
  let s = matchOn("plain10", 0, 0);
  s = CL.applyPlace(s, 0, [{ color: "A", r: 0, c: 0 }], 0).state;
  s = CL.applyPlace(s, 1, [
    { color: "A", r: 0, c: 5 },
    { color: "B", r: 2, c: 0 }
  ], 1000).state;
  s = CL.applyDeclareImpossible(s, 0, 2000).state;
  // prover is seat 1; must add partner for B and draw A and B
  const proof = {
    extraPieces: [{ color: "B", r: 2, c: 5 }],
    paths: {
      A: straightPath(0, 0, 0, 5),
      B: straightPath(2, 0, 2, 5)
    }
  };
  const r = CL.applyProof(s, 1, proof, 3000);
  ok(r.ok, r.error);
  eq(r.state.scores[1], 1);
  eq(r.state.scores[0], 0);
  eq(r.state.history[0].reason, "proof-ok");
  eq(r.state.phase, "choose");
  eq(r.state.chooserSeat, 0); // loser chooses
});

test("give-up or failed-clock in proof awards the caller; illegal proof is rejected without scoring", () => {
  let s = matchOn("plain10", 0, 0);
  s = CL.applyPlace(s, 0, [{ color: "A", r: 0, c: 0 }], 0).state;
  s = CL.applyDeclareImpossible(s, 1, 1000).state;
  const bad = CL.applyProof(s, 0, { extraPieces: [], paths: {} }, 2000);
  ok(!bad.ok);
  eq(s.scores[0], 0);
  const g = CL.applyGiveUpProof(s, 0, 2000);
  ok(g.ok);
  eq(g.state.scores[1], 1);
  eq(g.state.history[0].reason, "proof-giveup");
});

test("placement timeout awards the opponent 1 point", () => {
  const s = matchOn("plain10", 0, 0);
  eq(s.timerMs, CL.PLACE_MS);
  ok(!CL.applyTimeout(s, CL.PLACE_MS - 1).ok);
  const t = CL.applyTimeout(s, CL.PLACE_MS);
  ok(t.ok, t.error);
  eq(t.state.scores[1], 1);
  eq(t.state.scores[0], 0);
  eq(t.state.lastResult.reason, "place-timeout");
});

test("proof timeout awards the caller (or opponent if auto end-game proof)", () => {
  let s = matchOn("plain10", 0, 0);
  s = CL.applyPlace(s, 0, [{ color: "A", r: 0, c: 0 }], 0).state;
  s = CL.applyDeclareImpossible(s, 1, 10).state;
  const t = CL.applyTimeout(s, 10 + CL.PROOF_MS);
  ok(t.ok);
  eq(t.state.scores[1], 1);
  eq(t.state.lastResult.reason, "proof-timeout");
});

test("when all stones are placed, last placer enters a proof phase", () => {
  // Build a state with 27 pieces already, openingMove false, current places last
  let s = matchOn("plain10", 0, 0);
  s.openingMove = false;
  s.currentSeat = 0;
  s.actorSeat = 0;
  s.declareAvailable = true;
  // 13 colours fully placed except N has 1, A-M have 2. That's 13*2+1=27
  const pieces = [];
  let r = 0, c = 0;
  function nextCell() {
    const p = { r, c };
    c++;
    if (c >= 10) {
      c = 0;
      r++;
    }
    return p;
  }
  CL.COLORS.forEach((col) => {
    const n = col === "N" ? 1 : 2;
    for (let i = 0; i < n; i++) {
      const p = nextCell();
      pieces.push({ color: col, r: p.r, c: p.c });
    }
  });
  s.pieces = pieces;
  eq(CL.totalRemaining(s.pieces), 1);
  // last N partner at 9,9 maybe — check not occupied
  const used = new Set(pieces.map((p) => CL.cellKey(p)));
  let spot = { r: 9, c: 9 };
  ok(!used.has(CL.cellKey(spot)));
  const r2 = CL.applyPlace(s, 0, [{ color: "N", r: spot.r, c: spot.c }], 50);
  ok(r2.ok, r2.error);
  eq(r2.state.phase, "proof");
  eq(r2.state.proof.proverSeat, 0);
  eq(r2.state.proof.callerSeat, null);
  eq(r2.state.timerMs, CL.PROOF_MS);
});

test("auto end-game proof success scores the last placer; give-up scores the opponent", () => {
  let s = matchOn("plain10", 0, 0);
  s.openingMove = false;
  s.currentSeat = 0;
  s.pieces = [
    { color: "A", r: 0, c: 0 },
    { color: "A", r: 0, c: 5 }
  ];
  // Pretend only A exists by filling others? For unit test, go directly to proof via placing last
  // Instead construct proof phase:
  s.phase = "proof";
  s.proof = { proverSeat: 0, callerSeat: null, extraPieces: [], paths: {} };
  s.timerMs = CL.PROOF_MS;
  s.turnStartedAt = 0;
  const okp = CL.applyProof(s, 0, { extraPieces: [], paths: { A: straightPath(0, 0, 0, 5) } }, 10);
  ok(okp.ok, okp.error);
  eq(okp.state.scores[0], 1);

  const s2 = CL.clone(s);
  const g = CL.applyGiveUpProof(s2, 0, 10);
  ok(g.ok);
  eq(g.state.scores[1], 1);
  eq(g.state.scores[0], 0);
});

// ---------- first to 3 / max 5 ----------
test("first to 3 points wins, even if fewer than 5 rounds", () => {
  let s = matchOn("plain10", 0, 0);
  for (let i = 0; i < 3; i++) {
    const r = CL.applyRoundResult(s, 0, "place-timeout", 1000 * (i + 1));
    ok(r.ok);
    s = r.state;
  }
  eq(s.scores[0], 3);
  eq(s.phase, "matchEnd");
  eq(s.winnerSeat, 0);
  eq(s.history.length, 3);
});

test("match continues until 3 or 5 rounds (3–2 after five rounds)", () => {
  let s = matchOn("plain10", 0, 0);
  const winners = [0, 1, 0, 1, 0];
  winners.forEach((w, i) => {
    if (s.phase === "matchEnd") throw new Error("ended early at " + i);
    const r = CL.applyRoundResult(s, w, "place-timeout", 1000 * (i + 1));
    ok(r.ok, r.error);
    s = r.state;
  });
  eq(s.scores[0], 3);
  eq(s.scores[1], 2);
  eq(s.phase, "matchEnd");
  eq(s.winnerSeat, 0);
  eq(s.history.length, 5);
  eq(s.history[4].round, 5);
});

test("loser of a round chooses first or second within 3 minutes", () => {
  let s = matchOn("plain10", 0, 0);
  s = CL.applyRoundResult(s, 0, "place-timeout", 0).state;
  eq(s.phase, "choose");
  eq(s.chooserSeat, 1);
  eq(s.timerMs, CL.CHOOSE_MS);
  eq(s.round, 2);
  const bad = CL.applyChooseOrder(s, 0, "first", 10);
  ok(!bad.ok);
  const ch = CL.applyChooseOrder(s, 1, "first", 10);
  ok(ch.ok, ch.error);
  eq(ch.state.phase, "place");
  eq(ch.state.firstSeat, 1);
  eq(ch.state.currentSeat, 1);
  eq(ch.state.openingMove, true);
  eq(ch.state.round, 2);
  ok(ch.state.board && ch.state.board.id);
});

test("choose-order timeout defaults to 後手 (second)", () => {
  eq(CL.CHOOSE_TIMEOUT_DEFAULT, "second");
  let s = matchOn("plain10", 0, 0);
  s = CL.applyRoundResult(s, 0, "place-timeout", 0).state;
  ok(!CL.applyChooseTimeout(s, CL.CHOOSE_MS - 1).ok);
  const t = CL.applyTimeout(s, CL.CHOOSE_MS);
  ok(t.ok, t.error);
  eq(t.state.phase, "place");
  // chooser was 1, default second → firstSeat = 0
  eq(t.state.firstSeat, 0);
  eq(t.state.chooseReason, "timeout-second");
});

test("illegal moves in the wrong phase are rejected", () => {
  const s = matchOn("plain10", 0, 0);
  ok(!CL.applyProof(s, 0, { extraPieces: [], paths: {} }, 0).ok);
  ok(!CL.applyGiveUpProof(s, 0, 0).ok);
  ok(!CL.applyChooseOrder(s, 0, "first", 0).ok);
  ok(!CL.applyRematchReady(s, 0, true).ok);
});

test("invariants catch stacked pieces and out-of-range scores", () => {
  const s = matchOn("plain10", 0, 0);
  ok(CL.invariants(s).ok);
  const bad = CL.clone(s);
  bad.pieces = [
    { color: "A", r: 0, c: 0 },
    { color: "B", r: 0, c: 0 }
  ];
  ok(!CL.invariants(bad).ok);
  const bad2 = CL.clone(s);
  bad2.scores = [9, 0];
  ok(!CL.invariants(bad2).ok);
});

test("rematch requires both ready, then resets scores with a new coin toss seed", () => {
  let s = matchOn("plain10", 0, 0);
  s = CL.applyRoundResult(s, 0, "place-timeout", 1).state;
  s = CL.applyRoundResult(s, 0, "place-timeout", 2).state;
  s = CL.applyRoundResult(s, 0, "place-timeout", 3).state;
  eq(s.phase, "matchEnd");
  s = CL.applyRematchReady(s, 0, true).state;
  eq(CL.bothRematchReady(s), false);
  s = CL.applyRematchReady(s, 1, true).state;
  ok(CL.bothRematchReady(s));
  const n = CL.rematch(s, 100, "new-seed");
  eq(n.phase, "place");
  eq(n.scores[0], 0);
  eq(n.scores[1], 0);
  eq(n.round, 1);
  eq(n.seed, "new-seed");
  eq(n.firstSeat, CL.coinTossFirstSeat("new-seed"));
});

test("startMatch uses coin toss and PLACE_MS / PROOF_MS / CHOOSE_MS constants", () => {
  eq(CL.PLACE_MS, 3 * 60 * 1000);
  eq(CL.PROOF_MS, 5 * 60 * 1000);
  eq(CL.CHOOSE_MS, 3 * 60 * 1000);
  eq(CL.POINTS_TO_WIN, 3);
  eq(CL.MAX_ROUNDS, 5);
  const m = CL.startMatch(CL.createMatch({ seed: "abc" }), 0);
  eq(m.phase, "place");
  eq(m.firstSeat, CL.coinTossFirstSeat("abc"));
  eq(m.timerMs, CL.PLACE_MS);
});

test("path extend helper starts on a piece and grows from either end", () => {
  const board = board10();
  const pieces = [
    { color: "A", r: 0, c: 0 },
    { color: "A", r: 0, c: 5 }
  ];
  const start = CL.canExtendPath([], { r: 0, c: 0 }, board, pieces, {}, "A");
  ok(start.ok);
  let path = CL.extendPath([], { r: 0, c: 0 }, start.mode);
  const mid = CL.canExtendPath(path, { r: 0, c: 1 }, board, pieces, {}, "A");
  ok(mid.ok);
  path = CL.extendPath(path, { r: 0, c: 1 }, mid.mode);
  // grow from head (the piece at 0,0) downward
  const head = CL.canExtendPath(path, { r: 1, c: 0 }, board, pieces, {}, "A");
  ok(head.ok);
  eq(head.mode, "head");
  ok(!CL.canExtendPath(path, { r: 2, c: 2 }, board, pieces, {}, "A").ok);
});

test("formatTime and reason labels", () => {
  eq(CL.formatTime(3 * 60 * 1000), "3:00");
  eq(CL.formatTime(5000), "0:05");
  eq(CL.reasonLabel("place-timeout"), "放棋逾時");
  eq(CL.reasonLabel("proof-ok"), "證明成功");
});

test("wrong prover cannot submit or give up", () => {
  let s = matchOn("plain10", 0, 0);
  s = CL.applyPlace(s, 0, [{ color: "A", r: 0, c: 0 }], 0).state;
  s = CL.applyDeclareImpossible(s, 1, 1).state;
  ok(!CL.applyProof(s, 1, { extraPieces: [{ color: "A", r: 0, c: 5 }], paths: { A: straightPath(0, 0, 0, 5) } }, 2).ok);
  ok(!CL.applyGiveUpProof(s, 1, 2).ok);
});

test("applyPlace works when Firebase omitted empty pieces array", () => {
  let s = matchOn("plain10", 0, 0);
  delete s.pieces;
  const r = CL.applyPlace(s, 0, [{ color: "A", r: 0, c: 0 }], 0);
  ok(r.ok, r.error);
  eq(r.state.pieces.length, 1);
  eq(r.state.pieces[0].color, "A");
});

test("normalizeState turns Firebase object lists into arrays", () => {
  const s = CL.normalizeState({
    phase: "place",
    round: 1,
    scores: { 0: 1, 1: 0 },
    pieces: { 0: { color: "A", r: 0, c: 0 } },
    rematchReady: { 0: false, 1: true },
    history: { 0: { reason: "proof-ok", scores: { 0: 1, 1: 0 } } },
    board: { id: "plain10", name: "x", rows: 10, cols: 10 }
  });
  ok(Array.isArray(s.pieces) && s.pieces.length === 1);
  eq(s.pieces[0].color, "A");
  ok(Array.isArray(s.scores) && s.scores[0] === 1 && s.scores[1] === 0);
  eq(s.rematchReady[0], false);
  eq(s.rematchReady[1], true);
  eq(s.history.length, 1);
  ok(Array.isArray(s.history[0].scores));
  const inv = CL.invariants(s);
  ok(inv.ok, inv.error);
});

test("applyPlace reads Firebase object-form pieces and blockers", () => {
  let s = matchOn("plain10", 0, 0);
  s = CL.applyPlace(s, 0, [{ color: "A", r: 0, c: 0 }], 0).state;
  s.pieces = { 0: s.pieces[0] };
  s.scores = { 0: 0, 1: 0 };
  s.history = {};
  s.rematchReady = { 0: false, 1: false };
  const r = CL.applyPlace(s, 1, [
    { color: "B", r: 1, c: 0 },
    { color: "C", r: 1, c: 1 }
  ], 1);
  ok(r.ok, r.error);
  eq(r.state.pieces.length, 3);
  const stacked = CL.applyPlace(s, 1, [
    { color: "B", r: 0, c: 0 },
    { color: "C", r: 1, c: 1 }
  ], 1);
  ok(!stacked.ok);

  const posts = matchOn("posts", 0, 0);
  const blockers = posts.board.blockers;
  const mapped = {};
  blockers.forEach((b, i) => {
    mapped[i] = b;
  });
  posts.board.blockers = mapped;
  delete posts.pieces;
  const onBlock = CL.applyPlace(posts, 0, [{ color: "A", r: blockers[0].r, c: blockers[0].c }], 0);
  ok(!onBlock.ok);
});

console.log("");
console.log("Passed: " + passed);
console.log("Failed: " + failed);
console.log("Total:  " + (passed + failed));
if (failed) {
  process.exit(1);
}
