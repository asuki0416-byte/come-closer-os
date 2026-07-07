/* COME CLOSER OS — 蝋燭の洞窟 (cavern.js)  Phase 1
   docs/ (PWA) と standalone/ で共通。habits.js の後に読み込むこと。
   - キャンドルウォール: 正典エントリ1件=蝋燭1本。正式=安定した炎 / 仮=揺れる小さな炎 /
     アイデア=未点火 / 未決=煙 / 没=描画しない（洞窟の外）。蝋燭が増えるほど洞窟が明るくなる。
   - マイルストーン演出: 矛盾解決=従光（解奪完了）/ 正式化=点火 / 節目=啓示。すべて設定でオフ可。
   - v1.0昇格メーター: 高優先度回答率・矛盾解消率・正式化率の加重ゲージ（重みは設定で調整可）。
   演出は軽く（CSSのみ・0.5秒以内・クリックでスキップ）、データは重く（既存の作者決裁主義を変えない）。 */
"use strict";

/* ---------- 設定 ---------- */
function fxAllowed() { return ensureWB().settings.effects !== false; }

function openWbSettings() {
  const s = ensureWB().settings;
  document.body.insertAdjacentHTML("beforeend", `
    <div class="modal-bg" id="wbSettings" onclick="if(event.target===this)closeWbSettings()">
      <div class="card modal" style="max-width:480px">
        <div class="row" style="justify-content:space-between;margin-bottom:14px">
          <strong class="serif">端末設定</strong>
          <button class="btn sm" onclick="closeWbSettings()">×</button>
        </div>
        <label style="display:flex;align-items:center;gap:8px;margin:0 0 10px;letter-spacing:0;font-size:13px;color:var(--ink);cursor:pointer">
          <input type="checkbox" id="wbFx" style="width:auto" ${s.effects !== false ? "checked" : ""}>
          マイルストーン演出（従光・点火・啓示）を有効にする</label>
        <label style="display:flex;align-items:center;gap:8px;margin:0 0 14px;letter-spacing:0;font-size:13px;color:var(--ink);cursor:pointer">
          <input type="checkbox" id="wbCave" style="width:auto" ${s.showCave !== false ? "checked" : ""}>
          蝋燭の洞窟をダッシュボードに表示する</label>
        <div class="k" style="font-size:10px;color:var(--dim);letter-spacing:.15em;margin-bottom:6px">V1.0 メーターの重み（合計は自動で正規化）</div>
        <div class="row" style="gap:10px;flex-wrap:wrap;font-size:11px;color:var(--dim)">
          <label style="margin:0;letter-spacing:0">高優先度回答<input type="number" id="wbWq" min="0" step="5" value="${s.wV1High}" style="max-width:70px"></label>
          <label style="margin:0;letter-spacing:0">矛盾解消<input type="number" id="wbWc" min="0" step="5" value="${s.wV1Cfl}" style="max-width:70px"></label>
          <label style="margin:0;letter-spacing:0">仮→正式化<input type="number" id="wbWt" min="0" step="5" value="${s.wV1Tent}" style="max-width:70px"></label>
        </div>
        <label style="margin:14px 0 4px">集中タイマー（潜行）の分数</label>
        <input type="number" id="wbTimer" min="5" max="120" step="5" value="${s.timerMin}" style="max-width:100px">
        <div class="row" style="margin-top:18px;gap:10px;flex-wrap:wrap">
          <button class="btn primary" onclick="saveWbSettings()">保存</button>
          <span style="margin-left:auto"></span>
          <button class="btn sm" onclick="backupNow()">バックアップ</button>
          <button class="btn sm" onclick="closeWbSettings();openVaultModal(false)">復元…</button>
        </div>
      </div>
    </div>`);
}
function closeWbSettings() { const m = document.getElementById("wbSettings"); if (m) m.remove(); }
function saveWbSettings() {
  const s = ensureWB().settings;
  const v = (id) => document.getElementById(id);
  s.effects = !!v("wbFx").checked;
  s.showCave = !!v("wbCave").checked;
  s.wV1High = Math.max(0, parseFloat(v("wbWq").value) || 0);
  s.wV1Cfl = Math.max(0, parseFloat(v("wbWc").value) || 0);
  s.wV1Tent = Math.max(0, parseFloat(v("wbWt").value) || 0);
  s.timerMin = Math.min(120, Math.max(5, parseInt(v("wbTimer").value) || 25));
  closeWbSettings();
  save(); render();
}

