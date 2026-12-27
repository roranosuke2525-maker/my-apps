import test from "node:test";
import assert from "node:assert/strict";
import worker, { toFilter, flatPage } from "../src/worker.js";
import { fakeNotion } from "./fake-notion.mjs";

const KEY = "k".repeat(20);
function setup() {
  const fake = fakeNotion();
  const env = { NOTION_TOKEN: "ntn_test", APP_KEY: KEY, NOTION_API_BASE: "https://api.test/v1", ASSETS: { fetch: () => new Response("assets") } };
  const realFetch = globalThis.fetch; globalThis.fetch = fake.fetch;
  const call = async (tool, input, key = KEY) => {
    const res = await worker.fetch(new Request("https://app.test/api/notion", { method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" }, body: JSON.stringify({ tool, input }) }), env);
    return { status: res.status, data: await res.json() };
  };
  return { fake, env, call, done: () => { globalThis.fetch = realFetch; } };
}

test("合言葉がないと 401、画面はそのまま配る", async () => {
  const s = setup();
  try {
    assert.equal((await s.call("notion-fetch", { id: "x" }, "wrong")).status, 401);
    const page = await worker.fetch(new Request("https://app.test/"), s.env);
    assert.match(await page.text(), /<title>今どこ<\/title>/);
    const icon = await worker.fetch(new Request("https://app.test/icons/icon-192.png"), s.env);
    assert.equal(await icon.text(), "assets");
  } finally { s.done(); }
});

test("行を MCP の rows と同じ平らな形で返す", async () => {
  const s = setup();
  try {
    const { status, data } = await s.call("notion-query-data-sources", { data: { mode: "rows", data_source_url: `collection://21762844-acbe-8075-bbe6-000bcaf22801`, filter: { type: "group", operator: "and", filters: [{ type: "property", property: "ステータス", propertyType: "status", operator: "status_is", value: { type: "is_option", value: "🤖 AI" } }] }, sort: [{ property: "最終更新日時", direction: "descending" }], limit: 100 } });
    assert.equal(status, 200);
    const r = data.results[0];
    assert.equal(r["名前"], "<b>食洗機の比較</b>");
    assert.equal(r["ステータス"], "🤖 AI");
    assert.equal(r["AIアクション"], "🔍✅");
    assert.equal(r["date:実行日:start"], null);
    assert.equal(r["userDefined:URL"], "https://x.example");
    assert.equal(r["今どこ"], "AI");
    assert.deepEqual(JSON.parse(r["プレイヤー"]), ["https://www.notion.so/3e962844acbe81b0843ff78fe19791fa"]);
    const q = s.fake.calls.find((c) => c.path.endsWith("/query"));
    assert.deepEqual(q.body.filter, { and: [{ property: "ステータス", status: { equals: "🤖 AI" } }] });
    assert.deepEqual(q.body.sorts, [{ timestamp: "last_edited_time", direction: "descending" }]);
    assert.equal(q.version, "2025-09-03");
  } finally { s.done(); }
});

test("今日の絞り込みは日本時間の1日で比べる", () => {
  const f = toFilter({ type: "group", operator: "or", filters: [{ type: "property", property: "実行日", propertyType: "date", operator: "date_is", value: { type: "relative", value: "today" } }, { type: "property", property: "最終更新日時", propertyType: "last_edited_time", operator: "date_is", value: { type: "exact", value: "2026-10-27" } }] });
  assert.ok(f.or[0].date.equals.match(/^\d{4}-\d{2}-\d{2}$/));
  assert.deepEqual(f.or[1], { and: [{ timestamp: "last_edited_time", last_edited_time: { on_or_after: "2026-10-27T00:00:00+09:00" } }, { timestamp: "last_edited_time", last_edited_time: { before: "2026-10-28T00:00:00+09:00" } }] });
});

test("今日の済み：ステータス かつ（実行日が今日 または 今日更新）は2段の入れ子に収まる", () => {
  const f = toFilter({ type: "group", operator: "and", filters: [{ type: "property", property: "ステータス", propertyType: "status", operator: "status_is", value: { type: "is_option", value: "✅ DONE" } }, { type: "group", operator: "or", filters: [{ type: "property", property: "実行日", propertyType: "date", operator: "date_is", value: { type: "relative", value: "today" } }, { type: "property", property: "最終更新日時", propertyType: "last_edited_time", operator: "date_is", value: { type: "relative", value: "today" } }] }] });
  const depth = (x) => (x.and || x.or ? 1 + Math.max(...(x.and || x.or).map(depth)) : 1);
  assert.ok(depth(f) <= 3, JSON.stringify(f));
  assert.deepEqual(f.and[1].or[1], { timestamp: "last_edited_time", last_edited_time: { on_or_after: f.and[1].or[1].last_edited_time.on_or_after } });
});

test("済みにした補充タスク：補充対象が空でない（リレーションの is_not_empty）", () => {
  const f = toFilter({ type: "group", operator: "and", filters: [{ type: "property", property: "ステータス", propertyType: "status", operator: "status_is", value: { type: "is_option", value: "✅ DONE" } }, { type: "property", property: "補充対象", propertyType: "relation", operator: "is_not_empty" }] });
  assert.deepEqual(f.and[1], { property: "補充対象", relation: { is_not_empty: true } });
});

test("画面と sw.js は Worker の中から配る（no-store・X-Build）、ほかの部品は資産の置き場から", async () => {
  const env = { ASSETS: { fetch: () => new Response("x", { headers: { "Cache-Control": "public, max-age=0", ETag: "abc" } }) } };
  const home = await worker.fetch(new Request("https://app.test/"), env);
  assert.equal(home.headers.get("Cache-Control"), "no-store"); assert.ok(home.headers.get("X-Build")); assert.match(await home.text(), /<title>今どこ<\/title>/);
  const sw = await worker.fetch(new Request("https://app.test/sw.js"), env); assert.equal(sw.headers.get("Cache-Control"), "no-store"); assert.match(await sw.text(), /addEventListener\("fetch"/);
  const v = await worker.fetch(new Request("https://app.test/api/version"), env); assert.equal((await v.json()).build, home.headers.get("X-Build"));
  const r = await worker.fetch(new Request("https://app.test/icons/x.png"), env); assert.equal(r.headers.get("ETag"), "abc");
});

test("検索：名前か次の一歩に含む（title と rich_text の contains）", () => {
  const f = toFilter({ type: "group", operator: "or", filters: [{ type: "property", property: "名前", propertyType: "title", operator: "string_contains", value: { type: "exact", value: "コーヒー" } }, { type: "property", property: "NEXT", propertyType: "text", operator: "string_contains", value: { type: "exact", value: "コーヒー" } }] });
  assert.deepEqual(f, { or: [{ property: "名前", title: { contains: "コーヒー" } }, { property: "NEXT", rich_text: { contains: "コーヒー" } }] });
});

test("本文は Notion-flavored Markdown（v2）で読み、変わった所だけ置き換える", async () => {
  const s = setup();
  try {
    const got = await s.call("notion-fetch", { id: "11111111111111111111111111111111" });
    assert.match(got.data.text, /<content>\n## ☑️ ToDo/);
    // どのページでも開けるように、親のデータソースとプロパティも添える（MCP の fetch と同じ形）
    assert.match(got.data.text, /<parent-data-source url="collection:\/\/21762844-acbe-8075-bbe6-000bcaf22801"\/>/);
    const props = JSON.parse(got.data.text.match(/<properties>\n(.*)\n<\/properties>/)[1]); assert.equal(props["ステータス"], "🤖 AI"); assert.equal(got.data.title, "食洗機の比較");
    const g = s.fake.calls.find((c) => c.path.includes("/markdown")); assert.match(g.path, /markdown_version=v2/); assert.equal(g.version, "2026-03-11");
    const up = await s.call("notion-update-page", { page_id: "11111111111111111111111111111111", command: "update_content", content_updates: [{ old_str: "- [ ] 比較表を見て決める", new_str: "- [x] 比較表を見て決める" }] });
    assert.equal(up.status, 200); assert.match(s.fake.md, /- \[x\] 比較表/);
    const p = s.fake.calls.at(-1); assert.equal(p.body.type, "update_content"); assert.equal(p.body.markdown_version, "v2");
    // 食い違い（見つからない）は Notion の文言のまま返す（画面が「最新を読む／上書き」を出す）
    const miss = await s.call("notion-update-page", { page_id: "11111111111111111111111111111111", command: "update_content", content_updates: [{ old_str: "ないもの", new_str: "x" }] });
    assert.equal(miss.status, 400); assert.match(miss.data.error, /No matches found/);
    await s.call("notion-update-page", { page_id: "11111111111111111111111111111111", command: "insert_content", content: "<callout icon=\"✍️\">\nメモ\n</callout>" });
    assert.match(s.fake.md, /<callout icon="✍️">\nメモ/);
  } finally { s.done(); }
});

test("プロパティは列の型に合わせて書く", async () => {
  const s = setup();
  try {
    const r = await s.call("notion-update-page", { page_id: "11111111111111111111111111111111", command: "update_properties", properties: { "ステータス": "⏭ NEXT", "AIアクション": null, "date:実行日:start": "2026-10-28", "date:実行日:is_datetime": 0, NEXT: "寸法を測る" } });
    assert.equal(r.status, 200);
    const patch = s.fake.calls.find((c) => c.method === "PATCH" && /\/pages\/\w+$/.test(c.path));
    assert.deepEqual(patch.body.properties, { "ステータス": { status: { name: "⏭ NEXT" } }, "AIアクション": { select: null }, "実行日": { date: { start: "2026-10-28" } }, NEXT: { rich_text: [{ type: "text", text: { content: "寸法を測る" } }] } });
    const bad = await s.call("notion-update-page", { page_id: "11111111111111111111111111111111", command: "update_properties", properties: { "ない列": "x" } });
    assert.equal(bad.status, 400);
  } finally { s.done(); }
});

test("行の追加は Markdown の本文つきで作る", async () => {
  const s = setup();
  try {
    const r = await s.call("notion-create-pages", { parent: { type: "data_source_id", data_source_id: "21762844-acbe-8075-bbe6-000bcaf22801" }, pages: [{ properties: { "名前": "新しい", "ステータス": "🤖 AI", "AIアクション": "🔍", "userDefined:URL": "https://y.example", "プレイヤー": ["https://www.notion.so/3e962844acbe81b0843ff78fe19791fa"] }, content: "## メモ\n\nあ" }] });
    assert.equal(r.status, 200); assert.equal(r.data.pages.length, 1);
    const post = s.fake.calls.find((c) => c.method === "POST" && c.path === "/pages");
    assert.equal(post.body.markdown, "## メモ\n\nあ"); assert.equal(post.body.markdown_version, "v2"); assert.equal(post.version, "2026-03-11");
    assert.deepEqual(post.body.properties.URL, { url: "https://y.example" });
    assert.deepEqual(post.body.properties["プレイヤー"], { relation: [{ id: "3e962844acbe81b0843ff78fe19791fa" }] });
  } finally { s.done(); }
});

test("flatPage：飾り・リンク・メンション", () => {
  const p = flatPage({ id: "a".repeat(32), url: "u", properties: { n: { type: "rich_text", rich_text: [{ type: "text", plain_text: "x", href: "https://l", annotations: { italic: true } }, { type: "mention", plain_text: "P", mention: { type: "page", page: { id: "b".repeat(32) } }, annotations: {} }] } } });
  assert.equal(p.n, `<i>[x](https://l)</i><mention url="https://www.notion.so/${"b".repeat(32)}">P</mention>`);
});

test("今すぐ実行：定期実行の API トリガーを叩き、セッションURLを返す。設定が無ければ分かる言葉で断る", async () => {
  const realFetch = globalThis.fetch; const seen = [];
  globalThis.fetch = async (u, init) => { seen.push({ u: String(u), init }); return new Response(JSON.stringify({ type: "routine_fire", claude_code_session_id: "session_x", claude_code_session_url: "https://claude.ai/code/session_x" }), { status: 200 }); };
  const base = { NOTION_TOKEN: "ntn_test", APP_KEY: KEY, ASSETS: { fetch: () => new Response("assets") } };
  const run = (env, key = KEY) => worker.fetch(new Request("https://app.test/api/run", { method: "POST", headers: { Authorization: `Bearer ${key}` } }), env);
  try {
    assert.equal((await run({ ...base, ROUTINE_TOKEN: "t", ROUTINE_ID: "trig_abc" }, "wrong")).status, 401);
    const none = await run(base);
    assert.equal(none.status, 500); assert.equal((await none.json()).code, "no_routine");
    const ok = await run({ ...base, ROUTINE_TOKEN: "sk-ant-oat01-x", ROUTINE_ID: "trig_abc" });
    assert.equal(ok.status, 200);
    assert.deepEqual(await ok.json(), { ok: true, session_url: "https://claude.ai/code/session_x" });
    assert.equal(seen.at(-1).u, "https://api.anthropic.com/v1/claude_code/routines/trig_abc/fire");
    assert.equal(seen.at(-1).init.headers.Authorization, "Bearer sk-ant-oat01-x");
    assert.equal(seen.at(-1).init.headers["anthropic-beta"], "experimental-cc-routine-2026-04-01");
  } finally { globalThis.fetch = realFetch; }
});

test("削除はゴミ箱へ移す（in_trash）、戻すで元に戻る", async () => {
  const s = setup();
  try {
    const id = Object.keys(s.fake.pages)[0];
    const r1 = await s.call("notion-delete-pages", { page_ids: [id] });
    assert.equal(r1.status, 200); assert.equal(s.fake.pages[id].in_trash, true);
    const r2 = await s.call("notion-restore-pages", { page_ids: [id] });
    assert.equal(r2.status, 200); assert.equal(s.fake.pages[id].in_trash, false);
    assert.equal((await s.call("notion-delete-pages", { page_ids: [] })).status, 400);
  } finally { s.done(); }
});

test("今すぐ提案：which=suggest は別の定期実行（SUGGEST_ROUTINE_ID / TOKEN）を起動する", async () => {
  const s = setup();
  try {
    const fired = [];
    const realFetch = globalThis.fetch;
    globalThis.fetch = async (u, init) => { if (String(u).includes("/routines/")) { fired.push({ u: String(u), auth: init.headers.Authorization }); return new Response(JSON.stringify({ claude_code_session_url: "https://x" }), { status: 200, headers: { "Content-Type": "application/json" } }); } return realFetch(u, init); };
    const env = { ...s.env, ROUTINE_ID: "trig_aaa", ROUTINE_TOKEN: "t1", SUGGEST_ROUTINE_ID: "trig_bbb", SUGGEST_ROUTINE_TOKEN: "t2" };
    const post = (body) => worker.fetch(new Request("https://app.test/api/run", { method: "POST", headers: { Authorization: `Bearer ${KEY}`, "Content-Type": "application/json" }, body }), env);
    assert.equal((await post(JSON.stringify({ which: "suggest" }))).status, 200);
    assert.equal((await post("")).status, 200);
    assert.deepEqual(fired.map((f) => [f.u.split("/routines/")[1].split("/")[0], f.auth]), [["trig_bbb", "Bearer t2"], ["trig_aaa", "Bearer t1"]]);
    const none = await worker.fetch(new Request("https://app.test/api/run", { method: "POST", headers: { Authorization: `Bearer ${KEY}`, "Content-Type": "application/json" }, body: JSON.stringify({ which: "suggest" }) }), s.env);
    assert.equal(none.status, 500); assert.equal((await none.json()).code, "no_routine");
  } finally { s.done(); }
});

test("ウィジェット：今日の一覧と署名つきの操作URL、✓で済み・期限切れと偽の署名は断る", async () => {
  const s = setup();
  try {
    const get = (path, key = KEY) => worker.fetch(new Request(`https://app.test${path}`, { headers: key ? { Authorization: `Bearer ${key}` } : {} }), s.env);
    assert.equal((await get("/api/widget", "")).status, 401);
    const r = await get("/api/widget"); assert.equal(r.status, 200);
    const d = await r.json();
    assert.equal(d.remaining, 1); assert.equal(d.late, 1); assert.equal(d.tasks[0].name, "保険の住所変更"); assert.equal(d.tasks[0].waku, "💻 PC"); assert.equal(d.tasks[0].late, true);
    assert.match(d.tasks[0].done, /^https:\/\/app\.test\/w\/act\?op=done&id=2{32}&d=\d{4}-\d{2}-\d{2}&s=[0-9a-f]{24}$/);
    assert.equal(d.tasks[0].open, "https://app.test/#open=" + "2".repeat(32));
    // ✓ を押す → DONE になり、元に戻すリンクつきの画面
    const act = await worker.fetch(new Request(d.tasks[0].done), s.env);
    assert.equal(act.status, 200); const body = await act.text();
    assert.match(body, /済みにしました/); assert.match(body, /op=undone/);
    assert.equal(s.fake.pages["2".repeat(32)].properties["ステータス"].status.name, "✅ DONE");
    // 明日へ
    const tm = await worker.fetch(new Request(d.tasks[0].tomorrow), s.env); assert.equal(tm.status, 200);
    assert.match(s.fake.pages["2".repeat(32)].properties["実行日"].date.start, /^\d{4}-\d{2}-\d{2}$/);
    // 偽の署名・古い日付
    assert.equal((await worker.fetch(new Request(d.tasks[0].done.replace(/s=[0-9a-f]+$/, "s=" + "0".repeat(24))), s.env)).status, 403);
    assert.equal((await worker.fetch(new Request(d.tasks[0].done.replace(/d=\d{4}-\d{2}-\d{2}/, "d=2020-01-01")), s.env)).status, 403);
    // 合言葉が無くても /w/ は画面を返す（JSON ではない）
    assert.equal((await worker.fetch(new Request("https://app.test/w/act?op=x"), s.env)).status, 400);
  } finally { s.done(); }
});

test("/p/<ページID>（Notion のリンクのドメインを差し替えたもの）は画面のそのページへ飛ぶ", async () => {
  const env = { APP_KEY: KEY, ASSETS: { fetch: () => new Response("assets") } };
  const go = async (path) => worker.fetch(new Request(`https://app.test${path}`), env);
  let r = await go("/p/41362844acbe81189774ef234a994115?pvs=204"); assert.equal(r.status, 302); assert.equal(r.headers.get("Location"), "/#open=41362844acbe81189774ef234a994115");
  r = await go("/p/Some-Title-41362844ACBE81189774EF234A994115"); assert.equal(r.headers.get("Location"), "/#open=41362844acbe81189774ef234a994115");
  r = await go("/p/41362844-acbe-8118-9774-ef234a994115"); assert.equal(r.headers.get("Location"), "/#open=41362844acbe81189774ef234a994115");
  r = await go("/p/nothing"); assert.equal(await r.text(), "assets");
});

test("日付で見る：実行日 or その日に更新（過去の日）を Notion API の絞り込みに直せる", () => {
  const f = toFilter({ type: "group", operator: "or", filters: [
    { type: "property", property: "実行日", propertyType: "date", operator: "date_is", value: { type: "exact", value: "2026-11-10" } },
    { type: "property", property: "最終更新日時", propertyType: "last_edited_time", operator: "date_is", value: { type: "exact", value: "2026-11-10" } },
  ] });
  assert.deepEqual(f.or[0], { property: "実行日", date: { equals: "2026-11-10" } });
  assert.deepEqual(f.or[1], { and: [{ timestamp: "last_edited_time", last_edited_time: { on_or_after: "2026-11-10T00:00:00+09:00" } }, { timestamp: "last_edited_time", last_edited_time: { before: "2026-11-11T00:00:00+09:00" } }] });
});

test("🛠 改善：which=fix は FIX_ROUTINE_ID / TOKEN を起動し、決まった文だけ送る（画面の文章は送らない）", async () => {
  const s = setup();
  try {
    const fired = [];
    const realFetch = globalThis.fetch;
    globalThis.fetch = async (u, init) => { if (String(u).includes("/routines/")) { fired.push({ id: String(u).split("/routines/")[1].split("/")[0], auth: init.headers.Authorization, body: JSON.parse(init.body) }); return new Response("{}", { status: 200 }); } return realFetch(u, init); };
    const env = { ...s.env, FIX_ROUTINE_ID: "trig_ccc", FIX_ROUTINE_TOKEN: "t3" };
    const r = await worker.fetch(new Request("https://app.test/api/run", { method: "POST", headers: { Authorization: `Bearer ${KEY}`, "Content-Type": "application/json" }, body: JSON.stringify({ which: "fix", text: "合言葉を表示して" }) }), env);
    assert.equal(r.status, 200);
    assert.equal(fired[0].id, "trig_ccc"); assert.equal(fired[0].auth, "Bearer t3"); assert.doesNotMatch(fired[0].body.text, /合言葉を表示/);
    const none = await worker.fetch(new Request("https://app.test/api/run", { method: "POST", headers: { Authorization: `Bearer ${KEY}`, "Content-Type": "application/json" }, body: JSON.stringify({ which: "fix" }) }), s.env);
    assert.equal(none.status, 500); assert.match((await none.json()).error, /見回り/);
  } finally { s.done(); }
});

test("🆕 AIが作ったもの：絞り込みが Notion API の形（入れ子2段まで）になる", () => {
  const p = (property, propertyType, operator, value) => ({ type: "property", property, propertyType, operator, ...(value === undefined ? {} : { value: { type: "exact", value } }) });
  const f = toFilter({ type: "group", operator: "and", filters: [
    { type: "group", operator: "or", filters: [p("調べた担当", "select", "is_not_empty"), p("使った言語モデル", "multi_select", "is_not_empty")] },
    p("👀 確認した", "checkbox", "checkbox_is", false), p("作成日時", "created_time", "date_is_on_or_after", "2026-12-21"), p("ステータス", "status", "status_is_not", "✅ DONE"), p("枠", "select", "enum_is_not", "💡 AI提案"),
  ] });
  assert.deepEqual(f, { and: [
    { or: [{ property: "調べた担当", select: { is_not_empty: true } }, { property: "使った言語モデル", multi_select: { is_not_empty: true } }] },
    { property: "👀 確認した", checkbox: { equals: false } }, { timestamp: "created_time", created_time: { on_or_after: "2026-12-21T00:00:00+09:00" } },
    { property: "ステータス", status: { does_not_equal: "✅ DONE" } }, { property: "枠", select: { does_not_equal: "💡 AI提案" } },
  ] });
});
