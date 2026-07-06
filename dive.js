/* COME CLOSER OS — 執筆セッションタイマー「潜行」 (dive.js)  Phase 3
   docs/ (PWA) 用。habits.js / cavern.js の後に読み込むこと。
   - ダッシュボード（蝋燭の洞窟）の「潜る」ボタンから起動
   - 分数は 設定モーダルの「集中タイマー（潜行）の分数」（ensureWB().settings.timerMin、既定25分）
   - 潜行中は全画面の集中レイアウト（装飾なし・FAB非表示・砂時計SVGのみ）
   - 終了時は控えめな通知と「今回書いたこと・決めたことを一行メモ」
   - メモは wb.sessions と活動ログに記録され、ストリーク（habits.js）に加算される
   - 画面を閉じても localStorage で潜行を継続・復帰。中断は記録に残らない（責めない） */
"use strict";

const DIVE_KEY = "cc-dive";
let diveInterval = null;
let diveCtx = null; // { endsAt, min }

/* ---------- 砂時計SVG ---------- */
function diveGlassSVG() {
  return `
  <svg id="dgSvg" width="120" height="170" viewBox="0 0 120 170" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <defs>
      <clipPath id="dgTop"><path d="M28 12 H92 C92 50 66 66 60 80 C54 66 28 50 28 12 Z"/></clipPath>
      <clipPath id="dgBot"><path d="M60 90 C66 104 92 120 92 158 H28 C28 120 54 104 60 90 Z"/></clipPath>
    </defs>
    <rect id="dgSandTop" x="26" y="80" width="68" height="0" fill="#c9a86a" opacity=".9" clip-path="url(#dgTop)"/>
    <rect id="dgSandBot" x="26" y="158" width="68" height="0" fill="#c9a86a" opacity=".9" clip-path="url(#dgBot)"/>
    <line id="dgStream" x1="60" y1="80" x2="60" y2="156" stroke="#c9a86a" stroke-width="1.4" opacity=".7"/>
    <path d="M20 8 h80 M20 162 h80" stroke="#8f93ad" stroke-width="2.5" stroke-linecap="round"/>
    <path d="M28 10 c0 42 26 56 32 72 -6 16 -32 30 -32 78 M92 10 c0 42 -26 56 -32 72 6 16 32 30 32 78"
      fill="none" stroke="#8f93ad" stroke-width="1.6" stroke-linecap="round"/>
  </svg>`;
}

function diveGlassUpdate(frac) {
  /* frac = 残り時間の割合（1→0）。上の砂が減り、下に積もる */
  const top = document.getElementById("dgSandTop");
  const bot = document.getElementById("dgSandBot");
  const stream = document.getElementById("dgStream");
  if (!top || !bot) return;
  const hTop = Math.max(0, 66 * frac);
  const hBot = Math.max(0, 64 * (1 - frac));
  top.setAttribute("y", (80 - hTop).toFixed(1));
  top.setAttribute("height", hTop.toFixed(1));
  bot.setAttribute("y", (158 - hBot).toFixed(1));
  bot.setAttribute("height", hBot.toFixed(1));
  if (stream) stream.style.opacity = frac > 0 && frac < 1 ? ".7" : "0";
}

/* ---------- 起動 / 復帰 ---------- */
function startDive(resume) {
  if (document.getElementById("ccDive")) return;
  const wb = ensureWB();
  const min = (resume && resume.min) || wb.settings.timerMin || 25;
  const endsAt = (resume && resume.endsAt) || Date.now() + min * 60000;
  diveCtx = { endsAt, min };
  try { localStorage.setItem(DIVE_KEY, JSON.stringify(diveCtx)); } catch (e) { /* noop */ }

  document.body.classList.add("diving");
  document.body.insertAdjacentHTML("beforeend", `
    <div id="ccDive">
      <div class="dive-inner">
        <div class="serif dive-head">SHINKO-SEIKAI TERMINAL — 潜行中</div>
        ${diveGlassSVG()}
        <div id="diveTime" class="serif dive-time">--:--</div>
        <div class="muted dive-note">砂が落ちきるまで、書くことだけに。<br>画面を閉じても潜行は続きます。</div>
        <button class="btn sm dive-quit" onclick="abortDive()">中断して浮上する</button>
      </div>
    </div>`);
  if (!fxAllowed()) {
    const st = document.getElementById("dgStream");
    if (st) st.setAttribute("stroke-dasharray", "none");
  }
  diveTick();
  clearInterval(diveInterval);
  diveInterval = setInterval(diveTick, 500);
}

