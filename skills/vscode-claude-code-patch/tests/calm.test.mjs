import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { loadFixtures, skipWithoutFixtures } from "./lib/fixtures.mjs";
import { loadPart, runPlan, planError, build, parseWebview, contractProblems } from "./lib/b-harness.mjs";
import { cssText, insertText } from "../parts/calm-bypass.mjs";

test("C-1 the stylesheet: one rule a line, no comment, no marker, every rule about the bypass mode", () => {
  const css = cssText();
  assert.ok(css.length > 0);
  assert.ok(!css.includes("/*"), "comments are stripped");
  assert.ok(!/CC-[A-Z]/.test(css), "no marker-like text");
  for (const line of css.split("\n")) {
    assert.match(line, /^[^{}]+\{[^{}]+\}$/, `one rule: ${line}`);
    assert.match(line.slice(0, line.indexOf("{")), /=bypassPermissions\]/, `keys on the bypass mode: ${line}`);
    assert.ok(!/_[A-Za-z0-9-]{6}\b/.test(line.replace(/"[^"]*"/g, "")), `no build hash in a class name: ${line}`);
  }
});

test("C-2 the inserted script adds one <style> to the head, and only once", () => {
  const head = { children: [], appendChild(el) { this.children.push(el); return el; } };
  const sb = vm.createContext({
    document: {
      head,
      documentElement: head,
      createElement: (tag) => ({ tagName: tag, id: "", textContent: "" }),
      getElementById: (id) => head.children.find((e) => e.id === id) || null,
    },
  });
  const code = '"use strict";' + insertText();
  vm.runInContext(code, sb);
  vm.runInContext(code, sb);
  assert.equal(head.children.length, 1);
  assert.equal(head.children[0].tagName, "style");
  assert.equal(head.children[0].id, "__cc-calm");
  assert.equal(head.children[0].textContent, cssText());
});

test("C-3 the inserted script never throws without a document", () => {
  vm.runInContext('"use strict";' + insertText(), vm.createContext({}));
});

const fx = loadFixtures();
test("C-4 plan(): guards B1-B4 on the fixture, one insert at the end that parses", { skip: skipWithoutFixtures(fx) }, async () => {
  const part = await loadPart("calm-bypass");
  const src = { webview: fx.read("index.js.orig"), host: fx.read("extension.js"), version: fx.version };
  if (!src.webview.includes('"data-look"')) {
    // Builds before the new look (2.1.280) are refused, not guessed at.
    const e = planError(part, "webview", src);
    assert.equal(e.name, "LayoutError");
    assert.ok(/^B\d:/.test(e.message), e.message);
    return;
  }
  const plan = runPlan(part, "webview", src);
  assert.deepEqual(plan.edits, [{ at: src.webview.length, text: insertText() }]);
  assert.deepEqual(contractProblems("calm-bypass", "webview", src.webview, plan), []);
  parseWebview(build(src.webview, plan.edits));
  const strip = (needle) => src.webview.split(needle).join(needle.replace(/a/g, "x"));
  for (const [label, webview] of [
    ["B1", strip('"data-permission-mode":')],
    ["B2", strip('"bypassPermissions"')],
    ["B3", strip('"data-look"')],
    ["B4", src.webview + "\nvar x='__cc-calm';"],
  ]) {
    const e = planError(part, "webview", { ...src, webview });
    assert.equal(e.name, "LayoutError", label);
    assert.ok(e.message.startsWith(label + ":"), `${label} -> ${e.message}`);
  }
});
