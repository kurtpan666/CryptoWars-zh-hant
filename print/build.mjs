// 由 src/ 的 Markdown 譯稿生成紙質書內文 PDF。用法見 README.md。
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import MarkdownIt from "markdown-it";
import * as mupdf from "mupdf";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const opt = (name) => {
  const i = args.indexOf(`--${name}`);
  return i < 0 ? undefined : args[i + 1];
};

const SRC = path.resolve(opt("src") ?? path.join(HERE, "..", "src"));
const config = JSON.parse(fs.readFileSync(path.join(HERE, "book.config.json"), "utf8"));
const layoutName = opt("layout") ?? config.layout;
const L = config.layouts[layoutName];
if (!L) throw new Error(`book.config.json 沒有版式「${layoutName}」`);
const vertical = L.writingMode.startsWith("vertical");
const cropMarks = config.cropMarks || args.includes("--marks");
const only = opt("only")?.split(",");

const OUT = path.join(HERE, "out");
fs.mkdirSync(OUT, { recursive: true });

// ---------- 譯稿讀入 ----------

const HAN = "\\p{Script=Han}，。、；：？！「」『』《》（）…—“”";
// 中西文之間的空格在譯稿中時有時無：一律刪去，間距交由 text-autospace 統一處理。
function normalizeSpacing(s) {
  return s
    .replace(new RegExp(`(?<=[${HAN}])[ \\u00a0\\u2003]+(?=[${HAN}A-Za-z0-9])`, "gu"), "")
    .replace(new RegExp(`(?<=[A-Za-z0-9.,%)])[ \\u00a0\\u2003]+(?=[${HAN}])`, "gu"), (m, i, all) =>
      /^\s*\d+\.$/.test(all.slice(all.lastIndexOf("\n", i) + 1, i)) ? m : "");
}

const md = new MarkdownIt({ html: true, breaks: false });
const esc = md.utils.escapeHtml;
const R = md.renderer.rules;
R.softbreak = () => "";
// 紙本不保留超連結，只留文字。
R.link_open = R.link_close = () => "";
R.text = (t, i) => {
  let s = esc(t[i].content);
  // 英文縮寫與所有格的撇號用西文字形。
  s = s.replace(/(?<=[A-Za-z])’(?=[A-Za-z])/g, '<span class="lat">’</span>');
  // 外文人名的間隔號不落在行首。
  s = s.replace(/\p{Script=Han}·/gu, '<span class="keep">$&</span>');
  if (vertical) s = s.replace(/(?<![\w.,\-–])\d{2}(?![\w.,\-–%])/g, '<span class="tcy">$&</span>');
  return s;
};
// 強調：書名號內的星號不再加樣式；西文用斜體；中文用著重號。
md.core.ruler.push("cjk_emphasis", (state) => {
  for (const b of state.tokens) {
    if (b.type !== "inline") continue;
    const c = b.children;
    const stack = [];
    c.forEach((t, i) => {
      if (t.type === "em_open") stack.push(i);
      if (t.type !== "em_close") return;
      const o = stack.pop();
      const inner = c.slice(o + 1, i).map((x) => x.content).join("");
      const inTitle = c.slice(0, o).map((x) => x.content).join("").endsWith("《");
      const cls = inTitle ? "title" : /\p{Script=Han}/u.test(inner) ? "dots" : "latin";
      c[o].attrSet("class", cls);
      if (cls === "latin") c[o].attrSet("lang", "en"); // 容許長書名在行末斷詞
    });
  }
});

// 段末至少留兩個漢字連同標點，避免末行只剩一字。
md.core.ruler.push("no_runt", (state) => {
  for (const [i, b] of state.tokens.entries()) {
    if (state.tokens[i - 1]?.type !== "paragraph_open") continue;
    const last = b.type === "inline" && b.children.at(-1);
    if (!last || last.type !== "text") continue;
    const m = /\p{Script=Han}{2}[。！？；：，、」』）》”…—]*$/u.exec(last.content);
    if (!m || m.index === 0) continue;
    last.content = last.content.slice(0, m.index);
    const t = new state.Token("html_inline", "", 0);
    t.content = `<span class="keep">${m[0]}</span>`;
    b.children.push(t);
  }
});

const summary = fs.readFileSync(path.join(SRC, "SUMMARY.md"), "utf8");
const order = [...summary.matchAll(/\]\((?:\.\/)?([^)]+\.md)\)/g)].map((m) => m[1]);

