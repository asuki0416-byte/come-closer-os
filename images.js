/* COME CLOSER OS — 画像資料庫 (images.js)  Phase 5
   docs/ (PWA) 用。dive.js の後に読み込むこと。
   - 画像バイナリ: IndexedDB「cc-os-images」（originals / thumbs の2ストア）
   - メタデータ: db.images 配列（localStorage + Firebase 同期。バイナリは同期しない）
   - サムネイル: Canvas で長辺320px・JPEG品質0.8
   - 双方向リンク: Character / Story / Canon(世界観) / Idea / Task と相互参照
   - AI Export: 外部AIに渡す定型説明文の生成（#export ページに「画像資料」タブ追加）
   会員用端末の体裁: 図録・資料写本の保管庫。 */
"use strict";

/* ---------- 定数 ---------- */
const IMG_CATS = ["キャラ参考", "背景", "構図", "表紙案", "生成AI画像", "参考", "SNS素材", "その他"];
const IMG_STATUS = ["採用", "保留", "没", "参考", "最終版"];
const IMG_TAG_SUGGEST = ["大河", "亜弥", "紗綾香", "寺", "DREAM DIVE", "解奪", "表紙", "キャラデザ", "構図参考", "SNS素材"];
const IMG_MIME_OK = /^image\/(jpeg|png|webp)$/;
const IMG_EXT_OK = /\.(jpe?g|png|webp)$/i;
const IMG_THUMB_LONG = 320;
const IMG_SEED_FLAG = "cc_images_seed_v1";

Object.assign(state, { imgCat: "すべて", imgStatus: "すべて", imgTag: "すべて", imgQ: "" });

/* ---------- メタデータ ---------- */
function emptyImageMeta(id) {
  return {
    id: id || newId("img"), title: "", category: "その他", status: "参考",
    tags: [], relatedChars: [], relatedStories: [], relatedWorld: [],
    relatedIdeas: [], relatedTasks: [], relatedMarketing: [], relatedThemes: [],
    description: "", prompt: "", negativePrompt: "", revisionNotes: "",
    source: "", aiAnalysis: "", relatedLinks: [],
    mime: "", width: 0, height: 0, size: 0, placeholder: false,
    createdAt: nowISO(), updatedAt: nowISO(),
  };
}

function ensureImages() {
  db.images = Array.isArray(db.images) ? db.images : [];
  // 旧同期データ等でフィールドが欠けていても落ちないように補完
  db.images.forEach((m) => {
    ["tags", "relatedChars", "relatedStories", "relatedWorld", "relatedIdeas",
     "relatedTasks", "relatedMarketing", "relatedThemes", "relatedLinks"]
      .forEach((k) => { if (!Array.isArray(m[k])) m[k] = []; });
  });
}
function findImage(id) { ensureImages(); return db.images.find((m) => m.id === id); }

/* ---------- IndexedDB（cc-os-images: originals / thumbs） ---------- */
const IMG_DB = "cc-os-images";

function imgIdbOpen() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") { reject(new Error("IndexedDB unavailable")); return; }
    const req = indexedDB.open(IMG_DB, 1);
    req.onupgradeneeded = () => {
      const idb = req.result;
      if (!idb.objectStoreNames.contains("originals")) idb.createObjectStore("originals", { keyPath: "id" });
      if (!idb.objectStoreNames.contains("thumbs")) idb.createObjectStore("thumbs", { keyPath: "id" });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function imgIdbPut(store, rec) {
  return imgIdbOpen().then((idb) => new Promise((resolve) => {
    const tx = idb.transaction(store, "readwrite");
    tx.objectStore(store).put(rec);
    tx.oncomplete = () => { idb.close(); resolve(true); };
    tx.onerror = () => { idb.close(); resolve(false); };
  })).catch(() => false);
}

function imgIdbGet(store, id) {
  return imgIdbOpen().then((idb) => new Promise((resolve) => {
    const tx = idb.transaction(store, "readonly");
    const req = tx.objectStore(store).get(id);
    req.onsuccess = () => { idb.close(); resolve(req.result || null); };
    req.onerror = () => { idb.close(); resolve(null); };
  })).catch(() => null);
}

function imgIdbDelete(id) {
  return imgIdbOpen().then((idb) => new Promise((resolve) => {
    const tx = idb.transaction(["originals", "thumbs"], "readwrite");
    tx.objectStore("originals").delete(id);
    tx.objectStore("thumbs").delete(id);
    tx.oncomplete = () => { idb.close(); resolve(true); };
    tx.onerror = () => { idb.close(); resolve(false); };
  })).catch(() => false);
}

/* ---------- Blob URL キャッシュ ---------- */
const imgUrlCache = new Map(); // "store:id" -> objectURL

function imgCacheUrl(store, id, blob) {
  const key = store + ":" + id;
  if (imgUrlCache.has(key)) return imgUrlCache.get(key);
  const url = URL.createObjectURL(blob);
  imgUrlCache.set(key, url);
  return url;
}
function imgUncache(id) {
  ["originals:" + id, "thumbs:" + id].forEach((key) => {
    const url = imgUrlCache.get(key);
    if (url) { try { URL.revokeObjectURL(url); } catch (e) { /* noop */ } imgUrlCache.delete(key); }
  });
}

/* ---------- 画像処理（読み込み・サムネイル生成） ---------- */
function imgCanvasBlob(canvas, type, q) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("toBlob失敗"))), type, q);
  });
}

