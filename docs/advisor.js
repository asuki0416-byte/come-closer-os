/* COME CLOSER OS — AIアドバイザー / モデルセレクター (advisor.js)
   docs/ (PWA) と standalone/ で共通。canon.js の後に読み込むこと。
   設計原則:
   - 作者決裁主義: アドバイザーは助言のみ。正典DB・質問・矛盾を勝手に変更しない。
   - モデルIDと料金をコードに固定しない: レジストリ(編集可) + /v1/models 自動検出で追従。
   - APIキー未設定でも既存機能はすべて動作する。
   確認済み公式仕様 (2026-07-06, platform.claude.com):
   - GET /v1/models: x-api-key + anthropic-version ヘッダ、limit最大1000。料金はレスポンスに含まれない。
   - 料金: fable-5 $10/$50, opus-4-8 $5/$25, sonnet-5 $3/$15, haiku-4-5 $1/$5 (MTok) */
"use strict";

const PRICING_URL = "https://platform.claude.com/docs/en/about-claude/pricing";
const TIERS = ["top", "standard", "fast"];
const TIER_JP = { top: "top（最高性能）", standard: "standard（標準）", fast: "fast（軽量）" };

/* デフォルトレジストリ（公式ドキュメント 2026-07-06 時点。料金・ラインナップは設定画面から編集可能） */
function defaultRegistry() {
  return [
    { id: "claude-fable-5", tier: "top", inputPricePerMTok: 10, outputPricePerMTok: 50, preferredUntil: "", enabled: true, unavailable: false },
    { id: "claude-opus-4-8", tier: "top", inputPricePerMTok: 5, outputPricePerMTok: 25, preferredUntil: "", enabled: true, unavailable: false },
    { id: "claude-sonnet-5", tier: "standard", inputPricePerMTok: 3, outputPricePerMTok: 15, preferredUntil: "", enabled: true, unavailable: false },
    { id: "claude-sonnet-4-6", tier: "standard", inputPricePerMTok: 3, outputPricePerMTok: 15, preferredUntil: "", enabled: true, unavailable: false },
    { id: "claude-haiku-4-5", tier: "fast", inputPricePerMTok: 1, outputPricePerMTok: 5, preferredUntil: "", enabled: true, unavailable: false },
  ];
}

function ensureAI() {
  ensureCanon();
  if (!db.ai) {
    db.ai = {
      registry: defaultRegistry(),
      settings: { adviceHours: 6, adviceOps: 10, budgetUSD: 5, opsCount: 0, lastAdviceAt: null },
      usage: [], advice: [], activity: [],
      modelsCache: null, ignoredModels: [],
    };
  }
  const ai = db.ai;
  ai.registry = ai.registry || [];
  ai.settings = Object.assign({ adviceHours: 6, adviceOps: 10, budgetUSD: 5, opsCount: 0, lastAdviceAt: null }, ai.settings || {});
  ai.usage = ai.usage || [];
  ai.advice = ai.advice || [];
  ai.activity = ai.activity || [];
  ai.ignoredModels = ai.ignoredModels || [];
  return ai;
}

Object.assign(state, { advisorBusy: false });

/* ---------- トースト通知 ---------- */
function showToast(msg) {
  let el = document.getElementById("ccToast");
  if (!el) {
    document.body.insertAdjacentHTML("beforeend", '<div id="ccToast"></div>');
    el = document.getElementById("ccToast");
  }
  el.textContent = msg;
  el.className = "show";
  clearTimeout(el._t);
  el._t = setTimeout(() => { el.className = ""; }, 5000);
}

/* ==================================================================
   モデルセレクター
   ================================================================== */

/** レジストリID と APIモデルID の照合（日付サフィックスの有無を許容） */
function modelIdMatch(regId, apiId) {
  return regId === apiId || apiId.indexOf(regId + "-") === 0 || regId.indexOf(apiId + "-") === 0;
}

function apiEntryFor(regId) {
  const ai = ensureAI();
  const list = (ai.modelsCache && ai.modelsCache.models) || [];
  return list.find((m) => modelIdMatch(regId, m.id)) || null;
}

/** 起動時 + 24時間ごとに /v1/models を取得してキャッシュ */
async function fetchModelList(force) {
  const key = localStorage.getItem(AI_KEY_STORAGE);
  if (!key) return false;
  const ai = ensureAI();
  const fresh = ai.modelsCache && (Date.now() - new Date(ai.modelsCache.fetchedAt).getTime()) < 24 * 3600e3;
  if (fresh && !force) return true;
  try {
    const res = await fetch("https://api.anthropic.com/v1/models?limit=1000", {
      headers: {
        "x-api-key": key,
        "anthropic-version": "2023-06-01",
        "anthropic-dangerous-direct-browser-access": "true",
      },
    });
    if (!res.ok) throw new Error("HTTP " + res.status);
    const data = await res.json();
    ai.modelsCache = {
      fetchedAt: nowISO(),
      models: (data.data || []).map((m) => ({ id: m.id, display_name: m.display_name, created_at: m.created_at })),
    };
    // 一覧に復帰したモデルの利用不可フラグを解除
    ai.registry.forEach((r) => { if (r.unavailable && apiEntryFor(r.id)) r.unavailable = false; });
    save();
    return true;
  } catch (e) {
    console.warn("モデル一覧の取得に失敗:", e.message);
    return false;
  }
}