function diveTick() {
  if (!diveCtx) return;
  const remain = diveCtx.endsAt - Date.now();
  if (remain <= 0) { finishDive(); return; }
  const total = diveCtx.min * 60000;
  diveGlassUpdate(Math.max(0, Math.min(1, remain / total)));
  const s = Math.ceil(remain / 1000);
  const el = document.getElementById("diveTime");
  if (el) el.textContent = String(Math.floor(s / 60)).padStart(2, "0") + ":" + String(s % 60).padStart(2, "0");
}

/* ---------- 終了（完走） ---------- */
function finishDive() {
  clearInterval(diveInterval);
  diveInterval = null;
  try { localStorage.removeItem(DIVE_KEY); } catch (e) { /* noop */ }
  const min = diveCtx ? diveCtx.min : (ensureWB().settings.timerMin || 25);
  diveCtx = null;
  if (navigator.vibrate) { try { navigator.vibrate(60); } catch (e) { /* noop */ } }
  const box = document.querySelector("#ccDive .dive-inner");
  if (!box) { closeDiveOverlay(); return; }
  diveGlassUpdate(0);
  box.innerHTML = `
    <div class="serif dive-head" style="color:var(--gold)">浮上 — ${min}分の潜行を終えた</div>
    <div class="muted dive-note" style="margin-top:4px">今回書いたこと・決めたことを一行だけ。<br>記すことで、灯は継がれる。</div>
    <input id="diveMemo" placeholder="例: 亜弥の初登場シーンの結末を決めた"
      style="max-width:340px;margin-top:14px" onkeydown="if(event.key==='Enter')saveDiveMemo(${min},true)">
    <div class="row" style="margin-top:14px;gap:10px;justify-content:center">
      <button class="btn primary" onclick="saveDiveMemo(${min},true)">記録して浮上</button>
      <button class="btn" onclick="saveDiveMemo(${min},false)">メモなしで浮上</button>
    </div>`;
  const inp = document.getElementById("diveMemo");
  if (inp) inp.focus();
}

function saveDiveMemo(min, withNote) {
  const el = document.getElementById("diveMemo");
  const note = withNote ? ((el && el.value) || "").trim() : "";
  const wb = ensureWB();
  wb.sessions.push({ ts: nowISO(), min, note: note || null });
  if (wb.sessions.length > 200) wb.sessions = wb.sessions.slice(-200);
  closeDiveOverlay();
  /* logActivity = 活動ログ + ストリーク加算（habits.js ラッパー経由）+ save */
  logActivity(note ? `潜行${min}分: ${note.slice(0, 60)}` : `潜行${min}分`);
  if (typeof showToast === "function") showToast(note ? "潜行を記録した。灯は継がれた。" : "浮上。おつかれさま。");
  render(true);
}

/* ---------- 中断（記録なし・責めない） ---------- */
function abortDive() {
  if (!confirm("潜行を中断しますか？（この回は記録に残りません）")) return;
  clearInterval(diveInterval);
  diveInterval = null;
  diveCtx = null;
  try { localStorage.removeItem(DIVE_KEY); } catch (e) { /* noop */ }
  closeDiveOverlay();
}

function closeDiveOverlay() {
  const m = document.getElementById("ccDive");
  if (m) m.remove();
  document.body.classList.remove("diving");
}

/* ---------- スタイル ---------- */
document.head.insertAdjacentHTML("beforeend", `<style>
  #ccDive { position:fixed; inset:0; z-index:80; display:flex; align-items:center; justify-content:center;
    background:radial-gradient(ellipse 80% 60% at 50% 40%, rgba(27,42,82,.25), transparent), #050409;
    animation:diveIn .4s ease-out; }
  @keyframes diveIn { from{opacity:0} to{opacity:1} }
  .dive-inner { text-align:center; padding:24px; max-width:420px; width:100%; }
  .dive-head { font-size:11px; letter-spacing:.35em; color:var(--dim); margin-bottom:26px; }
  .dive-time { font-size:40px; letter-spacing:.15em; color:var(--ink); margin-top:18px;
    font-variant-numeric:tabular-nums; }
  .dive-note { font-size:11px; line-height:2; margin-top:14px; }
  .dive-quit { margin-top:30px; opacity:.65; }
  .dive-quit:hover { opacity:1; }
  #dgStream { stroke-dasharray:3 4; animation:dgFall 1.2s linear infinite; }
  @keyframes dgFall { to { stroke-dashoffset:-14; } }
  @media (prefers-reduced-motion: reduce) { #dgStream{animation:none!important} #ccDive{animation:none!important} }
</style>`);

/* ---------- リロード復帰（潜行は途切れない） ---------- */
(function resumeDive() {
  try {
    const s = JSON.parse(localStorage.getItem(DIVE_KEY) || "null");
    if (s && s.endsAt && s.endsAt > Date.now()) startDive(s);
    else if (s) localStorage.removeItem(DIVE_KEY); // 閉じている間に終わっていた回は静かに流す
  } catch (e) { /* noop */ }
})();
