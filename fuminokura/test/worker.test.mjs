// Worker の動作確認。Notion API は偽物に差し替える（値はすべて作りもの）。 npm test
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import worker from "../src/worker.js";

const BOOK_DS = "23362844-acbe-80b5-a2b4-000b59e31cdf";
const HL_DS = "1f6f7d77-b234-4b5b-8e15-4afcf2097567";
const KEY = "test-key-0123456789";
const env = {
  NOTION_TOKEN: "ntn_fake",
  APP_KEY: KEY,
  BOOK_DS_ID: BOOK_DS,
  HIGHLIGHT_DS_ID: HL_DS,
  NOTION_API_BASE: "https://notion.test/v1",
  ASSETS: { fetch: async () => new Response("asset") },
};
const hex = (n) => n.toString(16).padStart(32, "0");
const rt = (s) => [{ plain_text: s }];
const B1 = hex(1);
const B2 = hex(2);
const B3 = hex(3);

function row(id, ds, properties, created = "2026-12-01T03:00:00.000Z") {
  return { object: "page", id, url: `https://www.notion.so/${id}`, created_time: created, parent: { type: "data_source_id", data_source_id: ds }, properties };
}
function book(id, { title, author, status, hls = [], more = false, cover }) {
  return row(id, BOOK_DS, {
    書籍名: { type: "title", title: rt(title) },
    著者名: { type: "select", select: author ? { name: author } : null },
    ステータス: { type: "status", status: { name: status } },
    "ファイル&メディア": { type: "files", files: cover ? [{ type: "external", external: { url: cover } }] : [] },
    ハイライト: { id: "HL%3A", type: "relation", relation: hls.map((h) => ({ id: h })), has_more: more },
  });
}
function hl(id, bookId, quote, page, more = {}) {
  return row(id, HL_DS, {
    引用: { type: "title", title: rt(quote) },
    本: { type: "relation", relation: [{ id: bookId }] },
    ページ: { type: "number", number: page },
    位置: { type: "rich_text", rich_text: more.loc ? rt(more.loc) : [] },
    章: { type: "rich_text", rich_text: [] },
    出どころ: { type: "select", select: { name: more.source || "📷 付箋写真" } },
    メモ: { type: "rich_text", rich_text: [] },
    記録日: { type: "date", date: { start: "2026-12-01" } },
  }, more.created);
}

