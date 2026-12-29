"use strict";

const { Plugin, PluginSettingTab, Setting } = require("obsidian");

function safeRequire(name) {
  try {
    return require(name);
  } catch (e) {
    return null;
  }
}

// Obsidian 在运行时暴露 CM6 模块，且与编辑器内部是同一份实例。
// 因此无需打包器，装饰器可以直接工作。
const cmView = safeRequire("@codemirror/view");
const cmLang = safeRequire("@codemirror/language");

const DEFAULT_SETTINGS = { mode: "plain" };

/* ============================== 语法识别 ============================== */

// 双中括号：会被 Obsidian 解析成 Wikilink（真正需要拦截的一类）
const RE_DOUBLE =
  /\[\[\s*(rb|emphasismark|jumpuri|chapter|pixivimage|uploadedimage|jump)\s*(?::|\s)\s*([^\[\]\n]*?)\s*\]\]/gi;

// 单中括号：Obsidian 本来就不处理，只有美化模式才用得上
const RE_NEWPAGE = /\[newpage\]/gi;
const RE_SINGLE =
  /\[(chapter|uploadedimage|pixivimage|jump|b|i)\s*:\s*([^\[\]\n]*?)\]/gi;

/**
 * 扫描全文，返回所有 pixiv 标注区间。
 * @returns {{from:number,to:number,raw:string,name:string,body:string,single:boolean}[]}
 */
function scan(text) {
  const items = [];
  const taken = [];
  const overlaps = (f, t) => taken.some((pair) => f < pair[1] && t > pair[0]);

  RE_DOUBLE.lastIndex = 0;
  let m;
  while ((m = RE_DOUBLE.exec(text))) {
    const from = m.index;
    const to = from + m[0].length;
    if (from > 0 && text[from - 1] === "\\") continue;
    items.push({
      from,
      to,
      raw: m[0],
      name: m[1].toLowerCase(),
      body: m[2] || "",
      single: false
    });
    taken.push([from, to]);
  }

  RE_NEWPAGE.lastIndex = 0;
  while ((m = RE_NEWPAGE.exec(text))) {
    const from = m.index;
    const to = from + m[0].length;
    if (from > 0 && text[from - 1] === "\\") continue;
    if (overlaps(from, to)) continue;
    items.push({ from, to, raw: m[0], name: "newpage", body: "", single: true });
    taken.push([from, to]);
  }

  RE_SINGLE.lastIndex = 0;
  while ((m = RE_SINGLE.exec(text))) {
    const from = m.index;
    const to = from + m[0].length;
    if (from > 0 && text[from - 1] === "\\") continue;
    // 避免在 [[b:x]] 里只切掉一半
    if (text[from - 1] === "[" || text[to] === "]") continue;
    if (overlaps(from, to)) continue;
    items.push({
      from,
      to,
      raw: m[0],
      name: m[1].toLowerCase(),
      body: m[2] || "",
      single: true
    });
    taken.push([from, to]);
  }

  items.sort((a, b) => a.from - b.from);
  return items;
}

/** 把一段完整字符串当成标注来解析，整段必须完全匹配。 */
function parseRaw(raw) {
  const hit = scan(raw).find((it) => it.from === 0 && it.to === raw.length);
  return hit || null;
}

/* ============================== 渲染 ============================== */

function renderPlain(item) {
  const span = document.createElement("span");
  span.className = "pixiv-tag-plain";
  span.textContent = item.raw;
  return span;
}

function splitBody(body) {
  const i = body.indexOf(">");
  if (i === -1) return { main: body.trim(), extra: "" };
  return { main: body.slice(0, i).trim(), extra: body.slice(i + 1).trim() };
}

