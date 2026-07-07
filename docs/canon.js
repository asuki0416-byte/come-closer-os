/* COME CLOSER OS — 正典データベース / AIインタビュー拡張 (canon.js)
   docs/ (PWA) と standalone/ で共通。app.js の後に読み込むこと。
   設計原則:
   1. 作者決裁主義 — AIや自動処理は正典を確定しない。確定は必ず作者のボタン操作。
   2. ステータス5段階 — 正式 / 仮 / アイデア / 未決 / 没（没は削除せずアーカイブ）。
   3. トレーサビリティ — 全エントリに出典・作成日時・更新履歴を保持。
   4. 矛盾は解消するまで消えない — 裁定されるまでバッジ表示され続ける。 */
"use strict";

/* ---------- 定数 ---------- */
const CATS = [
  "00_PROJECT", "01_WORLD", "02_CHARACTERS", "03_STORY", "04_RULES",
  "05_MARKETING", "06_DESIGN", "07_CONTENT", "08_PRODUCTION", "09_ARCHIVE",
];
const CSTATUS = ["正式", "仮", "アイデア", "未決", "没"];
const QSTATUS = ["未回答", "回答済み", "スキップ", "後で"];
const PRIO = ["高", "中", "低"];
const AI_KEY_STORAGE = "cc-anthropic-key";

Object.assign(state, {
  iCat: "すべて",
  cCat: "すべて", cStatus: "すべて", cQ: "", showArchived: false,
  aiProposals: null, aiBusy: false,
});

/* ---------- マイグレーション（保存は行わない。最初の変更操作時に保存される） ---------- */
function ensureCanon() {
  db.canon = db.canon || [];
  db.questions = db.questions || [];
  db.conflicts = db.conflicts || [];
  db.intake = db.intake || [];
  migrateRelated();
}

/* relatedIds v2: [{ id, label }] — 旧形式（文字列配列）は読み込み時に変換（label: null） */
function migrateRelated() {
  db.canon.forEach((e) => {
    if (!Array.isArray(e.relatedIds)) { e.relatedIds = []; return; }
    e.relatedIds = e.relatedIds.map((r) => {
      if (typeof r === "string") return { id: r, label: null };
      if (r && r.id) return { id: r.id, label: r.label || null };
      return null;
    }).filter(Boolean);
  });
}

/* ---------- 共通ヘルパ ---------- */
function nowISO() { return new Date().toISOString(); }
function findCanon(id) { return db.canon.find((e) => e.id === id); }

/** relatedIds の1要素からID（新旧両形式に耐性） */
function relId(r) { return typeof r === "string" ? r : (r && r.id) || null; }
/** エントリの関連先IDの配列 */
function relIds(e) { return (e.relatedIds || []).map(relId).filter(Boolean); }
/** e → otherId の関係ラベル（なければ null） */
function relLabelOf(e, otherId) {
  const r = (e.relatedIds || []).find((x) => relId(x) === otherId);
  return (r && typeof r === "object" && r.label) || null;
}

/** 変更前の状態を履歴に積む（body/status を変更する直前に必ず呼ぶ） */
function canonSnapshot(e, reason) {
  e.history = e.history || [];
  e.history.unshift({ ts: nowISO(), body: e.body, status: e.status, reason: reason || "" });
}

function unresolvedConflictsOf(entryId) {
  return db.conflicts.filter((c) => c.status === "未解決" && c.entryIds.includes(entryId));
}

function srcLabel(e) {
  const refs = e.sourceRefs || [];
  if (!refs.length) return "手動入力";
  return refs.map((r) =>
    r.type === "question" ? `質問「${r.label || r.id}」への回答`
    : r.type === "intake" ? "自由記述より"
    : (r.label || "手動入力")).join(" / ");
}

const cbadge = (s) => `<span class="badge b-${esc(s)}">${esc(s)}</span>`;
const catBadge = (c) => `<span class="badge b-cat">${esc(c)}</span>`;

/* ---------- フィールド定義 ---------- */
const CANON_FIELDS = [
  { key: "title", label: "タイトル", type: "text" },
  { key: "category", label: "カテゴリ（BIBLE構造）", type: "select", options: CATS },
  { key: "status", label: "ステータス", type: "select", options: CSTATUS },
  { key: "tags", label: "タグ", type: "tags" },
  { key: "body", label: "本文（Markdown可）", type: "textarea" },
];
const QUESTION_FIELDS = [
  { key: "text", label: "質問文", type: "textarea" },
  { key: "category", label: "カテゴリ", type: "select", options: CATS },
  { key: "priority", label: "優先度", type: "select", options: PRIO },
  { key: "context", label: "なぜこの質問が必要か", type: "textarea" },
  { key: "status", label: "ステータス", type: "select", options: QSTATUS },
];

function emptyCanon() {
  return {
    id: newId("can"), category: "01_WORLD", title: "", body: "",
    status: "仮", tags: [], sourceRefs: [{ type: "manual", label: "手動入力" }],
    relatedIds: [], history: [], archived: false,
    createdAt: nowISO(), updatedAt: nowISO(),
  };
}

/* ==================================================================
   1. インタビューモード
   ================================================================== */

function sortByPrio(list) {
  return [...list].sort((a, b) =>
    PRIO.indexOf(a.priority || "中") - PRIO.indexOf(b.priority || "中") ||
    (a.createdAt || "").localeCompare(b.createdAt || ""));
}

function interviewPool() {
  const inCat = (q) => state.iCat === "すべて" || q.category === state.iCat;
  const open = sortByPrio(db.questions.filter((q) => q.status === "未回答" && inCat(q)));
  const later = sortByPrio(db.questions.filter((q) => q.status === "後で" && inCat(q)));
  return open.concat(later);
}

function pageInterview() {
  ensureCanon();
  const counts = {};
  QSTATUS.forEach((s) => { counts[s] = db.questions.filter((q) => q.status === s).length; });
  const pool = interviewPool();
  const q = pool[0] || null;
  const upcoming = pool.slice(1, 7);
  const cats = ["すべて", ...new Set(db.questions.map((x) => x.category))];
  const draft = q ? (localStorage.getItem("cc-draft-" + q.id) || "") : "";

  return `
    <div class="phead"><div><h1 class="serif">Interview</h1>
      <div class="sub">AIインタビュー — 未回答 ${counts["未回答"]}件 / 後で ${counts["後で"]}件 / 回答済み ${counts["回答済み"]}件 / スキップ ${counts["スキップ"]}件</div></div>
      <button class="btn primary" onclick="addQuestion()">＋ 質問を追加</button></div>

    <div class="row" style="flex-wrap:wrap;margin-bottom:16px;gap:8px">
      ${cats.map((c) => `<button class="chip ${state.iCat === c ? "" : "dead"}" style="cursor:pointer${state.iCat === c ? ";border-color:var(--ember);color:var(--ink);background:rgba(193,18,31,.2)" : ""}" onclick="state.iCat='${c}';render(true)">${esc(c)}</button>`).join("")}
    </div>

    ${q ? `
    <div class="card" style="padding:22px;margin-bottom:18px">
      <div class="row" style="flex-wrap:wrap;margin-bottom:12px">
        ${catBadge(q.category)} ${badge(q.priority || "中")}
        <span class="badge">${esc(q.origin || "seed")}</span>
        ${q.status === "後で" ? cbadge("後で") : ""}
        <span style="margin-left:auto"><button class="btn sm" onclick="editQuestion('${q.id}')">この質問を編集</button></span>
      </div>
      <h2 class="serif" style="font-size:18px;line-height:1.6;margin-bottom:8px">${esc(q.text)}</h2>
      ${q.context ? `<p class="muted" style="font-size:12px;line-height:1.8;margin-bottom:14px">${esc(q.context)}</p>` : ""}
      <textarea id="ansBody" class="big" placeholder="回答を入力（Markdown可）。入力内容は自動で下書き保存されます。"
        oninput="localStorage.setItem('cc-draft-${q.id}', this.value)">${esc(draft)}</textarea>
      <div class="row" style="flex-wrap:wrap;margin-top:14px;gap:10px">
        <button class="btn primary" onclick="answerQuestion('${q.id}')">回答して次へ</button>
        <button class="btn" onclick="setQuestionStatus('${q.id}','後で')">後で</button>
        <button class="btn" onclick="setQuestionStatus('${q.id}','スキップ')">スキップ</button>
      </div>
    </div>` : `
    <div class="card" style="padding:32px 20px;text-align:center;margin-bottom:18px">
      <div class="muted" style="font-size:12px;line-height:2;margin-bottom:14px">未回答の質問はありません。次の問いを補充しましょう。</div>
      <div class="row" style="justify-content:center;gap:10px;flex-wrap:wrap">
        ${localStorage.getItem(AI_KEY_STORAGE) ? `<button class="btn sm primary" onclick="aiGenerate()">AIで質問を生成</button>` : ""}
        <button class="btn sm" onclick="addQuestion()">＋ 自分で質問を追加</button>
      </div>
    </div>`}

    ${upcoming.length ? `
    <div class="card" style="padding:18px;margin-bottom:18px">
      <div class="k serif" style="font-size:12px;color:var(--dim);letter-spacing:.15em;margin-bottom:12px">次の質問</div>
      ${upcoming.map((u) => `<div class="row" style="margin-bottom:8px;font-size:12px">${badge(u.priority || "中")}${catBadge(u.category)}<span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(u.text)}</span></div>`).join("")}
    </div>` : ""}

    ${aiSection()}`;
}