/** レジストリ未登録の新モデル（通知バッジ用） */
function detectedNewModels() {
  const ai = ensureAI();
  if (!ai.modelsCache) return [];
  return ai.modelsCache.models.filter((m) =>
    !ai.registry.some((r) => modelIdMatch(r.id, m.id)) && !ai.ignoredModels.includes(m.id));
}

/** モデルが現在選択可能か（enabled / 一覧照合 / preferredUntil） */
function modelUsable(r) {
  const ai = ensureAI();
  if (!r.enabled || r.unavailable) return false;
  if (r.preferredUntil && new Date().toISOString().slice(0, 10) > r.preferredUntil) return false;
  if (ai.modelsCache && !apiEntryFor(r.id)) return false; // 一覧取得済みで存在しない → 提供終了とみなす
  return true;
}

/** 当月のAPIコスト累計（usage × レジストリ料金）*/
function monthCost() {
  const ai = ensureAI();
  const ym = new Date().toISOString().slice(0, 7);
  let total = 0, calls = 0;
  const byModel = {};
  ai.usage.forEach((u) => {
    if ((u.ts || "").slice(0, 7) !== ym) return;
    const r = ai.registry.find((x) => modelIdMatch(x.id, u.model));
    const cost = r ? (u.input / 1e6) * r.inputPricePerMTok + (u.output / 1e6) * r.outputPricePerMTok : 0;
    total += cost; calls++;
    byModel[u.model] = byModel[u.model] || { cost: 0, calls: 0, input: 0, output: 0 };
    byModel[u.model].cost += cost; byModel[u.model].calls++;
    byModel[u.model].input += u.input; byModel[u.model].output += u.output;
  });
  return { total, calls, byModel };
}

const tierDown = (t) => t === "top" ? "standard" : "fast";

/** 選択ポリシー: タスク層 → 予算ガード → 同tier内最安 → フォールバックチェーン */
function selectModel(taskTier) {
  const ai = ensureAI();
  let tier = taskTier === "heavy" ? "top" : "standard";
  const reasons = [taskTier === "heavy" ? "深い分析 → top tier" : "定型処理 → standard tier"];

  const budget = Number(ai.settings.budgetUSD) || 0;
  let blocked = false, ratio = 0;
  if (budget > 0) {
    ratio = monthCost().total / budget;
    if (ratio >= 1) { blocked = true; reasons.push(`予算100%到達（$${budget}）→ 自動実行停止`); }
    else if (ratio >= 0.8) { const d = tierDown(tier); if (d !== tier) { tier = d; reasons.push(`予算80%超 → ${tier} tierへダウングレード`); } }
    if (!blocked) reasons.push(`予算残 ${Math.max(0, 100 - Math.round(ratio * 100))}%`);
  }

  const cand = (t) => ai.registry
    .filter((r) => r.tier === t && modelUsable(r))
    .sort((a, b) => {
      const pa = a.inputPricePerMTok + a.outputPricePerMTok;
      const pb = b.inputPricePerMTok + b.outputPricePerMTok;
      if (pa !== pb) return pa - pb; // 最安優先
      const ca = (apiEntryFor(a.id) || {}).created_at || "";
      const cb = (apiEntryFor(b.id) || {}).created_at || "";
      return cb.localeCompare(ca); // 同額なら新しい方
    });

  // フォールバックチェーン: 対象tier → 下位tier → 上位も含めた残り全部
  const seen = new Set();
  const chain = [];
  const startIdx = TIERS.indexOf(tier);
  for (let i = startIdx; i < TIERS.length; i++) cand(TIERS[i]).forEach((r) => { if (!seen.has(r.id)) { seen.add(r.id); chain.push(r); } });
  TIERS.forEach((t) => cand(t).forEach((r) => { if (!seen.has(r.id)) { seen.add(r.id); chain.push(r); } }));

  if (chain.length) {
    const m = chain[0];
    reasons.push(`${m.tier} tier内で最安（$${m.inputPricePerMTok}+$${m.outputPricePerMTok}/MTok）`);
  } else {
    reasons.push("選択可能なモデルがありません（レジストリを確認）");
  }
  return { chain, tier, blocked, ratio, reason: reasons.join(" / ") };
}

