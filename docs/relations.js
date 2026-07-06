/* COME CLOSER OS — 関係図 (relations.js)  Phase 3
   docs/ (PWA) 用。canon.js の後に読み込むこと（relId / relIds / relLabelOf を使用）。
   - CanonEntry.relatedIds（{id, label} 形式。旧文字列形式は canon.js が自動変換）からノードグラフを描画
   - 依存なしの軽量SVG。カテゴリ順の円形レイアウト（決定的・再現可能）
   - ノードは蝋燭の火の色（正式=金の炎 / 仮=鈍い金 / アイデア=未点火の紫 / 未決=煙色。没は描かない）
   - ノードタップで正典エントリ詳細へ。カテゴリフィルタ・孤立ノード表示切替つき */
"use strict";

Object.assign(state, { relCat: "すべて", relIso: false });

const REL_NODE_COLOR = {
  "正式": "#c9a86a",
  "仮": "#a08549",
  "アイデア": "#8a76b8",
  "未決": "#6f7390",
};

function relGraphData() {
  ensureCanon();
  const all = db.canon.filter((e) => !e.archived); // 没は洞窟の外＝関係図にも出さない
  let nodes = state.relCat === "すべて" ? all : all.filter((e) => e.category === state.relCat);
  const idSet = new Set(nodes.map((e) => e.id));
  const seen = new Set();
  const edges = [];
  nodes.forEach((e) => (e.relatedIds || []).forEach((r) => {
    const oid = relId(r);
    if (!oid || oid === e.id || !idSet.has(oid)) return;
    const key = e.id < oid ? e.id + "|" + oid : oid + "|" + e.id;
    if (seen.has(key)) return;
    seen.add(key);
    const other = findCanon(oid);
    const label = relLabelOf(e, oid) || (other && relLabelOf(other, e.id)) || "";
    edges.push({ a: e.id, b: oid, label });
  }));
  const deg = {};
  edges.forEach((ed) => { deg[ed.a] = (deg[ed.a] || 0) + 1; deg[ed.b] = (deg[ed.b] || 0) + 1; });
  if (!state.relIso) nodes = nodes.filter((e) => deg[e.id]);
  /* カテゴリ順に円周へ（同カテゴリが弧でまとまる） */
  nodes = [...nodes].sort((a, b) =>
    CATS.indexOf(a.category) - CATS.indexOf(b.category) ||
    (a.title || "").localeCompare(b.title || "", "ja"));
  return { nodes, edges, deg, total: all.length };
}

function relGraphSVG(nodes, edges, deg) {
  const S = 680, cx = S / 2, cy = S / 2;
  const n = Math.max(nodes.length, 1);
  const rad = Math.max(120, Math.min(255, 40 + n * 16));
  const pos = {};
  nodes.forEach((e, i) => {
    const t = -Math.PI / 2 + (i * 2 * Math.PI) / n;
    pos[e.id] = { x: cx + rad * Math.cos(t), y: cy + rad * Math.sin(t), cos: Math.cos(t), sin: Math.sin(t) };
  });

  const edgeSvg = edges.map((ed) => {
    const p = pos[ed.a], q = pos[ed.b];
    if (!p || !q) return "";
    /* 中心側に軽くたわむ二次ベジェ（円の弦が重なっても読みやすい） */
    const mx = (p.x + q.x) / 2, my = (p.y + q.y) / 2;
    const bend = 0.82;
    const qx = cx + (mx - cx) * bend, qy = cy + (my - cy) * bend;
    const lx = (mx + qx) / 2, ly = (my + qy) / 2;
    return `<path d="M${p.x.toFixed(1)} ${p.y.toFixed(1)} Q${qx.toFixed(1)} ${qy.toFixed(1)} ${q.x.toFixed(1)} ${q.y.toFixed(1)}" class="rel-line"/>`
      + (ed.label ? `<text x="${lx.toFixed(1)}" y="${(ly - 3).toFixed(1)}" class="rel-lab">${esc(ed.label)}</text>` : "");
  }).join("");

  const nodeSvg = nodes.map((e) => {
    const p = pos[e.id];
    const d = deg[e.id] || 0;
    const r = 5 + Math.min(5, d);
    const col = REL_NODE_COLOR[e.status] || "#6f7390";
    const cfl = unresolvedConflictsOf(e.id).length;
    const short = (e.title || "").length > 11 ? e.title.slice(0, 11) + "…" : (e.title || "（無題）");
    const lx = p.x + p.cos * (r + 9), ly = p.y + p.sin * (r + 9);
    const anchor = p.cos > 0.25 ? "start" : p.cos < -0.25 ? "end" : "middle";
    const dy = p.sin > 0.4 ? 10 : p.sin < -0.4 ? -3 : 4;
    return `<g class="rel-node" onclick="go('canon','${e.id}')">
      <title>${esc(e.title)}（${esc(e.status)} / ${esc(e.category)}${cfl ? " / ⚠矛盾あり" : ""}）</title>
      ${e.status === "正式" ? `<circle cx="${p.x}" cy="${p.y}" r="${r + 5}" fill="none" stroke="#c9a86a" stroke-opacity=".28"/>` : ""}
      <circle cx="${p.x}" cy="${p.y}" r="${r}" fill="${col}"${cfl ? ` stroke="#e63946" stroke-width="2"` : ` stroke="rgba(7,7,12,.8)" stroke-width="1"`}/>
      <text x="${lx.toFixed(1)}" y="${(ly + dy).toFixed(1)}" text-anchor="${anchor}" class="rel-name">${esc(short)}</text>
    </g>`;
  }).join("");

  return `<svg viewBox="0 0 ${S} ${S}" xmlns="http://www.w3.org/2000/svg"
      style="width:100%;height:auto;display:block;max-height:78vh"
      role="img" aria-label="正典エントリの関係図">
    <rect x="0" y="0" width="${S}" height="${S}" fill="none"/>
    ${edgeSvg}${nodeSvg}
  </svg>`;
}

