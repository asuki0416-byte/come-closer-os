import { useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { newId, useStore } from "../store";
import type { WorldSetting } from "../types";
import {
  AddButton, EntityForm, Field, LinkChips, Modal, PageHeader, SearchBox, StatusBadge,
  type FieldDef,
} from "../components/ui";

const CATEGORIES = ["意識体系", "能力", "現象", "組織", "アイテム", "儀式", "場所", "用語"];

const fields: FieldDef[] = [
  { key: "name", label: "名前", type: "text" },
  { key: "category", label: "カテゴリ", type: "select", options: CATEGORIES },
  { key: "status", label: "ステータス", type: "select", options: ["採用", "検討中", "保留", "没", "将来"] },
  { key: "summary", label: "概要", type: "textarea" },
  { key: "rules", label: "ルール / 詳細設定", type: "textarea" },
  { key: "related_items", label: "関連項目", type: "tags" },
  { key: "source", label: "出典（元資料）", type: "text" },
  { key: "notes", label: "制作メモ", type: "textarea" },
];

function emptySetting(): WorldSetting {
  return {
    id: newId("wld"), name: "", category: CATEGORIES[0], summary: "", rules: "",
    related_items: [], status: "検討中", source: "", notes: "",
    updated_at: new Date().toISOString(),
  };
}

export default function Universe() {
  const { db, upsert, remove } = useStore();
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState("");
  const [cat, setCat] = useState<string>("すべて");
  const [editing, setEditing] = useState<WorldSetting | null>(null);
  const [isNew, setIsNew] = useState(false);

  const focusId = params.get("focus");
  const selected = db.world.find((w) => w.id === focusId) ?? null;

  const list = useMemo(
    () =>
      db.world.filter(
        (w) =>
          (cat === "すべて" || w.category === cat) &&
          (!q || [w.name, w.summary, w.rules, w.notes].join(" ").includes(q))
      ),
    [db.world, q, cat]
  );

  const select = (id: string | null) => {
    if (id) setParams({ focus: id });
    else setParams({});
  };

  return (
    <div>
      <PageHeader
        title="Universe"
        sub={`世界観・設定 ${db.world.length}件`}
        action={<AddButton label="設定追加" onClick={() => { setEditing(emptySetting()); setIsNew(true); }} />}
      />
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <SearchBox value={q} onChange={setQ} placeholder="名前・概要・ルールで検索…" />
        <div className="flex flex-wrap gap-1.5">
          {["すべて", ...CATEGORIES].map((c) => (
            <button
              key={c}
              onClick={() => setCat(c)}
              className={`px-2.5 py-1 rounded-full text-xs border transition-colors ${
                cat === c
                  ? "border-ember/70 text-ink bg-blood/10"
                  : "border-line text-dim hover:text-ink"
              }`}
            >
              {c}
            </button>
          ))}
        </div>
      </div>

      <div className="grid lg:grid-cols-[1fr_1.2fr] gap-6 items-start">
        <div className="space-y-3">
          {list.map((w) => (
            <button
              key={w.id}
              onClick={() => select(w.id)}
              className={`card w-full text-left p-4 block transition-all ${selected?.id === w.id ? "border-ember/70 shadow-lg shadow-blood/10" : ""}`}
            >
              <div className="flex items-center gap-3">
                <div className="min-w-0">
                  <div className="font-medium truncate">{w.name}</div>
                  <div className="text-xs text-dim truncate">{w.category}・{w.summary}</div>
                </div>
                <span className="ml-auto shrink-0"><StatusBadge status={w.status} /></span>
              </div>
            </button>
          ))}
          {list.length === 0 && <p className="text-dim text-sm">該当なし</p>}
        </div>

        <div className="sticky top-8">
          {selected ? (
            <div className="card p-6 space-y-5">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <h2 className="font-title text-xl">{selected.name}</h2>
                  <p className="text-dim text-sm mt-1">{selected.category}</p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <StatusBadge status={selected.status} />
                  <button onClick={() => { setEditing(selected); setIsNew(false); }} className="text-xs px-3 py-1.5 rounded border border-line text-dim hover:text-ink">編集</button>
                  <button
                    onClick={() => { if (confirm(`「${selected.name}」を削除しますか？`)) { remove("world", selected.id); select(null); } }}
                    className="text-xs px-3 py-1.5 rounded border border-blood/40 text-ember hover:bg-blood/20"
                  >削除</button>
                </div>
              </div>
              <Field label="概要">{selected.summary || "—"}</Field>
              <Field label="ルール / 詳細設定">{selected.rules || "—"}</Field>
              <Field label="関連項目"><LinkChips names={selected.related_items} /></Field>
              <Field label="出典">{selected.source || "—"}</Field>
              <Field label="制作メモ">{selected.notes || "—"}</Field>
            </div>
          ) : (
            <div className="card p-10 text-center text-dim text-sm">左の一覧から設定を選択</div>
          )}
        </div>
      </div>

      <Modal open={!!editing} onClose={() => setEditing(null)} title={isNew ? "設定追加" : "設定編集"}>
        {editing && (
          <EntityForm
            fields={fields}
            initial={editing}
            onCancel={() => setEditing(null)}
            onSubmit={(v) => { upsert("world", v); setEditing(null); select(v.id); }}
          />
        )}
      </Modal>
    </div>
  );
}
