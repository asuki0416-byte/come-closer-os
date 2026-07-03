import { Link } from "react-router-dom";
import { useStore } from "../store";
import { PageHeader, StatusBadge } from "../components/ui";

function Stat({ label, value, tone }: { label: string; value: number; tone?: string }) {
  return (
    <div className="card p-4">
      <div className={`text-3xl font-title ${tone ?? "text-ink"}`}>{value}</div>
      <div className="text-xs text-dim mt-1 tracking-widest">{label}</div>
    </div>
  );
}

export default function Dashboard() {
  const { db } = useStore();

  const all = [
    ...db.characters.map((x) => ({ kind: "キャラ", path: "/characters", id: x.id, title: x.name, status: x.status, updated: x.updated_at, note: x.notes })),
    ...db.story.map((x) => ({ kind: "物語", path: "/story", id: x.id, title: x.title, status: x.status, updated: x.updated_at, note: x.notes })),
    ...db.ideas.map((x) => ({ kind: "アイデア", path: "/ideas", id: x.id, title: x.title, status: x.status, updated: x.updated_at, note: x.reason })),
    ...db.tasks.map((x) => ({ kind: "タスク", path: "/tasks", id: x.id, title: x.title, status: x.status as string, updated: x.updated_at, note: x.description })),
  ];

  const adopted = all.filter((x) => x.status === "採用").length;
  const pending = all.filter((x) => x.status === "保留" || x.status === "検討中").length;
  const rejected = all.filter((x) => x.status === "没").length;
  const future = all.filter((x) => x.status === "将来").length;

  const recent = [...all]
    .sort((a, b) => (b.updated ?? "").localeCompare(a.updated ?? ""))
    .slice(0, 6);

  // 未決事項：検討中/保留、または notes に「未決」「未定」「？」を含むもの
  const undecided = all.filter(
    (x) =>
      x.status === "検討中" ||
      x.status === "保留" ||
      /未決|未定|要検討|\？$/.test(x.note ?? "")
  ).slice(0, 8);

  // 矛盾候補：notes/理由 に整合・矛盾系ワードを含むもの
  const conflicts = all.filter((x) => /整合|矛盾|重複しない|両立/.test(x.note ?? ""));

  const priorityTasks = db.tasks
    .filter((t) => t.status !== "完了")
    .sort((a, b) => "高中低".indexOf(a.priority) - "高中低".indexOf(b.priority))
    .slice(0, 5);

  return (
    <div>
      <PageHeader
        title="Dashboard"
        sub="COME CLOSER CREATIONS — 制作状況の全体像"
      />

      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-8">
        <Stat label="採用済み設定" value={adopted} tone="text-blue-300" />
        <Stat label="検討中・保留" value={pending} tone="text-gold" />
        <Stat label="没案" value={rejected} tone="text-ember" />
        <Stat label="将来使う案" value={future} tone="text-purple-300" />
      </div>

      <div className="grid md:grid-cols-2 gap-6">
        <section className="card p-5">
          <h2 className="font-title text-sm tracking-widest text-dim mb-4">最近更新した項目</h2>
          <ul className="space-y-2.5">
            {recent.map((x) => (
              <li key={x.id} className="flex items-center gap-2 text-sm">
                <span className="text-[10px] text-dim border border-line rounded px-1.5 py-0.5 shrink-0">{x.kind}</span>
                <Link to={`${x.path}?focus=${x.id}`} className="truncate hover:text-blue-300">{x.title}</Link>
                <span className="ml-auto shrink-0"><StatusBadge status={x.status} /></span>
              </li>
            ))}
          </ul>
        </section>

        <section className="card p-5">
          <h2 className="font-title text-sm tracking-widest text-dim mb-4">優先タスク</h2>
          <ul className="space-y-2.5">
            {priorityTasks.map((t) => (
              <li key={t.id} className="flex items-center gap-2 text-sm">
                <StatusBadge status={t.priority} />
                <Link to={`/tasks?focus=${t.id}`} className="truncate hover:text-blue-300">{t.title}</Link>
                <span className="ml-auto text-xs text-dim shrink-0">{t.due_date}</span>
              </li>
            ))}
            {priorityTasks.length === 0 && <li className="text-dim text-sm">未完了タスクなし</li>}
          </ul>
        </section>

        <section className="card p-5">
          <h2 className="font-title text-sm tracking-widest text-dim mb-4">
            未決事項 <span className="text-gold">{undecided.length}</span>
          </h2>
          <ul className="space-y-2.5">
            {undecided.map((x) => (
              <li key={x.id} className="flex items-center gap-2 text-sm">
                <span className="text-[10px] text-dim border border-line rounded px-1.5 py-0.5 shrink-0">{x.kind}</span>
                <Link to={`${x.path}?focus=${x.id}`} className="truncate hover:text-blue-300">{x.title}</Link>
                <span className="ml-auto shrink-0"><StatusBadge status={x.status} /></span>
              </li>
            ))}
          </ul>
        </section>

        <section className="card p-5">
          <h2 className="font-title text-sm tracking-widest text-dim mb-4">
            矛盾・整合チェック候補 <span className="text-ember">{conflicts.length}</span>
          </h2>
          <ul className="space-y-2.5">
            {conflicts.map((x) => (
              <li key={x.id} className="text-sm">
                <Link to={`${x.path}?focus=${x.id}`} className="hover:text-blue-300">{x.title}</Link>
                <p className="text-xs text-dim mt-0.5 line-clamp-2">{x.note}</p>
              </li>
            ))}
            {conflicts.length === 0 && <li className="text-dim text-sm">候補なし</li>}
          </ul>
        </section>
      </div>
    </div>
  );
}