function imgReadFile(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const im = new Image();
    im.onload = () => resolve({ im, url });
    im.onerror = () => { URL.revokeObjectURL(url); reject(new Error("画像を読み込めませんでした")); };
    im.src = url;
  });
}

async function imgMakeThumb(im) {
  const w0 = im.naturalWidth || im.width, h0 = im.naturalHeight || im.height;
  const scale = Math.min(1, IMG_THUMB_LONG / Math.max(w0, h0));
  const w = Math.max(1, Math.round(w0 * scale)), h = Math.max(1, Math.round(h0 * scale));
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#07070c";
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(im, 0, 0, w, h);
  const blob = await imgCanvasBlob(c, "image/jpeg", 0.8);
  return { blob, width: w, height: h };
}

function imgFileOk(f) {
  return IMG_MIME_OK.test(f.type || "") || (!f.type && IMG_EXT_OK.test(f.name || ""));
}

/* ---------- アップロード ---------- */
async function imgHandleFiles(fileList) {
  ensureImages();
  const files = Array.from(fileList || []).filter(imgFileOk);
  const skipped = (fileList ? fileList.length : 0) - files.length;
  if (!files.length) {
    if (skipped) alert("jpg / png / webp の画像を選択してください。");
    return;
  }
  let ok = 0;
  for (const file of files) {
    try {
      const { im, url } = await imgReadFile(file);
      const thumb = await imgMakeThumb(im);
      URL.revokeObjectURL(url);
      const meta = emptyImageMeta();
      meta.title = (file.name || "画像").replace(/\.[^.]+$/, "");
      meta.mime = file.type || "image/jpeg";
      meta.size = file.size || 0;
      meta.width = im.naturalWidth || 0;
      meta.height = im.naturalHeight || 0;
      await imgIdbPut("originals", { id: meta.id, blob: file, mime: meta.mime, size: meta.size, width: meta.width, height: meta.height, createdAt: meta.createdAt });
      await imgIdbPut("thumbs", { id: meta.id, blob: thumb.blob, mime: "image/jpeg", size: thumb.blob.size, width: thumb.width, height: thumb.height });
      db.images.unshift(meta);
      ok++;
    } catch (e) {
      alert(`「${file.name}」の取り込みに失敗しました: ${e.message}`);
    }
  }
  if (ok) {
    save(); render(true);
    if (typeof showToast === "function") showToast(`画像 ${ok}枚を資料庫に収蔵しました`);
  } else if (skipped) {
    alert("対応形式は jpg / jpeg / png / webp です。");
  }
}

function imgPickFiles(input) {
  if (input.files && input.files.length) imgHandleFiles(input.files);
  input.value = "";
}
function imgDrop(ev) {
  ev.preventDefault();
  const zone = ev.currentTarget;
  if (zone && zone.classList) zone.classList.remove("over");
  if (ev.dataTransfer && ev.dataTransfer.files && ev.dataTransfer.files.length) imgHandleFiles(ev.dataTransfer.files);
}
function imgDragOver(ev) { ev.preventDefault(); if (ev.currentTarget.classList) ev.currentTarget.classList.add("over"); }
function imgDragLeave(ev) { if (ev.currentTarget.classList) ev.currentTarget.classList.remove("over"); }

/* ---------- 差し替え ---------- */
async function imgReplaceFile(id, input) {
  const m = findImage(id);
  const file = input.files && input.files[0];
  input.value = "";
  if (!m || !file) return;
  if (!imgFileOk(file)) { alert("対応形式は jpg / jpeg / png / webp です。"); return; }
  try {
    const { im, url } = await imgReadFile(file);
    const thumb = await imgMakeThumb(im);
    URL.revokeObjectURL(url);
    await imgIdbPut("originals", { id, blob: file, mime: file.type || "image/jpeg", size: file.size || 0, width: im.naturalWidth || 0, height: im.naturalHeight || 0, createdAt: m.createdAt });
    await imgIdbPut("thumbs", { id, blob: thumb.blob, mime: "image/jpeg", size: thumb.blob.size, width: thumb.width, height: thumb.height });
    imgUncache(id);
    m.mime = file.type || "image/jpeg";
    m.size = file.size || 0;
    m.width = im.naturalWidth || 0;
    m.height = im.naturalHeight || 0;
    m.placeholder = false;
    m.updatedAt = nowISO();
    save(); render(true);
    if (typeof showToast === "function") showToast("画像を差し替えました");
  } catch (e) {
    alert("差し替えに失敗しました: " + e.message);
  }
}

/* ---------- 削除 ---------- */
function imgDelete(id) {
  const m = findImage(id);
  if (!m) return;
  if (!confirm(`画像「${m.title}」を資料庫から削除しますか？（画像本体もこの端末から消えます）`)) return;
  db.images = db.images.filter((x) => x.id !== id);
  imgUncache(id);
  imgIdbDelete(id);
  save();
  go("images");
  render();
}

