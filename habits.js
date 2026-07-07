/* COME CLOSER OS — 習慣化の仕掛け (habits.js)  Phase 2
   docs/ (PWA) と standalone/ で共通。vault.js の後に読み込むこと。
   - 今日の一問: Dashboard hero のインラインカードとして1日1問（答える/別の質問/今日はスキップ）。
     答えた/スキップした日は静かに折り畳まれる。モーダルは廃止（全ページを覆う不具合の根絶）。
   - ストリーク: 創作操作（回答・編集・自由記述・矛盾裁定など）をした日を砂時計と共に表示。
     途切れても責めない。最長記録とカレンダー（火のドット）付き。
   - クイックキャプチャ: 全画面共通の（＋）→ 書いて保存で未整理ボックスへ。3タップ以内。 */
"use strict";

/* ==================================================================
   1. ストリーク（連続日数）
   ================================================================== */
function currentStreak() {
  const wb = ensureWB();
  let n = 0;
  const t = new Date();
  if (!wb.days[wbLocalDate(t)]) t.setDate(t.getDate() - 1); // 今日まだ無活動なら昨日から数える
  while (wb.days[wbLocalDate(t)]) { n++; t.setDate(t.getDate() - 1); }
  return n;
}

let _streakFlash = false; // その日最初の創作操作でストリーク帯を一瞬明るくする（0.2s）
function recordCreativeDay() {
  const wb = ensureWB();
  const d = wbLocalDate();
  const first = !wb.days[d];
  wb.days[d] = (wb.days[d] || 0) + 1;
  if (first) _streakFlash = true;
  const cur = currentStreak();
  if (cur > wb.bestStreak) wb.bestStreak = cur;
}

/* logActivity（advisor.js）をラップ: すべての創作操作がストリークに乗る */
(function wrapLogActivity() {
  const _log = window.logActivity;
  window.logActivity = function (type) {
    try { recordCreativeDay(); } catch (e) { /* noop */ }
    return _log(type);
  };
})();

const HOURGLASS_SVG = `<svg width="14" height="18" viewBox="0 0 14 18" fill="none" xmlns="http://www.w3.org/2000/svg" style="flex-shrink:0">
  <path d="M2 1h10M2 17h10M3 1c0 4 3 6 4 8-1 2-4 4-4 8M11 1c0 4-3 6-4 8 1 2 4 4 4 8" stroke="#c9a86a" stroke-width="1.2" stroke-linecap="round"/>
  <path d="M5.2 14.6h3.6L7 11.8l-1.8 2.8z" fill="#c9a86a" opacity=".85"/></svg>`;

function streakCalendarHTML() {
  const wb = ensureWB();
  const now = new Date();
  const y = now.getFullYear(), m = now.getMonth();
  const first = new Date(y, m, 1);
  const daysInMonth = new Date(y, m + 1, 0).getDate();
  const today = wbLocalDate(now);
  let cells = "";
  for (let i = 0; i < first.getDay(); i++) cells += `<span class="cal-cell"></span>`;
  for (let d = 1; d <= daysInMonth; d++) {
    const key = wbLocalDate(new Date(y, m, d));
    const active = !!wb.days[key];
    cells += `<span class="cal-cell${key === today ? " today" : ""}" title="${key}${active ? "（活動あり）" : ""}">
      <i>${d}</i>${active ? '<b class="cal-fire"></b>' : ""}</span>`;
  }
  return `<div class="cal-grid">
    ${["日", "月", "火", "水", "木", "金", "土"].map((w) => `<span class="cal-head">${w}</span>`).join("")}
    ${cells}
  </div>`;
}

function todayDiveMin() {
  const wb = ensureWB();
  const today = wbLocalDate();
  return (wb.sessions || [])
    .filter((s) => s && s.ts && wbLocalDate(new Date(s.ts)) === today)
    .reduce((n, s) => n + (Number(s.min) || 0), 0);
}

