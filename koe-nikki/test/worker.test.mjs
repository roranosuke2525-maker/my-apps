// Worker の動作確認。Notion API と Gemini API は偽物に差し替える（値はすべて作りもの）。 npm test
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import worker, { livePrompt } from "../src/worker.js";

const DS = "2eaf269b-813f-4f1f-a980-e57602b1f99d";
const KEY = "test-key-0123456789";
const env = {
  NOTION_TOKEN: "ntn_fake",
  APP_KEY: KEY,
  GEMINI_API_KEY: "gemini_fake",
  JOURNAL_DS_ID: DS,
  LIVE_MODEL: "live-test",
  SUMMARY_MODEL: "summary-test",
  NOTION_API_BASE: "https://notion.test/v1",
  GEMINI_API_BASE: "https://gemini.test/v1beta",
  ASSETS: { fetch: async () => new Response("asset") },
};

let calls;
let pages;
let summary;
let geminiFail;
beforeEach(() => {
  calls = [];
  pages = [];
  geminiFail = false;
  summary = { title: "公園で遊んだ日", summary: "子どもと公園へ行き、よく笑った。", mood: "😊 よい", tags: ["家族", "公園"], insights: ["外に出ると気分が晴れる"], todos: ["明日は早く寝る"] };
  globalThis.fetch = async (url, init = {}) => {
    const u = new URL(url);
    const body = init.body ? JSON.parse(init.body) : null;
    calls.push({ host: u.host, method: init.method, path: u.pathname, body, headers: init.headers });
    const ok = (d) => new Response(JSON.stringify(d), { status: 200 });
    if (u.host === "gemini.test") {
      if (geminiFail) return new Response(JSON.stringify({ error: { message: "boom" } }), { status: 500 });
      if (u.pathname === "/v1beta/auth_tokens") return ok({ name: "auth_tokens/fake-token" });
      if (u.pathname === "/v1beta/models/summary-test:generateContent") {
        return ok({ candidates: [{ content: { parts: [{ text: JSON.stringify(summary) }] } }] });
      }
    }
    if (u.host === "notion.test") {
      const path = u.pathname.replace(/^\/v1/, "");
      if (path === `/data_sources/${DS}/query`) {
        const cid = body?.filter?.rich_text?.equals;
        const rows = cid ? pages.filter((p) => p.cid === cid) : pages;
        return ok({ results: rows.map((p) => p.page), has_more: false });
      }
      if (path === "/pages" && init.method === "POST") {
        const id = `p${pages.length + 1}`.padEnd(32, "0");
        const page = { object: "page", id, url: `https://www.notion.so/${id}`, parent: body.parent, properties: toRead(body.properties) };
        pages.push({ page, cid: body.properties["会話ID"]?.rich_text?.[0]?.text?.content, children: body.children });
        return ok(page);
      }
      if (/^\/blocks\/[^/]+\/children$/.test(path)) return ok({ results: body.children });
    }
    return new Response(JSON.stringify({ code: "not_found" }), { status: 404 });
  };
});

// 書いたプロパティを、読んだときの形にする
function toRead(props) {
  const out = {};
  for (const [k, v] of Object.entries(props)) {
    if (v.title) out[k] = { type: "title", title: v.title.map((t) => ({ plain_text: t.text.content })) };
    else if (v.rich_text) out[k] = { type: "rich_text", rich_text: v.rich_text.map((t) => ({ plain_text: t.text.content })) };
    else if (v.select) out[k] = { type: "select", select: v.select };
    else if (v.multi_select) out[k] = { type: "multi_select", multi_select: v.multi_select };
    else out[k] = v;
  }
  return out;
}

function req(method, path, body, key = KEY) {
  return worker.fetch(new Request(`https://koe.test${path}`, {
    method,
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  }), env);
}

const TURNS = [
  { who: "ai", text: "今日はどんな一日でしたか？" },
  { who: "me", text: "子どもと公園に" },
  { who: "me", text: "行きました。" },
  { who: "ai", text: "いいですね。" },
];

test("合言葉が違うと 401", async () => {
  const res = await req("GET", "/api/journals", null, "wrong-key-0123456789");
  assert.equal(res.status, 401);
  assert.equal(calls.length, 0);
});

test("画面のファイルは ASSETS から返す", async () => {
  const res = await worker.fetch(new Request("https://koe.test/index.html"), env);
  assert.equal(await res.text(), "asset");
});

test("設定が足りないと分かる言葉で止まる", async () => {
  const res = await worker.fetch(new Request("https://koe.test/api/journals", { headers: { Authorization: `Bearer ${KEY}` } }), { ...env, GEMINI_API_KEY: "" });
  assert.equal(res.status, 500);
  assert.match((await res.json()).error, /GEMINI_API_KEY/);
});

