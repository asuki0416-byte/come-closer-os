/* COME CLOSER OS — PWA edition.
   React版 (src/) と同じ localStorage キーを共有します。
   クラウド同期: Firebase RTDB（DRIVE FUND と同一DBの come-closer-os/ サブツリー） */
"use strict";

const KEY      = "come-closer-os-db-v1";
const SYNC_KEY = "cc_syncid";
const DB_URL   = "https://drive-fund-default-rtdb.asia-southeast1.firebasedatabase.app";
const CLOUD    = (id) => `${DB_URL}/come-closer-os/users/${id}.json`;

function loadDB() {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const p = JSON.parse(raw);
      if (p.characters && p.story && p.ideas && p.tasks) return p;
    }
  } catch (e) { /* fall through to seed */ }
  return JSON.parse(JSON.stringify(SEED));
}

let db = loadDB();
function save() {
  db._ts = Date.now();
  localStorage.setItem(KEY, JSON.stringify(db));
  scheduleSync();
}

/* ---------- クラウド同期（DRIVE FUND 方式 / syncid 共有で複数デバイス同一データ） ---------- */
function getSyncId() {
  let id = localStorage.getItem(SYNC_KEY);
  if (!id) {
    id = crypto.randomUUID
      ? crypto.randomUUID()
      : "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
          const r = (Math.random() * 16) | 0;
          return (c === "x" ? r : (r & 0x3) | 0x8).toString(16);
        });
    localStorage.setItem(SYNC_KEY, id);
  }
  return id;
}

function setSyncStatus(status) {
  const el = document.getElementById("syncStatus");
  if (!el) return;
  const map = {
    syncing: { text: "同期中…", cls: "syncing" },
    synced:  { text: "☁ 保存済み", cls: "synced" },
    offline: { text: "オフライン", cls: "offline" },
    error:   { text: "同期エラー", cls: "error" },
  };
  const s = map[status];
  if (!s) return;
  el.textContent = s.text;
  el.className = "sync-status " + s.cls;
  if (status === "synced") setTimeout(() => { el.textContent = ""; el.className = "sync-status"; }, 3000);
}

let syncTimer = null;
function scheduleSync() {
  clearTimeout(syncTimer);
  syncTimer = setTimeout(syncToCloud, 800);
}

async function syncToCloud() {
  if (!navigator.onLine) { setSyncStatus("offline"); return; }
  try {
    const res = await fetch(CLOUD(getSyncId()), {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ data: JSON.stringify(db), ts: db._ts || Date.now() }),
    });
    if (!res.ok) throw new Error(res.status);
    setSyncStatus("synced");
  } catch (e) { setSyncStatus("error"); }
}

async function syncFromCloud() {
  if (!navigator.onLine) { setSyncStatus("offline"); return; }
  setSyncStatus("syncing");
  try {
    const res = await fetch(CLOUD(getSyncId()));
    const val = await res.json();
    if (!val) { await syncToCloud(); return; }
    const cloudTs = val.ts || 0;
    const localTs = db._ts || 0;
    if (cloudTs > localTs) {
      const p = JSON.parse(val.data);
      if (p.characters && p.story && p.ideas && p.tasks) {
        db = p;
        localStorage.setItem(KEY, JSON.stringify(db));
        render();
      }
      setSyncStatus("synced");
    } else {
      await syncToCloud();
    }
  } catch (e) { setSyncStatus("error"); }
}

