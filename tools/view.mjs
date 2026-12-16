// Edge（なければ Chrome）でページを開き、表示を調べます。Node.js 22 以降。
// 使い方：node tools/view.mjs [画像の保存先フォルダ]
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const outDir = process.argv[2] && resolve(process.argv[2]);
const widths = [375, 768, 1200];
const errors = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = [
  process.env.BROWSER_PATH,
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "C:/Program Files/Microsoft/Edge/Application/msedge.exe",
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
].find((p) => p && existsSync(p));
if (!browser) throw new Error("ブラウザーが見つかりません。環境変数 BROWSER_PATH で指定してください。");

const profile = mkdtempSync(join(tmpdir(), "nbz-view-"));
const child = spawn(browser, [
  "--headless=new", "--remote-debugging-port=0", "--no-first-run", "--hide-scrollbars",
  `--user-data-dir=${profile}`, "about:blank",
], { stdio: "ignore" });

async function connect() {
  const portFile = join(profile, "DevToolsActivePort");
  for (let i = 0; i < 100 && !existsSync(portFile); i++) await sleep(100);
  await sleep(200);
  const port = readFileSync(portFile, "utf8").split("\n")[0].trim();
  const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
  const ws = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
  await new Promise((ok, ng) => { ws.onopen = ok; ws.onerror = ng; });
  let id = 0;
  const waiting = new Map();
  ws.onmessage = ({ data }) => {
    const m = JSON.parse(data);
    const w = waiting.get(m.id);
    if (!w) return;
    waiting.delete(m.id);
    m.error ? w.ng(new Error(m.error.message)) : w.ok(m.result);
  };
  return (method, params = {}) => new Promise((ok, ng) => {
    waiting.set(++id, { ok, ng });
    ws.send(JSON.stringify({ id, method, params }));
  });
}

// ページの中で実行する関数
function measureOverflow() {
  const limit = document.documentElement.clientWidth;
  const over = [...document.body.querySelectorAll("*")]
    .filter((e) => !e.closest("pre") && e.getBoundingClientRect().right > limit + 0.5)
    .map((e) => e.className || e.tagName);
  return { limit, scroll: document.documentElement.scrollWidth, over };
}

function measureContrast() {
  const rgba = (c) => { const n = c.match(/[\d.]+/g).map(Number); return { c: n.slice(0, 3), a: n[3] ?? 1 }; };
  const lum = (c) => c.map((v) => v / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
    .reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
  let min = Infinity;
  const low = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const text = walker.currentNode.textContent.trim();
    const el = walker.currentNode.parentElement;
    if (!text || el.closest("script, style")) continue;
    let bg = [255, 255, 255];
    for (let e = el; e; e = e.parentElement) {
      const b = rgba(getComputedStyle(e).backgroundColor);
      if (b.a === 1) { bg = b.c; break; }
    }
    const [x, y] = [lum(rgba(getComputedStyle(el).color).c), lum(bg)].sort((p, q) => q - p);
    const ratio = (x + 0.05) / (y + 0.05);
    min = Math.min(min, ratio);
    if (ratio < 4.5) low.push(`${ratio.toFixed(2)} ${text.slice(0, 20)}`);
  }
  return { min, low };
}

// 図の中の全要素について、位置と計算後のスタイルを書き出す
function dumpFigures(selector) {
  return [...document.querySelectorAll(selector)].map((figure) => {
    const base = figure.getBoundingClientRect();
    return [figure, ...figure.querySelectorAll("*")].map((e) => {
      const r = e.getBoundingClientRect();
      const styles = {};
      for (const pseudo of [null, "::before", "::after"]) {
        const s = getComputedStyle(e, pseudo);
        if (pseudo && ["none", "normal"].includes(s.content)) continue;
        for (const p of s) if (!p.startsWith("--") && !/^margin|origin/.test(p)) styles[(pseudo ?? "") + p] = s.getPropertyValue(p);
      }
      const box = [r.left - base.left, r.top - base.top, r.width, r.height].map((v) => Math.round(v * 10) / 10);
      return { name: e.className || e.tagName, box, styles };
    });
  });
}

