  // ================= 描画 =================
  const main = $("#main");
  function render() {
    for (const b of document.querySelectorAll("nav [data-tab]")) b.setAttribute("aria-pressed", String(b.dataset.tab === S.tab || (b.dataset.tab === "more" && inMore(S.tab))));
    const mb = $("#morebadge"); if (mb) { const n = MORE.reduce((a, [, , , f]) => a + (f() ? 1 : 0), 0); mb.hidden = !n; }
    const mine = myTurn().length; const bd = $("#aibadge"); bd.hidden = !mine; bd.textContent = mine;
    alertBadge();
    const dgb = $("#diagbadge"); if (dgb) { const n = checkBadge(); dgb.hidden = !n; dgb.textContent = n; }
    const sv = $("#savebadge"); if (sv) { const n = saveAlerts(); sv.hidden = !n; sv.textContent = n; }
    const rb = $("#readbadge"); const rn = S.readList.filter(isRead).length; if (rb) { rb.hidden = !rn; rb.textContent = rn; }
    const soon = stockSoon().length; const sb = $("#shopbadge"); sb.hidden = !soon; sb.textContent = soon;
    $("#date").textContent = TODAY_TXT();
    const warped = render.lastTab && render.lastTab !== S.tab;
    // 手帳のページをめくる向き：下のタブの並びで右へ進むなら前へ、左なら戻る
    const order = [...document.querySelectorAll("nav [data-tab]")].map((b) => b.dataset.tab);
    const back = warped && order.indexOf(S.tab) < order.indexOf(render.lastTab);
    render.lastTab = S.tab; document.body.dataset.tab = S.tab;
    const keep = warped ? {} : Object.fromEntries([...main.querySelectorAll(".scroll[id]")].map((e) => [e.id, e.scrollTop])); // 描き直してもスクロール位置を保つ
    main.innerHTML = `<div class="view${warped && !reduce ? ` warp turn${back ? " back" : ""}` : ""}"></div>`;
    const view = $(".view", main);
    ({ today: renderToday, flow: renderToday, ai: renderAi, save: renderSave, triage: renderTriage, shop: renderShop, read: renderRead, news: renderNews, log: renderLog, db: renderDbHome })[S.tab](view);
    for (const [id, top] of Object.entries(keep)) { const e = document.getElementById(id); if (e) e.scrollTop = top; }
    S.slide = null;
    renderConciergeFab();
    renderSide();
    try { history.replaceState(null, "", `#${S.tab}`); } catch { /* なし */ }
  }
  // 画面とページ（開いていれば）を描き直す
  function refresh() { const q = document.activeElement?.id === "shq" ? { v: $("#shq").value, p: $("#shq").selectionStart } : null; render(); if (q) { const i = $("#shq"); if (i) { i.focus(); i.setSelectionRange(q.p, q.p); } } if (PG && $("#pprops") && !document.activeElement?.closest("#pprops")) { $("#pprops").innerHTML = propsHtml(); drawAiBar(); } }

  // ================= 操作 =================
  document.addEventListener("click", (e) => {
    // URL・ページへのリンクは押せば開く（本文の中でも）
    const a = e.target.closest("a[href]");
    if (a && ED && ED.box.contains(a)) { e.preventDefault(); openLink(a.getAttribute("href")); return; }
    const mn = e.target.closest(".mention[data-src]");
    if (mn) { const u = (decodeURIComponent(mn.dataset.src).match(/url="([^"]+)"/) || [])[1]; if (u) { e.preventDefault(); openLink(u); return; } }
    if (a) return;
    if (ED && ED.box.contains(e.target)) { onEdClick(e); return; }
    if (swipe.suppress) { e.preventDefault(); return; }
    if (e.target.id === "modal") { closeModal(); return; }
    const el = e.target.closest("button, tr[data-open], tr[data-dbrow], [data-open]"); if (!el) return;
    const d = el.dataset;
    if (el.id === "add") { openCapture(); return; }
    if (el.id === "reload" || el.id === "retry") { load(); return; }
    if (d.tab === "more") { openMore(); return; }
    if (d.tab) { S.tab = d.tab; if (d.tab !== "db") S.dbOpen = null; render(); return; }
    if (d.gotab) { closeModal(); S.tab = d.gotab; if (d.gotab !== "db") S.dbOpen = null; render(); return; }
    if (d.pulltoday) { const t = known.get(d.pulltoday); if (t) { buzz(); move(t, "today"); } return; }
    if (d.gostage) { S.tab = "today"; S.mev = { today: "today", plan: "later", ai: "ai" }[d.gostage] || "all"; render(); return; }
    if (d.mev) { const dir = el.closest("#side") ? 0 : NAV_KEYS.indexOf(d.mev) - NAV_KEYS.indexOf(S.mev || "today"); S.slide = dir ? { key: "mev", dir } : null; S.mev = d.mev; store.set("mev", d.mev); buzz(); render(); return; }
    if (d.place != null && el.closest(".placebar")) { S.place = d.place; buzz(); render(); return; }
    if (d.split != null && !el.closest("#modal")) { buzz(); if (d.split) zOpen(d.split); else zPick(); return; }
    if (d.implgo) { const t = known.get(d.implgo); if (!t) return; buzz(); const on = t.go !== "__YES__";
      setProps(t, on ? { "🚀 実装GO": "__YES__", "ステータス": ST.ai, "AIアクション": "🔍" } : { "🚀 実装GO": "__NO__" }, on ? `🚀 実装GO。次の定時処理（${nextRun()}）で実装までやってもらうよ` : "実装GOを外したよ").then(() => { if (PG?.task === t && $("#pprops")) { $("#pprops").innerHTML = propsHtml(); drawAiBar(); } }); return; }
    if (d.mact) { const [k, id] = d.mact.split(":"); const t = known.get(id); if (t && MOVES[k]) { buzz(); el.closest(".rw")?.classList.add("leaving"); setTimeout(() => move(t, k), reduce ? 0 : 220); } return; }
    if (d.adopt) { const [id, w] = d.adopt.split("|"); const t = known.get(id); if (t) { buzz(); setProps(t, { "枠": w }, `「${short(t.name, 18)}」は${w}でやろう。採用したよ`); } return; }
    if (d.stage) { S.stage = d.stage; render(); return; }
    if (d.nlens) { S.nextLens = d.nlens; S.nextGroup = ""; render(); return; }
    if (d.ngroup != null && el.closest(".ngroups")) { S.nextGroup = d.ngroup; render(); return; }
    if (d.nbulk) { nextBulk(el, d.nbulk); return; }
    if (d.bgo != null) { document.getElementById("board")?.goTo?.(+d.bgo); return; }
    if (d.sview) { S.stageView = d.sview; render(); return; }
    if (d.done) { const t = known.get(d.done); if (!t) return; buzz(); el.classList.add("on"); const rw = el.closest(".row"); rw?.classList.add("strike"); setTimeout(() => rw?.classList.add("gone"), reduce ? 0 : 420); setTimeout(() => move(t, "done"), reduce ? 0 : 680); return; }
    if (d.pg) { const [key, dir] = [d.pg.slice(0, d.pg.lastIndexOf(":")), +d.pg.slice(d.pg.lastIndexOf(":") + 1)]; S.page[key] = (S.page[key] || 0) + dir; S.slide = { key, dir }; render(); return; }
    if (d.aiseg) { S.aiSeg = d.aiseg; render(); return; }
    if (d.runnow) { runNow(el); return; }
    if (d.reqmode) { reqMode = d.reqmode;  for (const b of document.querySelectorAll("[data-reqmode]")) b.setAttribute("aria-pressed", String(b === el)); return; }
    if (d.req) { submitRequest(); return; }
    if (d.pickai) { pickForAi(); return; }
    if (d.aipick) { const t = known.get(d.aipick); closeModal(); if (t) setProps(t, { "ステータス": ST.ai, "AIアクション": reqMode }, `AIに預けました（${reqMode}・次の定時処理 ${nextRun()}）`); return; }
    if (d.pile) { S.pileKey = d.pile; render(); return; }
    if (d.rdest) { sendTo(d.rdest); return; }
    if (d.sub) { const o = $("#orb"); if (!o) return; const t = known.get(o.dataset.card); if (d.sub === "open") openTask(t.id); else sendTo("skip"); return; }
    if (d.logseg) { S.logSeg = d.logseg; render(); return; }
    if (d.ev !== undefined && el.classList.contains("chip")) { S.logEvent = d.ev; render(); return; }
    if (d.diag) { markSeen("diag", d.diag); openRecord("diag", d.diag); return; }
    if (d.dgo) { const tg = document.getElementById(`ck-${d.dgo}`); for (let p = tg; p; p = p.parentElement?.closest("details")) if (p.tagName === "DETAILS") p.open = true; tg?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" }); tg?.classList.add("flash"); setTimeout(() => tg?.classList.remove("flash"), 1200); return; }
    if (d.dseen) { const [k, id] = d.dseen.split(":"); markSeen(k, id); render(); toast("確認したよ"); return; }
    if (d.dany) { const [k, id] = d.dany.split(":"); if (k) markSeen(k, id); openAny(id); return; }
    if (d.pickday) { openPickDay(); return; }
    if (d.pkcap) { cycleCap(); return; }
    if (d.alerts) { openAlerts(); return; }
    if (d.evening) { openEvening(); return; }
    if (d.evpick) { evePick(d.evpick); return; }
    if (d.evok) { eveCommit(); return; }
    if (d.judge) { openJudge(); return; }
    if (d.jg) { judgeAct(d.jg); return; }
    if (d.jgopen) { closeModal(); openTask(d.jgopen); return; }
    if (d.alertgo) { alertGo(d.alertgo); return; }
    if (d.alertok) { alertsSeenAll(); closeModal(); toast("見てくれてありがとう（今日は同じお知らせはもう出さないね）"); return; }
    if (d.hlpick) { setHighlight(d.hlpick); return; }
    if (d.hlclear) { clearHighlight(d.hlclear); return; }
    if (d.review) { openReview(); return; }
    if (d.rvpick) { reviewPick(d.rvpick); return; }
    if (d.rvok) { reviewCommit(); return; }
    if (d.rvsome) { const t = known.get(d.rvsome); if (t) applyQuick(t, "s:some").then(drawReview); return; }
    if (d.fxset) { const [id, a] = d.fxset.split(":"); setFix(id, a); return; }
    if (d.fxview) { const [id, v] = d.fxview.split(":"); FX.view[id] = v; render(); return; }
    if (d.fxreq) { sendFixRequest(); return; }
    if (d.dayview) { closeModal(); openDayView(TODAY()); return; }
    if (d.dvstep) { dayStep(+d.dvstep); return; }
    if (d.dvtoday) { DV.d = TODAY(); drawDay(); askDay(); return; }
    if (d.dvkind) { DV.kind = d.dvkind; drawDay(); return; }
    if (d.dvsort) { DV.sort = d.dvsort; drawDay(); return; }
    if (d.pksel) { pickToggle(d.pksel); return; }
    if (d.pkf) { PK.f = d.pkf; drawPick(); return; }
    if (d.pkok) { pickCommit(); return; }
    if (d.log) { openRecord("log", d.log); return; }
    if (d.goal) { openRecord("goal", d.goal); return; }
    if (d.proj) { openRecord("proj", d.proj); return; }
    if (d.dbsec) { S.dbSec = d.dbsec; render(); return; }
    if (d.db) { openDb(d.db); return; }
    if (d.dbback) { S.dbOpen = null; render(); return; }
    if (d.dbview) { S.dbView = d.dbview; render(); return; }
    if (d.dbrow !== undefined) { openDbRow(+d.dbrow); return; }
    if (d.close) { closePage(); return; }
    if (d.qopt) { const [qi, oi] = d.qopt.split(":").map(Number); const o = PG.qa.qs[qi].opts[oi]; o.checked = !o.checked; el.setAttribute("aria-pressed", String(o.checked)); return; }
    if (d.qa) { sendQa(d.qa === "send"); return; }
    if (d.aiset !== undefined) { const t = PG.task; const v = d.aiset || null; setProps(t, v ? { "AIアクション": v, ...(t.status === ST.ai ? {} : { "ステータス": ST.ai }) } : { "AIアクション": null }, v ? `AIアクションを ${v} にしました` : "AIの印を外しました").then(() => { $("#pprops").innerHTML = propsHtml(); drawAiBar(); }); return; }
    if (d.mv) { aiDecide(d.mv); return; }
    if (d.fix) { fixReply(d.fix); return; }
    if (d.again) { aiAgain(d.again); return; }
    if (d.del) { const t = known.get(d.del); if (!t) return; if (!el.classList.contains("arm")) { el.classList.add("arm"); el.textContent = "本当に削除？"; buzz(8); setTimeout(() => { if (el.isConnected) { el.classList.remove("arm"); el.textContent = "削除"; } }, 3000); return; } deleteTask(t); return; }
    if (d.cleardate) { setProps(PG.task, dateProps(null), "実行日を外しました").then(() => { $("#pprops").innerHTML = propsHtml(); }); return; }
    if (d.cap) { const nm = $("#cp-name")?.value || ""; capKind = d.cap; openCapture(); $("#cp-name").value = nm; return; }
    if (d.capgo) { submitCapture(); return; }
    if (d.mclose) { closeModal(); return; }
    if (d.quick) { openQuick.back = !!el.closest(".search"); openQuick(d.quick); return; }
    if (d.qk) { const host = el.closest("[data-qt]"); const t = host && known.get(host.dataset.qt); if (!t) return; const inT = !!el.closest(".tips"); if (!inT && el.closest("#modal")) closeModal(); const back = openQuick.back; openQuick.back = false; applyQuick(t, d.qk).then(() => { if (inT && !$("#modal").hidden) openConcierge(); else if (back) openSearch(); }); return; }
    if (d.mopen) { closeModal(); openTask(d.mopen); return; }
    if (d.stagestep) { stageStep(+d.stagestep); return; }
    if (d.concierge) { openConcierge(); return; }
    if (d.search) { openSearch(); return; }
    if (d.readseg) { S.readSeg = d.readseg; render(); return; }
    if (d.reader) { openReader(d.reader); return; }
    if (d.readdone) { const t = known.get(d.readdone); if (!t) return; if (el.closest(".rdbar")) readDoneAndNext(t); else setRead(t, false); return; }
    if (d.readtoggle) { const t = known.get(d.readtoggle); if (!t) return; const on = !isRead(t); el.classList.toggle("on", on); el.setAttribute("aria-pressed", String(on)); el.innerHTML = BM_SVG(on); setRead(t, on); return; }
    if (d.readtag !== undefined && el.classList.contains("chip")) { S.readTag = d.readtag; render(); return; }
    if (d.skind) { SQ.kind = d.skind; for (const b of document.querySelectorAll("[data-skind]")) b.setAttribute("aria-pressed", String(b === el)); drawSearch(); return; }
    if (d.cact) { conciergeAct(d.cact); return; }
    if (d.saveseg) { S.saveSeg = d.saveseg; render(); return; }
    if (d.savekind) { const t = known.get(d.savekind); if (!t) return; setKind(t, d.kind); return; }
    if (d.saveadd) { openSaveAdd(d.saveadd); return; }
    if (d.savego) { submitSaveAdd(); return; }
    if (d.savecfg) { openSaveCfg(); return; }
    if (d.savecfgok) { submitSaveCfg(); return; }
    if (d.bought) { const t = known.get(d.bought); if (!t) return; buzz(); el.classList.add("on"); setTimeout(() => markBought(t), reduce ? 0 : 250); return; }
    if (d.sugok) { el.disabled = true; adoptSug(d.sugok); return; }
    if (d.sugno) { dismissSug(d.sugno); return; }
    if (d.sugrun) { askSuggest(el); return; }
    if (d.newsday) { S.newsDay = d.newsday; render(); return; }
    if (d.newsarea !== undefined && el.closest(".seg")) { S.newsArea = d.newsarea; render(); return; }
    if (d.newshide) { S.newsHide = !S.newsHide; render(); return; }
    if (d.newsstate) { const k = d.newsstate.indexOf(":"); setNews(d.newsstate.slice(0, k).split(","), d.newsstate.slice(k + 1)); return; }
    if (d.newsopen) { openNews(d.newsopen); return; }
    if (d.newssort) { S.newsSort = d.newssort; render(); return; }
    if (d.newsrate) { const [id, k] = d.newsrate.split(":"); rateNews(id, +k); return; }
    if (d.newssend) { sendNews(d.newssend); return; }
    if (onShopClick(d, el)) return;
    if (d.open) { openTask(d.open); }
  });
  document.addEventListener("change", (e) => {
    if (e.target.matches?.("[data-prop]")) onPropChange(e.target);
    if (e.target.matches?.("[data-settag]") && e.target.value) { const t = known.get(e.target.dataset.settag); if (t) setProps(t, { "分類タグ": e.target.value }, `「${short(t.name)}」の分類を ${e.target.value} にしました`); }
    if (e.target.matches?.("[data-qdate]") && e.target.value) { const host = e.target.closest("[data-qt]"); const t = host && known.get(host.dataset.qt); if (!t) return; if (e.target.closest("#modal") && !e.target.closest(".concierge")) closeModal(); applyQuick(t, "d:pick", e.target.value); }
  });
  document.addEventListener("click", (e) => { const a = e.target.closest("[data-newsread]"); if (a) setNews([a.dataset.newsread], "読んだ", true); }, true);
  // 画面の中の外部リンク（本文の外）も Chrome で開く
  document.addEventListener("click", (e) => {
    const a = e.target.closest('a[href^="http"]'); if (!a || (ED && ED.box.contains(a)) || e.defaultPrevented) return;
    if (!chromeUrl(a.href) || store.get("chrome") === false) return;
    e.preventDefault(); openExternal(a.href);
  });
  document.addEventListener("keydown", (e) => {
    if (e.target.id === "ptitle" && e.key === "Enter" && !e.isComposing) { e.preventDefault(); e.target.blur(); }
    if (e.target.matches?.('input[data-prop="NEXT"]') && e.key === "Enter" && !e.isComposing) e.target.blur();
    if (e.key === "/" && !e.target.closest?.("input, textarea, [contenteditable]") && $("#modal").hidden && $("#page").hidden) { e.preventDefault(); openSearch(); return; }
    if (e.key === "n" && !e.metaKey && !e.ctrlKey && !e.target.closest?.("input, textarea, [contenteditable]") && $("#modal").hidden && $("#page").hidden) { e.preventDefault(); openCapture(); return; }
    if (e.key === "Escape") { if (document.querySelector(".menu")) closeMenus(); else if (!$("#modal").hidden) closeModal(); else if (!$("#page").hidden && !e.target.closest(".ed")) closePage(); }
  });
  document.addEventListener("focusout", (e) => { if (e.target.id === "ptitle") saveTitle(); });
  document.addEventListener("input", (e) => {
    if (e.target.id !== "dbq") return;
    S.dbQuery = e.target.value; S.page.db = 0; S.page.dbt = 0;
    const pos = e.target.selectionStart; render(); const i = $("#dbq"); if (i) { i.focus(); i.setSelectionRange(pos, pos); }
  });
  let rz; addEventListener("resize", () => { clearTimeout(rz); rz = setTimeout(() => { if (!document.activeElement?.matches("input, textarea")) render(); }, 150); });
  document.addEventListener("visibilitychange", () => { if (!document.hidden && S.mode === "live" && Date.now() - (S.loadedAt || 0) > 10 * 60e3 && $("#page").hidden) load(); });

  // ================= 引っぱって更新（一覧の一番上で下に引く） =================
  (() => {
    let g = null; const ind = Object.assign(document.createElement("div"), { id: "ptr", textContent: "↓ 引っぱって更新" }); document.body.append(ind);
    main.addEventListener("pointerdown", (e) => { const sc = e.target.closest(".scroll, .list"); if (!sc || sc.scrollTop > 0 || e.target.closest(".row, .rcard, input, textarea")) return; g = { y: e.clientY, x: e.clientX, id: e.pointerId, d: 0 }; }, { passive: true });
    main.addEventListener("pointermove", (e) => { if (!g || e.pointerId !== g.id) return; const dy = e.clientY - g.y; if (dy < 8 || Math.abs(e.clientX - g.x) > Math.abs(dy)) return; g.d = Math.min(dy, 110); ind.style.transform = `translate(-50%, ${g.d - 40}px)`; ind.classList.toggle("ready", g.d >= 70); ind.textContent = g.d >= 70 ? "↻ 離すと更新" : "↓ 引っぱって更新"; ind.classList.add("show"); });
    const end = (e) => { if (!g || e.pointerId !== g.id) return; const d = g.d; g = null; ind.classList.remove("show", "ready"); ind.style.transform = ""; if (d >= 70 && S.mode !== "loading") { buzz(); load(); } };
    main.addEventListener("pointerup", end); main.addEventListener("pointercancel", end);
  })();

  // 🗺 ぜんぶ：開いた引き出しを覚える
  document.addEventListener("toggle", (e) => { const d = e.target; if (!d.matches?.("details.stsec")) return; const open = new Set(store.get("allopen") || [ST.doing, ST.inbox]); if (d.open) open.add(d.dataset.st); else open.delete(d.dataset.st); store.set("allopen", [...open]); }, true);

  // ================= 階層をスワイプで行き来する =================
  // ページ・DBの中：右へスワイプで1つ戻る／流れの一覧：左右で隣の段／下のタブバー：左右で隣のタブ
  const TABS = ["today", "save", "triage", "ai", "read", "shop", "news", "log", "db"];
  (() => {
    let g = null;
    addEventListener("pointerdown", (e) => { if (e.button > 0) return; g = { x: e.clientX, y: e.clientY, t: performance.now(), el: e.target, id: e.pointerId }; }, true);
    addEventListener("pointerup", (e) => {
      if (!g || e.pointerId !== g.id) return; const G = g; g = null;
      const dx = e.clientX - G.x, dy = e.clientY - G.y; if (Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.5 || performance.now() - G.t > 700) return;
      const el = G.el instanceof Element ? G.el : null; if (!el) return;
      if (el.closest("input, textarea, select, [data-swipe], .swipey, .board, .tablewrap, .tcard, .menu")) return;
      const edge = G.x < 40;
      if (!$("#modal").hidden) { if (dx > 0 && el.closest("#modal")) closeModal(); return; }
      if (!$("#page").hidden) { if (dx > 0 && (edge || !el.closest(".ed"))) { swipeGuard(); closePage(); } return; }
      if (el.closest("nav.tabs")) { const i = Math.max(0, TABS.indexOf(S.tab)) + (dx < 0 ? 1 : -1); if (TABS[i]) { swipeGuard(); S.tab = TABS[i]; if (S.tab !== "db") S.dbOpen = null; render(); } return; }
      if (S.tab === "db" && S.dbOpen && dx > 0) { swipeGuard(); S.dbOpen = null; render(); return; }
      if (S.tab === "today" && el.closest("[data-swipestage], .pipe, .park")) { swipeGuard(); stageStep(dx < 0 ? 1 : -1); }
    }, true);
    function swipeGuard() { const stop = (ev) => { ev.stopPropagation(); ev.preventDefault(); }; addEventListener("click", stop, { capture: true, once: true }); setTimeout(() => removeEventListener("click", stop, { capture: true }), 300); }
  })();

  // ================= 起動 =================
  async function load() {
    setSync("busy"); $("#synct").textContent = "読みこみ中";
    const mcp = await getMcp();
    if (!mcp) { useDemo(); return; }
    if (VIA === "api" && !store.get("key")) await askKey(false);
    if (VIA === "api" && "serviceWorker" in navigator && location.protocol === "https:") navigator.serviceWorker.register("/sw.js").catch(() => { /* 無くても動く */ });
    try { await loadLive(); S.mode = "live"; S.error = null; setSync("ok"); }
    catch (err) { S.error = errText(err); S.mode = S.tasks.length ? "live" : "error"; setSync("err"); toast(S.error); }
    render();
    if (!load.dbDone) { load.dbDone = true; refreshDbList(); }
    if (S.tab === "news" || S.newsAt) loadNews();
    prefetchBodies();
  }
  const DEMO_BODY = "<table-of-contents />\n\n## ☑️ ToDo\n\n- [x] 候補を3つに絞る\n- [ ] 寸法を測る\n  - [ ] 幅と奥行き\n- [ ] 色を決める\n\n郵便受けに雨が入るので対策を考えたい\n\n## メモ\n\n（例）次の打ち合わせで聞く";
  const DEMO_BODIES = {};
  const DEMO_SCHEMA = { a: { name: "名前", type: "title" }, b: { name: "ステータス", type: "status" }, c: { name: "日付", type: "date" }, d: { name: "メモ", type: "text" } };
  const DEMO_ROWS = ["（例）エチオピア ゲイシャ", "（例）ケニア AA", "（例）コロンビア", "（例）グアテマラ", "（例）ブラジル"].map((n, i) => ({ url: `https://www.notion.so/${"e".repeat(31)}${i}`, 名前: n, ステータス: ["飲みたい", "飲んだ", "飲んだ", "飲みたい", "定番"][i], "date:日付:start": addDays(TODAY(), -i * 9), メモ: ["華やか", "酸味", "バランス", "チョコ", "毎日"][i] }));
  function useDemo() {
    S.mode = "demo"; known.clear();
    const d = TODAY(); let n = 0;
    const id = () => `d${(++n).toString(16).padStart(31, "0")}`;
    const mk = (name, status, o = {}) => toTask({ url: `https://www.notion.so/${id()}`, 名前: `（例）${name}`, ステータス: status, NEXT: o.next || "", "買い物の区分": o.kind || null, "価格": o.price ?? null, "date:実行日:start": o.date || null, 枠: o.waku || null, 重さ: o.w || null, 分類タグ: o.tag || null, AIアクション: o.ai || null, "💡 AI提案": o.why || "", 最終更新日時: new Date(Date.now() - (o.age || 1) * 86400e3).toISOString(), createdTime: new Date(Date.now() - (o.made ?? (o.age || 1)) * 86400e3).toISOString(), "userDefined:URL": o.url || "", プロジェクト: o.pj ? JSON.stringify([`https://www.notion.so/${o.pj}`]) : "[]" });
    const P1 = "a".repeat(32), P2 = "b".repeat(32), P3 = "c".repeat(32);
    S.tasks = [
      mk("資源ごみを出す", ST.next, { date: d, waku: "📱スマホ", w: "S", tag: "HOME", next: "7:30までに玄関前へ" }),
      mk("保険の住所変更をWEBで申請する", ST.next, { date: addDays(d, -2), waku: "📱スマホ", w: "S", tag: "MONEY", next: "契約者サービスにログインする" }),
      mk("見守りカメラの候補を2つに絞る", ST.next, { date: d, waku: "💡 AI提案", w: "M", tag: "CHILD", why: "12/05 🎯 目標の一歩：子どもの安全の目標につながる。比較表はもうある", next: "比較表を見て2つに印をつける" }),
      mk("ふるさと納税の残り枠を確かめる", ST.next, { date: d, waku: "💡 AI提案", w: "S", tag: "MONEY", why: "12/05 📅 日付：年末の締切まで4週間" }),
      mk("ペグボードの棚板を選ぶ", ST.doing, { date: d, waku: "🏠 家・外", w: "L", tag: "HOME", pj: P1, next: "天板から画面上端までの高さを測る" }),
      mk("家計の振込", ST.next, { date: d, waku: "🖥 家PC", w: "S", tag: "MONEY", next: "口座へ振り込む" }),
      mk("歯医者の予約", ST.next, { date: addDays(d, 3), waku: "📱スマホ", w: "S", tag: "HEALTH" }),
      mk("応援購入を決める（締切）", ST.next, { date: addDays(d, 5), waku: "📱スマホ", w: "S", tag: "TECH" }),
      mk("💴 家計振込（25日給与）", ST.next, { date: addDays(d, 20), waku: "🖥 家PC", w: "S", tag: "MONEY" }),
      mk("💴 家計振込（25日給与）", ST.next, { date: addDays(d, 51), waku: "🖥 家PC", w: "S", tag: "MONEY" }),
      mk("💴 家計振込（25日給与）", ST.next, { date: addDays(d, 82), waku: "🖥 家PC", w: "S", tag: "MONEY" }),
      mk("車の点検", ST.next, { date: addDays(d, 9), waku: "🏠 家・外", w: "M", tag: "CAR" }),
      mk("離乳食の進め方を理解する", ST.next, { waku: "💻 社内PC", w: "L", tag: "CHILD", age: 10, next: "月齢ごとの量を表にまとめる" }),
      mk("パスワードの管理先を一本化", ST.next, { waku: "🖥 家PC", w: "XL", tag: "TECH", age: 18, next: "どちらにするか決める" }),
      mk("傘置きを買うか決める", ST.next, { waku: "🏠 家・外", w: "S", tag: "BUY", age: 9, next: "玄関ドアに磁石が付くか確認" }),
      mk("施主支給分の見積", ST.doing, { waku: "💻 社内PC", w: "L", tag: "BUILD", pj: P2, age: 20, next: "メーカー3社に問い合わせる" }),
      ...["常夜灯の材料を買う", "気になるラーメン店", "読みたい本をメモ", "ベランダの掃除道具", "旅行の候補地", "コーヒー豆の次の候補"].map((x, i) => mk(x, ST.inbox, { tag: ["BUY", "FOOD", "BOOK", "HOME", "TRIP", "COFFEE"][i], w: i % 2 ? "S" : "M", age: i + 1, made: i < 2 ? 0 : i })),
      mk("郵便受けの改善を相談中", ST.wait, { waku: "📱スマホ", w: "M", tag: "BUILD", age: 18, pj: P2 }),
      mk("住所変更の反映待ち", ST.wait, { w: "S", tag: "HOME", age: 6 }),
      mk("ギター教室を探す", ST.some, { tag: "MUSIC", age: 30 }),
      mk("キャンプ道具をそろえる", ST.some, { tag: "TRIP", age: 22 }),
      mk("タスクアプリのUI案", ST.ai, { ai: "💭", tag: "AI", next: "質問票に答える", pj: P3, age: 1 }),
      mk("食洗機の比較（ビルトイン45cm）", ST.ai, { ai: "🔍✅", tag: "HOME", next: "比較表を見て決める", age: 0 }),
      mk("子ども用の自転車", ST.ai, { ai: "🔍✅", tag: "CHILD", age: 2 }),
      mk("ドリッパーを調べる", ST.ai, { ai: "🔍", tag: "COFFEE", age: 0 }),
      mk("電動自転車を市場ごと比較", ST.ai, { ai: "🔬", tag: "BUY", age: 1 }),
      mk("家電・家財リストを埋める", ST.ai, { ai: "🤖 Museへ", tag: "HOME", next: "Museが型番を調べて入れる", age: 0 }),
      mk("在宅ワークの椅子を決める", ST.ai, { ai: "💬", tag: "HOME", age: 1 }),
    ];
    const BUY = mk("買い物リスト", ST.next, { date: d, waku: "🏠 家・外", w: "S", tag: "BUY", next: "スーパーとドラッグストア" });
    DEMO_BODIES[BUY.id] = "## スーパー\n\n- [x] （例）キャベツ\n- [ ] （例）なす\n- [ ] （例）バナナ\n- [ ] （例）ポン酢\n\t- [ ] （例）ゆず入り\n\n## ドラッグストア\n\n- [ ] （例）おしりふき\n- [ ] （例）ハンドソープ詰め替え";
    S.tasks.push(BUY);
    const ST1 = "5".repeat(31) + "1", ST2 = "5".repeat(31) + "2";
    S.tasks.push(mk("補充:（例）A＆透明ポリ袋 45L", ST.next, { waku: "📱スマホ", w: "S", tag: "BUY", next: "リンクから注文する", url: "https://example.com" }));
    S.tasks.at(-1).refill = [ST2]; DEMO_BODIES[S.tasks.at(-1).id] = "";
    for (const t of S.tasks) if (t.tag === "BUY" && !(t.id in DEMO_BODIES)) DEMO_BODIES[t.id] = "";
    S.refillDone = {};
    S.stock = [["（例）おむつ Mサイズ", "育児", 6, "毎日", 58, -40], ["（例）ポリ袋 45L", "日用品", 3, "毎週", 10, -20], ["（例）ビタミンD", "サプリ", 1, "毎日", 60, -55], ["（例）食器用洗剤", "消耗品", 1, "毎月", 3, -60], ["（例）コーヒー豆", "食品", 20, "毎日", 200, -8], ["（例）洗顔フォーム", "美容", 0, "", 0, null]]
      .map(([name, cat, use, freq, size, ago], i) => stockCalc({ id: [ST1, ST2][i] || `${"5".repeat(31)}${i + 3}`, url: `https://www.notion.so/${[ST1, ST2][i] || `${"5".repeat(31)}${i + 3}`}`, name, cat, memo: "", link: i === 1 ? "https://example.com" : "", use, freq, size, bought: ago == null ? null : addDays(d, ago), rollup: null, formulaEnd: null }));
    S.doneToday = [mk("牛乳を買う", ST.done, { w: "S", waku: "🏠 家・外" }), mk("病院の予約", ST.done, { w: "S", waku: "📱スマホ" })];
    S.refs = ["コーヒー豆の保存方法", "加湿器の掃除のしかた", "ふるさと納税の上限"].map((x, i) => mk(x, ST.ref, { ai: "🔍✅", tag: ["COFFEE", "HOME", "MONEY"][i], age: i + 2 }));
    S.refs.push(mk("ビルトイン食洗機の比較（45cm）", ST.ref, { ai: "🔍✅", tag: "HOME", age: 12, url: "https://example.com" }));
    for (const t of S.refs.slice(0, 2).concat(S.refs.at(-1))) t.read = "__YES__";
    S.readList = S.refs.filter((t) => t.read === "__YES__");
    S.projects = [
      { id: P1, url: "https://www.notion.so/" + P1, name: "（例）書斎を仕上げる", status: "🔥 進行中", step: "デスク天板から画面上端までの高さを測る", now: "", total: 6 },
      { id: P2, url: "https://www.notion.so/" + P2, name: "（例）外構を整える", status: "🔥 進行中", step: "郵便受けの対策を決める", now: "", total: 9 },
      { id: P3, url: "https://www.notion.so/" + P3, name: "（例）タスクアプリ", status: "⏸ 保留", step: "UI案を決める", now: "", total: 4 },
    ];
    S.diag = [[1, .2, 25, 47, "3件選ぶのが億劫"], [2, .49, 49, 92, "特に壊れない"], [3, .31, 56, 109, "3件選ぶのが億劫"], [4, .35, 28, 88, "3件選ぶのが億劫"]].map(([no, rate, done, inflow, verdict]) => ({ id: `${"9".repeat(31)}${no}`, url: "https://www.notion.so/", name: `（例）診断レポート 第${no}回`, no, rate, done, inflow, verdict, next: "（例）朝は今日やるを生活の1件だけにする", from: addDays(d, -7 * (5 - no)), to: addDays(d, -7 * (4 - no)) }));
    demoFixes();
    S.tasks.filter((t) => /ペグボード|保険の住所/.test(t.name)).forEach((t) => { t.focus = "__YES__"; });
    S.focusSugs = [{ id: "a9".repeat(16), url: "https://www.notion.so/", name: "（例）重点候補", kind: "⭐ 重点候補", reason: "（例）2週間止まっていて、目標「家計を整える」につながります", op: null, pri: 80, date: d, taskIds: [S.tasks.find((t) => /家計の振込/.test(t.name))?.id].filter(Boolean), goalIds: [] }];
    S.journal = [{ id: "8".repeat(32), url: "https://www.notion.so/", name: `（例）${md(addDays(d, -1))} のジャーナル`, date: addDays(d, -1), done: 4, ai: 3, note: "" }];
    S.tasks.push(mk("タスク診断⑥：次にやるを10件決める＋判断に答える", ST.next, { tag: "AI", waku: "💻 社内PC", w: "M", next: "判断してほしいことに答える", age: 9 }));
    S.logs = [["定期実行", "（例）AIリサーチ定時処理", "🔍 2件・💬 1件"], ["定期実行", "（例）ジャーナル作成", "終わった12件"], ["仕組み変更", "（例）SOMEDAYの見直し日をなしに", "AI一括処理・運用マップを更新"], ["定期実行", "（例）朝のニュース収集", "25件"], ["定期実行", "（例）AIリサーチ定時処理", "対象なし"], ["仕組み変更", "（例）DB_アプリを新設", ""], ["定期実行", "（例）タスク運用診断", "第4回"]].map(([event, name, body], i) => ({ id: `${"8".repeat(31)}${i}`, url: "https://www.notion.so/", event, name, body, at: new Date(Date.now() - i * 3600e3 * 5).toISOString() }));
    S.tasks.push(mk("リビング用ゴミ箱（45L・ペダル式）", ST.next, { tag: "BUY", waku: "🏠 家・外", w: "S", next: "置き場所の幅を測る", age: 5, kind: "🏠 家財", price: 6800 }),
      mk("カーテン（寝室・遮光）", ST.next, { tag: "BUY", waku: "💻 社内PC", w: "M", next: "窓の幅と高さを測る", age: 3, kind: "🏠 家財", price: 18000 }),
      mk("玄関の傘立て", ST.next, { tag: "BUY", waku: "🏠 家・外", w: "S", age: 9, kind: "🏠 家財", price: 3500 }),
      mk("見守りカメラ", ST.next, { tag: "BUY", waku: "💻 社内PC", w: "M", next: "KX-HC750-W か C10 かを決める", age: 2, kind: "🏠 家財", price: 12000 }),
      mk("ヨッシー Switch2", ST.some, { tag: "TOY", w: "S", age: 20, kind: "🎮 娯楽", price: 7980, date: "2027-03-31" }),
      mk("木製の豆皿", ST.some, { tag: "COFFEE", w: "S", age: 14, kind: "🎮 娯楽", price: 2400, date: "2027-03-31" }),
      mk("スタジオ用スピーカースタンド", ST.some, { tag: "MUSIC", w: "M", age: 6, kind: "🎮 娯楽", price: 15800, date: "2027-03-31" }),
      mk("コーヒー豆（次の候補）", ST.next, { tag: "BUY", waku: "📱スマホ", w: "S", age: 1, price: 1900 }));
    S.bought = [mk("食洗機用洗剤", ST.done, { tag: "BUY", date: d, age: 0, kind: "🧴 消耗品", price: 1280 }), mk("ダイニング用コンセント", ST.done, { tag: "BUILD", date: d, age: 2, kind: "🏠 家財", price: 4200 }), mk("ヒップシート", ST.done, { tag: "CHILD", date: addDays(d, -4), age: 4, kind: "🏠 家財", price: 9800 })];
    S.sugs = [
      { id: "a1".repeat(16), url: "https://www.notion.so/", name: "「保険の住所変更」は今日のPC枠で", kind: "📅 日付", reason: "2日遅れています。10分で終わる手続きなので、今日のPC枠に入れると流れが戻ります。", op: { set: { date: TODAY() } }, pri: 90, date: TODAY(), taskIds: [S.tasks.find((t) => t.name.includes("保険"))?.id].filter(Boolean), goalIds: [] },
      { id: "a2".repeat(16), url: "https://www.notion.so/", name: "目標「タスク管理が効率的に回っている」の一歩：週1の見直し15分を予定に入れる", kind: "🎯 目標の一歩", reason: "挑戦中の目標に、今週動いたタスクがありません。小さな一歩を1つ置くと進みます。", op: { create: { "名前": "（例）日曜の夜に15分、次にやるを見直す", NEXT: "次にやるを上から3件だけ見る", "分類タグ": "LEARN", "枠": "💻 PC", "重さ": "S", date: addDays(TODAY(), 3) } }, pri: 80, date: TODAY(), taskIds: [], goalIds: ["7".repeat(32)] },
      { id: "a3".repeat(16), url: "https://www.notion.so/", name: "「旅行の候補地」はいつかへ", kind: "🧹 手放す", reason: "3週間動いていません。日付の決まっていない楽しみは、いつかに置いて次にやるを軽くしましょう。", op: { set: { "ステータス": ST.some, date: null } }, pri: 60, date: TODAY(), taskIds: [S.tasks.find((t) => t.name.includes("旅行"))?.id].filter(Boolean), goalIds: [] },
    ];
    S.goals = [
      { id: "7".repeat(32), url: "https://www.notion.so/", name: "（例）タスク管理が効率的に回っている", status: "🔥 挑戦中", kind: "🎯 GOAL", area: "LEARN", due: null, why: "", goalBy: "", projects: [P3, P1] },
      { id: "6".repeat(32), url: "https://www.notion.so/", name: "（例）家族で本を読む習慣がある", status: "💭 種", kind: "🌟 VISION", area: "FAMILY", due: null, why: "", goalBy: "", projects: [] },
    ];
    const ai = S.tasks.filter((t) => t.ai);
    DEMO_BODIES[ai[0].id] = "<table-of-contents />\n\n## ☑️ ToDo\n\n- [x] 今の不満を書き出す\n- [ ] 質問票に答える\n\n## 💬 最新のやり取り（10/24 10:52）\n\n### ✍️ 受け取ったこと（検出 10/24 10:40）\n\n- 「AIリサーチの選別とやり取りを一番やりやすく」\n\n### ✅ 決めることリスト（10/24 10:52）\n\n- [x] よく使う機能\n- [x] 画面の数\n- [x] スクロールの扱い\n- [ ] ホームに置くもの\n- [ ] 本文の編集のしかた\n- [ ] 色の方針\n\n明確度 3/6＝50%\n\n**Q1. ホームにいちばん大きく置くものは？**\n\n- [ ] A. GTDの流れの図（⭐ 全体が見える）\n- [ ] B. 今日やるの一覧\n- [ ] C. AIのあなたの番\n- [ ] その他\n\n💬 コメント：\n\n**Q2. 本文はどう編集したい？**\n\n- [ ] A. Notionと同じように直接書く（⭐）\n- [ ] B. 追記だけでよい\n- [ ] その他\n\n💬 コメント：\n\n### 🗂 過去のやり取り（1件）\n\n<toggle>\n10/23 15:52 1回目 🔍 ─ 案を3つに絞った\n\n- ベント・リバー・デッキ\n</toggle>\n\n## メモ\n\n- 社内PCでも開けるように";
    DEMO_BODIES[ai[1].id] = "<table-of-contents />\n\n## ☑️ ToDo\n\n- [ ] 比較表を見て決める\n- [ ] 設置寸法を測る\n- [ ] 見積を取る\n\n## 🔍 調査結果（最新・2026/10/22 13:52）\n\n<callout icon=\"⭐\" color=\"yellow_bg\">\n**これにしておけばいい**：（例）パナソニックのミドルタイプ。45cm幅で5人分、静音で乾燥も強い\n</callout>\n\n### 📊 比較（10/22 13:52）\n\n| 候補 | 価格 | 容量 | 静音 |\n| --- | --- | --- | --- |\n| ⭐ （例）A社ミドル | 約12万円 | 5人分 | 38dB |\n| （例）B社ディープ | 約15万円 | 6人分 | 40dB |\n| （例）C社スリム | 約9万円 | 4人分 | 42dB |\n\n### ▶️ 次の手順（10/22 13:52）\n\n1. キッチンの開口寸法を測る\n2. 型番を決めて見積を取る\n3. 工事日を決める\n\n<toggle>\n詳しく（要点・注意点・参照）\n\n- 深型は入るか要確認\n- [（例）メーカー比較](https://example.com)\n</toggle>\n\n### 🗂 過去のやり取り（1件）\n\n<toggle>\n10/20 09:52 1回目 🔍 ─ 候補を広く洗い出した\n\n- 6機種を候補にした\n</toggle>\n\n## メモ\n\n- 予算は15万円まで";
    DEMO_BODIES[ai[2].id] = "## 🔍 調査結果（最新・2026/10/24 11:52）\n\n<callout icon=\"⭐\" color=\"yellow_bg\">\n**これにしておけばいい**：（例）16インチ・ペダルを外せるタイプ。身長105cmならちょうど\n</callout>\n\n### ▶️ 次の手順（10/24 11:52）\n\n1. 店で跨がってみる\n2. 色を決める";
    demoNews();
    const fx = mk("今どこ：検索に分類タグの絞り込みを足す", ST.ai, { ai: "🛠✅", tag: "AI", next: "反映を確認する（v23）", age: 0 }); S.tasks.push(fx);
    DEMO_BODIES[fx.id] = "## 🛠 依頼\n\n検索の画面で分類タグでも絞れるようにしてほしい\n\n## 🛠 修正の記録\n\n最新：検索に分類タグのチップを追加して反映（11/02 14:41）\n\n<toggle>\n11/02 14:41 2回目 ─ 分類タグのチップを追加（v23・反映済み）\n\n- ✍️ 受け取った依頼（検出 11/02 13:20）：タグで絞りたい\n- 🛠 やったこと：検索の上に分類タグのチップを並べ、押すとそのタグだけに\n- ✅ 確認してほしいこと：虫めがね → 「コーヒー」→ COFFEE を押す\n- 🔗 コミット：（例）abc1234\n</toggle>\n\n<toggle>\n11/02 12:41 1回目 ─ どの画面か質問（質問あり）\n\n- ❓ 質問：検索の画面ですか、DBの画面ですか？\n</toggle>";
    S.apps = [{ url: "https://www.notion.so/" + "5".repeat(32), id: "5".repeat(32), name: "（例）今どこ", state: "🛠 開発中" }, { url: "https://www.notion.so/" + "6".repeat(32), id: "6".repeat(32), name: "（例）しおり", state: "✅ 稼働" }];
    S.loadedAt = Date.now(); render(); setSync("ok");
  }

  initDbs();
  S.bodies = store.get("sums") || {};
  const snap = store.get("snap");
  if (snap?.tasks?.length) {
    Object.assign(S, { tasks: snap.tasks, refs: snap.refs || [], projects: snap.projects || [], doneToday: Array.isArray(snap.doneToday) ? snap.doneToday : [], diag: snap.diag || [], journal: snap.journal || [], logs: snap.logs || [], goals: snap.goals || [], stock: snap.stock || [], refillDone: snap.refillDone || {}, readList: snap.readList || [], loadedAt: snap.at });
    for (const t of [...S.tasks, ...S.refs, ...S.doneToday]) known.set(t.id, t);
    S.readList = S.readList.map((t) => known.get(t.id) || (known.set(t.id, t), t));
    if (jst(snap.at) !== TODAY()) S.doneToday = [];
  }
  try { const h = location.hash.slice(1); if (["today", "flow", "save", "ai", "read", "triage", "shop", "news", "log", "db"].includes(h)) S.tab = h === "flow" ? "today" : h; } catch { /* なし */ }
  // ウィジェット・Claude のリンク（/p/<id> → #open=<id>）から：そのページを開く（render が # をタブ名に書き換える前に読む）
  const openAt = (location.hash.match(/^#open=([0-9a-f]{32})$/) || [])[1];
  render();
  Promise.resolve(load()).then(() => { if (openAt) openAny(openAt); else setTimeout(() => { if (!$("#modal").hidden || !$("#page").hidden) return; maybeAlert(); }, 600); });
  window.__imadoko = { S, ST, stageOf, render, parseMd, ser, mdToHtml, htmlToMd, qaParse, qaWrite, conclusionOf, buildUpdate: () => buildUpdate(), get ED() { return ED; } }; // 確認用
})();
</script>
