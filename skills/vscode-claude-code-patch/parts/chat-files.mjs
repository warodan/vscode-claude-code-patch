import fs from "node:fs";

export const ANCHOR = "{hostReportsDocumentCloses:!0});";
/**
 * The session manager statement right after ANCHOR: an optional `if(` (2.1.333) and up
 * to three argument-less calls before `q=new C(G,U)`, then `;` or `,`. Groups: 1 `if(`,
 * 2 the calls, 3 q, 4 C, 5 G, 6 U, 7 the terminator.
 */
export const MANAGER_RE = /^(if\()?((?:[\w$]+(?:\.[\w$]+)*\(\),){0,3})([\w$]+)=new ([\w$]+)\(([\w$]+),([\w$]+)\)([;,])/;
const esc = (s) => s.replace(/[$]/g, "\\$&");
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
    const m = MANAGER_RE.exec(src.slice(end));
    guard(ctx, "F-manager", m && (!m[1] || m[7] === ","));
    const [inIf, q, managerClass, context] = [Boolean(m[1]), m[3], m[4], m[6]];
    const before = src.slice(Math.max(0, at - 300), at);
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
        { at: end + m[0].length, text: inIf
          ? `/*CC-SESS*/(globalThis.__ccSessions=${q},globalThis.__ccFilesCtx=${context},(()=>{try{__ccFilesBoot()}catch(__ccE){}})()),`
          : `/*CC-SESS*/globalThis.__ccSessions=${q};globalThis.__ccFilesCtx=${context};try{__ccFilesBoot()}catch(__ccE){}` },
        { at: src.length, text: "\n/*CC-FILES*/" + helpersText(language) },
      ],
      requires: [], symbols: { manager: q, managerClass, context }, notes: [],
    };
  },
};
