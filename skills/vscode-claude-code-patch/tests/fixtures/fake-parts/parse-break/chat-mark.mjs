// Fake `chat-mark` whose webview edit does not parse (T-E28): a stray "}" at the top level.
export default {
  id: "chat-mark",
  targets: ["webview"],
  plan(target, src) {
    return { edits: [{ at: src.length, text: "\n/*CC-MARK*/ }{ \n" }], requires: [], symbols: {}, notes: [] };
  },
};