let pages;
let calls;
let next;
beforeEach(() => {
  next = 100;
  calls = [];
  pages = new Map([
    [B1, book(B1, { title: "見本の本", author: "作家　一", status: "読中", hls: [hex(21), hex(22)], cover: "https://example.test/c.jpg" })],
    [B2, book(B2, { title: "線の多い本", status: "読了", hls: Array.from({ length: 25 }, (_, i) => hex(200 + i)), more: true })],
    [B3, book(B3, { title: "まだの本", status: "未読" })],
    [hex(21), hl(hex(21), B1, "見本の一文。", 12, { created: "2026-12-02T03:00:00.000Z" })],
    [hex(22), hl(hex(22), B1, "前のページの線", null, { loc: "40", source: "📱 Kindle", created: "2026-12-03T03:00:00.000Z" })],
    [hex(9), row(hex(9), "other-ds", { 名前: { type: "title", title: rt("ほかのDB") } })],
  ]);
  globalThis.fetch = async (url, init = {}) => {
    const u = new URL(url);
    const path = u.pathname.replace(/^\/v1/, "");
    const body = init.body ? JSON.parse(init.body) : null;
    calls.push({ method: init.method, path, search: u.search, body, headers: init.headers });
    const ok = (d) => new Response(JSON.stringify(d), { status: 200 });
    let m;
    if (init.method === "GET" && path === `/data_sources/${BOOK_DS}`) {
      return ok({ properties: { 著者名: { type: "select", select: { options: [{ name: "作家　一" }, { name: "村上　春樹" }] } } } });
    }
    if ((m = path.match(/^\/data_sources\/([^/]+)\/query$/))) {
      let rows = [...pages.values()].filter((p) => p.parent.data_source_id === m[1] && !p.in_trash);
      const rel = body?.filter?.relation?.contains;
      if (rel) rows = rows.filter((p) => p.properties["本"].relation.some((r) => r.id === rel));
      return ok({ results: rows, has_more: false, next_cursor: null });
    }
    if ((m = path.match(/^\/pages\/([^/]+)\/properties\/([^/]+)$/))) {
      // 線の多い本：60件を2回に分けて返す
      const first = !u.searchParams.get("start_cursor");
      return ok({ results: Array.from({ length: first ? 50 : 10 }, () => ({})), has_more: first, next_cursor: first ? "c2" : null });
    }
    if ((m = path.match(/^\/pages\/([^/]+)$/))) {
      const p = pages.get(m[1]);
      if (!p) return new Response(JSON.stringify({ code: "object_not_found" }), { status: 404 });
      if (init.method === "PATCH") for (const [k, v] of Object.entries(body.properties || {})) p.properties[k] = { ...p.properties[k], ...v };
      return ok(p);
    }
    if (path === "/pages" && init.method === "POST") {
      const id = hex(next++);
      const props = Object.fromEntries(Object.entries(body.properties).map(([k, v]) => [k, { type: Object.keys(v)[0], ...v }]));
      for (const v of Object.values(props)) {
        if (v.title) v.title = v.title.map((t) => ({ plain_text: t.text.content }));
        if (v.rich_text) v.rich_text = v.rich_text.map((t) => ({ plain_text: t.text.content }));
      }
      const p = row(id, body.parent.data_source_id, props);
      pages.set(id, p);
      return ok(p);
    }
    return new Response("{}", { status: 404 });
  };
});

const req = (method, path, body, headers = {}) => worker.fetch(new Request(`https://app.test${path}`, {
  method,
  headers: { Authorization: `Bearer ${KEY}`, "Content-Type": "application/json", ...headers },
  body: body ? JSON.stringify(body) : undefined,
}), env);
const created = () => calls.filter((c) => c.method === "POST" && c.path === "/pages");

test("画面は ASSETS から返す", async () => {
  const res = await worker.fetch(new Request("https://app.test/"), env);
  assert.equal(await res.text(), "asset");
});

test("合言葉が違えば 401", async () => {
  const res = await req("GET", "/api/books", null, { Authorization: "Bearer wrong-key-0123456789" });
  assert.equal(res.status, 401);
});

test("設定が足りなければ 500 で知らせる", async () => {
  const res = await worker.fetch(new Request("https://app.test/api/books", { headers: { Authorization: `Bearer ${KEY}` } }), { ...env, NOTION_TOKEN: "" });
  assert.equal(res.status, 500);
  assert.match((await res.json()).error, /NOTION_TOKEN/);
});

test("本棚：件数と表紙。25件を超える本は数え直す", async () => {
  const data = await (await req("GET", "/api/books")).json();
  const b1 = data.books.find((b) => b.id === B1);
  assert.equal(b1.count, 2);
  assert.equal(b1.cover, "https://example.test/c.jpg");
  const b2 = data.books.find((b) => b.id === B2);
  assert.equal(b2.count, 60);
  assert.equal(b2.more, false);
  assert.deepEqual(data.authors, ["作家　一", "村上　春樹"]);
  assert.ok(calls.some((c) => c.path === `/pages/${B2}/properties/HL%3A`));
});

test("本の詳細：ページ・位置の順に並べる", async () => {
  const data = await (await req("GET", `/api/books/${B1}/highlights`)).json();
  assert.deepEqual(data.highlights.map((h) => h.text), ["見本の一文。", "前のページの線"]);
  assert.equal(data.highlights[1].source, "📱 Kindle");
});

test("ほかの DB のページは本として開かない", async () => {
  const res = await req("GET", `/api/books/${hex(9)}/highlights`);
  assert.equal(res.status, 403);
});

