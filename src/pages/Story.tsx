import { useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { newId, useStore } from "../store";
import type { StoryItem } from "../types";
import {
  AddButton, EntityForm, Field, LinkChips, Modal, PageHeader, SearchBox, StatusBadge,
  type FieldDef,
} from "../components/ui";

const fields: FieldDef[] = [
  { key: "title", label: "タイトル", type: "text" },
  { key: "arc", label: "アーク（部）", type: "text", placeholder: "第1部 解奪編" },
  { key: "chapter", label: "章", type: "text", placeholder: "第1章" },
  { key: "scene", label: "シーン", type: "text" },
  { key: "status", label: "ステータス", type: "select", options: ["採用", "検討中", "保留", "没", "将来"] },
  { key: "summary", label: "概要", type: "textarea" },
  { key: "characters", label: "関連キャラクター", type: "tags" },
  { key: "foreshadowing", label: "伏線", type: "textarea" },
  { key: "payoff", label: "回収予定", type: "textarea" },
  { key: "emotional_purpose", label: "感情的な目的（感情曲線上の役割）", type: "textarea" },
  { key: "source", label: "出典", type: "text" },
  { key: "notes", label: "制作メモ", type: "textarea" },
];

function emptyStory(): StoryItem {
  return {
    id: newId("sto"), title: "", arc: "", chapter: "", scene: "", summary: "",
    characters: [], foreshadowing: "", payoff: "", emotional_purpose: "",
    status: "検討中", source: "", notes: "", updated_at: new Date().toISOString(),
  };
}

export default function Story() {
  const { db, upsert, remove } = useStore();
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState("");
  const [editing, setEditing] = useState<StoryItem | null>(null);
  const [isNew, setIsNew] = useState(false);

  const focusId = params.get("focus");
  const selected = db.story.find((s) => s.id === focusId) ?? null;
  const select = (id: string | null) => (id ? setParams({ focus: id }) : setParams({}));

  const arcs = useMemo(() => {
    const filtered = db.story.filter(
      (s) => !q || [s.title, s.summary, s.arc, s.chapter, s.notes].join(" ").includes(q)
    );
    const map = new Map<string, StoryItem[]>();
    for (const s of filtered) {
      const key = s.arc || "（アーク未設定）";
      map.set(key, [...(map.get(key) ?? []), s]);
    }
    return [...map.entries()];
  }, [db.story, q]);

  return (
    <div>
      <PageHeader
        title="Story"
        sub={`章・シーン・伏線の管理 ${db.story.length}件`}
        action={<AddButton label="章 / シーン追加" onClick={() => { setEditing(emptyStory()); setIsNew(true); }} />}
      />
      <div className="mb-4"><SearchBox value={q} onChange={setQ} placeholder="タイトル・概要で検索…" /></div>

      <div className="grid lg:grid-cols-[1fr_1.2fr] gap-6 items-start">
        <div className="space-y-6">
          {arcs.map(([arc, items]) => (
            <div key={arc}>
              <h2 className="font-title text-sm tracking-widest text-gold mb-2">{arc}</h2>
              <div className="space-y-2 border-l border-line pl-4">
                {items.map((s) => (
                  <button
                    key={s.id}
                    onClick={() => select(s.id)}
                    className={`card w-full text-left p-3.5 block relative ${selected?.id === s.id ? "border-ember/70" : ""}`}
                  >
                    <span className="absolute -left-[21px] top-5 w-2 h-2 rounded-full bg-deepblue border border-line" />
                    <div className="flex items-center gap-2">
                      <span className="text-[10px] text-dim border border-line rounded px-1.5 py-0.5 shrink-0">{s.chapter}</span>
                      <span className="text-sm font-medium truncate">{s.title}</span>
                      <span className="ml-auto shrink-0"><StatusBadge status={s.status} /></span>
                    </div>
                    <p className="text-xs text-dim mt-1.5 line-clamp-2">{s.summary}</p>
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>

        <div className="sticky top-8">
          {selected ? (
            <div className="card p-6 space-y-5">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <div className="text-xs text-gold tracking-widest">{selected.arc}／{selected.chapter}／{selected.scene}</div>
                  <h2 className="font-title text-lg mt-1">{selected.title}</h2>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <StatusBadge status={selected.status} />
                  <button onClick={() => { setEditing(selected); setIsNew(false); }} className="text-xs px-3 py-1.5 rounded border border-line text-dim hover:text-ink">編集</button>
                  <button
                    onClick={() => { if (confirm("削除しますか？")) { remove("story", selected.id); select(null); } }}
                    className="text-xs px-3 py-1.5 rounded border border-blood/40 text-ember hover:bg-blood/20"
                  >削除</button>
                </div>
              </div>
              <Field label="概要">{selected.summary}</Field>
              <div className="grid sm:grid-cols-2 gap-4">
                <Field label="伏線">{selected.foreshadowing || "—"}</Field>
                <Field label="回収予定">{selected.payoff || "—"}</Field>
              </div>
              <Field label="感情的な目的（感情曲線）">{selected.emotional_purpose || "—"}</Field>
              <Field label="関連キャラクター"><LinkChips names={selected.characters} /></Field>
              <Field label="出典">{selected.source || "—"}</Field>
              <Field label="制作メモ">{selected.notes || "—"}</Field>
            </div>
          ) : (
            <div className="card p-10 text-center text-dim text-sm">左の一覧から章・シーンを選択</div>
          )}
        </div>
      </div>

      <Modal open={!!editing} onClose={() => setEditing(null)} title={isNew ? "章 / シーン追加" : "章 / シーン編集"}>
        {editing && (
          <EntityForm
            fields={fields}
            initial={editing}
            onCancel={() => setEditing(null)}
            onSubmit={(v) => { upsert("story", v); setEditing(null); select(v.id); }}
          />
        )}
      </Modal>
    </div>
  );
}
