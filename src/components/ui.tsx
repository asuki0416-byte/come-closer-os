import { type ReactNode, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { findLinkTarget, useStore } from "../store";

export function StatusBadge({ status }: { status: string }) {
  const map: Record<string, string> = {
    採用: "bg-deepblue/30 text-blue-300 border-deepblue/60",
    検討中: "bg-gold/10 text-gold border-gold/40",
    保留: "bg-dim/10 text-dim border-line",
    没: "bg-blood/15 text-ember border-blood/50",
    将来: "bg-purple-900/30 text-purple-300 border-purple-700/50",
    未着手: "bg-dim/10 text-dim border-line",
    進行中: "bg-deepblue/30 text-blue-300 border-deepblue/60",
    完了: "bg-emerald-900/30 text-emerald-300 border-emerald-700/50",
    高: "bg-blood/20 text-ember border-blood/60",
    中: "bg-gold/10 text-gold border-gold/40",
    低: "bg-dim/10 text-dim border-line",
  };
  return (
    <span
      className={`inline-block px-2 py-0.5 rounded text-xs border whitespace-nowrap ${map[status] ?? "bg-panel2 text-dim border-line"}`}
    >
      {status}
    </span>
  );
}

/** 関連項目チップ。クリックで該当エンティティのページへ飛ぶ */
export function LinkChips({ names }: { names: string[] }) {
  const { db } = useStore();
  const navigate = useNavigate();
  if (!names || names.length === 0)
    return <span className="text-dim text-sm">—</span>;
  return (
    <div className="flex flex-wrap gap-1.5">
      {names.map((n) => {
        const target = findLinkTarget(db, n);
        return (
          <button
            key={n}
            onClick={() => target && navigate(`${target.path}?focus=${target.id}`)}
            className={`px-2 py-0.5 rounded-full text-xs border transition-colors ${
              target
                ? "border-deepblue/60 text-blue-300 hover:bg-deepblue/30 cursor-pointer"
                : "border-line text-dim cursor-default"
            }`}
            title={target ? "関連項目へ移動" : "未登録の名前（自由タグ）"}
          >
            {n}
          </button>
        );
      })}
    </div>
  );
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <div className="text-xs text-dim tracking-widest mb-1">{label}</div>
      <div className="text-sm leading-relaxed whitespace-pre-wrap">{children}</div>
    </div>
  );
}

export function Modal({
  open,
  onClose,
  title,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
}) {
  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [onClose]);
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-start justify-center overflow-y-auto py-10 px-4"
      onClick={onClose}
    >
      <div
        className="card w-full max-w-2xl p-6 shadow-2xl shadow-blood/5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-5">
          <h2 className="font-title text-lg text-ink">{title}</h2>
          <button onClick={onClose} className="text-dim hover:text-ink text-xl leading-none">
            ×
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

/* ------- 汎用フォーム ------- */

export interface FieldDef {
  key: string;
  label: string;
  type: "text" | "textarea" | "select" | "tags" | "date";
  options?: string[];
  placeholder?: string;
}

const inputCls =
  "w-full bg-abyss/60 border border-line rounded-md px-3 py-2 text-sm text-ink placeholder:text-dim/50";

export function EntityForm({
  fields,
  initial,
  onSubmit,
  onCancel,
  submitLabel = "保存",
}: {
  fields: FieldDef[];
  initial: Record<string, any>;
  onSubmit: (values: Record<string, any>) => void;
  onCancel: () => void;
  submitLabel?: string;
}) {
  const [values, setValues] = useState<Record<string, any>>(() => {
    const v: Record<string, any> = { ...initial };
    for (const f of fields) {
      if (f.type === "tags" && Array.isArray(v[f.key])) {
        v[f.key] = (v[f.key] as string[]).join("、");
      }
    }
    return v;
  });

  const set = (k: string, val: any) => setValues((p) => ({ ...p, [k]: val }));

  const handleSubmit = () => {
    const out: Record<string, any> = { ...initial, ...values };
    for (const f of fields) {
      if (f.type === "tags") {
        out[f.key] = String(values[f.key] ?? "")
          .split(/[、,]/)
          .map((s: string) => s.trim())
          .filter(Boolean);
      }
    }
    onSubmit(out);
  };

  return (
    <div className="space-y-4">
      {fields.map((f) => (
        <div key={f.key}>
          <label className="block text-xs text-dim tracking-widest mb-1">
            {f.label}
            {f.type === "tags" && (
              <span className="ml-2 opacity-60">（「、」区切りで複数入力）</span>
            )}
          </label>
          {f.type === "textarea" ? (
            <textarea
              className={`${inputCls} min-h-24`}
              value={values[f.key] ?? ""}
              placeholder={f.placeholder}
              onChange={(e) => set(f.key, e.target.value)}
            />
          ) : f.type === "select" ? (
            <select
              className={inputCls}
              value={values[f.key] ?? f.options?.[0]}
              onChange={(e) => set(f.key, e.target.value)}
            >
              {f.options?.map((o) => (
                <option key={o} value={o}>
                  {o}
                </option>
              ))}
            </select>
          ) : (
            <input
              type={f.type === "date" ? "date" : "text"}
              className={inputCls}
              value={values[f.key] ?? ""}
              placeholder={f.placeholder}
              onChange={(e) => set(f.key, e.target.value)}
            />
          )}
        </div>
      ))}
      <div className="flex justify-end gap-3 pt-2">
        <button
          onClick={onCancel}
          className="px-4 py-2 text-sm rounded-md border border-line text-dim hover:text-ink"
        >
          キャンセル
        </button>
        <button
          onClick={handleSubmit}
          className="px-4 py-2 text-sm rounded-md bg-blood hover:bg-ember text-white font-medium"
        >
          {submitLabel}
        </button>
      </div>
    </div>
  );
}

export function PageHeader({
  title,
  sub,
  action,
}: {
  title: string;
  sub?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex items-end justify-between mb-6 gap-4 flex-wrap">
      <div>
        <h1 className="font-title text-2xl text-ink">{title}</h1>
        {sub && <p className="text-dim text-sm mt-1">{sub}</p>}
      </div>
      {action}
    </div>
  );
}

export function AddButton({ onClick, label }: { onClick: () => void; label: string }) {
  return (
    <button
      onClick={onClick}
      className="px-4 py-2 text-sm rounded-md bg-blood hover:bg-ember text-white font-medium shadow-lg shadow-blood/20"
    >
      ＋ {label}
    </button>
  );
}

export function SearchBox({
  value,
  onChange,
  placeholder,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
}) {
  return (
    <input
      className="bg-abyss/60 border border-line rounded-md px-3 py-2 text-sm w-full max-w-xs placeholder:text-dim/50"
      value={value}
      placeholder={placeholder ?? "検索…"}
      onChange={(e) => onChange(e.target.value)}
    />
  );
}
