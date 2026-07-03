# COME CLOSER OS

長編創作IP「COME CLOSER CREATIONS」の制作管理OS（MVP / Phase 1）。
設定・キャラクター・物語・アイデア・タスクを一元管理する Single Source of Truth。

## 一番かんたんな起動方法（インストール不要）

`standalone/index.html` をダブルクリックしてブラウザで開くだけ。
Node.js が無くても動く完全版（6ページ全部入り）。データは localStorage に保存され、
React 版と同じ保存キーを共有しているので、後で React 版に移行してもデータは引き継がれる。

## React 版の起動方法

```bash
cd ~/Desktop/come-closer-os
npm install   # 初回のみ
npm run dev   # http://localhost:5173 をブラウザで開く
```

## ページ構成（Phase 1）

| ページ | 内容 |
|---|---|
| Dashboard | 採用/保留/没の集計、最近の更新、未決事項、矛盾候補、優先タスク |
| Characters | キャラクター一覧＋詳細（外見・性格・口調・能力・過去・関係性・登場シーン）CRUD |
| Story | アーク→章→シーンの管理、伏線と回収予定、感情曲線上の目的 |
| Ideas | 採用 / 検討中 / 保留 / 没 / 将来 のアイデア管理 |
| Tasks | 3カラムのカンバン（未着手/進行中/完了）、優先度、締切 |
| AI Export | 概要・キャラ設定・世界観・ストーリーBible・画像生成プロンプト・JSONを出力 |

## データ管理

- 初期データ: `src/data/*.json`（直接編集OK。編集後は AI Export →「シードに初期化」で反映）
- アプリ内での編集は **localStorage** に保存される（キー: `come-closer-os-db-v1`）
- バックアップ: AI Export → JSON → ファイルとして保存
- 復元: AI Export → JSONインポート

## つながり（Theme Graph の種）

各項目の「関係性」「関連項目」に登録した名前はチップとして表示され、
クリックすると該当するキャラクター/章/アイデア/タスクへジャンプする。
未登録の名前は自由タグとして残る（後で実体を作れば自動的にリンク化）。

## Phase 2（未実装）

- Universe（WorldSetting）/ Timeline / Design（ImageAsset管理）/ Marketing
- Theme Graph（関連項目のグラフ可視化）
- `04_generated_images` の画像アセット取り込み

## 技術スタック

Vite + React 18 + TypeScript + Tailwind CSS v4 + React Router v7（HashRouter）
バックエンド無し・localStorage 永続化。