function addQuestion() {
  const item = {
    id: newId("qst"), text: "", category: "01_WORLD", priority: "中",
    context: "", status: "未回答", answerId: null, origin: "manual", createdAt: nowISO(),
  };
  openForm("質問を追加（自分への宿題）", QUESTION_FIELDS, item, (v) => { db.questions.unshift(v); });
}

function editQuestion(id) {
  const q = db.questions.find((x) => x.id === id);
  if (!q) return;
  openForm("質問を編集", QUESTION_FIELDS, q, (v) => {
    db.questions = db.questions.map((x) => (x.id === id ? Object.assign(x, v) : x));
  });
}

function setQuestionStatus(id, status) {
  const q = db.questions.find((x) => x.id === id);
  if (!q) return;
  q.status = status;
  save(); render();
}

function answerQuestion(qid) {
  const q = db.questions.find((x) => x.id === qid);
  if (!q) return;
  const el = document.getElementById("ansBody");
  const body = ((el && el.value) || localStorage.getItem("cc-draft-" + qid) || "").trim();
  if (!body) { alert("回答を入力してください。"); return; }
  const entry = Object.assign(emptyCanon(), {
    category: CATS.includes(q.category) ? q.category : "01_WORLD",
    title: q.text.length > 48 ? q.text.slice(0, 48) + "…" : q.text,
    body,
    status: "仮",
    sourceRefs: [{ type: "question", id: q.id, label: q.text }],
  });
  openForm("回答を正典エントリとして確定", CANON_FIELDS, entry, (v) => {
    v.archived = v.status === "没";
    db.canon.unshift(v);
    q.status = "回答済み";
    q.answerId = v.id;
    localStorage.removeItem("cc-draft-" + qid);
  });
}

/* ---------- AI 質問生成（オプション。APIキーは localStorage のみに保存） ---------- */

function aiSection() {
  const key = localStorage.getItem(AI_KEY_STORAGE);
  let body;
  if (state.aiBusy) {
    body = `<p class="muted" style="font-size:12px">質問を生成中…（数十秒かかることがあります）</p>`;
  } else if (state.aiProposals) {
    body = `
      <p class="muted" style="font-size:12px;margin-bottom:10px">提案された質問。採用するものを選んでキューに追加してください（作者決裁）。</p>
      ${state.aiProposals.map((p, i) => `
        <label style="display:flex;gap:10px;align-items:flex-start;margin:0 0 12px;font-size:13px;cursor:pointer;letter-spacing:0">
          <input type="checkbox" id="aiP${i}" checked style="width:auto;margin-top:3px">
          <span>${catBadge(p.category)} ${badge(p.priority || "中")} ${esc(p.text)}
            <span class="muted" style="display:block;font-size:11px;margin-top:2px">${esc(p.context || "")}</span></span>
        </label>`).join("")}
      <div class="row" style="gap:10px">
        <button class="btn primary" onclick="addAiQuestions()">選択した質問をキューに追加</button>
        <button class="btn" onclick="state.aiProposals=null;render(true)">破棄</button>
      </div>`;
  } else if (key) {
    body = `<button class="btn" onclick="aiGenerate()">質問を生成（3〜5件を提案）</button>`;
  } else {
    body = `<p class="muted" style="font-size:12px">APIキーを設定すると、現在の正典DBと未解決事項をもとに次に決めるべき質問をAIが提案します（キーがなくてもseed・手動追加で運用できます）。</p>`;
  }
  return `
    <div class="card" style="padding:18px;margin-bottom:18px">
      <div class="k serif" style="font-size:12px;color:var(--dim);letter-spacing:.15em;margin-bottom:12px">AI 質問生成（オプション）</div>
      ${body}
      <details style="margin-top:14px">
        <summary class="muted" style="font-size:11px;cursor:pointer">API設定</summary>
        <div style="margin-top:10px">
          <p class="muted" style="font-size:11px;line-height:1.8;margin-bottom:8px">
            Anthropic APIキーはこのブラウザの localStorage のみに保存されます。公開静的サイトですが、キーがリポジトリ・コード・サーバーに送られることはありません（通信は Anthropic API へのみ）。
          </p>
          <div class="row" style="flex-wrap:wrap;gap:8px">
            <input type="password" id="aiKeyInput" placeholder="sk-ant-..." value="${esc(key || "")}" style="max-width:320px">
            <button class="btn sm" onclick="saveAiKey()">保存</button>
            ${key ? `<button class="btn sm danger" onclick="clearAiKey()">削除</button>` : ""}
          </div>
        </div>
      </details>
    </div>`;
}

function saveAiKey() {
  const el = document.getElementById("aiKeyInput");
  const v = (el && el.value || "").trim();
  if (!v) { alert("キーを入力してください。"); return; }
  localStorage.setItem(AI_KEY_STORAGE, v);
  render(true);
}

function clearAiKey() {
  localStorage.removeItem(AI_KEY_STORAGE);
  render(true);
}