function pageRelations() {
  const { nodes, edges, deg, total } = relGraphData();
  const cats = ["すべて", ...CATS.filter((c) => db.canon.some((e) => !e.archived && e.category === c))];
  const legend = Object.entries(REL_NODE_COLOR)
    .map(([s, c]) => `<span class="row" style="gap:5px;font-size:10px;color:var(--dim)"><i style="width:9px;height:9px;border-radius:50%;background:${c};display:inline-block"></i>${s}</span>`)
    .join("");

  return `
    <div class="phead"><div><h1 class="serif">Relations</h1>
      <div class="sub">関係図 — 正典エントリのつながり（表示 ${nodes.length}ノード / ${edges.length}本の関係線）</div></div></div>

    <div class="row" style="flex-wrap:wrap;margin-bottom:12px;gap:8px">
      ${cats.map((c) => `<button class="chip ${state.relCat === c ? "" : "dead"}" style="cursor:pointer${state.relCat === c ? ";border-color:var(--ember);color:var(--ink);background:rgba(193,18,31,.2)" : ""}" onclick="state.relCat='${c}';render(true)">${esc(c)}</button>`).join("")}
      <label style="display:flex;align-items:center;gap:6px;font-size:11px;color:var(--dim);margin:0 0 0 auto;letter-spacing:0">
        <input type="checkbox" style="width:auto" ${state.relIso ? "checked" : ""} onchange="state.relIso=this.checked;render(true)">つながりのない項目も表示</label>
    </div>

    <div class="card" style="overflow:hidden">
      <div class="row" style="padding:12px 16px 0;flex-wrap:wrap;gap:12px">${legend}
        <span class="muted" style="font-size:10px;margin-left:auto">⚠ 赤い縁取り＝未解決の矛盾あり ／ タップで詳細へ</span></div>
      ${nodes.length
        ? relGraphSVG(nodes, edges, deg)
        : `<div style="padding:48px 20px;text-align:center"><span class="muted" style="font-size:12px;line-height:2">
            ${total === 0
              ? `Canon エントリが増えると、ここに関係の星図が生まれます。<br>
                 <span class="row" style="justify-content:center;gap:10px;margin-top:12px;flex-wrap:wrap">
                   <button class="btn sm primary" onclick="go('interview')">Interview で答える</button>
                   <button class="btn sm" onclick="go('intake')">Intake で書き溜める</button>
                 </span>`
              : "この条件では、つながりを持つエントリがありません。<br>Canon の詳細画面 →「関連エントリを追加」で相互リンク（ラベル付き）を張れます。"}
          </span></div>`}
    </div>
    <p class="muted" style="font-size:11px;margin-top:12px;line-height:1.8">
      関係線のラベルは Canon 詳細の「関連エントリを追加」で付けられます（例: 師弟・因縁・同一存在の疑い）。
      没エントリは洞窟の外——この図にも現れません。
    </p>`;
}

/* ---------- 登録 ---------- */
PAGES.splice(PAGES.findIndex((p) => p.hash === "conflicts") + 1, 0,
  { hash: "relations", label: "Relations", jp: "関係図" });
EXT_PAGES.relations = pageRelations;

document.head.insertAdjacentHTML("beforeend", `<style>
  .rel-line { stroke:rgba(143,147,173,.4); stroke-width:1; fill:none; }
  .rel-lab { fill:#c9a86a; font-size:9.5px; text-anchor:middle;
    paint-order:stroke; stroke:#0a0a12; stroke-width:3px; stroke-linejoin:round; }
  .rel-name { fill:#e8e6f0; font-size:10.5px;
    paint-order:stroke; stroke:#0a0a12; stroke-width:3px; stroke-linejoin:round; }
  .rel-node { cursor:pointer; }
  .rel-node:hover circle, .rel-node:active circle { filter:brightness(1.35); }
</style>`);

render();
