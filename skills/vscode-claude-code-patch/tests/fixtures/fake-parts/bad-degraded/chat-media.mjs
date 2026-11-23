// Fake `chat-media` whose `degraded` is not a list (T-E27): checkPlan refuses the part.
export default {
  id: "chat-media",
  targets: ["webview", "host"],
  plan(target, src) {
    const text = target === "host" ? "\n/*CC-OPEN*/\n" : "\n/*CC-CTX*/\n";
    return { edits: [{ at: src.length, text }], requires: [], degraded: { feature: "quote copy", reason: "not in a list" } };
  },
};
