import { NavLink, Outlet } from "react-router-dom";

const nav = [
  { to: "/", label: "Dashboard", jp: "全体状況", exact: true },
  { to: "/characters", label: "Characters", jp: "キャラクター" },
  { to: "/story", label: "Story", jp: "物語・章" },
  { to: "/universe", label: "Universe", jp: "世界設定" },
  { to: "/timeline", label: "Timeline", jp: "時系列" },
  { to: "/ideas", label: "Ideas", jp: "アイデア" },
  { to: "/tasks", label: "Tasks", jp: "タスク" },
  { to: "/export", label: "AI Export", jp: "AI 出力" },
];

export default function Layout() {
  return (
    <div className="flex min-h-screen">
      <aside className="w-60 shrink-0 border-r border-line bg-panel/80 backdrop-blur flex flex-col sticky top-0 h-screen">
        <div className="px-5 py-6 border-b border-line">
          <div className="font-title text-lg leading-tight tracking-[0.2em] text-ink">
            COME
            <br />
            CLOSER
            <span className="text-ember"> OS</span>
          </div>
          <div className="text-[10px] text-dim mt-2 tracking-widest">
            CREATIONS — SINGLE SOURCE OF TRUTH
          </div>
        </div>
        <nav className="flex-1 py-4">
          {nav.map((n) => (
            <NavLink
              key={n.to}
              to={n.to}
              end={n.exact}
              className={({ isActive }) =>
                `flex items-baseline justify-between px-5 py-2.5 text-sm transition-colors border-l-2 ${
                  isActive
                    ? "border-ember text-ink bg-deepblue/20"
                    : "border-transparent text-dim hover:text-ink hover:bg-panel2/60"
                }`
              }
            >
              <span>{n.label}</span>
              <span className="text-[10px] opacity-60">{n.jp}</span>
            </NavLink>
          ))}
        </nav>
        <div className="px-5 py-4 border-t border-line text-[10px] text-dim leading-relaxed">
          Phase 2 (Universe / Timeline)
          <br />
          Next: Design / Marketing / Theme Graph
        </div>
      </aside>
      <main className="flex-1 min-w-0 px-8 py-8 max-w-6xl">
        <Outlet />
      </main>
    </div>
  );
}
