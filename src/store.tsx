import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import type { DB, Kind } from "./types";
import charactersSeed from "./data/characters.json";
import storySeed from "./data/story.json";
import ideasSeed from "./data/ideas.json";
import tasksSeed from "./data/tasks.json";
import worldSeed from "./data/world.json";
import timelineSeed from "./data/timeline.json";

const STORAGE_KEY = "come-closer-os-db-v1";

export function seedDB(): DB {
  return {
    characters: charactersSeed as DB["characters"],
    story: storySeed as DB["story"],
    ideas: ideasSeed as DB["ideas"],
    tasks: tasksSeed as DB["tasks"],
    world: worldSeed as DB["world"],
    timeline: timelineSeed as DB["timeline"],
  };
}

/** Phase 1 の保存データ（world / timeline 無し）をシードで補完する */
export function migrateDB(parsed: any): DB {
  return {
    ...parsed,
    world: Array.isArray(parsed.world) ? parsed.world : (worldSeed as DB["world"]),
    timeline: Array.isArray(parsed.timeline) ? parsed.timeline : (timelineSeed as DB["timeline"]),
  };
}

function loadDB(): DB {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed.characters && parsed.story && parsed.ideas && parsed.tasks) {
        return migrateDB(parsed);
      }
    }
  } catch (e) {
    console.warn("localStorage の読み込みに失敗。シードデータを使用します。", e);
  }
  return seedDB();
}

interface StoreCtx {
  db: DB;
  upsert: (kind: Kind, item: any) => void;
  remove: (kind: Kind, id: string) => void;
  replaceAll: (db: DB) => void;
  resetToSeed: () => void;
}

const Ctx = createContext<StoreCtx | null>(null);

export function newId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

export function StoreProvider({ children }: { children: ReactNode }) {
  const [db, setDb] = useState<DB>(loadDB);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
    } catch (e) {
      console.warn("localStorage への保存に失敗しました。", e);
    }
  }, [db]);

  const upsert = (kind: Kind, item: any) => {
    setDb((prev) => {
      const list = prev[kind] as any[];
      const stamped = { ...item, updated_at: new Date().toISOString() };
      const idx = list.findIndex((x) => x.id === item.id);
      const next =
        idx >= 0
          ? list.map((x, i) => (i === idx ? stamped : x))
          : [stamped, ...list];
      return { ...prev, [kind]: next };
    });
  };

  const remove = (kind: Kind, id: string) => {
    setDb((prev) => ({
      ...prev,
      [kind]: (prev[kind] as any[]).filter((x) => x.id !== id),
    }));
  };

  const replaceAll = (next: DB) => setDb(next);
  const resetToSeed = () => setDb(seedDB());

  return (
    <Ctx.Provider value={{ db, upsert, remove, replaceAll, resetToSeed }}>
      {children}
    </Ctx.Provider>
  );
}

export function useStore(): StoreCtx {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useStore must be used within StoreProvider");
  return ctx;
}

/** 名前から所属コレクションを横断検索してページパスを返す（つながり機能） */
export function findLinkTarget(
  db: DB,
  name: string
): { path: string; id: string } | null {
  const c = db.characters.find((x) => x.name === name || x.name.includes(name));
  if (c) return { path: "/characters", id: c.id };
  const s = db.story.find((x) => x.title === name || x.title.includes(name));
  if (s) return { path: "/story", id: s.id };
  const w = db.world.find((x) => x.name === name || x.name.includes(name));
  if (w) return { path: "/universe", id: w.id };
  const e = db.timeline.find((x) => x.title === name || x.title.includes(name));
  if (e) return { path: "/timeline", id: e.id };
  const i = db.ideas.find((x) => x.title === name || x.title.includes(name));
  if (i) return { path: "/ideas", id: i.id };
  const t = db.tasks.find((x) => x.title === name || x.title.includes(name));
  if (t) return { path: "/tasks", id: t.id };
  return null;
}
