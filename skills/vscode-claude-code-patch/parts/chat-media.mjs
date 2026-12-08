// chat-media part: buttons under absolute paths, image previews and a viewer in
// the chat webview, and the host side that answers them in extension.js.
//
// Webview: seven inserts W1-W7 around the markdown renderer; W1 carries the CC-HELP
// block (assets/webview-helpers.js) with the bundle's derived names and the
// configured language (ctx.options.language, "en" without one) filled in.
// Host: CC-OPEN in openFile's folder branch (H1) and five request handlers at the
// start of processRequest (H2), from assets/host-snippets.mjs.
// ctx.options.platform ("win32" without one; "linux" on a VS Code Remote-SSH
// server) picks the variant of both: the Windows texts are those of every
// earlier build, the Linux ones also take absolute POSIX paths.
// Optional features (FEATURES: md links, md images, quote copy, file tabs) whose
// derivation fails are left out and named in the plan's `degraded`; only a failure
// of the core makes the whole part UNSAFE.
// plan() reads nothing but its own asset and never writes.

import fs from "node:fs";
import { hostSnippets, H2_ORDER } from "../assets/host-snippets.mjs";

const ID = "[\\w$]+";

/**
 * Regex source of a destructured parameter `{k1:a,k2:b,...}` that holds `keys` in
 * any order, among any other props: a build that adds one (2.1.286 added
 * `links:X="live"` to the markdown component) still matches. Each key's local name
 * is one capture group, in the order of `keys`. Defaults holding `{` or `}` are
 * not understood.
 */
function props(...keys) {
  return `\\{${keys.map((k) => `(?=(?:[^{}]*,)?${k}:(${ID}))`).join("")}[^{}]*\\}`;
}

/** Languages of the label tables in the assets; each table has one entry per language. */
export const LANGUAGES = Object.freeze(["en", "ru"]);
/** Placeholder of the label tables, replaced by the language at build time. */
export const LANG_PLACEHOLDER = "__CC_LANG__";

/**
 * The five webview anchors of chat-media. The code block wrapper's `children:[`
 * follows its anchor, with other props between them from 2.1.331 (`...void 0,`):
 * codeChildrenEnd() finds it.
 */
export const ANCHORS = Object.freeze({
  code: ".codeBlockWrapper,",
  imageBlocked: '"span",{title:`Image blocked: ${', // 2.1.333: a second title in a BlockedImage branch
  urlTransform: ".urlTransform||",
  copyLink: '"Copy Link"',
  fileOpener: "fileOpener={open:",
});

/**
 * Offset right after the `[` of the code block wrapper's `children:[`, given the
 * offset of ANCHORS.code; -1 without one. Props without braces or square brackets may stand
 * between the anchor and `children:[` (a spread `...void 0,` in 2.1.331; with a call
 * in it, `...q&&b()?q.codeHead(e):void 0,`, in 2.1.333).
 */
