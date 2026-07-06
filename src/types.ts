export type EntityStatus = "採用" | "検討中" | "保留" | "没" | "将来";
export type TaskStatus = "未着手" | "進行中" | "完了";
export type Priority = "高" | "中" | "低";

export interface Character {
  id: string;
  name: string;
  role: string;
  age: string;
  appearance: string;
  personality: string;
  speech_style: string;
  trauma: string;
  desire: string;
  fear: string;
  ability: string;
  relationships: string[];
  theme: string;
  status: EntityStatus;
  source: string;
  notes: string;
  images: string[];
  scenes: string[];
  updated_at: string;
}

export interface StoryItem {
  id: string;
  title: string;
  arc: string;
  chapter: string;
  scene: string;
  summary: string;
  characters: string[];
  foreshadowing: string;
  payoff: string;
  emotional_purpose: string;
  status: EntityStatus;
  source: string;
  notes: string;
  updated_at: string;
}

export interface Idea {
  id: string;
  title: string;
  category: string;
  description: string;
  status: EntityStatus;
  reason: string;
  related_items: string[];
  source: string;
  updated_at: string;
}

export interface Task {
  id: string;
  title: string;
  description: string;
  priority: Priority;
  status: TaskStatus;
  due_date: string;
  related_items: string[];
  updated_at: string;
}

export interface WorldSetting {
  id: string;
  name: string;
  category: string;
  summary: string;
  rules: string;
  related_items: string[];
  status: EntityStatus;
  source: string;
  notes: string;
  updated_at: string;
}

export interface TimelineEvent {
  id: string;
  title: string;
  era: string;
  when: string;
  description: string;
  characters: string[];
  related_items: string[];
  status: EntityStatus;
  source: string;
  notes: string;
  updated_at: string;
}

export interface DB {
  characters: Character[];
  story: StoryItem[];
  ideas: Idea[];
  tasks: Task[];
  world: WorldSetting[];
  timeline: TimelineEvent[];
}

export type Kind = keyof DB;
