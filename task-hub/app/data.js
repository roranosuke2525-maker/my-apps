  // ================= 小道具 =================
  const $ = (s, el = document) => el.querySelector(s);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const jst = (ms = Date.now()) => new Date(ms + 9 * 3600e3).toISOString().slice(0, 10);
  const jstTime = (ms) => new Date(ms + 9 * 3600e3).toISOString().slice(11, 16);
  const TODAY = () => jst();
  const addDays = (d, n) => { const x = new Date(`${d}T00:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
  const addMonths = (d, n) => { const x = new Date(`${d}T00:00:00Z`); x.setUTCMonth(x.getUTCMonth() + n); return x.toISOString().slice(0, 10); };
  const dow = (d) => new Date(`${d}T00:00:00Z`).getUTCDay();
  const diffDays = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86400e3);
  const ageOf = (t) => (t.edited ? diffDays(jst(Date.parse(t.edited)), TODAY()) : 0);
  const WD = "日月火水木金土";
  const md = (d) => `${+d.slice(5, 7)}/${+d.slice(8, 10)}`;
  const idOf = (url) => (String(url || "").replace(/-/g, "").match(/([0-9a-f]{32})(?:\?|$|#)/i) || [])[1]?.toLowerCase() || "";
  const isRef = (v) => typeof v === "string" && /^(formula|rollup)Result:\/\/|^<omitted/.test(v);
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const store = {
    get(k) { try { return JSON.parse(localStorage.getItem(`${STORE}:${k}`)); } catch { return null; } },
    set(k, v) { try { localStorage.setItem(`${STORE}:${k}`, JSON.stringify(v)); } catch { /* 保存できなくても動く */ } },
  };
  const decode = (s) => s.replace(/&(lt|gt|amp|quot|#39|nbsp);/g, (_, e) => ({ lt: "<", gt: ">", amp: "&", quot: '"', "#39": "'", nbsp: " " })[e]);
  function text(v) {
    if (v == null || isRef(v)) return "";
    if (typeof v !== "string") return String(v);
    return decode(v.replace(/<date start="([^"]+)"[^>]*\/>/g, (_, d) => md(d)).replace(/<mention[^>]*>([^<]*)<\/mention>/g, "$1").replace(/<mention[^>]*\/>/g, "↗").replace(/<br\s*\/?>/g, " ")
      .replace(/<[^>]+>/g, "").replace(/\[([^\]]+)\]\((https?:[^)]+)\)/g, "$1").replace(/\\([_*[\]|<>])/g, "$1").replace(/\*\*([^*]+)\*\*/g, "$1")).replace(/\s+/g, " ").trim();
  }
  // 本文の1行を、太字・リンクだけ残して表示用にする
  function inline(s) {
    let h = esc(decode(String(s).replace(/<date start="([^"]+)"[^>]*\/>/g, (_, d) => md(d)).replace(/<mention[^>]*>([^<]*)<\/mention>/g, "↗$1").replace(/<mention[^>]*\/>/g, "↗")
      .replace(/<br\s*\/?>/g, " ").replace(/<(?!\/?b>)[^>]+>/g, "").replace(/\\([_*[\]|<>])/g, "$1")));
    h = h.replace(/&lt;(\/?)b&gt;/g, "<$1b>").replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>")
      .replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g, (_, t, u) => `<a href="${u}" target="_blank" rel="noopener">${t}</a>`);
    return h;
  }
  function list(v) {
    if (Array.isArray(v)) return v;
    if (typeof v === "string" && v.startsWith("[")) { try { const a = JSON.parse(v); if (Array.isArray(a)) return a; } catch { /* 文字のまま */ } }
    return null;
  }
  let toastTimer;
  // 下に出るお知らせ。undo を渡すと「取り消す」ボタンが付く
  function toast(msg, undo) {
    const t = $("#toast"); t.innerHTML = `<span>${esc(msg)}</span>${undo ? '<button type="button" id="undo">取り消す</button>' : ""}`; t.hidden = false;
    if (undo) $("#undo").onclick = () => { t.hidden = true; undo(); };
    clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, undo ? 5000 : 2800);
  }

  // ================= Notion へのつなぎ方 =================
  // claude.ai のアーティファクト：見ている人の Notion 連携（MCP）
  // Cloudflare版：同じ画面を Worker が配る。/api/notion に合言葉を付けて送り、Worker が Notion API に中継する（返事は MCP と同じ形）
  let mcpP = null; let VIA = "demo";
  function getMcp() {
    if (!mcpP) mcpP = (async () => {
      if (/^https?:$/.test(location.protocol) && !/[?&]demo\b/.test(location.search)) {
        try { const r = await fetch("/api/ping", { headers: { Authorization: `Bearer ${store.get("key") || ""}` } }); if ([200, 401, 500].includes(r.status) && /json/.test(r.headers.get("content-type") || "")) { VIA = "api"; return apiClient(); } } catch { /* アーティファクトの中では届かない */ }
      }
      for (let i = 0; i < 30 && !window.claude?.use; i++) await sleep(100);
      if (window.claude?.use) { VIA = "mcp"; return window.claude.use("mcp"); }
      return null;
    })().catch(() => null);
    return mcpP;
  }
  // 合言葉を聞く（端末のブラウザにだけ保存）
  function askKey(wrong) {
    return new Promise((done) => {
      const m = $("#modal"); m.hidden = false;
      m.innerHTML = `<div class="sheet" role="dialog" aria-modal="true"><h3>合言葉</h3><div class="form"><p class="mute" style="margin:0;font-size:12.5px">${wrong ? "合言葉が違います。入れ直してください。" : "Worker に設定した合言葉（APP_KEY）を入れてください。この端末のブラウザにだけ保存されます。"}</p><input id="appkey" type="password" autocomplete="current-password" aria-label="合言葉"><button type="button" class="btn pri" id="keyok">開く</button></div></div>`;
      const i = $("#appkey"); i.focus();
      const ok = () => { const v = i.value.trim(); if (v.length < 16) { i.focus(); return; } store.set("key", v); m.hidden = true; m.innerHTML = ""; done(v); };
      $("#keyok").onclick = ok; i.onkeydown = (e) => { if (e.key === "Enter" && !e.isComposing) ok(); };
    });
  }
  function apiClient() {
    return {
      async callTool(server, tool, input) {
        for (let attempt = 0; attempt < 3; attempt++) {
          let key = store.get("key"); if (!key) key = await askKey(false);
          const r = await fetch("/api/notion", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` }, body: JSON.stringify({ tool, input }) });
          const data = await r.json().catch(() => ({}));
          if (r.status === 401) { store.set("key", ""); await askKey(true); continue; }
          if (!r.ok) throw Object.assign(new Error(data.error || `HTTP ${r.status}`), { code: data.code === "rate_limited" ? "rate_limited" : data.code === "config" ? "config" : "tool_error", retryable: r.status === 429 });
          return data;
        }
        throw Object.assign(new Error("合言葉が違います"), { code: "bad_key" });
      },
    };
  }
  const TOOL = { fetch: "notion-fetch", query: "notion-query-data-sources", update: "notion-update-page", create: "notion-create-pages", del: "notion-delete-pages", restore: "notion-restore-pages" };
  async function call(kind, input, { read = true } = {}) {
    const mcp = await getMcp();
    if (!mcp) throw Object.assign(new Error("no-mcp"), { code: "not_granted" });
    for (let attempt = 0; ; attempt++) {
      try {
        const res = await mcp.callTool(SERVER, TOOL[kind], input, read ? undefined : { cache: false });
        return res.payload ?? res;
      } catch (err) {
        if (read && attempt === 0 && err?.retryable) { await sleep((err.retryAfterMs ?? 800) + Math.random() * 400); continue; }
        throw err;
      }
    }
  }
  function errText(err) {
    return ({
      needs_reauth: "Notion の連携が切れています。claude.ai の 設定 → コネクタ で Notion を再接続してください",
      server_not_connected: "Notion 連携がありません。claude.ai の 設定 → コネクタ で Notion を追加してください",
      selection_required: "Notion 連携が複数あります。表示された確認でどれを使うか選んでください",
      not_in_manifest: "このページで Notion の利用が許可されていません。ページの権限から Notion を許可してください",
      approval_required: "Notion の利用を許可してください（確認が出たら「許可」）",
      consent_required: "Notion の利用を許可してください（確認が出たら「許可」）",
      blocked_by_policy: "組織の設定で Notion 連携が使えません",
      server_unavailable: "Notion の返事がありません。反映されたかもしれないので「↻」で確かめてください",
      rate_limited: "Notion が混み合っています。少し待ってから「↻」してください",
      tool_error: `Notion がエラーを返しました（${String(err?.message || "").slice(0, 90)}）`,
      config: "Worker の設定（NOTION_TOKEN／APP_KEY）が足りません。README のセットアップを見てください",
      bad_key: "合言葉が違います。入れ直してください",
    })[err?.code] || "Notion との通信でエラーが起きました。「↻」でやり直してください";
  }
  const statusFilter = (s) => ({ type: "property", property: "ステータス", propertyType: "status", operator: "status_is", value: { type: "is_option", value: s } });
  async function rows(ds, { filters, sort, limit = 100 } = {}) {
    const data = { mode: "rows", data_source_url: `collection://${ds}`, limit };
    if (filters?.length) data.filter = { type: "group", operator: "and", filters };
    if (sort) data.sort = sort;
    const res = await call("query", { data });
    return { results: res.results || [], more: !!res.has_more };
  }

  // ================= データ =================
  function toTask(r) {
    const t = {
      id: idOf(r.url), url: r.url, name: text(r["名前"]) || "（無題）", next: text(r.NEXT), status: r["ステータス"] || ST.inbox,
      date: r["date:実行日:start"] ? String(r["date:実行日:start"]).slice(0, 10) : null, waku: r["枠"] || null, weight: r["重さ"] || null,
      tag: r["分類タグ"] || null, ai: r["AIアクション"] || null, edited: r["最終更新日時"] || null, created: r.createdTime || null,
      projects: (list(r["プロジェクト"]) || []).map(idOf).filter(Boolean), link: text(r["userDefined:URL"]),
      refill: (list(r["補充対象"]) || []).map(idOf).filter(Boolean),
      parent: (list(r["親タスク"]) || []).map(idOf).filter(Boolean),
      read: r["📖 すぐ読む"] === "__YES__" || r["📖 すぐ読む"] === true ? "__YES__" : "__NO__",
      seen: r["👀 確認した"] === "__YES__" || r["👀 確認した"] === true ? "__YES__" : "__NO__",
      by: r["調べた担当"] || (list(r["使った言語モデル"]) || []).at(-1) || "",
      goals: (list(r["関連目標"]) || []).map(idOf).filter(Boolean),
      focus: r["⭐ 重点"] === "__YES__" || r["⭐ 重点"] === true ? "__YES__" : "__NO__", hl: r["date:🎯 ハイライト:start"] ? String(r["date:🎯 ハイライト:start"]).slice(0, 10) : null,
      why: text(r["💡 AI提案"]), go: r["🚀 実装GO"] === "__YES__" || r["🚀 実装GO"] === true ? "__YES__" : "__NO__", kind: r["買い物の区分"] || null, price: r["価格"] == null || r["価格"] === "" ? null : Number(r["価格"]),
    };
    const prev = known.get(t.id);
    if (prev && prev !== t) { Object.assign(prev, t); return prev; }
    known.set(t.id, t);
    return t;
  }
  // GTDの段。今日・予定は DB_タスク管理の「今どこ」と同じく実行日で決める（AI・待ち・いつかは状態のまま）
  function stageOf(t, today = TODAY()) {
    if (t.status === ST.done) return "done";
    if (t.status === ST.ref) return "ref";
    if (t.status === ST.ai) return "ai";
    if (t.status === ST.wait) return "wait";
    if (t.status === ST.some) return "some";
    if (t.date) return t.date <= today ? "today" : "plan";
    if (t.status === ST.next || t.status === ST.doing) return "next";
    return "inbox";
  }
  const inStage = (k) => k === "done" ? S.doneToday : k === "ref" ? S.refs : S.tasks.filter((t) => stageOf(t) === k);
  const lateOf = () => { const d = TODAY(); return inStage("today").filter((t) => t.date < d); };
  // AIリサーチ中の行：ステータスが 🤖 AI で AIアクションの付いたもの（NEXT・REFERENCE などに移した行は AI リサーチから外れたので出さない）
  const aiItems = () => S.tasks.filter((t) => t.status === ST.ai && t.ai && AI_TURN[t.ai]);
  const myTurn = () => aiItems().filter((t) => AI_TURN[t.ai] === "me" && t.status !== ST.ref);
  const aiTurn = () => aiItems().filter((t) => AI_TURN[t.ai] === "ai");
  const saveSnap = () => store.set("snap", { at: S.loadedAt, tasks: S.tasks, refs: S.refs, projects: S.projects, doneToday: S.doneToday, diag: S.diag, journal: S.journal, logs: S.logs, goals: S.goals, stock: S.stock, refillDone: S.refillDone, readList: S.readList, fresh: S.fresh });

  // 在庫（DB_Daily）の1行。切れる予定日は Notion の計算式が読めればそれ、読めなければ同じ考え方で計算する
  const dateOf = (v) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : null);
  const PER_DAYS = { "毎日": 1, "毎週": 7, "毎月": 30 };
  function toStock(r) {
    const x = {
      id: idOf(r.url), url: r.url, name: text(r["名前"]) || "（無題）", cat: r["カテゴリ"] || "", memo: text(r["メモ"]), link: text(r["userDefined:URL"]),
      use: Number(r["使う数"]) || 0, freq: r["使う頻度"] || "", size: Number(r["内容量"]) || 0,
      bought: dateOf(r["date:購入日（手入力）:start"]), rollup: dateOf(r["最終補充日"]), formulaEnd: dateOf(r["切れる予定日"]),
    };
    return stockCalc(x);
  }
  function stockCalc(x) {
    const base = [x.bought, x.rollup, S.refillDone[x.id]].filter(Boolean).sort().at(-1) || null;
    const perDay = x.use && PER_DAYS[x.freq] ? x.use / PER_DAYS[x.freq] : 0;
    const days = perDay && x.size ? Math.floor(x.size / perDay) : null;
    x.base = base; x.days = days;
    const fresher = S.refillDone[x.id] && (!x.rollup || S.refillDone[x.id] > x.rollup); // この画面で補充した直後など
    x.end = x.formulaEnd && !fresher ? x.formulaEnd : base && days != null ? addDays(base, days) : null;
    x.left = x.end ? diffDays(TODAY(), x.end) : null;
    return x;
  }

  async function loadLive() {
    const sortEdited = [{ property: "最終更新日時", direction: "descending" }];
    const jobs = OPEN_STATUSES.map((s) => rows(DS.task, { filters: [statusFilter(s)], sort: sortEdited }));
    // 今日の済み：実行日が今日か、今日更新した DONE（実行日のない行も数える）
    jobs.push(rows(DS.task, { filters: [statusFilter(ST.done), { type: "group", operator: "or", filters: [{ type: "property", property: "実行日", propertyType: "date", operator: "date_is", value: { type: "relative", value: "today" } }, { type: "property", property: "最終更新日時", propertyType: "last_edited_time", operator: "date_is", value: { type: "relative", value: "today" } }] }], limit: 50 }));
    jobs.push(rows(DS.task, { filters: [statusFilter(ST.ref)], sort: sortEdited, limit: 40 }));
    // すぐ読む（書庫のうち印を付けたもの）
    jobs.push(rows(DS.task, { filters: [{ type: "property", property: "📖 すぐ読む", propertyType: "checkbox", operator: "checkbox_is", value: { type: "exact", value: true } }], sort: sortEdited, limit: 100 }).catch((err) => ({ results: [], more: false, err })));
    jobs.push(rows(DS.proj, { limit: 100 }));
    // 🆕 AIが作ったもの（まだ確認していない）。Notion の ME のビューと同じ条件
    const pf = (property, propertyType, operator, value) => ({ type: "property", property, propertyType, operator, ...(value === undefined ? {} : { value: { type: "exact", value } }) });
    jobs.push(rows(DS.task, { filters: [{ type: "group", operator: "or", filters: [pf("調べた担当", "select", "is_not_empty"), pf("使った言語モデル", "multi_select", "is_not_empty")] }, pf(SEEN_PROP, "checkbox", "checkbox_is", false), pf("作成日時", "created_time", "date_is_on_or_after", FRESH_FROM), pf("親タスク", "relation", "is_empty"), pf("ステータス", "status", "status_is_not", ST.done), pf("枠", "select", "enum_is_not", "💡 AI提案")], sort: sortEdited, limit: 100 }).catch((err) => ({ results: [], more: false, err })));
    const out = await Promise.all(jobs);
    known.clear();
    const n = OPEN_STATUSES.length;
    // 買い物の品（親タスクのある子タスク。かいものアプリが作る）は出さない（運用マップ 11/01）
    const own = (t) => !t.parent?.length;
    S.tasks = out.slice(0, n).flatMap((o) => o.results.map(toTask)).filter(own);
    S.more = Object.fromEntries(OPEN_STATUSES.map((s, i) => [s, out[i].more]));
    S.doneToday = out[n].results.map(toTask).filter(own); S.doneList = null;
    S.refs = out[n + 1].results.map(toTask); S.refMore = out[n + 1].more;
    const rd = out[n + 2]; S.readList = rd.results.map((r) => known.get(idOf(r.url)) || toTask(r)); S.extraErr.read = rd.err ? errText(rd.err) : "";
    S.projects = out[n + 3].results.map((r) => ({
      id: idOf(r.url), url: r.url, name: text(r["名前"]) || "（無題）", status: r["ステータス"] || "", step: text(r["次の一歩"]), now: text(r["今の状態"]),
      total: (list(r["タスク"]) || []).length, edited: r["最終更新"] || null,
    }));
    const fr = out[n + 4]; S.fresh = fr.results.map((r) => known.get(idOf(r.url)) || toTask(r)); S.freshMore = fr.more; const freshErr = fr.err ? errText(fr.err) : "";
    // 診断・運用ログ・目標・在庫は、読めなくてもタスクの画面は出す
    const [diag, logs, goals, stock, apps, refills, bought, cfg, sugs, jour, fixes, focusAll] = await Promise.allSettled([
      rows(DS.diag, { sort: [{ property: "回", direction: "descending" }], limit: 20 }),
      rows(DS.log, { sort: [{ property: "日時", direction: "descending" }], limit: 60 }),
      rows(DS.goal, { limit: 100 }),
      rows(DS.daily, { limit: 100 }),
      rows(DS.app, { limit: 50 }),
      // 済みにした補充タスク（最終補充日の集計が読めないときに、こちらから補充した日を出す）
      rows(DS.task, { filters: [statusFilter(ST.done), { type: "property", property: "補充対象", propertyType: "relation", operator: "is_not_empty" }], sort: sortEdited, limit: 100 }),
      // 今月に買った家財・消耗品（節約タブの予算）と、節約の設定（DB_アプリ「今どこ」の本文）
      rows(DS.task, { filters: [statusFilter(ST.done), { type: "property", property: "買い物の区分", propertyType: "select", operator: "is_not_empty" }, { type: "property", property: "実行日", propertyType: "date", operator: "date_is_on_or_after", value: { type: "exact", value: `${TODAY().slice(0, 7)}-01` } }], sort: sortEdited, limit: 100 }),
      loadSaveCfg(),
      // AIからの提案（提案中だけ）
      rows(DS.sug, { filters: [{ type: "property", property: "状態", propertyType: "select", operator: "enum_is", value: { type: "exact", value: "💡 提案中" } }], sort: [{ property: "優先", direction: "descending" }], limit: 30 }),
      // 毎晩のジャーナル（診断タブの「ひと目で」と詳細）
      rows(DS.jour, { sort: [{ property: "日付", direction: "descending" }], limit: 7 }),
      // アプリの改善案と依頼（診断 › 改善）
      rows(DS.fix, { sort: [{ property: "最終更新日時", direction: "descending" }], limit: 50 }),
      // ⭐ 今週の重点（済んだものも。週の見直しで結果を見る）
      rows(DS.task, { filters: [{ type: "property", property: "⭐ 重点", propertyType: "checkbox", operator: "checkbox_is", value: { type: "exact", value: true } }], limit: 20 }),
    ]);
    if (bought.status === "fulfilled") S.bought = bought.value.results.map(toTask).filter((t) => !t.parent?.length); else S.extraErr.bought = errText(bought.reason);
    if (cfg.status === "fulfilled" && cfg.value) S.saveCfg = cfg.value;
    S.sugs = []; S.focusSugs = []; // 11/25：毎朝のAI提案をやめたので出さない
    if (focusAll.status === "fulfilled" && S.mode !== "demo") S.focusAll = focusAll.value.results.map(toTask).filter((t) => t.focus === "__YES__");
    if (S.mode === "demo") { /* 見本はそのまま */ } else if (fixes.status === "fulfilled") { S.fixes = fixes.value.results.map(toFix); S.fixAt = Date.now(); S.fixErr = ""; } else S.fixErr = errText(fixes.reason);
    if (jour.status === "fulfilled") S.journal = jour.value.results.map((r) => ({ url: r.url, id: idOf(r.url), name: text(r["名前"]), date: r["date:日付:start"] || "", done: Number(r["終わったタスク数"]) || 0, ai: Number(r["AIとのやりとり数"]) || 0, note: text(r["ひとこと"]) })); else S.journalErr = errText(jour.reason);

    S.extraErr = freshErr ? { fresh: freshErr } : {};
    if (diag.status === "fulfilled") S.diag = diag.value.results.map((r) => ({
      url: r.url, id: idOf(r.url), name: text(r["名前"]), no: Number(r["回"]) || 0, rate: Number(r["今日やる完了率"]) || 0, done: Number(r["完了件数"]) || 0, inflow: Number(r["流入件数"]) || 0,
      verdict: text(r["判定"]), next: text(r["次の一手"]), from: r["date:期間:start"] || "", to: r["date:期間:end"] || "",
    })).sort((a, b) => a.no - b.no); else S.extraErr.diag = errText(diag.reason);
    if (logs.status === "fulfilled") S.logs = logs.value.results.map((r) => ({ url: r.url, id: idOf(r.url), name: text(r["名前"]), event: text(r["イベント"]), at: r["日時"] || r.createdTime || "", body: text(r["内容"]) }));
    else S.extraErr.log = errText(logs.reason);
    if (goals.status === "fulfilled") S.goals = goals.value.results.map((r) => ({
      url: r.url, id: idOf(r.url), name: text(r["名前"]) || "（無題）", status: text(r["ステータス"]), kind: text(r["種別"]), area: text(r["領域"]), due: r["date:期限:start"] || null,
      why: text(r["なぜ"]), goalBy: text(r["達成の目安"]), projects: (list(r["プロジェクト"]) || []).map(idOf),
    })); else S.extraErr.goal = errText(goals.reason);
    if (refills.status === "fulfilled") {
      S.refillDone = {};
      for (const r of refills.value.results) {
        const d = dateOf(r["完了日"]) || dateOf(r["date:実行日:start"]) || (r["最終更新日時"] ? jst(Date.parse(r["最終更新日時"])) : null);
        for (const id of (list(r["補充対象"]) || []).map(idOf)) if (d && !(S.refillDone[id] >= d)) S.refillDone[id] = d;
      }
    }
    if (apps.status === "fulfilled") S.apps = apps.value.results.map((r) => ({ url: r.url, id: idOf(r.url), name: text(r["名前"]) || "（無題）", state: text(r["状態"]) })).sort((a, b) => a.name.localeCompare(b.name, "ja"));
    if (stock.status === "fulfilled") S.stock = stock.value.results.map(toStock); else S.extraErr.stock = errText(stock.reason);
    S.loadedAt = Date.now();
    saveSnap();
  }

