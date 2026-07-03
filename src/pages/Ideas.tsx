import { useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { newId, useStore } from "../store";
import type { Idea } from "../types";
import {
  AddButton, EntityForm, Field, LinkChips, Modal, PageHeader, SearchBox, StatusBadge,
  type FieldDef,
} from "../components/ui";

const STATUSES = ["採用", "検討中", "保留", "没", "将来"] as const;

const fields: FieldDef[] = [
  { key: "title", label: "タイトル", type: "text" },
  { key: "category", label: "カテゴリ", type: "select", options: ["テーマ", "世界観", "設定", "能力", "キャラクター", "ストーリー", "演出", "販促", "その他"] },
  { key: "status", label: "ステータス", type: "select", options: [...STATUSES] },
  { key: "description", label: "内容", type: "textarea" },
  { key: "reason", label: "判断理由（採用/没の根拠）", type: "textarea" },
  { key: "related_items", label: "関連項目", type: "tags" },
  { key: "source", label: "出典", type: "text" },
];

function emptyIdea(): Idea {
  return {
    id: newId("ide"), title: "", category: "設定", description: "", status: "検討中",
    reason: "", related_items: [], source: "", updated_at: new Date().toISOString(),
  };
}

export default function Ideas() {
  const { db, upsert, remove } = useStore();
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState("");
  const [tab, setTab] = useState<string>("すべて");
  const [editing, setEditing] = useState<Idea | null>(null);
  const [isNew, setIsNew] = useState(false);

  const focusId = params.get("focus");
  const selected = db.ideas.find((i) => i.id === focusId) ?? null;
  const select = (id: string | null) => (id ? setParams({ focus: id }) : setParams({}));

  const counts = useMemo(() => {
    const c: Record<string, number> = { すべて: db.ideas.length };
    for (const s of STATUSES) c[s] = db.ideas.filter((i) => i.status === s).length;
    return c;
  }, [db.ideas]);

  const list = db.ideas.filter(
    (i) =>
      (tab === "すべて" || i.status === tab) &&
      (!q || [i.title, i.description, i.category, i.reason].join(" ").includes(q))
  );

  return (
    <div>
      <PageHeader
        title="Ideas"
        sub={`採用 / 検討中 / 保留 / 没 / 将来 — 全${db.ideas.length}件`}
        action={<AddButton label="アイデア追加" onClick={() => { setEditing(emptyIdea()); setIsNew(true); }} />}
      />

      <div className="flex flex-wrap items-center gap-2 mb-4">
        {["すべて", ...STATUSES].map((s) => (
          <button
            key={s}
            onClick={() => setTab(s)}
            className={`px-3 py-1.5 rounded-full text-xs border transition-colors ${
              tab === s ? "border-ember text-ink bg-blood/20" : "border-line text-dim hover:text-ink"
            }`}
          >
            {s} <span className="opacity-60">{counts[s]}</span>
          </button>
        ))}
        <div className="ml-auto"><SearchBox value={q} onChange={setQ} /></div>
      </div>

      <div className="grid lg:grid-cols-[1.2fr_1fr] gap-6 items-start">
        <div className="grid sm:grid-cols-2 gap-3">
          {list.map((i) => (
            <button
              key={i.id}
              onClick={() => select(i.id)}
              className={`card text-left p-4 ${selected?.id === i.id ? "border-ember/70" : ""}`}
            >
              <div className="flex items-center gap-2 mb-2">
                <span className="text-[10px] text-dim border border-line rounded px-1.5 py-0.5">{i.category}</span>
                <span className="ml-auto"><StatusBadge status={i.status} /></span>
              </div>
              <div className="text-sm font-medium leading-snug">{i.title}</div>
              <p className="text-xs text-dim mt-1.5 line-clamp-3">{i.description}</p>
            </button>
          ))}
          {list.length === 0 && <p className="text-dim text-sm">該当なし</p>}
        </div>

        <div className="sticky top-8">
          {selected ? (
            <div className="card p-6 space-y-5">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <div className="text-xs text-gold tracking-widest">{selected.category}</div>
                  <h2 className="font-title text-lg mt-1">{selected.title}</h2>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <StatusBadge status={selected.status} />
                  <button onClick={() => { setEditing(selected); setIsNew(false); }} className="text-xs px-3 py-1.5 rounded border border-line text-dim hover:text-ink">編集</button>
                  <button
                    onClick={() => { if (confirm("削除しますか？")) { remove("ideas", selected.id); select(null); } }}
                    className="text-xs px-3 py-1.5 rounded border border-blood/40 text-ember hover:bg-blood/20"
                  >削除</button>
                </div>
              </div>
              <Field label="内容">{selected.description}</Field>
              <Field label="判断理由">{selected.reason || "—"}</Field>
              <Field label="関連項目"><LinkChips names={selected.related_items} /></Field>
              <Field label="出典">{selected.source || "—"}</Field>
            </div>
          ) : (
            <div className="card p-10 text-center text-dim text-sm">アイデアを選択すると詳細が表示されます</div>
          )}
        </div>
      </div>

      <Modal open={!!editing} onClose={() => setEditing(null)} title={isNew ? "アイデア追加" : "アイデア編集"}>
        {editing && (
          <EntityForm
            fields={fields}
            initial={editing}
            onCancel={() => setEditing(null)}
            onSubmit={(v) => { upsert("ideas", v); setEditing(null); select(v.id); }}
          />
        )}
      </Modal>
    </div>
  );
}
