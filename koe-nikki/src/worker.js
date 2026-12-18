// こえ日記：画面の配信と、Gemini（声の会話・まとめ）と Notion API の中継（Cloudflare Worker）
// Notion のトークンと Gemini の API キーはこの Worker の secret にだけ置き、ブラウザには渡さない。
// ブラウザが受け取るのは、1回だけ使える短い時間の鍵（Gemini の使い捨てトークン）だけ。
// 書き換えるのは DB_ジャーナル の行だけ（新しく足すだけで、消したり直したりはしない）。

import "../public/journal.js";
const J = globalThis.KoeJournal;

const NOTION_BASE = "https://api.notion.com/v1";
const NOTION_VERSION = "2025-09-03";
const GEMINI_BASE = "https://generativelanguage.googleapis.com/v1beta";
const KIND = "🎙 Gemini会話";
const MOODS = ["😊 よい", "🙂 ふつう", "😌 おだやか", "😣 つかれ", "😔 しずむ", "😤 もやもや"];
const RICH_MAX = 2000;
const BLOCKS_MAX = 100; // Notion は1回で100ブロックまで
const TOKEN_MIN = 30; // 使い捨ての鍵が使える時間（分）
const LIST_SIZE = 30;

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith("/api/")) return env.ASSETS.fetch(request);
    try {
      checkConfig(env);
      if (!authorized(request, env)) return json({ error: "合言葉が違います" }, 401);
      const p = url.pathname;
      const m = request.method;
      if (p === "/api/live-token" && m === "POST") return json(await liveToken(env));
      if (p === "/api/journals" && m === "GET") return json(await listJournals(notionClient(env), env));
      if (p === "/api/journals" && m === "POST") return json(await saveJournal(notionClient(env), env, await readJson(request)));
      return json({ error: "not found" }, 404);
    } catch (err) {
      return json({ error: err.publicMessage || "サーバーでエラーが起きました" }, err.status || 500);
    }
  },
};

function checkConfig(env) {
  if (!env.NOTION_TOKEN || !env.APP_KEY || env.APP_KEY.length < 16 || !env.GEMINI_API_KEY || !env.JOURNAL_DS_ID) {
    throw httpError(500, "Worker の設定（NOTION_TOKEN / APP_KEY / GEMINI_API_KEY / JOURNAL_DS_ID）が足りません");
  }
}

function authorized(request, env) {
  const header = request.headers.get("Authorization") || "";
  const given = header.startsWith("Bearer ") ? header.slice(7) : "";
  return constantTimeEqual(given, env.APP_KEY);
}

// 合言葉の照合は一定時間で比べる
function constantTimeEqual(a, b) {
  const enc = new TextEncoder();
  const x = enc.encode(a);
  const y = enc.encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < y.length; i++) diff |= (x[i] ?? 0) ^ y[i];
  return diff === 0;
}