/** Messages API 呼び出し（モデル選択・予算ガード・フォールバック・usage記録込み） */
async function callClaude(opts) {
  // opts: {system, user, schema, taskTier, purpose, maxTokens, force}
  const key = localStorage.getItem(AI_KEY_STORAGE);
  if (!key) throw new Error("APIキーが未設定です（Interview ページの API設定 から登録）");
  const ai = ensureAI();
  const sel = selectModel(opts.taskTier || "light");
  if (sel.blocked && !opts.force) { const e = new Error("BUDGET_BLOCKED"); e.budget = true; throw e; }
  if (!sel.chain.length) throw new Error("利用可能なモデルがありません。AI管理ページのレジストリを確認してください。");

  let lastErr = null;
  for (let i = 0; i < sel.chain.length; i++) {
    const reg = sel.chain[i];
    try {
      const body = {
        model: reg.id,
        max_tokens: opts.maxTokens || 2048,
        system: opts.system,
        messages: [{ role: "user", content: opts.user }],
      };
      if (opts.schema) body.output_config = { format: { type: "json_schema", schema: opts.schema } };
      const res = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-api-key": key,
          "anthropic-version": "2023-06-01",
          "anthropic-dangerous-direct-browser-access": "true",
        },
        body: JSON.stringify(body),
      });
      if (res.status === 404) { // モデル不存在・提供終了 → 利用不可フラグ + 次点で再試行
        reg.unavailable = true;
        lastErr = new Error(`${reg.id} は利用できません`);
        continue;
      }
      if (!res.ok) {
        const t = await res.text();
        // エラーボディがモデル起因なら同様にフォールバック
        if (/model/.test(t) && /not_found|invalid/.test(t) && res.status === 400) {
          reg.unavailable = true;
          lastErr = new Error(`${reg.id} は利用できません`);
          continue;
        }
        throw new Error(`HTTP ${res.status}: ${t.slice(0, 200)}`);
      }
      const data = await res.json();
      if (data.stop_reason === "refusal") throw new Error("リクエストが拒否されました");
      const u = data.usage || {};
      ai.usage.push({ ts: nowISO(), model: reg.id, input: u.input_tokens || 0, output: u.output_tokens || 0, purpose: opts.purpose || "" });
      if (ai.usage.length > 1000) ai.usage = ai.usage.slice(-1000);
      if (i > 0) {
        const failed = sel.chain.slice(0, i).map((x) => x.id).join("、");
        showToast(`${failed} が使えなかったため ${reg.id} を使用しました`);
      }
      save();
      return { data, model: reg.id, selection: sel, fellBack: i > 0 };
    } catch (e) {
      if (e.message && e.message.includes("は利用できません")) { lastErr = e; continue; }
      // ネットワーク断（TypeError）はモデル起因ではないので即時中断
      save(); // 利用不可フラグを反映
      throw e;
    }
  }
  save();
  throw lastErr || new Error("すべてのモデルで失敗しました");
}

/** canon.js の質問生成が使うフック（選択モデルID / usage記録） */
function selectedModelId(taskTier) {
  try { const s = selectModel(taskTier || "light"); return s.chain.length && !s.blocked ? s.chain[0].id : null; }
  catch (e) { return null; }
}
function recordUsage(model, input, output, purpose) {
  const ai = ensureAI();
  ai.usage.push({ ts: nowISO(), model, input: input || 0, output: output || 0, purpose: purpose || "" });
  if (ai.usage.length > 1000) ai.usage = ai.usage.slice(-1000);
}

/* ==================================================================
   AIアドバイザー
   ================================================================== */

/** コンパクトなプロジェクト状態サマリ（正典全文は送らない。目安1,000〜2,000トークン） */
function buildProjectSummary() {
  ensureCanon();
  const cut = (s, n) => (s || "").length > n ? s.slice(0, n) + "…" : (s || "");

  const openQ = db.questions.filter((q) => q.status === "未回答");
  const qByPrio = { 高: 0, 中: 0, 低: 0 };
  openQ.forEach((q) => { qByPrio[q.priority || "中"] = (qByPrio[q.priority || "中"] || 0) + 1; });
  const topQuestions = sortByPrio(openQ).slice(0, 10).map((q) => ({ id: q.id, p: q.priority, t: cut(q.text, 60) }));
  const skipped = db.questions.filter((q) => q.status === "スキップ").slice(0, 5).map((q) => q.id);

  const openC = db.conflicts.filter((c) => c.status === "未解決");
  const conflicts = openC.slice(0, 10).map((c) => ({ id: c.id, t: cut(c.title, 40) }));

  const matrix = {};
  db.canon.forEach((e) => {
    if (e.archived) return;
    matrix[e.category] = matrix[e.category] || {};
    matrix[e.category][e.status] = (matrix[e.category][e.status] || 0) + 1;
  });
  const staleLimit = Date.now() - 14 * 24 * 3600e3;
  const staleTent = db.canon
    .filter((e) => !e.archived && e.status === "仮" && new Date(e.updatedAt || 0).getTime() < staleLimit)
    .slice(0, 10).map((e) => ({ id: e.id, t: cut(e.title, 40) }));

  const content = db.canon
    .filter((e) => e.category === "07_CONTENT" && !e.archived)
    .slice(0, 15).map((e) => ({ t: cut(e.title, 40), s: e.status }));

  const ai = ensureAI();
  const activity = ai.activity.slice(0, 10).map((a) => a.t);

  const summary = {
    date: new Date().toISOString().slice(0, 10),
    questions: { unanswered_by_priority: qByPrio, answered: db.questions.filter((q) => q.status === "回答済み").length, recently_skipped_ids: skipped, top_unanswered: topQuestions },
    conflicts: { open: openC.length, list: conflicts },
    canon: { count_matrix: matrix, stale_tentative_over14d: staleTent, intake_unsorted: db.intake.filter((i) => i.status === "未整理").length },
    writing_07_content: content,
    recent_activity: activity,
  };
  let json = JSON.stringify(summary);
  if (json.length > 8000) { // 切り詰め（約2,000トークン相当を上限に）
    summary.questions.top_unanswered = summary.questions.top_unanswered.slice(0, 5);
    summary.canon.stale_tentative_over14d = summary.canon.stale_tentative_over14d.slice(0, 5);
    summary.conflicts.list = summary.conflicts.list.slice(0, 5);
    summary.writing_07_content = summary.writing_07_content.slice(0, 8);
    json = JSON.stringify(summary);
  }
  return json;
}

