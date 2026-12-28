  // ================= サイドバー：画面と見方はここで選ぶ（Notion の ME の左の列と同じ並び） =================
  // 広い画面（1000px〜）はいつも左に出しておく。スマホは左上のメニューで引き出す（外を押すか選ぶと閉じる）
  const ICONS = {
    today: `<circle cx="12" cy="12" r="8.5"/><path d="M8.5 12.3l2.4 2.4 4.6-5"/>`, later: `<rect x="4" y="5.5" width="16" height="14.5" rx="2.5"/><path d="M4 10h16M8.5 3.5v4M15.5 3.5v4"/>`,
    nextall: `<path d="M9 6.5h11M9 12h11M9 17.5h11M4.5 6.5h.01M4.5 12h.01M4.5 17.5h.01"/>`, ai: `<path d="M12 4l1.9 5.1L19 11l-5.1 1.9L12 18l-1.9-5.1L5 11l5.1-1.9zM18.5 16.5v4M16.5 18.5h4"/>`,
    aitable: `<rect x="4" y="5" width="16" height="14" rx="2.5"/><path d="M4 10h16M4 14.5h16M10 10v9"/>`, waiting: `<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>`,
    inbox: `<path d="M4 13l2.5-7.5h11L20 13v5.5H4z"/><path d="M4 13h4.5l1.2 2.3h4.6l1.2-2.3H20"/>`, someday: `<path d="M19.5 14.5A8 8 0 0 1 9.5 4.5a8 8 0 1 0 10 10z"/>`,
    all: `<path d="M12 4l8 4.2-8 4.2-8-4.2zM4 12.2l8 4.2 8-4.2M4 16l8 4.2 8-4.2"/>`, libnew: `<path d="M5 5.5A1.5 1.5 0 0 1 6.5 4H19v13H6.5A1.5 1.5 0 0 0 5 18.5zM5 18.5A1.5 1.5 0 0 0 6.5 20H19v-3"/>`,
    libcard: `<rect x="4" y="4" width="7" height="7" rx="1.5"/><rect x="13" y="4" width="7" height="7" rx="1.5"/><rect x="4" y="13" width="7" height="7" rx="1.5"/><rect x="13" y="13" width="7" height="7" rx="1.5"/>`,
    done: `<rect x="4" y="4" width="16" height="16" rx="3.5"/><path d="M8.5 12.3l2.4 2.4 4.6-5"/>`,
    save: `<path d="M7 5l5 6.5L17 5M12 11.5V19M8 12.5h8M8 15.5h8"/>`, triage: `<path d="M12 4v5M12 9c0 4-6 3-6 8M12 9c0 4 6 3 6 8M3.5 14.5L6 17l2.5-2.5M15.5 14.5L18 17l2.5-2.5"/>`,
    read: `<path d="M7 4h10v16l-5-3.7L7 20z"/>`, shop: `<path d="M3.5 4.5h2.2l2 10.5h10l2-7.5H6.3"/><circle cx="9" cy="19" r="1.2"/><circle cx="16.5" cy="19" r="1.2"/>`,
    news: `<path d="M4 5h13v14H6a2 2 0 0 1-2-2zM17 9h3v8a2 2 0 0 1-2 2h-1M7.5 9h6M7.5 12.5h6M7.5 16h4"/>`, log: `<path d="M3 12h4l2.5-6 4.5 12 2.5-6H21"/>`,
    db: `<ellipse cx="12" cy="6.5" rx="7" ry="2.8"/><path d="M5 6.5v11c0 1.5 3.1 2.8 7 2.8s7-1.3 7-2.8v-11M5 12c0 1.5 3.1 2.8 7 2.8s7-1.3 7-2.8"/>`,
    home: `<path d="M4 11l8-7 8 7v9h-5.5v-6h-5v6H4z"/>`, map: `<path d="M4 6l5.3-2 5.4 2L20 4v14l-5.3 2-5.4-2L4 20zM9.3 4v14M14.7 6v14"/>`,
    plus: `<path d="M12 5v14M5 12h14"/>`, search: `<circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4-4"/>`, step: `<path d="M4 19h5v-5h5V9h5V4"/>`, close: `<path d="M6 6l12 12M18 6L6 18"/>`,
  };
  const icon = (k) => `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true">${ICONS[k] || ""}</svg>`;
  const SIDE_TABS = [["triage", "仕分け", () => 0], ["ai", "AIに答える・頼む", () => myTurn().length], ["read", "読む", () => S.readList.filter(isRead).length], ["shop", "買う", () => stockSoon().length], ["save", "節約", () => saveAlerts()], ["news", "ニュース", () => 0], ["log", "診断", () => checkBadge()], ["db", "データベース", () => 0], ["map", "タスク管理の地図", () => 0]];
  const SIDE_LINKS = [["https://www.notion.so/21162844acbe807ab4d9c9faa50d3f1b", "home", "ME のページ"], ["https://www.notion.so/3f662844acbe8183834dfcb4cff0883f", "map", "Notion運用マップ"]];
  const viewName = () => (S.tab === "today" ? navName(S.mev || "today") : S.tab === "db" && S.dbOpen ? S.dbOpen.name || "データベース" : S.tab === "ai" ? "AI" : SIDE_TABS.find(([k]) => k === S.tab)?.[1] || "今どこ");
  const sideWide = () => matchMedia("(min-width: 1000px)").matches;
  function renderSide() {
    $("#vname").textContent = viewName();
    const el = $("#side"); if (!el) return;
    const cnt = navCounts(); const loading = S.mode === "loading" && !S.tasks.length;
    const cur = (on) => (on ? ` aria-current="page"` : "");
    const late = meToday().some((t) => t.date && t.date < TODAY());
    el.innerHTML = `<div class="sdhead"><b>今どこ</b><button type="button" class="iconbtn sdclose" data-sideclose="1" aria-label="メニューを閉じる">${icon("close")}</button></div>
      <button type="button" class="btn pri sdadd" data-sideadd="1">${icon("plus")}新しく入れる</button>
      <div class="sdnav"><button type="button" data-search="1">${icon("search")}<span>探す</span></button><button type="button" data-split="">${icon("step")}<span>ひとつずつ進める</span></button></div>
      <h2>タスク</h2>
      <div class="sdnav">${NAV.map(([k, n]) => `<button type="button" data-mev="${k}" title="${esc(NAV_SUB[k] || "")}"${cur(S.tab === "today" && S.mev === k)}>${icon(k)}<span>${esc(n)}</span><small${k === "today" && late ? ` class="late"` : ""}>${loading ? "" : cnt[k] || ""}</small></button>`).join("")}</div>
      <h2>画面</h2>
      <div class="sdnav">${SIDE_TABS.map(([k, n, f]) => { const x = loading ? 0 : f(); return `<button type="button" data-tab="${k}"${cur(S.tab === k)}>${icon(k)}<span>${n}</span>${x ? `<small class="hot">${x}</small>` : ""}</button>`; }).join("")}</div>
      <h2>Notion</h2>
      <div class="sdnav">${SIDE_LINKS.map(([u, ic, n]) => `<button type="button" data-sidelink="${u}">${icon(ic)}<span>${n}</span></button>`).join("")}</div>`;
  }
  function openSide() { if (sideWide()) return; $("#side").classList.add("open"); $("#sideback").hidden = false; $("#sideopen").setAttribute("aria-expanded", "true"); }
  function closeSide() { const el = $("#side"); if (!el.classList.contains("open")) return; el.classList.remove("open"); $("#sideback").hidden = true; $("#sideopen").setAttribute("aria-expanded", "false"); }
  // サイドバーだけの操作（ほかのボタンはいつもの処理に任せる）。選んだら閉じる
  document.addEventListener("click", (e) => {
    if (e.target.id === "sideback") { closeSide(); return; }
    if (e.target.closest("#sideopen")) { openSide(); return; }
    const b = e.target.closest("#side button"); if (!b) return;
    const d = b.dataset;
    if (d.sideadd) openCapture();
    if (d.sidelink) openLink(d.sidelink);
    setTimeout(closeSide, 0);
  }, true);
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeSide(); });