/* ==================================================================
   1. v1.0 昇格メーター
   ================================================================== */
function v1Progress() {
  ensureCanon();
  const s = ensureWB().settings;
  const high = db.questions.filter((q) => q.priority === "高" && q.status !== "スキップ");
  const rQ = high.length ? high.filter((q) => q.status === "回答済み").length / high.length : 1;
  const rC = db.conflicts.length ? db.conflicts.filter((c) => c.status === "解決済み").length / db.conflicts.length : 1;
  const live = db.canon.filter((e) => !e.archived);
  const pool = live.filter((e) => e.status === "正式" || e.status === "仮");
  const rT = pool.length ? live.filter((e) => e.status === "正式").length / pool.length : 0;
  let wq = +s.wV1High || 0, wc = +s.wV1Cfl || 0, wt = +s.wV1Tent || 0;
  if (wq + wc + wt <= 0) { wq = 50; wc = 30; wt = 20; }
  const total = wq + wc + wt;
  const pct = live.length ? Math.round(((rQ * wq + rC * wc + rT * wt) / total) * 100) : 0;
  return { pct, rQ, rC, rT };
}

function v1GaugeHTML() {
  const p = v1Progress();
  const pc = (x) => Math.round(x * 100) + "%";
  return `
    <div style="padding:9px 14px 11px;border-top:1px solid var(--line)">
      <div class="row" style="font-size:11px;margin-bottom:6px">
        <span class="serif" style="letter-spacing:.15em;color:var(--dim)">BIBLE v1.0 までの距離</span>
        <span style="margin-left:auto;color:var(--gold)" class="serif">${p.pct}%</span>
      </div>
      <div class="v1-bar"><div style="width:${Math.min(100, p.pct)}%"></div></div>
      <div class="muted" style="font-size:10px;margin-top:6px">高優先度回答 ${pc(p.rQ)} ・ 矛盾解消 ${pc(p.rC)} ・ 仮→正式 ${pc(p.rT)}</div>
      ${p.pct >= 100 ? `
      <div class="row" style="margin-top:10px;flex-wrap:wrap;gap:8px">
        <span style="font-size:12px;color:var(--gold)" class="serif">v1.0 昇格監査を実行できます</span>
        <button class="btn sm" style="margin-left:auto" onclick="openV1Modal()">監査の準備</button>
      </div>` : ""}
    </div>`;
}

function openV1Modal() {
  document.body.insertAdjacentHTML("beforeend", `
    <div class="modal-bg" id="v1Modal" onclick="if(event.target===this)this.remove()">
      <div class="card modal" style="max-width:480px">
        <h2 class="serif" style="font-size:16px;color:var(--gold);margin-bottom:10px">v1.0 昇格監査</h2>
        <p class="muted" style="font-size:12px;line-height:1.9;margin-bottom:14px">
          高優先度の問い・矛盾・仮設定が整いました。昇格監査（AIアドバイザーによる全文精査）は将来接続予定です。<br>
          いまはこの節目に、BIBLE の書き出しと JSON バックアップを残しておくことを推奨します。
        </p>
        <div class="row" style="flex-wrap:wrap;gap:10px">
          <button class="btn primary" onclick="downloadBible()">BIBLE を書き出す</button>
          <button class="btn" onclick="backupNow()">JSONバックアップ</button>
          <button class="btn" style="margin-left:auto" onclick="document.getElementById('v1Modal').remove()">閉じる</button>
        </div>
      </div>
    </div>`);
}

/* ==================================================================
   2. キャンドルウォール
   ================================================================== */
function candleHeight(id) {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) % 997;
  return 26 + (h % 19);
}

const CAVE_MAX = 140;