const CN = ["", "一", "二", "三", "四", "五", "六", "七", "八", "九", "十"];
function load(file) {
  const m = /^(\d+)(?:\.(\d+))?-/.exec(file);
  let text = fs.readFileSync(path.join(SRC, file), "utf8").replace(/\r/g, "");
  const h = /^#\s+(.+)$/m.exec(text);
  const title = normalizeSpacing(h[1].trim());
  text = text.replace(h[0], "");
  // 各章首頁的站內導覽清單只供網頁使用。
  text = text.replace(/^- \[[^\]]*\]\([^)]*\.md\)\s*$/gm, "");
  // 引文符號前後補空行，避免與正文黏連。
  text = normalizeSpacing(text).replace(/^(>.*)\n(?!>|\n)/gm, "$1\n\n");
  return { file, chap: +m[1], sec: m[2] ? +m[2] : 0, title, text: text.trim() };
}
let docs = order.filter((f) => f !== "0-book-info.md").map(load);
if (only) docs = docs.filter((d) => only.some((o) => d.file.startsWith(o)));

// ---------- 組成 HTML ----------

const inline = (s) => md.renderInline(s);
const plain = (s) => s.replace(/[*_`]/g, "");
const tidy = (html) =>
  html
    .replace(/<p style="text-align: right;">/g, '<p class="signature">')
    .replace(/<table>[\s\S]*?<\/table>/g, (t) =>
      // 表格內以「- 」起首的各項改為真正的分行項目。
      t.replace(/<td[^>]*>([\s\S]*?)<\/td>/g, (_, c) => {
        const items = c.split(/<br\s*\/?>/).map((x) => x.trim()).filter(Boolean);
        return "<td>" + items.map((x) => (/^- ?/.test(x) ? `<p class="item">${x.replace(/^- ?/, "")}</p>` : x)).join("") + "</td>";
      }));

function splitTitle(t) {
  const i = t.indexOf("：");
  return i < 0 ? [t] : [t.slice(0, i), t.slice(i + 1)];
}

// 章首題詞：緊接章題的引文，末段粗體為出處。
function takeEpigraph(text) {
  const m = /^(?:>.*(?:\n|$))+(?:\n+(?:>.*(?:\n|$))+)*/.exec(text);
  if (!m) return ["", text];
  let html = md.render(m[0]).replace(/<\/?blockquote>/g, "");
  html = html.replace(/<p><strong>([\s\S]*?)<\/strong><\/p>/g, '<p class="source">$1</p>');
  return [`<div class="epigraph">${html}</div>`, text.slice(m[0].length)];
}

const toc = [];
let body = "";
for (const d of docs) {
  const id = "s" + d.file.replace(/\.md$/, "").replace(/[^\w]/g, "-");
  const running = esc(plain(d.title));
  if (d.sec) {
    const no = d.chap <= 8 ? `${d.chap}.${d.sec}` : "";
    toc.push({ id, file: d.file, level: 2, no, title: d.title });
    body += `<section class="sec"><h2 id="${id}">${no ? `<span class="no">${no}</span>` : ""}${inline(d.title)}</h2>\n${tidy(md.render(d.text.replace(/^## /gm, "### ")))}</section>\n`;
    continue;
  }
  if (d.file === "0-preface.md") {
    toc.push({ id, file: d.file, level: 1, no: "", title: d.title, front: true });
    d.html = `<section class="plain front"><h1 id="${id}" data-run="${running}">${inline(d.title)}</h1>\n${tidy(md.render(d.text))}</section>\n`;
    continue;
  }
  const no = d.chap >= 1 && d.chap <= 8 ? `第${CN[d.chap]}章` : "";
  const [main, sub] = splitTitle(d.title);
  const [epi, rest] = takeEpigraph(d.text);
  toc.push({ id, file: d.file, level: 1, no, title: d.title });
  body += `<section class="opener"><h1 id="${id}" data-run="${running}">${no ? `<span class="no">${no}</span>` : ""}<span class="main">${inline(main)}</span>${sub ? `<span class="sub">${inline(sub)}</span>` : ""}</h1>${epi}</section>\n`;
  if (rest.trim()) body += `<section class="sec">${tidy(md.render(rest))}</section>\n`;
}
const preface = docs.find((d) => d.html)?.html ?? "";

const M = config.meta;
const about = /## 關於作者\n+([\s\S]*?)\n+---/.exec(fs.readFileSync(path.join(SRC, "0-book-info.md"), "utf8"))[1];
const front = (pages) => `
<section class="half"><p>${esc(M.title)}</p></section>
<section class="blank"></section>
<section class="titlepage">
<p class="t">${esc(M.title)}</p><p class="s">${esc(M.subtitle)}</p><p class="s2">${esc(M.subtitle2)}</p>
<p class="o">${esc(M.originalTitle)}</p>
<p class="a">${esc(M.author)}<span>著</span></p><p class="a">${esc(M.translator)}<span>譯</span></p>
</section>
<section class="colophon"><dl>${M.colophon.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join("")}</dl>
<p>${esc(M.rightsNotice)}</p><p class="en">Original English edition: <em class="latin">${esc(M.originalTitle)}</em>, ${esc(M.author)}, CRC Press.</p></section>
<nav class="toc" role="doc-toc"><h1 data-run="目錄">目錄</h1>
${toc.map((t) => `<p class="l${t.level}">${pages ? "<span class=\"row\">" : `<a class="row" href="#${t.id}">`}<span class="no">${t.no}</span><span class="tt">${inline(t.title)}</span><span class="pg">${pages?.get(t.id) ?? "0"}</span>${pages ? "</span>" : "</a>"}</p>`).join("\n")}
</nav>`;
const back = `<section class="plain about"><h1 data-run="關於作者">關於作者</h1>${md.render(normalizeSpacing(about))}</section>`;

// ---------- 版面參數 ----------

const mm = (pt) => (pt * 25.4) / 72;
const measure = mm(L.bodySizePt) * L.charsPerLine;
const depth = mm(L.leadingPt) * L.linesPerPage;
const [areaW, areaH] = vertical ? [depth, measure] : [measure, depth];
const outer = L.trimWidthMm - L.marginInnerMm - areaW;
const bottom = L.trimHeightMm - L.marginTopMm - areaH;
if (outer < 10 || bottom < 12) throw new Error(`版心過大：外邊距 ${outer.toFixed(1)} mm，地腳 ${bottom.toFixed(1)} mm`);
// 直排書右翻：單數頁在左，訂口在其右側。
const [recto, verso] = vertical ? ["left", "right"] : ["right", "left"];
const margins = (side) => {
  const innerOnLeft = side === "right";
  const [l, r] = innerOnLeft ? [L.marginInnerMm, outer] : [outer, L.marginInnerMm];
  // 內側取整至 0.01 mm，尾差歸底邊，以免末行溢出。
  return `${L.marginTopMm}mm ${(r - 0.01).toFixed(3)}mm ${(bottom - 0.05).toFixed(3)}mm ${(l - 0.01).toFixed(3)}mm`;
};
const vars = `
:root { --op: ${vertical ? 1 : 4}; --ep: ${vertical ? 1 : 2}; --fs: ${L.bodySizePt}pt; --ld: ${L.leadingPt}pt; writing-mode: ${L.writingMode}; }
@page { size: ${L.trimWidthMm}mm ${L.trimHeightMm}mm; ${cropMarks ? `marks: crop cross; bleed: ${config.bleedMm}mm;` : ""} }
@page :left { margin: ${margins("left")}; }
@page :right { margin: ${margins("right")}; }
.recto { break-before: ${recto}; }
.half, .titlepage, .toc, .plain, .opener { break-before: ${recto}; }
.colophon, .blank { break-before: ${verso}; }
@page :${verso} { @top-${verso} { content: "${M.title}"; } @bottom-${verso} { content: counter(page); } }
@page :${recto} { @top-${recto} { content: string(run); } @bottom-${recto} { content: counter(page); } }
@page front:${verso} { @top-${verso} { content: "${M.title}"; } @bottom-${verso} { content: counter(page, lower-roman); } }
@page front:${recto} { @top-${recto} { content: string(run); } @bottom-${recto} { content: counter(page, lower-roman); } }
@page :blank, front:blank { @top-left { content: none } @top-right { content: none } @bottom-left { content: none } @bottom-right { content: none } }
@page bare { @top-left { content: none } @top-right { content: none } @bottom-left { content: none } @bottom-right { content: none } }
`;

const html = (pages) => `<!DOCTYPE html>
<html lang="zh-Hant-HK" class="${vertical ? "v" : "h"}"><head><meta charset="utf-8"><title>${M.title}</title>
<style>${vars}</style><link rel="stylesheet" href="book.css"></head>
<body>${front(pages)}${preface}${body.replace('class="opener"', 'class="opener first"')}${back}</body></html>`;
// Vivliostyle 以 HTML 所在目錄為根，樣式與字體須在其下，故輸出於本目錄。
const page = path.join(HERE, `book.${layoutName}.html`);


const pdf = path.join(OUT, `${opt("name") ?? `book-${layoutName}`}.pdf`);
console.log(`${layoutName}：版心 ${areaW.toFixed(1)} x ${areaH.toFixed(1)} mm，天頭 ${L.marginTopMm}，地腳 ${bottom.toFixed(1)}，訂口 ${L.marginInnerMm}，切口 ${outer.toFixed(1)} mm`);

function render(pages) {
  fs.writeFileSync(page, html(pages));
  const browser = process.env.CHROMIUM_PATH;
  execFileSync(path.join(HERE, "node_modules/.bin/vivliostyle"),
    ["build", page, "--single-doc", "-o", pdf, "--cmyk", "--timeout", "1800",
      "--reading-progression", vertical ? "rtl" : "ltr", ...(browser ? ["--executable-browser", browser] : [])],
    { stdio: "inherit", cwd: HERE });
}

const ROMAN = [[10, "x"], [9, "ix"], [5, "v"], [4, "iv"], [1, "i"]];
const roman = (n) => ROMAN.reduce((r, [v, s]) => { while (n >= v) { r += s; n -= v; } return r; }, "");

// 目錄頁碼：先排一次，由目錄連結讀出各標題所在頁，再填入頁碼重排。
// 第二次不帶連結，成品 PDF 不含互動元素。
function readTocPages() {
  const doc = mupdf.Document.openDocument(fs.readFileSync(pdf), "application/pdf");
  const at = [];
  for (let i = 0; i < doc.countPages() && at.length < toc.length; i++) {
    const links = doc.loadPage(i).getLinks().map((l) => ({ y: l.getBounds()[1], x: l.getBounds()[2], to: doc.resolveLink(l) }));
    links.sort((a, b) => (vertical ? b.x - a.x : a.y - b.y));
    // 折行的目錄項會有多個連結框，指向同一頁同一標題。
    at.push(...links.map((l) => l.to));
  }
  if (at.length !== toc.length) throw new Error(`目錄連結 ${at.length} 個，與目錄項 ${toc.length} 個不符`);
  const first = at[toc.findIndex((t) => !t.front)];
  return {
    labels: new Map(toc.map((t, i) => [t.id, t.front ? roman(at[i] + 1) : String(at[i] - first + 1)])),
    starts: toc.map((t, i) => ({ file: t.file, page: at[i] })),
  };
}

// 樣張：由全書抽出 book.config.json 的 sample 所列各篇，按對頁取整。
function makeSample(starts) {
  const doc = mupdf.Document.openDocument(fs.readFileSync(pdf), "application/pdf").asPDF();
  const total = doc.countPages();
  const pick = new Set();
  for (let i = 0; i < starts[1].page; i++) pick.add(i);
  starts.forEach((s, i) => {
    const rule = config.sample.find((r) => s.file.startsWith(r.file));
    if (!rule) return;
    const end = Math.min(starts[i + 1]?.page ?? total, s.page + (rule.maxPages ?? 999));
    // 頁序由 0 起，單數頁（recto）為偶數索引：對頁是（奇，偶）。
    for (let p = s.page % 2 ? s.page : s.page - 1; p < end || p % 2; p++) pick.add(p);
  });
  const out = new mupdf.PDFDocument();
  [...pick].filter((p) => p < total).sort((a, b) => a - b).forEach((p) => out.graftPage(-1, doc, p));
  if (vertical) out.getTrailer().get("Root").put("ViewerPreferences", out.addObject({ Direction: out.newName("R2L") }));
  const file = pdf.replace(/book-/, "sample-");
  fs.writeFileSync(file, out.saveToBuffer("garbage=4,compress").asUint8Array());
  console.log(file);
}

if (args.includes("--html")) fs.writeFileSync(page, html(null));
else {
  render(null);
  const { labels, starts } = readTocPages();
  render(labels);
  console.log(pdf);
  if (args.includes("--sample")) makeSample(starts);
}