function renderPretty(item) {
  const wrap = document.createElement("span");
  wrap.className = "pixiv-tag-pretty";

  const name = item.name;
  const body = item.body || "";

  if (name === "rb" || name === "emphasismark" || name === "jumpuri") {
    const { main, extra } = splitBody(body);

    if (name === "rb") {
      if (!extra) {
        wrap.textContent = main;
        return wrap;
      }
      const ruby = document.createElement("ruby");
      ruby.className = "pixiv-ruby";
      ruby.appendChild(document.createTextNode(main));
      const rt = document.createElement("rt");
      rt.textContent = extra;
      ruby.appendChild(rt);
      wrap.appendChild(ruby);
      return wrap;
    }

    if (name === "emphasismark") {
      const em = document.createElement("span");
      em.className = "pixiv-em";
      em.textContent = main;
      const mark = extra.replace(/["\\]/g, "");
      em.style.setProperty("--pixiv-em-mark", '"' + (mark || "﹅") + '"');
      wrap.appendChild(em);
      return wrap;
    }

    // jumpuri
    const a = document.createElement("a");
    a.className = "pixiv-jumpuri";
    a.textContent = main || extra;
    a.href = extra;
    a.target = "_blank";
    a.rel = "noopener";
    a.title = extra;
    a.addEventListener("click", (evt) => {
      evt.preventDefault();
      evt.stopPropagation();
      try {
        window.open(extra, "_blank");
      } catch (e) {
        /* ignore */
      }
    });
    wrap.appendChild(a);
    return wrap;
  }

  if (name === "chapter") {
    const el = document.createElement("span");
    el.className = "pixiv-chapter";
    el.textContent = body;
    wrap.appendChild(el);
    return wrap;
  }

  if (name === "newpage") {
    const el = document.createElement("span");
    el.className = "pixiv-newpage";
    wrap.appendChild(el);
    return wrap;
  }

  if (name === "b" || name === "i") {
    const el = document.createElement(name === "b" ? "strong" : "em");
    el.textContent = body;
    wrap.appendChild(el);
    return wrap;
  }

  if (name === "jump") {
    const el = document.createElement("span");
    el.className = "pixiv-chip";
    el.textContent = "→ " + body;
    el.title = item.raw;
    wrap.appendChild(el);
    return wrap;
  }

  if (name === "pixivimage" || name === "uploadedimage") {
    const el = document.createElement("span");
    el.className = "pixiv-chip";
    el.textContent = name + " " + body;
    el.title = item.raw;
    wrap.appendChild(el);
    return wrap;
  }

  wrap.textContent = item.raw;
  return wrap;
}

/* ============================== 工具 ============================== */

function touchesSelection(state, from, to) {
  for (const r of state.selection.ranges) {
    if (r.from <= to && r.to >= from) return true;
  }
  return false;
}

function inCode(state, pos) {
  if (!cmLang || typeof cmLang.syntaxTree !== "function") return false;
  try {
    const tree = cmLang.syntaxTree(state);
    const p = Math.min(pos + 1, state.doc.length);
    let node = tree.resolveInner(p, 1);
    while (node) {
      if (/code/i.test(node.name)) return true;
      node = node.parent;
    }
  } catch (e) {
    /* ignore */
  }
  return false;
}

/* ============================== 插件主体 ============================== */

class PixivPlainPlugin extends Plugin {
  async onload() {
    this.settings = Object.assign({}, DEFAULT_SETTINGS, await this.loadData());
    this._gen = 0;
    this._scanCache = null;

    this.addSettingTab(new PixivSettingTab(this.app, this));

    // 阅读模式 / 导出 / 悬浮预览
    this.registerMarkdownPostProcessor((el) => this.processReadingView(el));

    // 实时预览：走 CM6 装饰器，不碰 DOM
    const ext = this.buildEditorExtension();
    if (ext.length) {
      this.registerEditorExtension(ext);
    } else {
      // 极端情况：拿不到 CM6 模块，退化为「只加类名」的保守方案
      this.enableFallbackObserver();
    }
  }

  onunload() {
    if (this._observer) {
      this._observer.disconnect();
      this._observer = null;
    }
  }

  /* ------------------------- 实时预览（主方案） ------------------------- */

  buildEditorExtension() {
    if (!cmView) return [];

    const { Decoration, ViewPlugin, WidgetType } = cmView;
    const plugin = this;

    const isLivePreview = (view) => {
      const host = view.dom.closest(".markdown-source-view");
      if (!host) return true;
      return host.classList.contains("is-live-preview");
    };

    const build = (view) => {
      const state = view.state;
      const text = state.doc.toString();

      let items;
      if (plugin._scanCache && plugin._scanCache.text === text) {
        items = plugin._scanCache.items;
      } else {
        items = scan(text);
        plugin._scanCache = { text, items };
      }

      const mode = plugin.settings.mode;
      const ranges = [];

      for (const it of items) {
        // 纯文本模式下，单中括号标记本来就是纯文本，不必替换
        if (mode === "plain" && it.single) continue;
        // 光标落在标注内时让出原文，保证可以直接编辑
        if (touchesSelection(state, it.from, it.to)) continue;
        if (inCode(state, it.from)) continue;

        ranges.push(
          Decoration.replace({ widget: new TagWidget(it, mode) }).range(it.from, it.to)
        );
      }

      return Decoration.set(ranges, true);
    };

    class TagWidget extends WidgetType {
      constructor(item, mode) {
        super();
        this.item = item;
        this.mode = mode;
      }

      eq(other) {
        return (
          other instanceof TagWidget &&
          other.item.raw === this.item.raw &&
          other.mode === this.mode
        );
      }

      toDOM() {
        return this.mode === "plain"
          ? renderPlain(this.item)
          : renderPretty(this.item);
      }

      ignoreEvent() {
        // jumpuri 美化后是真正的链接，交给它自己的 click 处理
        return this.mode !== "plain" && this.item.name === "jumpuri";
      }
    }

    const pluginView = ViewPlugin.fromClass(
      class {
        constructor(view) {
          this.lp = isLivePreview(view);
          this.gen = plugin._gen;
          this.decos = this.lp ? build(view) : Decoration.none;
        }

        update(u) {
          const lp = isLivePreview(u.view);
          if (lp !== this.lp) {
            this.lp = lp;
            this.gen = plugin._gen;
            this.decos = lp ? build(u.view) : Decoration.none;
            return;
          }
          if (!lp) return;
          if (
            u.docChanged ||
            u.selectionSet ||
            u.viewportChanged ||
            this.gen !== plugin._gen
          ) {
            this.gen = plugin._gen;
            this.decos = build(u.view);
          }
        }

        get decorations() {
          return this.decos;
        }
      },
      { decorations: (v) => v.decorations }
    );

    return [pluginView];
  }

  /* ------------------------- 阅读模式 ------------------------- */

  processReadingView(el) {
    const mode = this.settings.mode;

    // 1) 被 Obsidian 解析成内部链接的 pixiv 标注
    const links = Array.from(el.querySelectorAll("a.internal-link"));
    for (const a of links) {
      const target = a.getAttribute("data-href") || a.getAttribute("href") || "";
      if (!target) continue;
      const item = parseRaw("[[" + target + "]]");
      if (!item) continue;
      a.replaceWith(mode === "plain" ? renderPlain(item) : renderPretty(item));
    }

    if (mode !== "pretty") return;

    // 2) 美化模式：单中括号标记需要自己替换文本节点
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, null);
    const nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);

    for (const node of nodes) {
      const parent = node.parentElement;
      if (!parent) continue;
      if (parent.closest("code, pre, a, .pixiv-tag-plain, .pixiv-tag-pretty")) {
        continue;
      }
      const text = node.nodeValue || "";
      const items = scan(text).filter((it) => it.single);
      if (!items.length) continue;

      const frag = document.createDocumentFragment();
      let cursor = 0;
      for (const it of items) {
        if (it.from > cursor) {
          frag.appendChild(document.createTextNode(text.slice(cursor, it.from)));
        }
        frag.appendChild(renderPretty(it));
        cursor = it.to;
      }
      if (cursor < text.length) {
        frag.appendChild(document.createTextNode(text.slice(cursor)));
      }
      node.replaceWith(frag);
    }
  }

  /* ------------------------- 兜底方案 ------------------------- */

  enableFallbackObserver() {
    const fix = () => {
      const nodes = document.querySelectorAll(
        ".markdown-source-view.mod-cm6.is-live-preview .cm-hmd-internal-link"
      );
      for (const el of nodes) {
        if (el.classList.contains("pixiv-plain-fallback")) continue;
        const label = (el.textContent || "").trim();
        if (!parseRaw("[[" + label + "]]")) continue;
        // 只加类名，绝不动 Obsidian 自己的类，避免触发重渲染循环
        el.classList.add("pixiv-plain-fallback");
      }
    };

    let scheduled = false;
    this._observer = new MutationObserver(() => {
      if (scheduled) return;
      scheduled = true;
      requestAnimationFrame(() => {
        scheduled = false;
        fix();
      });
    });

    this.app.workspace.onLayoutReady(() => {
      this._observer.observe(document.body, { childList: true, subtree: true });
      fix();
    });
    this.registerEvent(this.app.workspace.on("layout-change", fix));
  }

  /* ------------------------- 设置变更后刷新 ------------------------- */

  refresh() {
    this._gen += 1;
    this._scanCache = null;

    this.app.workspace.iterateAllLeaves((leaf) => {
      const view = leaf.view;
      if (!view) return;
      const cm = view.editor && view.editor.cm;
      if (cm && typeof cm.dispatch === "function") {
        try {
          cm.dispatch({});
        } catch (e) {
          /* ignore */
        }
      }
      if (view.previewMode && typeof view.previewMode.rerender === "function") {
        try {
          view.previewMode.rerender(true);
        } catch (e) {
          /* ignore */
        }
      }
    });
  }
}

/* ============================== 设置面板 ============================== */

class PixivSettingTab extends PluginSettingTab {
  constructor(app, plugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  display() {
    const { containerEl } = this;
    containerEl.empty();

    new Setting(containerEl)
      .setName("显示方式")
      .setDesc(
        "原样纯文本：所有标注都按 Markdown 原文显示，便于对照上传到 pixiv 的内容。美化渲染：把注音、粗体、分页等显示成排版效果（文件内容不会被修改）。"
      )
      .addDropdown((d) =>
        d
          .addOption("plain", "原样纯文本（推荐）")
          .addOption("pretty", "美化渲染")
          .setValue(this.plugin.settings.mode)
          .onChange(async (value) => {
            this.plugin.settings.mode = value;
            await this.plugin.saveData(this.plugin.settings);
            this.plugin.refresh();
          })
      );
  }
}

module.exports = PixivPlainPlugin;