test("手入力：入れて、未読の本は読中にする", async () => {
  const res = await req("POST", "/api/highlights", { bookId: B3, items: [{ text: "新しい一文", page: "１２", memo: "メモ", source: "✍️ 手入力" }] });
  const data = await res.json();
  assert.deepEqual(data, { added: 1, dup: 0 });
  const p = created()[0].body;
  assert.equal(p.parent.data_source_id, HL_DS);
  assert.equal(p.properties["ページ"].number, 12);
  assert.equal(p.properties["出どころ"].select.name, "✍️ 手入力");
  assert.deepEqual(p.properties["本"].relation, [{ id: B3 }]);
  assert.equal(pages.get(B3).properties["ステータス"].status.name, "読中");
});

test("同じ本の同じ文は入れない（空白・句読点の違いは無視）", async () => {
  const data = await (await req("POST", "/api/highlights", { bookId: B1, items: [{ text: "見本の 一文", source: "📷 付箋写真" }, { text: "別の文", source: "📷 付箋写真", context: "前の文。別の文\n次の段落" }] })).json();
  assert.deepEqual(data, { added: 1, dup: 1 });
  const p = created()[0].body;
  assert.equal(p.properties["出どころ"].select.name, "📷 付箋写真");
  assert.equal(p.children[0].type, "heading_2");
  assert.ok(p.children[1].paragraph.rich_text.some((t) => t.annotations?.color === "yellow_background" && t.text.content === "別の文"));
});

test("手入力：本が無い・数字でないページは断る", async () => {
  assert.equal((await req("POST", "/api/highlights", { bookId: "", items: [{ text: "x" }] })).status, 400);
  assert.equal((await req("POST", "/api/highlights", { bookId: B1, items: [{ text: "x", page: "十" }] })).status, 400);
  assert.equal((await req("POST", "/api/highlights", { bookId: hex(9), items: [{ text: "x" }] })).status, 403);
  assert.equal(created().length, 0);
});

test("メモを直す。ほかの DB の行は直さない", async () => {
  const data = await (await req("PATCH", `/api/highlights/${hex(21)}`, { memo: "あとで読み返す" })).json();
  assert.equal(data.memo, "あとで読み返す");
  assert.equal(pages.get(hex(21)).properties["メモ"].rich_text[0].text.content, "あとで読み返す");
  assert.equal((await req("PATCH", `/api/highlights/${B1}`, { memo: "x" })).status, 403);
});

test("ハイライト一覧：新しい順・文字で探す", async () => {
  await req("GET", "/api/highlights?q=%E4%B8%80%E6%96%87");
  const q = calls.find((c) => c.path === `/data_sources/${HL_DS}/query`).body;
  assert.deepEqual(q.sorts, [{ timestamp: "created_time", direction: "descending" }]);
  assert.equal(q.filter.or[0].title.contains, "一文");
  assert.equal(q.filter.or[1].rich_text.contains, "一文");
});

test("本を足す：著者名は本棚の書き方に合わせる", async () => {
  const data = await (await req("POST", "/api/books", { title: "新しい本", author: "村上春樹" })).json();
  assert.equal(data.book.title, "新しい本");
  const p = created()[0].body;
  assert.equal(p.properties["著者名"].select.name, "村上　春樹");
  assert.equal(p.properties["ステータス"].status.name, "読中");
});

// ---------- Kindle の取り込み ----------
const syncToken = async () => (await (await req("GET", "/api/sync-token")).json()).token;
const sync = (body, origin = "https://read.amazon.co.jp") => worker.fetch(new Request("https://app.test/api/kindle-sync", {
  method: "POST", headers: { "Content-Type": "text/plain", Origin: origin }, body: JSON.stringify(body),
}), env);

test("Kindle：鍵が違えば 401、合言葉そのものも使えない", async () => {
  assert.equal((await sync({ v: 1, token: "x", book: { title: "a" }, items: [] })).status, 401);
  assert.equal((await sync({ v: 1, token: KEY, book: { title: "a" }, items: [] })).status, 401);
  const token = await syncToken();
  assert.equal(token.length, 32);
  assert.notEqual(token, KEY);
});