const ADVISOR_SYSTEM = [
  "あなたはIP開発スタジオの制作進行マネージャーです。",
  "長編創作IP『COME CLOSER』のプロジェクト状態サマリ（JSON）を読み、作者が次にやるべきことを最大3件、優先度の高い順に提案してください。",
  "厳守事項:",
  "- 各提案に理由を1〜2文で付けること。",
  "- 新しい設定・アイデア・物語の中身は提案しないこと（それは作者の領分）。進行管理上のアクションのみ。",
  "- linkTo には該当する遷移先を必ず1つ指定: question:<ID> / conflict:<ID> / entry:<ID> / view:interview / view:intake / view:canon / view:conflicts のいずれか。",
  "- サマリに含まれるIDのみ参照すること。該当がなければ view:xxx を使う。",
].join("\n");

const ADVISOR_SCHEMA = {
  type: "object", additionalProperties: false, required: ["advice"],
  properties: {
    advice: {
      type: "array",
      items: {
        type: "object", additionalProperties: false,
        required: ["action", "reason", "linkTo"],
        properties: {
          action: { type: "string" },
          reason: { type: "string" },
          linkTo: { type: "string" },
        },
      },
    },
  },
};

async function runAdvisor(trigger, force) {
  const ai = ensureAI();
  if (state.advisorBusy) return;
  state.advisorBusy = true;
  render(true);
  try {
    const summary = buildProjectSummary();
    const r = await callClaude({
      system: ADVISOR_SYSTEM,
      user: "# プロジェクト状態サマリ\n" + summary + "\n\n次にやるべきことを最大3件、優先度順に提案してください。",
      schema: ADVISOR_SCHEMA,
      taskTier: "light",
      purpose: "advisor",
      maxTokens: 1500,
      force,
    });
    const textBlock = (r.data.content || []).find((b) => b.type === "text");
    const parsed = JSON.parse(textBlock.text);
    ai.advice.unshift({
      id: newId("adv"), ts: nowISO(), model: r.model, trigger: trigger || "手動",
      items: (parsed.advice || []).slice(0, 3), read: false, dismissed: false,
    });
    if (ai.advice.length > 50) ai.advice = ai.advice.slice(0, 50);
    ai.settings.lastAdviceAt = nowISO();
    ai.settings.opsCount = 0;
    save();
  } catch (e) {
    if (e.budget) showToast("月間予算に達しているため自動実行を停止中です（AI管理ページで手動実行可）");
    else showToast("アドバイザー実行に失敗: " + e.message);
  }
  state.advisorBusy = false;
  render(true);
}

function advisorAsk() {
  const sel = selectModel("light");
  if (sel.blocked) {
    if (!confirm(`当月のAPIコストが予算に達しています。それでも実行しますか？`)) return;
    runAdvisor("手動（予算超過承認）", true);
    return;
  }
  runAdvisor("手動");
}

function adviceNav(linkTo) {
  const [kind, id] = String(linkTo || "").split(":");
  if (kind === "question") { state.iCat = "すべて"; go("interview"); }
  else if (kind === "conflict") go("conflicts", id);
  else if (kind === "entry") go("canon", id);
  else if (kind === "view" && id) go(id);
  else go("dashboard");
}

function markAdvice(adviceId, field) {
  const ai = ensureAI();
  const a = ai.advice.find((x) => x.id === adviceId);
  if (!a) return;
  a[field] = true;
  save(); render(true);
}

/* ---------- 活動ログ（イベント駆動トリガー用） ---------- */
function logActivity(type) {
  const ai = ensureAI();
  ai.activity.unshift({ t: type, ts: nowISO() });
  if (ai.activity.length > 50) ai.activity = ai.activity.slice(0, 50);
  ai.settings.opsCount = (ai.settings.opsCount || 0) + 1;
  save();
  const key = localStorage.getItem(AI_KEY_STORAGE);
  if (key && ai.settings.opsCount >= (ai.settings.adviceOps || 10) && !state.advisorBusy) {
    runAdvisor(`操作累積（${ai.settings.opsCount}回）`);
  }
}

/* 既存機能をラップして操作を記録（元の挙動は変更しない） */
(function instrument() {
  let lastFormTitle = "";
  const _openForm = window.openForm;
  window.openForm = function (title, fields, obj, onSave) { lastFormTitle = title; return _openForm(title, fields, obj, onSave); };
  const _submitForm = window.submitForm;
  window.submitForm = function () { const r = _submitForm(); logActivity(lastFormTitle || "編集"); return r; };

  const wrap = (name, label) => {
    const orig = window[name];
    if (typeof orig !== "function") return;
    window[name] = function (...args) { const r = orig.apply(this, args); logActivity(label); return r; };
  };
  wrap("canonStatusChange", "ステータス変更");
  wrap("adoptEntry", "矛盾裁定（採用）");
  wrap("restoreVersion", "履歴復元");
  wrap("setQuestionStatus", "質問操作");
  wrap("saveIntake", "自由記述保存");
  wrap("appendToEntry", "既存エントリへ追記");
  wrap("finishIntake", "整理完了");
  wrap("fileConflict", "矛盾起票");
})();

/* ==================================================================
   表示: ダッシュボード上部ブロック + AI管理ページ
   ================================================================== */

function fmtUSD(v) { return "$" + (Math.round(v * 10000) / 10000).toFixed(4).replace(/0+$/, "").replace(/\.$/, ""); }

