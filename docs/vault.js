/* COME CLOSER OS — データ保全 (vault.js)  Phase 4
   docs/ (PWA) と standalone/ で共通。advisor.js の後に読み込むこと。
   - 自動スナップショット: 保存のたびに IndexedDB へ世代保存（最大5世代・2秒デバウンス）
   - 破損検知: 起動時に localStorage の構造を検証し、異常があればスナップショットからの復元を提案
   - バックアップバナー: 最終エクスポートから7日経過+データ変更ありで Dashboard / AI Export のみに表示。
     初回は使用開始から7日 or 100件超まで沈黙。非-非難トーン。他ページはヘッダーの小さな灯で知らせる
   - ファイル名: comecloser_backup_YYYY-MM-DD_NNentries.json（NN = 正典エントリ数）
   会員用端末の体裁: 正本（BIBLE）の保全は会の務め。10年運用のIPの土台。 */
"use strict";

/* ---------- 共有ネームスペース db.wb（後続フェーズもここを使う） ---------- */
function ensureWB() {
  db.wb = db.wb || {};
  const wb = db.wb;
  wb.settings = Object.assign(
    { effects: true, showCave: true, timerMin: 25, wV1High: 50, wV1Cfl: 30, wV1Tent: 20 },
    wb.settings || {});
  wb.days = wb.days || {};          // "YYYY-MM-DD": その日の創作操作回数
  wb.bestStreak = wb.bestStreak || 0;
  wb.backup = Object.assign({ lastExportAt: null, lastExportDbTs: 0 }, wb.backup || {});
  wb.sessions = wb.sessions || [];  // 執筆セッション（潜行）ログ
  return wb;
}

function wbLocalDate(d) {
  d = d || new Date();
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
}

/* ==================================================================
   1. 自動スナップショット（IndexedDB 世代保存・最大5世代）
   ================================================================== */
const VAULT_DB = "cc-os-vault";
const VAULT_STORE = "snapshots";
const VAULT_MAX = 5;
let vaultCount = 0;          // 表示用キャッシュ
let vaultLastJson = null;    // 直前と同一内容の重複保存を回避
let vaultTimer = null;