/* ---------- プレースホルダー（SVG data URI: 画像未収蔵時の表示） ---------- */
function imgXml(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

function imgPlaceholderURI(m, missing) {
  const title = imgXml((m && m.title || "無題").slice(0, 14));
  const cat = imgXml(m && m.category || "");
  const note = missing ? "この端末に画像がありません" : "PLACEHOLDER";
  const note2 = missing ? "詳細画面から再アップロード" : "差し替え可";
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 400">` +
    `<rect width="320" height="400" fill="#07070c"/>` +
    `<rect x="10" y="10" width="300" height="380" fill="none" stroke="#232742" stroke-width="1.5"/>` +
    `<text x="160" y="150" fill="#c9a86a" font-size="13" text-anchor="middle" letter-spacing="4" font-family="serif">${cat}</text>` +
    `<text x="160" y="205" fill="#e8e6f0" font-size="21" text-anchor="middle" font-family="serif">${title}</text>` +
    `<text x="160" y="285" fill="#8f93ad" font-size="12" text-anchor="middle">${imgXml(note)}</text>` +
    `<text x="160" y="308" fill="#8f93ad" font-size="11" text-anchor="middle">${imgXml(note2)}</text>` +
    `</svg>`;
  return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
}

/* ---------- ダミーデータ（5件） + Canvasプレースホルダー生成 ---------- */
const IMG_SEEDS = [
  { id: "img-seed-taiga", title: "山田大河 キャラクター参考", category: "キャラ参考", tags: ["大河", "キャラデザ"], relatedChars: ["chr-taiga"], status: "参考",
    description: "山田大河の外見・雰囲気の参考。喪失から2年、静かな寺での隠遁生活が滲む佇まい。" },
  { id: "img-seed-aya", title: "田中亜弥 キャラクター参考", category: "キャラ参考", tags: ["亜弥", "キャラデザ"], relatedChars: ["chr-aya"], status: "参考",
    description: "田中亜弥の外見・雰囲気の参考。モデルガン（ナバーナ）を携えたクリーナーの立ち姿。" },
  { id: "img-seed-cover", title: "表紙構図案", category: "表紙案", tags: ["表紙", "構図参考"], status: "保留",
    description: "第1部の表紙構図案。深い青と黒、緋色の差し色。" },
  { id: "img-seed-dive-bg", title: "DREAM DIVE 背景案", category: "背景", tags: ["DREAM DIVE", "背景"], relatedStories: ["sto-ch3-01"], status: "保留",
    description: "第3章 DREAM DIVE（潜航チェーン）の背景イメージ案。夢の深層の光と闇。" },
  { id: "img-seed-temple", title: "寺シーン参考画像", category: "構図", tags: ["寺", "構図参考"], relatedStories: ["sto-ch1-01"], status: "参考",
    description: "第1章 #1 解奪の舞台、養老渓谷の滝の側の寺。谷・滝・霧・鐘の余韻の構図参考。" },
];

function imgSeedMeta() {
  ensureImages();
  let flagged = false;
  try { flagged = !!localStorage.getItem(IMG_SEED_FLAG); } catch (e) { /* noop */ }
  if (flagged && db.images.length) return false;
  if (db.images.length) { // クラウド同期などで既に画像がある端末はフラグだけ立てる
    try { localStorage.setItem(IMG_SEED_FLAG, "1"); } catch (e) { /* noop */ }
    return false;
  }
  IMG_SEEDS.forEach((s) => {
    if (db.images.some((m) => m.id === s.id)) return;
    const meta = Object.assign(emptyImageMeta(s.id), s, {
      placeholder: true, mime: "image/jpeg", width: 640, height: 800, size: 0,
    });
    db.images.push(meta);
  });
  try { localStorage.setItem(IMG_SEED_FLAG, "1"); } catch (e) { /* noop */ }
  save();
  return true;
}

/* タイトル文字を Canvas 上で折り返して描く */
function imgDrawWrapped(ctx, text, x, y, maxW, lineH) {
  let line = "", yy = y;
  for (const ch of String(text)) {
    if (ctx.measureText(line + ch).width > maxW && line) {
      ctx.fillText(line, x, yy);
      line = ch; yy += lineH;
    } else line += ch;
  }
  if (line) ctx.fillText(line, x, yy);
  return yy;
}

async function imgMakePlaceholderBlobs(m) {
  const w = 640, h = 800;
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#07070c"; ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = "#232742"; ctx.lineWidth = 3; ctx.strokeRect(24, 24, w - 48, h - 48);
  ctx.textAlign = "center";
  ctx.fillStyle = "#c9a86a";
  ctx.font = "26px 'Hiragino Mincho ProN','Yu Mincho',serif";
  ctx.fillText(m.category || "", w / 2, 280);
  ctx.fillStyle = "#e8e6f0";
  ctx.font = "40px 'Hiragino Mincho ProN','Yu Mincho',serif";
  imgDrawWrapped(ctx, m.title || "無題", w / 2, 390, w - 140, 56);
  ctx.fillStyle = "#8f93ad";
  ctx.font = "22px 'Hiragino Kaku Gothic ProN',sans-serif";
  ctx.fillText("PLACEHOLDER", w / 2, 600);
  ctx.fillText("詳細画面から画像を差し替え可能", w / 2, 640);
  const orig = await imgCanvasBlob(c, "image/jpeg", 0.8);
  const tc = document.createElement("canvas");
  tc.width = 256; tc.height = 320;
  tc.getContext("2d").drawImage(c, 0, 0, 256, 320);
  const thumb = await imgCanvasBlob(tc, "image/jpeg", 0.8);
  return { orig, thumb };
}

/* プレースホルダー扱いの画像で、この端末にバイナリが無ければ生成して収蔵 */
async function imgEnsureSeedBlobs() {
  ensureImages();
  let made = 0;
  for (const m of db.images.filter((x) => x.placeholder)) {
    try {
      if (await imgIdbGet("thumbs", m.id)) continue;
      const { orig, thumb } = await imgMakePlaceholderBlobs(m);
      await imgIdbPut("originals", { id: m.id, blob: orig, mime: "image/jpeg", size: orig.size, width: 640, height: 800, createdAt: m.createdAt });
      await imgIdbPut("thumbs", { id: m.id, blob: thumb, mime: "image/jpeg", size: thumb.size, width: 256, height: 320 });
      made++;
    } catch (e) { /* Canvas不可の環境ではSVGプレースホルダー表示に任せる */ }
  }
  if (made) imgHydrate();
}

/* ---------- サムネイル遅延読み込み（IntersectionObserver） ---------- */
let imgIO = null;

async function imgLoadInto(el) {
  if (el.dataset.done) return;
  el.dataset.done = "1";
  const id = el.dataset.ccimg;
  const m = findImage(id);
  const full = el.dataset.ccfull === "1";
  let rec = await imgIdbGet(full ? "originals" : "thumbs", id);
  let store = full ? "originals" : "thumbs";
  if (!rec && full) { rec = await imgIdbGet("thumbs", id); store = "thumbs"; }
  if (!rec && !full) { rec = await imgIdbGet("originals", id); store = "originals"; }
  if (rec && rec.blob) {
    el.src = imgCacheUrl(store, id, rec.blob);
  } else {
    el.src = imgPlaceholderURI(m, !(m && m.placeholder));
  }
}

function imgHydrate() {
  const imgs = document.querySelectorAll("img[data-ccimg]:not([data-done])");
  if (!imgs.length) return;
  if (typeof IntersectionObserver === "undefined") {
    imgs.forEach(imgLoadInto);
    return;
  }
  if (imgIO) imgIO.disconnect();
  imgIO = new IntersectionObserver((entries) => {
    entries.forEach((en) => {
      if (en.isIntersecting) { imgIO.unobserve(en.target); imgLoadInto(en.target); }
    });
  }, { rootMargin: "300px" });
  imgs.forEach((el) => imgIO.observe(el));
}
function scheduleImgHydrate() { setTimeout(imgHydrate, 0); }

/* render のたびに未読サムネを観測（images 以外のページでもコスト極小） */
(function wrapRenderForImages() {
  const _render = window.render;
  window.render = function (keepScroll) {
    const r = _render(keepScroll);
    scheduleImgHydrate();
    return r;
  };
})();

/* ---------- タグ・関連付け ---------- */
function imgAllTags() {
  ensureImages();
  const set = new Set(IMG_TAG_SUGGEST);
  db.images.forEach((m) => (m.tags || []).forEach((t) => set.add(t)));
  return [...set];
}

function imgAddTag(id) {
  const m = findImage(id);
  const el = document.getElementById("imgTagInput");
  const v = ((el && el.value) || "").trim();
  if (!m || !v) return;
  if (!m.tags.includes(v)) { m.tags.push(v); m.updatedAt = nowISO(); save(); }
  render(true);
}
function imgRmTag(id, idx) {
  const m = findImage(id);
  if (!m) return;
  m.tags.splice(idx, 1);
  m.updatedAt = nowISO();
  save(); render(true);
}

const IMG_REL_DEFS = [
  { key: "relatedChars", label: "関連キャラクター", page: "characters",
    opts: () => (db.characters || []).map((c) => ({ id: c.id, name: c.name || "（無名）" })) },
  { key: "relatedStories", label: "関連シーン", page: "story",
    opts: () => (db.story || []).map((s) => ({ id: s.id, name: s.title || "（無題）" })) },
  { key: "relatedWorld", label: "関連世界観設定", page: "canon",
    opts: () => (db.canon || []).filter((e) => !e.archived && ["00_PROJECT", "01_WORLD", "04_RULES"].includes(e.category))
      .map((e) => ({ id: e.id, name: e.title || "（無題）" })) },
  { key: "relatedIdeas", label: "関連アイデア", page: "ideas",
    opts: () => (db.ideas || []).map((i) => ({ id: i.id, name: i.title || "（無題）" })) },
  { key: "relatedTasks", label: "関連タスク", page: "tasks",
    opts: () => (db.tasks || []).map((t) => ({ id: t.id, name: t.title || "（無題）" })) },
];

function imgRelNames(def, ids) {
  const opts = def.opts();
  return (ids || []).map((id) => { const o = opts.find((x) => x.id === id); return o ? o.name : null; }).filter(Boolean);
}

function imgAddRel(imgId, key) {
  const m = findImage(imgId);
  const sel = document.getElementById("imgRel-" + key);
  if (!m || !sel || !sel.value) return;
  if (!m[key].includes(sel.value)) { m[key].push(sel.value); m.updatedAt = nowISO(); save(); }
  render(true);
}
function imgRmRel(imgId, key, relIdV) {
  const m = findImage(imgId);
  if (!m) return;
  m[key] = m[key].filter((x) => x !== relIdV);
  m.updatedAt = nowISO();
  save(); render(true);
}

function imgSetStatus(id, val) {
  const m = findImage(id);
  if (!m || m.status === val) return;
  m.status = val;
  m.updatedAt = nowISO();
  save(); render(true);
}

/* ---------- 編集フォーム ---------- */
const IMG_FIELDS = [
  { key: "title", label: "タイトル", type: "text" },
  { key: "category", label: "カテゴリ", type: "select", options: IMG_CATS },
  { key: "status", label: "採用ステータス", type: "select", options: IMG_STATUS },
  { key: "description", label: "画像説明（重要な視覚要素）", type: "textarea" },
  { key: "relatedThemes", label: "関連テーマ（作品設定上の意味）", type: "tags" },
  { key: "prompt", label: "生成プロンプト", type: "textarea" },
  { key: "negativePrompt", label: "ネガティブプロンプト", type: "textarea" },
  { key: "revisionNotes", label: "修正メモ（今後の使用目的）", type: "textarea" },
  { key: "source", label: "出典（URL or 説明）", type: "text" },
  { key: "aiAnalysis", label: "AI解析メモ（注意点）", type: "textarea" },
  { key: "relatedLinks", label: "関連リンク（1行に1URL）", type: "textarea" },
  { key: "relatedMarketing", label: "Marketingタグ（将来のMarketingページと連携）", type: "tags" },
];

function imgEdit(id) {
  const m = findImage(id);
  if (!m) return;
  const copy = Object.assign({}, m, { relatedLinks: (m.relatedLinks || []).join("\n") });
  openForm("画像情報を編集", IMG_FIELDS, copy, (v) => {
    v.relatedLinks = String(v.relatedLinks || "").split(/\n+/).map((s) => s.trim()).filter(Boolean);
    Object.assign(m, v, { id: m.id, updatedAt: nowISO() });
  });
}

/* ---------- AI Export（定型フォーマット） ---------- */
function buildImageExport(m) {
  const chars = imgRelNames(IMG_REL_DEFS[0], m.relatedChars).join("、");
  const scenes = imgRelNames(IMG_REL_DEFS[1], m.relatedStories).join("、");
  const usage = [m.revisionNotes, (m.relatedLinks || []).join(" ")].map((s) => String(s || "").trim()).filter(Boolean).join(" / ");
  return `この画像はCOME CLOSER CREATIONSにおける【${m.category}】のための資料です。
関連キャラクター：${chars || "—"}
関連シーン：${scenes || "—"}
重要な視覚要素：${String(m.description || "").trim() || "—"}
作品設定上の意味：${(m.relatedThemes || []).join("、") || "—"}
今後の使用目的：${usage || "—"}
注意点：${String(m.aiAnalysis || "").trim() || "—"}`;
}

function imgCopyExport(id) {
  const m = findImage(id);
  if (!m) return;
  navigator.clipboard.writeText(buildImageExport(m)).then(() => alert("AI Export をコピーしました"));
}

function imgDownloadJson(id) {
  const m = findImage(id);
  if (!m) return;
  const payload = { meta: m, aiExport: buildImageExport(m) };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `comecloser_image_${m.id}.json`;
  a.click();
  URL.revokeObjectURL(a.href);
}

/* #export ページに「画像資料」タブを追加 */
EXPORT_KINDS.push({ key: "images", label: "画像資料", desc: "画像のAI用説明文（全件）" });
(function wrapBuildExportForImages() {
  const _be = window.buildExport;
  window.buildExport = function (kind) {
    if (kind !== "images") return _be(kind);
    ensureImages();
    const head = `# COME CLOSER CREATIONS — 画像資料\n\n> 画像資料庫より生成（${new Date().toLocaleDateString("ja-JP")}）。画像本体は各端末の資料庫にあります。\n\n---\n\n`;
    if (!db.images.length) return head + "（画像はまだ収蔵されていません）";
    return head + db.images.map((m) =>
      `## ${m.title || "無題"}\n- ステータス: ${m.status} / タグ: ${(m.tags || []).join("、") || "—"} / 登録日: ${(m.createdAt || "").slice(0, 10)}\n\n${buildImageExport(m)}`
    ).join("\n\n---\n\n");
  };
})();

/* ---------- 一覧ページ ---------- */
function imgFiltered() {
  ensureImages();
  return db.images.filter((m) =>
    (state.imgCat === "すべて" || m.category === state.imgCat) &&
    (state.imgStatus === "すべて" || m.status === state.imgStatus) &&
    (state.imgTag === "すべて" || (m.tags || []).includes(state.imgTag)) &&
    (!state.imgQ || [m.title, m.description, (m.tags || []).join(" "), m.prompt, m.aiAnalysis].join(" ").includes(state.imgQ)));
}

function imgCard(m) {
  const charNames = imgRelNames(IMG_REL_DEFS[0], m.relatedChars).slice(0, 2);
  return `
    <a class="img-card card" href="#images/${m.id}">
      <img class="img-thumb" data-ccimg="${m.id}" alt="${esc(m.title)}"
        src="data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==">
      <div class="img-meta">
        <div class="row" style="gap:6px;flex-wrap:nowrap">
          <span class="img-dot d-${esc(m.status)}" title="${esc(m.status)}"></span>
          <div class="img-title">${esc(m.title || "無題")}</div>
        </div>
        <div class="row" style="flex-wrap:wrap;gap:4px;margin-top:5px">
          <span class="badge b-imgcat">${esc(m.category)}</span><span class="img-extra">${badge(m.status)}</span>
        </div>
        <div class="img-extra">
          ${charNames.length ? `<div class="muted" style="font-size:10px;margin-top:5px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(charNames.join("、"))}</div>` : ""}
          <div class="muted" style="font-size:9px;margin-top:4px;letter-spacing:.05em">${esc((m.createdAt || "").slice(0, 10))}</div>
        </div>
      </div>
    </a>`;
}

function pageImages(focus) {
  ensureImages();
  if (focus) {
    const m = findImage(focus);
    if (m) return imgDetail(m);
  }
  const list = imgFiltered();
  const tags = imgAllTags().filter((t) => db.images.some((m) => (m.tags || []).includes(t)));
  return `
    <div class="phead"><div><h1 class="serif">Images</h1>
      <div class="sub">画像資料庫 — キャラ参考・背景・構図・表紙案・生成AI画像（全${db.images.length}件 / 表示${list.length}件）</div></div>
      <label class="btn primary" style="margin:0;display:inline-block">＋ 画像を追加
        <input type="file" accept="image/jpeg,image/png,image/webp" multiple style="display:none" onchange="imgPickFiles(this)">
      </label></div>

    <div class="img-drop" ondragover="imgDragOver(event)" ondragleave="imgDragLeave(event)" ondrop="imgDrop(event)">
      ここに画像をドラッグ＆ドロップ（jpg / png / webp・複数可）— モバイルは「＋ 画像を追加」から写真を選択
    </div>

    <div class="row" style="flex-wrap:wrap;margin:14px 0 16px;gap:8px">
      <select style="max-width:140px" onchange="state.imgCat=this.value;render(true)">
        ${["すべて", ...IMG_CATS].map((c) => `<option ${state.imgCat === c ? "selected" : ""}>${c}</option>`).join("")}
      </select>
      <select style="max-width:110px" onchange="state.imgStatus=this.value;render(true)">
        ${["すべて", ...IMG_STATUS].map((s) => `<option ${state.imgStatus === s ? "selected" : ""}>${s}</option>`).join("")}
      </select>
      <select style="max-width:140px" onchange="state.imgTag=this.value;render(true)">
        <option ${state.imgTag === "すべて" ? "selected" : ""}>すべて</option>
        ${tags.map((t) => `<option ${state.imgTag === t ? "selected" : ""}>${esc(t)}</option>`).join("")}
      </select>
      <input style="max-width:180px" placeholder="検索…" value="${esc(state.imgQ)}" oninput="state.imgQ=this.value;render(true)">
    </div>

    <div class="img-grid">
      ${list.map(imgCard).join("") || '<p class="muted" style="grid-column:1/-1">該当する画像はありません。</p>'}
    </div>`;
}

/* ---------- 詳細ページ ---------- */
function imgDetail(m) {
  const dims = m.width && m.height ? `${m.width}×${m.height}px` : "—";
  const sizeTxt = m.size ? (m.size > 1048576 ? (m.size / 1048576).toFixed(1) + "MB" : Math.max(1, Math.round(m.size / 1024)) + "KB") : "—";
  const links = (m.relatedLinks || []).map((u) =>
    `<a href="${esc(u)}" target="_blank" rel="noopener" style="color:#93b4f5;font-size:12px;word-break:break-all;display:block;margin-bottom:4px">${esc(u)}</a>`).join("");

  const relSection = IMG_REL_DEFS.map((def) => {
    const opts = def.opts();
    const linked = (m[def.key] || []);
    const candidates = opts.filter((o) => !linked.includes(o.id));
    const chipsHtml = linked.map((rid) => {
      const o = opts.find((x) => x.id === rid);
      return o
        ? `<span class="chip" style="cursor:pointer" onclick="go('${def.page}','${o.id}')">${esc(o.name)}</span><button class="btn sm" style="padding:1px 6px;font-size:10px" onclick="imgRmRel('${m.id}','${def.key}','${rid}')">×</button>`
        : `<span class="chip dead">${esc(rid)}</span><button class="btn sm" style="padding:1px 6px;font-size:10px" onclick="imgRmRel('${m.id}','${def.key}','${rid}')">×</button>`;
    }).join(" ");
    return `
      <div class="field"><div class="k">${esc(def.label)}</div><div class="v">${chipsHtml || "—"}</div></div>
      ${candidates.length ? `
      <details style="margin:-6px 0 14px">
        <summary class="muted" style="font-size:11px;cursor:pointer">${esc(def.label)}を追加</summary>
        <div class="row" style="margin-top:8px;gap:8px;flex-wrap:wrap">
          <select id="imgRel-${def.key}" style="max-width:260px">${candidates.map((o) => `<option value="${o.id}">${esc(o.name)}</option>`).join("")}</select>
          <button class="btn sm" onclick="imgAddRel('${m.id}','${def.key}')">リンク</button>
        </div>
      </details>` : ""}`;
  }).join("");

  const tagChips = (m.tags || []).map((t, i) =>
    `<span class="chip dead">${esc(t)}</span><button class="btn sm" style="padding:1px 6px;font-size:10px" onclick="imgRmTag('${m.id}',${i})">×</button>`).join(" ");

  return `
    <div class="phead"><div>
      <a class="plain muted" href="#images" style="font-size:12px">← 画像一覧へ</a>
      <h1 class="serif" style="margin-top:6px">${esc(m.title || "無題")}</h1>
      <div class="sub">${esc(m.category)}・${dims}・${sizeTxt}・登録 ${esc((m.createdAt || "").slice(0, 10))}</div></div>
      <div class="row" style="flex-wrap:wrap;gap:8px">
        <button class="btn sm" onclick="imgEdit('${m.id}')">編集</button>
        <label class="btn sm" style="margin:0;display:inline-block">画像を差し替え
          <input type="file" accept="image/jpeg,image/png,image/webp" style="display:none" onchange="imgReplaceFile('${m.id}',this)">
        </label>
        <button class="btn sm danger" onclick="imgDelete('${m.id}')">削除</button>
      </div></div>

    <div class="grid2" style="grid-template-columns:minmax(0,420px) 1fr">
      <div>
        <div class="card" style="padding:10px">
          <img data-ccimg="${m.id}" data-ccfull="1" alt="${esc(m.title)}" onclick="imgOpenViewer('${m.id}')"
            style="width:100%;max-height:62vh;object-fit:contain;display:block;border-radius:8px;background:#04040a;cursor:zoom-in"
            src="data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==">
          <div class="muted" style="font-size:10px;text-align:center;margin-top:6px">タップで拡大表示</div>
        </div>

        <div class="card" style="padding:16px;margin-top:14px">
          <div class="k serif" style="font-size:12px;color:var(--dim);letter-spacing:.15em;margin-bottom:10px">AI Export フォーマット</div>
          <pre class="export" style="padding:12px;max-height:260px;margin-bottom:10px">${esc(buildImageExport(m))}</pre>
          <div class="row" style="flex-wrap:wrap;gap:8px">
            <button class="btn sm primary" onclick="imgCopyExport('${m.id}')">クリップボードにコピー</button>
            <button class="btn sm" onclick="imgDownloadJson('${m.id}')">JSON書き出し</button>
          </div>
        </div>
      </div>

      <div class="card" style="padding:22px">
        <div class="row" style="margin-bottom:14px;gap:8px;flex-wrap:wrap">
          ${badge(m.status)}<span class="badge b-imgcat">${esc(m.category)}</span>
          <span class="muted" style="font-size:11px;margin-left:auto">ステータス変更:</span>
          <select style="max-width:110px" onchange="imgSetStatus('${m.id}',this.value)">
            ${IMG_STATUS.map((s) => `<option ${m.status === s ? "selected" : ""}>${s}</option>`).join("")}
          </select>
        </div>

        <div class="field"><div class="k">タグ</div><div class="v">${tagChips || "—"}</div></div>
        <div class="row" style="margin:-4px 0 14px;gap:8px;flex-wrap:wrap">
          <input id="imgTagInput" list="ccTagSuggest" placeholder="タグを追加（候補から選択可）" style="max-width:220px"
            onkeydown="if(event.key==='Enter'){event.preventDefault();imgAddTag('${m.id}')}">
          <datalist id="ccTagSuggest">${imgAllTags().map((t) => `<option value="${esc(t)}">`).join("")}</datalist>
          <button class="btn sm" onclick="imgAddTag('${m.id}')">追加</button>
        </div>

        ${relSection}
        ${field("画像説明（重要な視覚要素）", esc(m.description))}
        ${field("関連テーマ（作品設定上の意味）", (m.relatedThemes || []).map((t) => `<span class="chip dead">${esc(t)}</span>`).join(" ") || "—")}
        ${field("生成プロンプト", esc(m.prompt))}
        ${field("ネガティブプロンプト", esc(m.negativePrompt))}
        ${field("修正メモ", esc(m.revisionNotes))}
        ${field("出典", esc(m.source))}
        ${field("AI解析メモ", esc(m.aiAnalysis))}
        <div class="field"><div class="k">関連リンク</div><div class="v">${links || "—"}</div></div>
        ${field("Marketingタグ", (m.relatedMarketing || []).map((t) => `<span class="chip dead">${esc(t)}</span>`).join(" ") || "—")}
        ${field("更新", esc((m.updatedAt || "").slice(0, 16).replace("T", " ")))}
      </div>
    </div>`;
}

/* ---------- 拡大ビューア ---------- */
async function imgOpenViewer(id) {
  const m = findImage(id);
  let rec = await imgIdbGet("originals", id);
  let store = "originals";
  if (!rec) { rec = await imgIdbGet("thumbs", id); store = "thumbs"; }
  const url = rec && rec.blob ? imgCacheUrl(store, id, rec.blob) : imgPlaceholderURI(m, !(m && m.placeholder));
  document.body.insertAdjacentHTML("beforeend", `
    <div class="modal-bg" id="imgViewer" style="display:flex;align-items:center;justify-content:center;padding:12px" onclick="this.remove()">
      <img src="${url}" alt="${esc(m ? m.title : "")}" style="max-width:100%;max-height:92vh;object-fit:contain;border-radius:8px">
    </div>`);
}

/* ---------- キャラクター / ストーリー詳細への「関連画像」欄 ---------- */
function imgRelatedCardHTML(relKey, entityId, addLabel) {
  ensureImages();
  const rel = db.images.filter((m) => (m[relKey] || []).includes(entityId));
  return `
    <div class="card" style="padding:16px;margin-top:16px">
      <div class="row" style="margin-bottom:${rel.length ? "12px" : "0"};flex-wrap:wrap">
        <span class="k serif" style="font-size:12px;color:var(--dim);letter-spacing:.15em">関連画像 <span style="color:var(--gold)">${rel.length}</span></span>
        <a class="plain muted" href="#images" style="margin-left:auto;font-size:11px">${esc(addLabel)} →</a>
      </div>
      ${rel.length ? `<div class="img-grid img-grid-mini">
        ${rel.map((m) => `
          <a class="img-card card" href="#images/${m.id}">
            <img class="img-thumb" data-ccimg="${m.id}" alt="${esc(m.title)}"
              src="data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==">
            <div class="img-meta"><div class="img-title" style="font-size:11px">${esc(m.title || "無題")}</div>
              <div style="margin-top:4px">${badge(m.status)}</div></div>
          </a>`).join("")}
      </div>` : ""}
    </div>`;
}

(function wrapPageCharactersForImages() {
  const _pc = window.pageCharacters;
  window.pageCharacters = function (focus) {
    let html = _pc(focus);
    if (focus && db.characters.some((c) => c.id === focus)) {
      html += imgRelatedCardHTML("relatedChars", focus, "画像資料庫で追加");
    }
    return html;
  };
})();

(function wrapPageStoryForImages() {
  const _ps = window.pageStory;
  window.pageStory = function (focus) {
    let html = _ps(focus);
    if (focus && db.story.some((s) => s.id === focus)) {
      html += imgRelatedCardHTML("relatedStories", focus, "画像資料庫で追加");
    }
    return html;
  };
})();

/* ==================================================================
   登録（ナビ・ルーティング・スタイル・初期化）
   ================================================================== */
PAGES.splice(PAGES.findIndex((p) => p.hash === "export"), 0,
  { hash: "images", label: "Images", jp: "画像" });
EXT_PAGES.images = pageImages;

document.head.insertAdjacentHTML("beforeend", `<style>
  .b-参考 { background:rgba(143,147,173,.12); color:var(--dim); border-color:rgba(143,147,173,.35); }
  .b-最終版 { background:rgba(6,78,59,.3); color:#6ee7b7; border-color:rgba(4,120,87,.5); }
  .b-imgcat { background:rgba(27,42,82,.4); color:#8fa8d8; border-color:rgba(43,74,143,.5); font-size:10px; }
  .img-grid { display:grid; grid-template-columns:repeat(4,1fr); gap:14px; }
  .img-grid-mini { grid-template-columns:repeat(4,minmax(0,140px)); gap:10px; }
  .img-card { display:block; text-decoration:none; color:var(--ink); overflow:hidden; padding:0; }
  .img-thumb { display:block; width:100%; aspect-ratio:4/5; object-fit:cover; background:#04040a; border-bottom:1px solid var(--line); }
  .img-meta { padding:8px 10px 10px; }
  .img-title { font-size:12px; font-weight:600; line-height:1.4; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  .img-drop { border:1px dashed var(--line); border-radius:12px; padding:16px 14px; text-align:center; color:var(--dim); font-size:11px; line-height:1.7; }
  .img-drop.over { border-color:var(--gold); color:var(--gold); background:rgba(201,168,106,.05); }
  .img-dot { width:7px; height:7px; border-radius:50%; flex-shrink:0; background:var(--dim); }
  .img-dot.d-採用 { background:#93b4f5; box-shadow:0 0 4px rgba(147,180,245,.6); }
  .img-dot.d-保留 { background:var(--gold); }
  .img-dot.d-没 { background:var(--ember); }
  .img-dot.d-最終版 { background:#6ee7b7; box-shadow:0 0 4px rgba(110,231,183,.6); }
  .img-dot.d-参考 { background:var(--dim); }
  @media (max-width:900px) {
    /* モバイル: 2列・正方サムネ・タイトル1行+カテゴリバッジ+ステータスドットの高密度表示 */
    .img-grid { grid-template-columns:repeat(2,1fr) !important; gap:10px; }
    .img-grid-mini { grid-template-columns:repeat(2,1fr) !important; }
    .img-thumb { aspect-ratio:1/1; }
    .img-meta { padding:6px 8px 8px; }
    .img-title { font-size:11px; }
    .img-extra { display:none; }
    .img-drop { padding:10px 12px; font-size:10px; }
  }
</style>`);

ensureImages();
imgSeedMeta();
render();
setTimeout(imgEnsureSeedBlobs, 700);
