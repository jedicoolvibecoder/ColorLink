/**
 * 顏色連線 — 純規則引擎
 * 可在瀏覽器與 Node 測試環境執行，不依賴 DOM / Firebase。
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.ColorLink = factory();
  }
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  var COLORS = "ABCDEFGHIJKLMN".split("");
  var PLACE_MS = 3 * 60 * 1000;
  var PROOF_MS = 5 * 60 * 1000;
  var CHOOSE_MS = 3 * 60 * 1000;
  var POINTS_TO_WIN = 3;
  var MAX_ROUNDS = 5;
  var CHOOSE_TIMEOUT_DEFAULT = "second";
  var VERSION = 1;

  var COLOR_META = {
    A: { hex: "#D81B3A", ink: "#fff", name: "紅", pattern: "solid" },
    B: { hex: "#F08A12", ink: "#1a1200", name: "橙", pattern: "dots" },
    C: { hex: "#F2D40F", ink: "#1a1500", name: "黃", pattern: "hstripes" },
    D: { hex: "#2FA84F", ink: "#fff", name: "綠", pattern: "vstripes" },
    E: { hex: "#148F8A", ink: "#fff", name: "青", pattern: "diag" },
    F: { hex: "#1E6FD9", ink: "#fff", name: "藍", pattern: "grid" },
    G: { hex: "#4B3FBF", ink: "#fff", name: "靛", pattern: "rings" },
    H: { hex: "#9B2FAE", ink: "#fff", name: "紫", pattern: "chevrons" },
    I: { hex: "#E84393", ink: "#fff", name: "粉", pattern: "triangles" },
    J: { hex: "#8B5A2B", ink: "#fff", name: "褐", pattern: "pluses" },
    K: { hex: "#C17F59", ink: "#1a1008", name: "杏", pattern: "diamonds" },
    L: { hex: "#00A8E8", ink: "#061018", name: "天空", pattern: "checks" },
    M: { hex: "#A3CB38", ink: "#141a06", name: "檸", pattern: "waves" },
    N: { hex: "#455A64", ink: "#fff", name: "墨", pattern: "crosses" }
  };

  var REASON_LABELS = {
    "proof-ok": "證明成功",
    "proof-giveup": "放棄證明",
    "proof-timeout": "證明逾時",
    "place-timeout": "放棋逾時",
    "timeout-second": "揀邊逾時，預設改為後手"
  };

  function fail(error) {
    return { ok: false, error: error };
  }

  function ok(state) {
    return { ok: true, state: state };
  }

  function clone(v) {
    return JSON.parse(JSON.stringify(v));
  }

  // RTDB omits empty arrays and may return lists as {0: ..., 1: ...}.
  function asArray(v) {
    if (Array.isArray(v)) return v.slice();
    if (v && typeof v === "object") {
      var keys = Object.keys(v).filter(function (k) {
        return /^\d+$/.test(k);
      });
      keys.sort(function (a, b) {
        return Number(a) - Number(b);
      });
      return keys.map(function (k) {
        return v[k];
      });
    }
    return [];
  }

  function normalizeState(state) {
    if (!state || typeof state !== "object") return state;
    var s = clone(state);
    s.pieces = asArray(s.pieces);
    s.scores = asArray(s.scores);
    s.scores = [Number(s.scores[0] || 0), Number(s.scores[1] || 0)];
    s.history = asArray(s.history);
    var rr = asArray(s.rematchReady);
    s.rematchReady = [!!rr[0], !!rr[1]];
    if (s.board) {
      s.board = clone(s.board);
      s.board.blockers = asArray(s.board.blockers);
    }
    if (s.proof) {
      s.proof = clone(s.proof);
      s.proof.extraPieces = asArray(s.proof.extraPieces);
      s.proof.paths = s.proof.paths && typeof s.proof.paths === "object" ? s.proof.paths : {};
      Object.keys(s.proof.paths).forEach(function (color) {
        s.proof.paths[color] = asArray(s.proof.paths[color]);
      });
    }
    if (s.lastResult && s.lastResult.scores) {
      var ls = asArray(s.lastResult.scores);
      s.lastResult.scores = [Number(ls[0] || 0), Number(ls[1] || 0)];
    }
    s.history.forEach(function (h) {
      if (h && h.scores) {
        var hs = asArray(h.scores);
        h.scores = [Number(hs[0] || 0), Number(hs[1] || 0)];
      }
    });
    return s;
  }

  function hash32(str) {
    var h = 2166136261;
    var s = String(str);
    var i;
    for (i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  function cellKey(r, c) {
    if (c === undefined && r && typeof r === "object") return r.r + "," + r.c;
    return r + "," + c;
  }

  function parseKey(k) {
    var p = String(k).split(",");
    return { r: Number(p[0]), c: Number(p[1]) };
  }

  function pointsEqual(a, b) {
    return a && b && a.r === b.r && a.c === b.c;
  }

  function manhattanStep(a, b) {
    return Math.abs(a.r - b.r) + Math.abs(a.c - b.c) === 1;
  }

  function inBounds(board, r, c) {
    return r >= 0 && c >= 0 && r < board.rows && c < board.cols;
  }

  function neighbors(board, r, c) {
    var out = [];
    var d = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1]
    ];
    var i, nr, nc;
    for (i = 0; i < 4; i++) {
      nr = r + d[i][0];
      nc = c + d[i][1];
      if (inBounds(board, nr, nc)) out.push({ r: nr, c: nc });
    }
    return out;
  }

  function blockerAt(board, r, c) {
    var list = asArray(board && board.blockers);
    var i;
    for (i = 0; i < list.length; i++) {
      if (list[i].r === r && list[i].c === c) return list[i].type;
    }
    return null;
  }

  function pieceAt(pieces, r, c) {
    var list = asArray(pieces);
    var i;
    for (i = 0; i < list.length; i++) {
      if (list[i].r === r && list[i].c === c) return list[i];
    }
    return null;
  }

  function isEmptyCell(board, pieces, r, c) {
    if (!inBounds(board, r, c)) return false;
    if (blockerAt(board, r, c)) return false;
    if (pieceAt(pieces, r, c)) return false;
    return true;
  }

  function b(type, r, c) {
    return { type: type, r: r, c: c };
  }

  function makeBoard(id, name, rows, cols, blockers) {
    return { id: id, name: name, rows: rows, cols: cols, blockers: blockers || [] };
  }

  function getBoards() {
    return [
      makeBoard("plain10", "十方空坪", 10, 10, []),
      makeBoard("posts", "四柱中庭", 10, 10, [
        b("X", 2, 2),
        b("X", 2, 7),
        b("X", 7, 2),
        b("X", 7, 7),
        b("Y", 4, 4),
        b("Y", 4, 5),
        b("Y", 5, 4),
        b("Y", 5, 5)
      ]),
      makeBoard("gates", "雙門", 10, 11, [
        b("X", 0, 5),
        b("X", 9, 5),
        b("Y", 3, 2),
        b("Y", 3, 8),
        b("Y", 6, 2),
        b("Y", 6, 8)
      ]),
      makeBoard("river", "斷河", 9, 12, [
        b("X", 4, 1),
        b("X", 4, 2),
        b("Y", 4, 5),
        b("X", 4, 6),
        b("Y", 4, 9),
        b("Y", 4, 10)
      ]),
      makeBoard("islands", "列嶼", 10, 10, [
        b("X", 1, 4),
        b("Y", 2, 8),
        b("X", 5, 1),
        b("Y", 5, 8),
        b("X", 8, 3),
        b("Y", 7, 6)
      ]),
      makeBoard("frame", "畫框", 8, 12, [
        b("X", 0, 0),
        b("X", 0, 11),
        b("X", 7, 0),
        b("X", 7, 11),
        b("Y", 0, 5),
        b("Y", 0, 6),
        b("Y", 7, 5),
        b("Y", 7, 6),
        b("X", 3, 0),
        b("Y", 4, 11)
      ])
    ];
  }

  function getBoard(id) {
    var boards = getBoards();
    var i;
    for (i = 0; i < boards.length; i++) {
      if (boards[i].id === id) return clone(boards[i]);
    }
    return null;
  }

  function boardForRound(seed, roundIndex) {
    var boards = getBoards();
    var idx = (hash32(String(seed) + "#BOARD") + (roundIndex | 0)) % boards.length;
    return clone(boards[idx]);
  }

  function snapshotBoard(board) {
    return {
      id: board.id,
      name: board.name,
      rows: board.rows,
      cols: board.cols,
      blockers: clone(board.blockers || [])
    };
  }

  function remainingByColor(pieces) {
    var left = {};
    var list = asArray(pieces);
    var i;
    COLORS.forEach(function (c) {
      left[c] = 2;
    });
    for (i = 0; i < list.length; i++) {
      if (list[i] && left[list[i].color] != null) left[list[i].color]--;
    }
    return left;
  }

  function colorsWithRemaining(pieces) {
    var left = remainingByColor(pieces);
    return COLORS.filter(function (c) {
      return left[c] > 0;
    });
  }

  function totalRemaining(pieces) {
    var left = remainingByColor(pieces);
    return COLORS.reduce(function (n, c) {
      return n + Math.max(0, left[c]);
    }, 0);
  }

  function expectedPlacementCount(pieces, isOpeningMove) {
    if (isOpeningMove) return 1;
    var n = colorsWithRemaining(pieces).length;
    if (n <= 1) return totalRemaining(pieces) > 0 ? 1 : 0;
    return 2;
  }

  function coinTossFirstSeat(seed) {
    return hash32(String(seed) + "#COIN") % 2;
  }

  function validatePlacement(state, placements) {
    if (!state || !state.board) return fail("棋盤無效");
    if (!Array.isArray(placements)) return fail("放棋資料無效");
    state = normalizeState(state);
    var expected = expectedPlacementCount(state.pieces, !!state.openingMove);
    if (expected === 0) return fail("已經沒有棋可以放");
    if (placements.length !== expected) {
      if (expected === 1) return fail("今手只可放 1 粒棋");
      return fail("今手要放 2 粒不同顏色的棋");
    }
    var left = remainingByColor(state.pieces);
    var usedThisTurn = {};
    var seenCell = {};
    var i, p, k, typ;
    for (i = 0; i < placements.length; i++) {
      p = placements[i];
      if (!p || COLORS.indexOf(p.color) === -1) return fail("顏色無效");
      if (!Number.isInteger(p.r) || !Number.isInteger(p.c)) return fail("位置無效");
      if (!inBounds(state.board, p.r, p.c)) return fail("位置超出棋盤");
      k = cellKey(p.r, p.c);
      if (seenCell[k]) return fail("同一手不能放在同一格");
      seenCell[k] = true;
      typ = blockerAt(state.board, p.r, p.c);
      if (typ) return fail("不能放在阻擋格（" + typ + "）上");
      if (pieceAt(state.pieces, p.r, p.c)) return fail("這一格已經有棋");
      usedThisTurn[p.color] = (usedThisTurn[p.color] || 0) + 1;
      if ((left[p.color] || 0) < usedThisTurn[p.color]) {
        return fail("顏色 " + p.color + " 已經沒有剩餘的棋");
      }
    }
    if (expected === 2 && placements[0].color === placements[1].color) {
      return fail("同一手兩粒棋必須是不同顏色");
    }
    return { ok: true };
  }

  function pathCellSet(path) {
    var s = {};
    var i;
    for (i = 0; i < (path || []).length; i++) s[cellKey(path[i])] = true;
    return s;
  }

  function pathsOverlap(pathA, pathB) {
    var a = pathCellSet(pathA);
    var i, k;
    for (i = 0; i < (pathB || []).length; i++) {
      k = cellKey(pathB[i]);
      if (a[k]) return true;
    }
    return false;
  }

  function ownerOf(a, b, k) {
    if (a[k] && b[k]) return "both";
    if (a[k]) return "A";
    if (b[k]) return "B";
    return "";
  }

  /**
   * 兩條不同顏色的連線若在 2×2 裡形成交叉（兩條對角分屬兩色），
   * 或只在對角相觸、另外兩格皆空（視覺上亦像交叉），則視為交叉。
   * 並排貼緊（例如上下兩條平行線）是允許的。
   */
  function crossesAtCorner(pathA, pathB) {
    var a = pathCellSet(pathA);
    var b = pathCellSet(pathB);
    var seen = {};
    var cells = (pathA || []).concat(pathB || []);
    var i, p, dr, dc, tr, tc, id, k00, k01, k10, k11, o00, o01, o10, o11;
    for (i = 0; i < cells.length; i++) {
      p = cells[i];
      for (dr = -1; dr <= 0; dr++) {
        for (dc = -1; dc <= 0; dc++) {
          tr = p.r + dr;
          tc = p.c + dc;
          id = tr + "," + tc;
          if (seen[id]) continue;
          seen[id] = true;
          k00 = tr + "," + tc;
          k01 = tr + "," + (tc + 1);
          k10 = tr + 1 + "," + tc;
          k11 = tr + 1 + "," + (tc + 1);
          o00 = ownerOf(a, b, k00);
          o01 = ownerOf(a, b, k01);
          o10 = ownerOf(a, b, k10);
          o11 = ownerOf(a, b, k11);
          if (o00 === "A" && o11 === "A" && o01 === "B" && o10 === "B") return true;
          if (o00 === "B" && o11 === "B" && o01 === "A" && o10 === "A") return true;
          if (o00 === "A" && o11 === "B" && !o01 && !o10) return true;
          if (o00 === "B" && o11 === "A" && !o01 && !o10) return true;
          if (o01 === "A" && o10 === "B" && !o00 && !o11) return true;
          if (o01 === "B" && o10 === "A" && !o00 && !o11) return true;
        }
      }
    }
    return false;
  }

  function validatePath(board, allPieces, path, color, usedCells) {
    path = asArray(path);
    allPieces = asArray(allPieces);
    if (path.length < 6) {
      return fail("連線最少要有 6 格（包括兩端棋子）");
    }
    var pair = allPieces.filter(function (p) {
      return p.color === color;
    });
    if (pair.length !== 2) return fail("顏色 " + color + " 需要剛好兩粒棋");
    var start = path[0];
    var end = path[path.length - 1];
    var endsOk =
      (pointsEqual(start, pair[0]) && pointsEqual(end, pair[1])) ||
      (pointsEqual(start, pair[1]) && pointsEqual(end, pair[0]));
    if (!endsOk) return fail("連線必須由該色兩粒棋子作起點和終點");
    var seen = {};
    var i, cell, k, typ, piece;
    for (i = 0; i < path.length; i++) {
      cell = path[i];
      if (!cell || !Number.isInteger(cell.r) || !Number.isInteger(cell.c)) {
        return fail("連線格子無效");
      }
      if (!inBounds(board, cell.r, cell.c)) return fail("連線超出棋盤");
      k = cellKey(cell);
      if (seen[k]) return fail("連線不可重複經過同一格");
      seen[k] = true;
      if (i > 0 && !manhattanStep(path[i - 1], cell)) {
        return fail("連線只能橫走或直走，不可斜走");
      }
      typ = blockerAt(board, cell.r, cell.c);
      piece = pieceAt(allPieces, cell.r, cell.c);
      if (i === 0 || i === path.length - 1) {
        if (typ) return fail("連線端點不可在阻擋格上");
        if (!piece || piece.color !== color) return fail("連線端點必須是該色棋子");
        if (usedCells && usedCells[k]) return fail("連線不可重疊");
      } else {
        if (usedCells && usedCells[k]) return fail("連線不可重疊");
        if (typ) return fail("連線不可經過阻擋格（" + typ + "）");
        if (piece) return fail("連線不可穿過棋子");
      }
    }
    return { ok: true };
  }

  function countByColor(pieces) {
    var n = {};
    COLORS.forEach(function (c) {
      n[c] = 0;
    });
    asArray(pieces).forEach(function (p) {
      if (p && n[p.color] != null) n[p.color]++;
    });
    return n;
  }

  function validateExtraPieces(board, basePieces, extraPieces, allowZeroColors) {
    var extras = asArray(extraPieces);
    basePieces = asArray(basePieces);
    var baseCount = countByColor(basePieces);
    var extraCount = countByColor(extras);
    var i, p, k, typ, seen;
    seen = {};
    for (i = 0; i < extras.length; i++) {
      p = extras[i];
      if (!p || COLORS.indexOf(p.color) === -1) return fail("補棋顏色無效");
      if (!Number.isInteger(p.r) || !Number.isInteger(p.c)) return fail("補棋位置無效");
      if (!inBounds(board, p.r, p.c)) return fail("補棋超出棋盤");
      k = cellKey(p);
      if (seen[k]) return fail("補棋不能重疊");
      seen[k] = true;
      typ = blockerAt(board, p.r, p.c);
      if (typ) return fail("不能把補棋放在阻擋格上");
      if (pieceAt(basePieces, p.r, p.c)) return fail("補棋不能放在已有棋子的格子");
    }
    for (i = 0; i < COLORS.length; i++) {
      var c = COLORS[i];
      var bN = baseCount[c];
      var eN = extraCount[c];
      if (bN === 1) {
        if (eN !== 1) return fail("顏色 " + c + " 只有一粒棋，證明時必須補上配對的另一粒");
      } else if (bN === 2) {
        if (eN !== 0) return fail("顏色 " + c + " 已有兩粒棋，不能再補");
      } else if (bN === 0) {
        if (allowZeroColors) {
          if (eN !== 0 && eN !== 2) return fail("未放置的顏色 " + c + " 若要補上，必須一次補兩粒");
        } else if (eN !== 0) {
          return fail("未放置的顏色 " + c + " 不必（亦不可）在證明時補上");
        }
      } else {
        return fail("顏色 " + c + " 的棋子數量不合法");
      }
    }
    return { ok: true };
  }

  function validateProof(board, pieces, extraPieces, paths, opts) {
    opts = opts || {};
    var allowZero = !!opts.allowZeroColorPairs;
    pieces = asArray(pieces);
    extraPieces = asArray(extraPieces);
    if (board) {
      board = clone(board);
      board.blockers = asArray(board.blockers);
    }
    var submitted = {};
    var rawPaths = paths && typeof paths === "object" ? paths : {};
    Object.keys(rawPaths).forEach(function (color) {
      submitted[color] = asArray(rawPaths[color]);
    });
    var ev = validateExtraPieces(board, pieces, extraPieces, allowZero);
    if (!ev.ok) return ev;
    var allPieces = pieces.concat(extraPieces);
    var totals = countByColor(allPieces);
    var used = {};
    var i, c, path, pv, k, j;
    var drawn = [];
    for (i = 0; i < COLORS.length; i++) {
      c = COLORS[i];
      path = submitted[c];
      if (totals[c] === 2) {
        if (!path) return fail("請畫出顏色 " + c + " 的連線");
        pv = validatePath(board, allPieces, path, c, used);
        if (!pv.ok) return fail(c + "：" + pv.error);
        for (j = 0; j < path.length; j++) {
          k = cellKey(path[j]);
          used[k] = c;
        }
        drawn.push({ color: c, path: path });
      } else if (path && path.length) {
        return fail("顏色 " + c + " 沒有兩粒棋，不應提交連線");
      }
    }
    for (i = 0; i < drawn.length; i++) {
      for (j = i + 1; j < drawn.length; j++) {
        if (pathsOverlap(drawn[i].path, drawn[j].path)) {
          return fail("連線不可重疊（" + drawn[i].color + " 與 " + drawn[j].color + "）");
        }
        if (crossesAtCorner(drawn[i].path, drawn[j].path)) {
          return fail("連線不可在角落交叉（" + drawn[i].color + " 與 " + drawn[j].color + "）");
        }
      }
    }
    return { ok: true };
  }

  function isTimedOut(state, now) {
    if (!state || state.turnStartedAt == null || state.timerMs == null) return false;
    return Number(now) >= Number(state.turnStartedAt) + Number(state.timerMs);
  }

  function timeLeft(state, now) {
    if (!state || state.turnStartedAt == null || state.timerMs == null) return null;
    return Math.max(0, Number(state.turnStartedAt) + Number(state.timerMs) - Number(now));
  }

  function createMatch(opts) {
    opts = opts || {};
    var seed = String(opts.seed || "");
    var first = opts.firstSeat != null ? opts.firstSeat : coinTossFirstSeat(seed);
    return {
      version: VERSION,
      seed: seed,
      phase: "idle",
      round: 1,
      scores: [0, 0],
      firstSeat: first,
      currentSeat: null,
      actorSeat: null,
      openingMove: true,
      boardId: null,
      board: null,
      pieces: [],
      turnStartedAt: null,
      timerMs: null,
      declareAvailable: false,
      proof: null,
      lastResult: null,
      history: [],
      chooserSeat: null,
      chooseReason: null,
      rematchReady: [false, false],
      winnerSeat: null
    };
  }

  function startRound(state, now) {
    var s = normalizeState(state);
    var board = s.boardId && getBoard(s.boardId);
    if (!board) board = boardForRound(s.seed, s.round - 1);
    s.boardId = board.id;
    s.board = snapshotBoard(board);
    s.pieces = [];
    s.phase = "place";
    s.openingMove = true;
    s.currentSeat = s.firstSeat;
    s.actorSeat = s.firstSeat;
    s.declareAvailable = false;
    s.proof = null;
    s.turnStartedAt = now;
    s.timerMs = PLACE_MS;
    s.chooseReason = s.chooseReason || null;
    s.chooserSeat = null;
    s.rematchReady = [false, false];
    s.winnerSeat = null;
    return s;
  }

  function startMatch(state, now) {
    var s = normalizeState(state);
    s.round = 1;
    s.scores = [0, 0];
    s.history = [];
    s.lastResult = null;
    s.chooseReason = "coin";
    s.firstSeat = coinTossFirstSeat(s.seed);
    return startRound(s, now);
  }

  function applyRoundResult(state, winnerSeat, reason, now) {
    if (winnerSeat !== 0 && winnerSeat !== 1) return fail("勝方座位無效");
    var s = normalizeState(state);
    var completedRound = s.round;
    s.scores[winnerSeat] += 1;
    s.lastResult = {
      winnerSeat: winnerSeat,
      reason: reason,
      round: completedRound,
      scores: s.scores.slice()
    };
    s.history = (s.history || []).concat([s.lastResult]);
    s.turnStartedAt = now;
    s.proof = s.proof || null;
    s.declareAvailable = false;
    if (s.scores[winnerSeat] >= POINTS_TO_WIN || completedRound >= MAX_ROUNDS) {
      s.phase = "matchEnd";
      s.actorSeat = null;
      s.currentSeat = null;
      s.timerMs = null;
      s.winnerSeat = s.scores[0] === s.scores[1] ? null : s.scores[0] > s.scores[1] ? 0 : 1;
      s.rematchReady = [false, false];
    } else {
      s.phase = "choose";
      s.round = completedRound + 1;
      s.chooserSeat = 1 - winnerSeat;
      s.actorSeat = s.chooserSeat;
      s.currentSeat = s.chooserSeat;
      s.timerMs = CHOOSE_MS;
      s.chooseReason = null;
    }
    return ok(s);
  }

  function applyPlace(state, seat, placements, now) {
    if (!state || state.phase !== "place") return fail("現在不是放棋階段");
    var s = normalizeState(state);
    if (seat !== s.currentSeat) return fail("未到你的回合");
    if (isTimedOut(s, now)) return fail("已超時");
    var v = validatePlacement(s, placements);
    if (!v.ok) return v;
    placements.forEach(function (p) {
      s.pieces.push({ color: p.color, r: p.r, c: p.c });
    });
    s.openingMove = false;
    if (totalRemaining(s.pieces) === 0) {
      s.phase = "proof";
      s.proof = { proverSeat: seat, callerSeat: null, extraPieces: [], paths: {} };
      s.currentSeat = seat;
      s.actorSeat = seat;
      s.declareAvailable = false;
      s.turnStartedAt = now;
      s.timerMs = PROOF_MS;
    } else {
      s.currentSeat = 1 - seat;
      s.actorSeat = 1 - seat;
      s.declareAvailable = true;
      s.turnStartedAt = now;
      s.timerMs = PLACE_MS;
    }
    return ok(s);
  }

  function applyDeclareImpossible(state, seat, now) {
    if (!state || state.phase !== "place") return fail("現在不可宣佈不可能");
    if (seat !== state.currentSeat) return fail("未到你的回合");
    if (!state.declareAvailable) return fail("這一回合尚未有對手放棋，不能宣佈不可能");
    if (isTimedOut(state, now)) return fail("已超時");
    var s = normalizeState(state);
    var prover = 1 - seat;
    s.phase = "proof";
    s.proof = { proverSeat: prover, callerSeat: seat, extraPieces: [], paths: {} };
    s.currentSeat = prover;
    s.actorSeat = prover;
    s.declareAvailable = false;
    s.turnStartedAt = now;
    s.timerMs = PROOF_MS;
    return ok(s);
  }

  function applyProof(state, seat, proof, now) {
    if (!state || state.phase !== "proof") return fail("現在不是證明階段");
    var s = normalizeState(state);
    if (!s.proof || seat !== s.proof.proverSeat) {
      return fail("只有被要求證明的一方可以提交連線");
    }
    if (isTimedOut(s, now)) return fail("已超時");
    proof = proof || {};
    var extraPieces = asArray(proof.extraPieces);
    var paths = {};
    var rawPaths = proof.paths && typeof proof.paths === "object" ? proof.paths : {};
    Object.keys(rawPaths).forEach(function (color) {
      paths[color] = asArray(rawPaths[color]);
    });
    var v = validateProof(s.board, s.pieces, extraPieces, paths);
    if (!v.ok) return v;
    s.proof.extraPieces = extraPieces;
    s.proof.paths = paths;
    return applyRoundResult(s, seat, "proof-ok", now);
  }

  function applyGiveUpProof(state, seat, now) {
    if (!state || state.phase !== "proof") return fail("現在不是證明階段");
    if (!state.proof || seat !== state.proof.proverSeat) {
      return fail("只有被要求證明的一方可以放棄");
    }
    var winner = state.proof.callerSeat != null ? state.proof.callerSeat : 1 - seat;
    return applyRoundResult(state, winner, "proof-giveup", now);
  }

  function applyChooseOrder(state, seat, choice, now) {
    if (!state || state.phase !== "choose") return fail("現在不是選擇先後手的階段");
    if (seat !== state.chooserSeat) return fail("只有上一局的負方可以揀先後手");
    if (isTimedOut(state, now)) return fail("已超時，將按預設改為後手");
    if (choice !== "first" && choice !== "second") return fail("請選擇先手或後手");
    var s = normalizeState(state);
    s.firstSeat = choice === "first" ? seat : 1 - seat;
    s.chooseReason = choice;
    s.boardId = null;
    return ok(startRound(s, now));
  }

  function applyChooseTimeout(state, now) {
    if (!state || state.phase !== "choose") return fail("現在不是選擇先後手的階段");
    if (!isTimedOut(state, now)) return fail("尚未超時");
    var s = normalizeState(state);
    var seat = s.chooserSeat;
    s.firstSeat = CHOOSE_TIMEOUT_DEFAULT === "second" ? 1 - seat : seat;
    s.chooseReason = "timeout-second";
    s.boardId = null;
    return ok(startRound(s, now));
  }

  function applyTimeout(state, now) {
    if (!state) return fail("對局無效");
    if (!isTimedOut(state, now)) return fail("尚未超時");
    if (state.phase === "place") {
      return applyRoundResult(state, 1 - state.currentSeat, "place-timeout", now);
    }
    if (state.phase === "proof") {
      var prover = state.proof && state.proof.proverSeat;
      var winner = state.proof && state.proof.callerSeat != null ? state.proof.callerSeat : 1 - prover;
      return applyRoundResult(state, winner, "proof-timeout", now);
    }
    if (state.phase === "choose") return applyChooseTimeout(state, now);
    return fail("此時限不適用");
  }

  function applyRematchReady(state, seat, ready) {
    if (!state || state.phase !== "matchEnd") return fail("對局尚未結束");
    if (seat !== 0 && seat !== 1) return fail("座位無效");
    var s = normalizeState(state);
    s.rematchReady = s.rematchReady ? s.rematchReady.slice() : [false, false];
    s.rematchReady[seat] = !!ready;
    return ok(s);
  }

  function rematch(state, now, newSeed) {
    var seed = newSeed != null ? String(newSeed) : String(state.seed) + "|R" + hash32(JSON.stringify(state.history || []));
    var next = createMatch({ seed: seed });
    return startMatch(next, now);
  }

  function bothRematchReady(state) {
    return !!(state && state.rematchReady && state.rematchReady[0] && state.rematchReady[1]);
  }

  function invariants(state) {
    if (!state || typeof state !== "object") return fail("狀態無效");
    state = normalizeState(state);
    if (["idle", "place", "proof", "choose", "matchEnd"].indexOf(state.phase) === -1) {
      return fail("階段無效");
    }
    if (!Array.isArray(state.scores) || state.scores.length !== 2) return fail("分數無效");
    if (!Number.isInteger(state.scores[0]) || !Number.isInteger(state.scores[1])) return fail("分數無效");
    if (state.scores[0] < 0 || state.scores[1] < 0 || state.scores[0] > POINTS_TO_WIN || state.scores[1] > POINTS_TO_WIN) {
      return fail("分數超出範圍");
    }
    if (state.round < 1 || state.round > MAX_ROUNDS) return fail("局數無效");
    if (state.board) {
      if (!state.board.rows || !state.board.cols) return fail("棋盤尺寸無效");
      var seen = {};
      var i, p, k, typ;
      for (i = 0; i < (state.pieces || []).length; i++) {
        p = state.pieces[i];
        if (COLORS.indexOf(p.color) === -1) return fail("棋子顏色無效");
        if (!inBounds(state.board, p.r, p.c)) return fail("棋子超出棋盤");
        typ = blockerAt(state.board, p.r, p.c);
        if (typ) return fail("棋子不能在阻擋格上");
        k = cellKey(p);
        if (seen[k]) return fail("同一格有多粒棋");
        seen[k] = true;
      }
      var counts = countByColor(state.pieces || []);
      for (i = 0; i < COLORS.length; i++) {
        if (counts[COLORS[i]] > 2) return fail("同一顏色超過兩粒棋");
      }
    }
    return { ok: true };
  }

  function canExtendPath(path, cell, board, allPieces, usedCells, color) {
    if (!cell || !inBounds(board, cell.r, cell.c)) return { ok: false, error: "超出棋盤" };
    var k = cellKey(cell);
    var i;
    for (i = 0; i < (path || []).length; i++) {
      if (pointsEqual(path[i], cell)) return { ok: false, error: "已在這條連線上" };
    }
    if (usedCells && usedCells[k] && usedCells[k] !== color) {
      return { ok: false, error: "此格已被其他連線使用" };
    }
    var typ = blockerAt(board, cell.r, cell.c);
    var piece = pieceAt(allPieces, cell.r, cell.c);
    if (!path || path.length === 0) {
      if (!piece || piece.color !== color) return { ok: false, error: "請先從該色棋子開始畫線" };
      return { ok: true, mode: "start" };
    }
    var head = path[0];
    var tail = path[path.length - 1];
    var atHead = manhattanStep(head, cell);
    var atTail = manhattanStep(tail, cell);
    if (!atHead && !atTail) return { ok: false, error: "必須接到連線的其中一端" };
    if (piece) {
      if (piece.color !== color) return { ok: false, error: "不可穿過其他棋子" };
    } else if (typ) {
      return { ok: false, error: "不可經過阻擋格" };
    }
    return { ok: true, mode: atTail ? "tail" : "head" };
  }

  function extendPath(path, cell, how) {
    var next = (path || []).slice();
    if (!next.length) return [cell];
    if (how === "head") next.unshift(cell);
    else next.push(cell);
    return next;
  }

  function reasonLabel(reason) {
    return REASON_LABELS[reason] || reason || "";
  }

  function formatTime(ms) {
    var s = Math.ceil(Math.max(0, ms) / 1000);
    var m = Math.floor(s / 60);
    s = s % 60;
    return m + ":" + String(s).padStart(2, "0");
  }

  return {
    COLORS: COLORS,
    COLOR_META: COLOR_META,
    PLACE_MS: PLACE_MS,
    PROOF_MS: PROOF_MS,
    CHOOSE_MS: CHOOSE_MS,
    POINTS_TO_WIN: POINTS_TO_WIN,
    MAX_ROUNDS: MAX_ROUNDS,
    CHOOSE_TIMEOUT_DEFAULT: CHOOSE_TIMEOUT_DEFAULT,
    VERSION: VERSION,
    hash32: hash32,
    clone: clone,
    asArray: asArray,
    normalizeState: normalizeState,
    cellKey: cellKey,
    parseKey: parseKey,
    pointsEqual: pointsEqual,
    manhattanStep: manhattanStep,
    inBounds: inBounds,
    neighbors: neighbors,
    blockerAt: blockerAt,
    pieceAt: pieceAt,
    isEmptyCell: isEmptyCell,
    getBoards: getBoards,
    getBoard: getBoard,
    boardForRound: boardForRound,
    remainingByColor: remainingByColor,
    colorsWithRemaining: colorsWithRemaining,
    totalRemaining: totalRemaining,
    expectedPlacementCount: expectedPlacementCount,
    coinTossFirstSeat: coinTossFirstSeat,
    validatePlacement: validatePlacement,
    pathCellSet: pathCellSet,
    pathsOverlap: pathsOverlap,
    crossesAtCorner: crossesAtCorner,
    validatePath: validatePath,
    validateExtraPieces: validateExtraPieces,
    validateProof: validateProof,
    isTimedOut: isTimedOut,
    timeLeft: timeLeft,
    createMatch: createMatch,
    startRound: startRound,
    startMatch: startMatch,
    applyPlace: applyPlace,
    applyDeclareImpossible: applyDeclareImpossible,
    applyProof: applyProof,
    applyGiveUpProof: applyGiveUpProof,
    applyChooseOrder: applyChooseOrder,
    applyChooseTimeout: applyChooseTimeout,
    applyTimeout: applyTimeout,
    applyRoundResult: applyRoundResult,
    applyRematchReady: applyRematchReady,
    rematch: rematch,
    bothRematchReady: bothRematchReady,
    invariants: invariants,
    canExtendPath: canExtendPath,
    extendPath: extendPath,
    reasonLabel: reasonLabel,
    formatTime: formatTime,
    countByColor: countByColor
  };
});