/* ---------- 手動アドバイザー（ルールベース。APIキー不要のフォールバック） ---------- */
function manualAdvisorState() {
  ensureCanon();
  const itk = db.intake.filter((i) => i.status === "未整理").length;
  const qh = db.questions.filter((q) => q.status === "未回答" && q.priority === "高").length;
  const cfl = db.conflicts.filter((c) => c.status === "未解決").length;
  const und = db.canon.filter((e) => !e.archived && e.status === "未決").length;
  const cands = [
    { n: itk, act: `未整理が${itk}件溜まっています。3つだけ Canon 化しませんか？`, link: "intake", label: "Intake へ" },
    { n: qh, act: `高優先度の問いが${qh}件、答えを待っています。今日の一問からどうぞ。`, link: "interview", label: "Interview へ" },
    { n: cfl, act: `未解決の矛盾が${cfl}件。ひとつ裁定すれば、洞窟が少し静かになります。`, link: "conflicts", label: "Conflicts へ" },
    { n: und, act: `未決のエントリが${und}件。ひとつ決めれば、煙がひとつ炎になります。`, link: "canon", label: "Canon へ" },
  ].filter((c) => c.n > 0).sort((a, b) => b.n - a.n);

  let milestone = "";
  if (typeof v1Progress === "function") {
    try {
      const p = v1Progress();
      const tent = db.canon.filter((e) => !e.archived && e.status === "仮").length;
      if (p.pct >= 100) milestone = "v1.0 昇格監査を実行できます（Dashboard の洞窟から）。";
      else if (tent > 0) milestone = `仮エントリが${tent}件。正式化を進めれば v1.0 監査に近づきます（現在 ${p.pct}%）。`;
      else if (p.pct > 0) milestone = `BIBLE v1.0 まで ${p.pct}%。`;
    } catch (e) { /* noop */ }
  }
  return { cands, milestone };
}

function manualAdviceItems(max) {
  const { cands, milestone } = manualAdvisorState();
  return {
    items: cands.slice(0, max || 3).map((c) =>
      `<div style="font-size:12px;line-height:1.8">${esc(c.act)} <a class="plain" href="#${c.link}" style="color:#93b4f5">${esc(c.label)} →</a></div>`),
    milestone,
  };
}

function advisorDashboardBlock() {
  const ai = ensureAI();
  const key = localStorage.getItem(AI_KEY_STORAGE);
  const latest = ai.advice.find((a) => !a.dismissed);
  const cost = monthCost();
  const budget = Number(ai.settings.budgetUSD) || 0;
  const sel = key ? selectModel("light") : null;

  /* APIキー未設定時: ルールベースの手動アドバイザー（静かに、1件だけ提案） */
  if (!key) {
    const { items, milestone } = manualAdviceItems(1);
    return `
    <div class="card" style="padding:10px 14px;margin-bottom:12px">
      <div class="row" style="gap:8px;flex-wrap:wrap">
        <span class="k serif" style="font-size:11px;color:var(--dim);letter-spacing:.15em">次の一手</span>
        <a class="plain" href="#ai" style="margin-left:auto;font-size:10px;color:var(--dim)">AI管理 →</a>
      </div>
      ${items.length ? `<div style="margin-top:6px">${items.join("")}</div>`
        : `<div class="muted" style="font-size:11px;margin-top:6px">未整理も未決も矛盾もありません。静かな夜です。</div>`}
      ${milestone ? `<div class="muted" style="font-size:10px;margin-top:4px">${esc(milestone)}</div>` : ""}
    </div>`;
  }

  let card = "";
  if (state.advisorBusy) {
    card = `<p class="muted" style="font-size:12px">アドバイスを生成中…</p>`;
  } else if (latest) {
    card = `
      <div class="muted" style="font-size:10px;margin-bottom:8px">${esc((latest.ts || "").slice(0, 16).replace("T", " "))} / ${esc(latest.model)} / ${esc(latest.trigger)}</div>
      ${latest.items.map((it, i) => `
        <div class="adv-item" onclick="adviceNav('${esc(it.linkTo)}')">
          <div style="font-weight:600;font-size:13px">${i + 1}. ${esc(it.action)}</div>
          <div class="muted" style="font-size:11px;margin-top:2px;line-height:1.7">${esc(it.reason)} <span style="color:#93b4f5">→ ${esc(it.linkTo)}</span></div>
        </div>`).join("")}
      <div class="row" style="margin-top:10px;gap:8px;flex-wrap:wrap">
        ${!latest.read ? `<button class="btn sm" onclick="markAdvice('${latest.id}','read')">既読にする</button>` : ""}
        <button class="btn sm" onclick="markAdvice('${latest.id}','dismissed')">非表示</button>
        <button class="btn sm" onclick="advisorAsk()">再度アドバイスを求める</button>
      </div>`;
  } else {
    card = `<button class="btn primary" onclick="advisorAsk()">アドバイスを求める</button>`;
  }

  /* キー設定済み: 折り畳みカード（未読アドバイスがある時だけ開いた状態で出す） */
  const open = state.advisorBusy || (latest && !latest.read);
  return `
    <details class="card acc"${open ? " open" : ""}>
      <summary>AI アドバイザー — 次にやるべきこと${latest && !latest.read ? '<span class="acc-n">未読</span>' : ""}</summary>
      <div class="acc-body">
        ${card}
        <div class="muted" style="font-size:10px;margin-top:12px;border-top:1px solid var(--line);padding-top:8px">
          使用モデル: <span style="color:var(--gold)">${sel.chain.length ? esc(sel.chain[0].id) : "—"}</span>（${esc(sel.reason)}）
          ／ 当月コスト: ${fmtUSD(cost.total)}${budget ? ` / 予算 $${budget}` : ""} ・ ${cost.calls}回
          <a class="plain" href="#ai" style="color:#93b4f5">／ AI管理 →</a>
        </div>
      </div>
    </details>`;
}