function copySyncId() {
  navigator.clipboard.writeText(getSyncId()).then(() => alert("同期IDをコピーしました。\n別のデバイスの「同期IDを変更」に貼り付けると、同じデータを共有できます。"));
}
function changeSyncId() {
  const cur = getSyncId();
  const v = prompt("同期IDを入力してください。\n（別デバイスでコピーしたIDを貼り付けると、そのデバイスとデータを共有します）", cur);
  if (!v || v.trim() === cur) return;
  localStorage.setItem(SYNC_KEY, v.trim());
  db._ts = 0; // クラウド側を正として取得
  localStorage.setItem(KEY, JSON.stringify(db));
  syncFromCloud();
}
function newId(p) { return p + "-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
function stamp(x) { x.updated_at = new Date().toISOString(); return x; }

function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

/* ---------- ルーティング ---------- */
const PAGES = [
  { hash: "dashboard", label: "Dashboard", jp: "全体状況" },
  { hash: "characters", label: "Characters", jp: "キャラクター" },
  { hash: "story", label: "Story", jp: "物語・章" },
  { hash: "ideas", label: "Ideas", jp: "アイデア" },
  { hash: "tasks", label: "Tasks", jp: "タスク" },
  { hash: "export", label: "AI Export", jp: "AI 出力" },
];

const state = { focus: null, q: "", tab: "すべて" };

function parseHash() {
  const h = (location.hash || "#dashboard").slice(1);
  const [page, focus] = h.split("/");
  return { page: PAGES.some((p) => p.hash === page) ? page : "dashboard", focus: focus || null };
}
function go(page, focus) { location.hash = focus ? `${page}/${focus}` : page; }

/* ---------- ビューポート（モバイルの list⇄detail スタック遷移用） ---------- */
function isMobileView() {
  try { return window.matchMedia("(max-width: 900px)").matches; } catch (e) { return false; }
}
(function watchViewport() {
  try {
    const mq = window.matchMedia("(max-width: 900px)");
    const onChange = () => render(true);
    if (mq.addEventListener) mq.addEventListener("change", onChange);
    else if (mq.addListener) mq.addListener(onChange);
  } catch (e) { /* noop */ }
})();

/* ---------- つながり検索 ---------- */
function findLink(name) {
  let x = db.characters.find((c) => c.name === name || c.name.includes(name));
  if (x) return { page: "characters", id: x.id };
  x = db.story.find((s) => s.title === name || s.title.includes(name));
  if (x) return { page: "story", id: x.id };
  x = db.ideas.find((i) => i.title === name || i.title.includes(name));
  if (x) return { page: "ideas", id: x.id };
  x = db.tasks.find((t) => t.title === name || t.title.includes(name));
  if (x) return { page: "tasks", id: x.id };
  return null;
}

function chips(names) {
  if (!names || !names.length) return '<span class="muted">—</span>';
  return names.map((n) => {
    const t = findLink(n);
    return t
      ? `<button class="chip" onclick="go('${t.page}','${t.id}')">${esc(n)}</button>`
      : `<span class="chip dead" title="未登録の名前（自由タグ）">${esc(n)}</span>`;
  }).join("");
}

const badge = (s) => `<span class="badge b-${esc(s)}">${esc(s)}</span>`;
const field = (k, v) => `<div class="field"><div class="k">${esc(k)}</div><div class="v">${v || "—"}</div></div>`;

/* ---------- 汎用フォームモーダル ---------- */
let modalCtx = null;

function openForm(title, fields, obj, onSave) {
  modalCtx = { fields, obj, onSave };
  const body = fields.map((f) => {
    const val = f.type === "tags" ? (obj[f.key] || []).join("、") : (obj[f.key] ?? "");
    const note = f.type === "tags" ? ' <span class="tag-note">（「、」区切りで複数）</span>' : "";
    let input;
    if (f.type === "textarea") input = `<textarea data-k="${f.key}">${esc(val)}</textarea>`;
    else if (f.type === "select") input = `<select data-k="${f.key}">${f.options.map((o) => `<option ${o === val ? "selected" : ""}>${o}</option>`).join("")}</select>`;
    else input = `<input type="${f.type === "date" ? "date" : "text"}" data-k="${f.key}" value="${esc(val)}">`;
    return `<label>${esc(f.label)}${note}</label>${input}`;
  }).join("");
  document.body.insertAdjacentHTML("beforeend", `
    <div class="modal-bg" id="modal" onclick="if(event.target===this)closeForm()">
      <div class="card modal">
        <div class="row" style="justify-content:space-between;margin-bottom:14px">
          <strong class="serif">${esc(title)}</strong>
          <button class="btn sm" onclick="closeForm()">×</button>
        </div>
        ${body}
        <div class="row" style="justify-content:flex-end;margin-top:20px;gap:10px">
          <button class="btn" onclick="closeForm()">キャンセル</button>
          <button class="btn primary" onclick="submitForm()">保存</button>
        </div>
      </div>
    </div>`);
}

function closeForm() { const m = document.getElementById("modal"); if (m) m.remove(); modalCtx = null; }

function submitForm() {
  const { fields, obj, onSave } = modalCtx;
  const out = { ...obj };
  document.querySelectorAll("#modal [data-k]").forEach((el) => {
    const f = fields.find((x) => x.key === el.dataset.k);
    out[f.key] = f.type === "tags"
      ? el.value.split(/[、,]/).map((s) => s.trim()).filter(Boolean)
      : el.value;
  });
  closeForm();
  onSave(stamp(out));
  save();
  render();
}

function del(kind, id, name) {
  if (!confirm(`「${name}」を削除しますか？`)) return;
  db[kind] = db[kind].filter((x) => x.id !== id);
  save();
  go(parseHash().page);
  render();
}

/* ---------- フィールド定義 ---------- */
const ST = ["採用", "検討中", "保留", "没", "将来"];
const F = {
  characters: [
    { key: "name", label: "名前", type: "text" }, { key: "role", label: "役割", type: "text" },
    { key: "age", label: "年齢", type: "text" },
    { key: "status", label: "ステータス", type: "select", options: ST },
    { key: "appearance", label: "外見", type: "textarea" }, { key: "personality", label: "性格", type: "textarea" },
    { key: "speech_style", label: "口調", type: "textarea" }, { key: "ability", label: "能力", type: "textarea" },
    { key: "trauma", label: "トラウマ / 過去", type: "textarea" }, { key: "desire", label: "望み", type: "textarea" },
    { key: "fear", label: "恐れ", type: "textarea" }, { key: "theme", label: "テーマ", type: "textarea" },
    { key: "relationships", label: "関係性", type: "tags" }, { key: "scenes", label: "登場シーン", type: "tags" },
    { key: "images", label: "関連画像", type: "tags" },
    { key: "source", label: "出典", type: "text" }, { key: "notes", label: "制作メモ", type: "textarea" },
  ],
  story: [
    { key: "title", label: "タイトル", type: "text" }, { key: "arc", label: "アーク（部）", type: "text" },
    { key: "chapter", label: "章", type: "text" }, { key: "scene", label: "シーン", type: "text" },
    { key: "status", label: "ステータス", type: "select", options: ST },
    { key: "summary", label: "概要", type: "textarea" }, { key: "characters", label: "関連キャラクター", type: "tags" },
    { key: "foreshadowing", label: "伏線", type: "textarea" }, { key: "payoff", label: "回収予定", type: "textarea" },
    { key: "emotional_purpose", label: "感情的な目的", type: "textarea" },
    { key: "source", label: "出典", type: "text" }, { key: "notes", label: "制作メモ", type: "textarea" },
  ],
  ideas: [
    { key: "title", label: "タイトル", type: "text" },
    { key: "category", label: "カテゴリ", type: "select", options: ["テーマ", "世界観", "設定", "能力", "キャラクター", "ストーリー", "演出", "販促", "その他"] },
    { key: "status", label: "ステータス", type: "select", options: ST },
    { key: "description", label: "内容", type: "textarea" }, { key: "reason", label: "判断理由", type: "textarea" },
    { key: "related_items", label: "関連項目", type: "tags" }, { key: "source", label: "出典", type: "text" },
  ],
  tasks: [
    { key: "title", label: "タイトル", type: "text" }, { key: "description", label: "内容", type: "textarea" },
    { key: "priority", label: "優先度", type: "select", options: ["高", "中", "低"] },
    { key: "status", label: "ステータス", type: "select", options: ["未着手", "進行中", "完了"] },
    { key: "due_date", label: "締切", type: "date" }, { key: "related_items", label: "関連資料・項目", type: "tags" },
  ],
};

const EMPTY = {
  characters: () => ({ id: newId("chr"), name: "", role: "", age: "", appearance: "", personality: "", speech_style: "", trauma: "", desire: "", fear: "", ability: "", relationships: [], theme: "", status: "検討中", source: "", notes: "", images: [], scenes: [] }),
  story: () => ({ id: newId("sto"), title: "", arc: "", chapter: "", scene: "", summary: "", characters: [], foreshadowing: "", payoff: "", emotional_purpose: "", status: "検討中", source: "", notes: "" }),
  ideas: () => ({ id: newId("ide"), title: "", category: "設定", description: "", status: "検討中", reason: "", related_items: [], source: "" }),
  tasks: () => ({ id: newId("tsk"), title: "", description: "", priority: "中", status: "未着手", due_date: "", related_items: [] }),
};

function addNew(kind) {
  const labels = { characters: "キャラクター追加", story: "章 / シーン追加", ideas: "アイデア追加", tasks: "タスク追加" };
  const item = EMPTY[kind]();
  openForm(labels[kind], F[kind], item, (v) => { db[kind].unshift(v); go(parseHash().page, v.id); });
}
function editItem(kind, id) {
  const item = db[kind].find((x) => x.id === id);
  openForm("編集", F[kind], item, (v) => { db[kind] = db[kind].map((x) => (x.id === id ? v : x)); });
}

/* ---------- シェル部品（アイコン・ドロワーナビ） ---------- */
const FLAME_GLYPH = `<svg class="hflame" width="9" height="13" viewBox="0 0 9 13" aria-hidden="true" style="vertical-align:-1px"><path d="M4.5.6C4.9 2.8 8 4.4 8 7.6a3.5 3.5 0 1 1-7 0C1 5.5 2.6 4.5 3 3c.6 1 1.2 1.5 1.1 2.6C5.1 4.6 4.5 2.4 4.5.6Z" fill="#e8a54b"/></svg>`;
const GEAR_ICON = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="3.1"/><path d="M12 2.6v2.8M12 18.6v2.8M2.6 12h2.8M18.6 12h2.8M5.3 5.3l2 2M16.7 16.7l2 2M18.7 5.3l-2 2M7.3 16.7l-2 2"/></svg>`;
const NAV_ICON = `<svg width="18" height="14" viewBox="0 0 18 14" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" fill="none" aria-hidden="true"><path d="M1 1h16M1 7h16M1 13h16"/></svg>`;

function toggleNav() { document.body.classList.toggle("navopen"); }
function closeNav() { document.body.classList.remove("navopen"); }
function openSettingsSafe() {
  if (typeof openWbSettings === "function") openWbSettings();
}

/* ---------- ページ描画 ---------- */

function pageDashboard() {
  const all = [
    ...db.characters.map((x) => ({ kind: "キャラ", page: "characters", id: x.id, title: x.name, status: x.status, u: x.updated_at, note: x.notes })),
    ...db.story.map((x) => ({ kind: "物語", page: "story", id: x.id, title: x.title, status: x.status, u: x.updated_at, note: x.notes })),
    ...db.ideas.map((x) => ({ kind: "アイデア", page: "ideas", id: x.id, title: x.title, status: x.status, u: x.updated_at, note: x.reason })),
    ...db.tasks.map((x) => ({ kind: "タスク", page: "tasks", id: x.id, title: x.title, status: x.status, u: x.updated_at, note: x.description })),
  ];
  const n = (s) => all.filter((x) => x.status === s).length;
  const recent = [...all].sort((a, b) => (b.u || "").localeCompare(a.u || "")).slice(0, 6);
  const undecided = all.filter((x) => x.status === "検討中" || x.status === "保留" || /未決|未定|要検討/.test(x.note || "")).slice(0, 8);
  const conflicts = all.filter((x) => /整合|矛盾|重複しない|両立/.test(x.note || ""));
  const ptasks = db.tasks.filter((t) => t.status !== "完了")
    .sort((a, b) => "高中低".indexOf(a.priority) - "高中低".indexOf(b.priority)).slice(0, 5);

  const li = (x) => `<div class="row" style="margin-bottom:10px;font-size:13px">
      <span class="badge">${x.kind}</span>
      <a class="plain" href="#${x.page}/${x.id}" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(x.title)}</a>
      <span style="margin-left:auto">${badge(x.status)}</span></div>`;

  /* ヒーロー（洞窟・ストリーク・今日の一問・AIアドバイザー）は各拡張ファイルが前置。
     ここでは詳細情報を折り畳みで提供し、全体をモバイル2〜2.5画面以内に収める。 */
  const acc = (title, count, body, open) => `
    <details class="card acc"${open ? " open" : ""}>
      <summary>${esc(title)}${count != null ? `<span class="acc-n">${count}</span>` : ""}</summary>
      <div class="acc-body">${body}</div>
    </details>`;
  const stats = `<div class="stat-strip">
      <div class="si"><div class="n serif" style="color:#93b4f5">${n("採用")}</div><div class="l">採用済み設定</div></div>
      <div class="si"><div class="n serif" style="color:var(--gold)">${n("保留") + n("検討中")}</div><div class="l">検討中・保留</div></div>
      <div class="si"><div class="n serif" style="color:var(--ember)">${n("没")}</div><div class="l">没案</div></div>
      <div class="si"><div class="n serif" style="color:#c4a7f5">${n("将来")}</div><div class="l">将来使う案</div></div>
    </div>`;
  return `
    ${acc("統計サマリ", null, stats)}
    ${acc("最近更新した項目", recent.length, recent.map(li).join("") || '<span class="muted">なし</span>')}
    ${acc("優先タスク", ptasks.length,
      ptasks.map((t) => `<div class="row" style="margin-bottom:10px;font-size:13px">${badge(t.priority)}<a class="plain" href="#tasks/${t.id}">${esc(t.title)}</a><span class="muted" style="margin-left:auto;font-size:11px">${esc(t.due_date)}</span></div>`).join("") || '<span class="muted">なし</span>')}
    ${acc("未決事項", undecided.length, undecided.map(li).join("") || '<span class="muted">なし</span>')}
    ${(() => {
      const openCfl = (db.conflicts || []).filter((c) => c.status === "未解決");
      const body = `
        ${openCfl.length ? `<div style="margin-bottom:10px;font-size:12px">
          <span class="badge b-未解決">未解決の矛盾 ${openCfl.length}</span>
          ${openCfl.slice(0, 5).map((c) => `<div style="margin-top:8px"><a class="plain" href="#conflicts/${c.id}">${esc(c.title)}</a></div>`).join("")}
        </div>` : ""}
        ${conflicts.map((x) => `<div style="margin-bottom:10px;font-size:13px"><a class="plain" href="#${x.page}/${x.id}">${esc(x.title)}</a><div class="muted clamp2" style="font-size:11px;margin-top:2px">${esc(x.note)}</div></div>`).join("")
          || (openCfl.length ? "" : '<span class="muted">候補なし</span>')}
        <div style="margin-top:6px"><a class="plain" href="#conflicts" style="font-size:11px;color:#93b4f5">Conflicts ページで裁定・正式登録 →</a></div>`;
      return acc("矛盾・整合チェック候補", conflicts.length + openCfl.length, body);
    })()}`;
}

function pageCharacters(focus) {
  const sel = db.characters.find((c) => c.id === focus);
  const list = db.characters.filter((c) => !state.q || [c.name, c.role, c.theme, c.notes, c.ability].join(" ").includes(state.q));
  if (db.characters.length === 0) {
    return `
    <div class="phead"><div><h1 class="serif">Characters</h1><div class="sub">登場人物・存在 0件</div></div>
      <button class="btn primary" onclick="addNew('characters')">＋ キャラクター追加</button></div>
    <div class="card" style="padding:32px 20px;text-align:center">
      <div class="muted" style="font-size:12px;line-height:2;margin-bottom:14px">
        まだ誰もいない。最初の一人を招き入れましょう。<br>
        典型的なキャラクター例：主人公・ヒロイン・敵対者。</div>
      <button class="btn sm primary" onclick="addNew('characters')">＋ キャラクター追加</button>
    </div>`;
  }
  return `
    <div class="phead"><div><h1 class="serif">Characters</h1><div class="sub">登場人物・存在 ${db.characters.length}件</div></div>
      <button class="btn primary" onclick="addNew('characters')">＋ キャラクター追加</button></div>
    <input style="max-width:280px;margin-bottom:16px" placeholder="名前・役割・テーマで検索…" value="${esc(state.q)}" oninput="state.q=this.value;render(true)">
    <div class="grid2">
      <div class="stack">
        ${list.map((c) => `
          <button class="list-item ${sel && sel.id === c.id ? "sel card" : ""}" onclick="go('characters','${c.id}')">
            <div class="row">
              <div style="width:38px;height:38px;border-radius:50%;background:var(--deep);border:1px solid var(--line);display:flex;align-items:center;justify-content:center" class="serif">${esc(c.name.slice(0, 1) || "？")}</div>
              <div style="min-width:0"><div style="font-weight:600">${esc(c.name)}</div><div class="muted" style="font-size:11px">${esc(c.role)}</div></div>
              <span style="margin-left:auto">${badge(c.status)}</span>
            </div>
          </button>`).join("") || '<p class="muted">該当なし</p>'}
      </div>
      <div>${sel ? `
        <div class="card" style="padding:22px">
          <div class="row" style="justify-content:space-between;align-items:flex-start;margin-bottom:16px">
            <div><h2 class="serif" style="font-size:19px">${esc(sel.name)}</h2><div class="muted" style="font-size:12px;margin-top:4px">${esc(sel.role)}・${esc(sel.age)}</div></div>
            <div class="row">${badge(sel.status)}
              <button class="btn sm" onclick="editItem('characters','${sel.id}')">編集</button>
              <button class="btn sm danger" onclick="del('characters','${sel.id}','${esc(sel.name)}')">削除</button></div>
          </div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:4px 16px">
            ${field("外見", esc(sel.appearance))}${field("性格", esc(sel.personality))}
            ${field("口調", esc(sel.speech_style))}${field("能力", esc(sel.ability))}
            ${field("トラウマ / 過去", esc(sel.trauma))}${field("望み", esc(sel.desire))}
            ${field("恐れ", esc(sel.fear))}${field("テーマ", esc(sel.theme))}
          </div>
          ${field("関係性", chips(sel.relationships))}
          ${field("登場シーン", chips(sel.scenes))}
          ${field("関連画像", esc(sel.images.join(" / ")) || "未登録")}
          ${field("出典", esc(sel.source))}${field("制作メモ", esc(sel.notes))}
        </div>` : (isMobileView() ? "" : '<div class="card" style="padding:40px;text-align:center"><span class="muted">左の一覧からキャラクターを選択</span></div>')}
      </div>
    </div>`;
}

function pageStory(focus) {
  const sel = db.story.find((s) => s.id === focus);
  const filtered = db.story.filter((s) => !state.q || [s.title, s.summary, s.arc, s.chapter, s.notes].join(" ").includes(state.q));
  const arcs = {};
  filtered.forEach((s) => { (arcs[s.arc || "（アーク未設定）"] ||= []).push(s); });
  return `
    <div class="phead"><div><h1 class="serif">Story</h1><div class="sub">章・シーン・伏線の管理 ${db.story.length}件</div></div>
      <button class="btn primary" onclick="addNew('story')">＋ 章 / シーン追加</button></div>
    <input style="max-width:280px;margin-bottom:16px" placeholder="タイトル・概要で検索…" value="${esc(state.q)}" oninput="state.q=this.value;render(true)">
    <div class="grid2">
      <div>
        ${Object.entries(arcs).map(([arc, items]) => `
          <div style="margin-bottom:22px">
            <div class="serif" style="font-size:12px;letter-spacing:.15em;color:var(--gold);margin-bottom:8px">${esc(arc)}</div>
            <div class="stack" style="border-left:1px solid var(--line);padding-left:14px">
              ${items.map((s) => `
                <button class="list-item ${sel && sel.id === s.id ? "sel" : ""}" onclick="go('story','${s.id}')">
                  <div class="row"><span class="badge">${esc(s.chapter)}</span>
                    <span style="font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(s.title)}</span>
                    <span style="margin-left:auto">${badge(s.status)}</span></div>
                  <div class="muted clamp2" style="font-size:11px;margin-top:6px">${esc(s.summary)}</div>
                </button>`).join("")}
            </div>
          </div>`).join("")}
      </div>
      <div>${sel ? `
        <div class="card" style="padding:22px">
          <div class="row" style="justify-content:space-between;align-items:flex-start;margin-bottom:16px">
            <div><div style="font-size:11px;color:var(--gold);letter-spacing:.1em">${esc(sel.arc)}／${esc(sel.chapter)}／${esc(sel.scene)}</div>
              <h2 class="serif" style="font-size:17px;margin-top:6px">${esc(sel.title)}</h2></div>
            <div class="row">${badge(sel.status)}
              <button class="btn sm" onclick="editItem('story','${sel.id}')">編集</button>
              <button class="btn sm danger" onclick="del('story','${sel.id}','${esc(sel.title)}')">削除</button></div>
          </div>
          ${field("概要", esc(sel.summary))}
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:4px 16px">
            ${field("伏線", esc(sel.foreshadowing))}${field("回収予定", esc(sel.payoff))}
          </div>
          ${field("感情的な目的（感情曲線）", esc(sel.emotional_purpose))}
          ${field("関連キャラクター", chips(sel.characters))}
          ${field("出典", esc(sel.source))}${field("制作メモ", esc(sel.notes))}
        </div>` : (isMobileView() ? "" : '<div class="card" style="padding:40px;text-align:center"><span class="muted">左の一覧から章・シーンを選択</span></div>')}
      </div>
    </div>`;
}

function pageIdeas(focus) {
  const sel = db.ideas.find((i) => i.id === focus);
  const tabs = ["すべて", ...ST];
  const list = db.ideas.filter((i) =>
    (state.tab === "すべて" || i.status === state.tab) &&
    (!state.q || [i.title, i.description, i.category, i.reason].join(" ").includes(state.q)));

  const detail = sel ? `
        <div class="card" style="padding:22px">
          <div class="row" style="justify-content:space-between;align-items:flex-start;margin-bottom:16px;flex-wrap:wrap;gap:8px">
            <div><div style="font-size:11px;color:var(--gold);letter-spacing:.1em">${esc(sel.category)}</div>
              <h2 class="serif" style="font-size:17px;margin-top:6px">${esc(sel.title)}</h2></div>
            <div class="row">${badge(sel.status)}
              <button class="btn sm" onclick="editItem('ideas','${sel.id}')">編集</button>
              <button class="btn sm danger" onclick="del('ideas','${sel.id}','${esc(sel.title)}')">削除</button></div>
          </div>
          ${field("内容", esc(sel.description))}${field("判断理由", esc(sel.reason))}
          ${field("関連項目", chips(sel.related_items))}${field("出典", esc(sel.source))}
        </div>` : "";

  /* モバイル: 選択時は詳細のみのスタック遷移（#ideas に戻る） */
  if (isMobileView() && sel) {
    return `
    <div class="phead"><div>
      <a class="plain muted" href="#ideas" style="font-size:12px">← アイデア一覧へ</a>
      <h1 class="serif" style="margin-top:6px;font-size:18px">Ideas</h1></div></div>
    ${detail}`;
  }

  const zero = db.ideas.length === 0 ? `
      <div class="card" style="padding:32px 20px;text-align:center">
        <div class="muted" style="font-size:12px;line-height:2;margin-bottom:14px">
          アイデアはまだありません。Intake に書き溜めた内容が、整理の中でアイデアとして分類されます。</div>
        <div class="row" style="justify-content:center;gap:10px;flex-wrap:wrap">
          <button class="btn sm primary" onclick="addNew('ideas')">＋ アイデア追加</button>
          <button class="btn sm" onclick="go('intake')">Intake で書き溜める</button>
        </div>
      </div>` : "";

  const listHtml = `
      <div class="idea-grid">
        ${list.map((i) => `
          <button class="list-item ${sel && sel.id === i.id ? "sel" : ""}" onclick="go('ideas','${i.id}')">
            <div class="row" style="margin-bottom:8px"><span class="badge">${esc(i.category)}</span><span style="margin-left:auto">${badge(i.status)}</span></div>
            <div style="font-weight:600;line-height:1.4">${esc(i.title)}</div>
            <div class="muted clamp2" style="font-size:11px;margin-top:6px">${esc(i.description)}</div>
          </button>`).join("") || '<p class="muted">該当なし</p>'}
      </div>`;

  return `
    <div class="phead"><div><h1 class="serif">Ideas</h1><div class="sub">採用 / 検討中 / 保留 / 没 / 将来 — 全${db.ideas.length}件</div></div>
      <button class="btn primary" onclick="addNew('ideas')">＋ アイデア追加</button></div>
    <div class="row" style="flex-wrap:wrap;margin-bottom:16px;gap:8px">
      ${tabs.map((t) => `<button class="chip ${state.tab === t ? "" : "dead"}" style="cursor:pointer${state.tab === t ? ";border-color:var(--ember);color:var(--ink);background:rgba(193,18,31,.2)" : ""}" onclick="state.tab='${t}';render(true)">${t} ${t === "すべて" ? db.ideas.length : db.ideas.filter((i) => i.status === t).length}</button>`).join("")}
      <input style="max-width:220px;margin-left:auto" placeholder="検索…" value="${esc(state.q)}" oninput="state.q=this.value;render(true)">
    </div>
    ${zero || (sel
      ? `<div class="grid2" style="grid-template-columns:1.2fr 1fr"><div>${listHtml}</div><div>${detail}</div></div>`
      : listHtml)}`;
}

function moveTaskTo(id, status) {
  const t = db.tasks.find((x) => x.id === id);
  if (!t || t.status === status) return;
  t.status = status; stamp(t); save(); render(true);
}

/* 真光静会端末のカンバン呼称（データ上のステータス値は従来のまま） */
const KANBAN_JP = { "未着手": "未召集", "進行中": "潜行中", "完了": "帰還" };

function pageTasks(focus) {
  const sel = db.tasks.find((t) => t.id === focus);
  const cols = ["未着手", "進行中", "完了"];
  const today = new Date().toISOString().slice(0, 10);
  return `
    <div class="phead"><div><h1 class="serif">Tasks</h1><div class="sub">制作TODO ${db.tasks.filter((t) => t.status !== "完了").length}件が未完了</div></div>
      <button class="btn primary" onclick="addNew('tasks')">＋ タスク追加</button></div>
    <div class="grid3" style="margin-bottom:20px">
      ${cols.map((col) => {
        const items = db.tasks.filter((t) => t.status === col)
          .sort((a, b) => "高中低".indexOf(a.priority) - "高中低".indexOf(b.priority));
        return `<div class="kanban-col">
          <div class="row" style="justify-content:space-between;padding:0 4px;margin-bottom:10px">
            <span class="serif" style="font-size:12px;letter-spacing:.15em;color:var(--dim)">${KANBAN_JP[col] || col}<small style="font-size:9px;letter-spacing:.05em;opacity:.55;margin-left:5px">${col}</small></span>
            <span class="muted" style="font-size:11px">${items.length}</span></div>
          <div class="stack">
            ${items.map((t) => {
              const od = t.status !== "完了" && t.due_date && t.due_date < today;
              return `<div class="list-item ${sel && sel.id === t.id ? "sel" : ""}" onclick="go('tasks','${t.id}')" style="cursor:pointer">
                <div class="row">${badge(t.priority)}${t.due_date ? `<span style="font-size:10px;color:${od ? "var(--ember)" : "var(--dim)"}">〆 ${esc(t.due_date)}${od ? " 期限超過" : ""}</span>` : ""}</div>
                <div style="font-weight:600;margin-top:8px;line-height:1.4">${esc(t.title)}</div>
                <div class="row" style="margin-top:10px">
                  <select class="task-move" onclick="event.stopPropagation()"
                    onchange="event.stopPropagation();moveTaskTo('${t.id}',this.value)">
                    ${cols.map((c) => `<option value="${c}" ${c === col ? "selected" : ""}>${KANBAN_JP[c] || c}</option>`).join("")}
                  </select>
                </div></div>`;
            }).join("") || '<p class="muted" style="font-size:11px;padding:4px">なし</p>'}
          </div></div>`;
      }).join("")}
    </div>
    ${sel ? `<div class="card" style="padding:22px">
      <div class="row" style="justify-content:space-between;align-items:flex-start;margin-bottom:14px">
        <h2 class="serif" style="font-size:17px">${esc(sel.title)}</h2>
        <div class="row">${badge(sel.priority)}${badge(sel.status)}
          <button class="btn sm" onclick="editItem('tasks','${sel.id}')">編集</button>
          <button class="btn sm danger" onclick="del('tasks','${sel.id}','${esc(sel.title)}')">削除</button></div>
      </div>
      ${field("内容", esc(sel.description))}
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:16px">
        ${field("締切", esc(sel.due_date))}${field("関連資料・項目", chips(sel.related_items))}
      </div></div>` : ""}`;
}

/* ---------- AI Export ---------- */
const EXPORT_KINDS = [
  { key: "overview", label: "プロジェクト概要", desc: "AIに作品を説明する導入用" },
  { key: "characters", label: "キャラ設定", desc: "全キャラクターの完全版" },
  { key: "world", label: "世界観設定", desc: "世界観・設定・能力・テーマ" },
  { key: "bible", label: "ストーリーBible", desc: "構成＋キャラ＋世界観の完全版" },
  { key: "prompts", label: "画像生成プロンプト", desc: "キャラ別プロンプト集" },
  { key: "json", label: "JSON（全データ）", desc: "バックアップ / インポート用" },
];
state.exportKind = "overview";

function buildExport(kind) {
  const line = "\n\n---\n\n";
  const header = `# COME CLOSER CREATIONS\n\n> 長編創作IP「COME CLOSER」のプロジェクトデータ出力（COME CLOSER OS より生成 / ${new Date().toLocaleDateString("ja-JP")}）\n`;
  const charBlock = (full) => db.characters.map((c) => {
    const base = `## ${c.name}（${c.role}）\n- 年齢: ${c.age}\n- ステータス: ${c.status}\n- 外見: ${c.appearance}\n- 性格: ${c.personality}\n- 口調: ${c.speech_style}\n- 能力: ${c.ability}`;
    const deep = `\n- トラウマ/過去: ${c.trauma}\n- 望み: ${c.desire}\n- 恐れ: ${c.fear}\n- テーマ: ${c.theme}\n- 関係性: ${c.relationships.join("、") || "—"}\n- 登場シーン: ${(c.scenes || []).join("、") || "—"}\n- メモ: ${c.notes}`;
    return full ? base + deep : base;
  }).join("\n\n");
  const storyBlock = db.story.map((s) =>
    `## ${s.title}\n- ${s.arc}／${s.chapter}／${s.scene}（${s.status}）\n- 概要: ${s.summary}\n- 関連キャラ: ${s.characters.join("、") || "—"}\n- 伏線: ${s.foreshadowing}\n- 回収予定: ${s.payoff}\n- 感情的な目的: ${s.emotional_purpose}\n- メモ: ${s.notes}`).join("\n\n");
  const worldBlock = db.ideas
    .filter((i) => ["世界観", "設定", "能力", "テーマ"].includes(i.category) && i.status !== "没")
    .map((i) => `## ${i.title}（${i.category}／${i.status}）\n${i.description}\n- 判断理由: ${i.reason}\n- 関連: ${i.related_items.join("、") || "—"}`).join("\n\n");

  switch (kind) {
    case "overview":
      return header + line + `## 作品概要\n- タイトル: COME CLOSER\n- 形式: 長編（将来的に小説・漫画・アニメ・映画・ゲーム・音楽・MV・グッズ展開を想定）\n- 中心テーマ: 忘却は救済か冒涜か → 「あなたにとっての愛の形は何か」\n- トーン: 現代ホラー×昭和的ホラーの融合。宗教的・夢・記憶・死の雰囲気。\n\n## 数値サマリー\n- キャラクター: ${db.characters.length}件\n- ストーリー項目: ${db.story.length}件\n- アイデア: ${db.ideas.length}件\n- タスク: ${db.tasks.length}件\n\n## 主要キャラクター（要約）\n\n` + charBlock(false);
    case "characters": return header + line + `# キャラクター設定（全${db.characters.length}件）\n\n` + charBlock(true);
    case "world": return header + line + "# 世界観・設定資料\n\n" + worldBlock;
    case "bible": return header + line + "# ストーリーBible\n\n## テーマ\n忘却は救済か冒涜か → 「あなたにとっての愛の形は何か」\n\n## 構成\n\n" + storyBlock + line + "# キャラクター\n\n" + charBlock(true) + line + "# 世界観・ルール\n\n" + worldBlock;
    case "prompts":
      return header + line + "# 画像生成プロンプト（キャラクター別）\n\n共通スタイル: dark atmospheric Japanese horror-fantasy, deep blue and black palette with crimson accents, religious and dreamlike mood, cinematic lighting\n\n" +
        db.characters.filter((c) => c.status !== "没").map((c) =>
          `## ${c.name}\n\`\`\`\n${c.name} (${c.role}), ${c.age}. ${c.appearance || "外見未設定"} 雰囲気: ${c.theme || c.personality}. dark atmospheric Japanese horror-fantasy, deep blue and black palette with crimson accents, cinematic lighting --ar 2:3\n\`\`\``).join("\n\n");
    case "json": return JSON.stringify(db, null, 2);
  }
}

function copyExport() {
  navigator.clipboard.writeText(buildExport(state.exportKind)).then(() => alert("コピーしました"));
}
function downloadExport() {
  const ext = state.exportKind === "json" ? "json" : "md";
  const blob = new Blob([buildExport(state.exportKind)], { type: "text/plain;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `come-closer-${state.exportKind}.${ext}`;
  a.click();
  URL.revokeObjectURL(a.href);
}
function importJson(input) {
  const file = input.files && input.files[0];
  if (!file) return;
  const r = new FileReader();
  r.onload = () => {
    try {
      const p = JSON.parse(String(r.result));
      if (p.characters && p.story && p.ideas && p.tasks) {
        if (!confirm("現在の全データをインポート内容で上書きします。よろしいですか？")) return;
        db = p; save(); render(); alert("インポートしました。");
      }
      else alert("形式が不正です。characters / story / ideas / tasks を含むJSONを指定してください。");
    } catch (e) { alert("JSONの解析に失敗しました。"); }
  };
  r.readAsText(file);
}
function resetSeed() {
  if (!confirm("全データを初期サンプルに戻します。よろしいですか？")) return;
  db = JSON.parse(JSON.stringify(SEED)); save(); render();
}

function pageExport() {
  return `
    <div class="phead"><div><h1 class="serif">AI Export</h1><div class="sub">現在の全データを、AIに渡すためのテキスト形式で出力</div></div></div>
    <div class="grid3" style="margin-bottom:18px">
      ${EXPORT_KINDS.map((k) => `
        <button class="list-item ${state.exportKind === k.key ? "sel" : ""}" onclick="state.exportKind='${k.key}';render(true)">
          <div style="font-weight:600">${k.label}</div>
          <div class="muted" style="font-size:11px;margin-top:4px">${k.desc}</div>
        </button>`).join("")}
    </div>
    <div class="row" style="flex-wrap:wrap;margin-bottom:14px;gap:10px">
      <button class="btn primary" onclick="copyExport()">クリップボードにコピー</button>
      <button class="btn" onclick="downloadExport()">ファイルとして保存</button>
      <span style="margin-left:auto"></span>
      <label class="btn" style="margin:0;display:inline-block">JSONインポート<input type="file" accept=".json" style="display:none" onchange="importJson(this)"></label>
      <button class="btn danger" onclick="resetSeed()">シードに初期化</button>
    </div>
    <pre class="card export">${esc(buildExport(state.exportKind))}</pre>
    <div class="card" style="padding:18px;margin-top:18px">
      <div class="k serif" style="font-size:12px;color:var(--dim);letter-spacing:.15em;margin-bottom:10px">クラウド同期</div>
      <div class="muted" style="font-size:12px;line-height:1.8;margin-bottom:12px">
        データは同期IDごとにクラウド保存されます。Mac と iPhone で同じ同期IDを設定すると、両方で同じデータが使えます。<br>
        現在の同期ID: <code style="font-size:11px;color:var(--gold)">${esc(getSyncId())}</code>
      </div>
      <div class="row" style="flex-wrap:wrap;gap:10px">
        <button class="btn" onclick="copySyncId()">同期IDをコピー</button>
        <button class="btn" onclick="changeSyncId()">同期IDを変更（他デバイスと共有）</button>
        <button class="btn" onclick="syncFromCloud()">今すぐ同期</button>
      </div>
    </div>`;
}

/* ---------- シェル ---------- */
function brandSubline() {
  /* 飾り文言の代わりに v1.0 メーターを常設（cavern.js 読込前は従来文言） */
  if (typeof v1Progress === "function") {
    try { return `BIBLE v1.0 まで — ${v1Progress().pct}%`; } catch (e) { /* fall through */ }
  }
  return "CREATIONS — SINGLE SOURCE OF TRUTH";
}

function render(keepScroll) {
  const { page, focus } = parseHash();
  const sc = keepScroll ? window.scrollY : 0;
  closeNav();
  document.getElementById("app").innerHTML = `
    <div class="mhead">
      <button class="mbtn" onclick="toggleNav()" aria-label="メニューを開く">${NAV_ICON}</button>
      <span class="serif mtitle">${FLAME_GLYPH}COME CLOSER<em>&nbsp;OS</em></span>
      <button class="mbtn gear" onclick="openSettingsSafe()" aria-label="設定">${GEAR_ICON}</button>
    </div>
    <div class="nav-bd" onclick="closeNav()"></div>
    <aside>
      <div class="brand"><div class="t serif">COME<br>CLOSER<em> OS</em> ${FLAME_GLYPH}</div>
        <div class="s">${esc(brandSubline())}</div>
        <button class="gearbtn" onclick="openSettingsSafe()" aria-label="設定">${GEAR_ICON}</button></div>
      <nav>
        ${PAGES.map((p) => `<a href="#${p.hash}" onclick="closeNav()" class="${page === p.hash ? "active" : ""}"><span class="en">${p.label}</span><small>${p.jp}</small></a>`).join("")}
      </nav>
      <div class="sync-status" id="syncStatus"></div>
      <div class="foot">真光静会 内部端末 v1.0-beta<br>PWA版（ホーム画面に追加可）<br>クラウド同期: AI Export ページ</div>
    </aside>
    <main class="${keepScroll ? "" : "pfade"}">
      ${page === "dashboard" ? pageDashboard()
        : page === "characters" ? pageCharacters(focus)
        : page === "story" ? pageStory(focus)
        : page === "ideas" ? pageIdeas(focus)
        : page === "tasks" ? pageTasks(focus)
        : (typeof EXT_PAGES !== "undefined" && EXT_PAGES[page]) ? EXT_PAGES[page](focus)
        : pageExport()}
    </main>`;
  if (keepScroll) window.scrollTo(0, sc);
}

window.addEventListener("hashchange", () => {
  /* ページ遷移時、居座り系オーバーレイは自動 dismiss（今日の一問の旧モーダル・画像ビューア） */
  ["ccDaily", "imgViewer"].forEach((id) => { const el = document.getElementById(id); if (el) el.remove(); });
  render();
});
document.addEventListener("visibilitychange", () => { if (!document.hidden) syncFromCloud(); });
window.addEventListener("online", () => syncFromCloud());
render();
syncFromCloud();
