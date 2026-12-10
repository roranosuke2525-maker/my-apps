# こえ日記（Gemini と声でジャーナル・PWA）

夜、iPhone で丸いボタンを押して **Gemini と声で一日をふり返る**。「おわって保存」を押すと、会話を Gemini がまとめて、Notion の **DB_ジャーナル** に1ページ（会話1回＝1ページ）残す。

- Gemini アプリの会話モードには、文字起こしを外へ自動で送る仕組みが無い（2026/12 時点）。そこで、このアプリの中で Gemini の **Live API**（Gemini Live と同じ、声で話せる仕組み）を使って話す。話した中身はそのまま文字になり、手でコピーしなくてよい
- Gemini アプリで話した会話も、コピーして「貼りつけて保存」に貼れば同じ形で残せる
- 形：Cloudflare Worker（`src/worker.js`）が画面（`public/`）を配信し、`/api/*` で Notion API と Gemini API を中継する

```mermaid
flowchart LR
  P["📱 こえ日記（iPhone）"] -- "① 合言葉で鍵をもらう" --> W["Cloudflare Worker"]
  W -- "使い捨ての鍵（1回・30分）" --> P
  P <-- "② 声で会話（Live API）" --> G["Gemini"]
  P -- "③ 会話を送る" --> W
  W -- "まとめを頼む" --> G
  W -- "④ 1ページ足す" --> N["Notion：DB_ジャーナル"]
```

## 画面

| タブ | 見えるもの | できること |
| --- | --- | --- |
| 🎙 話す | 大きなマイクのボタン、経過時間、会話の文字（わたし／Gemini の吹き出し） | タップで話しはじめる（Gemini から「今日はどんな一日でしたか？」と聞いてくる）／🔇 ミュート／おわって保存 → まとめ・気分・タグと「Notion で開く」が出る |
| 🎙 話す（下） | 「Gemini アプリの会話を貼りつけて保存」 | Gemini アプリでコピーした会話を貼って保存 |
| 🎙 話す（上） | 保存できなかったときの「まだ保存していない会話があります」 | 保存する（送り直しても二重にならない）／すてる |
| 📓 きろく | Gemini会話の行（新しい順・30件）：題・日時・気分・話した分・まとめ・タグ | 押すと Notion のページを開く |

## 読む／書くもの

| つなぎ先 | 読む | 書く |
| --- | --- | --- |
| Notion：DB_ジャーナル | 種類＝🎙 Gemini会話 の行（名前・日付・要約・気分・タグ・話した分） | 新しい行を足すだけ（直す・消すはしない）。名前「MM/DD 🎙 題」・日付（話しはじめた時刻）・種類・要約・気分・タグ・話した分・会話ID。本文は 🧾 まとめ／💡 気づき・よかったこと／✅ これからやりたいこと（チェックボックス）／🗣 会話（全文）。**ひとこと（自分の欄）には書かない** |
| Gemini API | — | 使い捨ての鍵を作る（`auth_tokens`）、会話のまとめ（`generateContent`・JSON で返させる） |
| Gemini Live API（画面から直接） | Gemini の声と、両方の文字起こし | マイクの声（16kHz） |
| 端末（localStorage） | 合言葉、保存できなかった会話（保存がすむと消す） | 同じ |

- 聞き役の指示（話し方・進め方）は `src/worker.js` の `livePrompt`。まとめ方は `summarize`
- 仕事の話は、聞き役も まとめ も会社名・顧客名・案件の中身を扱わないよう指示してある（WORK の中身は ME に持ちこまない）

## セットアップ

### 1. Notion：インテグレーション

ほかのアプリと同じインテグレーション（「習慣チェック」など）を使ってよい。**DB_ジャーナル** を開き、右上「•••」→「接続」→ そのインテグレーションを追加（親ページには接続しない）。DB の項目（種類・要約・気分・タグ・話した分・会話ID）は 2026/12/09 に足してある。

### 2. Gemini：API キー

1. https://aistudio.google.com/apikey で API キーを作る（gemini-art と同じキーでもよい）
2. Notion や画面には貼らない。次の Worker の秘密の値にだけ入れる

### 3. Cloudflare：Worker

1. このフォルダで `npx wrangler deploy`
2. 秘密の値を3つ入れる
   - `npx wrangler secret put NOTION_TOKEN`：手順1のインテグレーションの `ntn_…`
   - `npx wrangler secret put APP_KEY`：合言葉（16文字以上）
   - `npx wrangler secret put GEMINI_API_KEY`：手順2のキー
3. `https://koe-nikki.<サブドメイン>.workers.dev` が開けば完了

> いま動いているもの：`https://koe-nikki.roranosuke2525.workers.dev`（2026-12-09 に Claude のセッションから `npx wrangler deploy` で公開。Git の自動デプロイはつないでいないので、更新も `npx wrangler deploy` で出す）。秘密の値3つは自分で入れる
4. モデルの名前が変わったら `wrangler.toml` の `LIVE_MODEL`（声）・`SUMMARY_MODEL`（まとめ）・`LIVE_VOICE`（声の種類）だけ直す

### 4. iPhone

| やること | 手順 |
| --- | --- |
| ホーム画面に追加 | Safari で URL を開き、合言葉を入れる → 共有 →「ホーム画面に追加」 |
| マイクの許可 | 最初にマイクのボタンを押したとき「許可」。断ったときは 設定 → アプリ → Safari → マイク |
| 使うとき | イヤホンをつけると、Gemini の声をマイクが拾わず話がとぎれない。話している間は画面を消さない（消すと止まる） |

## よくあるエラー

| 表示 | 原因 |
| --- | --- |
| Worker の設定（…）が足りません | 秘密の値（NOTION_TOKEN / APP_KEY / GEMINI_API_KEY）が入っていない |
| DB_ジャーナル にインテグレーションが接続されていません | セットアップ1の接続をしていない |
| Gemini エラー（400：…） | モデルの名前が古い・使えない（`wrangler.toml` の LIVE_MODEL / SUMMARY_MODEL を直す） |
| Gemini との接続が切れました | 電波・長すぎる会話。続きから一度だけ自動でつなぎ直す。だめなら、それまでの会話は保存される |
| 保存できませんでした | 電波など。会話は端末に残るので、「保存する」で送り直す |

## 開発

- `npm test`（`node --test test/*.test.mjs`）：Notion API と Gemini API は偽物（`NOTION_API_BASE`・`GEMINI_API_BASE` の差し替え）で、値はすべて作りもの
- 画面を変えたら `public/sw.js` の `CACHE` の版を上げる
- アイコンは `python3 scripts/make-icons.py`