function caveBlock() {
  ensureCanon();
  const wb = ensureWB();
  if (wb.settings.showCave === false) {
    /* 洞窟を非表示にしても、潜行と設定への導線は残す */
    return `
    <div class="card" style="margin-bottom:18px;padding:10px 16px">
      <div class="row" style="flex-wrap:wrap;gap:8px">
        <span class="serif" style="font-size:12px;letter-spacing:.2em;color:var(--dim)">蝋燭の洞窟 — 非表示中</span>
        <span style="margin-left:auto"></span>
        <button class="btn sm" onclick="typeof startDive==='function'?startDive():alert('読み込み中です')">潜る</button>
        <button class="btn sm" onclick="openWbSettings()">設定</button>
      </div>
    </div>`;
  }
  const entries = db.canon.filter((e) => !e.archived);
  const outside = db.canon.length - entries.length;
  const cnt = {};
  CSTATUS.forEach((s) => { cnt[s] = entries.filter((e) => e.status === s).length; });
  const lit = cnt["正式"] + cnt["仮"] * 0.5;
  const glow = entries.length ? lit / entries.length : 0;
  const shown = entries.slice(0, CAVE_MAX);

  const candles = shown.map((e) => {
    const flame = e.status === "正式" ? '<span class="flame stable"></span>'
      : e.status === "仮" ? '<span class="flame small"></span>'
      : e.status === "未決" ? '<span class="smoke"></span>'
      : "";
    return `<button class="candle" data-cid="${e.id}" style="height:${candleHeight(e.id)}px"
      title="${esc(e.title)}（${esc(e.status)}）" onclick="go('canon','${e.id}')">${flame}<span class="wick"></span></button>`;
  }).join("");

  /* 未整理の素材（Intake）= まだ形にならない蝋の小片。書き込むと洞窟に現れ、Canon化で蝋燭になる */
  const rawN = db.intake ? db.intake.filter((i) => i.status === "未整理").length : 0;
  const stubs = Array.from({ length: Math.min(rawN, 12) }, () =>
    `<button class="candle stub" style="height:13px" title="未整理の素材（Intake）— Canon化すると蝋燭になる"
      onclick="go('intake')"><span class="wick"></span></button>`).join("");

  const bg = `radial-gradient(ellipse 75% 95% at 50% 105%, rgba(201,168,106,${(0.05 + glow * 0.17).toFixed(3)}), rgba(7,7,12,0) 72%),`
    + `radial-gradient(ellipse 110% 90% at 50% -10%, rgba(27,42,82,.22), transparent), #050409`;

  return `
    <div class="card" style="margin-bottom:12px;overflow:hidden">
      <div class="row" style="padding:12px 14px 0;flex-wrap:wrap;gap:8px">
        <span class="serif" style="font-size:12px;letter-spacing:.2em;color:var(--dim)">蝋燭の洞窟</span>
        <span class="muted" style="font-size:10px">正式${cnt["正式"]} ・ 仮${cnt["仮"]} ・ 未点火${cnt["アイデア"]} ・ 煙${cnt["未決"]}${rawN ? ` ・ 素材${rawN}` : ""}${outside ? ` ／ 洞窟の外 ${outside}` : ""}</span>
        <span style="margin-left:auto"></span>
        <button class="btn sm" onclick="typeof startDive==='function'?startDive():alert('読み込み中です')">潜る</button>
        <button class="btn sm" onclick="openWbSettings()">設定</button>
      </div>
      <div class="cave${fxAllowed() ? "" : " fx-off"}" style="background:${bg}">
        ${candles || `<span class="muted" style="font-size:12px;align-self:center;margin:20px auto;text-align:center">まだ蝋燭がない。
          <button class="chip" onclick="go('interview')">Interview</button> か <button class="chip" onclick="go('intake')">Intake</button> から最初の一本を灯しに行こう。</span>`}
        ${entries.length > CAVE_MAX ? `<span class="muted" style="font-size:10px;align-self:flex-end;flex-shrink:0">…他 ${entries.length - CAVE_MAX} 本</span>` : ""}
        ${stubs}
      </div>
      ${v1GaugeHTML()}
    </div>`;
}

/* ==================================================================
   3. マイルストーン演出（従光 / 点火 / 啓示）
   ================================================================== */
let pendingIgnite = [];

function fxClear() { document.querySelectorAll(".fx-jukou,.fx-rev").forEach((el) => el.remove()); }

function fxJukou() {
  if (!fxAllowed()) return;
  fxClear();
  document.body.insertAdjacentHTML("beforeend",
    `<div class="fx-jukou" onclick="this.remove()"><span class="serif">解奪完了</span></div>`);
  setTimeout(() => { const el = document.querySelector(".fx-jukou"); if (el) el.remove(); }, 1100);
}