function streakBlock() {
  const wb = ensureWB();
  const cur = currentStreak();
  const todayActive = !!wb.days[wbLocalDate()];
  const dived = todayDiveMin();
  const line = cur > 0
    ? (todayActive ? `今日も灯した。<span style="color:var(--gold)">連続 ${cur} 日</span>`
                   : `<span style="color:var(--gold)">連続 ${cur} 日</span> — 今日はまだ灯していない`)
    : `灯は絶えても、蝋は残っている。また潜ればいい。`;
  return `
    <div class="card streak-card" style="padding:10px 14px;margin-bottom:12px">
      <div class="row" style="flex-wrap:wrap;gap:10px">
        ${HOURGLASS_SVG}
        <span style="font-size:12px">${line}</span>
        ${dived ? `<span class="badge b-回答済み" title="本日の潜行時間">本日の潜行 ${dived}分</span>` : ""}
        <span class="muted" style="margin-left:auto;font-size:10px">最長 ${Math.max(wb.bestStreak, cur)} 日</span>
      </div>
      <details style="margin-top:6px">
        <summary class="muted" style="font-size:10px;cursor:pointer">今月の灯（カレンダー）</summary>
        <div style="margin-top:10px">${streakCalendarHTML()}</div>
      </details>
    </div>`;
}

/* ---------- 今日の一問（ヒーローカード。1日1問を固定表示） ---------- */
function dailyPickStable() {
  ensureCanon();
  const today = wbLocalDate();
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem("cc-daily-pick") || "null"); } catch (e) { /* noop */ }
  if (saved && saved.d === today) {
    const q = db.questions.find((x) => x.id === saved.id && x.status === "未回答");
    if (q) return q;
  }
  const q = pickDailyQ();
  if (q) { try { localStorage.setItem("cc-daily-pick", JSON.stringify({ d: today, id: q.id })); } catch (e) { /* noop */ } }
  return q;
}

function dailyAnsweredToday() {
  try {
    const saved = JSON.parse(localStorage.getItem("cc-daily-pick") || "null");
    if (!saved || saved.d !== wbLocalDate()) return false;
    return db.questions.some((q) => q.id === saved.id && q.status === "回答済み");
  } catch (e) { return false; }
}
function dailySkippedToday() {
  try { return localStorage.getItem("cc-daily-skip") === wbLocalDate(); } catch (e) { return false; }
}
function dailySkipToday() {
  try { localStorage.setItem("cc-daily-skip", wbLocalDate()); } catch (e) { /* noop */ }
  render(true);
}
function dailyUnskip() {
  try { localStorage.removeItem("cc-daily-skip"); } catch (e) { /* noop */ }
  render(true);
}

/* 今日の一問 — モーダルではなく Dashboard hero のインラインカード。
   答えた/スキップした日は静かに折り畳まれる。 */
function dailyHeroBlock() {
  ensureCanon();
  if (dailyAnsweredToday()) {
    return `
    <div class="card" style="padding:8px 14px;margin-bottom:12px">
      <div class="row" style="gap:8px;flex-wrap:wrap">
        <span class="serif" style="font-size:10px;letter-spacing:.25em;color:var(--gold)">今日の一問</span>
        <span class="muted" style="font-size:11px">今日の問いには答えた。灯は継がれている。</span>
      </div>
    </div>`;
  }
  if (dailySkippedToday()) {
    return `
    <div class="card" style="padding:8px 14px;margin-bottom:12px">
      <div class="row" style="gap:8px;flex-wrap:wrap">
        <span class="serif" style="font-size:10px;letter-spacing:.25em;color:var(--dim)">今日の一問</span>
        <span class="muted" style="font-size:11px">今日は静かに。また明日。</span>
        <button class="btn sm" style="margin-left:auto" onclick="dailyUnskip()">やっぱり答える</button>
      </div>
    </div>`;
  }
  const q = dailyPickStable();
  if (!q) return "";
  return `
    <div class="card" style="padding:12px 14px;margin-bottom:12px">
      <div class="row" style="gap:8px;flex-wrap:wrap;margin-bottom:6px">
        <span class="serif" style="font-size:10px;letter-spacing:.25em;color:var(--gold)">今日の一問</span>
        ${catBadge(q.category)} ${badge(q.priority || "中")}
      </div>
      <div class="serif" style="font-size:14px;line-height:1.7">${esc(q.text)}</div>
      ${q.context ? `<p class="muted" style="font-size:11px;line-height:1.8;margin-top:6px">${esc(q.context)}</p>` : ""}
      <div class="row" style="margin-top:10px;gap:10px;flex-wrap:wrap">
        <button class="btn sm primary" onclick="dailyAnswer('${q.id}')">答える</button>
        <button class="btn sm" onclick="dailyAnother('${q.id}')">別の質問</button>
        <button class="btn sm" style="margin-left:auto" onclick="dailySkipToday()">今日はスキップ</button>
      </div>
    </div>`;
}

