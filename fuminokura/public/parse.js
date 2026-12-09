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

  // ---------- ショートカット「Kindleを取り込む」の中身 ----------
  // ショートカットの「Webページ上でJavaScriptを実行」に貼るコード。Safari で開いた read.amazon.co.jp/notebook の中で動き、
  // 本ごとにハイライトを読んで Worker（/api/kindle-sync）へ送る。Amazon のログインは Safari の中だけで、文の蔵には渡らない。
  // budgetSec を過ぎたら、次の本に進まずに止める（もう一度押すと、入った分は外して続きから入る）
  function kindleShortcutCode(syncUrl, token, budgetSec = 50) {
    const body = `
const S=${JSON.stringify(syncUrl)},K=${JSON.stringify(token)},LIMIT=${Number(budgetSec) * 1000};
const t0=Date.now(),o=location.origin,q=(d,s)=>d.querySelector(s),T=(e)=>(e?e.textContent:"").replace(/\\s+/g," ").trim();
const done=(m)=>{try{completion(m)}catch(_){alert(m)}};
if(!/^read\\.amazon\\./.test(location.hostname)){done("Kindle の「メモとハイライト」（read.amazon.co.jp/notebook）を Safari で開いてから、共有 →「Kindleを取り込む」を押してください");return;}
const get=async(u)=>{const r=await fetch(u,{credentials:"include"});if(!r.ok)throw new Error("Amazon HTTP "+r.status);return new DOMParser().parseFromString(await r.text(),"text/html")};
const post=async(b)=>{const r=await fetch(S,{method:"POST",headers:{"Content-Type":"text/plain"},body:JSON.stringify(b)});const d=await r.json().catch(()=>({}));if(!r.ok)throw new Error(d.error||"文の蔵 HTTP "+r.status);return d};
const lines=[];let added=0,dup=0,made=0,left=0;
try{
const lib=await get(o+"/notebook");
const books=[...lib.querySelectorAll(".kp-notebook-library-each-book")].map(b=>({asin:b.id,title:T(q(b,"h2")),author:T(q(b,"p")),cover:(q(b,"img")||{}).src||""})).filter(b=>b.asin&&b.title);
if(!books.length)throw new Error("本が見つかりません。Safari で Amazon にログインしていますか？");
for(let i=0;i<books.length;i++){
if(Date.now()-t0>LIMIT){left=books.length-i;break;}
const b=books[i],items=[];let u=o+"/notebook?asin="+encodeURIComponent(b.asin)+"&contentLimitState=&";
for(let k=0;k<80&&u;k++){const d=await get(u);
for(const r of d.querySelectorAll(".a-row.a-spacing-base")){const t=T(q(r,"#highlight")),m=T(q(r,"#note")),h=T(q(r,"#annotationHighlightHeader"))||T(q(r,"#annotationNoteHeader")),l=(q(r,"#kp-annotation-location")||{}).value||"";if(t)items.push({text:t,note:m,header:h,loc:l})}
const nx=(q(d,".kp-notebook-annotations-next-page-start")||{}).value,cl=(q(d,".kp-notebook-content-limit-state")||{}).value||"";
u=nx?o+"/notebook?asin="+encodeURIComponent(b.asin)+"&token="+encodeURIComponent(nx)+"&contentLimitState="+encodeURIComponent(cl):""}
if(!items.length)continue;
let cur=items,res=await post({v:1,token:K,book:b,items:cur}),a=res.added;const cr=!!res.created,dp=res.dup||0;
while(res.pending&&res.pending.length){cur=res.pending.map(j=>cur[j]);res=await post({v:1,token:K,bookId:res.bookId,book:b,items:cur});a+=res.added}
added+=a;dup+=dp;if(cr)made++;if(a||cr)lines.push("『"+(res.title||b.title)+"』"+a+"件"+(cr?"（本棚に足しました）":""))}
let msg=added?"✓ "+added+"件を入れました":"新しい線はありませんでした";
if(dup)msg+="（登録済み "+dup+"件は外しました）";
if(lines.length)msg+="\\n"+lines.join("\\n");
if(left)msg+="\\n時間切れで残り"+left+"冊。もう一度押すと続きから入ります";
done(msg);
}catch(e){done("うまくいきませんでした："+e.message+"\\nもう一度押すと、入った分は外して続きから入ります")}`;
    return `(async()=>{${body}\n})();`;
  }

  root.FumiParse = { norm, toHalf, splitAmazonTitle, matchAuthor, matchBook, kindleMeta, sameHighlight, dedupe, byPlace, pageFromText, sentences, joinSelected, kindleShortcutCode };
})(typeof window !== "undefined" ? window : globalThis);