try {
  const send = await connect();
  await send("Page.enable");
  const run = async (fn, ...args) => {
    const r = await send("Runtime.evaluate", { expression: `(${fn})(...${JSON.stringify(args)})`, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value;
  };
  const size = (width, height = 900) => send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: width < 600 });
  const open = async (url) => {
    await send("Page.navigate", { url });
    for (let i = 0; i < 100; i++) {
      await sleep(50);
      if (await run((u) => document.readyState === "complete" && location.href.toLowerCase() === u.toLowerCase(), url)) return;
    }
    throw new Error(`開けません：${url}`);
  };
  const shot = async (file) => {
    if (!outDir) return;
    mkdirSync(outDir, { recursive: true });
    const { data } = await send("Page.captureScreenshot", { captureBeyondViewport: true, format: "png" });
    writeFileSync(join(outDir, file), Buffer.from(data, "base64"));
  };

  const pages = [...readdirSync(root).filter((f) => f.endsWith(".html")), ...readdirSync(join(root, "components")).filter((f) => f.endsWith(".html")).map((f) => `components/${f}`)];
  for (const page of pages) {
    const url = pathToFileURL(join(root, page)).href;
    const slug = page.replace(/\W+/g, "-").replace(/-html$/, "");
    const note = (ok, message) => {
      console.log(`${ok ? "OK" : "NG"} ${page}: ${message}`);
      if (!ok) errors.push(message);
    };

    for (const width of widths) {
      await size(width);
      await open(url);
      const o = await run(measureOverflow);
      note(o.scroll <= o.limit && !o.over.length, `幅${width}px 横スクロール（内容の幅 ${o.scroll}px）${o.over.slice(0, 3).join(" / ")}`);
      await shot(`${slug}-${width}.png`);
    }
    const c = await run(measureContrast);
    note(!c.low.length, `コントラスト比 最小 ${c.min.toFixed(2)} ${c.low.slice(0, 3).join(" / ")}`);

    // JavaScript を止めても、本文と図の文字が同じか
    const bodyText = () => run(() => {
      const copy = document.querySelector("main").cloneNode(true);
      copy.querySelectorAll("button, .site-sample-bar").forEach((b) => b.remove());
      return copy.textContent;
    });
    const withJs = await bodyText();
    await send("Emulation.setScriptExecutionDisabled", { value: true });
    await open(url);
    const withoutJs = await bodyText();
    const buttons = await run(() => document.querySelectorAll("button").length);
    await send("Emulation.setScriptExecutionDisabled", { value: false });
    note(withJs === withoutJs && buttons === 0, "JavaScript 無効でも本文が同じで、動かないボタンが出ない");

    // 「CSSを外す」で素の HTML になり、「戻す」で元どおりになるか
    const toggle = () => run(() => document.querySelectorAll(".site-sample-bar button").forEach((b) => b.click()));
    for (const width of widths) {
      await size(width);
      await open(url);
      const before = await run(dumpFigures, ".site-main > .nbz");
      if (!before.length) break;
      await toggle();
      const left = await run(() => document.querySelectorAll(".site-main .nbz, .site-main figure [class]").length);
      const o = await run(measureOverflow);
      await shot(`${slug}-plain-${width}.png`);
      await toggle();
      const after = await run(dumpFigures, ".site-main > .nbz");
      note(left === 0 && o.scroll <= o.limit && !o.over.length && JSON.stringify(before) === JSON.stringify(after),
        `幅${width}px CSSを外すと素の表示になり、戻すと元どおり（外したときの内容の幅 ${o.scroll}px）`);
    }

    // 掲載コードだけの空ページと、サイト上の見本を比べる
    for (const width of widths) {
      await size(width);
      await open(url);
      const site = await run(dumpFigures, ".site-main > .nbz");
      if (!site.length) break;
      const { html, css, frame, font } = await run(() => ({
        html: [...document.querySelectorAll("[data-nbz-html]")].map((e) => e.textContent),
        css: [...document.querySelectorAll("[data-nbz-css]")].map((e) => e.textContent).join("\n"),
        frame: document.querySelector(".site-main > .nbz").getBoundingClientRect().width,
        font: getComputedStyle(document.body).fontFamily,
      }));
      const alone = join(profile, "alone.html");
      writeFileSync(alone, `<!DOCTYPE html><html lang="ja"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><style>${css}</style>
<body style='font-family:${font.replaceAll("'", "")}'><div style="width:${frame}px">${html.join("\n<hr>\n")}</div></body></html>`);
      await open(pathToFileURL(alone).href);
      const copied = await run(dumpFigures, ".nbz");
      const diffs = [];
      if (site.length !== copied.length) diffs.push(`図の数 ${site.length}/${copied.length}`);
      site.forEach((figure, i) => figure.forEach((e, j) => {
        const other = copied[i]?.[j];
        if (!other || `${e.box}` !== `${other.box}`) diffs.push(`${e.name} の位置 ${e.box} / ${other?.box}`);
        for (const p in e.styles) if (other && e.styles[p] !== other.styles[p]) diffs.push(`${e.name} ${p}: ${e.styles[p]} / ${other.styles[p]}`);
      }));
      note(!diffs.length, `幅${width}px 掲載コード単体の表示が見本と同じ ${diffs.slice(0, 5).join(" | ")}`);
      await shot(`${slug}-alone-${width}.png`);
    }
  }
  send("Browser.close").catch(() => {});
} finally {
  child.kill();
  await sleep(500);
  rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}
process.exit(errors.length ? 1 : 0);
