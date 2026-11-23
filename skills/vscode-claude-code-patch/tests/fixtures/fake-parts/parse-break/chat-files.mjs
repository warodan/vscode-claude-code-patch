// Fake `chat-files` whose webview edit does not parse either (T-E28): with parse-break's
// chat-mark no single part's removal gives a file that parses.
export default {
  id: "chat-files",
  targets: ["webview"],
  plan(target, src) {
    return { edits: [{ at: src.length, text: "\n/*CC-FILES*/ }{ \n" }], requires: [], symbols: {}, notes: [] };
  },
};
