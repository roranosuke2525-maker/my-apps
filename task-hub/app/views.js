  // ================= タスクを動かす =================
  const dateProps = (d) => (d ? { "date:実行日:start": d, "date:実行日:is_datetime": 0 } : { "date:実行日:start": null });
  const MOVES = {
    done: { label: "済み", props: () => ({ "ステータス": ST.done }) },
    next: { label: "次にやる", props: () => ({ "ステータス": ST.next, ...dateProps(null) }) },
    today: { label: "今日やる", props: (t) => ({ "ステータス": t.status === ST.doing ? ST.doing : ST.next, ...dateProps(TODAY()) }) },
    tomorrow: { label: "明日", props: (t) => ({ "ステータス": t.status === ST.doing ? ST.doing : ST.next, ...dateProps(addDays(TODAY(), 1)) }) },
    wait: { label: "待ち", props: () => ({ "ステータス": ST.wait, ...dateProps(null) }) },
    some: { label: "いつか", props: () => ({ "ステータス": ST.some, ...dateProps(null) }) },
    ref: { label: "資料", props: () => ({ "ステータス": ST.ref }) },
    ai: { label: "AIに調べて（🔍）", props: () => ({ "ステータス": ST.ai, "AIアクション": "🔍" }) },
    deep: { label: "AIと深掘り（💬）", props: () => ({ "ステータス": ST.ai, "AIアクション": "💬" }) },
    muse: { label: "Museに頼む（🤖）", props: () => ({ "ステータス": ST.ai, "AIアクション": "🤖 Museへ" }) },
    thorough: { label: "AIに徹底調査（🔬）", props: () => ({ "ステータス": ST.ai, "AIアクション": "🔬" }) },
  };
  const FIELD = { "🚀 実装GO": "go", "買い物の区分": "kind", "価格": "price", "📖 すぐ読む": "read", "👀 確認した": "seen", "ステータス": "status", "AIアクション": "ai", "date:実行日:start": "date", NEXT: "next", "枠": "waku", "重さ": "weight", "分類タグ": "tag", "名前": "name", "⭐ 重点": "focus", "date:🎯 ハイライト:start": "hl" };
  function propsBefore(t, props) {
    const out = {};
    for (const k of Object.keys(props)) { if (k === "date:実行日:is_datetime") continue; const f = FIELD[k]; if (f) out[k] = t[f] ?? null; }
    if ("date:実行日:start" in out && out["date:実行日:start"]) out["date:実行日:is_datetime"] = 0;
    return out;
  }
  function applyLocal(t, props) {
    for (const [k, v] of Object.entries(props)) { const f = FIELD[k]; if (f) t[f] = v === "" ? null : v; }
    t.edited = new Date().toISOString();
    // 済み・資料は別の置き場へ
    const drop = (L) => { for (let i = L.length - 1; i >= 0; i--) if (L[i] === t || L[i].id === t.id) L.splice(i, 1); };
    const want = t.status === ST.done ? "done" : t.status === ST.ref ? "ref" : "tasks";
    if (want !== "tasks") drop(S.tasks);
    if (want !== "done") drop(S.doneToday);
    if (want !== "ref") drop(S.refs);
    const has = (L) => L.some((x) => x === t || x.id === t.id);
    if (want === "tasks" && !has(S.tasks)) S.tasks.push(t);
    if (want === "done" && !has(S.doneToday)) S.doneToday.unshift(t);
    if (want === "ref" && !has(S.refs)) S.refs.unshift(t);
    if (S.doneList) { if (want !== "done") drop(S.doneList); else if (!has(S.doneList)) S.doneList.unshift(t); }
  }
  // プロパティを書き換える（先に画面を変え、失敗したら戻す）。undo を付けると「取り消す」が出る
  async function setProps(t, props, msg, { undo = true, quiet = false } = {}) {
    const before = propsBefore(t, props);
    applyLocal(t, props); refresh();
    if (!quiet) toast(msg + (S.mode === "demo" ? "（見本）" : ""), undo ? () => setProps(t, before, "元に戻したよ", { undo: false }) : null);
    if (S.mode === "demo") return true;
    setSync("busy");
    try { await call("update", { page_id: t.id, command: "update_properties", properties: props, allow_async: false }, { read: false }); saveSnap(); setSync("ok"); return true; }
    catch (err) { applyLocal(t, before); refresh(); setSync("err"); toast(`ごめん、変えられなかった：${errText(err)}`); return false; }
  }
  // タスクを消す（Notion のゴミ箱へ。「取り消す」で戻せる）。画面からは先に消し、失敗したら戻す
  function dropLocal(t) { for (const L of [S.tasks, S.doneToday, S.refs, S.readList, S.fresh, S.doneList || []]) { const i = L.indexOf(t); if (i >= 0) L.splice(i, 1); } known.delete(t.id); }
  function putBack(t) { known.set(t.id, t); applyLocal(t, {}); if (isRead?.(t) && !S.readList.includes(t)) S.readList.unshift(t); if (t.by && !S.fresh.includes(t)) S.fresh.unshift(t); }
  async function deleteTask(t) {
    if (PG?.task === t) await closePage(); else closeModal();
    dropLocal(t); refresh();
    const undo = async () => { putBack(t); refresh(); if (S.mode === "demo") return; setSync("busy"); try { await call("restore", { page_ids: [t.id] }, { read: false }); saveSnap(); setSync("ok"); toast("戻しました"); } catch (err) { setSync("err"); toast(`戻せませんでした：${errText(err)}`); } };
    toast(`「${short(t.name)}」を削除しました${S.mode === "demo" ? "（見本）" : ""}`, undo);
    if (S.mode === "demo") return true;
    setSync("busy");
    try { await call("del", { page_ids: [t.id] }, { read: false }); saveSnap(); setSync("ok"); return true; }
    catch (err) { putBack(t); refresh(); setSync("err"); toast(`削除できませんでした：${errText(err)}`); return false; }
  }
  // 動かしたときのひとこと（友だちの口調で）
  const CHEERS = ["やったね！", "ナイス！", "いいね、その調子！", "おつかれさま！", "ひとつ前進！", "さすが！"];
  function moveSay(t, key) {
    const n = short(t.name);
    if (key === "done") {
      if (t.hl === TODAY()) return `🎯 今日のハイライト「${n}」できた！今日はもう花丸だよ 🎉`;
      const c = S.doneToday.filter((x) => x !== t).length + 1;
      return `「${n}」できた！${CHEERS[(c - 1) % CHEERS.length]}${c >= 2 ? `今日${c}つ目` : ""}`;
    }
    if (key === "tomorrow") return `「${n}」は明日にしよう。無理しなくて大丈夫`;
    if (key === "today") return `「${n}」を今日やるに入れたよ`;
    if (key === "some") return `「${n}」はいつかへ。今はそれでOK`;
    if (key === "next") return `「${n}」を次にやるに戻したよ`;
    if (key === "wait") return `「${n}」は待ちにしたよ。返事が来たら動こう`;
    if (key === "ref") return `「${n}」は資料にしまったよ`;
    if (["ai", "deep", "thorough"].includes(key)) return `「${n}」はAIにおまかせ（${MOVES[key].label}）。答えが来たら知らせるね`;
    return `「${n}」→ ${MOVES[key].label}`;
  }
  const move = (t, key, extra = "") => setProps(t, MOVES[key].props(t), moveSay(t, key) + extra);
  const short = (s, n = 14) => (s.length > n ? `${s.slice(0, n)}…` : s);
  function setSync(st) { const el = $("#sync"); el.className = `sync ${st === "ok" ? "" : st}`; $("#synct").textContent = st === "busy" ? "書き込み中" : st === "err" ? "エラー" : S.mode === "demo" ? "見本" : S.loadedAt ? `${jstTime(S.loadedAt)} 更新` : ""; }
  // 平日 7:52〜17:52 毎時（土日・祝日は動かない。祝日は振替休日・国民の休日を含む 2026〜2027年）
  const HOLIDAYS = new Set(["2026-01-01", "2026-01-12", "2026-02-11", "2026-02-23", "2026-03-20", "2026-04-29", "2026-05-03", "2026-05-04", "2026-05-05", "2026-05-06", "2026-07-20", "2026-08-11", "2026-09-21", "2026-09-22", "2026-09-23", "2026-10-12", "2026-11-03", "2026-11-23",
    "2027-01-01", "2027-01-11", "2027-02-11", "2027-02-23", "2027-03-21", "2027-03-22", "2027-04-29", "2027-05-03", "2027-05-04", "2027-05-05", "2027-07-19", "2027-08-11", "2027-09-20", "2027-09-23", "2027-10-11", "2027-11-03", "2027-11-23"]);
  const workday = (d) => dow(d) >= 1 && dow(d) <= 5 && !HOLIDAYS.has(d);
  function nextRun() {
    const n = new Date(Date.now() + 9 * 3600e3); const h = n.getUTCHours(); const m = n.getUTCMinutes();
    if (workday(TODAY()) && (h < 17 || (h === 17 && m < 52))) { const hh = h < 7 || (h === 7 && m < 52) ? 7 : m < 52 ? h : h + 1; return `今日 ${hh}:52`; }
    let d = TODAY(); do { d = addDays(d, 1); } while (!workday(d));
    return `${md(d)}（${WD[dow(d)]}）7:52`;
  }
  // 今すぐ実行：AIリサーチ定時処理を待たずに1回動かす。Cloudflare版は Worker（/api/run）が定期実行の API トリガーを叩く。
  // アーティファクト版は claude.ai の定期実行の一覧（「Run now」がある）を開く。誤タップよけに2回押しで動く
  async function runNow(el) {
    if (S.mode === "demo") { toast("見本では動きません"); return; }
    if (VIA !== "api") { window.open("https://claude.ai/code/routines", "_blank", "noopener"); return; }
    if (!el.dataset.armed) { el.dataset.armed = "1"; el.textContent = "もう一度押すと実行"; setTimeout(() => { if (el.isConnected && el.dataset.armed) { delete el.dataset.armed; el.textContent = "▶ 今すぐ実行"; } }, 3000); return; }
    delete el.dataset.armed; el.disabled = true; el.textContent = "起動中…";
    try {
      const r = await fetch("/api/run", { method: "POST", headers: { Authorization: `Bearer ${store.get("key") || ""}` } });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(data.error || `HTTP ${r.status}`);
      toast("AIリサーチ定時処理を起動しました（数分で反映。終わったら「↻」）");
      el.textContent = "起動しました";
    } catch (err) {
      toast(String(err.message || "起動できませんでした").slice(0, 120));
      el.disabled = false; el.textContent = "▶ 今すぐ実行";
    }
  }

  // ================= 頁送り・スワイプ =================
  function pageOf(key, items, per) {
    const pages = Math.max(1, Math.ceil(items.length / per));
    const p = Math.max(0, Math.min(S.page[key] || 0, pages - 1)); S.page[key] = p;
    return { slice: items.slice(p * per, p * per + per), p, pages };
  }
  // 枠の高さから1頁の件数を決め、下に頁送りを付ける
  function paged(box, key, items, unit, draw) {
    const per = Math.max(1, Math.floor((box.clientHeight + 1) / unit));
    const { slice, p, pages } = pageOf(key, items, per);
    box.innerHTML = slice.map(draw).join("");
    box.dataset.swipe = key; box.dataset.pages = pages;
    if (S.slide?.key === key) box.classList.add(S.slide.dir > 0 ? "in-l" : "in-r");
    box.insertAdjacentHTML("afterend", `<div class="pager">${pages > 1 ? `<button type="button" data-pg="${key}:-1" ${p ? "" : "disabled"} aria-label="前へ">◀</button><span>${p + 1} / ${pages}　左右にスワイプ</span><button type="button" data-pg="${key}:1" ${p < pages - 1 ? "" : "disabled"} aria-label="次へ">▶</button>` : `<span>${items.length}件</span>`}</div>`);
  }
  const swipe = (() => {
    let g = null, suppress = false;
    addEventListener("pointerdown", (e) => { const el = e.target.closest("[data-swipe]"); if (!el || e.button > 0 || e.target.closest("input, textarea, [contenteditable]")) return; g = { key: el.dataset.swipe, pages: +el.dataset.pages || 1, x: e.clientX, y: e.clientY, id: e.pointerId }; });
    addEventListener("pointerup", (e) => {
      if (!g || e.pointerId !== g.id) return; const G = g; g = null;
      const dx = e.clientX - G.x, dy = e.clientY - G.y; if (Math.abs(dx) < 50 || Math.abs(dx) < Math.abs(dy) * 1.3) return;
      suppress = true; setTimeout(() => { suppress = false; }, 250);
      const dir = dx < 0 ? 1 : -1; const p = (S.page[G.key] || 0) + dir; if (p < 0 || p >= G.pages) return;
      S.page[G.key] = p; S.slide = { key: G.key, dir }; render();
    });
    return { get suppress() { return suppress; } };
  })();

  // ================= 一覧の行 =================
  const TODAY_TXT = () => { const d = TODAY(); return `${+d.slice(5, 7)}月${+d.slice(8)}日（${WD[dow(d)]}）`; };
  // 最終更新：今日なら時刻、昨日、それ以外は月/日
  function updTx(t, long = false) {
    if (!t.edited) return "";
    const ms = Date.parse(t.edited); const d = jst(ms); const n = diffDays(d, TODAY());
    const s = n <= 0 ? jstTime(ms) : n === 1 ? "昨日" : md(d);
    return long ? `${md(d)}（${WD[dow(d)]}）${jstTime(ms)}${n > 1 ? `・${n}日前` : n === 1 ? "・昨日" : "・今日"}` : `${s} 更新`;
  }
  function metaOf(t) {
    const d = TODAY();
    if (t.date) return t.date < d && t.status !== ST.done ? { tx: `遅れ ${diffDays(t.date, d)}日`, late: true } : { tx: t.date === d ? "今日" : `${md(t.date)}（${WD[dow(t.date)]}）` };
    return { tx: `${ageOf(t)}日` };
  }
  function rowHtml(t, i, { check = true, meta = "" } = {}) {
    const st = stageOf(t); const m = metaOf(t);
    // 今日の一覧では「今日」の代わりに重さ（S/M/L/XL）を出す
    if (meta === "weight") m.tx = t.weight || "";
    const nmPre = (t.status === ST.doing ? `<i class="doing" aria-label="作業中">▶</i>` : "") + (t.go === "__YES__" ? `<i class="gob" title="実装GO">🚀</i>` : "");
    const sub = t.ai && t.status === ST.ai ? `<span class="ai-mark">${t.ai}</span> ${esc(AI_LABEL[t.ai] || "")}` : esc(t.next || t.tag || "");
    return `<div class="rw"><span class="sw l" aria-hidden="true">✓ 済み</span><span class="sw r" aria-hidden="true">明日 →</span><div class="row" data-id="${t.id}" style="--c:${STAGES[st]?.c || "var(--mute)"}">${check ? `<button type="button" class="check${t.status === ST.done ? " on" : ""}" data-done="${t.id}" aria-label="済みにする">✓</button>` : leadHtml(t)}
      <button type="button" class="main" data-open="${t.id}"><span class="nm">${nmPre}${esc(t.name)}</span><span class="sub">${sub}</span></button>${t.link ? `<a class="lnk" href="${esc(t.link)}" target="_blank" rel="noopener" aria-label="URLを開く">🔗</a>` : ""}<button type="button" class="meta qbtn${m.late ? " late" : ""}" data-quick="${t.id}" aria-label="日付・状態を変える"><span>${esc(m.tx)}<i aria-hidden="true">▾</i></span>${t.edited ? `<small class="upd">${esc(updTx(t))}</small>` : ""}</button></div></div>`;
  }
  function stageItems(k) {
    const items = inStage(k).slice(); const d = TODAY();
    if (k === "today") return items.sort((a, b) => (b.status === ST.doing) - (a.status === ST.doing) || (b.date < d) - (a.date < d) || WAKU.indexOf(a.waku) - WAKU.indexOf(b.waku));
    if (k === "plan") return items.sort((a, b) => a.date.localeCompare(b.date));
    if (k === "next" || k === "wait") return items.sort((a, b) => (a.edited || "").localeCompare(b.edited || ""));
    if (k === "ai") return items.sort((a, b) => (AI_TURN[b.ai] === "me") - (AI_TURN[a.ai] === "me") || (b.edited || "").localeCompare(a.edited || ""));
    return items.sort((a, b) => (b.edited || "").localeCompare(a.edited || ""));
  }
  // ================= AI =================
  function conclusionOf(raw) {
    const L = raw.split("\n");
    let h = L.findIndex((l) => /^##\s.*(調査結果|徹底調査結果).*最新/.test(l)); if (h < 0) h = L.findIndex((l) => /^##\s.*(調査結果|徹底調査結果)/.test(l));
    if (h < 0) return "";
    for (let i = h + 1; i < L.length && !/^##\s/.test(L[i]); i++) {
      if (/^<callout/.test(L[i].trim())) { const out = []; for (let j = i + 1; j < L.length && !/^<\/callout>/.test(L[j].trim()); j++) if (L[j].trim()) out.push(L[j]); return text(out.join(" ")).slice(0, 160); }
      if (L[i].trim() && !/^#{3,4}\s/.test(L[i]) && !/^</.test(L[i].trim())) return text(L[i]).slice(0, 160);
    }
    return "";
  }
  // 💬 の最新の質問票を読む（質問・選択肢・コメント欄・明確度・決めることリスト）
  function qaParse(raw) {
    const L = raw.split("\n");
    let h = -1;
    L.forEach((l, i) => { if (/^##\s/.test(l) && /💬/.test(l)) { if (/最新/.test(l)) h = i; else if (h < 0 || !/最新/.test(L[h])) h = i; } });
    if (h < 0) return null;
    let end = h + 1; while (end < L.length && !/^##\s/.test(L[end]) && !/^###\s*🗂/.test(L[end])) end++;
    const sec = L.slice(h, end);
    const qa = { h, end, sec, qs: [], decide: [], clarity: null };
    const cl = sec.join("\n").match(/明確度\s*([0-9]+)\s*\/\s*([0-9]+)/); if (cl) qa.clarity = [+cl[1], +cl[2]];
    let mode = null; let cur = null;
    sec.forEach((l, i) => {
      if (/^#{3,4}\s.*決めること/.test(l)) { mode = "decide"; return; }
      const qm = l.match(/^(?:#{3,4}\s*)?(?:\*\*|<b>)?\s*(?:❓\s*)?(Q\s*\d+[\s\S]*)$/);
      if (qm && !/^\s*[-*+]\s/.test(l)) { mode = "q"; cur = { title: text(qm[1].replace(/(\*\*|<\/?b>)/g, "")), opts: [], comment: null, line: i }; qa.qs.push(cur); return; }
      if (/^#{3,4}\s/.test(l)) { mode = null; return; }
      const om = l.match(/^(\s*)[-*]\s+\[( |x|X)\]\s+(.*)$/);
      if (om && mode === "decide") { qa.decide.push({ text: text(om[3]), checked: om[2] !== " " }); return; }
      if (om && mode === "q" && cur) { cur.opts.push({ i, text: text(om[3]), checked: om[2] !== " ", was: om[2] !== " " }); return; }
      const cm = l.match(/^(\s*(?:[-*]\s+)?(?:<b>|\*\*)?\s*(?:💬\s*コメント|回答)\s*(?:<\/b>|\*\*)?\s*[:：]\s*)(.*)$/);
      if (cm && mode === "q" && cur) { cur.comment = { i, prefix: cm[1], value: text(cm[2]), was: cm[2] }; }
    });
    return qa.qs.length || qa.decide.length ? qa : null;
  }
  function qaWrite(qa) {
    const out = qa.sec.slice(); const inserts = [];
    for (const q of qa.qs) {
      for (const o of q.opts) out[o.i] = out[o.i].replace(/\[( |x|X)\]/, o.checked ? "[x]" : "[ ]");
      if (q.comment) { if (q.newComment != null) out[q.comment.i] = q.comment.prefix + q.newComment.replace(/\n/g, " "); }
      else if (q.newComment) { const last = q.opts.length ? q.opts.at(-1).i : q.line; inserts.push([last + 1, ["", `💬 コメント：${q.newComment.replace(/\n/g, " ")}`]]); }
    }
    inserts.sort((a, b) => b[0] - a[0]).forEach(([at, ls]) => out.splice(at, 0, ...ls));
    return out.join("\n");
  }
  function summaryOf(t) { const b = S.bodies[t.id]; return b && b.edited === t.edited ? b : null; }
  let prefetching = false;
  async function prefetchBodies() {
    if (prefetching || S.mode === "loading" || S.mode === "error") return; prefetching = true;
    const todo = myTurn().filter((t) => !summaryOf(t)).slice(0, 15);
    const worker = async () => {
      for (let t; (t = todo.shift());) {
        try { const raw = await fetchBody(t.id); S.bodies[t.id] = summarize(t, raw); store.set("sums", S.bodies); if ((S.tab === "ai" && S.aiSeg === "me") || (S.tab === "triage" && S.pileKey === "judge")) render(); } catch { /* 次回 */ }
      }
    };
    await Promise.all([worker(), worker(), worker()]); prefetching = false;
  }
  function summarize(t, raw) {
    const qa = qaParse(raw);
    return { edited: t.edited, conc: conclusionOf(raw), qn: qa?.qs.length || 0, q1: qa?.qs[0]?.title || "", clarity: qa?.clarity || null, fix: text((raw.match(/最新[：:]\s*([^\n]+)/) || [])[1] || "") };
  }
  async function fetchBody(id) {
    if (S.mode === "demo") return DEMO_BODIES[id] ?? DEMO_BODY;
    const res = await call("fetch", { id }, { read: true });
    const tx = String(res.text || ""); const a = tx.indexOf("<content>"), b = tx.lastIndexOf("</content>");
    return a >= 0 && b > a ? tx.slice(a + 9, b).replace(/^\n/, "").replace(/\n$/, "") : "";
  }
  function renderAi(view) {
    const me = myTurn().sort((a, b) => (a.ai === "💭" ? 0 : 1) - (b.ai === "💭" ? 0 : 1) || (b.edited || "").localeCompare(a.edited || ""));
    const ai = aiTurn().sort((a, b) => AIA.indexOf(a.ai) - AIA.indexOf(b.ai) || (a.edited || "").localeCompare(b.edited || ""));
    const c = (arr, m) => arr.filter((t) => t.ai === m).length;
    view.insertAdjacentHTML("beforeend", `<div class="aihead"><button type="button" class="card mine" data-aiseg="me"><div class="k">あなたの番</div><div class="n">${me.length}</div><div class="s">💭 回答 ${c(me, "💭")}・🔍✅ 判定 ${c(me, "🔍✅")}</div></button><button type="button" class="card" data-aiseg="ai"><div class="k">AIの番</div><div class="n">${ai.length}</div><div class="s">🔍 ${c(ai, "🔍")}・🔬 ${c(ai, "🔬")}・💬 ${c(ai, "💬")}</div></button><div class="card"><div class="k">次の定時処理</div><div class="n" style="font-size:16px;padding:4px 0 2px">${nextRun()}</div><div class="s">平日 7:52〜17:52 毎時・祝日休み</div><button type="button" class="btn runnow" data-runnow="1">▶ 今すぐ実行</button></div></div>
      <div class="seg">${[["me", "あなたの番", me.length], ["ai", "AIの番", ai.length], ["req", "依頼する", ""]].map(([k, n, x]) => `<button type="button" data-aiseg="${k}" aria-pressed="${S.aiSeg === k}">${n}<span class="n">${x}</span></button>`).join("")}</div>
      <div class="card panel"><div class="list" id="ailist"></div></div>`);
    const box = $("#ailist");
    if (S.aiSeg === "req") { box.outerHTML = requestForm(); return; }
    const jn = judgeItems().length; const jo = judgeOld().length;
    if (S.aiSeg === "me" && jn) box.insertAdjacentHTML("beforebegin", `<button type="button" class="pickbar jgbar" data-judge="1"><span class="ic">🔍✅</span><span class="tx"><b>古い順に10件だけ決める（${jn}件${jo ? `・30日以上 ${jo}` : ""}）</b></span><i>›</i></button>`);
    const items = S.aiSeg === "me" ? me : ai;
    if (!items.length) { box.innerHTML = `<div class="empty">${S.aiSeg === "me" ? "あなたの番はありません。\nAIの返事を待っています" : "AIに預けているものはありません。\n「依頼する」から頼めます"}</div>`; return; }
    paged(box, `ai:${S.aiSeg}`, items, 88, (t) => {
      const sm = summaryOf(t);
      const what = t.ai === "💭" ? `<span class="what ans">💭 回答する</span>` : t.ai === "🔍✅" ? `<span class="what">🔍✅ 判定する</span>` : t.ai === "🛠✅" ? `<span class="what">🛠✅ 確認する</span>` : t.ai === "🛠💭" ? `<span class="what ans">🛠💭 答える</span>` : `<span class="what">${t.ai} ${AI_LABEL[t.ai]}</span>`;
      const pv = t.ai === "💭" ? (sm ? `${sm.clarity ? `<span class="clar">明確度 ${sm.clarity[0]}/${sm.clarity[1]}<i style="--p:${Math.round((sm.clarity[0] / sm.clarity[1]) * 100)}%"></i></span>　` : ""}質問 ${sm.qn}問${sm.q1 ? `：<b>${esc(short(sm.q1, 40))}</b>` : ""}` : "質問票を読みこみ中…")
        : t.ai === "🔍✅" ? (sm ? (sm.conc ? `⭐ <b>${esc(sm.conc)}</b>` : "結論の要約が見つかりません（開いて確認）") : "結論を読みこみ中…")
        : t.ai === "🛠✅" || t.ai === "🛠💭" ? (sm ? (sm.fix ? `🛠 <b>${esc(sm.fix)}</b>` : "修正の記録を開いて確認") : "修正の記録を読みこみ中…")
        : `預けて ${ageOf(t)}日${t.ai === "🔬" ? "・1回の定時処理で1件ずつ" : t.ai === "🛠" ? "・毎時41分に直して反映" : ""}${t.next ? `　次の一歩：${esc(t.next)}` : ""}`;
      return `<button type="button" class="aicard" data-open="${t.id}" style="height:88px"><span class="t">${what}<b>${esc(t.name)}</b><span class="mute" style="font-size:11px">${ageOf(t)}日</span></span><span class="pv">${pv}</span></button>`;
    });
    if (S.aiSeg === "me") prefetchBodies();
  }
  let reqMode = "🔍";
  function requestForm() {
    return `<div class="form" style="flex:1;min-height:0;overflow:auto"><label for="rq-name">何を調べる・決める？</label><input id="rq-name" type="text" maxlength="200" placeholder="例）食洗機 ビルトイン 45cm 比較">
      <label for="rq-url">参考URL（なくてもよい）</label><input id="rq-url" type="url" placeholder="https://">
      <label for="rq-memo">メモ（条件・気になること）</label><textarea id="rq-memo" placeholder="例）予算10万円まで。深さ45cm"></textarea>
      <label>頼み方</label><div class="modes">${[["🔍", "🔍 調べて", "答え・情報がほしい"], ["🔬", "🔬 徹底調査", "市場を網羅（1回1件）"], ["💬", "💬 深掘り", "質問票で一緒に決める"]].map(([k, n, d]) => `<button type="button" data-reqmode="${k}" aria-pressed="${reqMode === k}"><b>${n}</b>${d}</button>`).join("")}</div>
      <div style="display:flex;gap:8px;margin-top:4px"><button type="button" class="btn pri" data-req="1" style="flex:1">AIに預ける</button><button type="button" class="btn" data-pickai="1">今あるタスクから</button></div>
      <p class="mute" style="font-size:11.5px;margin:0">ステータス「🤖 AI」で DB_タスク管理 に入ります。次の定時処理（${nextRun()}）で処理されます。</p></div>`;
  }

  // ================= 仕分け：カードを1枚ずつ、下の行き先に振る =================
  // 行き先は6つ。押すか、カードを行き先まで引っぱって離す
  const PILES = {
    inbox: { name: "収集", c: "var(--s-inbox)", items: () => inStage("inbox").sort((a, b) => (a.created || a.edited || "").localeCompare(b.created || b.edited || "")), dests: ["today", "next", "ai", "ref", "some", "wait"] },
    judge: { name: "判定待ち", c: "var(--s-ai)", items: () => S.tasks.filter((t) => t.status === ST.ai && t.ai === "🔍✅").sort((a, b) => (a.edited || "").localeCompare(b.edited || "")), dests: ["today", "next", "again", "ref", "some", "wait"] },
    next: { name: "次にやる", c: "var(--s-next)", items: () => stageItems("next"), dests: ["today", "done", "ai", "ref", "some", "wait"] },
    wait: { name: "待ち", c: "var(--s-wait)", items: () => stageItems("wait"), dests: ["today", "next", "done", "ref", "some", "ai"] },
    some: { name: "いつか", c: "var(--s-some)", items: () => inStage("some").sort((a, b) => (a.edited || "").localeCompare(b.edited || "")), dests: ["today", "next", "ai", "ref", "wait", "skip"] },
  };
  const DEST = {
    today: { label: "今日やる", ic: "☀️", c: "var(--s-today)" }, next: { label: "次にやる", ic: "⏭", c: "var(--s-next)" }, done: { label: "済み", ic: "✓", c: "var(--s-done)" },
    ai: { label: "AIに調べて", ic: "🔍", c: "var(--s-ai)" }, again: { label: "もう一度調べて", ic: "🔁", c: "var(--s-ai)", mv: "ai" }, ref: { label: "資料", ic: "📚", c: "var(--s-ref)" },
    some: { label: "いつか", ic: "🕰", c: "var(--s-some)" }, wait: { label: "待ち", ic: "⏳", c: "var(--s-wait)" }, skip: { label: "まだ置く", ic: "⏸", c: "var(--mute)" },
  };
  const skipped = new Set();
  function renderTriage(view) {
    const P = PILES[S.pileKey];
    const items = P.items().sort((a, b) => skipped.has(a.id) - skipped.has(b.id)); const t = items[0];
    view.insertAdjacentHTML("beforeend", `<div class="chips">${Object.entries(PILES).map(([k, p]) => `<button type="button" class="chip" data-pile="${k}" aria-pressed="${S.pileKey === k}">${p.name}<span class="n">${p.items().length}</span></button>`).join("")}</div>
      <div class="tri">${t ? `<div class="tricard" id="orb" data-card="${t.id}"><span class="otag">${esc([t.tag, t.ai && t.status === ST.ai ? t.ai : "", t.weight].filter(Boolean).join("・")) || "分類なし"}</span><b class="onm">${esc(t.name)}</b><span class="onx">${t.next ? `→ ${esc(short(t.next, 60))}` : S.pileKey === "judge" ? (summaryOf(t)?.conc ? esc(short(summaryOf(t).conc, 90)) : "結論を読みこみ中…") : ""}</span><span class="ometa">${t.date ? esc(metaOf(t).tx) : `${ageOf(t)}日前から`}</span></div>
        <div class="dests" role="group" aria-label="行き先">${P.dests.map((k) => `<button type="button" class="dest" data-rdest="${k}" style="--c:${DEST[k].c}"><i></i><span>${esc(DEST[k].label)}</span></button>`).join("")}</div>
        <div class="rfoot"><span class="rleft">のこり <b>${items.length}</b> 件</span><button type="button" class="btn" data-sub="open">開いて見る</button><button type="button" class="btn" data-sub="skip">あとで</button></div>` : `<div class="empty">「${P.name}」は空です${S.pileKey === "inbox" ? "\nぜんぶ仕分けできています" : ""}</div>`}</div>`);
    const orb = $("#orb"); if (orb) dragOrb(orb);
    if (S.pileKey === "judge") prefetchBodies();
  }
  // 行き先へ送る（カードが行き先のボタンへ小さくなって入り、次の1件が出る）
  function sendTo(key) {
    const orb = $("#orb"); if (!orb || orb.dataset.sent) return; const t = known.get(orb.dataset.card); if (!t) return;
    orb.dataset.sent = "1";
    const btn = $(`.dest[data-rdest="${key}"]`); btn?.classList.add("hit"); buzz(12);
    if (btn && !reduce) {
      const m = new DOMMatrix(getComputedStyle(orb).transform); const a = orb.getBoundingClientRect(), b = btn.getBoundingClientRect();
      orb.style.transition = "transform .24s ease-in, opacity .24s"; orb.style.opacity = "0";
      orb.style.transform = `translate(${m.e + b.x + b.width / 2 - a.x - a.width / 2}px, ${m.f + b.y + b.height / 2 - a.y - a.height / 2}px) scale(.2)`;
    }
    setTimeout(() => { if (key === "skip") { skipped.add(t.id); render(); toast(`「${short(t.name)}」はまだ置いておくね`); } else move(t, DEST[key].mv || key); }, reduce ? 0 : 240);
  }
  // カードを行き先のボタンの上まで引っぱって離すと、そこへ。押すだけなら開く
  function dragOrb(orb) {
    let x0, y0, on = false, cur = null;
    const pick = (x, y) => [...document.querySelectorAll(".dest")].find((b) => { const r = b.getBoundingClientRect(); return x >= r.left - 4 && x <= r.right + 4 && y >= r.top - 4 && y <= r.bottom + 4; })?.dataset.rdest || null;
    const mark = (k) => { if (k === cur) return; cur = k; for (const b of document.querySelectorAll(".dest")) b.classList.toggle("near", b.dataset.rdest === k); if (k) buzz(6); };
    const back = () => { on = false; mark(null); orb.classList.remove("drag"); orb.style.transition = ""; orb.style.transform = ""; };
    orb.addEventListener("pointerdown", (e) => { if (e.button > 0 || orb.dataset.sent) return; x0 = e.clientX; y0 = e.clientY; on = true; orb.setPointerCapture(e.pointerId); orb.style.transition = "none"; const r = orb.getBoundingClientRect(); orb.style.transformOrigin = `${x0 - r.left}px ${y0 - r.top}px`; });
    orb.addEventListener("pointermove", (e) => { if (!on) return; const dx = e.clientX - x0, dy = e.clientY - y0; if (Math.hypot(dx, dy) > 6) orb.classList.add("drag"); orb.style.transform = `translate(${dx}px,${dy}px) scale(${Math.max(.45, 1 - Math.hypot(dx, dy) / 300)})`; mark(pick(e.clientX, e.clientY)); });
    orb.addEventListener("pointerup", (e) => { if (!on) return; const k = pick(e.clientX, e.clientY); const d = Math.hypot(e.clientX - x0, e.clientY - y0); if (k && d > 20) { on = false; mark(null); sendTo(k); return; } back(); if (d < 6) openTask(orb.dataset.card); });
    orb.addEventListener("pointercancel", back);
  }

  // ================= 記録（診断・運用ログ・目標とプロジェクト） =================
  function renderLog(view) {
    view.insertAdjacentHTML("beforeend", `<div class="seg">${[["diag", "診断"], ["fix", "🛠 改善"], ["log", "運用ログ"], ["goal", "目標・PJ"], ["guide", "使い方"]].map(([k, n]) => `<button type="button" data-logseg="${k}" aria-pressed="${S.logSeg === k}">${n}</button>`).join("")}</div>`);
    if (S.logSeg === "guide") return renderGuide(view);
    if (S.logSeg === "diag") return renderCheck(view);
    if (S.logSeg === "fix") return renderFix(view);
    if (S.logSeg === "log") return renderOpsLog(view);
    return renderGoals(view);
  }
  function renderOpsLog(view) {
    const evs = [...new Set(S.logs.map((l) => l.event).filter(Boolean))];
    const items = S.logs.filter((l) => !S.logEvent || l.event === S.logEvent);
    view.insertAdjacentHTML("beforeend", `<div class="chips"><button type="button" class="chip" data-ev="" aria-pressed="${!S.logEvent}">すべて<span class="n">${S.logs.length}</span></button>${evs.map((e) => `<button type="button" class="chip" data-ev="${esc(e)}" aria-pressed="${S.logEvent === e}">${esc(e)}<span class="n">${S.logs.filter((l) => l.event === e).length}</span></button>`).join("")}</div><div class="card panel"><div class="list" id="loglist"></div></div>`);
    const box = $("#loglist");
    if (!items.length) { box.innerHTML = `<div class="empty">${esc(S.extraErr.log || "運用ログはまだありません")}</div>`; return; }
    paged(box, `log:${S.logEvent}`, items, 52, (l) => { const t = l.at ? Date.parse(l.at) : 0; return `<button type="button" class="row" data-log="${l.id}"><span class="main"><span class="nm">${esc(l.name)}</span><span class="sub">${esc(l.body || "")}</span></span><span class="meta">${esc(l.event)}<br>${t ? `${jst(t) === TODAY() ? "今日" : md(jst(t))} ${jstTime(t)}` : ""}</span></button>`; });
  }
  function projStats(p) {
    const open = S.tasks.filter((t) => t.projects.includes(p.id));
    const done = Math.max(0, p.total - open.length);
    return { open, done, pct: p.total ? Math.round((done / p.total) * 100) : 0 };
  }
  function renderGoals(view) {
    const items = []; const live = S.goals.filter((g) => !/達成|完了|手放/.test(g.status)).sort((a, b) => (/挑戦中/.test(b.status) ? 1 : 0) - (/挑戦中/.test(a.status) ? 1 : 0));
    const used = new Set();
    for (const g of live) { items.push({ k: "g", g }); for (const pid of g.projects) { const pj = S.projects.find((x) => x.id === pid); if (pj && !pj.status.includes("完了")) { items.push({ k: "p", p: pj }); used.add(pj.id); } } }
    const rest = S.projects.filter((x) => !used.has(x.id) && !x.status.includes("完了"));
    if (rest.length) { items.push({ k: "h" }); rest.forEach((x) => items.push({ k: "p", p: x })); }
    view.insertAdjacentHTML("beforeend", `<div class="card panel"><div class="list" id="goallist"></div></div>`);
    const box = $("#goallist");
    if (!items.length) { box.innerHTML = `<div class="empty">${esc(S.extraErr.goal || "目標はまだありません")}</div>`; return; }
    paged(box, "goals", items, 52, (x) => x.k === "g" ? `<button type="button" class="row" data-goal="${x.g.id}"><span class="dot" style="--c:${/挑戦中/.test(x.g.status) ? "var(--s-today)" : "var(--mute)"}"></span><span class="main"><span class="nm" style="font-weight:700">${esc(x.g.name)}</span><span class="sub">${esc([x.g.status, x.g.area, x.g.due ? `期限 ${md(x.g.due)}` : ""].filter(Boolean).join("・"))}</span></span></button>`
      : x.k === "h" ? `<div class="row" style="height:52px;color:var(--mute);font-size:12px">目標につながっていないプロジェクト</div>`
      : (() => { const st = projStats(x.p); return `<button type="button" class="row" data-proj="${x.p.id}" style="padding-left:30px"><span class="main"><span class="nm">${esc(x.p.name)}</span><span class="sub">${esc(x.p.step ? `次の一歩：${x.p.step}` : x.p.status)}</span></span><span class="meta"><span class="num">${st.done}/${x.p.total}</span><div style="width:60px;height:5px;border-radius:3px;background:var(--sunk);margin-top:4px;overflow:hidden"><div style="height:100%;width:${st.pct}%;background:var(--s-next)"></div></div></span></button>`; })());
  }

  // ================= DB（すべてのデータベース） =================
  function initDbs() {
    const names = store.get("dbnames") || {};
    S.dbs = SECTIONS.flatMap(([sec, items]) => items.map(([id, name]) => ({ id, name: name || names[id] || "", sec })));
  }
  const dbIdle = () => S.tab === "db" && !S.dbOpen && $("#page").hidden;
  async function refreshDbList() {
    try {
      const res = await call("fetch", { id: DB_PAGE });
      const body = String(res.text || ""); const out = []; let sec = "その他";
      const re = /<h2[^>]*>\s*([^<]+?)\s*<\/h2>|^##\s+(.+)$|<database url="[^"]+"(?: data-source-url="collection:\/\/([0-9a-f-]+)")?[^>]*>([\s\S]*?)<\/database>/gm;
      for (const m of body.matchAll(re)) {
        if (m[1] || m[2]) { sec = (m[1] || m[2]).trim(); continue; }
        if (!m[3]) continue;
        const prev = S.dbs.find((d) => d.id === m[3]); out.push({ id: m[3], name: text(m[4]) || prev?.name || "", sec });
      }
      if (out.length >= 5) S.dbs = out;
    } catch { /* 控えの一覧のまま */ }
    if (dbIdle()) render();
    fillDbNames();
  }
  async function fillDbNames() {
    const names = store.get("dbnames") || {}; const todo = S.dbs.filter((d) => !d.name); let timer;
    const later = () => { clearTimeout(timer); timer = setTimeout(() => { if (dbIdle()) render(); }, 300); };
    const worker = async () => {
      for (let d; (d = todo.shift());) {
        try { const res = await call("fetch", { id: `collection://${d.id}` }); const m = String(res.text || "").match(/The title of this Data Source is:\s*(.+)/); d.name = (m ? m[1] : res.title || "").trim() || "（名前なし）"; names[d.id] = d.name; store.set("dbnames", names); }
        catch { d.name = d.name || "（読めないDB）"; }
        later();
      }
    };
    await Promise.all([worker(), worker(), worker()]);
  }
  function renderDbHome(view) {
    if (S.dbOpen) return renderDb(view);
    const secs = [...new Set(S.dbs.map((d) => d.sec))];
    if (!S.dbSec || !secs.includes(S.dbSec)) S.dbSec = secs[0];
    view.insertAdjacentHTML("beforeend", `<div class="chips">${secs.map((s) => `<button type="button" class="chip" data-dbsec="${esc(s)}" aria-pressed="${s === S.dbSec}">${esc(s)}<span class="n">${S.dbs.filter((d) => d.sec === s).length}</span></button>`).join("")}</div><div class="card panel"><div class="list" id="dbl"></div></div>`);
    paged($("#dbl"), `dbs:${S.dbSec}`, S.dbs.filter((d) => d.sec === S.dbSec), 52, (d) => `<button type="button" class="row" data-db="${d.id}"><span class="dot" style="--c:var(--accent)"></span><span class="main"><span class="nm">${esc(d.name || "…")}</span><span class="sub">${esc(S.dbSec)}</span></span><span class="meta">›</span></button>`);
  }
  async function openDb(id) {
    const d = S.dbs.find((x) => x.id === id); if (!d) return;
    Object.assign(S, { dbOpen: d, dbRows: [], dbSchema: null, dbErr: null, dbQuery: "", dbLoading: true }); S.page.db = 0; render();
    if (S.mode === "demo") { Object.assign(S, { dbLoading: false, dbSchema: DEMO_SCHEMA, dbRows: DEMO_ROWS }); render(); return; }
    try {
      const res = await call("fetch", { id: `collection://${id}` }); const t = String(res.text || "");
      const m = t.match(/The title of this Data Source is:\s*(.+)/); if (m && !d.name) d.name = m[1].trim();
      let schema = {}; try { schema = JSON.parse((t.match(/<data-source-state>\s*([\s\S]*?)\s*<\/data-source-state>/) || [])[1] || "{}").schema || {}; } catch { /* 型なし */ }
      S.dbSchema = schema;
      const edited = Object.values(schema).find((p) => p.type === "last_edited_time") || Object.values(schema).find((p) => p.type === "created_time");
      let r; try { r = await rows(id, { sort: edited ? [{ property: edited.name, direction: "descending" }] : undefined }); } catch { r = await rows(id); }
      S.dbRows = r.results; S.dbMore = r.more;
    } catch (err) { S.dbErr = errText(err); }
    S.dbLoading = false; if (S.dbOpen === d) render();
  }
  function dbColumns() {
    const all = Object.values(S.dbSchema || {}); const title = all.find((p) => p.type === "title")?.name || "名前";
    const shown = all.filter((p) => p.name !== title && !SECRET.test(p.name) && !["formula", "rollup", "button", "relation", "files", "people", "created_by", "last_edited_by"].includes(p.type));
    const group = all.find((p) => p.type === "status") || all.find((p) => p.type === "select");
    return { title, shown: shown.slice(0, 6), group };
  }
  function cell(r, p) {
    const k = p.type === "date" ? `date:${p.name}:start` : /^(url|id)$/i.test(p.name) ? `userDefined:${p.name}` : p.name;
    const v = r[k] ?? r[p.name];
    if (p.type === "checkbox") return v === "__YES__" ? "☑" : "☐";
    if (p.type === "date") return v ? md(String(v).slice(0, 10)) : "";
    if (p.type === "last_edited_time" || p.type === "created_time") return v ? md(jst(Date.parse(v))) : "";
    const l = list(v); if (l) return l.every((x) => /^https?:/.test(x)) ? (l.length ? `${l.length}件` : "") : l.join("・");
    return text(v);
  }
  function renderDb(view) {
    const d = S.dbOpen;
    view.insertAdjacentHTML("beforeend", `<div style="display:flex;align-items:center;gap:8px;flex:none"><button type="button" class="iconbtn" data-dbback="1" aria-label="DBの一覧へ">‹</button><b style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:16px">${esc(d.name || "データベース")}</b><div class="seg">${[["table", "表"], ["list", "リスト"], ["board", "ボード"]].map(([k, n]) => `<button type="button" data-dbview="${k}" aria-pressed="${S.dbView === k}">${n}</button>`).join("")}</div></div>
      <input id="dbq" type="search" placeholder="さがす" value="${esc(S.dbQuery)}" aria-label="さがす" style="flex:none;background:var(--card);border:0;border-radius:10px;padding:8px 12px;box-shadow:var(--shadow)">
      <div class="card panel" id="dbpanel"><div class="list" id="dbbox"></div></div>`);
    const box = $("#dbbox");
    if (S.dbLoading) { box.innerHTML = `<div class="empty">読みこみ中…</div>`; return; }
    if (S.dbErr) { box.innerHTML = `<div class="empty">${esc(S.dbErr)}</div>`; return; }
    const { title, shown, group } = dbColumns(); const q = S.dbQuery.trim().toLowerCase();
    const items = S.dbRows.filter((r) => !q || Object.values(r).some((v) => typeof v === "string" && !isRef(v) && text(v).toLowerCase().includes(q)));
    if (!items.length) { box.innerHTML = `<div class="empty">${q ? "見つかりません" : "行がありません"}</div>`; return; }
    if (S.dbView === "board" && group) {
      const m = new Map(); for (const r of items) { const g = cell(r, group) || "（なし）"; if (!m.has(g)) m.set(g, []); m.get(g).push(r); }
      box.outerHTML = `<div class="board">${[...m].map(([g, list]) => `<div class="col"><h4><span>${esc(g)}</span><span class="num mute">${list.length}</span></h4>${list.slice(0, 15).map((r) => `<button type="button" class="bcard" data-dbrow="${S.dbRows.indexOf(r)}">${esc(text(r[title]) || "（無題）")}<span class="sub">${esc(shown.filter((p) => p !== group).map((p) => cell(r, p)).filter(Boolean)[0] || "")}</span></button>`).join("")}</div>`).join("")}</div>`;
      return;
    }
    if (S.dbView === "table" || (S.dbView === "board" && !group)) {
      box.className = "tablewrap"; const per = Math.max(1, Math.floor((box.clientHeight - 32) / 33)); const { slice, p, pages } = pageOf("dbt", items, per);
      box.innerHTML = `<table class="grid"><thead><tr><th>${esc(title)}</th>${shown.map((p2) => `<th>${esc(p2.name)}</th>`).join("")}</tr></thead><tbody>${slice.map((r) => `<tr class="click" data-dbrow="${S.dbRows.indexOf(r)}"><td>${esc(short(text(r[title]) || "（無題）", 24))}</td>${shown.map((p2) => `<td>${esc(short(cell(r, p2), 18))}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
      box.dataset.swipe = "dbt"; box.dataset.pages = pages;
      box.insertAdjacentHTML("afterend", `<div class="pager">${pages > 1 ? `<button type="button" data-pg="dbt:-1" ${p ? "" : "disabled"}>◀</button><span>${p + 1} / ${pages}${S.dbMore ? "（新しい100件）" : ""}</span><button type="button" data-pg="dbt:1" ${p < pages - 1 ? "" : "disabled"}>▶</button>` : `<span>${items.length}件</span>`}</div>`);
      return;
    }
    paged(box, "db", items, 52, (r) => `<button type="button" class="row" data-dbrow="${S.dbRows.indexOf(r)}"><span class="main"><span class="nm">${esc(text(r[title]) || "（無題）")}</span><span class="sub">${esc(shown.map((p) => cell(r, p)).filter(Boolean).slice(0, 3).join("・"))}</span></span><span class="meta">›</span></button>`);
  }

