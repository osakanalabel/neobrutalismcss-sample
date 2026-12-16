// 掲載コードのずれ、存在しない nbz- の名前、リンク切れを調べます。
// 使い方：node tools/check.mjs [--fix]
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const fix = process.argv.includes("--fix");
const errors = [];

const read = (file) => readFileSync(file, "utf8").replace(/\r\n/g, "\n");
const escape = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const unescape = (s) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&amp;/g, "&");
const squeeze = (s) => s.replace(/\s+/g, " ").trim();

function dedent(text) {
  const lines = text.replace(/^\n+|\s+$/g, "").split("\n");
  const indent = Math.min(...lines.filter((l) => l.trim()).map((l) => l.match(/^ */)[0].length));
  return lines.map((l) => l.slice(indent)).join("\n");
}

function collect(text, pattern) {
  return new Map([...text.matchAll(pattern)].map((m) => [m[1], dedent(m[2])]));
}
const cssParts = (text) => collect(text, /\/\* @nbz:(?!end)([\w-]+) \*\/\n([\s\S]*?)\/\* @nbz:end \*\//g);
const samples = (text) => collect(text, /<!-- nbz:sample ([\w-]+) -->\n([\s\S]*?)<!-- nbz:end -->/g);

const cssText = read(join(root, "assets/nbz-diagram.css"));
const sharedParts = cssParts(cssText);
const known = new Set(cssText.match(/(?:--)?nbz-[\w-]+/g));

const pages = readdirSync(root).filter((f) => f.endsWith(".html")).map((f) => join(root, f));
for (const name of readdirSync(join(root, "components"))) {
  if (name.endsWith(".html")) pages.push(join(root, "components", name));
}

let blocks = 0;
for (const page of pages) {
  const name = relative(root, page).replaceAll("\\", "/");
  const original = read(page);
  const parts = new Map([...sharedParts, ...cssParts(original)]);
  const htmls = samples(original);
  const used = new Set();
  const report = (message) => errors.push(`${name}: ${message}`);

  const updated = original.replace(/(<pre[^>]*><code)([^>]*)(>)([\s\S]*?)(<\/code><\/pre>)/g, (all, a, attrs, b, body, c) => {
    blocks += 1;
    const html = attrs.match(/data-nbz-html="([^"]+)"/)?.[1];
    const css = attrs.match(/data-nbz-css="([^"]+)"/)?.[1];
    let expected;
    if (html) {
      used.add(html);
      expected = htmls.get(html);
    } else if (css) {
      const found = css.split(" ").map((key) => parts.get(key));
      expected = found.includes(undefined) ? undefined : found.join("\n\n");
    } else if (attrs.includes("data-nbz-excerpt")) {
      if (!body.trim() || !squeeze(cssText).includes(squeeze(unescape(body)))) {
        report(`抜粋が nbz-diagram.css にありません：${squeeze(body).slice(0, 50)}`);
      }
      return all;
    } else if (attrs.includes("data-nbz-example")) {
      return all;
    } else {
      report(`コード欄に種類の指定（data-nbz-*）がありません：${squeeze(body).slice(0, 50)}`);
      return all;
    }

    if (expected === undefined) {
      report(`コード欄の元が見つかりません：${html ?? css}`);
      return all;
    }
    if (body === escape(expected)) return all;
    if (!fix) report(`掲載コードがずれています：${html ?? css}（--fix で書き写せます）`);
    return a + attrs + b + escape(expected) + c;
  });

  // 箱の下に掲げた指定（data-nbz-style）が、実際の style 属性にあるかを見る
  const styles = [...original.matchAll(/\sstyle="([^"]*)"/g)].flatMap((m) => m[1].split(";").map(squeeze));
  for (const [, shown] of original.matchAll(/<code data-nbz-style>([^<]*)<\/code>/g)) {
    if (!styles.includes(squeeze(shown))) report(`掲げた指定が見本にありません：${shown}`);
  }

  for (const key of htmls.keys()) {
    if (!used.has(key)) report(`見本「${key}」のコード欄がありません`);
  }
  if (fix && updated !== original) {
    writeFileSync(page, updated);
    console.log(`書き写しました：${name}`);
  }

  // ファイル名や目印を除き、ページに出てくる nbz- の名前が CSS にあるかを見る
  const names = updated
    .replace(/nbz-diagram\.css|data-nbz-\w+/g, "")
    .match(/(?:--)?nbz-[\w-]*\w/g) ?? [];
  for (const n of new Set(names)) {
    if (!known.has(n)) report(`CSS にない名前です：${n}`);
  }

  const visible = updated.replace(/<pre[\s\S]*?<\/pre>/g, "");
  const ids = (text) => new Set([...text.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]));
  for (const [, attr, url] of visible.matchAll(/\s(href|src)="([^"]*)"/g)) {
    if (/^https?:/.test(url)) {
      if (attr === "src" || new RegExp(`<link[^>]*${url}`).test(visible)) report(`外部のファイルを読み込んでいます：${url}`);
      continue;
    }
    if (url.startsWith("/")) {
      report(`相対パスではありません：${url}`);
      continue;
    }
    const [path, hash] = url.split("#");
    const target = path ? resolve(dirname(page), path) : page;
    if (!existsSync(target)) report(`リンク先がありません：${url}`);
    else if (hash && !ids(read(target)).has(hash)) report(`リンク先の見出しがありません：${url}`);
  }
}

if (errors.length) {
  console.error(errors.map((e) => `NG ${e}`).join("\n"));
  process.exit(1);
}
console.log(`OK ${pages.length}ページ、コード欄${blocks}個`);
