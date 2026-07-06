import { useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { newId, useStore } from "../store";
import type { TimelineEvent } from "../types";
import {
  AddButton, EntityForm, Field, LinkChips, Modal, PageHeader, SearchBox, StatusBadge,
  type FieldDef,
} from "../components/ui";

const fields: FieldDef[] = [
  { key: "title", label: "出来事", type: "text" },
  { key: "era", label: "時代 / 章", type: "text", placeholder: "例: 過去（アメリカ時代）、本編 第1章" },
  { key: "when", label: "時期（作中時間・ビート）", type: "text", placeholder: "例: 本編開始の2年前、Midpoint" },
  { key: "status", label: "ステータス", type: "select", options: ["採用", "検討中", "保留", "没", "将来"] },
  { key: "description", label: "内容", type: "textarea" },
  { key: "characters", label: "関連キャラ", type: "tags" },
  { key: "related_items", label: "関連項目", type: "tags" },
  { key: "source", label: "出典（元資料）", type: "text" },
  { key: "notes", label: "制作メモ", type: "textarea" },
];

function emptyEvent(): TimelineEvent {
  return {
    id: newId("tml"), title: "", era: "", when: "", description: "",
    characters: [], related_items: [], status: "検討中", source: "", notes: "",
    updated_at: new Date().toISOString(),
  };
}

export default function Timeline() {
  const { db, upsert, remove } = useStore();
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState("");
  const [editing, setEditing] = useState<TimelineEvent | null>(null);
  const [isNew, setIsNew] = useState(false);

  const focusId = params.get("focus");
  const selected = db.timeline.find((e) => e.id === focusId) ?? null;

  const filtered = useMemo(
    () =>
      db.timeline.filter(
        (e) =>
          !q ||
          [e.title, e.era, e.when, e.description, e.notes].join(" ").includes(q)
      ),
    [db.timeline, q]
  );

  /** 時代ごとにグルーピング（配列内の初出順を保持） */
  const groups = useMemo(() => {
    const map = new Map<string, TimelineEvent[]>();
    for (const e of filtered) {
      const key = e.era || "（時代未設定）";
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(e);
    }
    return [...map.entries()];
  }, [filtered]);

  const select = (id: string | null) => {
    if (id) setParams({ focus: id });
    else setParams({});
  };

  return (
    <div>
      <PageHeader
        title="Timeline"
        sub={`作中時系列 ${db.timeline.length}件`}
        action={<AddButton label="出来事追加" onClick={() => { setEditing(emptyEvent()); setIsNew(true); }} />}
      />
      <div className="mb-4"><SearchBox value={q} onChange={setQ} placeholder="出来事・時代・内容で検索…" /></div>

      <div className="grid lg:grid-cols-[1fr_1.2fr] gap-6 items-start">
        <div>
          {groups.map(([era, events]) => (
            <div key={era} className="mb-6">
              <div className="text-xs text-gold tracking-widest mb-3">{era}</div>
              <div className="border-l-2 border-line ml-1.5 pl-5 space-y-3">
                {events.map((e) => (
                  <button
                    key={e.id}
                    onClick={() => select(e.id)}
                    className={`card relative w-full text-left p-4 block transition-all ${selected?.id === e.id ? "border-ember/70 shadow-lg shadow-blood/10" : ""}`}
                  >
                    <span
                      className={`absolute -left-[27px] top-5 w-2.5 h-2.5 rounded-full border-2 ${
                        selected?.id === e.id ? "bg-ember border-ember" : "bg-deep border-line"
                      }`}
                    />
                    <div className="flex items-center gap-3">
                      <div className="min-w-0">
                        <div className="font-medium truncate">{e.title}</div>
                        <div className="text-xs text-dim truncate">{e.when || "—"}</div>
                      </div>
                      <span className="ml-auto shrink-0"><StatusBadge status={e.status} /></span>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          ))}
          {filtered.length === 0 && <p className="text-dim text-sm">該当なし</p>}
        </div>

        <div className="sticky top-8">
          {selected ? (
            <div className="card p-6 space-y-5">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <h2 className="font-title text-xl">{selected.title}</h2>
                  <p className="text-dim text-sm mt-1">{selected.era}・{selected.when || "時期未設定"}</p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <StatusBadge status={selected.status} />
                  <button onClick={() => { setEditing(selected); setIsNew(false); }} className="text-xs px-3 py-1.5 rounded border border-line text-dim hover:text-ink">編集</button>
                  <button
                    onClick={() => { if (confirm(`「${selected.title}」を削除しますか？`)) { remove("timeline", selected.id); select(null); } }}
                    className="text-xs px-3 py-1.5 rounded border border-blood/40 text-ember hover:bg-blood/20"
                  >削除</button>
                </div>
              </div>
              <Field label="内容">{selected.description || "—"}</Field>
              <Field label="関連キャラ"><LinkChips names={selected.characters} /></Field>
              <Field label="関連項目"><LinkChips names={selected.related_items} /></Field>
              <Field label="出典">{selected.source || "—"}</Field>
              <Field label="制作メモ">{selected.notes || "—"}</Field>
            </div>
          ) : (
            <div className="card p-10 text-center text-dim text-sm">左の年表から出来事を選択</div>
          )}
        </div>
      </div>

      <Modal open={!!editing} onClose={() => setEditing(null)} title={isNew ? "出来事追加" : "出来事編集"}>
        {editing && (
          <EntityForm
            fields={fields}
            initial={editing}
            onCancel={() => setEditing(null)}
            onSubmit={(v) => { upsert("timeline", v); setEditing(null); select(v.id); }}
          />
        )}
      </Modal>
    </div>
  );
}
