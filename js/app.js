(function (root) {
  "use strict";

  var CL = root.ColorLink;
  var UI = root.ColorLinkUI;
  var Net = root.ColorLinkNet;

  var main = document.getElementById("main");
  var btnHelp = document.getElementById("btn-help");
  var modal = document.getElementById("modal");
  var modalRules = document.getElementById("modal-rules");

  var state = {
    screen: "home",
    nickname: "",
    joinCode: "",
    error: "",
    notice: "",
    busy: false,
    room: null,
    draft: [],
    selectedColor: null,
    proofExtra: [],
    proofPaths: {},
    proofColor: null,
    hoverCell: null
  };

  try {
    state.nickname = localStorage.getItem(Net.NICK_KEY) || "";
  } catch (_) {}

  var hbTimer = null;
  var tickTimer = null;
  var timeoutLock = false;
  var lastPhase = null;
  var lastRound = null;

  function nickFromInput() {
    var el = document.getElementById("name-me");
    var v = ((el && el.value) || state.nickname || "").trim() || "玩家";
    state.nickname = v.slice(0, 16);
    try {
      localStorage.setItem(Net.NICK_KEY, state.nickname);
    } catch (_) {}
    return state.nickname;
  }

  function setRoomInUrl(code) {
    if (!code || !history.replaceState) return;
    var url = new URL(location.href);
    url.searchParams.set("room", String(code).toUpperCase());
    history.replaceState(null, "", url.pathname + url.search + url.hash);
  }

  function clearRoomInUrl() {
    if (!history.replaceState) return;
    var url = new URL(location.href);
    url.searchParams.delete("room");
    history.replaceState(null, "", url.pathname + url.search + url.hash);
  }

  function roomCodeFromUrl() {
    try {
      return Net.normalizeCode(new URL(location.href).searchParams.get("room") || "");
    } catch (_) {
      return "";
    }
  }

  function resetDraft() {
    state.draft = [];
    state.selectedColor = null;
    state.proofExtra = [];
    state.proofPaths = {};
    state.proofColor = null;
    state.hoverCell = null;
  }

  function paint() {
    var configured = Net.isConfigured();
    main.innerHTML = UI.render(state, Net, configured, Net.configError());
    if (btnHelp) {
      if (state.screen === "home") btnHelp.classList.add("hidden");
      else btnHelp.classList.remove("hidden");
    }
    bind();
  }

  function bind() {
    var btnCreate = document.getElementById("btn-create");
    var btnJoin = document.getElementById("btn-join");
    var btnStart = document.getElementById("btn-start");
    var btnLeave = document.getElementById("btn-leave");
    var btnCopy = document.getElementById("btn-copy");
    var btnShare = document.getElementById("btn-share");
    var btnConfirm = document.getElementById("btn-confirm-place");
    var btnUndo = document.getElementById("btn-undo");
    var btnImp = document.getElementById("btn-impossible");
    var btnSubmit = document.getElementById("btn-submit-proof");
    var btnClear = document.getElementById("btn-clear-path");
    var btnGiveup = document.getElementById("btn-giveup");
    var btnFirst = document.getElementById("btn-first");
    var btnSecond = document.getElementById("btn-second");
    var btnRematch = document.getElementById("btn-rematch");
    var btnHome = document.getElementById("btn-home");
    var board = document.getElementById("board");
    var rack = document.getElementById("rack");

    if (btnCreate) btnCreate.addEventListener("click", onCreate);
    if (btnJoin) btnJoin.addEventListener("click", onJoin);
    if (btnStart) btnStart.addEventListener("click", onStart);
    if (btnLeave) btnLeave.addEventListener("click", onLeave);
    if (btnCopy) btnCopy.addEventListener("click", function () { copyText((state.room && state.room._code) || "", "已複製房號"); });
    if (btnShare) btnShare.addEventListener("click", copyLink);
    if (btnConfirm) btnConfirm.addEventListener("click", onConfirmPlace);
    if (btnUndo) btnUndo.addEventListener("click", onUndo);
    if (btnImp) btnImp.addEventListener("click", onImpossible);
    if (btnSubmit) btnSubmit.addEventListener("click", onSubmitProof);
    if (btnClear) btnClear.addEventListener("click", onClearPath);
    if (btnGiveup) btnGiveup.addEventListener("click", onGiveUp);
    if (btnFirst) btnFirst.addEventListener("click", function () { onChoose("first"); });
    if (btnSecond) btnSecond.addEventListener("click", function () { onChoose("second"); });
    if (btnRematch) btnRematch.addEventListener("click", onRematch);
    if (btnHome) btnHome.addEventListener("click", onLeaveToHome);
    if (board) board.addEventListener("click", onBoardClick);
    if (rack) rack.addEventListener("click", onRackClick);
  }

  async function copyText(text, okMsg) {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        var ta = document.createElement("textarea");
        ta.value = text;
        document.body.appendChild(ta);
        ta.select();
        document.execCommand("copy");
        ta.remove();
      }
      state.notice = okMsg || "已複製";
      state.error = "";
      paint();
    } catch (_) {
      state.error = "無法複製，請手動選取。";
      paint();
    }
  }

  function copyLink() {
    var code = state.room && state.room._code;
    if (!code) return;
    var url = new URL(location.href);
    url.searchParams.set("room", code);
    copyText(url.toString(), "已複製連結");
  }

  function startLoops() {
    stopLoops();
    hbTimer = setInterval(function () {
      Net.heartbeat();
    }, Net.HEARTBEAT_MS);
    tickTimer = setInterval(tick, 250);
    Net.heartbeat();
  }

  function stopLoops() {
    if (hbTimer) clearInterval(hbTimer);
    if (tickTimer) clearInterval(tickTimer);
    hbTimer = tickTimer = null;
  }

  function tick() {
    if (state.screen === "lobby") {
      var timerIgnore = document.getElementById("btn-start");
      if (timerIgnore && state.room) {
        // refresh online dots occasionally
        var list = document.querySelectorAll(".seat-row .dot");
        if (list.length) paintSoftLobby();
      }
      return;
    }
    if (state.screen !== "table" || !state.room || !state.room.public) return;
    var match = state.room.public;
    var t = Net.now();
    var el = document.getElementById("timer");
    if (el) {
      var tm = UI.timerAttrs(match, t);
      el.className = tm.cls;
      el.textContent = tm.text;
    }
    if (!timeoutLock && CL.isTimedOut(match, t)) {
      timeoutLock = true;
      Net.claimTimeout()
        .catch(function () {})
        .finally(function () {
          timeoutLock = false;
        });
    }
  }

  var lastLobbyPaint = 0;
  function paintSoftLobby() {
    var t = Date.now();
    if (t - lastLobbyPaint < 4000) return;
    lastLobbyPaint = t;
    paint();
  }

  function applyRoom(room) {
    if (!room) {
      stopLoops();
      state.room = null;
      state.screen = "home";
      resetDraft();
      clearRoomInUrl();
      if (!state.error) state.notice = "房間已關閉或找不到。";
      paint();
      return;
    }
    var uid = Net.currentUid();
    if (!room.members || !room.members[uid]) {
      if (room.meta && room.meta.status === "lobby") {
        state.room = room;
        state.screen = "home";
        state.joinCode = room._code || "";
        paint();
        return;
      }
      state.error = "你不在這個房間裡。";
      state.room = null;
      state.screen = "home";
      resetDraft();
      Net.rememberCode("");
      clearRoomInUrl();
      paint();
      return;
    }
    state.room = room;
    setRoomInUrl(room._code);
    var pub = room.public || {};
    if (!pub.phase || pub.phase === "lobby") {
      state.screen = "lobby";
    } else {
      state.screen = "table";
      var inv = CL.invariants(pub);
      if (!inv.ok) {
        state.error = "收到不合法的對局狀態：" + inv.error;
      }
      if (pub.phase !== lastPhase || pub.round !== lastRound) {
        resetDraft();
        timeoutLock = false;
        lastPhase = pub.phase;
        lastRound = pub.round;
      }
    }
    startLoops();
    paint();
  }

  async function run(fn) {
    if (state.busy) return;
    state.busy = true;
    state.error = "";
    try {
      await fn();
    } catch (err) {
      state.error = err.message || String(err);
      paint();
    } finally {
      state.busy = false;
    }
  }

  function onCreate() {
    run(async function () {
      var name = nickFromInput();
      var info = await Net.createRoom(name);
      Net.subscribe(info.code, applyRoom, function (msg) {
        state.error = msg;
        paint();
      });
    });
  }

  function onJoin() {
    run(async function () {
      var name = nickFromInput();
      var input = document.getElementById("join-code");
      var code = Net.normalizeCode((input && input.value) || state.joinCode);
      state.joinCode = code;
      var info = await Net.joinRoom(code, name);
      Net.subscribe(info.code, applyRoom, function (msg) {
        state.error = msg;
        paint();
      });
    });
  }

  function onStart() {
    run(async function () {
      await Net.startGame();
    });
  }

  function onLeave() {
    run(async function () {
      await Net.leaveLobby();
      stopLoops();
      state.room = null;
      state.screen = "home";
      resetDraft();
      clearRoomInUrl();
      paint();
    });
  }

  function onLeaveToHome() {
    run(async function () {
      Net.unsubscribe();
      Net.rememberCode("");
      stopLoops();
      state.room = null;
      state.screen = "home";
      resetDraft();
      clearRoomInUrl();
      paint();
    });
  }

  function mySeat() {
    return Net.seatForUid(state.room, Net.currentUid());
  }

  function onRackClick(ev) {
    var btn = ev.target.closest("[data-color]");
    if (!btn || btn.disabled) return;
    var color = btn.getAttribute("data-color");
    var match = state.room && state.room.public;
    if (!match) return;
    if (match.phase === "place") {
      state.selectedColor = color;
      paint();
    } else if (match.phase === "proof") {
      state.proofColor = color;
      if (!state.proofPaths[color]) state.proofPaths[color] = [];
      paint();
    }
  }

  function onBoardClick(ev) {
    var btn = ev.target.closest("[data-r]");
    if (!btn || btn.disabled) return;
    var r = Number(btn.getAttribute("data-r"));
    var c = Number(btn.getAttribute("data-c"));
    var match = state.room && state.room.public;
    if (!match || mySeat() !== match.actorSeat) return;
    if (match.phase === "place") onPlaceTap(r, c, match);
    else if (match.phase === "proof") onProofTap(r, c, match);
  }

  function onPlaceTap(r, c, match) {
    var color = state.selectedColor;
    if (!color) {
      state.error = "請先在下方挑選顏色。";
      paint();
      return;
    }
    var need = CL.expectedPlacementCount(match.pieces || [], !!match.openingMove);
    if (state.draft.length >= need) {
      state.error = "這一手的棋已放齊，請按「確定放棋」或還原。";
      paint();
      return;
    }
    if (state.draft.some(function (p) { return p.color === color; })) {
      state.error = "同一手兩粒棋必須是不同顏色。";
      paint();
      return;
    }
    var next = state.draft.concat([{ color: color, r: r, c: c }]);
    var probe = {
      board: match.board,
      pieces: (match.pieces || []).concat(state.draft),
      openingMove: match.openingMove && state.draft.length === 0
    };
    // validate incremental piece against occupancy; full turn validated on confirm
    var one = { board: match.board, pieces: match.pieces || [], openingMove: true };
    var v = CL.validatePlacement(one, [{ color: color, r: r, c: c }]);
    if (!v.ok) {
      // still catch same-cell vs existing draft
      state.error = v.error;
      var occupied = (match.pieces || []).concat(state.draft).some(function (p) {
        return p.r === r && p.c === c;
      });
      if (occupied) state.error = "這一格已經有棋";
      if (CL.blockerAt(match.board, r, c)) state.error = "不能放在阻擋格上";
      paint();
      return;
    }
    if ((match.pieces || []).concat(state.draft).some(function (p) { return p.r === r && p.c === c; })) {
      state.error = "這一格已經有棋";
      paint();
      return;
    }
    state.draft = next;
    state.selectedColor = null;
    state.error = "";
    paint();
  }

  function onUndo() {
    if (!state.draft.length) return;
    state.draft = state.draft.slice(0, -1);
    state.error = "";
    paint();
  }

  function onConfirmPlace() {
    run(async function () {
      var match = state.room.public;
      var need = CL.expectedPlacementCount(match.pieces || [], !!match.openingMove);
      if (state.draft.length !== need) {
        throw new Error(need === 1 ? "今手要放 1 粒棋。" : "今手要放 2 粒不同顏色的棋。");
      }
      await Net.submitPlace(state.draft);
      resetDraft();
    });
  }

  function onImpossible() {
    run(async function () {
      await Net.declareImpossible();
      resetDraft();
    });
  }

  function allProofPieces(match) {
    return (match.pieces || []).concat(state.proofExtra || []);
  }

  function usedByOtherPaths(exceptColor) {
    var used = {};
    Object.keys(state.proofPaths || {}).forEach(function (c) {
      if (c === exceptColor) return;
      (state.proofPaths[c] || []).forEach(function (p) {
        used[CL.cellKey(p)] = c;
      });
    });
    return used;
  }

  function onProofTap(r, c, match) {
    var color = state.proofColor;
    if (!color) {
      var hit = CL.pieceAt(allProofPieces(match), r, c);
      if (hit) {
        state.proofColor = hit.color;
        if (!state.proofPaths[hit.color]) state.proofPaths[hit.color] = [];
        color = hit.color;
      } else {
        state.error = "請先挑選要畫的顏色，或點該色棋子。";
        paint();
        return;
      }
    }
    var pieces = match.pieces || [];
    var counts = CL.countByColor(pieces);
    var extraCounts = CL.countByColor(state.proofExtra);
    var all = allProofPieces(match);
    var onPiece = CL.pieceAt(all, r, c);

    // Place missing partner if this colour has exactly one base piece and cell is empty
    if (!onPiece && !CL.blockerAt(match.board, r, c) && counts[color] === 1 && extraCounts[color] === 0) {
      var ev = CL.validateExtraPieces(match.board, pieces, state.proofExtra.concat([{ color: color, r: r, c: c }]), false);
      if (!ev.ok) {
        state.error = ev.error;
        paint();
        return;
      }
      state.proofExtra = state.proofExtra.concat([{ color: color, r: r, c: c }]);
      state.error = "";
      paint();
      return;
    }

    var path = (state.proofPaths[color] || []).slice();
    var used = usedByOtherPaths(color);
    var ext = CL.canExtendPath(path, { r: r, c: c }, match.board, allProofPieces(match), used, color);
    if (!ext.ok) {
      // If tapping the start piece when path is empty already handled; if tapping same start again, ignore
      state.error = ext.error;
      paint();
      return;
    }
    state.proofPaths[color] = CL.extendPath(path, { r: r, c: c }, ext.mode);
    state.error = "";
    paint();
  }

  function onClearPath() {
    var color = state.proofColor;
    if (!color) {
      state.error = "請先選一個顏色再清除。";
      paint();
      return;
    }
    state.proofPaths[color] = [];
    var match = state.room.public;
    var counts = CL.countByColor(match.pieces || []);
    if (counts[color] === 1) {
      state.proofExtra = (state.proofExtra || []).filter(function (p) {
        return p.color !== color;
      });
    }
    state.error = "";
    paint();
  }

  function onSubmitProof() {
    run(async function () {
      await Net.submitProof({
        extraPieces: state.proofExtra || [],
        paths: state.proofPaths || {}
      });
      resetDraft();
    });
  }

  function onGiveUp() {
    run(async function () {
      await Net.giveUpProof();
      resetDraft();
    });
  }

  function onChoose(choice) {
    run(async function () {
      await Net.chooseOrder(choice);
      resetDraft();
    });
  }

  function onRematch() {
    run(async function () {
      await Net.startRematch();
      resetDraft();
    });
  }

  function openHelp() {
    if (modalRules) modalRules.innerHTML = UI.rulesHTML();
    if (modal) modal.classList.remove("hidden");
  }

  function closeHelp() {
    if (modal) modal.classList.add("hidden");
  }

  if (btnHelp) btnHelp.addEventListener("click", openHelp);
  var btnClose = document.getElementById("btn-close-modal");
  if (btnClose) btnClose.addEventListener("click", closeHelp);
  if (modal) {
    modal.addEventListener("click", function (ev) {
      if (ev.target === modal) closeHelp();
    });
  }

  async function boot() {
    Net.getToken();
    var q = roomCodeFromUrl();
    if (q) state.joinCode = q;
    paint();
    if (!Net.isConfigured()) return;
    try {
      await Net.ensureAuth();
    } catch (err) {
      state.error = err.message || "無法連線到 Firebase";
      paint();
      return;
    }
    var saved = Net.savedCode() || q;
    if (!saved) return;
    try {
      await Net.joinRoom(saved, state.nickname || "玩家");
      Net.subscribe(saved, applyRoom, function (msg) {
        state.error = msg;
        paint();
      });
    } catch (err) {
      Net.rememberCode("");
      if (q) state.joinCode = q;
      state.notice = err.message || "無法返回先前的房間。";
      paint();
    }
  }

  boot();
})(typeof self !== "undefined" ? self : this);