/* ---------- AI管理ページ ---------- */

function pageAI() {
  const ai = ensureAI();
  const key = localStorage.getItem(AI_KEY_STORAGE);
  const cost = monthCost();
  const budget = Number(ai.settings.budgetUSD) || 0;
  const news = detectedNewModels();
  const selL = key ? selectModel("light") : null;
  const selH = key ? selectModel("heavy") : null;

  const availBadge = (r) => {
    if (!r.enabled) return '<span class="badge">無効</span>';
    if (r.unavailable) return '<span class="badge b-没">利用不可</span>';
    if (ai.modelsCache && !apiEntryFor(r.id)) return '<span class="badge b-没">一覧に無し</span>';
    if (r.preferredUntil && new Date().toISOString().slice(0, 10) > r.preferredUntil) return '<span class="badge b-後で">期限切れ</span>';
    if (!ai.modelsCache) return '<span class="badge">未確認</span>';
    return '<span class="badge b-回答済み">利用可</span>';
  };

  const maxCost = Math.max(0.000001, ...Object.values(cost.byModel).map((x) => x.cost));

  return `
    <div class="phead"><div><h1 class="serif">AI Ops</h1>
      <div class="sub">AIアドバイザーとモデルセレクターの管理</div></div>
      <button class="btn primary" onclick="advisorAsk()">アドバイスを求める</button></div>

    ${!key ? (() => {
      const { items, milestone } = manualAdviceItems(3);
      return `
      <div class="card" style="padding:18px;margin-bottom:18px">
        <div class="k serif" style="font-size:12px;color:var(--dim);letter-spacing:.15em;margin-bottom:10px">手動アドバイザー（ルールベース）</div>
        ${items.length ? items.join("") : '<p class="muted" style="font-size:12px">未整理・未決・未解決はありません。静かな夜です。</p>'}
        ${milestone ? `<div class="muted" style="font-size:11px;margin-top:8px">${esc(milestone)}</div>` : ""}
        <p class="muted" style="font-size:11px;line-height:1.8;margin-top:12px;border-top:1px solid var(--line);padding-top:10px">
          APIキーが未設定のため、ルールベースの提案を表示しています。Interview ページの「API設定」で登録すると
          AI アドバイザーとモデル自動検出が有効になります（キーがなくても全機能が使えます）。</p>
      </div>`;
    })() : ""}

    ${key ? `
    <div class="card" style="padding:18px;margin-bottom:18px">
      <div class="k serif" style="font-size:12px;color:var(--dim);letter-spacing:.15em;margin-bottom:10px">現在の選択モデル</div>
      <div style="font-size:12px;line-height:2">
        定型処理: <span style="color:var(--gold)">${selL.chain.length ? esc(selL.chain[0].id) : "なし"}</span><br>
        <span class="muted" style="font-size:11px">└ ${esc(selL.reason)}</span><br>
        深い分析: <span style="color:var(--gold)">${selH.chain.length ? esc(selH.chain[0].id) : "なし"}</span><br>
        <span class="muted" style="font-size:11px">└ ${esc(selH.reason)}</span>
      </div>
    </div>` : ""}

    <div class="card" style="padding:18px;margin-bottom:18px">
      <div class="k serif" style="font-size:12px;color:var(--dim);letter-spacing:.15em;margin-bottom:10px">当月のコスト</div>
      <div style="font-size:13px;margin-bottom:8px">${fmtUSD(cost.total)}${budget ? ` / 予算 $${budget}（${Math.round((cost.total / budget) * 100)}%）` : "（予算未設定）"} ・ ${cost.calls}回の呼び出し</div>
      ${budget ? `<div class="cost-bar"><div style="width:${Math.min(100, (cost.total / budget) * 100)}%;background:${cost.total / budget >= 0.8 ? "var(--ember)" : "var(--deepblue)"}"></div></div>` : ""}
      ${Object.keys(cost.byModel).length ? Object.entries(cost.byModel).map(([m, v]) => `
        <div style="font-size:11px;margin-top:8px">
          <div class="row"><span>${esc(m)}</span><span class="muted" style="margin-left:auto">${fmtUSD(v.cost)} ・ ${v.calls}回 ・ in ${v.input.toLocaleString()} / out ${v.output.toLocaleString()} tok</span></div>
          <div class="cost-bar sm"><div style="width:${(v.cost / maxCost) * 100}%;background:var(--gold)"></div></div>
        </div>`).join("") : '<p class="muted" style="font-size:11px">まだ呼び出しがありません。</p>'}
    </div>

    ${news.length ? `
    <div class="card" style="padding:18px;margin-bottom:18px;border-color:rgba(201,168,106,.5)">
      <div class="k serif" style="font-size:12px;color:var(--gold);letter-spacing:.15em;margin-bottom:10px">新モデル検出 <span class="badge b-仮">${news.length}</span></div>
      ${news.map((m) => `
        <div class="row" style="font-size:12px;margin-bottom:8px;flex-wrap:wrap">
          <span>${esc(m.display_name || m.id)}</span><code class="muted" style="font-size:10px">${esc(m.id)}</code>
          <span style="margin-left:auto"></span>
          <button class="btn sm" onclick="addDetectedModel('${esc(m.id)}')">レジストリに追加</button>
          <button class="btn sm" onclick="ignoreDetectedModel('${esc(m.id)}')">無視</button>
        </div>`).join("")}
    </div>` : ""}

    <div class="card" style="padding:18px;margin-bottom:18px">
      <div class="row" style="margin-bottom:6px">
        <span class="k serif" style="font-size:12px;color:var(--dim);letter-spacing:.15em">モデルレジストリ</span>
        <span style="margin-left:auto"></span>
        <button class="btn sm" onclick="refreshModels()">モデル一覧を再取得</button>
        <button class="btn sm" onclick="addRegistryRow()">＋手動追加</button>
      </div>
      <p class="muted" style="font-size:10px;line-height:1.8;margin-bottom:12px">
        料金はAPIから取得できないため、<a href="${PRICING_URL}" target="_blank" rel="noopener" style="color:#93b4f5">公式の料金ページ</a>を確認して手動更新してください。
        一覧取得: ${ai.modelsCache ? esc(ai.modelsCache.fetchedAt.slice(0, 16).replace("T", " ")) + `（${ai.modelsCache.models.length}モデル）` : "未取得"}
      </p>
      <div style="overflow-x:auto">
      <table class="reg-table">
        <tr><th>有効</th><th>モデルID</th><th>tier</th><th>in $/MTok</th><th>out $/MTok</th><th>preferredUntil</th><th>状態</th><th></th></tr>
        ${ai.registry.map((r, i) => `
        <tr>
          <td><input type="checkbox" style="width:auto" ${r.enabled ? "checked" : ""} onchange="updateReg(${i},'enabled',this.checked)"></td>
          <td><code style="font-size:11px">${esc(r.id)}</code></td>
          <td><select onchange="updateReg(${i},'tier',this.value)">${TIERS.map((t) => `<option ${r.tier === t ? "selected" : ""}>${t}</option>`).join("")}</select></td>
          <td><input type="number" step="0.01" min="0" value="${r.inputPricePerMTok}" onchange="updateReg(${i},'inputPricePerMTok',parseFloat(this.value)||0)"></td>
          <td><input type="number" step="0.01" min="0" value="${r.outputPricePerMTok}" onchange="updateReg(${i},'outputPricePerMTok',parseFloat(this.value)||0)"></td>
          <td><input type="date" value="${esc(r.preferredUntil || "")}" onchange="updateReg(${i},'preferredUntil',this.value)"></td>
          <td>${availBadge(r)}${r.unavailable ? ` <button class="btn sm" onclick="updateReg(${i},'unavailable',false)">解除</button>` : ""}</td>
          <td><button class="btn sm danger" onclick="removeReg(${i})">削除</button></td>
        </tr>`).join("")}
      </table>
      </div>
    </div>

    <div class="card" style="padding:18px;margin-bottom:18px">
      <div class="k serif" style="font-size:12px;color:var(--dim);letter-spacing:.15em;margin-bottom:12px">アドバイザー設定</div>
      <div class="row" style="flex-wrap:wrap;gap:14px;font-size:12px">
        <label style="margin:0;letter-spacing:0">起動時トリガー（前回から）<input type="number" min="0" step="1" value="${ai.settings.adviceHours}" style="max-width:80px" onchange="updateAISetting('adviceHours',parseInt(this.value)||0)"> 時間</label>
        <label style="margin:0;letter-spacing:0">操作累積トリガー<input type="number" min="0" step="1" value="${ai.settings.adviceOps}" style="max-width:80px" onchange="updateAISetting('adviceOps',parseInt(this.value)||0)"> 回</label>
        <label style="margin:0;letter-spacing:0">月間予算（USD）<input type="number" min="0" step="0.5" value="${ai.settings.budgetUSD}" style="max-width:90px" onchange="updateAISetting('budgetUSD',parseFloat(this.value)||0)"></label>
      </div>
      <p class="muted" style="font-size:10px;margin-top:10px;line-height:1.8">
        予算の80%到達で1段階安いtierへ自動ダウングレード、100%で自動実行を停止します（手動実行は警告付きで可能）。
        現在の操作カウント: ${ai.settings.opsCount || 0} / ${ai.settings.adviceOps} ・ 前回助言: ${ai.settings.lastAdviceAt ? esc(ai.settings.lastAdviceAt.slice(0, 16).replace("T", " ")) : "なし"}
      </p>
    </div>

    ${ai.advice.length ? `
    <details class="card" style="padding:18px;margin-bottom:18px" open>
      <summary class="k serif" style="font-size:12px;color:var(--dim);letter-spacing:.15em;cursor:pointer">アドバイス履歴（${ai.advice.length}件）</summary>
      <div style="margin-top:12px">
        ${ai.advice.map((a) => `
          <div style="border-left:2px solid var(--line);padding-left:10px;margin-bottom:14px">
            <div class="muted" style="font-size:10px">${esc((a.ts || "").slice(0, 16).replace("T", " "))} / ${esc(a.model)} / ${esc(a.trigger)}${a.dismissed ? " / 非表示" : a.read ? " / 既読" : ""}</div>
            ${a.items.map((it) => `<div style="font-size:12px;margin-top:4px;cursor:pointer" onclick="adviceNav('${esc(it.linkTo)}')">・${esc(it.action)} <span class="muted" style="font-size:10px">（${esc(it.reason)}）</span></div>`).join("")}
          </div>`).join("")}
      </div>
    </details>` : ""}`;
}

