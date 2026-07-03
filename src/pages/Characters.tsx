import { useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { newId, useStore } from "../store";
import type { Character } from "../types";
import {
  AddButton, EntityForm, Field, LinkChips, Modal, PageHeader, SearchBox, StatusBadge,
  type FieldDef,
} from "../components/ui";

const fields: FieldDef[] = [
  { key: "name", label: "名前", type: "text" },
  { key: "role", label: "役割", type: "text" },
  { key: "age", label: "年齢", type: "text" },
  { key: "status", label: "ステータス", type: "select", options: ["採用", "検討中", "保留", "没", "将来"] },
  { key: "appearance", label: "外見", type: "textarea" },
  { key: "personality", label: "性格", type: "textarea" },
  { key: "speech_style", label: "口調", type: "textarea" },
  { key: "ability", label: "能力（解奪・従光・ナバーナ等）", type: "textarea" },
  { key: "trauma", label: "トラウマ / 過去", type: "textarea" },
  { key: "desire", label: "望み", type: "textarea" },
  { key: "fear", label: "恐れ", type: "textarea" },
  { key: "theme", label: "テーマ", type: "textarea" },
  { key: "relationships", label: "関係性（関連キャラ・組織）", type: "tags" },
  { key: "scenes", label: "登場シーン", type: "tags" },
  { key: "images", label: "関連画像（ファイル名/URL）", type: "tags" },
  { key: "source", label: "出典（元資料）", type: "text" },
  { key: "notes", label: "制作メモ", type: "textarea" },
];

function emptyCharacter(): Character {
  return {
    id: newId("chr"), name: "", role: "", age: "", appearance: "", personality: "",
    speech_style: "", trauma: "", desire: "", fear: "", ability: "", relationships: [],
    theme: "", status: "検討中", source: "", notes: "", images: [], scenes: [],
    updated_at: new Date().toISOString(),
  };
}

export default function Characters() {
  const { db, upsert, remove } = useStore();
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState("");
  const [editing, setEditing] = useState<Character | null>(null);
  const [isNew, setIsNew] = useState(false);

  const focusId = params.get("focus");
  const selected = db.characters.find((c) => c.id === focusId) ?? null;

  const list = useMemo(
    () =>
      db.characters.filter(
        (c) =>
          !q ||
          [c.name, c.role, c.theme, c.notes, c.ability].join(" ").includes(q)
      ),
    [db.characters, q]
  );

  const select = (id: string | null) => {
    if (id) setParams({ focus: id });
    else setParams({});
  };

  return (
    <div>
      <PageHeader
        title="Characters"
        sub={`登場人物・存在 ${db.characters.length}件`}
        action={<AddButton label="キャラクター追加" onClick={() => { setEditing(emptyCharacter()); setIsNew(true); }} />}
      />
      <div className="mb-4"><SearchBox value={q} onChange={setQ} placeholder="名前・役割・テーマで検索…" /></div>

      <div className="grid lg:grid-cols-[1fr_1.2fr] gap-6 items-start">
        <div className="space-y-3">
          {list.map((c) => (
            <button
              key={c.id}
              onClick={() => select(c.id)}
              className={`card w-full text-left p-4 block transition-all ${selected?.id === c.id ? "border-ember/70 shadow-lg shadow-blood/10" : ""}`}
            >
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-full bg-deep border border-line flex items-center justify-center font-title text-sm shrink-0">
                  {c.name.slice(0, 1) || "？"}
                </div>
                <div className="min-w-0">
                  <div className="font-medium truncate">{c.name}</div>
                  <div className="text-xs text-dim truncate">{c.role}</div>
                </div>
                <span className="ml-auto shrink-0"><StatusBadge status={c.status} /></span>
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
                  <p className="text-dim text-sm mt-1">{selected.role}・{selected.age}歳相当</p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <StatusBadge status={selected.status} />
                  <button onClick={() => { setEditing(selected); setIsNew(false); }} className="text-xs px-3 py-1.5 rounded border border-line text-dim hover:text-ink">編集</button>
                  <button
                    onClick={() => { if (confirm(`「${selected.name}」を削除しますか？`)) { remove("characters", selected.id); select(null); } }}
                    className="text-xs px-3 py-1.5 rounded border border-blood/40 text-ember hover:bg-blood/20"
                  >削除</button>
                </div>
              </div>
              <div className="grid sm:grid-cols-2 gap-4">
                <Field label="外見">{selected.appearance || "—"}</Field>
                <Field label="性格">{selected.personality || "—"}</Field>
                <Field label="口調">{selected.speech_style || "—"}</Field>
                <Field label="能力">{selected.ability || "—"}</Field>
                <Field label="トラウマ / 過去">{selected.trauma || "—"}</Field>
                <Field label="望み">{selected.desire || "—"}</Field>
                <Field label="恐れ">{selected.fear || "—"}</Field>
                <Field label="テーマ">{selected.theme || "—"}</Field>
              </div>
              <Field label="関係性"><LinkChips names={selected.relationships} /></Field>
              <Field label="登場シーン"><LinkChips names={selected.scenes} /></Field>
              <Field label="関連画像">{selected.images.length ? selected.images.join(" / ") : "未登録（04_generated_images から紐付け予定）"}</Field>
              <Field label="出典">{selected.source || "—"}</Field>
              <Field label="制作メモ">{selected.notes || "—"}</Field>
            </div>
          ) : (
            <div className="card p-10 text-center text-dim text-sm">左の一覧からキャラクターを選択</div>
          )}
        </div>
      </div>

      <Modal open={!!editing} onClose={() => setEditing(null)} title={isNew ? "キャラクター追加" : "キャラクター編集"}>
        {editing && (
          <EntityForm
            fields={fields}
            initial={editing}
            onCancel={() => setEditing(null)}
            onSubmit={(v) => { upsert("characters", v); setEditing(null); select(v.id); }}
          />
        )}
      </Modal>
    </div>
  );
}
