  // ================= 今日タブ：Notion の ME と同じ4つの見方（12/05〜） =================
  const buzz = (ms = 10) => { try { navigator.vibrate?.(ms); } catch { /* 無ければ何もしない */ } };
  // ⏭ 今日（枠＝やる場所ごと）／📅 これから（日付が先のもの）／🗺 ぜんぶ（ステータスごと）／🤖 AI作業（AIアクションごと）。
  // 今日は ME の「⏭ NEXT・今日」と同じ：実行日が今日まで、または日付なしで今日作ったもの。💡 AI提案 の枠は AI が入れた仮置きで、行き先（場所）を選ぶと採用。
  // カードのボタンも ME と同じ「翌日・AI・保留・完了」。Notion の仕組みは変えない（枠・ステータス・実行日を書くだけ）
  const MEV = [["today", "⏭", "今日", "today"], ["later", "📅", "これから", "plan"], ["all", "🗺", "ぜんぶ", "next"], ["ai", "🤖", "AI作業", "judge"]];
  const PLACE_IX = { "💻 社内PC": "next", "📱スマホ": "wait", "🖥 家PC": "some", "🏠 家・外": "done", "": "inbox" };
  // 枠の名前を絵文字と文字に分ける（「📱スマホ」のように間が無いものもある）
  const plIc = (p) => (p.match(/^\p{Extended_Pictographic}\uFE0F?/u) || [""])[0];
  const plTx = (p) => p.slice(plIc(p).length).trim();
  const isKid = (t) => !!(t.parent && t.parent.length);
  const jstNow = () => new Date(Date.now() + 9 * 3600e3);
  // いまいる場所のあたり：平日の 8〜18時は会社（💻 社内PC）、それ以外は決めない（ぜんぶ）
  function guessPlace() { const n = jstNow(); const wd = n.getUTCDay(); const h = n.getUTCHours(); return workday(TODAY()) && h >= 8 && h < 18 ? "💻 社内PC" : ""; }
  const meRank = (a, b) => (b.status === ST.doing) - (a.status === ST.doing) || (b.focus === "__YES__") - (a.focus === "__YES__") || (a.date || "9").localeCompare(b.date || "9");
  function meToday() {
    const d = TODAY();
    return S.tasks.filter((t) => !isKid(t) && (t.status === ST.next || t.status === ST.doing) && (t.date ? t.date <= d : !!t.created && jst(Date.parse(t.created)) === d)).sort(meRank);
  }
  const meLater = () => { const d = TODAY(); return S.tasks.filter((t) => !isKid(t) && (t.status === ST.next || t.status === ST.doing) && t.date && t.date > d).sort((a, b) => a.date.localeCompare(b.date)); };
  const ALL_ORDER = [ST.doing, ST.inbox, ST.next, ST.wait, ST.ai, ST.some];
  const meAll = () => S.tasks.filter((t) => !isKid(t) && ALL_ORDER.includes(t.status));
  const AI_ORDER = ["💭", "🔍✅", "🔍", "🔬", "💬", "🤖 Museへ", ""];
  const meAi = () => S.tasks.filter((t) => t.status === ST.ai && !isKid(t));
  const TURN_TX = { me: "あなたの番", ai: "AIの番", muse: "Museの番" };

  function renderToday(view) {
    if (S.mode === "error" && !S.tasks.length) { view.insertAdjacentHTML("beforeend", `<div class="card panel"><div class="empty errbox"><b>うまく読みこめなかった…</b><span>${esc(S.error || "")}</span><button type="button" class="btn pri" id="retry">もう一回ためす</button></div></div>`); return; }
    if (S.error && S.tasks.length) view.insertAdjacentHTML("beforeend", `<button type="button" class="stale" id="retry">⚠ 新しくできてないみたい（${S.loadedAt ? jstTime(S.loadedAt) : "前"}のデータを表示中）　↻ もう一回</button>`);
    if (!S.mev) S.mev = store.get("mev") || "today";
    const loading = S.mode === "loading" && !S.tasks.length;
    const late = meToday().filter((t) => t.date && t.date < TODAY()).length;
    const cnt = { today: meToday().length, later: meLater().length, all: meAll().length, ai: meAi().length };
    const inbox = S.tasks.filter((t) => t.status === ST.inbox && !isKid(t)).length;
    view.insertAdjacentHTML("beforeend", `<div class="boxes mev" role="tablist" aria-label="見方">${MEV.map(([k, ic, n, ix]) => `<button type="button" role="tab" class="bx${k === "today" && late ? " late" : ""}" data-mev="${k}" data-ix="${ix}" aria-selected="${S.mev === k}"><b>${loading ? "…" : cnt[k]}</b><span>${ic} ${n}</span></button>`).join("")}</div>
      ${inbox && S.mev === "today" ? `<button type="button" class="inboxbar" data-cact="triage:inbox"><span>📥 まだ決めていない <b>${inbox}</b>件</span><small>仕分けで分ける ›</small></button>` : ""}
      <div class="card panel"><div class="scroll swipey" id="melist"></div></div>`);
    const box = $("#melist");
    if (S.slide?.key === "mev") box.classList.add(S.slide.dir > 0 ? "in-l" : "in-r");
    box.innerHTML = loading ? `<div class="empty">読みこみ中…</div>` : ({ today: meTodayHtml, later: meLaterHtml, all: meAllHtml, ai: meAiHtml }[S.mev] || meTodayHtml)();
  }

  // ME のカード：名前・NEXT・AIの理由、下に 遅れ・分類 と「翌日・AI・保留」。○で完了。スワイプ（→完了・←翌日）と長押しもそのまま
  function meCard(t, { acts = true } = {}) {
    const d = TODAY(); const late = t.date && t.date < d;
    const kids = S.tasks.filter((x) => x.parent?.includes(t.id) && x.status !== ST.done).length;
    const pj = (t.projects || []).map((p) => S.projects.find((x) => x.id === p)?.name).filter(Boolean)[0];
    const info = [late ? `<span class="late">遅れ ${diffDays(t.date, d)}日</span>` : t.date && t.date > d ? `<span>${esc(metaOf(t).tx)}</span>` : "", t.tag ? `<span class="tg">${esc(t.tag)}</span>` : "", t.weight ? `<span class="tg">${esc(t.weight)}</span>` : "", pj ? `<span class="pj">📁 ${esc(short(pj, 12))}</span>` : "", kids ? `<span>🛒 ${kids}</span>` : ""].join("");
    return `<div class="rw"><span class="sw l" aria-hidden="true">✓ 完了</span><span class="sw r" aria-hidden="true">翌日 →</span><div class="row mecard${t.status === ST.doing ? " doing" : ""}" data-id="${t.id}" style="--c:${STAGES[stageOf(t)]?.c || "var(--mute)"}">
      <button type="button" class="check" data-done="${t.id}" aria-label="完了にする">✓</button>
      <div class="mc"><button type="button" class="main" data-open="${t.id}"><span class="nm">${t.go === "__YES__" ? `<i class="gob" title="実装GO">🚀</i>` : ""}${t.focus === "__YES__" ? "⭐ " : ""}${esc(t.name)}</span>${t.next ? `<span class="sub">→ ${esc(t.next)}</span>` : ""}${t.why ? `<span class="why">💡 ${esc(t.why)}</span>` : ""}</button>
      <div class="mact"><span class="mi">${info}</span>${acts ? `<button type="button" class="ma" data-mact="tomorrow:${t.id}">翌日</button><button type="button" class="ma" data-mact="ai:${t.id}">AI</button><button type="button" class="ma" data-mact="some:${t.id}">保留</button><button type="button" class="ma zs" data-split="${t.id}" aria-label="小さく分けてひとつずつ">🪶</button>` : ""}</div></div></div></div>`;
  }
  // AI が入れたカード：行き先（場所）を押すと採用。保留も選べる
  function aiCard(t) {
    return `<div class="rw"><div class="row mecard aiput" data-id="${t.id}" style="--c:var(--ix-today)"><div class="mc"><button type="button" class="main" data-open="${t.id}"><span class="nm">${esc(t.name)}</span>${t.why ? `<span class="why">💡 ${esc(t.why)}</span>` : ""}${t.next ? `<span class="sub">→ ${esc(t.next)}</span>` : ""}</button>
      <div class="adopt"><small>どこでやる？</small>${PLACES.map((p) => `<button type="button" class="ma pl" data-adopt="${t.id}|${p}" data-ix="${PLACE_IX[p]}">${plIc(p)}<i>${esc(plTx(p))}</i></button>`).join("")}<button type="button" class="ma" data-mact="some:${t.id}">保留</button></div></div></div></div>`;
  }

  // ⏭ 今日：いまいる場所を選ぶと、その場所でできるものだけが上に出る
  function meTodayHtml() {
    const all = meToday(); const aiPut = all.filter((t) => t.waku === AI_WAKU); const mine = all.filter((t) => t.waku !== AI_WAKU);
    const here = S.place ?? guessPlace();
    const by = new Map([...PLACES, ""].map((p) => [p, []]));
    for (const t of mine) by.get(PLACES.includes(t.waku) ? t.waku : "")?.push(t);
    let html = `<div class="placewrap"><small>いまどこ？　場所を選ぶと、そこでできることだけが上に出る</small><div class="placebar" role="group" aria-label="いまどこ？">${["", ...PLACES].map((p) => `<button type="button" class="pl" data-place="${p}" data-ix="${PLACE_IX[p]}" aria-pressed="${here === p}">${p ? plIc(p) : "🗂"}<i>${p ? esc(plTx(p)) : "ぜんぶ"}</i><b>${p ? by.get(p).length : mine.length}</b></button>`).join("")}</div></div>`;
    if (mine.length) html += `<button type="button" class="zentry" data-split=""><span>🪶 重いな…と思ったら「ひとつずつ」</span><small>1つ選んで小さく分け、目の前の一歩だけやる ›</small></button>`;
    if (aiPut.length) html += secHead("💡 AIが今日に入れた（場所を選ぶと採用）", aiPut.length, " aisec") + aiPut.map(aiCard).join("");
    const sec = (p, open = true) => { const ts = by.get(p); if (!ts.length) return ""; const name = p || "📍 場所なし"; return open ? `<div class="plsec" data-ix="${PLACE_IX[p]}">${secHead(name, ts.length, " pl")}${ts.map((t) => meCard(t)).join("")}</div>` : `<details class="plsec more" data-ix="${PLACE_IX[p]}"><summary>${esc(name)}<small>${ts.length}</small></summary>${ts.map((t) => meCard(t)).join("")}</details>`; };
    if (here) { html += sec(here); const rest = [...PLACES, ""].filter((p) => p !== here && by.get(p).length); if (rest.length) html += `<div class="sech other"><span>ほかの場所</span><small>${rest.reduce((n, p) => n + by.get(p).length, 0)}</small></div>` + rest.map((p) => sec(p, false)).join(""); }
    else html += [...PLACES, ""].map((p) => sec(p)).join("");
    const done = S.doneToday.length;
    if (!all.length) html += `<div class="alldone"><b>${done ? "今日のぶんはおしまい！おつかれさま" : "今日やることはまだないよ"}</b><span>${done ? "よゆうがあれば「📅 これから」から1つ足してもいいし、休んでもいい" : "「📅 これから」や「🗺 ぜんぶ」から「今日」を押して入れよう"}</span></div>`;
    else if (here && !by.get(here).length) html += `<div class="empty">${esc(here)}でできることは今日はないよ。ほかの場所を開くか、休もう</div>`;
    if (done) html += `<details class="donebox"${!all.length ? " open" : ""}><summary><span>今日の完了</span><small>${done}</small></summary>${S.doneToday.map((t, i) => rowHtml(t, i, { check: false })).join("")}</details>`;
    return html + `<div class="ghint mute">→ 右にスワイプで完了　← 左で翌日　長押しで日付・状態</div>`;
  }

  // 📅 これから：明日・1週間は日ごと、その先は月ごと。毎月くり返すもの（同じ名前）は次の1回だけ出して「くり返し×N」
  const repKey = (t) => norm(t.name).replace(/[（(【\[].*?[)）】\]]/g, "").replace(/[\s\p{Extended_Pictographic}️]/gu, "");
  function meLaterHtml() {
    const d = TODAY(); const w = addDays(d, 7); const list = meLater();
    if (!list.length) return `<div class="empty">日付が先の予定はないよ</div>`;
    const seen = new Map(); const firsts = [];
    for (const t of list) { const k = repKey(t); if (seen.has(k)) seen.get(k).push(t); else { seen.set(k, [t]); firsts.push(t); } }
    const groups = new Map();
    for (const t of firsts) { const g = t.date === addDays(d, 1) ? "明日" : t.date <= w ? `${WD[dow(t.date)]}曜　${md(t.date)}` : `${Number(t.date.slice(5, 7))}月${t.date.slice(0, 4) !== d.slice(0, 4) ? `（${t.date.slice(0, 4)}）` : ""}`; if (!groups.has(g)) groups.set(g, []); groups.get(g).push(t); }
    let html = "";
    for (const [g, ts] of groups) html += secHead(g, ts.length) + ts.map((t) => { const more = seen.get(repKey(t)).slice(1); return `<div class="row pick" data-id="${t.id}" style="--c:var(--s-plan)"><span class="dot"></span><button type="button" class="main" data-open="${t.id}"><span class="nm">${esc(t.name)}</span><span class="sub">${more.length ? `<span class="rep">くり返し ×${more.length + 1}</span> ` : ""}${esc([metaOf(t).tx, t.waku && t.waku !== AI_WAKU ? t.waku : "", t.next || ""].filter(Boolean).join("・"))}</span></button><button type="button" class="qc" data-pulltoday="${t.id}">今日</button></div>${more.length ? `<details class="repmore"><summary>のこり ${more.length}回（${more.map((x) => md(x.date)).join("・")}）</summary>${pullRows(more)}</details>` : ""}`; }).join("");
    return html + `<div class="ghint mute">「今日」で今日へ　長押しで日付・状態</div>`;
  }

  // 🗺 ぜんぶ：ステータスごと（▶️ DOING → 📥 INBOX → ⏭ NEXT → ⏳ WAITING → 🤖 AI → 🕰 SOMEDAY）
  function meAllHtml() {
    const all = meAll(); if (!all.length) return `<div class="empty">ぜんぶ片づいてる ✨</div>`;
    const open = new Set(store.get("allopen") || [ST.doing, ST.inbox]);
    return ALL_ORDER.map((st) => { const ts = all.filter((t) => t.status === st).sort(meRank); if (!ts.length) return ""; return `<details class="stsec" data-st="${esc(st)}"${open.has(st) ? " open" : ""}><summary><span>${esc(st)}</span><small>${ts.length}</small></summary>${ts.map((t, i) => st === ST.next || st === ST.doing ? meCard(t) : rowHtml(t, i, { check: st !== ST.ai })).join("")}</details>`; }).join("")
      + `<div class="ghint mute">見出しを押すと開く・閉じる（開いた所は覚えておく）</div>`;
  }

  // 🤖 AI作業：AIアクションごと。あなたの番（💭・🔍✅）が上
  function meAiHtml() {
    const list = meAi(); if (!list.length) return `<div class="empty">AIに預けているものはないよ</div>`;
    const html = AI_ORDER.map((a) => { const ts = list.filter((t) => (t.ai || "") === a).sort((x, y) => (y.edited || "").localeCompare(x.edited || "")); if (!ts.length) return ""; const turn = AI_TURN[a]; return `<div class="aisec2">${secHead(`${a || "印なし"}　${a ? AI_LABEL[a] || "" : "何をしてほしいか未定"}`, ts.length, turn === "me" ? " me" : "", turn ? `<span class="turn ${turn}">${TURN_TX[turn]}</span>` : "")}${ts.map((t, i) => rowHtml(t, i, { check: false })).join("")}</div>`; }).join("");
    return html + `<div class="sfoot"><button type="button" class="btn" data-gotab="ai">AIタブでくわしく決める ›</button></div>`;
  }
  const secHead = (title, n, extra = "", btn = "") => `<div class="sech${extra}"><span>${esc(title)}</span><small>${n}</small>${btn}</div>`;
  const pullRows = (list) => list.map((t) => `<div class="row pick" data-id="${t.id}" style="--c:var(--s-next)"><span class="dot"></span><button type="button" class="main" data-open="${t.id}"><span class="nm">${esc(t.name)}</span><span class="sub">${esc([t.date ? metaOf(t).tx : "", t.next || t.tag || ""].filter(Boolean).join("・") || `${ageOf(t)}日`)}</span></button><button type="button" class="qc" data-pulltoday="${t.id}">今日</button></div>`).join("");
  // 今日の段：持ち越し → 今日 → 済み
  function todayListHtml(loading) {
    const d = TODAY(); const all = stageItems("today"); const lt = all.filter((t) => t.date < d); const now = all.filter((t) => t.date >= d); const done = S.doneToday.length;
    const rows = (list, meta) => list.map((t, i) => rowHtml(t, i, { meta })).join("");
    let html = "";
    if (lt.length) html += secHead("持ち越し（あせらずに）", lt.length, " late", `<button type="button" class="qc" data-cact="late:today">ぜんぶ今日に</button>`) + rows(lt, "late");
    if (now.length) html += secHead("今日", now.length) + rows(now, "weight");
    if (!all.length) html += loading ? `<div class="empty">読みこみ中…</div>` : `<div class="alldone"><b>${done ? "今日のぶんはおしまい！おつかれさま" : "今日やることはまだないよ"}</b><span>${done ? "よゆうがあれば「予定」や「次にやる」から1つ足してもいいし、休んでもいい" : "「予定」か「次にやる」から「今日」を押して入れよう"}</span></div>`;
    if (done) html += `<details class="donebox"${!all.length ? " open" : ""}><summary><span>済み</span><small>${done}</small></summary>${S.doneToday.map((t, i) => rowHtml(t, i, { check: false })).join("")}</details>`;
    return html + `<div class="ghint mute">→ 右にスワイプでできた！　← 左で明日に　長押しで日付・状態</div>`;
  }
  // 予定の段：1週間は日ごと、その先はまとめて
  function planListHtml(items) {
    const d = TODAY(); const w = addDays(d, 7); const byDay = new Map(); const later = [];
    for (const t of items) { if (t.date && t.date <= w) { if (!byDay.has(t.date)) byDay.set(t.date, []); byDay.get(t.date).push(t); } else later.push(t); }
    let html = "";
    for (const [day, ts] of byDay) html += secHead(`${day === addDays(d, 1) ? "明日" : WD[dow(day)] + "曜"}　${md(day)}`, ts.length) + pullRows(ts);
    if (later.length) html += secHead("先の予定（8日より先）", later.length) + pullRows(later);
    return html + `<div class="ghint mute">「今日」で今日の段へ　長押しで日付・状態</div>`;
  }

  // ================= 行の操作：スワイプ（右＝済み・左＝明日）と長押し（日付・状態の変更） =================
  (() => {
    let g = null, lpTimer = 0; const THR = 84;
    const guard = () => { const stop = (ev) => { ev.stopPropagation(); ev.preventDefault(); }; addEventListener("click", stop, { capture: true, once: true }); setTimeout(() => removeEventListener("click", stop, { capture: true }), 350); };
    const cancel = () => { clearTimeout(lpTimer); if (g?.row) g.row.classList.remove("pressing"); g = null; };
    document.addEventListener("pointerdown", (e) => {
      const row = e.target.closest(".swipey .row[data-id]"); if (!row || e.button > 0 || e.target.closest("a")) return;
      const t = known.get(row.dataset.id); if (!t) return;
      g = { row, t, x: e.clientX, y: e.clientY, id: e.pointerId, dx: 0, moving: false, wrap: row.closest(".rw") };
      row.classList.add("pressing");
      clearTimeout(lpTimer);
      lpTimer = setTimeout(() => { if (!g || g.moving) return; const id = g.t.id; buzz(15); g.row.classList.remove("pressing"); g = null; guard(); openQuick(id); }, 450);
    }, { passive: true });
    document.addEventListener("pointermove", (e) => {
      if (!g || e.pointerId !== g.id) return;
      const dx = e.clientX - g.x, dy = e.clientY - g.y;
      if (!g.moving) { if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return; clearTimeout(lpTimer); g.row.classList.remove("pressing"); if (Math.abs(dy) > Math.abs(dx)) { g = null; return; } g.moving = true; g.row.classList.add("swiping"); try { g.row.setPointerCapture(e.pointerId); } catch { /* 無視 */ } }
      const canDone = g.t.status !== ST.done; g.dx = canDone ? dx : Math.min(0, dx);
      g.row.style.transform = `translateX(${g.dx}px)`;
      const w = g.wrap; if (w) { w.classList.toggle("r", g.dx > 0); w.classList.toggle("l", g.dx < 0); w.classList.toggle("ready", Math.abs(g.dx) > THR); }
      if (Math.abs(g.dx) > THR && !g.buzzed) { g.buzzed = true; buzz(8); } if (Math.abs(g.dx) <= THR) g.buzzed = false;
    });
    const end = (e) => {
      if (!g || e.pointerId !== g.id) return; const G = g; cancel();
      G.row.classList.remove("swiping");
      if (!G.moving) return;
      guard();
      const w = G.wrap;
      if (G.dx > THR) { G.row.style.transform = "translateX(110%)"; G.row.classList.add("gone"); setTimeout(() => move(G.t, "done"), reduce ? 0 : 200); }
      else if (G.dx < -THR) { G.row.style.transform = "translateX(-110%)"; G.row.classList.add("gone"); setTimeout(() => move(G.t, G.t.status === ST.done ? "next" : "tomorrow"), reduce ? 0 : 200); }
      else { G.row.style.transform = ""; w?.classList.remove("r", "l", "ready"); }
    };
    document.addEventListener("pointerup", end); document.addEventListener("pointercancel", (e) => { if (g && e.pointerId === g.id) { g.row.style.transform = ""; g.wrap?.classList.remove("r", "l", "ready"); cancel(); } });
    // 長押し中にスクロールしたら取り消し
    document.addEventListener("scroll", cancel, true);
  })();

  // ================= もっと（読む・買う・ニュース・運用・DB） =================
  const MORE = [["ai", "AI", "AIに預けた・AIの番", () => myTurn().length], ["read", "読む", "しおりを挟んだ資料", () => S.readList.filter(isRead).length], ["shop", "買う", "買い物リストと在庫", () => stockSoon().length], ["news", "ニュース", "今朝の見出し", () => 0], ["log", "運用", "使い方と診断", () => 0], ["db", "DB", "すべてのデータベース", () => 0]];
  const MORE_ICON = { ai: `<circle cx="11" cy="11" r="6"/><path d="M20 20l-4.5-4.5M9 9.5l1.5 1.5L13 8.5"/>`, read: `<path d="M3 5.5C5.5 4.5 8.5 4.5 12 6.5c3.5-2 6.5-2 9-1v13c-2.5-1-5.5-1-9 1-3.5-2-6.5-2-9-1z"/><path d="M12 6.5v13"/>`, shop: `<path d="M3 4h2.2l2.1 11h10.6L20 7.5H6"/><circle cx="9" cy="19.5" r="1.3"/><circle cx="17" cy="19.5" r="1.3"/>`, news: `<path d="M5 4h12v15a1 1 0 0 0 1 1H6a2 2 0 0 1-2-2V5a1 1 0 0 1 1-1z"/><path d="M17 8h2a1 1 0 0 1 1 1v9a2 2 0 0 1-2 2M8 8h6M8 12h6M8 16h4"/>`, log: `<circle cx="12" cy="12" r="8.5"/><path d="M15.5 8.5l-2 5-5 2 2-5z"/>`, db: `<ellipse cx="12" cy="6" rx="7" ry="3"/><path d="M5 6v12c0 1.7 3.1 3 7 3s7-1.3 7-3V6M5 12c0 1.7 3.1 3 7 3s7-1.3 7-3"/>` };
  const inMore = (tab) => MORE.some(([k]) => k === tab);
  function openMore() {
    modal(`<h3 class="mh">もっと</h3><div class="moregrid">${MORE.map(([k, n, d, badge]) => { const b = badge(); return `<button type="button" data-gotab="${k}" aria-pressed="${S.tab === k}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${MORE_ICON[k]}</svg><b>${n}</b><small>${d}</small>${b ? `<i class="badge">${b}</i>` : ""}</button>`; }).join("")}</div><div class="form" style="padding-top:0"><button type="button" class="btn" data-mclose="1">閉じる</button></div>`);
  }
