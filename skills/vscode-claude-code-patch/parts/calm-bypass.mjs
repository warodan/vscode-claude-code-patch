import fs from "node:fs";

/** The stylesheet of the asset without its comments, one rule per line. */
export function cssText() {
  return fs.readFileSync(new URL("../assets/calm-bypass.css", import.meta.url), "utf8")
    .replace(/\/\*[^]*?\*\//g, "")
    .split(/\r?\n/).map((s) => s.trim()).filter(Boolean).join("\n");
}

/** The inserted script: one <style id="__cc-calm"> in the head, once per document. */
export function insertText() {
  return "\n/*CC-CALM*/(function(){try{var d=document;if(d.getElementById(\"__cc-calm\"))return;" +
    "var s=d.createElement(\"style\");s.id=\"__cc-calm\";s.textContent=" + JSON.stringify(cssText()) +
    ";(d.head||d.documentElement).appendChild(s)}catch(e){}})();\n";
}

function some(ctx, label, needle) {
  if (!ctx.count(needle)) throw new ctx.LayoutError(`${label}: not found`);
}

// The stylesheets are not a target: the guards pin, in the webview bundle, the
// attribute values the rules key on, so a renamed mode or attribute is UNSAFE, not silent.
export default {
  id: "calm-bypass",
  targets: ["webview"],
  plan(target, src, ctx) {
    if (target !== "webview") throw new ctx.LayoutError(`calm-bypass: unsupported target ${target}`);
    some(ctx, "B1", '"data-permission-mode":');
    some(ctx, "B2", '"bypassPermissions"');
    some(ctx, "B3", '"data-look"');
    if (ctx.count("__cc-calm")) throw new ctx.LayoutError("B4: pristine contains __cc-calm");
    return { edits: [{ at: src.length, text: insertText() }], requires: [], symbols: {}, notes: [] };
  },
};
