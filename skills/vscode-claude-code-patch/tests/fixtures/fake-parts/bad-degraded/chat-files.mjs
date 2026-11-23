// Fake `chat-files` whose second `degraded` entry has a reason of two lines (T-E27):
// a DEGRADED line must stay one line, so checkPlan refuses the part.
export default {
  id: "chat-files",
  targets: ["webview"],
  plan(target, src) {
    return {
      edits: [{ at: src.length, text: "\n/*CC-FILES*/\n" }], requires: [],
      degraded: [{ feature: "panel", reason: "one line" }, { feature: "sessions", reason: "line one\nline two" }],
    };
  },
};
