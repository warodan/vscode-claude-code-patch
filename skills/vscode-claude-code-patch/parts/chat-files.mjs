import fs from "node:fs";

export const ANCHOR = "{hostReportsDocumentCloses:!0});";
/**
 * The session manager statement right after ANCHOR: an optional `if(` (2.1.333) and up
 * to three argument-less calls before `q=new C(G,U)`, then `;` or `,`. Groups: 1 `if(`,
 * 2 the calls, 3 q, 4 C, 5 G, 6 U, 7 the terminator.
 */
export const MANAGER_RE = /^(if\()?((?:[\w$]+(?:\.[\w$]+)*\(\),){0,3})([\w$]+)=new ([\w$]+)\(([\w$]+),([\w$]+)\)([;,])/;
const esc = (s) => s.replace(/[$]/g, "\\$&");
/**
 * The session manager statement after ANCHOR at `at`: { m, inIf, start, end } (m shaped
 * as MANAGER_RE's match, the statement spans [start, end), CC-SESS goes at end), or null.
 * MANAGER_RE right after the anchor first. From 2.1.334 other statements stand between
 * them: then the one assignment `f=new C(G,U),` inside the condition of the first `if(`
 * within 400 chars (F-binding then checks that f is the binding declared before the
 * anchor). `matchBracket(i)` gives the offset of the bracket closing the one at i.
 */
export function locateManager(src, at, matchBracket) {
  const end = at + ANCHOR.length;
  const m = MANAGER_RE.exec(src.slice(end));
  if (m) return m[1] && m[7] !== "," ? null : { m, inIf: Boolean(m[1]), start: end, end: end + m[0].length };
  const ifAt = src.indexOf("if(", end);
  if (ifAt < 0 || ifAt - end > 400) return null;
  let close;
  try { close = matchBracket(ifAt + 2); } catch { return null; }
  const re = /(?<=[,(])([\w$]+)=new ([\w$]+)\(([\w$]+),([\w$]+)\),/g;
  const body = src.slice(ifAt + 2, close);
  const hits = [...body.matchAll(re)];
  if (hits.length !== 1) return null;
  const h = hits[0], start = ifAt + 2 + h.index;
  return { m: [h[0], "", "", h[1], h[2], h[3], h[4], ","], inIf: true, start, end: start + h[0].length };
}
/** Languages of the label table in the asset; the configured one replaces __CC_LANG__. */
export const LANGUAGES = Object.freeze(["en", "ru"]);
export function helpersText(language = "en") {
  if (!LANGUAGES.includes(language)) throw new TypeError(`chat-files: unknown language ${JSON.stringify(language)}`);
  return fs.readFileSync(new URL("../assets/files-helpers.js", import.meta.url), "utf8")
    .split(/\r?\n/).filter((s) => s.trim() && !/^\s*\/\//.test(s)).map((s) => s.trim()).join("\n")
    .split("__CC_LANG__").join(language) + "\n";
}
function derive(ctx, label, fn) {
  try { return fn(); } catch (e) {
    if (e && e.name === "LayoutError") throw new ctx.LayoutError(`${label}: ${e.message}`);
    throw e;
  }
}
function guard(ctx, label, ok) {
  if (!ok) throw new ctx.LayoutError(`${label}: layout mismatch`);
}

export default {
  id: "chat-files",
  targets: ["webview"],
  plan(target, src, ctx) {
    if (target !== "webview") throw new ctx.LayoutError(`chat-files: unsupported target ${target}`);
    const at = derive(ctx, "F-anchor", () => ctx.once(ANCHOR)), end = at + ANCHOR.length;
    // The manager statement ends in `;` up to 2.1.327; from 2.1.330 it continues as a
    // comma expression (`c=new Rge(l,d),KHt(document);`). CC-SESS goes right after the
    // `;` or `,`: after a comma it ends that expression with its own first assignment
    // and the rest (`KHt(document);`) follows as a statement of its own, in the same
    // order. The statement is a plain expression (the binding is declared earlier,
    // F-binding), never a declaration list, so the split cannot turn into `let ...,x;`.
    // From 2.1.333 the assignment stands inside an if condition, after a call or two:
    // `if(Jee.addSignInLook(),c=new Bz(l,u),ete.addHeaderLook(),!window...)`. There
    // CC-SESS is one comma expression of its own, so the condition and its value stay.
    // From 2.1.334 other statements come first and the if condition opens with a longer
    // call: `X.addSignInLook();let h=A(),b=()=>...;if(c.add((j)=>{...}),f=new MV(p,m),...)`
    // (locateManager above).
    const before = src.slice(Math.max(0, at - 300), at);
    const loc = locateManager(src, at, ctx.matchBracket);
    guard(ctx, "F-manager", loc);
    const { m, inIf, end: insertAt } = loc;
    const [q, managerClass, context] = [m[3], m[4], m[6]];
    guard(ctx, "F-binding", new RegExp(`(?:,|let )${esc(q)}=void 0,`).test(before));
    guard(ctx, "F-context", before.includes(`,${context}=new `));
    const cls = derive(ctx, "F-activeSession", () => ctx.once(`class ${managerClass}{`)) + `class ${managerClass}{`.length;
    guard(ctx, "F-activeSession", src.slice(cls, cls + 3000).includes("activeSession="));
    guard(ctx, "F-row", ctx.count(/class [\w$]+\{type;content;parentToolUseId;sdkParentToolUseId;/) === 1);
    guard(ctx, "F-ReadCoalesced", src.includes('"ReadCoalesced"'));
    guard(ctx, "F-fileReads", ctx.count("input:{fileReads:") === 1);
    guard(ctx, "F-pristine", ctx.count("__cc") === 0);
    const language = ctx.options?.language ?? "en";
    if (!LANGUAGES.includes(language)) throw new ctx.LayoutError(`chat-files: unknown language ${JSON.stringify(language)}`);
    return {
      edits: [
        { at: insertAt, text: inIf
          ? `/*CC-SESS*/(globalThis.__ccSessions=${q},globalThis.__ccFilesCtx=${context},(()=>{try{__ccFilesBoot()}catch(__ccE){}})()),`
          : `/*CC-SESS*/globalThis.__ccSessions=${q};globalThis.__ccFilesCtx=${context};try{__ccFilesBoot()}catch(__ccE){}` },
        { at: src.length, text: "\n/*CC-FILES*/" + helpersText(language) },
      ],
      requires: [], symbols: { manager: q, managerClass, context }, notes: [],
    };
  },
};