/* ==================================================================
   2. 今日の一問（1日1回・優先度加重ランダム）
   ================================================================== */
Object.assign(state, { dailyQid: null });

function pickDailyQ(excludeId) {
  ensureCanon();
  const pool = db.questions.filter((q) => q.status === "未回答" && q.id !== excludeId);
  if (!pool.length) return null;
  const w = (q) => q.priority === "高" ? 4 : q.priority === "低" ? 1 : 2;
  let r = Math.random() * pool.reduce((s, q) => s + w(q), 0);
  for (const q of pool) { r -= w(q); if (r <= 0) return q; }
  return pool[pool.length - 1];
}

/* 旧: 全画面モーダル（showDailyModal / maybeShowDaily）は廃止。
   モーダルはページ遷移後も居座り、他の全要素を覆っていた。
   今日の一問は dailyHeroBlock（インラインカード）が唯一の出口。 */
function dailyClose() { const m = document.getElementById("ccDaily"); if (m) m.remove(); } // 後方互換（旧モーダルの残骸掃除）
function dailyAnother(curId) {
  const q = pickDailyQ(curId);
  if (!q) { if (typeof showToast === "function") showToast("他に未回答の質問がありません"); return; }
  try { localStorage.setItem("cc-daily-pick", JSON.stringify({ d: wbLocalDate(), id: q.id })); } catch (e) { /* noop */ }
  render(true);
}
function dailyAnswer(qid) {
  state.dailyQid = qid;
  state.iCat = "すべて";
  dailyClose();
  go("interview");
  render();
}

/* interviewPool をラップ: 「答える」で選んだ質問を先頭に */
(function wrapInterviewPool() {
  const _pool = window.interviewPool;
  window.interviewPool = function () {
    const p = _pool();
    if (state.dailyQid) {
      const i = p.findIndex((q) => q.id === state.dailyQid);
      if (i > 0) { const [q] = p.splice(i, 1); p.unshift(q); }
      if (i === -1) state.dailyQid = null; // 回答済みになったら解除
    }
    return p;
  };
})();

/* ==================================================================
   3. クイックキャプチャ（＋ → 書く → 保存 = 3タップ）
   ================================================================== */
function openQuick() {
  if (document.getElementById("ccQuick")) return;
  let draft = "";
  try { draft = localStorage.getItem("cc-draft-quick") || ""; } catch (e) { /* noop */ }
  document.body.insertAdjacentHTML("beforeend", `
    <div class="modal-bg" id="ccQuick" onclick="if(event.target===this)closeQuick()">
      <div class="card modal" style="max-width:480px">
        <div class="row" style="justify-content:space-between;margin-bottom:10px">
          <strong class="serif" style="font-size:14px">クイックキャプチャ</strong>
          <button class="btn sm" onclick="closeQuick()">×</button>
        </div>
        <textarea id="quickText" class="big" placeholder="思いついたことをそのまま。整理はあとで（未整理ボックスへ入ります）。音声入力もどうぞ。"
          oninput="try{localStorage.setItem('cc-draft-quick',this.value)}catch(e){}">${esc(draft)}</textarea>
        <div class="row" style="margin-top:12px;gap:10px">
          <button class="btn primary" onclick="saveQuick()">未整理ボックスへ保存</button>
          <button class="btn" onclick="closeQuick()">閉じる</button>
        </div>
      </div>
    </div>`);
  const ta = document.getElementById("quickText");
  if (ta) ta.focus();
}

function closeQuick() { const m = document.getElementById("ccQuick"); if (m) m.remove(); }

function saveQuick() {
  const el = document.getElementById("quickText");
  const t = ((el && el.value) || "").trim();
  if (!t) { alert("内容を入力してください。"); return; }
  ensureCanon();
  db.intake.unshift({ id: newId("itk"), text: t, status: "未整理", entryIds: [], createdAt: nowISO(), origin: "quick" });
  try { localStorage.removeItem("cc-draft-quick"); } catch (e) { /* noop */ }
  closeQuick();
  logActivity("クイックキャプチャ"); // save + ストリーク記録
  const n = db.intake.filter((i) => i.status === "未整理").length;
  if (typeof showToast === "function") showToast(`未整理ボックスに保存しました（${n}件）`);
  render(true);
}

