import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { newId, useStore } from "../store";
import type { Task, TaskStatus } from "../types";
import {
  AddButton, EntityForm, Field, LinkChips, Modal, PageHeader, StatusBadge,
  type FieldDef,
} from "../components/ui";

const COLUMNS: TaskStatus[] = ["未着手", "進行中", "完了"];

const fields: FieldDef[] = [
  { key: "title", label: "タイトル", type: "text" },
  { key: "description", label: "内容", type: "textarea" },
  { key: "priority", label: "優先度", type: "select", options: ["高", "中", "低"] },
  { key: "status", label: "ステータス", type: "select", options: [...COLUMNS] },
  { key: "due_date", label: "締切", type: "date" },
  { key: "related_items", label: "関連資料・項目", type: "tags" },
];

function emptyTask(): Task {
  return {
    id: newId("tsk"), title: "", description: "", priority: "中", status: "未着手",
    due_date: "", related_items: [], updated_at: new Date().toISOString(),
  };
}

export default function Tasks() {
  const { db, upsert, remove } = useStore();
  const [params, setParams] = useSearchParams();
  const [editing, setEditing] = useState<Task | null>(null);
  const [isNew, setIsNew] = useState(false);

  const focusId = params.get("focus");
  const selected = db.tasks.find((t) => t.id === focusId) ?? null;
  const select = (id: string | null) => (id ? setParams({ focus: id }) : setParams({}));

  const move = (t: Task, dir: 1 | -1) => {
    const idx = COLUMNS.indexOf(t.status) + dir;
    if (idx < 0 || idx >= COLUMNS.length) return;
    upsert("tasks", { ...t, status: COLUMNS[idx] });
  };

  const overdue = (t: Task) =>
    t.status !== "完了" && t.due_date && t.due_date < new Date().toISOString().slice(0, 10);

  return (
    <div>
      <PageHeader
        title="Tasks"
        sub={`制作TODO ${db.tasks.filter((t) => t.status !== "完了").length}件が未完了`}
        action={<AddButton label="タスク追加" onClick={() => { setEditing(emptyTask()); setIsNew(true); }} />}
      />

      <div className="grid md:grid-cols-3 gap-4 mb-6">
        {COLUMNS.map((col) => {
          const items = db.tasks
            .filter((t) => t.status === col)
            .sort((a, b) => "高中低".indexOf(a.priority) - "高中低".indexOf(b.priority));
          return (
            <div key={col} className="bg-panel/50 border border-line rounded-xl p-3">
              <div className="flex items-center justify-between px-1 mb-3">
                <h2 className="font-title text-sm tracking-widest text-dim">{col}</h2>
                <span className="text-xs text-dim">{items.length}</span>
              </div>
              <div className="space-y-2.5">
                {items.map((t) => (
                  <div
                    key={t.id}
                    className={`card p-3.5 cursor-pointer ${selected?.id === t.id ? "border-ember/70" : ""}`}
                    onClick={() => select(t.id)}
                  >
                    <div className="flex items-center gap-2">
                      <StatusBadge status={t.priority} />
                      {t.due_date && (
                        <span className={`text-[10px] ${overdue(t) ? "text-ember" : "text-dim"}`}>
                          〆 {t.due_date}{overdue(t) && " 期限超過"}
                        </span>
                      )}
                    </div>
                    <div className="text-sm font-medium mt-2 leading-snug">{t.title}</div>
                    <div className="flex gap-1.5 mt-2.5">
                      <button
                        onClick={(e) => { e.stopPropagation(); move(t, -1); }}
                        disabled={col === "未着手"}
                        className="text-xs px-2 py-1 rounded border border-line text-dim hover:text-ink disabled:opacity-30"
                      >←</button>
                      <button
                        onClick={(e) => { e.stopPropagation(); move(t, 1); }}
                        disabled={col === "完了"}
                        className="text-xs px-2 py-1 rounded border border-line text-dim hover:text-ink disabled:opacity-30"
                      >→</button>
                    </div>
                  </div>
                ))}
                {items.length === 0 && <p className="text-dim text-xs px-1 py-2">なし</p>}
              </div>
            </div>
          );
        })}
      </div>

      {selected && (
        <div className="card p-6 space-y-4">
          <div className="flex items-start justify-between gap-4">
            <h2 className="font-title text-lg">{selected.title}</h2>
            <div className="flex items-center gap-2 shrink-0">
              <StatusBadge status={selected.priority} />
              <StatusBadge status={selected.status} />
              <button onClick={() => { setEditing(selected); setIsNew(false); }} className="text-xs px-3 py-1.5 rounded border border-line text-dim hover:text-ink">編集</button>
              <button
                onClick={() => { if (confirm("削除しますか？")) { remove("tasks", selected.id); select(null); } }}
                className="text-xs px-3 py-1.5 rounded border border-blood/40 text-ember hover:bg-blood/20"
              >削除</button>
            </div>
          </div>
          <Field label="内容">{selected.description || "—"}</Field>
          <div className="grid sm:grid-cols-2 gap-4">
            <Field label="締切">{selected.due_date || "—"}</Field>
            <Field label="関連資料・項目"><LinkChips names={selected.related_items} /></Field>
          </div>
        </div>
      )}

      <Modal open={!!editing} onClose={() => setEditing(null)} title={isNew ? "タスク追加" : "タスク編集"}>
        {editing && (
          <EntityForm
            fields={fields}
            initial={editing}
            onCancel={() => setEditing(null)}
            onSubmit={(v) => { upsert("tasks", v); setEditing(null); select(v.id); }}
          />
        )}
      </Modal>
    </div>
  );
}
