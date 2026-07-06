import { useRef, useState } from "react";
import { migrateDB, useStore } from "../store";
import { PageHeader } from "../components/ui";
import type { DB } from "../types";

type ExportKind = "overview" | "characters" | "world" | "bible" | "prompts" | "json";

function md(db: DB, kind: ExportKind): string {
  const line = "\n\n---\n\n";
  const header = `# COME CLOSER CREATIONS\n\n> 長編創作IP「COME CLOSER」のプロジェクトデータ出力（COME CLOSER OS より生成 / ${new Date().toLocaleDateString("ja-JP")}）\n`;

  const charBlock = (full: boolean) =>
    db.characters
      .map((c) => {
        const base = `## ${c.name}（${c.role}）\n- 年齢: ${c.age}\n- ステータス: ${c.status}\n- 外見: ${c.appearance}\n- 性格: ${c.personality}\n- 口調: ${c.speech_style}\n- 能力: ${c.ability}`;
        const deep = `\n- トラウマ/過去: ${c.trauma}\n- 望み: ${c.desire}\n- 恐れ: ${c.fear}\n- テーマ: ${c.theme}\n- 関係性: ${c.relationships.join("、") || "—"}\n- 登場シーン: ${c.scenes.join("、") || "—"}\n- メモ: ${c.notes}`;
        return full ? base + deep : base;
      })
      .join("\n\n");

  const storyBlock = db.story
    .map(
      (s) =>
        `## ${s.title}\n- ${s.arc}／${s.chapter}／${s.scene}（${s.status}）\n- 概要: ${s.summary}\n- 関連キャラ: ${s.characters.join("、") || "—"}\n- 伏線: ${s.foreshadowing}\n- 回収予定: ${s.payoff}\n- 感情的な目的: ${s.emotional_purpose}\n- メモ: ${s.notes}`
    )
    .join("\n\n");

  const settingsBlock = db.world
    .filter((w) => w.status !== "没")
    .map((w) => `## ${w.name}（${w.category}／${w.status}）\n${w.summary}\n- ルール: ${w.rules || "—"}\n- 関連: ${w.related_items.join("、") || "—"}`)
    .join("\n\n");

  const worldIdeas = db.ideas.filter((i) => ["世界観", "設定", "能力", "テーマ"].includes(i.category) && i.status !== "没");
  const worldBlock =
    settingsBlock +
    "\n\n# 関連アイデア（未昇格）\n\n" +
    worldIdeas
      .map((i) => `## ${i.title}（${i.category}／${i.status}）\n${i.description}\n- 判断理由: ${i.reason}\n- 関連: ${i.related_items.join("、") || "—"}`)
      .join("\n\n");

  const timelineBlock = db.timeline
    .filter((e) => e.status !== "没")
    .map((e) => `## ${e.title}（${e.era}／${e.when || "時期未設定"}）\n${e.description}\n- 関連キャラ: ${e.characters.join("、") || "—"}`)
    .join("\n\n");

  switch (kind) {
    case "overview":
      return (
        header +
        line +
        `## 作品概要\n- タイトル: COME CLOSER\n- 形式: 長編（将来的に小説・漫画・アニメ・映画・ゲーム・音楽・MV・グッズ展開を想定）\n- 中心テーマ: 忘却は救済か冒涜か → 「あなたにとっての愛の形は何か」\n- トーン: 現代ホラー×昭和的ホラーの融合。宗教的・夢・記憶・死の雰囲気。\n\n## 数値サマリー\n- キャラクター: ${db.characters.length}件\n- ストーリー項目: ${db.story.length}件\n- 世界設定: ${db.world.length}件\n- 時系列: ${db.timeline.length}件\n- アイデア: ${db.ideas.length}件（採用 ${db.ideas.filter((i) => i.status === "採用").length} / 没 ${db.ideas.filter((i) => i.status === "没").length}）\n- タスク: ${db.tasks.length}件\n\n## 主要キャラクター（要約）\n\n` +
        charBlock(false)
      );
    case "characters":
      return header + line + `# キャラクター設定（全${db.characters.length}件）\n\n` + charBlock(true);
    case "world":
      return header + line + `# 世界観・設定資料\n\n` + worldBlock;
    case "bible":
      return (
        header + line +
        `# ストーリーBible\n\n## テーマ\n忘却は救済か冒涜か → 「あなたにとっての愛の形は何か」\n\n## 構成（Save the Cat 15ビート準拠）\n\n` +
        storyBlock + line + `# 作中時系列\n\n` + timelineBlock + line + `# キャラクター\n\n` + charBlock(true) + line + `# 世界観・ルール\n\n` + worldBlock
      );
    case "prompts":
      return (
        header + line +
        `# 画像生成プロンプト（キャラクター別）\n\n共通スタイル: dark atmospheric Japanese horror-fantasy, deep blue and black palette with crimson accents, religious and dreamlike mood, cinematic lighting\n\n` +
        db.characters
          .filter((c) => c.status !== "没")
          .map(
            (c) =>
              `## ${c.name}\n\`\`\`\n${c.name} (${c.role}), ${c.age}. ${c.appearance || "外見未設定"} 雰囲気: ${c.theme || c.personality}. dark atmospheric Japanese horror-fantasy, deep blue and black palette with crimson accents, cinematic lighting --ar 2:3\n\`\`\``
          )
          .join("\n\n")
      );
    case "json":
      return JSON.stringify(db, null, 2);
  }
}