function updateFabBadge() {
  const b = document.getElementById("ccFabBadge");
  if (!b) return;
  ensureCanon();
  const n = db.intake.filter((i) => i.status === "未整理").length;
  b.textContent = n > 0 ? String(n) : "";
  b.style.display = n > 0 ? "flex" : "none";
}

/* FAB は #app の外に生成。冪等 + render のたびに存在確認（何があっても復活する） */
function installFab() {
  if (document.getElementById("ccFab")) return;
  document.body.insertAdjacentHTML("beforeend",
    `<button id="ccFab" data-fab onclick="openQuick()" aria-label="クイックキャプチャ">＋<span id="ccFabBadge"></span></button>`);
}
installFab();

/* ==================================================================
   登録: ダッシュボードへストリーク差し込み・render後処理・スタイル
   ================================================================== */
(function wrapDashboardForHabits() {
  const orig = window.pageDashboard;
  window.pageDashboard = function () { return streakBlock() + dailyHeroBlock() + orig(); };
})();

(function wrapRenderForHabits() {
  const _render = window.render;
  window.render = function (keepScroll) {
    const r = _render(keepScroll);
    installFab();      // 消えていたら復活させる
    updateFabBadge();
    if (_streakFlash) {
      _streakFlash = false;
      const fxOk = (typeof fxAllowed !== "function") || fxAllowed();
      const el = document.querySelector(".streak-card");
      if (fxOk && el) {
        el.classList.add("glow");
        setTimeout(() => { const e2 = document.querySelector(".streak-card"); if (e2) e2.classList.remove("glow"); }, 300);
      }
    }
    return r;
  };
})();

document.head.insertAdjacentHTML("beforeend", `<style>
  #ccFab { position:fixed; right:18px; bottom:24px; width:52px; height:52px; border-radius:50%;
    background:linear-gradient(180deg, var(--blood), #7d0c16); color:#fff; font-size:26px; line-height:1;
    border:1px solid rgba(230,57,70,.6); z-index:45; cursor:pointer;
    box-shadow:0 4px 18px rgba(193,18,31,.35); font-family:inherit; }
  #ccFab:active { transform:scale(.94); }
  #ccFabBadge { position:absolute; top:-4px; right:-4px; min-width:18px; height:18px; border-radius:9px;
    background:var(--gold); color:#07070c; font-size:10px; font-weight:700; display:none;
    align-items:center; justify-content:center; padding:0 4px; }
  body.diving #ccFab { display:none; }
  @media (max-width:900px) { #ccFab { bottom:calc(20px + env(safe-area-inset-bottom)); right:14px; } }
  .streak-card { transition:box-shadow .2s ease, border-color .2s ease; }
  .streak-card.glow { border-color:rgba(201,168,106,.65);
    box-shadow:0 0 16px rgba(201,168,106,.3), inset 0 1px 0 rgba(201,168,106,.2); }
  @media (prefers-reduced-motion: reduce) { .streak-card { transition:none; } }
  .cal-grid { display:grid; grid-template-columns:repeat(7,1fr); gap:4px; max-width:340px; }
  .cal-head { font-size:9px; color:var(--dim); text-align:center; letter-spacing:.1em; }
  .cal-cell { position:relative; height:30px; border-radius:6px; background:rgba(19,22,41,.5);
    display:flex; align-items:flex-start; justify-content:flex-start; padding:3px 0 0 4px; }
  .cal-cell:empty { background:none; }
  .cal-cell i { font-style:normal; font-size:9px; color:var(--dim); }
  .cal-cell.today { outline:1px solid var(--deepblue); }
  .cal-fire { position:absolute; bottom:4px; left:50%; transform:translateX(-50%);
    width:6px; height:8px; border-radius:50% 50% 45% 45%;
    background:radial-gradient(circle at 50% 70%, #ffd9a0, var(--gold) 55%, rgba(201,168,106,0) 75%);
    box-shadow:0 0 6px rgba(201,168,106,.8); }
  .modal-wrap { max-width:640px; margin:0 auto; }
</style>`);

render();