async function aiGenerate() {
  const key = localStorage.getItem(AI_KEY_STORAGE);
  if (!key) return;
  state.aiBusy = true;
  render(true);
  try {
    const canonCtx = db.canon
      .filter((e) => !e.archived && (e.status === "正式" || e.status === "仮"))
      .slice(0, 80)
      .map((e) => `- [${e.category}/${e.status}] ${e.title}: ${(e.body || "").slice(0, 200)}`)
      .join("\n") || "（正典エントリはまだありません）";
    const openQs = db.questions
      .filter((x) => x.status === "未回答" || x.status === "後で")
      .map((x) => `- ${x.text}`).join("\n") || "（なし）";
    const openConflicts = db.conflicts
      .filter((c) => c.status === "未解決")
      .map((c) => `- ${c.title}: ${c.description || ""}`).join("\n") || "（なし）";

    const system = [
      "あなたは長編創作IP『COME CLOSER』の設定管理アシスタントです。",
      "作者が次に決めるべき質問を3〜5件提案してください。",
      "厳守事項:",
      "- 新しい設定・固有名詞・展開を勝手に作らないこと。既存の正典に基づく確認・決定の質問のみ。",
      "- 既存設定の間に矛盾の可能性を見つけたら、それを確認する質問として指摘すること。",
      "- 既に質問キューにある質問と重複しないこと。",
      "- 各質問には context（なぜ今この質問が必要か、1〜2文）を付けること。",
      `- category は ${CATS.join(" / ")} のいずれか。priority は 高/中/低。`,
    ].join("\n");

    const user = `# 正典データベース（正式・仮のみ）\n${canonCtx}\n\n# 未解決の矛盾\n${openConflicts}\n\n# 既に質問キューにある質問（重複禁止）\n${openQs}\n\n次に決めるべき質問を3〜5件提案してください。`;

    const schema = {
      type: "object", additionalProperties: false, required: ["questions"],
      properties: {
        questions: {
          type: "array",
          items: {
            type: "object", additionalProperties: false,
            required: ["text", "category", "priority", "context"],
            properties: {
              text: { type: "string" },
              category: { type: "string", enum: CATS },
              priority: { type: "string", enum: PRIO },
              context: { type: "string" },
            },
          },
        },
      },
    };

    let data;
    if (typeof callClaude === "function") {
      // advisor.js のモデルセレクター経由（コスパ自動選択・予算ガード・フォールバック・usage記録）
      data = (await callClaude({
        system, user, schema, taskTier: "light", purpose: "question-gen", maxTokens: 4096,
      })).data;
    } else {
      const res = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-api-key": key,
          "anthropic-version": "2023-06-01",
          "anthropic-dangerous-direct-browser-access": "true",
        },
        body: JSON.stringify({
          model: "claude-sonnet-5",
          max_tokens: 4096,
          system,
          messages: [{ role: "user", content: user }],
          output_config: { format: { type: "json_schema", schema } },
        }),
      });
      if (!res.ok) {
        const t = await res.text();
        throw new Error(`HTTP ${res.status}: ${t.slice(0, 300)}`);
      }
      data = await res.json();
    }
    if (data.stop_reason === "refusal") throw new Error("リクエストが拒否されました。");
    const textBlock = (data.content || []).find((b) => b.type === "text");
    if (!textBlock) throw new Error("応答にテキストが含まれていません。");
    const parsed = JSON.parse(textBlock.text);
    state.aiProposals = (parsed.questions || []).slice(0, 5);
    if (!state.aiProposals.length) throw new Error("質問が生成されませんでした。");
  } catch (e) {
    if (e.budget) alert("当月のAPIコストが月間予算に達しているため停止しました（AI管理ページで予算を変更できます）。");
    else alert("質問生成に失敗しました: " + e.message);
    state.aiProposals = null;
  }
  state.aiBusy = false;
  render(true);
}

function addAiQuestions() {
  const props = state.aiProposals || [];
  let n = 0;
  props.forEach((p, i) => {
    const cb = document.getElementById("aiP" + i);
    if (!cb || !cb.checked) return;
    db.questions.unshift({
      id: newId("qst"), text: p.text, category: p.category, priority: p.priority || "中",
      context: p.context || "", status: "未回答", answerId: null, origin: "ai", createdAt: nowISO(),
    });
    n++;
  });
  state.aiProposals = null;
  save(); render();
  if (n) alert(`${n}件の質問をキューに追加しました。`);
}

/* ==================================================================
   2. 自由記述インテイク
   ================================================================== */

function pageIntake() {
  ensureCanon();
  const draft = localStorage.getItem("cc-draft-intake") || "";
  const open = db.intake.filter((i) => i.status === "未整理");
  const done = db.intake.filter((i) => i.status === "整理済み");

  const entryChips = (item) => (item.entryIds || [])
    .map((id) => findCanon(id))
    .filter(Boolean)
    .map((e) => `<button class="chip" onclick="go('canon','${e.id}')">${esc(e.title)}</button>`)
    .join("");

  const itemCard = (item) => {
    const sims = similarEntries(item.text).map(({ e }) => `
      <div class="row" style="font-size:11px;margin-top:6px">
        <span class="muted">類似:</span>
        <button class="chip" onclick="go('canon','${e.id}')">${esc(e.title)}</button>
        <button class="btn sm" onclick="appendToEntry('${e.id}','${item.id}')">既存エントリの更新として取り込む</button>
      </div>`).join("");
    return `
    <div class="card" style="padding:16px;margin-bottom:12px">
      <div style="font-size:13px;line-height:1.8;white-space:pre-wrap">${esc(item.text)}</div>
      ${sims}
      ${(item.entryIds || []).length ? `<div class="row" style="flex-wrap:wrap;margin-top:8px;font-size:11px"><span class="muted">作成済みエントリ:</span>${entryChips(item)}</div>` : ""}
      <div class="row" style="flex-wrap:wrap;margin-top:12px;gap:8px">
        <button class="btn sm primary" onclick="intakeToEntry('${item.id}')">エントリ化（整理）</button>
        <button class="btn sm" onclick="finishIntake('${item.id}')">整理完了にする</button>
        <button class="btn sm danger" onclick="deleteIntake('${item.id}')">削除</button>
        <span class="muted" style="margin-left:auto;font-size:10px">${esc((item.createdAt || "").slice(0, 10))}</span>
      </div>
    </div>`;
  };

  return `
    <div class="phead"><div><h1 class="serif">Intake</h1>
      <div class="sub">自由記述 — 思いついた設定・シーン・アイデアを書き溜めて、後から正典化する</div></div></div>

    <div class="card" style="padding:18px;margin-bottom:20px">
      <textarea id="intakeText" class="big" placeholder="自由に書く（Markdown可）。入力内容は自動で下書き保存されます。"
        oninput="localStorage.setItem('cc-draft-intake', this.value)">${esc(draft)}</textarea>
      <div class="row" style="margin-top:12px">
        <button class="btn primary" onclick="saveIntake()">未整理ボックスに保存</button>
      </div>
    </div>

    <div class="k serif" style="font-size:12px;color:var(--dim);letter-spacing:.15em;margin-bottom:12px">未整理ボックス <span style="color:var(--gold)">${open.length}</span></div>
    ${open.map(itemCard).join("") || '<p class="muted" style="font-size:12px;margin-bottom:16px">未整理の項目はありません。</p>'}

    ${done.length ? `
    <details style="margin-top:20px">
      <summary class="muted" style="cursor:pointer;font-size:12px">整理済み（${done.length}件）</summary>
      <div style="margin-top:12px">
        ${done.map((item) => `
          <div class="card" style="padding:12px;margin-bottom:8px">
            <div class="muted clamp2" style="font-size:12px;white-space:pre-wrap">${esc(item.text)}</div>
            <div class="row" style="flex-wrap:wrap;margin-top:6px;font-size:11px">${entryChips(item)}
              <button class="btn sm danger" style="margin-left:auto" onclick="deleteIntake('${item.id}')">削除</button></div>
          </div>`).join("")}
      </div>
    </details>` : ""}`;
}

