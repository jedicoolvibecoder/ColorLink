(function (root) {
  "use strict";
  var CL = root.ColorLink;

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function patternClass(meta) {
    var map = {
      solid: "",
      dots: "pat-dots",
      hstripes: "pat-hstripes",
      vstripes: "pat-vstripes",
      diag: "pat-diag",
      grid: "pat-grid",
      rings: "pat-rings",
      chevrons: "pat-chevrons",
      triangles: "pat-triangles",
      pluses: "pat-pluses",
      diamonds: "pat-diamonds",
      checks: "pat-checks",
      waves: "pat-waves",
      crosses: "pat-crosses"
    };
    return (meta && map[meta.pattern]) || "";
  }

  function stoneHTML(color, extraClass) {
    var meta = CL.COLOR_META[color] || { hex: "#888", ink: "#fff" };
    var cls = ("stone " + patternClass(meta) + " " + (extraClass || "")).trim();
    return (
      '<span class="' +
      cls +
      '" style="background-color:' +
      meta.hex +
      ";color:" +
      meta.ink +
      '" title="' +
      escapeHtml(color + " " + (meta.name || "")) +
      '">' +
      escapeHtml(color) +
      "</span>"
    );
  }

  function rulesHTML() {
    return (
      '<div class="badge-row">' +
        '<span class="badge">兩人對局</span>' +
        '<span class="badge">14 色 A–N</span>' +
        '<span class="badge">先到 3 分</span>' +
        '<span class="badge">最多 5 局</span>' +
      "</div>" +
      "<p>兩人用不同手機或電腦、靠房號進入同一房間。棋盤每局不同，部分棋盤會預先放上黑色 <strong>X</strong> 或白色 <strong>Y</strong> 阻擋格，棋子與連線都不能使用這些格子。</p>" +
      "<h3>一、先後手</h3>" +
      "<ul>" +
        "<li>第一局用公平擲幣（由雙方識別碼與房間資料決定，任何一方都不能自行重擲）決定誰先放棋。</li>" +
        "<li>之後每一局，由上一局的負方在 3 分鐘內選擇先手或後手。若逾時，預設改為<strong>後手</strong>。</li>" +
      "</ul>" +
      "<h3>二、放棋（每手 3 分鐘）</h3>" +
      "<ul>" +
        "<li>共 14 種顏色（A 至 N），每色兩粒，合共 28 粒。</li>" +
        "<li>先手第一手只放 1 粒。之後每手要放 2 粒<strong>不同顏色</strong>的棋。若只剩一種顏色還有棋可放，則該手只放 1 粒。</li>" +
        "<li>逾時即時輸掉該局，對手得 1 分。</li>" +
        "<li>放棋期間不會顯示連線。</li>" +
      "</ul>" +
      "<h3>三、連線條件（證明時才畫出來）</h3>" +
      "<ul>" +
        "<li>同一顏色的兩粒棋，必須用一條只走橫或直（不可斜走）的路徑相連。</li>" +
        "<li>路徑至少 6 格，<strong>包括兩端棋子所在的格子</strong>。</li>" +
        "<li>路徑不可重疊、不可在角落交叉、不可穿過任何棋子，也不可經過 X／Y 阻擋格。</li>" +
      "</ul>" +
      "<h3>四、宣佈「不可能」與證明（5 分鐘）</h3>" +
      "<ul>" +
        "<li>對手完成一手放棋之後，輪到你時可以不放棋，改為宣佈「不可能」。</li>" +
        "<li>剛剛放棋的一方有 5 分鐘證明：畫出所有已有配對顏色的合法連線。若某色只放了一粒，證明方必須補上配對的另一粒，並一併畫出連線。</li>" +
        "<li>證明成功，證明方得 1 分。證明失敗、逾時或放棄，則宣佈方得 1 分。</li>" +
        "<li>若全部棋都放完而沒有人宣佈不可能，最後放棋的一方仍須在 5 分鐘內畫出全部連線。成功則該人得 1 分，失敗、逾時或放棄則對手得 1 分。</li>" +
      "</ul>" +
      "<h3>五、勝負</h3>" +
      "<ul>" +
        "<li>先取得 3 分的人勝出；一場最多 5 局（例如 3 比 2）。</li>" +
        "<li>結束後可以在同一個房間再來一場。</li>" +
      "</ul>" +
      '<p class="note">這是兩人用不同裝置、靠房號一齊玩的非官方遊戲，規則參考公開賽事玩法，並非任何節目或機構的官方產品，也沒有使用任何官方標誌。同一部裝置重整或稍後再開，只要還是同一個瀏覽器，就可以回到原來的座位。</p>'
    );
  }

  function errorBlock(state) {
    if (!state.error) return "";
    return '<div class="error-msg">' + escapeHtml(state.error) + "</div>";
  }

  function noticeBlock(state) {
    if (!state.notice) return "";
    return '<div class="notice">' + escapeHtml(state.notice) + "</div>";
  }

  function renderHome(state, configured, configMsg) {
    var nick = escapeHtml(state.nickname || "");
    var code = escapeHtml(state.joinCode || "");
    var warn = configured
      ? ""
      : '<div class="warn-box">' + escapeHtml(configMsg || "尚未設定 Firebase，暫時不能開房。") + "</div>";
    return (
      '<section class="panel">' +
        "<h2>怎麼玩</h2>" +
        rulesHTML() +
        warn +
        '<div class="names">' +
          '<label>你的名稱<input id="name-me" maxlength="16" value="' + nick + '" autocomplete="nickname"></label>' +
        "</div>" +
        '<div class="home-split">' +
          '<div class="subpanel">' +
            "<h3>開新房間</h3>" +
            '<button type="button" class="btn" id="btn-create"' + (configured ? "" : " disabled") + ">建立房間</button>" +
          "</div>" +
          '<div class="subpanel">' +
            "<h3>加入房間</h3>" +
            '<div class="names" style="margin-top:0">' +
              '<label>房號<input id="join-code" maxlength="8" value="' + code + '" autocapitalize="characters" spellcheck="false" placeholder="例如 A3K7P2"></label>' +
            "</div>" +
            '<button type="button" class="btn" id="btn-join"' + (configured ? "" : " disabled") + ">加入</button>" +
          "</div>" +
        "</div>" +
        errorBlock(state) +
      "</section>"
    );
  }

  function renderLobby(state, net) {
    var room = state.room || {};
    var code = room._code || "";
    var members = net.membersList(room);
    var uid = net.currentUid();
    var t = net.now();
    var seats = [0, 1].map(function (seat) {
      var found = members.find(function (m) {
        return m.seat === seat;
      });
      if (!found) {
        return (
          '<div class="seat-row"><span class="empty">座位 ' +
          (seat + 1) +
          "　等待中</span><span class='empty'>空位</span></div>"
        );
      }
      var you = found.uid === uid ? "（你）" : "";
      var on = net.isMemberOnline(found, t);
      return (
        '<div class="seat-row"><span class="who"><span class="dot' +
        (on ? " on" : "") +
        '"></span>' +
        escapeHtml(found.nickname) +
        you +
        "</span><span>" +
        (seat === 0 ? "開房" : "加入") +
        "</span></div>"
      );
    });
    var ready = members.length >= 2;
    return (
      '<section class="panel">' +
        "<h2>房間</h2>" +
        '<div class="room-code">' + escapeHtml(code) + "</div>" +
        '<p class="room-wait">' +
        (ready ? "兩位都已入座，可以開始。" : '正在等待對手加入<span class="waiting-dot"></span>') +
        "</p>" +
        '<div class="seat-list">' + seats.join("") + "</div>" +
        '<div class="code-actions">' +
          '<button type="button" class="btn-ghost" id="btn-copy" style="margin-top:0">複製房號</button>' +
          '<button type="button" class="btn-ghost" id="btn-share" style="margin-top:0">複製連結</button>' +
        "</div>" +
        '<button type="button" class="btn" id="btn-start" style="margin-top:12px"' + (ready ? "" : " disabled") + ">開始遊戲</button>" +
        '<button type="button" class="btn-ghost" id="btn-leave">離開房間</button>' +
        noticeBlock(state) +
        errorBlock(state) +
      "</section>"
    );
  }

  function pathDirs(paths) {
    var map = {};
    Object.keys(paths || {}).forEach(function (color) {
      var path = paths[color] || [];
      var i, a, b, k, d;
      for (i = 0; i < path.length; i++) {
        k = CL.cellKey(path[i]);
        if (!map[k]) map[k] = { color: color, dirs: {} };
        if (i > 0) {
          a = path[i - 1];
          b = path[i];
          d = { r: b.r - a.r, c: b.c - a.c };
          map[CL.cellKey(a)].dirs[d.r === 1 ? "s" : d.r === -1 ? "n" : d.c === 1 ? "e" : "w"] = color;
          map[k].dirs[d.r === 1 ? "n" : d.r === -1 ? "s" : d.c === 1 ? "w" : "e"] = color;
        }
      }
    });
    return map;
  }

  function linksHTML(info) {
    if (!info || !info.dirs) return "";
    var meta = CL.COLOR_META[info.color] || { hex: "#fff" };
    var html = "";
    ["n", "s", "e", "w"].forEach(function (d) {
      if (info.dirs[d]) {
        html +=
          '<span class="link link-' +
          d +
          '" style="--link:' +
          meta.hex +
          ";background:" +
          meta.hex +
          '"></span>';
      }
    });
    return html;
  }

  function boardHTML(opts) {
    var board = opts.board;
    var pieces = opts.pieces || [];
    var extras = opts.extras || [];
    var all = pieces.concat(extras);
    var paths = opts.paths || {};
    var draft = opts.draft || [];
    var sel = opts.selectedCell;
    var interactive = !!opts.interactive;
    var showPaths = !!opts.showPaths;
    var dirMap = showPaths ? pathDirs(paths) : {};
    var occ = {};
    all.forEach(function (p) {
      occ[CL.cellKey(p)] = p;
    });
    var draftMap = {};
    draft.forEach(function (p) {
      draftMap[CL.cellKey(p)] = p;
    });
    var html =
      '<div class="board-wrap"><div class="grid" id="board" style="--cols:' +
      board.cols +
      ";--rows:" +
      board.rows +
      '">';
    var r, c, k, typ, piece, cls, inner, disabled, dft;
    for (r = 0; r < board.rows; r++) {
      for (c = 0; c < board.cols; c++) {
        k = CL.cellKey(r, c);
        typ = CL.blockerAt(board, r, c);
        piece = occ[k];
        dft = draftMap[k];
        cls = "cell";
        inner = "";
        if (typ === "X") {
          cls += " blocked";
          inner = '<span class="block x">X</span>';
        } else if (typ === "Y") {
          cls += " blocked";
          inner = '<span class="block y">Y</span>';
        } else if (piece) {
          inner = linksHTML(dirMap[k]) + stoneHTML(piece.color);
          if (showPaths && dirMap[k]) cls += " path-end";
        } else if (dft) {
          cls += " draft";
          inner = stoneHTML(dft.color);
        } else {
          cls += " empty";
          inner = linksHTML(dirMap[k]);
        }
        if (sel && sel.r === r && sel.c === c) cls += " sel";
        disabled = !interactive || typ;
        html +=
          "<button type='button' class='" +
          cls +
          "' data-r='" +
          r +
          "' data-c='" +
          c +
          "'" +
          (disabled ? " disabled" : "") +
          " aria-label='" +
          r +
          "," +
          c +
          "'>" +
          inner +
          "</button>";
      }
    }
    return html + "</div></div>";
  }

  function rackHTML(pieces, extras, selected, mode) {
    var left = CL.remainingByColor((pieces || []).concat(extras || []));
    var html = '<div class="rack" id="rack">';
    CL.COLORS.forEach(function (c) {
      var meta = CL.COLOR_META[c];
      var n = left[c] || 0;
      var on = selected === c ? " on" : "";
      var dis = "";
      if (mode === "place" && n <= 0) dis = " disabled";
      html +=
        '<button type="button" class="rack-item' +
        on +
        '" data-color="' +
        c +
        '"' +
        dis +
        ' aria-label="顏色 ' +
        c +
        ' 剩餘 ' +
        n +
        '">' +
        '<span class="mini ' +
        patternClass(meta) +
        '" style="background-color:' +
        meta.hex +
        ";color:" +
        meta.ink +
        '">' +
        c +
        "</span>" +
        '<span class="n">' +
        n +
        "</span>" +
        "</button>";
    });
    return html + "</div>";
  }

  function timerAttrs(match, t) {
    var left = CL.timeLeft(match, t);
    if (left == null) return { text: "", cls: "timer hidden" };
    var cls = "timer";
    if (left <= 10000) cls += " hot";
    else if (left <= 30000) cls += " warn";
    return { text: CL.formatTime(left), cls: cls };
  }

  function playerName(room, net, seat, fallback) {
    var members = net.membersList(room);
    var found = members.find(function (m) {
      return m.seat === seat;
    });
    return (found && found.nickname) || fallback || "玩家" + (seat + 1);
  }

  function renderTable(state, net) {
    var room = state.room;
    var match = room.public;
    var uid = net.currentUid();
    var seat = net.seatForUid(room, uid);
    var opp = seat == null ? null : 1 - seat;
    var t = net.now();
    var myName = playerName(room, net, seat, "你");
    var oppName = playerName(room, net, opp, "對手");
    var tm = timerAttrs(match, t);
    var phase = match.phase;
    var myTurn = match.actorSeat === seat;
    var board = match.board;
    var pieces = match.pieces || [];
    var extras = (state.proofExtra || []).slice();
    var paths = state.proofPaths || {};
    var showPaths = phase === "proof";
    if (phase !== "proof") {
      extras = [];
      paths = {};
    }
    var interactive = false;
    if (phase === "place" && myTurn) interactive = true;
    if (phase === "proof" && myTurn) interactive = true;

    var status = "";
    var statusCls = "status go";
    if (phase === "place") {
      var need = CL.expectedPlacementCount(pieces, !!match.openingMove);
      if (myTurn) {
        status =
          (match.openingMove ? "你是先手，第一手只放 1 粒。" : "輪到你放棋。") +
          (need === 2 ? " 請放 2 粒不同顏色的棋。" : " 請放 1 粒棋。");
        if (match.chooseReason === "coin" && match.round === 1) {
          status = "擲幣結果：" + (match.firstSeat === seat ? "你先手。" : oppName + " 先手。") + " " + status;
        }
        if (match.chooseReason === "first" || match.chooseReason === "second" || match.chooseReason === "timeout-second") {
          status = (match.firstSeat === seat ? "你先手。" : "你後手。") + " " + status;
        }
      } else {
        status = "等待 " + oppName + " 放棋…";
        statusCls = "status";
      }
    } else if (phase === "proof") {
      if (myTurn) {
        status =
          match.proof && match.proof.callerSeat != null
            ? "對方宣佈不可能。請在時限內畫出全部合法連線（單粒的顏色要補上配對棋）。"
            : "全部棋已放完。請畫出全部合法連線以證明此局成立。";
      } else {
        status = "等待 " + playerName(room, net, match.proof.proverSeat, "對手") + " 證明連線…";
        statusCls = "status";
      }
    } else if (phase === "choose") {
      if (match.chooserSeat === seat) {
        status = "你上一局落敗，請在 3 分鐘內選擇下一局先手或後手。逾時將預設為後手。";
      } else {
        status = "等待 " + playerName(room, net, match.chooserSeat, "對手") + " 選擇先後手…";
        statusCls = "status";
      }
    } else if (phase === "matchEnd") {
      if (match.winnerSeat === seat) {
        status = "你贏了這場比賽！";
        statusCls = "status ok";
      } else if (match.winnerSeat == null) {
        status = "這場比賽結束。";
      } else {
        status = oppName + " 贏了這場比賽。";
        statusCls = "status";
      }
    }

    var last = "";
    if (match.lastResult && (phase === "choose" || phase === "matchEnd")) {
      var lr = match.lastResult;
      var winnerName = lr.winnerSeat === seat ? "你" : playerName(room, net, lr.winnerSeat, "對手");
      last =
        '<div class="result-hero"><div class="kicker">第 ' +
        lr.round +
        " 局</div><h2>" +
        escapeHtml(winnerName) +
        " 得 1 分</h2><p>" +
        escapeHtml(CL.reasonLabel(lr.reason)) +
        "</p></div>";
    }

    var actions = "";
    if (phase === "place" && myTurn) {
      actions +=
        '<div class="actions">' +
        '<button type="button" class="btn" id="btn-confirm-place">確定放棋</button>' +
        '<div class="btn-row">' +
        '<button type="button" class="btn-ghost" id="btn-undo" style="margin-top:0">還原</button>' +
        (match.declareAvailable
          ? '<button type="button" class="btn-ghost btn-danger" id="btn-impossible" style="margin-top:0">不可能</button>'
          : '<span></span>') +
        "</div></div>";
    }
    if (phase === "proof" && myTurn) {
      actions +=
        '<div class="actions">' +
        '<button type="button" class="btn" id="btn-submit-proof">提交連線</button>' +
        '<div class="btn-row">' +
        '<button type="button" class="btn-ghost" id="btn-clear-path" style="margin-top:0">清除此色連線</button>' +
        '<button type="button" class="btn-ghost btn-danger" id="btn-giveup" style="margin-top:0">放棄證明</button>' +
        "</div></div>";
    }
    if (phase === "choose" && match.chooserSeat === seat) {
      actions +=
        '<div class="actions"><div class="btn-row">' +
        '<button type="button" class="btn" id="btn-first">我要先手</button>' +
        '<button type="button" class="btn-soft" id="btn-second">我要後手</button>' +
        "</div></div>";
    }
    if (phase === "matchEnd") {
      var ready = (match.rematchReady || [])[seat];
      var oppReady = (match.rematchReady || [])[opp];
      actions +=
        '<div class="actions">' +
        '<button type="button" class="btn" id="btn-rematch">' +
        (ready ? (oppReady ? "開始再來一場" : "已準備，等待對手…") : "再來一場") +
        "</button>" +
        '<button type="button" class="btn-ghost" id="btn-home">返回大廳</button>' +
        "</div>";
    }

    var boardName = board && board.name ? "棋盤：" + board.name + "（" + board.rows + "×" + board.cols + "）" : "";
    var rackMode = phase === "proof" ? "proof" : "place";
    var selected = phase === "proof" ? state.proofColor : state.selectedColor;

    return (
      '<section class="panel">' +
        '<div class="meta-row">' +
          '<div class="scores">' +
            '<span class="score-pill">第 ' + match.round + "／" + CL.MAX_ROUNDS + " 局</span>" +
            '<span class="score-pill me">' + escapeHtml(myName) + "　" + (match.scores ? match.scores[seat] : 0) + "／3</span>" +
            '<span class="score-pill">' + escapeHtml(oppName) + "　" + (match.scores ? match.scores[opp] : 0) + "／3</span>" +
          "</div>" +
          '<div id="timer" class="' + tm.cls + '">' + escapeHtml(tm.text) + "</div>" +
        "</div>" +
        last +
        '<div id="status" class="' + statusCls + '">' + escapeHtml(status) + "</div>" +
        (boardName ? '<p class="room-wait" style="margin:0 0 8px">' + escapeHtml(boardName) + "</p>" : "") +
        (board
          ? boardHTML({
              board: board,
              pieces: pieces,
              extras: extras,
              paths: showPaths ? paths : {},
              draft: phase === "place" ? state.draft || [] : [],
              selectedCell: state.hoverCell,
              interactive: interactive,
              showPaths: showPaths
            })
          : "") +
        (phase === "place" || phase === "proof" ? rackHTML(pieces, extras, selected, rackMode) : "") +
        actions +
        noticeBlock(state) +
        errorBlock(state) +
      "</section>"
    );
  }

  function render(state, net, configured, configMsg) {
    if (state.screen === "lobby") return renderLobby(state, net);
    if (state.screen === "table") return renderTable(state, net);
    return renderHome(state, configured, configMsg);
  }

  root.ColorLinkUI = {
    escapeHtml: escapeHtml,
    rulesHTML: rulesHTML,
    render: render,
    timerAttrs: timerAttrs,
    playerName: playerName,
    stoneHTML: stoneHTML
  };
})(typeof self !== "undefined" ? self : this);
