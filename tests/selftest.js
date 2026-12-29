const fs = require("fs");
const path = require("path");
const vm = require("vm");
const { JSDOM } = require("jsdom");

const PLUGIN = path.join(__dirname, "..", "main.js");
const src = fs.readFileSync(PLUGIN, "utf8");

// 追加导出口，仅测试用（不改动仓库文件）
const code =
  src + "\nmodule.exports.__t = { scan, parseRaw, renderPretty, renderPlain };";

const dom = new JSDOM("<!doctype html><body></body>");
const sandbox = {
  module: { exports: {} },
  require: (name) => {
    if (name === "obsidian") {
      return {
        Plugin: class {},
        PluginSettingTab: class {},
        Setting: class {}
      };
    }
    throw new Error("no module " + name);
  },
  document: dom.window.document,
  NodeFilter: dom.window.NodeFilter,
  window: dom.window,
  console,
  requestAnimationFrame: (f) => setTimeout(f, 0),
  setTimeout
};
sandbox.exports = sandbox.module.exports;
vm.createContext(sandbox);
vm.runInContext(code, sandbox, { filename: "main.js" });

const T = sandbox.module.exports.__t;
if (!T) throw new Error("导出失败");

let pass = 0;
let fail = 0;
function check(label, actual, expected) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a === e) {
    pass++;
  } else {
    fail++;
    console.log("FAIL:", label);
    console.log("  got     ", a);
    console.log("  expected", e);
  }
}

/* -------------------- 1. 应该被识别（双中括号） -------------------- */
const shouldHit = [
  "[[rb:漢字 > ふりがな]]",
  "[[rb 漢字 > ふりがな]]",
  "[[emphasismark:テキスト > ﹅]]",
  "[[jumpuri:タイトル > https://example.com/a?b=1]]"
];
for (const s of shouldHit) {
  const items = T.scan(s);
  check("hit " + s, items.map((i) => i.raw), [s]);
}

// 相邻标注必须切成两段且首尾相接
const adj = T.scan("[[rb:白咲 > しろさき]][[rb:玲奈 > れな]]");
check("adjacent raws", adj.map((i) => i.raw), [
  "[[rb:白咲 > しろさき]]",
  "[[rb:玲奈 > れな]]"
]);
check("adjacent ranges", adj.map((i) => [i.from, i.to]), [
  [0, 16],
  [16, 30]
]);

/* -------------------- 2. 单中括号标记 -------------------- */
const singles = [
  "[b:テキスト]",
  "[i:テキスト]",
  "[newpage]",
  "[chapter:章タイトル]",
  "[uploadedimage:19806907]",
  "[pixivimage:123456]",
  "[pixivimage:123456-2]",
  "[jump:3]"
];
for (const s of singles) {
  const items = T.scan("前" + s + "後");
  check("single " + s, items.map((i) => i.raw), [s]);
}

/* -------------------- 3. 绝对不能误伤 -------------------- */
const shouldMiss = [
  "[[普通のノート]]",
  "[[战队英雄指挥部_翻译_第1章]]",
  "[普通のリンク](https://example.com)",
  "[rb]",
  "[[rbx:漢字 > よみ]]",
  "rb:漢字 > よみ",
  "\\[[rb:漢字 > よみ]]"
];
for (const s of shouldMiss) {
  check("miss " + s, T.scan(s).map((i) => i.raw), []);
}

/* -------------------- 4. 组合场景（多标记一行） -------------------- */
const combo = "[chapter:第一話] [newpage] [[rb:焔 > ほむら]]は[b:叫んだ]。";
const comboItems = T.scan(combo);
check(
  "combo names",
  comboItems.map((i) => i.name),
  ["chapter", "newpage", "rb", "b"]
);
check(
  "combo raws",
  comboItems.map((i) => i.raw),
  ["[chapter:第一話]", "[newpage]", "[[rb:焔 > ほむら]]", "[b:叫んだ]"]
);

/* -------------------- 5. 不重叠 -------------------- */
for (const it of comboItems) {
  check("slice " + it.name, combo.slice(it.from, it.to), it.raw);
}

/* -------------------- 6. parseRaw 严格整段匹配 -------------------- */
check("parseRaw ok", !!T.parseRaw("[[rb:漢字 > よみ]]"), true);
check("parseRaw partial", T.parseRaw("前缀[[rb:漢字 > よみ]]"), null);
check("parseRaw plain", T.parseRaw("[[普通のノート]]"), null);

/* -------------------- 7. 美化渲染 -------------------- */
function html(item) {
  const el = T.renderPretty(item);
  return el.innerHTML;
}

const cases = {
  "[[rb:漢字 > ふりがな]]": "<ruby class=\"pixiv-ruby\">漢字<rt>ふりがな</rt></ruby>",
  "[b:テキスト]": "<strong>テキスト</strong>",
  "[i:テキスト]": "<em>テキスト</em>",
  "[chapter:章タイトル]": "<span class=\"pixiv-chapter\">章タイトル</span>",
  "[newpage]": "<span class=\"pixiv-newpage\"></span>",
  "[pixivimage:123456]": "<span class=\"pixiv-chip\" title=\"[pixivimage:123456]\">pixivimage 123456</span>",
  "[jump:3]": "<span class=\"pixiv-chip\" title=\"[jump:3]\">→ 3</span>"
};
for (const [raw, expected] of Object.entries(cases)) {
  const item = T.parseRaw(raw);
  check("render " + raw, item ? html(item) : null, expected);
}

/* emphasismark 单独校验（带 style 属性，顺序敏感） */
const em = T.renderPretty(T.parseRaw("[[emphasismark:テキスト > ﹅]]"));
console.log("emphasismark HTML:", em.innerHTML);

const ju = T.renderPretty(T.parseRaw("[[jumpuri:タイトル > https://a.com]]"));
console.log("jumpuri HTML:", ju.innerHTML);

/* -------------------- 8. 纯文本渲染 = 原文 -------------------- */
for (const raw of ["[[rb:漢字 > よみ]]", "[[rb 漢字 > よみ]]"]) {
  const el = T.renderPlain(T.parseRaw(raw));
  check("plain " + raw, el.textContent, raw);
}

console.log("\n=== pass " + pass + " / fail " + fail + " ===");
process.exit(fail ? 1 : 0);
