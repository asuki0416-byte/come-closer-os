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

## ページ構成

| ページ | 内容 |
|---|---|
| Dashboard | 採用/保留/没の集計、最近の更新、未決事項、矛盾候補、優先タスク |
| Characters | キャラクター一覧＋詳細（外見・性格・口調・能力・過去・関係性・登場シーン）CRUD |
| Story | アーク→章→シーンの管理、伏線と回収予定、感情曲線上の目的 |
| Universe | 世界観・設定（意識体系/能力/現象/組織/アイテム/儀式/場所/用語）のカテゴリ別管理 ※Phase 2・React版 |
| Timeline | 作中時系列。時代/章ごとの年表表示と出来事 CRUD ※Phase 2・React版 |
| Ideas | 採用 / 検討中 / 保留 / 没 / 将来 のアイデア管理 |
| Tasks | 3カラムのカンバン（未着手/進行中/完了）、優先度、締切 |
| AI Export | 概要・キャラ設定・世界観・時系列入りBible・画像生成プロンプト・JSONを出力 |

## AIインタビュー型ワールドビルディング（PWA / standalone 版）

`docs/`（PWA）と `standalone/` に `canon.js` として実装。原則は **作者決裁主義**（AIも自動処理も正典を確定しない）・**5段階ステータス**（正式/仮/アイデア/未決/没。没は削除せずアーカイブ）・**トレーサビリティ**（全エントリに出典・履歴）・**矛盾は裁定するまで消えない**。

| ページ | 内容 |
|---|---|
| Interview | 質問キューを優先度順に1問ずつ表示→回答をドラフトエントリ化→確定でDB保存。スキップ/後で/手動追加。回答は自動下書き保存 |
| Intake | 自由記述→未整理ボックス→カテゴリ等を付けてエントリ化（1記述から複数分割可）。類似既存エントリへの追記取り込みで重複防止 |
| Canon | 正典DB。カテゴリ×ステータス×全文検索、本文編集、ステータス変更（履歴自動記録）、過去版への復元、相互リンク、矛盾起票、BIBLE Markdown書き出し、seed.json読込 |
| Conflicts | 未解決矛盾の一覧と並列比較。採用（他は没へ）/統合（新エントリ作成）/保留。裁定記録は解決後も閲覧可 |

- **データ**: localStorage（`come-closer-os-db-v1` に `canon` / `questions` / `conflicts` / `intake` を追加）。PWA版はFirebase同期にもそのまま乗る。全データのJSONバックアップ/復元は AI Export ページ
- **seed投入**: Canon ページの「seed.json読込」。形式サンプルは `docs/seed-questions.sample.json`（`questions` / `canon` / `conflicts` 配列、既存IDは上書きしない）
- **AI質問生成（任意）**: Interview ページの「API設定」に Anthropic APIキーを入力すると、正典DBと未解決事項を元に次の質問を3〜5件提案（claude-sonnet-5）。キーはブラウザの localStorage のみに保存され、リポジトリ・サーバーには含まれない。提案は選択して採用（作者決裁）。キーなしでも全機能が動作する
- React 版（src/）には Interview / Canon 系は未実装（保存キー共有のためデータ互換。React 版は未知のコレクションを保持したまま保存するが、「シードに初期化」は新コレクションも消えるので注意）

## AIアドバイザー / モデルセレクター（advisor.js）

`docs/` と `standalone/` に `advisor.js` として実装。アドバイザーは**助言のみ**（正典DB・質問・矛盾を変更しない）。

- **AIアドバイザー**: プロジェクト状態のコンパクトなサマリ（未回答数・矛盾・カテゴリ×ステータス件数・停滞中の仮エントリ・直近操作など）だけを送り、「次にやるべきこと」最大3件を提案。ダッシュボード上部のカードに表示され、linkTo タップで該当画面へ遷移。既読/非表示/履歴あり。発火はイベント駆動: 起動時（前回から6時間以上）/ 操作累積（10回）/ 手動ボタン。閾値は AI管理ページで変更可
- **モデルセレクター**: モデルID・料金をコードに固定しない編集可能なレジストリ（tier / 料金 / preferredUntil / enabled）+ `GET /v1/models` による24時間ごとの自動検出。一覧から消えたモデルは自動的に候補から外れ、新モデルは通知バッジからワンタップ登録。選択は「タスク層 → 予算ガード（80%でダウングレード、100%で停止）→ 同tier内最安」。エラー時は次点モデルへ自動フォールバック＋トースト通知
- **コスト管理**: 全API呼び出しの usage を記録し、当月コスト累計・呼び出し回数・モデル別内訳を AI管理ページとダッシュボードに表示。料金はAPIから取得できないため公式料金ページを見て手動更新（画面に注記とリンクあり）
- Interview の質問生成もセレクター経由（予算ガード・フォールバック・usage記録が効く）

## データ管理

- 初期データ: `src/data/*.json`（直接編集OK。編集後は AI Export →「シードに初期化」で反映）
- アプリ内での編集は **localStorage** に保存される（キー: `come-closer-os-db-v1`）
- バックアップ: AI Export → JSON → ファイルとして保存
- 復元: AI Export → JSONインポート

## つながり（Theme Graph の種）

各項目の「関係性」「関連項目」に登録した名前はチップとして表示され、
クリックすると該当するキャラクター/章/アイデア/タスクへジャンプする。
未登録の名前は自由タグとして残る（後で実体を作れば自動的にリンク化）。

## Phase 2 の残り（未実装）

- Design（ImageAsset管理）/ Marketing
- Theme Graph（関連項目のグラフ可視化）
- `04_generated_images` の画像アセット取り込み
- standalone 版 / PWA 版（docs/）への Universe・Timeline の移植

## 技術スタック

Vite + React 18 + TypeScript + Tailwind CSS v4 + React Router v7（HashRouter）
バックエンド無し・localStorage 永続化。