test("Kindle：Amazon からの通信だけ CORS を許す", async () => {
  const pre = await worker.fetch(new Request("https://app.test/api/kindle-sync", { method: "OPTIONS", headers: { Origin: "https://read.amazon.co.jp" } }), env);
  assert.equal(pre.headers.get("Access-Control-Allow-Origin"), "https://read.amazon.co.jp");
  const other = await worker.fetch(new Request("https://app.test/api/kindle-sync", { method: "OPTIONS", headers: { Origin: "https://evil.test" } }), env);
  assert.equal(other.headers.get("Access-Control-Allow-Origin"), null);
});

test("Kindle：本棚の本に合わせ、登録済みは外して入れる（位置も見る）", async () => {
  const token = await syncToken();
  const res = await sync({ v: 1, token, book: { title: "見本の本 (見本文庫)", author: "作家 一" }, items: [
    { text: "前のページの線", header: "黄色のハイライト | 位置: 40", loc: "40" },
    { text: "前のページの線", header: "黄色のハイライト | 位置: 900", loc: "900" },
    { text: "新しい線", header: "黄色のハイライト | ページ: 15", loc: "120", note: "大事" },
    { text: "新しい線", header: "黄色のハイライト | ページ: 15", loc: "120" },
  ] });
  assert.equal(res.headers.get("Access-Control-Allow-Origin"), "https://read.amazon.co.jp");
  const data = await res.json();
  assert.equal(data.bookId, B1);
  assert.equal(data.created, false);
  assert.equal(data.added, 2);
  assert.equal(data.dup, 2);
  const [a, b] = created().map((c) => c.body.properties);
  assert.equal(a["位置"].rich_text[0].text.content, "900");
  assert.equal(b["ページ"].number, 15);
  assert.equal(b["メモ"].rich_text[0].text.content, "大事");
  assert.equal(b["出どころ"].select.name, "📱 Kindle");
});

test("Kindle：本棚に無い本は読中で足す。2回送っても増えない", async () => {
  const token = await syncToken();
  const body = { v: 1, token, book: { title: "初めての本", author: "村上春樹", cover: "https://m.media-amazon.com/images/I/x.jpg" }, items: [{ text: "一つ目", loc: "10" }, { text: "二つ目", loc: "20" }] };
  const first = await (await sync(body)).json();
  assert.equal(first.created, true);
  assert.equal(first.added, 2);
  const bookPage = created()[0].body;
  assert.equal(bookPage.parent.data_source_id, BOOK_DS);
  assert.equal(bookPage.properties["著者名"].select.name, "村上　春樹");
  assert.equal(bookPage.properties["ステータス"].status.name, "読中");
  assert.equal(bookPage.properties["ファイル&メディア"].files[0].external.url, "https://m.media-amazon.com/images/I/x.jpg");
  const second = await (await sync(body)).json();
  assert.equal(second.created, false);
  assert.equal(second.added, 0);
  assert.equal(second.dup, 2);
  assert.equal(created().length, 3);
});

test("Kindle：30件を超える分は pending で返し、送り直しで続きが入る", async () => {
  const token = await syncToken();
  const items = Array.from({ length: 35 }, (_, i) => ({ text: `線${i}`, loc: String(i + 1) }));
  const first = await (await sync({ v: 1, token, book: { title: "見本の本" }, items })).json();
  assert.equal(first.added, 30);
  assert.equal(first.pending.length, 5);
  const rest = first.pending.map((i) => items[i]);
  const second = await (await sync({ v: 1, token, bookId: first.bookId, book: { title: "見本の本" }, items: rest })).json();
  assert.equal(second.added, 5);
  assert.deepEqual(second.pending, []);
});

test("Kindle：古い形・POST 以外は断る", async () => {
  const token = await syncToken();
  assert.equal((await sync({ v: 2, token, book: { title: "a" }, items: [] })).status, 400);
  const get = await worker.fetch(new Request("https://app.test/api/kindle-sync"), env);
  assert.equal(get.status, 405);
});