function fxRevelation(msg) {
  if (!fxAllowed()) return;
  if (document.querySelector(".fx-rev")) return; // 同時多発は最初の1件のみ
  document.body.insertAdjacentHTML("beforeend",
    `<div class="fx-rev" onclick="this.remove()">
       <div><span class="serif t">啓示</span><span class="m">${esc(msg)}</span></div>
     </div>`);
  setTimeout(() => { const el = document.querySelector(".fx-rev"); if (el) el.remove(); }, 1000);
}

function mStats() {
  ensureCanon();
  const undecided = {};
  db.canon.forEach((e) => {
    if (e.archived) return;
    if (e.status === "未決") undecided[e.category] = (undecided[e.category] || 0) + 1;
    else undecided[e.category] = undecided[e.category] || 0;
  });
  return {
    cflResolved: db.conflicts.filter((c) => c.status === "解決済み").length,
    formalIds: db.canon.filter((e) => !e.archived && e.status === "正式").map((e) => e.id),
    highOpen: db.questions.filter((q) => q.priority === "高" && (q.status === "未回答" || q.status === "後で")).length,
    highTotal: db.questions.filter((q) => q.priority === "高").length,
    undecided,
  };
}

let _msRef = null, _ms = null;

function compareAndFire(prev, cur) {
  if (cur.cflResolved > prev.cflResolved) fxJukou();
  const newFormal = cur.formalIds.filter((id) => !prev.formalIds.includes(id));
  if (newFormal.length) {
    pendingIgnite = pendingIgnite.concat(newFormal);
    const first = findCanon(newFormal[0]);
    if (first && typeof showToast === "function") showToast(`「${first.title}」の蝋燭に火が灯った`);
  }
  if (prev.highOpen > 0 && cur.highOpen === 0 && cur.highTotal > 0) {
    fxRevelation("高優先度の問いは、すべて答えられた。");
  } else {
    for (const cat of Object.keys(cur.undecided)) {
      if ((prev.undecided[cat] || 0) > 0 && cur.undecided[cat] === 0) {
        fxRevelation(`${cat} — 未決の影が消えた。`);
        break;
      }
    }
  }
}

(function wrapSaveForFx() {
  const _save = window.save;
  window.save = function () {
    const prev = (_msRef === db) ? _ms : null; // クラウド同期等でdbが差し替わった直後は比較しない
    const r = _save();
    const cur = mStats();
    if (prev && fxAllowed()) { try { compareAndFire(prev, cur); } catch (e) { /* 演出は本体を妨げない */ } }
    _ms = cur; _msRef = db;
    return r;
  };
})();

/* render後: db差し替え検知 + 点火アニメーション適用 */
(function wrapRenderForCavern() {
  const _render = window.render;
  window.render = function (keepScroll) {
    const r = _render(keepScroll);
    if (_msRef !== db) { _ms = mStats(); _msRef = db; }
    if (pendingIgnite.length && fxAllowed()) {
      pendingIgnite.forEach((id) => {
        const c = document.querySelector(`[data-cid="${id}"] .flame`);
        if (c) c.classList.add("ignite");
      });
    }
    pendingIgnite = [];
    return r;
  };
})();

/* ==================================================================
   登録: ダッシュボード先頭に洞窟を差し込み + スタイル
   ================================================================== */
(function wrapDashboardForCavern() {
  const orig = window.pageDashboard;
  window.pageDashboard = function () { return caveBlock() + orig(); };
})();