// ---------- Gemini ----------
async function gemini(env, method, path, body) {
  const res = await fetch((env.GEMINI_API_BASE || GEMINI_BASE) + path, {
    method,
    headers: { "x-goog-api-key": env.GEMINI_API_KEY, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = String(data.error?.message || "").slice(0, 200);
    const hint = res.status === 429 ? "Gemini の使える量を超えました。少し待ってください" : `Gemini エラー（${res.status}${msg ? "：" + msg : ""}）`;
    throw httpError(res.status === 429 ? 429 : 502, hint);
  }
  return data;
}

function jstNow(now = new Date()) {
  const d = new Date(now.getTime() + 9 * 3600e3);
  const w = "日月火水木金土"[d.getUTCDay()];
  return `${d.getUTCFullYear()}年${d.getUTCMonth() + 1}月${d.getUTCDate()}日（${w}）${d.getUTCHours()}時${String(d.getUTCMinutes()).padStart(2, "0")}分`;
}

export function livePrompt(now = new Date()) {
  return [
    "あなたは、夜に一日をふり返るジャーナルの聞き役です。日本語で、やさしく、短く話してください。",
    `いまは ${jstNow(now)} です（日本時間）。`,
    "進め方：",
    "1. 最初に「今日はどんな一日でしたか？」のように、軽く1つだけ聞く。",
    "2. 相手の話を受けとめて、1回に質問は1つだけ。2〜3文で返す。説教・アドバイスの押しつけはしない。",
    "3. 出来事 → そのときの気持ち → よかったこと・感謝 → 明日やりたいこと、の順に、自然な流れで広げる。",
    "4. 相手が「おわり」「今日はここまで」と言ったら、今日の話を2〜3文でまとめて、ねぎらって終える。",
    "相手が話している途中で割りこまない。沈黙はせかさない。",
    "仕事の話は気持ちを中心に聞き、会社名・顧客名・案件の中身はたずねない。",
  ].join("\n");
}

// 画面がつなぐための使い捨ての鍵と、最初に送る設定を返す
async function liveToken(env, now = new Date()) {
  const expire = new Date(now.getTime() + TOKEN_MIN * 60e3).toISOString();
  const newSession = new Date(now.getTime() + 2 * 60e3).toISOString();
  const data = await gemini(env, "POST", "/auth_tokens", { uses: 1, expireTime: expire, newSessionExpireTime: newSession });
  if (!data.name) throw httpError(502, "Gemini から鍵を受け取れませんでした");
  const setup = {
    model: `models/${env.LIVE_MODEL || "gemini-4-live"}`,
    generationConfig: {
      responseModalities: ["AUDIO"],
      speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: env.LIVE_VOICE || "Kore" } } },
    },
    systemInstruction: { parts: [{ text: livePrompt(now) }] },
    inputAudioTranscription: {},
    outputAudioTranscription: {},
    sessionResumption: {},
  };
  return { token: data.name, expireTime: expire, setup };
}

const SUMMARY_SCHEMA = {
  type: "object",
  properties: {
    title: { type: "string", description: "会話の内容がわかる短い題（20文字以内・日付は入れない）" },
    summary: { type: "string", description: "わたしの一日と気持ちのまとめ（3文以内）" },
    mood: { type: "string", enum: MOODS, description: "わたしの気分にいちばん近いもの" },
    tags: { type: "array", items: { type: "string" }, description: "話題の短いタグ（3つまで。例：仕事・家族・育児・健康）" },
    insights: { type: "array", items: { type: "string" }, description: "わたしの気づき・よかったこと（3つまで）" },
    todos: { type: "array", items: { type: "string" }, description: "わたしが言った、これからやりたいこと（あれば・3つまで）" },
  },
  required: ["title", "summary", "mood", "tags", "insights", "todos"],
};

async function summarize(env, turns) {
  const data = await gemini(env, "POST", `/models/${env.SUMMARY_MODEL || "gemini-3.8-flash"}:generateContent`, {
    systemInstruction: {
      parts: [{ text: "これは「わたし」と聞き役の Gemini の、ジャーナルのための会話の文字起こしです。わたしの立場で、日本語でまとめてください。話していないことは足さないでください。仕事の話は「仕事のこと」くらいにぼかし、会社名・顧客名・案件名・金額は書かないでください。" }],
    },
    contents: [{ role: "user", parts: [{ text: J.turnsToText(turns) }] }],
    generationConfig: { responseMimeType: "application/json", responseJsonSchema: SUMMARY_SCHEMA },
  });
  const text = (data.candidates?.[0]?.content?.parts || []).map((p) => p.text || "").join("");
  let s;
  try {
    s = JSON.parse(text);
  } catch {
    throw httpError(502, "Gemini のまとめを読めませんでした");
  }
  const str = (v, n) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n);
  const list = (v, max, n) => (Array.isArray(v) ? v : []).map((x) => str(x, n)).filter(Boolean).slice(0, max);
  return {
    title: str(s.title, 40),
    summary: str(s.summary, 600),
    mood: MOODS.includes(s.mood) ? s.mood : "",
    tags: [...new Set(list(s.tags, 3, 20).map((t) => t.replace(/,/g, " ")))],
    insights: list(s.insights, 3, 300),
    todos: list(s.todos, 3, 200),
  };
}

