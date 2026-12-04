import { test } from "node:test";
import assert from "node:assert/strict";
import { dueAlerts, jstClock, runAlerts } from "../src/push.js";

test("アラートは JST の時刻から10分のあいだだけ", () => {
  const at = (utc) => dueAlerts(new Date(utc)).map((a) => a.tag);
  assert.deepEqual(at("2026-11-04T22:45:00Z"), ["bath-dryer"]); // 11/5 7:45 JST
  assert.deepEqual(at("2026-11-04T22:54:00Z"), ["bath-dryer"]);
  assert.deepEqual(at("2026-11-04T22:44:00Z"), []);
  assert.deepEqual(at("2026-11-04T22:56:00Z"), []);
  assert.equal(jstClock(new Date("2026-11-04T22:45:00Z")).date, "2026-11-05");
});

test("チェックずみなら送らず、まだなら1日1回だけ送る", async () => {
  const store = new Map();
  const PUSH = { get: async (k) => store.get(k) ?? null, put: async (k, v) => { store.set(k, v); }, delete: async (k) => { store.delete(k); }, list: async () => ({ keys: [] }) };
  const env = { PUSH, VAPID_PUBLIC_KEY: "x", VAPID_PRIVATE_JWK: "{}" };
  const now = new Date("2026-11-04T22:45:00Z");
  assert.deepEqual(await runAlerts(env, { now, isDone: async () => true }), []);
  assert.deepEqual(await runAlerts(env, { now, isDone: async () => false }), ["bath-dryer"]);
  assert.deepEqual(await runAlerts(env, { now, isDone: async () => false }), []);
  assert.equal(JSON.parse(store.get("alert:2026-11-05")).habit, "◆☼ 浴室乾燥のスイッチを入れる");
});

test("次回作のアイデア：ためて、新しい順に読み、消せる", async () => {
  const { default: worker } = await import("../src/worker.js");
  const store = new Map();
  const PUSH = { get: async (k) => store.get(k) ?? null, put: async (k, v) => { store.set(k, v); }, delete: async (k) => { store.delete(k); },
    list: async ({ prefix }) => ({ keys: [...store.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name })), list_complete: true }) };
  const env = { PUSH, NOTION_TOKEN: "x", APP_KEY: "k".repeat(16), DATA_SOURCE_ID: "ds" };
  const req = (method, path, body) => worker.fetch(new Request(`https://app.test${path}`, { method, headers: { Authorization: `Bearer ${env.APP_KEY}`, "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined }), env);
  await req("POST", "/api/ideas", { text: "1つめ" });
  await new Promise((r) => setTimeout(r, 5));
  const { ideas } = await (await req("POST", "/api/ideas", { text: "2つめ" })).json();
  assert.deepEqual(ideas.map((x) => x.text), ["2つめ", "1つめ"]);
  assert.equal((await req("POST", "/api/ideas", { text: "  " })).status, 400);
  const after = await (await req("DELETE", `/api/ideas/${encodeURIComponent(ideas[0].id)}`)).json();
  assert.deepEqual(after.ideas.map((x) => x.text), ["1つめ"]);
});