export function codeChildrenEnd(src, at) {
  const re = /(?:[^{}[\]]{0,200}?,)?children:\[/y;
  re.lastIndex = at + ANCHORS.code.length;
  return re.exec(src) ? re.lastIndex : -1;
}

/** Where the copy button's call starts among the code block's children (from codeChildrenEnd): from 2.1.334 after optional members such as `t?.tools,`. */
export function copyButtonStart(src, childrenEnd) {
  return childrenEnd + /^(?:[\w$]+\??\.[\w$]+,)*/.exec(src.slice(childrenEnd, childrenEnd + 200))[0].length;
}

/**
 * Host derivations; each must match exactly once. From 2.1.284 the uri line of H1
 * also declares an exists flag that the catch clears (`let U=V.Uri.file(P),G=!0;`
 * ... `catch{G=!1}`): group 4 is the flag, group 6 the catch body; planHost takes
 * both or neither, and CC-OPEN then acts only when the flag is set. From 2.1.326
 * the reveal call is wrapped in a fire-and-forget helper (`X(V.commands.executeCommand(...))`);
 * H1 takes it bare or wrapped once, and the groups stay the same. From 2.1.336 a second
 * flag stands beside the exists flag (`,G=!0,B=!1;` ... `catch(e){G=!1,B=S(e)}`): optional, not read.
 * H2 uses only the request parameter and the end of the signature: it is the
 * processRequest whose body compares the request type with "get_current_selection"
 * within 2000 chars. Up to 2.1.327 that was its first statement; 2.1.330 put a
 * review_workspace_trust branch before it. The other processRequest of the bundle
 * is a switch with no such comparison in reach.
 */
export const HOST_RES = Object.freeze({
  H1: /let ([\w$]+)=([\w$]+)\.Uri\.file\(([\w$]+)\)(?:,([\w$]+)=!0(?:,[\w$]+=!1)?)?;try\{if\(([\w$]+)\.statSync\(\3\)\.isDirectory\(\)\)\{(?:\2\.commands\.executeCommand\("revealInExplorer",\1\)|[\w$]+\(\2\.commands\.executeCommand\("revealInExplorer",\1\)\));return\}\}catch(?:\([\w$]+\))?\{((?:\4=!1)?)(?:,[\w$]+=[\w$]+\([\w$]+\))?\}/,
  H2: /async processRequest\(([\w$]+),([\w$]+)\)\{(?=[^]{0,2000}?\1\.request\.type==="get_current_selection")/,
});

/**
 * The optional features of chat-media and the inserts each one needs. A feature
 * whose derivation fails is left out of the build (`degraded` in the plan) and the
 * rest of the part is still built; a failure anywhere else (the helper block, the
 * context, the code block cards, the host request handlers) is a LayoutError and
 * the whole part is UNSAFE. CC-URL serves both links and images: when it fails,
 * both are left out (a drive-path address never reaches W4 or W5 through the
 * stock filter).
 */
export const FEATURES = Object.freeze({
  links: Object.freeze({ name: "md links", target: "webview", markers: Object.freeze(["CC-URL", "CC-LINK"]) }),
  images: Object.freeze({ name: "md images", target: "webview", markers: Object.freeze(["CC-URL", "CC-MDIMG"]) }),
  quote: Object.freeze({ name: "quote copy", target: "webview", markers: Object.freeze(["CC-QUOTE"]) }),
  tabs: Object.freeze({ name: "file tabs", target: "host", markers: Object.freeze(["CC-OPEN"]) }),
});

/** Names of the CC-HELP block only an optional feature uses; a missing one becomes `void 0`. */
export const OPTIONAL_NAMES = Object.freeze(["urlFilter", "copyButton"]);

/** Placeholders of the CC-HELP block by the name they stand for. */
export const PLACEHOLDERS = Object.freeze({
  jsx: "__CC_JSX__",
  jsxs: "__CC_JSXS__",
  useRef: "__CC_USEREF__",
  useEffect: "__CC_USEEFFECT__",
  useState: "__CC_USESTATE__",
  useCallback: "__CC_USECALLBACK__",
  urlFilter: "__CC_URLFILTER__",
  copyButton: "__CC_COPY__",
  css: "__CC_CSS__",
});

/**
 * Host platforms a build is made for, and the asset variant each one takes: the
 * engine's own platform (it runs where the extension is installed), so a VS Code
 * Remote-SSH server gets the posix variant and Windows the text it always had.
 */
export const PLATFORM_VARIANTS = Object.freeze({ win32: "win32", linux: "posix" });

/** The asset variant of `platform`; TypeError for a platform without one. */
export function variantOf(platform = "win32") {
  if (!Object.hasOwn(PLATFORM_VARIANTS, platform)) throw new TypeError(`unknown platform ${JSON.stringify(platform)}`);
  return PLATFORM_VARIANTS[platform];
}

/**
 * The lines of an asset for one variant: a block opened by a full line `//@win32`
 * or `//@posix` runs to `//@end` or to the other variant's opening line (an
 * else branch), and is kept only for its variant; lines outside any block are
 * kept for both. The directive lines themselves go.
 */
export function pickVariant(lines, variant) {
  const out = [];
  let open = null;
  for (const line of lines) {
    const d = /^\s*\/\/@(win32|posix|end)\s*$/.exec(line);
    if (!d) {
      if (open === null || open === variant) out.push(line);
      continue;
    }
    if (d[1] === "end" ? open === null : open === d[1]) {
      throw new TypeError(`asset variants: //@${d[1]} ${open === null ? "outside a block" : "inside its own block"}`);
    }
    open = d[1] === "end" ? null : d[1];
  }
  if (open !== null) throw new TypeError(`asset variants: //@${open} is not closed by //@end`);
  return out;
}

/** The configured host platform: ctx.options.platform, "win32" without one. */
export function platformOf(ctx) {
  const platform = ctx.options?.platform ?? "win32";
  if (!Object.hasOwn(PLATFORM_VARIANTS, platform)) throw new ctx.LayoutError(`unknown platform ${JSON.stringify(platform)}`);
  return platform;
}

/**
 * The CC-HELP block with `names` and `language` substituted, without the marker,
 * in the variant of `platform`. Full-line // comments and blank lines of the
 * asset are dropped; every other line is kept on its own line, so nothing can
 * comment out the bundle code that follows. A name of OPTIONAL_NAMES may be null
 * (its feature is left out of the build): it becomes `void 0`, which only that
 * feature's helper would read.
 */
export function helpersText(names, language = "en", platform = "win32") {
  const file = new URL("../assets/webview-helpers.js", import.meta.url);
  let text = pickVariant(fs.readFileSync(file, "utf8").split(/\r?\n/), variantOf(platform))
    .filter((line) => line.trim() !== "" && !/^\s*\/\//.test(line))
    .map((line) => line.trim())
    .join("\n");
  for (const [key, placeholder] of Object.entries(PLACEHOLDERS)) {
    const missing = names[key] === null && OPTIONAL_NAMES.includes(key);
    if (!missing && (typeof names[key] !== "string" || !/^[\w$]+$/.test(names[key]))) {
      throw new TypeError(`helpersText: no name for ${placeholder}`);
    }
    text = text.split(placeholder).join(missing ? "void 0" : names[key]);
  }
  if (!LANGUAGES.includes(language)) throw new TypeError(`helpersText: unknown language ${JSON.stringify(language)}`);
  return text.split(LANG_PLACEHOLDER).join(language) + "\n";
}

/** The configured UI language: ctx.options.language, "en" without options. */
export function languageOf(ctx) {
  const language = ctx.options?.language ?? "en";
  if (!LANGUAGES.includes(language)) throw new ctx.LayoutError(`unknown language ${JSON.stringify(language)}`);
  return language;
}

/** Run fn; a LayoutError it throws is re-thrown with `label` in front. */
function derive(ctx, label, fn) {
  try {
    return fn();
  } catch (e) {
    if (e && e.name === "LayoutError") throw new ctx.LayoutError(`${label}: ${e.message}`);
    throw e;
  }
}

/** The only match of `re` in `src`; LayoutError naming `label` otherwise. */
function only(ctx, src, label, re) {
  const n = ctx.count(re);
  if (n !== 1) throw new ctx.LayoutError(`${label}: /${re.source}/ matched ${n} times (expected exactly 1)`);
  return re.exec(src);
}

/**
 * Runs the derivations of optional features. `features(key, fn)` runs fn; a
 * LayoutError it throws leaves the feature `key` (and every key in `also`) out
 * and is recorded as `{feature, reason}`; any other error propagates (the part's
 * own bug is UNSAFE, not a degradation). Returns fn's value, or null when left out.
 */
function featureRunner(ctx) {
  const degraded = [];
  const out = new Set();
  const run = (keys, fn) => {
    if (keys.some((k) => out.has(k))) return null;
    try {
      return fn();
    } catch (e) {
      if (!(e && e.name === "LayoutError")) throw e;
      for (const k of keys) {
        if (out.has(k)) continue;
        out.add(k);
        degraded.push({ feature: FEATURES[k].name, reason: String(e.message).split("\n")[0] });
      }
      return null;
    }
  };
  return { run, out, degraded };
}

function planWebview(src, ctx) {
  const E = ctx.LayoutError, esc = ctx.escapeRe;
  if (ctx.count("__cc") !== 0) throw new E("pristine webview already contains __cc names");
  const at = {};
  // Core anchors; ".urlTransform||" belongs to md links and md images (W3 below).
  for (const key of ["code", "imageBlocked", "copyLink", "fileOpener"]) at[key] = ctx.once(ANCHORS[key]);

  // Channel guard: requests travel the way the stock fileOpener sends open_file.
  const opener = src.slice(at.fileOpener, at.fileOpener + ANCHORS.fileOpener.length + 200);
  if (!opener.includes("this.comms.connection.value")) {
    throw new E("channel guard: no this.comms.connection.value within 200 chars after fileOpener={open:");
  }
  only(ctx, src, "channel guard sendRequest", new RegExp(`sendRequest\\((${ID}),(${ID}),(${ID}),(${ID})=`));

  // ---- core: W2 context, W1 helper block, W6 code block cards, the hook names.
  // W2: the markdown component H$ and its context parameter.
  const h = derive(ctx, "W2 markdown component signature", () => ctx.lastBefore(new RegExp(
    `function (${ID})\\(${props("content", "context")}\\)\\{`), at.imageBlocked, 6000));
  const hBody = h.index + h[0].length, cx = h[3];
  // From 2.1.339 H$ hands each chunk to a memo component of its own, defined after
  // it (`X=memo(function({source:t,...,fileOpener:o,...}){`): the pre:, img: and
  // link mappings and the react-markdown call live in that body. Searched from it
  // when present, from H$'s body otherwise.
  const chunk = new RegExp(`(?<![\\w$.])${ID}=${ID}\\(function\\(\\{(?=(?:[^{}]*,)?source:${ID}[,}])[^{}]*\\}\\)\\{`)
    .exec(src.slice(hBody, at.imageBlocked));
  const mdBody = chunk ? hBody + chunk.index + chunk[0].length : hBody;
  // W1 / W6: the code block component, cross-checked by H$'s pre: mapping; uses
  // only the component name, its children local and jsx. Whatever else the pre:
  // element passes does not matter, as long as it hands its children on. From
  // 2.1.334 the arrow has a block body (a mermaid diagram branch first, then
  // `return ...?X(Diagram,{...children:(p)=>X(code,{parts:p,children:c})}):X(code,{children:c})`):
  // the first call of the component within 600 chars of the body is taken.
  const code = derive(ctx, "W1 code block component", () => ctx.lastBefore(new RegExp(
    `function (${ID})\\(${props("children")}\\)\\{`), at.code, 400));
  const pre = derive(ctx, "W1 pre: cross-check", () => ctx.firstAfter(new RegExp(
    `pre:\\(${props("children")}\\)=>(?:\\{[^]{0,600}?(?<![\\w$.]))?(${ID})\\(${esc(code[1])},\\{(?:[^{}]*,)?children:(${ID})[,}]`), mdBody, 2500));
  if (pre[3] !== pre[1]) throw new E(`W1 pre: cross-check: ${code[1]} gets children:${pre[3]}, not the pre: element's ${pre[1]}`);
  const codeEnd = codeChildrenEnd(src, at.code);
  if (codeEnd < 0) throw new E(`W6 code block children: no children:[ among the props after '${ANCHORS.code}'`);
  const arrayClose = derive(ctx, "W6 code block children", () => ctx.matchBracket(codeEnd - 1));
  const css = derive(ctx, "jsxs css module", () => ctx.lastBefore(new RegExp(
    `(?<![.\\w$])(${ID})\\.codeBlockWrapper,`), at.code, 64));
  const jsxs = derive(ctx, "jsxs", () => ctx.lastBefore(new RegExp(
    `(?<![.\\w$])(${ID})\\("div",\\{(?:[^{}]*,)?className:${esc(css[1])}\\.codeBlockWrapper`), at.code, 200));
  // useRef: the code block's own ref (`let t=V(null);... ref:t`), between its body and the anchor.
  const ownRef = derive(ctx, "hooks useRef", () => ctx.firstAfter(new RegExp(
    `let (${ID})=(${ID})\\(null\\)[;,]`), code.index + code[0].length, 200));
  // From 2.1.334 the <pre> gets an alias of it, declared in the same statement:
  // `let n=T(null),o=t?.sourceRef??n;... ref:o`.
  const declEnd = src.indexOf(";", ownRef.index);
  const refAlias = new RegExp(`,(${ID})=[^,;=]{0,60}\\?\\?${esc(ownRef[1])}(?![\\w$])`)
    .exec(src.slice(ownRef.index + ownRef[0].length - 1, declEnd < 0 ? ownRef.index + 300 : declEnd + 1));
  const refNames = refAlias ? [ownRef[1], refAlias[1]] : [ownRef[1]];
  const codeBody = src.slice(ownRef.index, arrayClose);
  if (!refNames.some((r) => codeBody.includes(`ref:${r}`))) {
    throw new E(`hooks useRef: the code block does not pass ref:${refNames.join(" or ref:")}`);
  }
  // useEffect: the effect right after a ref of the link menu above "Copy Link"; its
  // useRef must be the code block's.
  const refEffect = derive(ctx, "hooks useRef/useEffect", () => ctx.lastBefore(new RegExp(
    `let (${ID})=(${ID})\\(null\\);(${ID})\\(\\(\\)=>\\{`), at.copyLink, 900));
  if (refEffect[2] !== ownRef[2]) {
    throw new E(`hooks useRef/useEffect: ${refEffect[2]}(null) above "Copy Link" is not the code block's useRef ${ownRef[2]}`);
  }
  // From 2.1.339 a useRef follows the state (`let[k,v]=I(null),y=T(i);`): useCallback
  // is then taken from the state's closer `E=ke(()=>{v(null)},[])` further down.
  const stateCallback = derive(ctx, "hooks useState/useCallback", () => {
    const direct = new RegExp(`\\[(${ID}),(${ID})\\]=(${ID})\\(null\\),(${ID})=(${ID})\\(\\(`);
    try { return ctx.firstAfter(direct, hBody, 800); } catch (e) { if (!(e instanceof E)) throw e; }
    const st = ctx.firstAfter(new RegExp(`\\[(${ID}),(${ID})\\]=(${ID})\\(null\\)`), hBody, 800);
    const cb = ctx.firstAfter(new RegExp(`(${ID})=(${ID})\\(\\(\\)=>\\{${esc(st[2])}\\(null\\)\\}`), st.index, 1500);
    return [st[0], st[1], st[2], st[3], cb[1], cb[2]];
  });

  const f = featureRunner(ctx);

  // ---- md links + md images: W3, the react-markdown call and the URL filter.
  // Up to 2.1.295 the call spells `{remarkPlugins:` itself (group 3); from 2.1.296
  // it spreads the options of a platform function first, `{...ul0(Y,X),`
  // (group 4), and our key goes after the spread so that it wins. From 2.1.301
  // the call spells `{remarkPlugins:` again, but further down (math rendering came
  // before it) and with an explicit `urlTransform:U,` destructured from that
  // platform function: our key then goes right after it, so that it wins. From
  // 2.1.304 the components map is a memo built above the call, which passes it as
  // `components:B,` and stands about 1800 chars after H$'s body.
  // The call and its components map are shared with W7 (quote copy).
  let callMemo;
  const call = () => {
    if (callMemo) return callMemo;
    const md = derive(ctx, "W3 react-markdown call", () => ctx.firstAfter(new RegExp(
      `(?<![.\\w$])(${ID})\\((${ID}),\\{(?:(remarkPlugins:)|\\.\\.\\.(${ID})\\([^()]*\\),)`), mdBody, 3200));
    const comps = derive(ctx, "W7 markdown components", () => ctx.firstAfter(
      new RegExp(`components:(?:\\{|(${ID}),)`), md.index, 200));
    return (callMemo = { md, comps });
  };
  const w3 = f.run(["links", "images"], () => {
    derive(ctx, "W3 anchor", () => ctx.once(ANCHORS.urlTransform));
    const { md, comps } = call();
    let platform = md[4], urlAt = md.index + md[0].length - (md[3] ? md[3].length : 0);
    if (md[3] !== undefined) {
      const own = new RegExp(`(?:^|,)urlTransform:(${ID}),$`).exec(src.slice(md.index + md[0].length, comps.index));
      if (own) {
        const opt = derive(ctx, "W3 platform destructure", () => ctx.lastBefore(new RegExp(
          `let\\{(?:[^{}]*,)?urlTransform:${esc(own[1])}[,}][^=]*?=(${ID})\\([^()]*\\)`), md.index, 1200));
        platform = opt[1];
        urlAt = comps.index;
      }
    }
    // A key of the call's own after ours would win and quietly drop our filter.
    if (src.slice(urlAt, comps.index).includes("urlTransform:")) {
      throw new E("W3 own urlTransform: the call spells urlTransform: after our insert point, not as its last key before components:");
    }
    // Its `.urlTransform||` is the anchor itself: that string occurs exactly once.
    // From 2.1.331 the call's function hands its props on as the last argument of a
    // helper (`function Yy(e){...return R_e(...,e)}`), which reads `t.urlTransform||`.
    const direct = new RegExp(`function ${esc(md[2])}\\((${ID})[^)]*\\)\\{[\\s\\S]{0,600}?\\1\\.urlTransform\\|\\|(${ID})`);
    let filter;
    if (ctx.count(direct) === 0) {
      const hand = only(ctx, src, "W3 filter", new RegExp(
        `function ${esc(md[2])}\\((${ID})[^)]*\\)\\{[^{}]{0,300}?return (${ID})\\([^{};]*,\\1\\)\\}`));
      filter = only(ctx, src, "W3 filter", new RegExp(
        `function ${esc(hand[2])}\\(${ID},(${ID})\\)\\{[\\s\\S]{0,600}?\\1\\.urlTransform\\|\\|(${ID})`));
    } else filter = only(ctx, src, "W3 filter", direct);
    // From 2.1.296 the platform function gives live Windows links a filter of its
    // own: it keeps drive-path hrefs and otherwise falls back to the stock one.
    // Ours replaces it, so ours falls back to it.
    let urlFilter = filter[2];
    if (platform !== undefined) {
      const opts = only(ctx, src, "W3 platform options", new RegExp(
        `function ${esc(platform)}\\([^)]*\\)\\{return [^{}]*\\?\\{(?:[^{}]*,)?urlTransform:(${ID})(?:,[^{}]*)?\\}:\\{(?:[^{}]*,)?urlTransform:void 0[,}]`));
      only(ctx, src, "W3 platform filter", new RegExp(
        `function ${esc(opts[1])}\\((${ID})[^)]*\\)\\{[^{}]*return ${esc(filter[2])}\\(\\1[,)]`));
      urlFilter = opts[1];
    }
    return { md, urlAt, urlFilter };
  });

  // ---- md links: W4, the link click handler and its parameters. Up to 2.1.281 the
  // opener is read off the context (`J?.fileOpener`); from 2.1.282 each text chunk
  // is drawn by a memo component that receives it as a prop (`{source:U,fileOpener:Z,...}`).
  // From 2.1.296 the handler also takes the platform as a fourth argument.
  // From 2.1.333 the click is a block with one statement before the call
  // (`onClick:(s)=>{if(b())kSe(s);gft(s,e,o,r)}`, a footnote jump).
  // From 2.1.319 a link is a component of its own standing right before H$
  // (`function X({href:e,...,fileOpener:i,...})`), which the chunk component draws
  // with its fileOpener prop: the click is then inside X, before H$'s body.
  // Uses: the handler name and its first three parameters (event, href, opener).
  const chunkProp = (name) => new RegExp(`\\{(?=(?:[^{}]*,)?source:${ID}[,}])(?:[^{}]*,)?fileOpener:${esc(name)}[,}]`);
  const w4 = f.run(["links"], () => {
    let linkComp = null;
    const linkFrom = Math.max(0, h.index - 900);
    for (const m of src.slice(linkFrom, h.index).matchAll(new RegExp(`function (${ID})\\(${props("href", "fileOpener")}\\)\\{`, "g"))) {
      linkComp = { name: m[1], href: m[2], opener: m[3], end: linkFrom + m.index + m[0].length };
    }
    const clickRe = new RegExp(
      `onClick:\\((${ID})\\)=>(?:\\{(?:[^{};]*;)?)?(${ID})\\(\\1,(${ID}),(?:${esc(cx)}\\?\\.fileOpener|(${ID}))(?:,[^()]*)?\\)`);
    const click = derive(ctx, "W4 link onClick", () => (linkComp
      ? ctx.firstAfter(clickRe, linkComp.end, h.index - linkComp.end)
      : ctx.firstAfter(clickRe, hBody, 1800)));
    if (linkComp) {
      if (click[3] !== linkComp.href || click[4] !== linkComp.opener) {
        throw new E(`W4 link onClick: ${click[0]} does not pass ${linkComp.name}'s href and fileOpener props`);
      }
      const site = derive(ctx, "W4 link component call", () => ctx.firstAfter(new RegExp(
        `\\(${esc(linkComp.name)},\\{(?=(?:[^{}]*,)?href:)(?:[^{}]*,)?fileOpener:(${ID})[,}]`), mdBody, 2500));
      if (!chunkProp(site[1]).test(src.slice(hBody, site.index))) {
        throw new E(`W4 link component call: ${site[1]} is not the chunk component's fileOpener prop`);
      }
    } else if (click[4] !== undefined) {
      if (!chunkProp(click[4]).test(src.slice(hBody, click.index))) {
        throw new E(`W4 link onClick: ${click[4]} is not the chunk component's fileOpener prop`);
      }
    }
    const link = only(ctx, src, "W4 link handler signature", new RegExp(
      `function ${esc(click[2])}\\((${ID}),(${ID}),(${ID})(?:,[^)]*)?\\)\\{`));
    return { click, link };
  });

  // ---- md images: W5, the markdown img component; uses its src and alt locals.
  const w5 = f.run(["images"], () => derive(ctx, "W5 markdown img", () => ctx.firstAfter(new RegExp(
    `img:\\(${props("src", "alt")}\\)=>\\{`), mdBody, 3200)));

  // ---- quote copy: W7, one more key in the components map of the react-markdown
  // call, drawn with the code block's copy button. The map is inline
  // (`components:{`) or the memo's object (`B=k0(()=>({`), which must hold the W5
  // img component. The copy button is the first `<jsx>(X,{getText:` right after the
  // W1 anchor, and its props must hold `className:<css>.copyButton`; only X is used,
  // so the getText body may be anything (2.1.330 made it a block).
  const w7 = f.run(["quote"], () => {
    const { md, comps } = call();
    let quoteAt = comps.index + comps[0].length;
    if (comps[1] !== undefined) {
      const memo = derive(ctx, "W7 components memo", () => ctx.lastBefore(new RegExp(
        `(?<![.\\w$])${esc(comps[1])}=${ID}\\(\\(\\)=>\\(\\{`), md.index, 1200));
      quoteAt = memo.index + memo[0].length;
      const close = derive(ctx, "W7 components memo", () => ctx.matchBracket(quoteAt - 1));
      if (!/img:\(/.test(src.slice(quoteAt, close))) throw new E(`W7 components memo: ${comps[1]} holds no img: component`);
    }
    // From 2.1.334 optional members come first among the children (`children:[t?.tools,X(copy,...`).
    const copyFrom = copyButtonStart(src, codeEnd);
    const copy = derive(ctx, "W7 copy button", () => ctx.firstAfter(new RegExp(
      `(?<![.\\w$])${esc(pre[2])}\\((${ID}),\\{getText:`), copyFrom, 0));
    const props_ = copy.index + copy[0].length - "{getText:".length;
    const end = derive(ctx, "W7 copy button", () => ctx.matchBracket(props_));
    if (end > arrayClose) throw new E("W7 copy button: its props run past the code block's children");
    if (!new RegExp(`[,{]className:${esc(css[1])}\\.copyButton[,}]`).test(src.slice(props_, end + 1))) {
      throw new E(`W7 copy button: ${copy[1]} gets no className:${css[1]}.copyButton`);
    }
    return { quoteAt, copyButton: copy[1] };
  });

  const names = {
    jsx: pre[2], jsxs: jsxs[1], useRef: ownRef[2], useEffect: refEffect[3],
    useState: stateCallback[3], useCallback: stateCallback[5], urlFilter: w3 ? w3.urlFilter : null,
    copyButton: w7 ? w7.copyButton : null, css: css[1],
  };
  const help = helpersText(names, languageOf(ctx), platformOf(ctx));
  if (/__CC_[A-Z]+__/.test(help)) throw new E("CC-HELP: a placeholder is left after substitution");
  const edits = [
    { at: code.index, text: "/*CC-HELP*/" + help },
    { at: hBody, text: `/*CC-CTX*/if(${cx})globalThis.__ccCtx=${cx};` },
  ];
  if (!f.out.has("links") || !f.out.has("images")) edits.push({ at: w3.urlAt, text: "/*CC-URL*/urlTransform:__ccUrl," });
  if (!f.out.has("links")) {
    const [ev, href, fileOpener] = [w4.link[1], w4.link[2], w4.link[3]];
    edits.push({ at: w4.link.index + w4.link[0].length, text: `/*CC-LINK*/if(__ccLink(${ev},${href},${fileOpener}))return;` });
  }
  if (!f.out.has("images")) {
    edits.push({ at: w5.index + w5[0].length, text: `/*CC-MDIMG*/{let __ccR=__ccImg(${w5[1]},${w5[2]});if(__ccR)return __ccR}` });
  }
  edits.push({ at: arrayClose, text: `,/*CC-CODE*/__ccCodeBar(${code[2]})` });
  if (!f.out.has("quote")) edits.push({ at: w7.quoteAt, text: "/*CC-QUOTE*/blockquote:__ccQuote," });
  const symbols = { ...names, markdownComponent: h[1], context: cx, codeBlock: code[1] };
  if (w3) symbols.markdown = w3.md[2];
  if (w4) symbols.link = w4.click[2];
  return { edits, requires: [], symbols, notes: [], degraded: f.degraded };
}

function planHost(src, ctx) {
  const E = ctx.LayoutError;
  if (ctx.count("__cc") !== 0) throw new E("pristine extension.js already contains __cc names");
  // H2 is core: the five request handlers. H1 (CC-OPEN, file tabs) is optional:
  // the handlers read none of its names.
  const h2 = only(ctx, src, "H2 processRequest", HOST_RES.H2);
  const f = featureRunner(ctx);
  const h1 = f.run(["tabs"], () => {
    const m = only(ctx, src, "H1 openFile folder branch", HOST_RES.H1);
    // A flag the catch does not clear is a shape no build has had. (A reset without
    // a declared flag does not match H1 at all: \4 then matches only the empty name.)
    if ((m[4] === undefined) !== (m[6] === "")) {
      throw new E(`H1 openFile folder branch: exists flag ${m[4] ?? "(none)"} and catch{${m[6]}} do not pair`);
    }
    return m;
  });
  // A paired flag is true exactly when the stat did not throw; CC-OPEN reads it so
  // that a missing file goes on to the stock warning.
  const exists = h1 ? h1[4] : undefined;
  const snippets = hostSnippets({ req: h2[1], uri: h1 ? h1[1] : "__ccNoUri", path: h1 ? h1[3] : "__ccNoPath", exists, platform: platformOf(ctx) });
  const h2At = h2.index + `async processRequest(${h2[1]},${h2[2]}){`.length;
  const edits = H2_ORDER.map((key) => ({ at: h2At, text: snippets[key] }));
  if (h1) edits.push({ at: h1.index + h1[0].length, text: snippets.open });
  return {
    edits,
    requires: [],
    symbols: { request: h2[1], ...(h1 ? { uri: h1[1], path: h1[3] } : {}), ...(exists === undefined ? {} : { exists }) },
    notes: [],
    degraded: f.degraded,
  };
}

export default {
  id: "chat-media",
  targets: ["webview", "host"],
  plan(target, src, ctx) {
    if (target === "webview") return planWebview(src, ctx);
    if (target === "host") return planHost(src, ctx);
    throw new ctx.LayoutError(`chat-media has no target ${target}`);
  },
};