const KINDS: { key: ExportKind; label: string; desc: string }[] = [
  { key: "overview", label: "プロジェクト概要", desc: "AIに作品を説明する導入用" },
  { key: "characters", label: "キャラ設定", desc: "全キャラクターの完全版" },
  { key: "world", label: "世界観設定", desc: "世界観・設定・能力・テーマ" },
  { key: "bible", label: "ストーリーBible", desc: "構成＋キャラ＋世界観の完全版" },
  { key: "prompts", label: "画像生成プロンプト", desc: "キャラ別プロンプト集" },
  { key: "json", label: "JSON（全データ）", desc: "バックアップ / インポート用" },
];

export default function AIExport() {
  const { db, replaceAll, resetToSeed } = useStore();
  const [kind, setKind] = useState<ExportKind>("overview");
  const [copied, setCopied] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const text = md(db, kind);

  const copy = async () => {
    await navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const download = () => {
    const ext = kind === "json" ? "json" : "md";
    const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `come-closer-${kind}.${ext}`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const importJson = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        if (parsed.characters && parsed.story && parsed.ideas && parsed.tasks) {
          replaceAll(migrateDB(parsed));
          alert("インポートしました。");
        } else {
          alert("形式が不正です。characters / story / ideas / tasks を含むJSONを指定してください。");
        }
      } catch {
        alert("JSONの解析に失敗しました。");
      }
    };
    reader.readAsText(file);
  };

  return (
    <div>
      <PageHeader
        title="AI Export"
        sub="現在の全データを、AIに渡すためのテキスト形式で出力"
      />

      <div className="grid sm:grid-cols-3 gap-3 mb-6">
        {KINDS.map((k) => (
          <button
            key={k.key}
            onClick={() => setKind(k.key)}
            className={`card text-left p-4 ${kind === k.key ? "border-ember/70 bg-blood/5" : ""}`}
          >
            <div className="text-sm font-medium">{k.label}</div>
            <div className="text-xs text-dim mt-1">{k.desc}</div>
          </button>
        ))}
      </div>

      <div className="flex flex-wrap gap-3 mb-4">
        <button onClick={copy} className="px-4 py-2 text-sm rounded-md bg-blood hover:bg-ember text-white font-medium">
          {copied ? "コピーしました ✓" : "クリップボードにコピー"}
        </button>
        <button onClick={download} className="px-4 py-2 text-sm rounded-md border border-line text-dim hover:text-ink">
          ファイルとして保存
        </button>
        <div className="ml-auto flex gap-3">
          <input
            ref={fileRef}
            type="file"
            accept=".json"
            className="hidden"
            onChange={(e) => e.target.files?.[0] && importJson(e.target.files[0])}
          />
          <button onClick={() => fileRef.current?.click()} className="px-4 py-2 text-sm rounded-md border border-deepblue/60 text-blue-300 hover:bg-deepblue/20">
            JSONインポート
          </button>
          <button
            onClick={() => confirm("全データを初期サンプルに戻します。よろしいですか？") && resetToSeed()}
            className="px-4 py-2 text-sm rounded-md border border-blood/40 text-ember hover:bg-blood/20"
          >
            シードに初期化
          </button>
        </div>
      </div>

      <pre className="card p-5 text-xs leading-relaxed whitespace-pre-wrap max-h-[60vh] overflow-y-auto text-ink/90">
        {text}
      </pre>
    </div>
  );
}