function vaultOpen() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") { reject(new Error("IndexedDB unavailable")); return; }
    const req = indexedDB.open(VAULT_DB, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(VAULT_STORE)) {
        req.result.createObjectStore(VAULT_STORE, { keyPath: "ts" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function vaultList() {
  return vaultOpen().then((idb) => new Promise((resolve, reject) => {
    const tx = idb.transaction(VAULT_STORE, "readonly");
    const req = tx.objectStore(VAULT_STORE).getAll();
    req.onsuccess = () => { idb.close(); resolve((req.result || []).sort((a, b) => b.ts - a.ts)); };
    req.onerror = () => { idb.close(); reject(req.error); };
  })).catch(() => []);
}

function vaultPut(json) {
  return vaultOpen().then((idb) => new Promise((resolve) => {
    const tx = idb.transaction(VAULT_STORE, "readwrite");
    const store = tx.objectStore(VAULT_STORE);
    let entries = 0;
    try { entries = (JSON.parse(json).canon || []).length; } catch (e) { /* noop */ }
    store.put({ ts: Date.now(), json, entries, size: json.length });
    const req = store.getAllKeys();
    req.onsuccess = () => {
      const keys = (req.result || []).sort((a, b) => a - b);
      while (keys.length > VAULT_MAX) store.delete(keys.shift());
      vaultCount = keys.length;
    };
    tx.oncomplete = () => { idb.close(); resolve(true); };
    tx.onerror = () => { idb.close(); resolve(false); };
  })).catch(() => false);
}

function vaultSnapshotSoon() {
  clearTimeout(vaultTimer);
  vaultTimer = setTimeout(() => {
    try {
      const json = JSON.stringify(db);
      if (json === vaultLastJson) return;
      vaultLastJson = json;
      vaultPut(json);
    } catch (e) { /* 保全処理は本体の動作を妨げない */ }
  }, 2000);
}

/* save() をラップ: すべての変更が世代保存の対象になる */
(function wrapSaveForVault() {
  const _save = window.save;
  window.save = function () { const r = _save(); vaultSnapshotSoon(); return r; };
})();

/* ---------- 復元モーダル ---------- */
function openVaultModal(corrupted) {
  vaultList().then((snaps) => {
    const rows = snaps.map((s) => {
      const d = new Date(s.ts);
      const label = `${wbLocalDate(d)} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
      return `<div class="row" style="margin-bottom:10px;font-size:12px;flex-wrap:wrap">
        <span style="color:var(--gold)">${label}</span>
        <span class="muted">正典 ${s.entries != null ? s.entries : "?"}件 / ${Math.round((s.size || 0) / 1024)}KB</span>
        <button class="btn sm" style="margin-left:auto" onclick="vaultRestore(${s.ts})">この世代に復元</button>
      </div>`;
    }).join("");
    document.body.insertAdjacentHTML("beforeend", `
      <div class="modal-bg" id="vaultModal" onclick="if(event.target===this)closeVaultModal()">
        <div class="card modal">
          <div class="row" style="justify-content:space-between;margin-bottom:12px">
            <strong class="serif">スナップショット（自動世代保存）</strong>
            <button class="btn sm" onclick="closeVaultModal()">×</button>
          </div>
          ${corrupted ? `<div class="cfl-warn" style="cursor:default">⚠ 保存データの構造に異常を検知しました。直前のスナップショットからの復元を推奨します。</div>` : ""}
          <p class="muted" style="font-size:11px;line-height:1.8;margin-bottom:14px">
            変更のたびにこの端末の IndexedDB へ自動保存されます（最大${VAULT_MAX}世代）。
            復元すると現在のデータは選択した世代の内容に置き換わります（復元直後にもスナップショットが残ります）。
          </p>
          ${rows || '<p class="muted" style="font-size:12px">スナップショットはまだありません。</p>'}
        </div>
      </div>`);
  });
}
function closeVaultModal() { const m = document.getElementById("vaultModal"); if (m) m.remove(); }

function vaultRestore(ts) {
  vaultList().then((snaps) => {
    const s = snaps.find((x) => x.ts === ts);
    if (!s) { alert("スナップショットが見つかりません。"); return; }
    let p = null;
    try { p = JSON.parse(s.json); } catch (e) { alert("このスナップショットは読み込めませんでした。"); return; }
    if (!(p && ["characters", "story", "ideas", "tasks"].every((k) => Array.isArray(p[k])))) {
      alert("このスナップショットの構造が不正です。別の世代を試してください。");
      return;
    }
    const d = new Date(ts);
    if (!confirm(`${wbLocalDate(d)} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")} の世代に復元しますか？\n現在のデータは置き換えられます。`)) return;
    db = p;
    localStorage.setItem(KEY, JSON.stringify(db));
    save();
    closeVaultModal();
    render();
    if (typeof showToast === "function") showToast("スナップショットから復元しました");
  });
}

/* ---------- 起動時の破損検知 ---------- */
(function checkIntegrity() {
  let raw = null;
  try { raw = localStorage.getItem(KEY); } catch (e) { return; }
  if (!raw) return; // 初回起動（シード状態）は正常
  let ok = false;
  try {
    const p = JSON.parse(raw);
    ok = p && ["characters", "story", "ideas", "tasks"].every((k) => Array.isArray(p[k]));
  } catch (e) { ok = false; }
  if (ok) return;
  // app.js の loadDB は既にシードへフォールバック済み → 復元を提案
  setTimeout(() => openVaultModal(true), 500);
})();

/* ==================================================================
   2. バックアップ（JSONエクスポート + 起動時バナー）
   ================================================================== */
function backupFileName() {
  ensureCanon();
  return `comecloser_backup_${wbLocalDate()}_${db.canon.length}entries.json`;
}

function markBackedUp() {
  const wb = ensureWB();
  wb.backup.lastExportAt = Date.now();
  wb.backup.lastExportDbTs = db._ts || Date.now();
  save();
}

function backupNow() {
  ensureCanon();
  const blob = new Blob([JSON.stringify(db, null, 2)], { type: "application/json;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = backupFileName();
  a.click();
  URL.revokeObjectURL(a.href);
  markBackedUp();
  render(true);
  if (typeof showToast === "function") showToast("バックアップを保存しました: " + backupFileName());
}

function needBackup() {
  const wb = ensureWB();
  if (!wb.backup.firstSeenAt) wb.backup.firstSeenAt = Date.now(); // 次回 save() で永続化
  const changed = (db._ts || 0) > (wb.backup.lastExportDbTs || 0);
  if (!changed && wb.backup.lastExportAt) return false;
  if (!db._ts && !wb.backup.lastExportAt) return false; // まっさらなシード状態
  if (!wb.backup.lastExportAt) {
    /* 初回: 使い始めから7日経つか、データが大きく育つ（100件超）までは声をかけない。
       まだ育てている最中の人を、責める理由はない。 */
    ensureCanon();
    const grown = (db.canon.length + db.intake.length + db.questions.length) >= 100;
    if (!grown && Date.now() - wb.backup.firstSeenAt < 7 * 864e5) return false;
    return true;
  }
  return Date.now() - wb.backup.lastExportAt > 7 * 864e5;
}

function backupSnoozed() {
  try {
    if (Number(localStorage.getItem("cc-backup-snooze-until") || 0) > Date.now()) return true;
    if (localStorage.getItem("cc-backup-snooze") === wbLocalDate()) return true; // 旧キー互換
  } catch (e) { /* noop */ }
  return false;
}

function snoozeBackup(days) {
  try { localStorage.setItem("cc-backup-snooze-until", String(Date.now() + (days || 1) * 864e5)); } catch (e) { /* noop */ }
  render(true);
}

function backupBannerHTML() {
  if (!needBackup() || backupSnoozed()) return "";
  const wb = ensureWB();
  const lastTxt = wb.backup.lastExportAt
    ? `（前回の写しは ${wbLocalDate(new Date(wb.backup.lastExportAt))}）`
    : "";
  return `
    <div class="card" style="padding:12px 16px;margin-bottom:16px;border-color:rgba(201,168,106,.4)">
      <div class="row" style="flex-wrap:wrap;gap:10px">
        <div style="font-size:12px;line-height:1.7">
          <span style="color:var(--gold)" class="serif">灯の写し —</span>
          バックアップの季節です。今の灯を映しに来てください。${lastTxt}
        </div>
        <span style="margin-left:auto"></span>
        <button class="btn sm primary" onclick="backupNow()">今すぐJSONバックアップ</button>
        <button class="btn sm" onclick="snoozeBackup(1)">今日は閉じる</button>
        <button class="btn sm" onclick="snoozeBackup(7)">1週間後にまた声をかけて</button>
      </div>
    </div>`;
}

/* render をラップ: バナーは Dashboard / AI Export のみ。
   他ページはヘッダーの控えめな灯（ドット）で知らせるに留める。 */
(function wrapRenderForVault() {
  const _render = window.render;
  window.render = function (keepScroll) {
    const r = _render(keepScroll);
    const page = parseHash().page;
    const need = needBackup() && !backupSnoozed();
    if (need && (page === "dashboard" || page === "export")) {
      const main = document.querySelector("main");
      if (main) main.insertAdjacentHTML("afterbegin", backupBannerHTML());
    } else if (need) {
      const t = document.querySelector(".mhead .mtitle");
      if (t && !document.getElementById("bkDot")) {
        t.insertAdjacentHTML("beforeend",
          `<a id="bkDot" href="#export" title="バックアップの季節です" aria-label="バックアップの季節です"></a>`);
      }
    }
    return r;
  };
})();

document.head.insertAdjacentHTML("beforeend", `<style>
  #bkDot { width:6px; height:6px; border-radius:50%; display:inline-block; margin-left:7px;
    background:var(--gold); box-shadow:0 0 6px rgba(201,168,106,.85); }
</style>`);

/* AI Export の JSON ダウンロードもバックアップとして記録 */
(function wrapDownloadExport() {
  const _dl = window.downloadExport;
  window.downloadExport = function () {
    const r = _dl();
    if (state.exportKind === "json") markBackedUp();
    return r;
  };
})();

/* AI Export ページ末尾に「データ保全」カードを追加 */
(function wrapPageExport() {
  const _pe = window.pageExport;
  window.pageExport = function () {
    const wb = ensureWB();
    const last = wb.backup.lastExportAt ? wbLocalDate(new Date(wb.backup.lastExportAt)) : "未実施";
    return _pe() + `
      <div class="card" style="padding:18px;margin-top:18px">
        <div class="k serif" style="font-size:12px;color:var(--dim);letter-spacing:.15em;margin-bottom:10px">データ保全</div>
        <div class="muted" style="font-size:12px;line-height:1.8;margin-bottom:12px">
          最終バックアップ: <span style="color:var(--gold)">${esc(last)}</span> ／
          自動スナップショット: この端末に最大${VAULT_MAX}世代（変更のたびに保存）<br>
          ブラウザ都合で localStorage が消えるリスクに備え、7日ごとのJSONバックアップを推奨します。
        </div>
        <div class="row" style="flex-wrap:wrap;gap:10px">
          <button class="btn" onclick="backupNow()">今すぐバックアップ（${esc(backupFileName())}）</button>
          <button class="btn" onclick="openVaultModal(false)">スナップショットから復元…</button>
        </div>
      </div>`;
  };
})();

/* 起動時: 現在の正常データを1世代確保（セッション事故に備える） */
setTimeout(() => {
  try {
    const json = JSON.stringify(db);
    vaultLastJson = json;
    vaultPut(json);
  } catch (e) { /* noop */ }
}, 1500);

render();
