// 文の蔵：文字の読み取り（Kindle の見出し・書名の照合・付箋のページの文の区切り・重複の判定）。
// 画面と Notion に依存しないので、画面（app.js）・Worker（src/worker.js）・テスト のどれからも使う。
(function (root) {
  const toHalf = (s) => String(s || "").replace(/[０-９]/g, (d) => String.fromCharCode(d.charCodeAt(0) - 0xfee0));
  // 空白・かっこ・句読点の違いは無視して比べる
  const norm = (s) => String(s || "").normalize("NFKC").replace(/[\s　「」『』（）()【】［］\[\]・、。,.!！?？"'“”‘’…―ー\-–—]/g, "").toLowerCase();

  // ---------- 本 ----------
  // Amazon の書名「海辺のカフカ（上） (新潮文庫)」→ 書名と出版社（文庫・新書のかっこだけ外す）
  function splitAmazonTitle(raw) {
    let title = String(raw || "").replace(/\s+/g, " ").trim();
    let publisher = "";
    const m = title.match(/^(.*?)\s*[(（]([^()（）]*(?:文庫|新書|選書|ブックス|BOOKS|BUNKO|Bunko))[)）]\s*$/i);
    if (m) { title = m[1].trim(); publisher = m[2].trim(); }
    return { title, publisher };
  }

  // 「著者: 村上春樹」を、本棚にある書き方（「村上　春樹」）に合わせる。無ければそのまま
  function matchAuthor(authors, raw) {
    const a = String(raw || "").replace(/^(?:著者|by)\s*[:：]?\s*/i, "").replace(/\s*[,、].*$/, "").trim();
    if (!a) return "";
    const k = norm(a);
    return (authors || []).find((x) => norm(x) === k) || a;
  }

  // 書名で本棚の本を探す。まず同じ書名、無ければ片方がもう片方を含むもの（3文字以上）
  function matchBook(books, title) {
    const k = norm(title);
    if (!k) return null;
    return books.find((b) => norm(b.title) === k)
      || books.find((b) => { const n = norm(b.title); return n.length >= 3 && k.length >= 3 && (k.includes(n) || n.includes(k)); })
      || null;
  }

  // ---------- Kindle ----------
  // 「黄色のハイライト | 位置: 1,234」「ページ: 12」からページ・位置を取る
  function kindleMeta(header, loc) {
    const h = toHalf(header);
    const pm = h.match(/(?:ページ|page)\s*[:：]?\s*([0-9,]+)/i);
    const page = pm ? Number(pm[1].replace(/,/g, "")) : null;
    const lm = h.match(/(?:位置|location)(?:\s*No\.?)?\s*[:：]?\s*([0-9,\-–]+)/i);
    const l = toHalf(String(loc || "").trim()) || (lm ? lm[1] : "");
    return { page: Number.isInteger(page) && page >= 0 ? page : null, loc: l.replace(/,/g, "") };
  }

  // 重複の判定：同じ本で、引用の文が同じなら同じもの。Kindle どうしは位置も見る（位置が両方あって違えば別もの）
  function sameHighlight(a, b) {
    if (norm(a.text) !== norm(b.text)) return false;
    const la = String(a.loc || "");
    const lb = String(b.loc || "");
    return !la || !lb || la === lb;
  }

  // 受け取った線のうち、登録済み（have）と、受け取った中での重複を外す。返すのは { fresh, dup }
  function dedupe(have, items) {
    const fresh = [];
    let dup = 0;
    for (const it of items) {
      if (!norm(it.text)) continue;
      if (have.some((h) => sameHighlight(h, it)) || fresh.some((f) => sameHighlight(f, it))) { dup++; continue; }
      fresh.push(it);
    }
    return { fresh, dup };
  }

  // ページ（位置）順に並べる。ページの無いものは位置の順で後ろへ
  function byPlace(a, b) {
    const pa = a.page ?? Infinity;
    const pb = b.page ?? Infinity;
    if (pa !== pb) return pa - pb;
    const la = parseInt(a.loc, 10);
    const lb = parseInt(b.loc, 10);
    if (Number.isFinite(la) && Number.isFinite(lb) && la !== lb) return la - lb;
    if (Number.isFinite(la) !== Number.isFinite(lb)) return Number.isFinite(la) ? -1 : 1;
    return String(a.date || "").localeCompare(String(b.date || ""));
  }

  // ---------- 付箋のページの文 ----------
  // 「画像からテキストを抽出」の文は、印刷の1行ごとに改行が入る。空行・字下げ・かぎかっこで段落を分け、ほかの改行はつなぐ。
  // 数字だけの行（ノンブル）はページ番号として取り出す
  function pageFromText(raw) {
    const lines = String(raw || "").replace(/\r\n?/g, "\n").split("\n");
    const paragraphs = [];
    let cur = "";
    let page = null;
    const flush = () => { if (cur.trim()) paragraphs.push(cur.trim()); cur = ""; };
    for (const line of lines) {
      const t = line.replace(/\s+$/, "");
      if (!t.trim()) { flush(); continue; }
      if (/^\s*[0-9０-９]{1,4}\s*$/.test(t)) {
        if (page == null) page = Number(toHalf(t.trim()));
        continue;
      }
      if (/^[　「『（]/.test(t) || /^ {1,}\S/.test(t)) flush();
      const piece = t.trim();
      cur = cur && /[A-Za-z0-9]$/.test(cur) && /^[A-Za-z0-9]/.test(piece) ? `${cur} ${piece}` : cur + piece;
    }
    flush();
    return { paragraphs, page };
  }

  // 1段落を文に分ける。閉じかっこは前の文に付ける
  function sentences(p) {
    return (String(p).match(/[^。！？!?]*(?:[。！？!?]+[」』）)]*|$)/g) || []).filter((s) => s.trim());
  }

  // 押して選んだ文（"段落:文" の集まり）を、続いているものごとに1つの線にまとめる。
  // 段落をまたいで続いているもの（前の段落の最後の文と次の段落の最初の文）もつなげる
  function joinSelected(paragraphs, selected) {
    const groups = [];
    let cur = null;
    let prevKey = null;
    paragraphs.forEach((p, pi) => {
      const ss = sentences(p);
      ss.forEach((s, si) => {
        const key = `${pi}:${si}`;
        if (!selected.has(key)) { cur = null; prevKey = key; return; }
        if (cur && prevKey && selected.has(prevKey)) cur.text += s.trim();
        else { cur = { key, text: s.trim() }; groups.push(cur); }
        prevKey = key;
      });
    });
    return groups;
  }

  // ---------- 貼り付け（予備の入口） ----------
  // 「メモとハイライト」（read.amazon.co.jp/notebook）のコピーや My Clippings.txt を読む
  // 「書名 (著者)」を分ける（My Clippings.txt の1行目）
  function splitTitle(line) {
    const s = String(line || "").replace(/^\uFEFF/, "").trim();
    const m = s.match(/^(.*?)\s*[(（]([^()（）]+)[)）]\s*$/);
    return m ? { title: m[1].trim(), author: m[2].trim() } : { title: s, author: "" };
  }

  const locOf = (s) => ((s.match(/(?:位置\s*(?:No\.?)?|Location)\s*[:：]?\s*([\d,]+(?:\s*[-–]\s*[\d,]+)?)/i) || [])[1] || "").replace(/\s/g, "");
  const pageOf = (s) => {
    const m = s.match(/(?:ページ|page)\s*[:：]?\s*(\d+)/i) || s.match(/(\d+)\s*ページ/);
    return m ? Number(m[1]) : null;
  };

  // My Clippings.txt：「==========」で区切られ、1行目が書名、2行目が種類と位置
  function parseClippings(t) {
    const books = new Map();
    for (const block of t.split(/^={6,}\s*$/m)) {
      const lines = block.split("\n").map((s) => s.trim()).filter(Boolean);
      if (lines.length < 2) continue;
      const meta = lines[1];
      const body = lines.slice(2).join("\n").trim();
      if (!body || /ブックマーク|bookmark/i.test(meta)) continue;
      const { title, author } = splitTitle(lines[0]);
      if (!books.has(title)) books.set(title, { title, author, items: [] });
      const items = books.get(title).items;
      const isNote = /メモ|note/i.test(meta) && !/ハイライト|highlight/i.test(meta);
      if (isNote) {
        const prev = items[items.length - 1];
        if (prev) prev.memo = prev.memo ? `${prev.memo}\n${body}` : body;
        continue;
      }
      items.push({ text: body.replace(/\s*\n\s*/g, " "), page: pageOf(meta), loc: locOf(meta), memo: "" });
    }
    return [...books.values()].filter((b) => b.items.length);
  }

  // メモとハイライト（Web・アプリ）：「黄色のハイライト | 位置: 123」の行のあとに本文、「メモ: …」が続く
  const HEAD = /^(?:.{0,12}ハイライト.{0,12}|.{0,16}highlight.{0,8})\s*(?:[|｜\-–·•]|$)/i;
  const NOTE_HEAD = /^(?:メモ|note)\s*(?:[|｜\-–·•]|$)/i;
  const NOTE_LINE = /^(?:メモ|note)\s*[:：]\s*(.*)$/i;
  const NOISE = /^(?:オプション|options?|エクスポート|export|検索|search|メモとハイライト|your notes and highlights|ハイライトを\d+件|\d+\s*件のハイライト|\d+\s*highlights?|最終アクセス日|last accessed)/i;

  function parseNotebook(t) {
    const lines = t.split("\n").map((s) => s.trim());
    const items = [];
    let cur = null;
    let mode = null; // "hl" | "note"
    let title = "";
    const close = () => { if (cur && cur.text.trim()) items.push(cur); cur = null; };
    for (const line of lines) {
      if (!line) continue;
      if (HEAD.test(line) && /位置|ページ|location|page|\|/i.test(line)) {
        close();
        cur = { text: "", page: pageOf(line), loc: locOf(line), memo: "" };
        mode = "hl";
        continue;
      }
      if (NOTE_HEAD.test(line) && /位置|ページ|location|page|\|/i.test(line)) { mode = "note"; continue; }
      const note = line.match(NOTE_LINE);
      if (note) {
        const target = cur || items[items.length - 1];
        if (target && note[1]) target.memo = target.memo ? `${target.memo}\n${note[1]}` : note[1];
        if (cur || items.length) mode = "note";
        continue;
      }
      if (!cur && mode === null) {
        if (!title && !NOISE.test(line)) title = line;
        continue;
      }
      if (mode === "note") {
        const target = cur || items[items.length - 1];
        if (target) target.memo = target.memo ? `${target.memo}\n${line}` : line;
        continue;
      }
      if (cur) cur.text = cur.text ? `${cur.text} ${line}` : line;
    }
    close();
    return items.length ? [{ title, author: "", items }] : [];
  }

  // 見出しが無い貼り付けは、空行で区切った塊を1つずつハイライトにする
  function parseBlocks(t) {
    const items = t.split(/\n\s*\n/).map((b) => b.replace(/\s*\n\s*/g, " ").trim()).filter((b) => b.length >= 4)
      .map((b) => ({ text: b, page: null, loc: "", memo: "" }));
    return items.length ? [{ title: "", author: "", items }] : [];
  }

  function parseKindle(raw) {
    const t = String(raw || "").replace(/\r\n?/g, "\n").replace(/ /g, " ");
    if (!t.trim()) return [];
    if (/^={6,}\s*$/m.test(t)) {
      const c = parseClippings(t);
      if (c.length) return c;
    }
    const n = parseNotebook(t);
    return n.length ? n : parseBlocks(t);
  }


  // ---------- ショートカット「Kindleを取り込む」の中身 ----------
  // ショートカットの「Webページ上でJavaScriptを実行」に貼るコード。Safari で開いた read.amazon.co.jp/notebook の中で動き、
  // 本ごとにハイライトを読んで Worker（/api/kindle-sync）へ送る。Amazon のログインは Safari の中だけで、文の蔵には渡らない。
  // ショートカットは結果を短い時間で返さないと打ち切られる（completion の時間切れ）ので、最初に「始めました」と返し、
  // 進み具合と結果は Amazon のページの下に出す（このタブは開いたままにする）。
  // budgetSec を過ぎたら、次の本に進まずに止める（もう一度押すと、入った分は外して続きから入る）
  function kindleShortcutCode(syncUrl, token, budgetSec = 600) {
    const body = `
const S=${JSON.stringify(syncUrl)},K=${JSON.stringify(token)},LIMIT=${Number(budgetSec) * 1000},H=S.replace(/\\/api\\/.*$/,"/");
const t0=Date.now(),o=location.origin,q=(d,s)=>d.querySelector(s),T=(e)=>(e?e.textContent:"").replace(/\\s+/g," ").trim(),E=(s)=>String(s).replace(/[&<>]/g,(c)=>({"&":"&amp;","<":"&lt;",">":"&gt;"}[c]));
let told=false,box=null;
const tell=(m)=>{if(told)return;told=true;try{completion(m)}catch(_){}};
const show=(m,fin)=>{try{if(!box){box=document.createElement("div");box.style.cssText="position:fixed;left:12px;right:12px;bottom:24px;z-index:2147483647;background:#2f5d4a;color:#fff;padding:14px 16px;border-radius:14px;font:15px/1.6 -apple-system,sans-serif;box-shadow:0 8px 30px rgba(0,0,0,.3);max-height:60vh;overflow:auto";document.body.appendChild(box)}
box.innerHTML="<b>文の蔵</b>　"+E(m).replace(/\\n/g,"<br>")+(fin?"<p style='margin:10px 0 0'><a href='"+H+"' style='color:#fff;font-weight:700'>文の蔵を開く →</a>　<a href='#' id='fumi-x' style='color:#d7ebe0'>閉じる</a></p>":"");
if(fin){const x=document.getElementById("fumi-x");if(x)x.onclick=(e)=>{e.preventDefault();box.remove()}}}catch(_){}};
if(!/^read\\.amazon\\./.test(location.hostname)){const m="Kindle の「メモとハイライト」（read.amazon.co.jp/notebook）を Safari で開いてから、共有 →「Kindleを取り込む」を押してください";show(m,true);tell(m);return;}
const get=async(u)=>{const r=await fetch(u,{credentials:"include"});if(!r.ok)throw new Error("Amazon HTTP "+r.status);return new DOMParser().parseFromString(await r.text(),"text/html")};
const post=async(b)=>{const r=await fetch(S,{method:"POST",headers:{"Content-Type":"text/plain"},body:JSON.stringify(b)});const d=await r.json().catch(()=>({}));if(!r.ok)throw new Error(d.error||"文の蔵 HTTP "+r.status);return d};
const rows=(d)=>{const out=[];for(const r of d.querySelectorAll(".a-row.a-spacing-base")){const t=T(q(r,"#highlight")),m=T(q(r,"#note")),h=T(q(r,"#annotationHighlightHeader"))||T(q(r,"#annotationNoteHeader")),l=(q(r,"#kp-annotation-location")||{}).value||"";if(t)out.push({text:t,note:m,header:h,loc:l})}return out};
const send=async(book,items)=>{let cur=items,res=await post({v:1,token:K,book,items:cur}),a=res.added;const cr=!!res.created,dp=res.dup||0;
while(res.pending&&res.pending.length){cur=res.pending.map(j=>cur[j]);res=await post({v:1,token:K,bookId:res.bookId,book,items:cur});a+=res.added}
return{a,cr,dp,title:res.title||book.title}};
tell("取り込みを始めました。Safari の画面の下に進み具合が出ます。このタブは開いたままにしてください");
show("本の一覧を読んでいます…");
const lines=[];let added=0,dup=0,made=0,left=0;
try{
const lib=await get(o+"/notebook");
const books=[...lib.querySelectorAll(".kp-notebook-library-each-book")].map(b=>({asin:b.id,title:T(q(b,"h2")),author:T(q(b,"p")),cover:(q(b,"img")||{}).src||""})).filter(b=>b.asin&&b.title);
if(!books.length){
const own=rows(document),bt=T(q(document,"h3.kp-notebook-metadata"))||T(q(document,"h3")),ba=T(q(document,"p.kp-notebook-metadata"))||"";
if(!own.length||!bt)throw new Error("本が見つかりません。Safari で Amazon にログインしていますか？（1冊ぶんの線が開いているときは、その本だけ送れます）");
show("開いている1冊を入れています…");
const r=await send({title:bt,author:ba},own);
show((r.a?"✓ 開いている1冊に "+r.a+"件を入れました":"新しい線はありませんでした")+(r.dp?"（登録済み "+r.dp+"件は外しました）":"")+"\\n『"+r.title+"』",true);return;
}
for(let i=0;i<books.length;i++){
if(Date.now()-t0>LIMIT){left=books.length-i;break;}
const b=books[i],n=(i+1)+"/"+books.length+" 『"+b.title+"』",items=[];show(n+" を読んでいます…\\n（入れた "+added+"件）");
let u=o+"/notebook?asin="+encodeURIComponent(b.asin)+"&contentLimitState=&";
for(let k=0;k<80&&u;k++){const d=await get(u);items.push(...rows(d));
const nx=(q(d,".kp-notebook-annotations-next-page-start")||{}).value,cl=(q(d,".kp-notebook-content-limit-state")||{}).value||"";
u=nx?o+"/notebook?asin="+encodeURIComponent(b.asin)+"&token="+encodeURIComponent(nx)+"&contentLimitState="+encodeURIComponent(cl):""}
if(!items.length)continue;
show(n+" "+items.length+"件を入れています…");
const r=await send(b,items);
added+=r.a;dup+=r.dp;if(r.cr)made++;if(r.a||r.cr)lines.push("『"+r.title+"』"+r.a+"件"+(r.cr?"（本棚に足しました）":""))}
let msg=added?"✓ "+added+"件を入れました":"新しい線はありませんでした";
if(dup)msg+="（登録済み "+dup+"件は外しました）";
if(lines.length)msg+="\\n"+lines.join("\\n");
if(left)msg+="\\n時間切れで残り"+left+"冊。もう一度押すと続きから入ります";
show(msg,true);
}catch(e){show("うまくいきませんでした："+e.message+"\\nもう一度押すと、入った分は外して続きから入ります",true)}`;
    return `(async()=>{${body}\n})();`;
  }

  root.FumiParse = { parseKindle, norm, toHalf, splitAmazonTitle, matchAuthor, matchBook, kindleMeta, sameHighlight, dedupe, byPlace, pageFromText, sentences, joinSelected, kindleShortcutCode };
})(typeof window !== "undefined" ? window : globalThis);