document.head.insertAdjacentHTML("beforeend", `<style>
  .cave { display:flex; align-items:flex-end; flex-wrap:wrap; gap:18px 3px;
    padding:26px 14px 10px; min-height:96px; margin-top:10px;
    border-top:1px solid rgba(35,39,66,.6); }
  @media (max-width:900px) {
    /* モバイルは横スクロール帯にして、ヒーローを1画面以内に収める */
    .cave { flex-wrap:nowrap; overflow-x:auto; -webkit-overflow-scrolling:touch;
      gap:0 4px; padding:24px 12px 10px; min-height:88px; }
  }
  .candle { position:relative; width:10px; border:none; padding:0; cursor:pointer; flex-shrink:0;
    background:linear-gradient(180deg, #b9b2a2, #6e695e 80%, #55514a);
    border-radius:3px 3px 2px 2px; align-self:flex-end;
    box-shadow:inset 0 -3px 6px rgba(0,0,0,.4); }
  .candle:hover { filter:brightness(1.25); }
  .candle.stub { width:7px; opacity:.5; margin-left:2px;
    background:linear-gradient(180deg, #7d7668, #4d4940 80%, #3c3933); }
  .wick { position:absolute; top:-4px; left:50%; transform:translateX(-50%);
    width:2px; height:5px; background:#3a3630; border-radius:1px; }
  .flame { position:absolute; top:-14px; left:50%; transform:translateX(-50%); width:8px; height:12px;
    border-radius:50% 50% 50% 50% / 62% 62% 38% 38%;
    background:radial-gradient(circle at 50% 72%, #fff3c4 0%, #ffc46b 45%, #e63946 82%, rgba(230,57,70,0));
    box-shadow:0 0 10px rgba(255,196,107,.55), 0 0 24px rgba(230,57,70,.22);
    animation:flameSway 2.8s ease-in-out infinite; }
  .flame.small { width:6px; height:9px; top:-11px; opacity:.85;
    box-shadow:0 0 7px rgba(255,196,107,.4);
    animation:flameFlick 1.15s ease-in-out infinite; }
  .smoke { position:absolute; top:-15px; left:50%; width:3px; height:12px; border-radius:2px;
    background:linear-gradient(180deg, rgba(143,147,173,0), rgba(143,147,173,.55));
    filter:blur(1.5px); transform-origin:bottom center;
    animation:smokeRise 3.2s ease-out infinite; }
  .flame.ignite { animation:igniteFx .5s ease-out, flameSway 2.8s ease-in-out .5s infinite; }
  @keyframes flameSway { 0%,100%{transform:translateX(-50%) scale(1)} 50%{transform:translateX(-53%) scale(1.05,.96)} }
  @keyframes flameFlick { 0%,100%{transform:translateX(-50%) scale(1);opacity:.9}
    30%{transform:translateX(-45%) scale(.8,1.12);opacity:.65} 62%{transform:translateX(-54%) scale(1.06,.9);opacity:.95} }
  @keyframes smokeRise { 0%{opacity:0;transform:translate(-50%,2px) scaleY(.6)} 40%{opacity:.5}
    100%{opacity:0;transform:translate(-38%,-7px) scaleY(1.2)} }
  @keyframes igniteFx { 0%{transform:translateX(-50%) scale(0);opacity:0}
    60%{transform:translateX(-50%) scale(1.7);opacity:1} 100%{transform:translateX(-50%) scale(1)} }
  .cave.fx-off .flame, .cave.fx-off .smoke { animation:none; }
  @media (prefers-reduced-motion: reduce) { .flame,.smoke{animation:none!important} }
  .v1-bar { height:8px; border-radius:4px; background:rgba(143,147,173,.14); overflow:hidden; }
  .v1-bar > div { height:100%; border-radius:4px;
    background:linear-gradient(90deg, var(--deepblue), var(--gold)); transition:width .4s ease; }
  .fx-jukou { position:fixed; inset:0; z-index:90; display:flex; align-items:center; justify-content:center;
    cursor:pointer; animation:jukouFlash .45s ease-out forwards; }
  .fx-jukou span { font-size:22px; letter-spacing:.5em; text-indent:.5em; color:var(--gold);
    text-shadow:0 0 24px rgba(201,168,106,.8); opacity:0; animation:jukouText .5s ease-out .12s forwards; }
  @keyframes jukouFlash { 0%{background:rgba(255,252,240,0)} 16%{background:rgba(255,252,240,.92)} 100%{background:rgba(255,252,240,0)} }
  @keyframes jukouText { 0%{opacity:0;transform:scale(1.15)} 45%{opacity:1} 100%{opacity:.92;transform:scale(1)} }
  .fx-rev { position:fixed; inset:0; z-index:90; display:flex; align-items:center; justify-content:center;
    cursor:pointer; background:radial-gradient(ellipse 60% 45% at 50% 50%, rgba(201,168,106,.16), rgba(5,4,9,.88));
    animation:revFade .5s ease-out forwards; }
  .fx-rev .t { display:block; font-size:26px; letter-spacing:.6em; text-indent:.6em; color:var(--gold);
    text-align:center; text-shadow:0 0 30px rgba(201,168,106,.9); }
  .fx-rev .m { display:block; margin-top:10px; font-size:12px; color:var(--ink); text-align:center; opacity:.85; }
  @keyframes revFade { 0%{opacity:0} 30%{opacity:1} 100%{opacity:1} }
</style>`);

_ms = mStats(); _msRef = db;
render();