function updateReg(idx, field, value) {
  const ai = ensureAI();
  if (!ai.registry[idx]) return;
  ai.registry[idx][field] = value;
  save(); render(true);
}

function removeReg(idx) {
  const ai = ensureAI();
  const r = ai.registry[idx];
  if (!r) return;
  if (!confirm(`レジストリから「${r.id}」を削除しますか？`)) { render(true); return; }
  ai.registry.splice(idx, 1);
  save(); render(true);
}

function addRegistryRow() {
  const id = (prompt("モデルID（例: claude-sonnet-5）", "") || "").trim();
  if (!id) return;
  addModelToRegistry(id);
}

function addDetectedModel(id) { addModelToRegistry(id); }

function addModelToRegistry(id) {
  const ai = ensureAI();
  if (ai.registry.some((r) => modelIdMatch(r.id, id))) { showToast("既にレジストリにあります"); return; }
  const item = { id, tier: "standard", inputPricePerMTok: 0, outputPricePerMTok: 0, preferredUntil: "", enabled: false, unavailable: false };
  openForm("モデルをレジストリに追加（料金は公式ページで確認）", [
    { key: "id", label: "モデルID", type: "text" },
    { key: "tier", label: "tier", type: "select", options: TIERS },
    { key: "inputPricePerMTok", label: "入力価格（USD / MTok）", type: "text" },
    { key: "outputPricePerMTok", label: "出力価格（USD / MTok）", type: "text" },
    { key: "preferredUntil", label: "preferredUntil（任意 YYYY-MM-DD）", type: "date" },
  ], item, (v) => {
    v.inputPricePerMTok = parseFloat(v.inputPricePerMTok) || 0;
    v.outputPricePerMTok = parseFloat(v.outputPricePerMTok) || 0;
    v.enabled = true;
    ai.registry.push(v);
    ai.ignoredModels = ai.ignoredModels.filter((x) => x !== id);
  });
}

