# my-apps の作り方（Claude Code 向け・毎回最初に読む）

私用の小さなアプリを1リポジトリにまとめている。どれも同じ作り方なので、**毎回リポジトリ全体を調べ直さない**。
ここに書いてあることは前提として使い、必要なファイルだけを開く。

## アプリ一覧

| フォルダ | 名前 | 形 |
| --- | --- | --- |
| `habit-check/` | 習慣チェック | Worker＋Notion API（アーティファクト版も） |
| `ikuji-hub/` | 育児ハブ | Worker＋Notion API（アーティファクト版も） |
| `fuminokura/` | 文の蔵 | Worker＋Notion API（PWA・iPhone のショートカット2本）。しおりの後継 |
| `shiori/` | しおり（引退） | Worker＋Notion API |
| `task-hub/` | 今どこ | Worker＋Notion API（アーティファクト版も）。画面は `app/` を `scripts/build.mjs` でまとめる |
| `koe-nikki/` | こえ日記 | Worker＋Notion API＋Gemini API（PWA・声の会話は Live API に画面から直接） |
| `trip-shiori/` | 旅のしおり | Worker＋Notion API（PWA・圏外対応） |
| `tools/notion.mjs` | Notion の道具 | 連携ツールの無いセッション用（`task-hub/src/worker.js` を使う） |

## 決まった作り（新しいアプリもこの形）

- **指定がなければ API版**：Cloudflare Worker（`src/worker.js`）が画面（`public/`）を配信し、`/api/*` で Notion API を中継する。
  - `wrangler.toml`：`[assets] directory="./public"`, `run_worker_first=["/api/*"]`。DB のデータソースIDは `[vars]` に書く（IDは秘密ではない）。
  - 秘密の値は `wrangler secret put` だけ：`NOTION_TOKEN`（ntn_…）・`APP_KEY`（合言葉、16文字以上）。ファイルやコードに書かない。
  - 合言葉の照合は一定時間比較。合言葉は端末のブラウザにだけ保存。
  - 書き換える前に、そのページが対象DBの行かを確かめる（ほかのページには触らない）。消すときは Notion のゴミ箱へ（戻せる）。
- **画面**：素の HTML/CSS/JS（フレームワーク・ビルド道具なし）。スマホ1画面・下タブ・PWA（`manifest.webmanifest`・`sw.js` は画面だけキャッシュし `/api/` は常にネットワーク。画面を変えたらキャッシュ名の版を上げる）。タップ領域40px以上、安全領域に配慮。
- **テスト**：`npm test`（`node --test test/*.test.mjs`）。Notion API は偽物（`test/fake-*.mjs` か `NOTION_API_BASE` の差し替え）で、値は作りもの。
- **アーティファクト版（MCP）** は頼まれたときだけ。`src/mcp-api.js` が Worker と同じ返事の形で答え、`scripts/build-artifact.mjs` で `dist/artifact.html` を作る。
- **情シス対策**：社内PCに何も入れない・保存しない。外部の読み込みは最小限。
- **仕事（Notion の WORK）は入れない**：ここのアプリは ME（私用）のもの。WORK の中身（顧客名・件名・担当者名・注番・金額など）は、コード・テスト・README・仕様書・コミット文に書かない。アプリの連携（NOTION_TOKEN）は WORK につながない。ME と WORK は運用を分ける（WORK の決まりは Notion の WORK にある「⚙️ WORKの決まり」）。

新しいアプリは、いちばん近い既存アプリ（Worker 版なら `fuminokura/`）を手本にフォルダごと写して始める。

## 進め方（容量を節約するための約束）

1. **仕様書があればそれに沿う**（`docs/spec-template.md` の形。ふつうは Notion のタスク本文か `アプリ名/SPEC.md`）。見た目の試作（HTML・スクショ）が付いていれば、それに合わせる。案を何通りも作らない。
2. 分からないことは**作り始める前にまとめて1回だけ**聞く。小さな迷いは無難な方を選んで、最後に「決めたこと」として書く。
3. 開くのは変えるアプリのフォルダの、関係するファイルだけ。ほかのアプリは手本が要るときだけ見る。
4. 修正の依頼が複数あれば、まとめて1回で直し、`npm test` を1回通す。
5. スクリーンショットや実機確認は、頼まれたときか画面を大きく変えたときだけ。
6. 終わったら：そのアプリの `README.md` を必要な所だけ更新し、日本語でコミット（例「しおり: ○○を足す」）。
7. コミットしたら、確認を取らずに main へマージして push してよい（ブランチは merge コミットで取り込む。2026/11/20 に了承）。

## 書き方

- 画面の文言・README・コメントは日本語、ひらがな多めでやさしく。
- README は「画面（タブごとの中身）」「読む／書くもの（つなぎ先ごと）」「セットアップ」の表で書く。