// ---------- Notion ----------
function notionClient(env) {
  const base = env.NOTION_API_BASE || NOTION_BASE;
  return async (method, path, body) => {
    const res = await fetch(base + path, {
      method,
      headers: { Authorization: `Bearer ${env.NOTION_TOKEN}`, "Notion-Version": NOTION_VERSION, "Content-Type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const hint =
        data.code === "object_not_found"
          ? "Notion で DB_ジャーナル にインテグレーションが接続されていません（README のセットアップ1）"
          : data.code === "unauthorized"
            ? "Notion のトークンが正しくありません"
            : data.code === "rate_limited"
              ? "Notion が混み合っています。少し待ってください"
              : `Notion エラー（${data.code || res.status}）`;
      throw httpError(res.status === 429 ? 429 : 502, hint);
    }
    return data;
  };
}

const plain = (rich) => (rich || []).map((t) => t.plain_text ?? t.text?.content ?? "").join("");

function journalOf(page) {
  const p = page.properties || {};
  return {
    id: normalizeId(page.id),
    url: page.url,
    title: plain(p["名前"]?.title) || "（無題）",
    date: p["日付"]?.date?.start || "",
    summary: plain(p["要約"]?.rich_text),
    mood: p["気分"]?.select?.name || "",
    tags: (p["タグ"]?.multi_select || []).map((t) => t.name),
    minutes: typeof p["話した分"]?.number === "number" ? p["話した分"].number : null,
  };
}

async function listJournals(notion, env) {
  const res = await notion("POST", `/data_sources/${env.JOURNAL_DS_ID}/query`, {
    filter: { property: "種類", select: { equals: KIND } },
    sorts: [{ property: "日付", direction: "descending" }],
    page_size: LIST_SIZE,
  });
  return { journals: (res.results || []).filter((r) => !r.in_trash).map(journalOf) };
}

// 文字を 2000 文字ずつのかたまりにする（Notion の1つの文字列の上限）
function rich(text, bold = false) {
  const out = [];
  for (let i = 0; i < text.length && out.length < 90; i += RICH_MAX) {
    out.push({ type: "text", text: { content: text.slice(i, i + RICH_MAX) }, ...(bold ? { annotations: { bold: true } } : {}) });
  }
  return out;
}
const heading = (t) => ({ object: "block", type: "heading_2", heading_2: { rich_text: rich(t) } });
const para = (r) => ({ object: "block", type: "paragraph", paragraph: { rich_text: r } });
const bullet = (t) => ({ object: "block", type: "bulleted_list_item", bulleted_list_item: { rich_text: rich(t) } });
const todo = (t) => ({ object: "block", type: "to_do", to_do: { rich_text: rich(t), checked: false } });

function hhmm(iso) {
  const d = new Date(Date.parse(iso) + 9 * 3600e3);
  return `${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`;
}
function mmdd(iso) {
  const d = new Date(Date.parse(iso) + 9 * 3600e3);
  return `${String(d.getUTCMonth() + 1).padStart(2, "0")}/${String(d.getUTCDate()).padStart(2, "0")}`;
}
function jstIso(iso) {
  const d = new Date(Date.parse(iso) + 9 * 3600e3);
  return d.toISOString().slice(0, 19) + "+09:00";
}

export function buildBlocks(sum, turns, startedAt, endedAt, minutes) {
  const blocks = [];
  if (sum) {
    blocks.push(heading("🧾 まとめ"), para(rich(sum.summary || "（まとめなし）")));
    if (sum.insights.length) blocks.push(heading("💡 気づき・よかったこと"), ...sum.insights.map(bullet));
    if (sum.todos.length) blocks.push(heading("✅ これからやりたいこと"), ...sum.todos.map(todo));
  } else {
    blocks.push(heading("🧾 まとめ"), para(rich("（Gemini でまとめられなかったので、会話だけを残しました）")));
  }
  blocks.push(heading(`🗣 会話（${mmdd(startedAt)} ${hhmm(startedAt)}〜${hhmm(endedAt)}・${minutes}分）`));
  for (const t of turns) blocks.push(para([...rich(`${J.WHO[t.who]}：`, true), ...rich(t.text)].slice(0, 100)));
  return blocks;
}

function validDate(v, fallback) {
  const t = Date.parse(v);
  return Number.isFinite(t) ? new Date(t).toISOString() : fallback;
}

async function saveJournal(notion, env, body) {
  const turns = J.cleanTurns(body?.turns);
  if (!turns.some((t) => t.who === "me")) throw httpError(400, "保存する会話がありません（わたしの発言が空です）");
  const clientId = String(body?.clientId || "").replace(/[^\w-]/g, "").slice(0, 64);
  const now = new Date().toISOString();
  const endedAt = validDate(body?.endedAt, now);
  const startedAt = validDate(body?.startedAt, endedAt);
  const minutes = Math.max(0, Math.round((Date.parse(endedAt) - Date.parse(startedAt)) / 60e3));

  // 同じ会話を二度保存しない（通信が切れて送り直したとき）
  if (clientId) {
    const dup = await notion("POST", `/data_sources/${env.JOURNAL_DS_ID}/query`, {
      filter: { property: "会話ID", rich_text: { equals: clientId } },
      page_size: 1,
    });
    const found = (dup.results || []).find((r) => !r.in_trash);
    if (found) return { journal: journalOf(found), duplicate: true };
  }

  let sum = null;
  let warning = "";
  try {
    sum = await summarize(env, turns);
  } catch (err) {
    warning = err.publicMessage || "まとめに失敗しました";
  }
  const firstMe = turns.find((t) => t.who === "me").text.slice(0, 20);
  const title = `${mmdd(startedAt)} 🎙 ${sum?.title || firstMe}`;
  const properties = {
    名前: { title: rich(title) },
    日付: { date: { start: jstIso(startedAt) } },
    種類: { select: { name: KIND } },
    話した分: { number: minutes },
    ...(clientId ? { 会話ID: { rich_text: rich(clientId) } } : {}),
    ...(sum?.summary ? { 要約: { rich_text: rich(sum.summary) } } : {}),
    ...(sum?.mood ? { 気分: { select: { name: sum.mood } } } : {}),
    ...(sum?.tags.length ? { タグ: { multi_select: sum.tags.map((name) => ({ name })) } } : {}),
  };
  const blocks = buildBlocks(sum, turns, startedAt, endedAt, minutes);
  const page = await notion("POST", "/pages", {
    parent: { type: "data_source_id", data_source_id: env.JOURNAL_DS_ID },
    properties,
    children: blocks.slice(0, BLOCKS_MAX),
  });
  for (let i = BLOCKS_MAX; i < blocks.length; i += BLOCKS_MAX) {
    await notion("PATCH", `/blocks/${normalizeId(page.id)}/children`, { children: blocks.slice(i, i + BLOCKS_MAX) });
  }
  return { journal: journalOf(page), warning };
}

// ---------- 共通 ----------
function normalizeId(id) {
  return (id || "").replace(/-/g, "").toLowerCase();
}

async function readJson(request) {
  try {
    return await request.json();
  } catch {
    throw httpError(400, "リクエストの形式が正しくありません");
  }
}

function httpError(status, publicMessage) {
  return Object.assign(new Error(publicMessage), { status, publicMessage });
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });
}