function ignoreDetectedModel(id) {
  const ai = ensureAI();
  if (!ai.ignoredModels.includes(id)) ai.ignoredModels.push(id);
  save(); render(true);
}

function updateAISetting(field, value) {
  const ai = ensureAI();
  ai.settings[field] = value;
  save(); render(true);
}

async function refreshModels() {
  showToast("モデル一覧を取得中…");
  const ok = await fetchModelList(true);
  showToast(ok ? "モデル一覧を更新しました" : "取得に失敗しました（APIキーを確認）");
  render(true);
}

/* ==================================================================
   登録
   ================================================================== */

PAGES.push({ hash: "ai", label: "AI Ops", jp: "AI管理" });
EXT_PAGES.ai = pageAI;

/* ダッシュボード上部にアドバイスカードを差し込む（既存描画は変更しない） */
(function wrapDashboard() {
  const orig = window.pageDashboard;
  window.pageDashboard = function () { return advisorDashboardBlock() + orig(); };
})();

document.head.insertAdjacentHTML("beforeend", `<style>
  #ccToast { position:fixed; left:50%; bottom:110px; transform:translateX(-50%) translateY(20px);
    background:rgba(13,15,26,.97); border:1px solid var(--gold); color:var(--ink);
    padding:10px 18px; border-radius:10px; font-size:12px; z-index:99; opacity:0;
    transition:all .3s; pointer-events:none; max-width:90vw; }
  #ccToast.show { opacity:1; transform:translateX(-50%) translateY(0); }
  .adv-item { padding:8px 10px; border:1px solid var(--line); border-radius:8px; margin-bottom:8px; cursor:pointer; }
  .adv-item:hover { border-color:var(--deepblue); }
  .cost-bar { height:6px; background:rgba(143,147,173,.15); border-radius:3px; overflow:hidden; margin-top:4px; }
  .cost-bar > div { height:100%; border-radius:3px; }
  .cost-bar.sm { height:4px; }
  .reg-table { width:100%; border-collapse:collapse; font-size:11px; min-width:640px; }
  .reg-table th { text-align:left; color:var(--dim); font-weight:400; font-size:10px; letter-spacing:.1em; padding:4px 6px; border-bottom:1px solid var(--line); }
  .reg-table td { padding:4px 6px; border-bottom:1px solid rgba(35,39,66,.5); }
  .reg-table input[type="number"], .reg-table input[type="date"] { padding:3px 6px; font-size:11px; max-width:90px; }
  .reg-table select { padding:3px 6px; font-size:11px; }
</style>`);

ensureAI();
render();

/* 起動時: モデル一覧の自動取得（24h キャッシュ）+ 前回助言から閾値経過していればアドバイザー実行 */
setTimeout(async () => {
  const key = localStorage.getItem(AI_KEY_STORAGE);
  if (!key) return;
  await fetchModelList(false);
  const ai = ensureAI();
  const hours = Number(ai.settings.adviceHours) || 0;
  if (hours > 0) {
    const last = ai.settings.lastAdviceAt ? new Date(ai.settings.lastAdviceAt).getTime() : 0;
    if (Date.now() - last >= hours * 3600e3 && !state.advisorBusy) runAdvisor("起動時");
  }
  render(true);
}, 2500);
