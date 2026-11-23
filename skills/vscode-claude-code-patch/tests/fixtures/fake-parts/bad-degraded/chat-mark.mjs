// Fake `chat-mark` whose `degraded` entry has no reason (T-E26, T-E27): checkPlan refuses the part.
export default {
  id: "chat-mark",
  targets: ["webview"],
  plan(target, src) {
    return { edits: [{ at: src.length, text: "\n/*CC-MARK*/\n" }], requires: [], degraded: [{ feature: "marking" }] };
  },
};
