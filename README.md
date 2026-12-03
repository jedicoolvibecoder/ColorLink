# 顏色連線・兩人分機

兩人用不同手機或電腦、靠 6 位房號進入同一房間，在棋盤上放 14 色（A–N）棋子，並在需要時畫出橫豎連線。先取得 3 分的人勝出，一場最多 5 局。

這是非官方遊戲，規則參考公開賽事玩法，並非任何節目或機構的官方產品。棋盤為原創設計，不是任何官方棋盤的複製。

## 點玩

1. 在 `js/config.js` 填妥 Firebase 設定（見下方）之後，把網站放到 GitHub Pages（或任何靜態空間）。
2. 打開網站，輸入花名。其中一人按「建立房間」，把 6 位房號或頁面上的連結傳給對方。
3. 另一人在第二部裝置輸入同一個房號加入。雙方入座後按「開始遊戲」。
4. 第一局以擲幣決定先後手。之後每一局由上一局的負方在 3 分鐘內選擇先手或後手；**若逾時，預設改為後手**。
5. 先手第一手只放 1 粒棋；之後每手限時 3 分鐘，放 2 粒不同顏色的棋。若只剩一種顏色還有棋可放，則該手只放 1 粒。逾時即時輸掉該局。
6. 對手放完一手之後，你可以宣佈「不可能」。對方有 5 分鐘畫出全部合法連線（單粒的顏色必須補上配對棋再證明）。證明成功則證明方得 1 分；失敗、逾時或放棄則宣佈方得 1 分。
7. 若 28 粒棋都放完而沒有人宣佈不可能，最後放棋的一方仍須證明全部連線。
8. 先到 3 分勝出。結束後可以在同一房間再來一場。

同一部裝置重整或稍後再開（同一個瀏覽器），會用本機保存的匿名登入與房號回到原來的座位。本機會產生 `colorlink.playerToken`，但這個密鑰不會上傳到資料庫，對手也看不到。

## 連線規則（證明時檢查）

- 只可橫走或直走，不可斜走。
- 路徑至少 6 格，包括兩端棋子所在的格子。
- 不可重疊、不可在角落交叉（兩條線只在對角相觸亦算交叉），不可穿過棋子，不可經過黑色 X 或白色 Y 阻擋格。

遊戲**不會**用自動解題器阻止你放棋（判斷「這一手之後是否仍然有解」是困難問題，亦不應用不完整的解算擋住對局）。合法性以放棋規則與提交的證明路徑為準，雙方客戶端都會檢查。

## 技術說明

前端是靜態網頁，適合之後放到 GitHub Pages。對局狀態存放在 **Firebase Realtime Database**，以 `on('value')` 即時同步。兩部裝置各自匿名登入（Anonymous Auth），用自己的 `uid` 對應座位。

本目錄已內嵌 Firebase JS SDK 13.4.0 相容版（`vendor/firebasejs/`），不依賴即時 CDN。請勿把服務端密鑰或非公開憑證放進這個倉庫；`js/config.js` 只需網頁用的公開設定。

不使用 Firestore、不使用 Supabase、不需要 Cloud Functions（Spark 方案也可運作）。完整的棋步合法性無法單靠 RTDB 規則表達，因此規則層負責身份與權限，棋理由雙方客戶端的引擎檢查；收到不合法狀態時會拒絕顯示為有效對局。

### Realtime Database 路徑

```
/colorlink/rooms/{CODE}/
  meta/
    createdAt    伺服器時間
    hostUid      開房者 uid
    status       lobby | playing | closed
    version      1
  members/{uid}/
    nickname     最多 16 字
    seat         0（開房）或 1（加入）
    joinedAt
    heartbeat    每 15 秒更新；超過約 45 秒視為離線
  public/        對局公開狀態（棋盤、棋子、分數、階段、時限等）
    actorUid     目前可以寫入下一步的玩家 uid（供規則檢查）
    phase        lobby | place | proof | choose | matchEnd | …
    turnStartedAt、timerMs、scores、pieces、board、proof、…
```

房號為 6 位，字元集為 `A–H J–N P–Z 2–9`（避開容易混淆的 I、O、0、1）。

沒有雲端函式做自動清場。建議在 Firebase 主控台偶爾刪除長時間沒有心跳的房間（例如超過 24 小時）。規則允許開房者在大廳階段刪除自己的房間。

### 安全性（`database.rules.json`）

- 未登入不能讀寫。
- 只有房間成員可以讀取進行中的對局；大廳且未滿兩人時，知道房號的人可以讀取以便加入。
- 開新房必須一次寫入合法的 `meta` + 自己的 `members/{uid}` + `public.phase = lobby`，不能覆蓋已存在的房間。
- 成員只能寫自己的成員節點（花名、心跳）；不能改座位、不能寫對手的資料。對手的 token / 密鑰不會出現在資料庫。
- `public` 的寫入限於：目前的 `actorUid`、大廳開始遊戲、終局再賽，或伺服器時間已超過 `turnStartedAt + timerMs` 的逾時處理。
- 規則不能完整驗證每一手棋是否符合連線條件，這一部分由客戶端引擎負責，雙方都會檢查。

## Firebase 專案（已開好）

此遊戲已連到 Firebase 專案 `colorlink-ql-2026`。Realtime Database 在 `asia-southeast1`，匿名登入已開啟，`js/config.js` 與 `database.rules.json` 已填好並發佈。

之後若把網站放到 GitHub Pages，請到 Authentication → Settings → Authorized domains，加入 Pages 網域（例如 `你的帳號.github.io`）。倉庫根目錄已有空的 `.nojekyll`，避免 Jekyll 忽略 `vendor/` 等路徑。

## 本機測試規則引擎

```bash
node tests/run.js
```

測試不需要 Firebase，也不需要瀏覽器。