test("使い捨ての鍵：1回だけ・30分で切れる。API キーは画面に返さない", async () => {
  const res = await req("POST", "/api/live-token");
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.token, "auth_tokens/fake-token");
  assert.equal(data.setup.model, "models/live-test");
  assert.deepEqual(data.setup.generationConfig.responseModalities, ["AUDIO"]);
  assert.ok(data.setup.inputAudioTranscription && data.setup.outputAudioTranscription);
  assert.ok(!JSON.stringify(data).includes("gemini_fake"));
  const c = calls[0];
  assert.equal(c.headers["x-goog-api-key"], "gemini_fake");
  assert.equal(c.body.uses, 1);
  const min = (Date.parse(c.body.expireTime) - Date.now()) / 60e3;
  assert.ok(min > 29 && min <= 30);
});

test("聞き役の指示は日本語で、日付が入る", () => {
  const p = livePrompt(new Date("2026-12-09T12:00:00Z"));
  assert.match(p, /2026年12月9日（水）21時00分/);
  assert.match(p, /質問は1つだけ/);
});

test("会話を保存：まとめ・気分・タグ・会話を DB_ジャーナル に1ページ", async () => {
  const res = await req("POST", "/api/journals", {
    clientId: "c-1", turns: TURNS, startedAt: "2026-12-09T12:00:00Z", endedAt: "2026-12-09T12:12:20Z",
  });
  assert.equal(res.status, 200);
  const { journal, warning } = await res.json();
  assert.equal(warning, "");
  assert.equal(journal.title, "12/09 🎙 公園で遊んだ日");
  assert.equal(journal.mood, "😊 よい");
  assert.deepEqual(journal.tags, ["家族", "公園"]);
  const create = calls.find((c) => c.path === "/v1/pages");
  assert.equal(create.body.parent.data_source_id, DS);
  const pr = create.body.properties;
  assert.equal(pr["種類"].select.name, "🎙 Gemini会話");
  assert.equal(pr["日付"].date.start, "2026-12-09T21:00:00+09:00");
  assert.equal(pr["話した分"].number, 12);
  assert.ok(!("ひとこと" in pr)); // 自分が書く欄には書かない
  const text = JSON.stringify(create.body.children);
  assert.match(text, /🧾 まとめ/);
  assert.match(text, /to_do/);
  assert.match(text, /子どもと公園に 行きました。/); // 同じ人の続きは1つにまとまる
  assert.match(text, /🗣 会話（12\/09 21:00〜21:12・12分）/);
  // まとめには会話の文字が渡る
  const sum = calls.find((c) => c.path.endsWith(":generateContent"));
  assert.match(sum.body.contents[0].parts[0].text, /わたし：子どもと公園に/);
});

test("同じ会話を送り直しても二重にならない", async () => {
  await req("POST", "/api/journals", { clientId: "c-2", turns: TURNS });
  const res = await req("POST", "/api/journals", { clientId: "c-2", turns: TURNS });
  assert.equal((await res.json()).duplicate, true);
  assert.equal(pages.length, 1);
});

test("Gemini のまとめに失敗しても、会話は保存する", async () => {
  geminiFail = true;
  const res = await req("POST", "/api/journals", { clientId: "c-3", turns: TURNS });
  assert.equal(res.status, 200);
  const { journal, warning } = await res.json();
  assert.match(warning, /Gemini エラー/);
  assert.equal(journal.title.endsWith("🎙 子どもと公園に 行きました。"), true);
  assert.match(JSON.stringify(pages[0].children), /まとめられなかった/);
});

test("決まっていない気分・長すぎるタグは落とす", async () => {
  summary = { ...summary, mood: "最高", tags: ["a", "b", "c", "d"] };
  const res = await req("POST", "/api/journals", { turns: TURNS });
  const { journal } = await res.json();
  assert.equal(journal.mood, "");
  assert.equal(journal.tags.length, 3);
});

test("わたしの発言がなければ 400", async () => {
  const res = await req("POST", "/api/journals", { turns: [{ who: "ai", text: "こんばんは" }] });
  assert.equal(res.status, 400);
  assert.equal(pages.length, 0);
});

test("長い会話は 100 ブロックずつ足す", async () => {
  const many = Array.from({ length: 250 }, (_, i) => ({ who: i % 2 ? "ai" : "me", text: `発言${i}` }));
  await req("POST", "/api/journals", { turns: many });
  assert.equal(pages[0].children.length, 100);
  const appends = calls.filter((c) => /\/children$/.test(c.path));
  assert.equal(appends.length, 2);
});

test("きろく：Gemini会話の行だけを新しい順に読む", async () => {
  await req("POST", "/api/journals", { turns: TURNS });
  const res = await req("GET", "/api/journals");
  const { journals } = await res.json();
  assert.equal(journals.length, 1);
  const q = calls.filter((c) => c.path.endsWith("/query")).pop();
  assert.equal(q.body.filter.select.equals, "🎙 Gemini会話");
  assert.equal(q.body.sorts[0].direction, "descending");
});