/** タイトル・タグの一致で既存エントリの類似候補を返す（重複防止） */
function similarEntries(text) {
  const scored = db.canon
    .filter((e) => !e.archived)
    .map((e) => {
      let score = 0;
      if (e.title && e.title.length >= 2 && text.includes(e.title)) score += 3;
      (e.tags || []).forEach((t) => { if (t && t.length >= 2 && text.includes(t)) score += 1; });
      return { e, score };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score);
  return scored.slice(0, 3);
}

function saveIntake() {
  const el = document.getElementById("intakeText");
  const t = ((el && el.value) || "").trim();
  if (!t) { alert("内容を入力してください。"); return; }
  db.intake.unshift({ id: newId("itk"), text: t, status: "未整理", entryIds: [], createdAt: nowISO() });
  localStorage.removeItem("cc-draft-intake");
  save(); render();
}

function intakeToEntry(itemId) {
  const item = db.intake.find((x) => x.id === itemId);
  if (!item) return;
  const entry = Object.assign(emptyCanon(), {
    body: item.text,
    sourceRefs: [{ type: "intake", id: item.id, label: "自由記述" }],
  });
  openForm("自由記述をエントリ化（本文を一部に絞れば分割できます）", CANON_FIELDS, entry, (v) => {
    v.archived = v.status === "没";
    db.canon.unshift(v);
    item.entryIds = item.entryIds || [];
    item.entryIds.push(v.id);
  });
}

function appendToEntry(entryId, itemId) {
  const e = findCanon(entryId);
  const item = db.intake.find((x) => x.id === itemId);
  if (!e || !item) return;
  if (!confirm(`「${e.title}」の本文にこの自由記述を追記します。よろしいですか？`)) return;
  canonSnapshot(e, "自由記述の取り込み");
  e.body = (e.body || "") + "\n\n---\n\n" + item.text;
  e.sourceRefs = e.sourceRefs || [];
  e.sourceRefs.push({ type: "intake", id: item.id, label: "自由記述" });
  e.updatedAt = nowISO();
  item.entryIds = item.entryIds || [];
  item.entryIds.push(e.id);
  save(); render();
}

function finishIntake(itemId) {
  const item = db.intake.find((x) => x.id === itemId);
  if (!item) return;
  item.status = "整理済み";
  save(); render();
}

function deleteIntake(itemId) {
  const item = db.intake.find((x) => x.id === itemId);
  if (!item) return;
  if (!confirm("この自由記述を削除しますか？（作成済みの正典エントリは残ります）")) return;
  db.intake = db.intake.filter((x) => x.id !== itemId);
  save(); render();
}

/* ==================================================================
   3. 正典データベースビュー
   ================================================================== */

function canonListItem(e, selId) {
  const cfl = unresolvedConflictsOf(e.id).length;
  return `
    <button class="list-item ${selId === e.id ? "sel card" : ""}" onclick="go('canon','${e.id}')">
      <div class="row" style="flex-wrap:wrap;margin-bottom:6px">${catBadge(e.category)}${cbadge(e.status)}
        ${cfl ? `<span class="badge b-cfl">⚠ 矛盾${cfl}</span>` : ""}
        ${e.archived ? `<span class="badge">アーカイブ</span>` : ""}</div>
      <div style="font-weight:600;line-height:1.5">${esc(e.title)}</div>
      <div class="muted clamp2" style="font-size:11px;margin-top:4px">${esc(e.body)}</div>
    </button>`;
}

function pageCanon(focus) {
  ensureCanon();
  const sel = findCanon(focus);
  const list = db.canon.filter((e) =>
    (state.cCat === "すべて" || e.category === state.cCat) &&
    (state.cStatus === "すべて" ? (state.showArchived || !e.archived) : e.status === state.cStatus) &&
    (!state.cQ || [e.title, e.body, (e.tags || []).join(" ")].join(" ").includes(state.cQ)));

  /* モバイル: 選択時は詳細のみのスタック遷移（#canon に戻る） */
  if (isMobileView() && sel) {
    return `
    <div class="phead"><div>
      <a class="plain muted" href="#canon" style="font-size:12px">← Canon 一覧へ</a>
      <h1 class="serif" style="margin-top:6px;font-size:18px">Canon</h1></div>
      <button class="btn primary" onclick="addCanon()">＋ エントリ追加</button></div>
    ${canonDetail(sel)}`;
  }

  const filters = `
    <div class="row" style="flex-wrap:wrap;margin-bottom:10px;gap:8px">
      <select style="max-width:170px" onchange="state.cCat=this.value;render(true)">
        ${["すべて", ...CATS].map((c) => `<option ${state.cCat === c ? "selected" : ""}>${c}</option>`).join("")}
      </select>
      <select style="max-width:110px" onchange="state.cStatus=this.value;render(true)">
        ${["すべて", ...CSTATUS].map((s) => `<option ${state.cStatus === s ? "selected" : ""}>${s}</option>`).join("")}
      </select>
      <input style="max-width:220px" placeholder="タグ・全文検索…" value="${esc(state.cQ)}" oninput="state.cQ=this.value;render(true)">
      <label style="display:flex;align-items:center;gap:6px;font-size:11px;color:var(--dim);margin:0;letter-spacing:0">
        <input type="checkbox" style="width:auto" ${state.showArchived ? "checked" : ""} onchange="state.showArchived=this.checked;render(true)">没も表示</label>
    </div>
    <div class="row" style="flex-wrap:wrap;margin-bottom:16px;gap:8px">
      <button class="btn sm" onclick="copyBible()">BIBLE Markdownをコピー</button>
      <button class="btn sm" onclick="downloadBible()">BIBLEをファイル保存</button>
      <label class="btn sm" style="margin:0;display:inline-block;letter-spacing:0">seed.json読込<input type="file" accept=".json" style="display:none" onchange="importSeedFile(this)"></label>
      <span class="muted" style="font-size:10px">全データのJSONバックアップは AI Export ページ</span>
    </div>`;

  const zero = db.canon.length === 0 ? `
    <div class="card" style="padding:32px 20px;text-align:center">
      <div class="muted" style="font-size:12px;line-height:2;margin-bottom:14px">正典はまだ白紙です。最初の一本を灯しましょう。</div>
      <div class="row" style="justify-content:center;gap:10px;flex-wrap:wrap">
        <button class="btn sm primary" onclick="go('interview')">Interview で最初の質問に答える</button>
        <button class="btn sm" onclick="go('intake')">Intake から書き溜める</button>
      </div>
    </div>` : "";

  const head = `
    <div class="phead"><div><h1 class="serif">Canon</h1>
      <div class="sub">正典データベース — Single Source of Truth（全${db.canon.length}件 / 表示${list.length}件）</div></div>
      <button class="btn primary" onclick="addCanon()">＋ エントリ追加</button></div>`;

  const items = list.map((e) => canonListItem(e, sel && sel.id)).join("") || '<p class="muted">該当なし</p>';

  /* 選択なし: 一覧を全幅で（「選択待ち」プレースホルダーカードは廃止）
     選択あり（デスクトップ）: 2ペイン（左=一覧 / 右=詳細） */
  if (!sel) return head + filters + (zero || `<div class="canon-list">${items}</div>`);
  return head + filters + `
    <div class="grid2">
      <div class="stack">${items}</div>
      <div>${canonDetail(sel)}</div>
    </div>`;
}

function canonDetail(sel) {
  const conflicts = unresolvedConflictsOf(sel.id);
  const selRelIds = relIds(sel);
  const others = db.canon.filter((e) => e.id !== sel.id && !selRelIds.includes(e.id));
  const related = (sel.relatedIds || [])
    .map((r) => ({ e: findCanon(relId(r)), label: (typeof r === "object" && r.label) || "" }))
    .filter((x) => x.e);
  return `
    <div class="card" style="padding:22px">
      <div class="row" style="justify-content:space-between;align-items:flex-start;margin-bottom:12px;flex-wrap:wrap;gap:8px">
        <div><div class="row" style="flex-wrap:wrap;margin-bottom:6px">${catBadge(sel.category)}${cbadge(sel.status)}${sel.archived ? '<span class="badge">アーカイブ</span>' : ""}</div>
          <h2 class="serif" style="font-size:18px">${esc(sel.title)}</h2></div>
        <button class="btn sm" onclick="editCanon('${sel.id}')">編集</button>
      </div>

      ${conflicts.map((c) => `
        <div class="cfl-warn" onclick="go('conflicts','${c.id}')">⚠ 未解決の矛盾: ${esc(c.title)} — 裁定するまでこの表示は消えません</div>`).join("")}

      <div class="row" style="margin-bottom:14px;gap:8px;flex-wrap:wrap">
        <span class="muted" style="font-size:11px">ステータス変更:</span>
        <select style="max-width:110px" onchange="canonStatusChange('${sel.id}', this.value)">
          ${CSTATUS.map((s) => `<option ${sel.status === s ? "selected" : ""}>${s}</option>`).join("")}
        </select>
      </div>

      <div class="field"><div class="k">本文</div><div class="v">${esc(sel.body)}</div></div>
      ${field("タグ", (sel.tags || []).map((t) => `<span class="chip dead">${esc(t)}</span>`).join("") || "—")}
      ${field("出典", esc(srcLabel(sel)))}
      ${field("作成 / 更新", `${esc((sel.createdAt || "").slice(0, 16).replace("T", " "))} / ${esc((sel.updatedAt || "").slice(0, 16).replace("T", " "))}`)}

      <div class="field"><div class="k">関連エントリ <button class="chip" style="font-size:10px" onclick="go('relations')">関係図で見る</button></div><div class="v">
        ${related.map(({ e: r, label }) => `<span class="chip" style="cursor:pointer" onclick="go('canon','${r.id}')">${esc(r.title)}${label ? `<span style="opacity:.65;font-size:10px"> ─ ${esc(label)}</span>` : ""}</span><button class="btn sm" style="padding:1px 6px;font-size:10px" onclick="removeRelated('${sel.id}','${r.id}')">×</button>`).join(" ") || "—"}
      </div></div>
      ${others.length ? `
      <details style="margin-bottom:14px">
        <summary class="muted" style="font-size:11px;cursor:pointer">関連エントリを追加</summary>
        <div class="row" style="margin-top:8px;gap:8px;flex-wrap:wrap">
          <select id="relSel" style="max-width:240px">${others.map((o) => `<option value="${o.id}">${esc(o.title)}</option>`).join("")}</select>
          <input id="relLabel" placeholder="関係ラベル（任意）例: 師弟・因縁" style="max-width:200px">
          <button class="btn sm" onclick="addRelated('${sel.id}')">相互リンク</button>
        </div>
      </details>` : ""}

      ${db.canon.length > 1 ? `
      <details style="margin-bottom:14px">
        <summary class="muted" style="font-size:11px;cursor:pointer">このエントリと矛盾している（Conflictを起票）</summary>
        <div style="margin-top:8px">
          <select id="cflOther" style="max-width:280px;margin-bottom:8px">${db.canon.filter((e) => e.id !== sel.id).map((o) => `<option value="${o.id}">${esc(o.title)}</option>`).join("")}</select>
          <input id="cflDesc" placeholder="何と何がどう競合しているか" style="margin-bottom:8px">
          <button class="btn sm danger" onclick="fileConflict('${sel.id}')">矛盾を起票</button>
        </div>
      </details>` : ""}

      ${(sel.history || []).length ? `
      <details>
        <summary class="muted" style="font-size:11px;cursor:pointer">更新履歴（${sel.history.length}件）</summary>
        <div style="margin-top:10px">
          ${sel.history.map((h, i) => `
            <div style="border-left:2px solid var(--line);padding-left:10px;margin-bottom:12px">
              <div class="row" style="font-size:10px;color:var(--dim)">
                <span>${esc((h.ts || "").slice(0, 16).replace("T", " "))}</span>${cbadge(h.status)}
                ${h.reason ? `<span class="muted">理由: ${esc(h.reason)}</span>` : ""}
                <button class="btn sm" style="margin-left:auto" onclick="restoreVersion('${sel.id}',${i})">この版に復元</button>
              </div>
              <div class="muted clamp2" style="font-size:11px;margin-top:4px;white-space:pre-wrap">${esc(h.body)}</div>
            </div>`).join("")}
        </div>
      </details>` : ""}
    </div>`;
}

function addCanon() {
  const item = emptyCanon();
  openForm("正典エントリを追加", CANON_FIELDS, item, (v) => {
    v.archived = v.status === "没";
    db.canon.unshift(v);
    go("canon", v.id);
  });
}

function editCanon(id) {
  const e = findCanon(id);
  if (!e) return;
  const prevBody = e.body, prevStatus = e.status;
  openForm("正典エントリを編集", CANON_FIELDS, e, (v) => {
    if (v.body !== prevBody || v.status !== prevStatus) {
      e.history = e.history || [];
      e.history.unshift({ ts: nowISO(), body: prevBody, status: prevStatus, reason: "編集" });
    }
    Object.assign(e, v, { archived: v.status === "没", updatedAt: nowISO() });
  });
}

function canonStatusChange(id, val) {
  const e = findCanon(id);
  if (!e || e.status === val) return;
  if (val === "没" && !confirm(`「${e.title}」を没にしてアーカイブしますか？（削除はされず、履歴も残ります）`)) { render(); return; }
  const reason = prompt("変更理由（任意）", "") || "";
  canonSnapshot(e, reason || `ステータス変更: ${e.status} → ${val}`);
  e.status = val;
  e.archived = (val === "没");
  e.updatedAt = nowISO();
  save(); render();
}

function restoreVersion(id, idx) {
  const e = findCanon(id);
  if (!e || !e.history || !e.history[idx]) return;
  const h = e.history[idx];
  if (!confirm(`${(h.ts || "").slice(0, 16).replace("T", " ")} 時点の版に復元しますか？（現在の内容も履歴に残ります）`)) return;
  canonSnapshot(e, "復元前の状態");
  e.body = h.body;
  e.status = h.status;
  e.archived = (h.status === "没");
  e.updatedAt = nowISO();
  save(); render();
}

function addRelated(id) {
  const e = findCanon(id);
  const selEl = document.getElementById("relSel");
  const labEl = document.getElementById("relLabel");
  const other = selEl && findCanon(selEl.value);
  if (!e || !other) return;
  const label = ((labEl && labEl.value) || "").trim() || null;
  e.relatedIds = e.relatedIds || [];
  other.relatedIds = other.relatedIds || [];
  if (!relIds(e).includes(other.id)) e.relatedIds.push({ id: other.id, label });
  if (!relIds(other).includes(e.id)) other.relatedIds.push({ id: e.id, label });
  save(); render();
}

function removeRelated(id, otherId) {
  const e = findCanon(id), other = findCanon(otherId);
  if (e) e.relatedIds = (e.relatedIds || []).filter((x) => relId(x) !== otherId);
  if (other) other.relatedIds = (other.relatedIds || []).filter((x) => relId(x) !== id);
  save(); render();
}

function fileConflict(id) {
  const otherEl = document.getElementById("cflOther");
  const descEl = document.getElementById("cflDesc");
  const otherId = otherEl && otherEl.value;
  if (!otherId || otherId === id) { alert("相手のエントリを選択してください。"); return; }
  const a = findCanon(id), b = findCanon(otherId);
  if (!a || !b) return;
  const c = {
    id: newId("cfl"),
    title: `${a.title} × ${b.title}`,
    description: (descEl && descEl.value || "").trim(),
    entryIds: [id, otherId],
    status: "未解決",
    resolution: null,
    createdAt: nowISO(),
  };
  db.conflicts.unshift(c);
  save();
  go("conflicts", c.id);
}

/* ==================================================================
   4. 矛盾管理ビュー
   ================================================================== */

/* ---------- 自動抽出の矛盾候補（Dashboard と同じ抽出ロジック。データレイヤ統合） ---------- */
function autoConflictCandidates() {
  ensureCanon();
  const all = [
    ...(db.characters || []).map((x) => ({ kind: "キャラ", kindKey: "characters", page: "characters", id: x.id, title: x.name, note: x.notes })),
    ...(db.story || []).map((x) => ({ kind: "物語", kindKey: "story", page: "story", id: x.id, title: x.title, note: x.notes })),
    ...(db.ideas || []).map((x) => ({ kind: "アイデア", kindKey: "ideas", page: "ideas", id: x.id, title: x.title, note: x.reason })),
    ...(db.tasks || []).map((x) => ({ kind: "タスク", kindKey: "tasks", page: "tasks", id: x.id, title: x.title, note: x.description })),
  ];
  return all.filter((x) => /整合|矛盾|重複しない|両立/.test(x.note || "")
    && !db.conflicts.some((c) => c.srcId === x.id));
}

function registerAutoConflict(kindKey, id) {
  ensureCanon();
  const x = (db[kindKey] || []).find((i) => i.id === id);
  if (!x) return;
  const title = x.name || x.title || "（無題）";
  const note = x.notes || x.reason || x.description || "";
  const migId = "can-mig-" + id;
  const entryIds = db.canon.some((e) => e.id === migId) ? [migId] : [];
  const c = {
    id: newId("cfl"), title: `整合チェック: ${title}`, description: note,
    entryIds, status: "未解決", resolution: null, createdAt: nowISO(),
    srcId: id, origin: "auto",
  };
  db.conflicts.unshift(c);
  save();
  go("conflicts", c.id);
}

function pageConflicts(focus) {
  ensureCanon();
  const open = db.conflicts.filter((c) => c.status === "未解決");
  const done = db.conflicts.filter((c) => c.status === "解決済み");
  const cands = autoConflictCandidates();
  const sel = db.conflicts.find((c) => c.id === focus);

  const listItem = (c) => `
    <button class="list-item ${sel && sel.id === c.id ? "sel card" : ""}" onclick="go('conflicts','${c.id}')">
      <div class="row" style="margin-bottom:4px">${cbadge(c.status)}<span class="muted" style="margin-left:auto;font-size:10px">${esc((c.createdAt || "").slice(0, 10))}</span></div>
      <div style="font-weight:600;line-height:1.5">${esc(c.title)}</div>
      ${c.description ? `<div class="muted clamp2" style="font-size:11px;margin-top:4px">${esc(c.description)}</div>` : ""}
    </button>`;

  return `
    <div class="phead"><div><h1 class="serif">Conflicts</h1>
      <div class="sub">矛盾管理 — 未解決 ${open.length}件 / 候補 ${cands.length}件 / 解決済み ${done.length}件。裁定するまで消えません。</div></div></div>

    ${sel ? conflictDetail(sel) : ""}

    <div class="k serif" style="font-size:12px;color:var(--dim);letter-spacing:.15em;margin:18px 0 12px">未解決</div>
    <div class="stack">${open.map(listItem).join("") || '<p class="muted" style="font-size:12px">未解決の矛盾はありません。</p>'}</div>

    ${cands.length ? `
    <div class="k serif" style="font-size:12px;color:var(--dim);letter-spacing:.15em;margin:22px 0 12px">
      候補（制作メモからの自動抽出） <span style="color:var(--gold)">${cands.length}</span></div>
    <p class="muted" style="font-size:11px;line-height:1.8;margin-bottom:12px">
      メモに「整合・矛盾・両立」などの言葉を含む項目です。正式に登録すると、裁定されるまで未解決として残ります。</p>
    <div class="stack">
      ${cands.map((c) => `
        <div class="list-item" style="cursor:default">
          <div class="row" style="flex-wrap:wrap;margin-bottom:4px"><span class="badge">${esc(c.kind)}</span>
            <a class="plain" href="#${c.page}/${c.id}" style="font-weight:600">${esc(c.title)}</a></div>
          <div class="muted clamp2" style="font-size:11px">${esc(c.note)}</div>
          <div class="row" style="margin-top:10px">
            <button class="btn sm" onclick="registerAutoConflict('${c.kindKey}','${c.id}')">正式に矛盾として登録</button>
          </div>
        </div>`).join("")}
    </div>` : ""}

    ${done.length ? `
    <details style="margin-top:20px">
      <summary class="muted" style="cursor:pointer;font-size:12px">解決済み（${done.length}件）</summary>
      <div class="stack" style="margin-top:12px">${done.map(listItem).join("")}</div>
    </details>` : ""}`;
}

function conflictDetail(c) {
  const entries = c.entryIds.map((id) => findCanon(id)).filter(Boolean);
  const resolved = c.status === "解決済み";
  const r = c.resolution || {};
  const nameOf = (id) => (findCanon(id) || { title: id }).title;

  return `
    <div class="card" style="padding:22px;margin-bottom:6px">
      <div class="row" style="flex-wrap:wrap;margin-bottom:8px">${cbadge(c.status)}</div>
      <h2 class="serif" style="font-size:17px;margin-bottom:6px">${esc(c.title)}</h2>
      ${c.description ? `<p class="muted" style="font-size:12px;line-height:1.8;margin-bottom:14px">${esc(c.description)}</p>` : ""}

      <div class="cfl-grid">
        ${entries.map((e) => `
          <div class="card" style="padding:16px">
            <div class="row" style="flex-wrap:wrap;margin-bottom:6px">${catBadge(e.category)}${cbadge(e.status)}</div>
            <div style="font-weight:600;margin-bottom:6px">${esc(e.title)}</div>
            <div style="font-size:12px;line-height:1.8;white-space:pre-wrap;max-height:220px;overflow-y:auto">${esc(e.body)}</div>
            <div class="row" style="margin-top:12px;gap:8px;flex-wrap:wrap">
              <button class="chip" onclick="go('canon','${e.id}')">詳細を見る</button>
              ${!resolved ? `<button class="btn sm primary" onclick="adoptEntry('${c.id}','${e.id}')">これを採用（他は没へ）</button>` : ""}
            </div>
          </div>`).join("")}
      </div>

      ${!resolved ? `
      <div style="margin-top:16px">
        <input id="cflNote" placeholder="裁定メモ（任意）" style="margin-bottom:10px">
        <div class="row" style="flex-wrap:wrap;gap:10px">
          <button class="btn" onclick="mergeConflict('${c.id}')">両方を編集して統合（新エントリ作成）</button>
          <button class="btn" onclick="go('conflicts')">保留（一覧へ戻る）</button>
        </div>
      </div>` : `
      <div class="field" style="margin-top:16px"><div class="k">裁定記録</div><div class="v">
        ${r.adoptedEntryId ? `採用: ${esc(nameOf(r.adoptedEntryId))}` : ""}
        ${r.mergedEntryId ? `統合先: ${esc(nameOf(r.mergedEntryId))}` : ""}
        ${(r.rejectedEntryIds || []).length ? ` ／ 没へ移動: ${esc(r.rejectedEntryIds.map(nameOf).join("、"))}` : ""}
        ${r.note ? `<br>メモ: ${esc(r.note)}` : ""}
        <br><span class="muted" style="font-size:10px">裁定日時: ${esc((r.resolvedAt || "").slice(0, 16).replace("T", " "))}</span>
      </div></div>`}
    </div>`;
}

function adoptEntry(cflId, winnerId) {
  const c = db.conflicts.find((x) => x.id === cflId);
  if (!c) return;
  const losers = c.entryIds.filter((x) => x !== winnerId);
  const names = losers.map((x) => (findCanon(x) || { title: "?" }).title).join("、");
  if (!confirm(`このエントリを採用し、「${names}」を没（アーカイブ）に移動します。よろしいですか？`)) return;
  losers.forEach((lid) => {
    const e = findCanon(lid);
    if (!e) return;
    canonSnapshot(e, `矛盾「${c.title}」の裁定により没`);
    e.status = "没";
    e.archived = true;
    e.updatedAt = nowISO();
  });
  const noteEl = document.getElementById("cflNote");
  c.status = "解決済み";
  c.resolution = {
    adoptedEntryId: winnerId,
    rejectedEntryIds: losers,
    note: (noteEl && noteEl.value || "").trim(),
    resolvedAt: nowISO(),
  };
  save(); render();
}

function mergeConflict(cflId) {
  const c = db.conflicts.find((x) => x.id === cflId);
  if (!c) return;
  const parts = c.entryIds.map((id) => findCanon(id)).filter(Boolean);
  if (parts.length < 2) { alert("統合対象のエントリが見つかりません。"); return; }
  const noteEl = document.getElementById("cflNote");
  const note = (noteEl && noteEl.value || "").trim();
  const merged = Object.assign(emptyCanon(), {
    category: parts[0].category,
    title: parts.map((p) => p.title).join(" / ").slice(0, 60),
    body: parts.map((p) => `【${p.title}】\n${p.body}`).join("\n\n"),
    tags: [...new Set(parts.flatMap((p) => p.tags || []))],
    sourceRefs: [{ type: "manual", label: `矛盾「${c.title}」の統合` }],
  });
  openForm("統合エントリを作成（保存すると当事者エントリは没になります）", CANON_FIELDS, merged, (v) => {
    v.archived = v.status === "没";
    db.canon.unshift(v);
    c.entryIds.forEach((lid) => {
      const e = findCanon(lid);
      if (!e) return;
      canonSnapshot(e, `矛盾「${c.title}」の統合により没`);
      e.status = "没";
      e.archived = true;
      e.updatedAt = nowISO();
    });
    c.status = "解決済み";
    c.resolution = {
      mergedEntryId: v.id,
      rejectedEntryIds: [...c.entryIds],
      note,
      resolvedAt: nowISO(),
    };
  });
}

/* ==================================================================
   5. BIBLE Markdown 書き出し / seed.json インポート
   ================================================================== */

function buildBible() {
  const date = new Date().toLocaleDateString("ja-JP");
  let md = `# COME CLOSER BIBLE\n\n> 正典データベースより生成（${date}）。各エントリに【ステータス】と出典を付記。\n`;
  CATS.forEach((cat) => {
    const items = cat === "09_ARCHIVE"
      ? db.canon.filter((e) => e.archived || e.category === "09_ARCHIVE")
      : db.canon.filter((e) => e.category === cat && !e.archived);
    if (!items.length) return;
    md += `\n\n## ${cat}\n`;
    items.forEach((e) => {
      const origCat = e.archived && e.category !== cat ? `（元カテゴリ: ${e.category}）` : "";
      md += `\n### ${e.title}\n【ステータス】${e.status}${origCat}\n出典: ${srcLabel(e)}`;
      if ((e.tags || []).length) md += `\nタグ: ${e.tags.join("、")}`;
      md += `\n\n${e.body}\n`;
    });
  });
  return md;
}

function copyBible() {
  ensureCanon();
  navigator.clipboard.writeText(buildBible()).then(() => alert("BIBLE Markdownをコピーしました。"));
}

function downloadBible() {
  ensureCanon();
  const blob = new Blob([buildBible()], { type: "text/markdown;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "COME-CLOSER-BIBLE.md";
  a.click();
  URL.revokeObjectURL(a.href);
}

function importSeedFile(input) {
  const file = input.files && input.files[0];
  if (!file) return;
  const r = new FileReader();
  r.onload = () => {
    try {
      const p = JSON.parse(String(r.result));
      const qs = Array.isArray(p.questions) ? p.questions : [];
      const cs = Array.isArray(p.canon) ? p.canon : [];
      const cf = Array.isArray(p.conflicts) ? p.conflicts : [];
      if (!qs.length && !cs.length && !cf.length) {
        alert("questions / canon / conflicts のいずれかを含むJSONを指定してください。");
        return;
      }
      if (!confirm(`質問${qs.length}件・正典${cs.length}件・矛盾${cf.length}件を追加します（同じIDの既存データは上書きしません）。よろしいですか？`)) return;
      ensureCanon();
      const addAll = (arr, list, norm) => {
        let n = 0;
        arr.forEach((x) => {
          if (!x.id) x.id = newId("seed");
          if (!list.some((y) => y.id === x.id)) { list.push(norm(x)); n++; }
        });
        return n;
      };
      const nq = addAll(qs, db.questions, (x) => Object.assign({
        text: "", category: "01_WORLD", priority: "中", context: "",
        status: "未回答", answerId: null, origin: "seed", createdAt: nowISO(),
      }, x));
      const nc = addAll(cs, db.canon, (x) => Object.assign(emptyCanon(), x, { archived: x.status === "没" }));
      const nf = addAll(cf, db.conflicts, (x) => Object.assign({
        title: "", description: "", entryIds: [], status: "未解決", resolution: null, createdAt: nowISO(),
      }, x));
      save(); render();
      alert(`追加しました: 質問${nq}件 / 正典${nc}件 / 矛盾${nf}件`);
    } catch (e) {
      alert("JSONの解析に失敗しました: " + e.message);
    }
  };
  r.readAsText(file);
  input.value = "";
}

/* ==================================================================
   登録（PAGES追加・スタイル注入・再描画）
   ================================================================== */

PAGES.splice(1, 0,
  { hash: "interview", label: "Interview", jp: "インタビュー" },
  { hash: "intake", label: "Intake", jp: "自由記述" },
  { hash: "canon", label: "Canon", jp: "正典DB" },
  { hash: "conflicts", label: "Conflicts", jp: "矛盾" });

const EXT_PAGES = {
  interview: pageInterview,
  intake: pageIntake,
  canon: pageCanon,
  conflicts: pageConflicts,
};

document.head.insertAdjacentHTML("beforeend", `<style>
  .b-正式 { background:rgba(43,74,143,.3); color:#93b4f5; border-color:rgba(43,74,143,.6); }
  .b-仮 { background:rgba(201,168,106,.1); color:var(--gold); border-color:rgba(201,168,106,.4); }
  .b-アイデア { background:rgba(88,28,135,.3); color:#c4a7f5; border-color:rgba(126,58,242,.5); }
  .b-未決 { background:rgba(230,120,57,.12); color:#f0a06a; border-color:rgba(230,120,57,.45); }
  .b-未回答 { background:rgba(201,168,106,.1); color:var(--gold); border-color:rgba(201,168,106,.4); }
  .b-回答済み { background:rgba(6,78,59,.3); color:#6ee7b7; border-color:rgba(4,120,87,.5); }
  .b-スキップ { background:rgba(143,147,173,.1); color:var(--dim); }
  .b-後で { background:rgba(43,74,143,.3); color:#93b4f5; border-color:rgba(43,74,143,.6); }
  .b-未解決 { background:rgba(193,18,31,.15); color:var(--ember); border-color:rgba(193,18,31,.5); }
  .b-解決済み { background:rgba(6,78,59,.3); color:#6ee7b7; border-color:rgba(4,120,87,.5); }
  .b-cat { background:rgba(27,42,82,.4); color:#8fa8d8; border-color:rgba(43,74,143,.5); font-size:10px; }
  .b-cfl { background:rgba(193,18,31,.2); color:var(--ember); border-color:rgba(193,18,31,.6); }
  textarea.big { min-height:150px; font-size:14px; line-height:1.8; }
  .cfl-grid { display:grid; grid-template-columns:1fr 1fr; gap:14px; }
  .cfl-warn { background:rgba(193,18,31,.12); border:1px solid rgba(193,18,31,.5); color:var(--ember);
    border-radius:8px; padding:8px 12px; font-size:12px; margin-bottom:12px; cursor:pointer; }
  details > summary { list-style:none; }
  details > summary::-webkit-details-marker { display:none; }
  details > summary::before { content:"▸ "; color:var(--gold); }
  details[open] > summary::before { content:"▾ "; }
  details.acc[open] > summary { color:var(--ink); box-shadow:inset 0 -1px 0 rgba(201,168,106,.22); }
  .canon-list { display:grid; grid-template-columns:1fr 1fr; gap:12px; align-items:start; }
  .idea-grid { display:grid; grid-template-columns:1fr 1fr; gap:12px; align-items:start; }
  @media (max-width:900px) {
    .cfl-grid { grid-template-columns:1fr; }
    .canon-list, .idea-grid { grid-template-columns:1fr; }
    nav { flex-wrap:wrap; }
    nav a { flex:1 1 19%; min-width:0; }
    textarea.big { min-height:180px; font-size:16px; } /* iOSズーム防止に16px */
  }
</style>`);

/* ==================================================================
   旧MVPデータ（characters / story / ideas）→ 正典エントリ 自動移行
   - 蝋燭の洞窟（Phase 1）が既存の制作データで灯るようにする
   - 元データは削除しない（Characters / Story / Ideas ページはそのまま動く）
   - 決定的ID（can-mig-<旧ID>）で二重変換を構造的に防止 + フラグ管理
   ================================================================== */
const MIG_FLAG = "cc_migrated_to_canon_v1";
const MIG_STATUS = { "採用": "正式", "検討中": "仮", "保留": "アイデア", "没": "没", "将来": "アイデア" };
const MIG_IDEA_CAT = {
  "テーマ": "00_PROJECT", "世界観": "01_WORLD", "設定": "01_WORLD", "能力": "04_RULES",
  "キャラクター": "02_CHARACTERS", "ストーリー": "03_STORY", "演出": "06_DESIGN",
  "販促": "05_MARKETING", "その他": "01_WORLD",
};

function migrateLegacyToCanon() {
  ensureCanon();
  let flagged = false;
  try { flagged = !!localStorage.getItem(MIG_FLAG); } catch (e) { /* noop */ }
  const legacyN = (db.characters || []).length + (db.story || []).length + (db.ideas || []).length;
  if (!legacyN) return;
  // フラグ済みでも、クラウド復元等で移行エントリが失われていれば再生成（決定的IDなので重複しない）
  if (flagged && db.canon.some((e) => String(e.id).indexOf("can-mig-") === 0)) return;

  const joinLines = (pairs) => pairs
    .filter(([, v]) => v && String(v).trim() && String(v).trim() !== "—")
    .map(([k, v]) => (k ? `${k}: ${v}` : String(v))).join("\n");
  const created = [];
  const push = (origId, entry, relNames) => {
    const id = "can-mig-" + origId;
    if (db.canon.some((e) => e.id === id)) return;
    entry.id = id;
    entry.archived = entry.status === "没";
    entry.relatedIds = [];
    entry.history = [];
    db.canon.push(entry);
    created.push({ e: entry, relNames: relNames || [] });
  };

  (db.characters || []).forEach((c) => push(c.id, {
    category: "02_CHARACTERS",
    title: c.name || "（無名）",
    body: joinLines([["役割", c.role], ["年齢", c.age], ["外見", c.appearance], ["性格", c.personality],
      ["口調", c.speech_style], ["能力", c.ability], ["トラウマ/過去", c.trauma], ["望み", c.desire],
      ["恐れ", c.fear], ["テーマ", c.theme],
      ["登場シーン", (c.scenes || []).join("、")], ["制作メモ", c.notes]]),
    status: MIG_STATUS[c.status] || "仮",
    tags: [],
    sourceRefs: [{ type: "manual", label: `旧データ移行（キャラクター）${c.source ? " / " + c.source : ""}` }],
    createdAt: c.updated_at || nowISO(), updatedAt: c.updated_at || nowISO(),
  }, c.relationships));

  (db.story || []).forEach((s) => push(s.id, {
    category: "03_STORY",
    title: s.title || "（無題）",
    body: joinLines([["位置", [s.arc, s.chapter, s.scene].filter(Boolean).join("／")], ["概要", s.summary],
      ["伏線", s.foreshadowing], ["回収予定", s.payoff], ["感情的な目的", s.emotional_purpose], ["制作メモ", s.notes]]),
    status: MIG_STATUS[s.status] || "仮",
    tags: [],
    sourceRefs: [{ type: "manual", label: `旧データ移行（物語）${s.source ? " / " + s.source : ""}` }],
    createdAt: s.updated_at || nowISO(), updatedAt: s.updated_at || nowISO(),
  }, s.characters));

  (db.ideas || []).forEach((i) => push(i.id, {
    category: MIG_IDEA_CAT[i.category] || "01_WORLD",
    title: i.title || "（無題）",
    body: joinLines([[null, i.description], ["判断理由", i.reason]]),
    status: MIG_STATUS[i.status] || "仮",
    tags: [],
    sourceRefs: [{ type: "manual", label: `旧データ移行（アイデア: ${i.category || "その他"}）${i.source ? " / " + i.source : ""}` }],
    createdAt: i.updated_at || nowISO(), updatedAt: i.updated_at || nowISO(),
  }, i.related_items));

  if (created.length) {
    // 旧データの名前参照（relationships / characters / related_items）を相互リンクへ継承
    const findMig = (name) => {
      if (!name) return null;
      const exact = created.find(({ e }) => e.title === name);
      if (exact) return exact.e;
      const part = created.find(({ e }) =>
        (e.title.length >= 2 && name.length >= 2) && (e.title.includes(name) || name.includes(e.title)));
      return part ? part.e : null;
    };
    created.forEach(({ e, relNames }) => {
      (relNames || []).forEach((name) => {
        const other = findMig(name);
        if (!other || other.id === e.id) return;
        if (!relIds(e).includes(other.id)) e.relatedIds.push({ id: other.id, label: null });
        if (!relIds(other).includes(e.id)) other.relatedIds.push({ id: e.id, label: null });
      });
    });
    save();
    setTimeout(() => {
      if (typeof showToast === "function") showToast(`既存データ ${created.length}件を正典に移行し、蝋燭を灯しました`);
    }, 1600);
  }
  try { localStorage.setItem(MIG_FLAG, "1"); } catch (e) { /* noop */ }
}

/* ==================================================================
   seed 質問の初回自動投入（Interview のゼロ発進を防ぐ）
   ================================================================== */
const SEEDQ_FLAG = "cc_seed_loaded_v1";
function autoSeedQuestions() {
  try { if (localStorage.getItem(SEEDQ_FLAG)) return; } catch (e) { return; }
  ensureCanon();
  if (db.questions.length) { try { localStorage.setItem(SEEDQ_FLAG, "1"); } catch (e) { /* noop */ } return; }
  fetch("./seed-questions.sample.json")
    .then((r) => (r.ok ? r.json() : null))
    .then((p) => {
      if (!p || !Array.isArray(p.questions) || !p.questions.length) return;
      let n = 0;
      p.questions.forEach((x) => {
        if (!x || !x.text) return;
        if (!x.id) x.id = newId("seed");
        if (db.questions.some((y) => y.id === x.id)) return;
        db.questions.push(Object.assign({
          text: "", category: "01_WORLD", priority: "中", context: "",
          status: "未回答", answerId: null, origin: "seed", createdAt: nowISO(),
        }, x));
        n++;
      });
      if (!n) return;
      try { localStorage.setItem(SEEDQ_FLAG, "1"); } catch (e) { /* noop */ }
      save();
      render(true);
      if (typeof showToast === "function") showToast(`最初の質問 ${n}件を読み込みました`);
    })
    .catch(() => { /* オフライン時は次回起動時に再試行 */ });
}
setTimeout(autoSeedQuestions, 900);

ensureCanon();
migrateLegacyToCanon();
render();
