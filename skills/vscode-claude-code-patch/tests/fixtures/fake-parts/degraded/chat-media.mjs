// Fake `chat-media` that leaves one optional feature out on each target (T-E26): every
// marker of its row as a comment at the end, except CC-QUOTE (quote copy) on webview and
// CC-OPEN (file tabs) on host, and a valid `degraded` naming them.
const KEEP = {
  webview: ["CC-HELP", "CC-CTX", "CC-URL", "CC-LINK", "CC-MDIMG", "CC-CODE"],
  host: ["CC-CAPS", "CC-REVEAL", "CC-READIMG", "CC-PHOTOS", "CC-PS"],
};
const DEGRADED = {
  webview: [{ feature: "quote copy", reason: "W7 fake: the copy button moved" }],
  host: [{ feature: "file tabs", reason: "H1 fake: no folder branch" }],
};
export default {
  id: "chat-media",
  targets: ["webview", "host"],
  plan(target, src) {
    return {
      edits: KEEP[target].map((m) => ({ at: src.length, text: `\n/*${m}*/\n` })),
      requires: [], symbols: {}, notes: [], degraded: DEGRADED[target],
    };
  },
};
