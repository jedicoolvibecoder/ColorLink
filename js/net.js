/**
 * Firebase Realtime Database 連線層。
 * 匿名登入、房號進出、即時同步、心跳與重連。
 * 對手的秘密不會寫入資料庫；本機只保留 colorlink.playerToken。
 */
(function (root) {
  "use strict";

  var CL = root.ColorLink;
  var TOKEN_KEY = "colorlink.playerToken";
  var NICK_KEY = "colorlink.nickname";
  var ROOM_KEY = "colorlink.roomCode";
  var CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  var HEARTBEAT_MS = 15000;
  var ONLINE_MS = 45000;

  var app = null;
  var auth = null;
  var db = null;
  var serverOffset = 0;
  var roomRef = null;
  var currentCode = null;
  var roomHandler = null;
  var errorHandler = null;
  var valueCb = null;
  var offsetRef = null;
  var lastSnap = null;

  function randomToken() {
    var bytes = new Uint8Array(32);
    crypto.getRandomValues(bytes);
    return Array.from(bytes, function (b) {
      return b.toString(16).padStart(2, "0");
    }).join("");
  }

  function getToken() {
    var t = null;
    try {
      t = localStorage.getItem(TOKEN_KEY);
    } catch (_) {}
    if (!t || String(t).length < 32) {
      t = randomToken();
      try {
        localStorage.setItem(TOKEN_KEY, t);
      } catch (_) {}
    }
    return t;
  }

  function isConfigured() {
    var c = root.COLORLINK_CONFIG || {};
    if (!c.apiKey || !c.authDomain || !c.databaseURL || !c.projectId || !c.appId) return false;
    var blob = JSON.stringify(c);
    if (/YOUR_|PLACEHOLDER|changeme|PROJECT_ID/i.test(blob)) return false;
    return true;
  }

  function configError() {
    if (isConfigured()) return "";
    return "尚未設定 Firebase。請在 js/config.js 填入專案的 apiKey、authDomain、databaseURL、projectId、appId。";
  }

  function now() {
    return Date.now() + serverOffset;
  }

  function normalizeCode(code) {
    return String(code || "")
      .trim()
      .toUpperCase()
      .replace(/[^A-HJ-NP-Z2-9]/g, "")
      .slice(0, 6);
  }

  function randomCode() {
    var out = "";
    var bytes = new Uint8Array(6);
    crypto.getRandomValues(bytes);
    var i;
    for (i = 0; i < 6; i++) out += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
    return out;
  }

  function currentUid() {
    return auth && auth.currentUser ? auth.currentUser.uid : null;
  }

  function ts() {
    return firebase.database.ServerValue.TIMESTAMP;
  }

  async function ensureAuth() {
    if (!isConfigured()) throw new Error(configError());
    if (typeof firebase === "undefined") throw new Error("未能載入 Firebase SDK");
    getToken();
    if (!app) {
      app = firebase.initializeApp(root.COLORLINK_CONFIG);
      auth = firebase.auth();
      db = firebase.database();
      try {
        await auth.setPersistence(firebase.auth.Auth.Persistence.LOCAL);
      } catch (_) {}
      offsetRef = db.ref(".info/serverTimeOffset");
      offsetRef.on("value", function (snap) {
        serverOffset = Number(snap.val() || 0);
      });
    }
    if (auth.currentUser) return auth.currentUser;
    var cred = await auth.signInAnonymously();
    return cred.user;
  }

  function roomPath(code) {
    return "colorlink/rooms/" + normalizeCode(code);
  }

  function membersList(room) {
    var m = (room && room.members) || {};
    return Object.keys(m)
      .map(function (uid) {
        var row = m[uid] || {};
        return {
          uid: uid,
          nickname: row.nickname || "玩家",
          seat: row.seat,
          joinedAt: row.joinedAt,
          heartbeat: row.heartbeat
        };
      })
      .sort(function (a, b) {
        return (a.seat || 0) - (b.seat || 0);
      });
  }

  function uidForSeat(room, seat) {
    var list = membersList(room);
    var i;
    for (i = 0; i < list.length; i++) if (list[i].seat === seat) return list[i].uid;
    return null;
  }

  function seatForUid(room, uid) {
    var list = membersList(room);
    var i;
    for (i = 0; i < list.length; i++) if (list[i].uid === uid) return list[i].seat;
    return null;
  }

  function isMemberOnline(member, t) {
    if (!member || member.heartbeat == null) return false;
    return t - Number(member.heartbeat) <= ONLINE_MS;
  }

  function decorate(state, room) {
    var pub = CL.clone(state);
    pub.actorUid = uidForSeat(room, state.actorSeat);
    return pub;
  }

  function rememberCode(code) {
    try {
      if (code) localStorage.setItem(ROOM_KEY, normalizeCode(code));
      else localStorage.removeItem(ROOM_KEY);
    } catch (_) {}
  }

  function savedCode() {
    try {
      return normalizeCode(localStorage.getItem(ROOM_KEY) || "");
    } catch (_) {
      return "";
    }
  }

  function attach(code, onRoom, onError) {
    code = normalizeCode(code);
    if (!code || !db) return;
    if (roomRef && currentCode === code) {
      roomHandler = onRoom || roomHandler;
      errorHandler = onError || errorHandler;
      if (lastSnap && typeof roomHandler === "function") roomHandler(lastSnap);
      return;
    }
    detach();
    currentCode = code;
    roomHandler = onRoom;
    errorHandler = onError;
    roomRef = db.ref(roomPath(code));
    valueCb = function (snap) {
      if (!snap.exists()) {
        lastSnap = null;
        rememberCode("");
        if (typeof roomHandler === "function") roomHandler(null);
        return;
      }
      var room = snap.val() || {};
      room._code = code;
      if (room.public && room.public.phase && room.public.phase !== "lobby") {
        room.public = CL.normalizeState(room.public);
      }
      lastSnap = room;
      rememberCode(code);
      if (typeof roomHandler === "function") roomHandler(room);
    };
    roomRef.on("value", valueCb, function (err) {
      if (typeof errorHandler === "function") {
        errorHandler(err && err.message ? err.message : "無法同步房間");
      }
    });
  }

  function detach() {
    if (roomRef && valueCb) {
      try {
        roomRef.off("value", valueCb);
      } catch (_) {}
    }
    roomRef = null;
    currentCode = null;
    valueCb = null;
    lastSnap = null;
  }

  async function createRoom(nickname) {
    await ensureAuth();
    var uid = currentUid();
    var name = String(nickname || "玩家").trim().slice(0, 16) || "玩家";
    var i, code, ref;
    for (i = 0; i < 8; i++) {
      code = randomCode();
      ref = db.ref(roomPath(code));
      try {
        await ref.set({
          meta: {
            createdAt: ts(),
            hostUid: uid,
            status: "lobby",
            version: 1,
            memberCount: 1
          },
          members: {
            [uid]: {
              nickname: name,
              seat: 0,
              joinedAt: ts(),
              heartbeat: ts()
            }
          },
          public: {
            phase: "lobby",
            actorUid: uid
          }
        });
        attach(code, roomHandler, errorHandler);
        rememberCode(code);
        return { code: code, uid: uid, seat: 0 };
      } catch (err) {
        if (i === 7) throw err;
      }
    }
    throw new Error("無法建立房間，請再試一次");
  }

  async function joinRoom(code, nickname) {
    await ensureAuth();
    code = normalizeCode(code);
    if (code.length !== 6) throw new Error("房號須為 6 位字母或數字");
    var uid = currentUid();
    var name = String(nickname || "玩家").trim().slice(0, 16) || "玩家";
    var ref = db.ref(roomPath(code));
    var snap;
    try {
      snap = await ref.once("value");
    } catch (err) {
      throw new Error("找不到這個房間");
    }
    if (!snap.exists()) throw new Error("找不到這個房間");
    var room = snap.val();
    if (room.members && room.members[uid]) {
      await ref.child("members/" + uid).update({
        nickname: name,
        heartbeat: ts()
      });
      attach(code, roomHandler, errorHandler);
      rememberCode(code);
      return { code: code, uid: uid, seat: room.members[uid].seat };
    }
    if (!room.meta || room.meta.status !== "lobby") {
      throw new Error("對局已經開始，不能加入");
    }
    var count = Object.keys(room.members || {}).length;
    if (count >= 2) throw new Error("房間已滿");
    var updates = {};
    updates["members/" + uid] = {
      nickname: name,
      seat: 1,
      joinedAt: ts(),
      heartbeat: ts()
    };
    updates["meta/memberCount"] = 2;
    await ref.update(updates);
    attach(code, roomHandler, errorHandler);
    rememberCode(code);
    return { code: code, uid: uid, seat: 1 };
  }

  async function leaveLobby() {
    var uid = currentUid();
    if (!roomRef || !uid || !lastSnap) {
      detach();
      rememberCode("");
      return;
    }
    var room = lastSnap;
    if (room.meta && room.meta.status === "lobby") {
      if (room.meta.hostUid === uid) {
        await roomRef.remove();
      } else {
        var leaveUpdates = {};
        leaveUpdates["members/" + uid] = null;
        leaveUpdates["meta/memberCount"] = 1;
        await roomRef.update(leaveUpdates);
      }
    }
    detach();
    rememberCode("");
  }

  async function heartbeat() {
    var uid = currentUid();
    if (!roomRef || !uid || !lastSnap || !lastSnap.members || !lastSnap.members[uid]) return;
    try {
      await roomRef.child("members/" + uid + "/heartbeat").set(ts());
    } catch (_) {}
  }

  function requireRoom() {
    if (!roomRef || !lastSnap) throw new Error("尚未進入房間");
    var uid = currentUid();
    var seat = seatForUid(lastSnap, uid);
    if (seat == null) throw new Error("你不在這個房間裡");
    return { room: lastSnap, uid: uid, seat: seat };
  }

  async function writePublic(next, opts) {
    var ctx = requireRoom();
    var pub = decorate(next, ctx.room);
    if (opts && opts.serverTurnStart) {
      pub.turnStartedAt = ts();
    }
    await roomRef.child("public").set(pub);
    return pub;
  }

  async function startGame() {
    var ctx = requireRoom();
    var members = membersList(ctx.room);
    if (members.length < 2) throw new Error("要兩位玩家都入座才可以開始");
    var host = members.find(function (m) {
      return m.seat === 0;
    });
    var guest = members.find(function (m) {
      return m.seat === 1;
    });
    if (!host || !guest) throw new Error("座位未齊");
    var createdAt = (ctx.room.meta && ctx.room.meta.createdAt) || 0;
    var seed = [ctx.room._code, host.uid, guest.uid, createdAt].join("|");
    var match = CL.startMatch(CL.createMatch({ seed: seed }), now());
    await roomRef.child("meta/status").set("playing");
    await writePublic(match, { serverTurnStart: true });
    return match;
  }

  function currentMatch() {
    var ctx = requireRoom();
    var pub = ctx.room.public;
    if (!pub || pub.phase === "lobby") throw new Error("對局尚未開始");
    pub = CL.normalizeState(pub);
    ctx.room.public = pub;
    var inv = CL.invariants(pub);
    if (!inv.ok) throw new Error("房間狀態不合法：" + inv.error);
    return { ctx: ctx, state: pub };
  }

  async function applyAndWrite(fn, serverTurnStart) {
    var cur = currentMatch();
    var result = fn(cur.state, cur.ctx.seat, now());
    if (!result || !result.ok) throw new Error((result && result.error) || "操作失敗");
    var inv = CL.invariants(result.state);
    if (!inv.ok) throw new Error("產生了不合法的狀態：" + inv.error);
    if (result.state.phase === "matchEnd") {
      try {
        await roomRef.child("meta/status").set("closed");
      } catch (_) {}
    } else if (result.state.phase === "place" && cur.state.phase === "matchEnd") {
      try {
        await roomRef.child("meta/status").set("playing");
      } catch (_) {}
    }
    await writePublic(result.state, { serverTurnStart: !!serverTurnStart });
    return result.state;
  }

  async function submitPlace(placements) {
    return applyAndWrite(function (state, seat, t) {
      return CL.applyPlace(state, seat, placements, t);
    }, true);
  }

  async function declareImpossible() {
    return applyAndWrite(function (state, seat, t) {
      return CL.applyDeclareImpossible(state, seat, t);
    }, true);
  }

  async function submitProof(proof) {
    return applyAndWrite(function (state, seat, t) {
      return CL.applyProof(state, seat, proof, t);
    }, true);
  }

  async function giveUpProof() {
    return applyAndWrite(function (state, seat, t) {
      return CL.applyGiveUpProof(state, seat, t);
    }, true);
  }

  async function chooseOrder(choice) {
    return applyAndWrite(function (state, seat, t) {
      return CL.applyChooseOrder(state, seat, choice, t);
    }, true);
  }

  async function claimTimeout() {
    var cur = currentMatch();
    if (!CL.isTimedOut(cur.state, now())) throw new Error("尚未超時");
    var result = CL.applyTimeout(cur.state, now());
    if (!result.ok) throw new Error(result.error || "無法處理逾時");
    var startTimer = result.state.phase === "place" || result.state.phase === "choose";
    if (result.state.phase === "matchEnd") {
      try {
        await roomRef.child("meta/status").set("closed");
      } catch (_) {}
    }
    await writePublic(result.state, { serverTurnStart: startTimer });
    return result.state;
  }

  async function setRematchReady(ready) {
    return applyAndWrite(function (state, seat) {
      return CL.applyRematchReady(state, seat, ready);
    }, false);
  }

  async function startRematch() {
    var cur = currentMatch();
    var nextReady = CL.applyRematchReady(cur.state, cur.ctx.seat, true);
    if (!nextReady.ok) throw new Error(nextReady.error);
    if (!CL.bothRematchReady(nextReady.state)) {
      await writePublic(nextReady.state, { serverTurnStart: false });
      return nextReady.state;
    }
    var seed = String(cur.state.seed || cur.ctx.room._code) + "|R" + CL.hash32(JSON.stringify(cur.state.history || []));
    var next = CL.rematch(nextReady.state, now(), seed);
    try {
      await roomRef.child("meta/status").set("playing");
    } catch (_) {}
    await writePublic(next, { serverTurnStart: true });
    return next;
  }

  root.ColorLinkNet = {
    TOKEN_KEY: TOKEN_KEY,
    NICK_KEY: NICK_KEY,
    ROOM_KEY: ROOM_KEY,
    HEARTBEAT_MS: HEARTBEAT_MS,
    ONLINE_MS: ONLINE_MS,
    isConfigured: isConfigured,
    configError: configError,
    getToken: getToken,
    now: now,
    ensureAuth: ensureAuth,
    currentUid: currentUid,
    normalizeCode: normalizeCode,
    membersList: membersList,
    uidForSeat: uidForSeat,
    seatForUid: seatForUid,
    isMemberOnline: isMemberOnline,
    createRoom: createRoom,
    joinRoom: joinRoom,
    leaveLobby: leaveLobby,
    subscribe: attach,
    unsubscribe: detach,
    heartbeat: heartbeat,
    startGame: startGame,
    submitPlace: submitPlace,
    declareImpossible: declareImpossible,
    submitProof: submitProof,
    giveUpProof: giveUpProof,
    chooseOrder: chooseOrder,
    claimTimeout: claimTimeout,
    setRematchReady: setRematchReady,
    startRematch: startRematch,
    savedCode: savedCode,
    rememberCode: rememberCode,
    getLastRoom: function () {
      return lastSnap;
    }
  };
})(typeof self !== "undefined" ? self : this);
