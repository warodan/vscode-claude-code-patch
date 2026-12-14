# Internals

How the engine and the six parts work. Read this to debug a build or to
re-teach an anchor; running the skill needs only `SKILL.md`. Offsets and names
marked 2.1.280 are that extension version's and exist for comparison; the code
derives them on every build.

Where to look:

- a build, a guard or a write behaves unexpectedly: [One build, step by step](#one-build-step-by-step),
  [Markers](#markers), [State, ledger, cache, lock, hook](#state-ledger-cache-lock-hook)
- an anchor to re-teach: [The part interface](#the-part-interface), then the part's own section:
  [composer panel](#the-composer-panel-layout-liblayoutmjs), [`context-meter`](#context-meter),
  [`chat-media` webview](#chat-media-webview), [`chat-media` host](#chat-media-host-extensionjs),
  [`chat-icons`](#chat-icons), [`chat-mark` and `chat-files`](#chat-mark-and-chat-files),
  [`chat-attention`](#chat-attention-experimental), [`calm-bypass`](#calm-bypass)
- a line of output: [Reading the output in full](#reading-the-output-in-full),
  [`--ensure` and its message](#--ensure-and-its-message), [Preview ceiling](#preview-ceiling)
- the suite: [Tests](#tests); which file does what: [Files](#files)

## Files

| file | role |
| --- | --- |
| `claude_code_patch.mjs` | engine and CLI: installations, state files, lock, hook, build, write. Imports only Node built-ins; the part modules and `lib/layout.mjs` are loaded with `import()` inside `try/catch`, and only by a build, `--verify` and `--status` |
| `lib/layout.mjs` | `Layout` (the composer panel), `LayoutError`, the `ctx` helpers (`makeCtx`, with `ctx.options`), `applyEdits` - the one implementation of the insertion order |
| `parts/context-meter.mjs` | the ring (v1's edits; in English its output is byte for byte v1's), tooltips per language |
| `parts/chat-media.mjs` | path cards, previews, viewer, links, quotes: seven webview inserts and six host inserts; `FEATURES` (the optional features a build may leave out) |
| `parts/chat-icons.mjs` | the user's composer buttons from the config: `validateButtons`, the icon outlines (`ICONS`), the part's own tooltips per language |
| `parts/chat-mark.mjs` | Insert path and rectangle marks: guards only, one insert at the end of the webview |
| `parts/chat-files.mjs` | the chat files panel: one anchor (`CC-SESS`), one insert at the end |
| `parts/chat-attention.mjs` | the contents list of marked lines (experimental): guards only, one insert at the end |
| `parts/calm-bypass.mjs`, `assets/calm-bypass.css` | the bypass mode without red: guards only, one insert at the end that adds the stylesheet |
| `assets/mark-helpers.js`, `assets/files-helpers.js`, `assets/attention-helpers.js` | the helper blocks of those three parts, with their label tables |
| `assets/webview-helpers.js` | source of the `CC-HELP` block chat-media inserts into the webview, with its label table |
| `assets/host-snippets.mjs` | the six host snippets |
| `tools/mirror.mjs` | exact mirror of a copy of the skill plus a sha1 comparison of both trees (self-repair) |
| `tests/` | the suite and its runner (last section) |

**Languages.** Every label, caption and tooltip a part adds, and the header chat-mark puts into
the prompt box, comes from a table per language (`en`, `ru`) with the same keys. The tables sit in
the assets and parts as ASCII (non-ASCII as `\u` escapes); a part replaces the one `__CC_LANG__`
placeholder with the configured language at build time, so both tables ship and only the chosen one
is read. Host error texts (`unsupported path`, `Photoshop.exe not found`) are English in both.

## One build, step by step

`buildInstall()` does this per installation; `--verify` and `--dry-run` run the
same steps with writing switched off.

1. **Read both targets once** (`readTargets`): `webview` = `webview\index.js`, `host` = `extension.js`. The pristine copy is `<file>.orig` when it exists, else the file itself.
2. **Guards, before any `plan()`.** Current file: a marker outside the table below (`foreign CC markers`), or markers without `.orig`, refuses the target. Pristine copy: any marker, or a sha1 (first 12 hex) different from the ledger's entry for this version and target, refuses it. A refused target prints `REFUSED <target>: <reason>` and takes every part that has this target out of the build, on every target of the installation.
3. **Panel:** `readToolbar()` builds one `Layout` on the pristine webview, or returns `null` with the reason (`layout:` line of `--verify`).
4. **Plan** every remaining enabled part, in part order, on each of its targets (`planPart`): load the module, build `ctx` (`makeCtx`, with `ctx.options` = the config's `language` and a deep-frozen copy of its `buttons`), call `plan(target, src, ctx)`, check the answer (`checkPlan`). A part whose plan has no edit on any target (`chat-icons` without buttons) is `SAFE TO PATCH` and says `nothing to insert (<its first note>)` instead of `applied`. A module that does not load, a failed check or any exception from `plan()` on any target makes the whole part UNSAFE on every target; the other parts go on. The lines: `UNSAFE: <part>/<target>: <ErrorName>: <message>` for an exception of `plan()` or a failed check (`firstLine`: the name is left out for a plain `Error`, so the engine's own checks read `UNSAFE: <part>/<target>: <message>`); `UNSAFE: <part>: <reason>` when the part's module or `lib/layout.mjs` does not load (`module did not load: ...`, `lib/layout.mjs failed to load: ...`), which applies to every target.
   **Per-feature degradation.** A plan may also answer `degraded: [{feature, reason}]`: optional features the part left out, the rest of its edits built (only `chat-media` has them: [`FEATURES`](#chat-media-webview)). `planPart` returns them as `[{target, feature, reason}]`. A part that is not UNSAFE prints one `  DEGRADED: <part>/<target>: <feature>: <reason>` per entry after the UNSAFE lines (problem lines, so they reach the Details of `--ensure`), its verdict gets ` (degraded: <features>)`, a build still writes it, and the run exits 1 (build, `--verify`, `--dry-run`): it needs a repair. Its fingerprint is recorded like any written target's, so `--ensure` reports it on the session the rebuild happens, as it does UNSAFE.
5. **Assemble** each target (`assemble`): `run-plumbing` first if any built part asked for it, then the edits of each built part in part order, through one `applyEdits`. Every marker is recounted: a count that differs from the number of edits carrying it makes its owner UNSAFE, and assembly repeats without it.
6. **Parse** each assembled target (`parseError`): webview with `new vm.Script(src)` and again with `"use strict";` in front (the bundle loads as a module); host inside the CommonJS wrapper `(function (exports, require, module, __filename, __dirname) {...})`. **Parse isolation:** on a failure with more than one part built, the engine assembles once per part with that part left out (in memory); every part whose removal alone gives a clean assembly (marker counts right, every target parses) is refused, `UNSAFE: <part>/<target>: build does not parse with it (<parse error>)` (`<target>`: a failing target of that part), and the rest is assembled and parsed again. When no single removal helps (two parts that each break it, or only one part built): `UNSAFE: parse <target>: <error>` and `Fatal`, nothing is written to any target, exit 1. Either way nothing is written unless the assembled file parses.
7. **Restore** a target that no enabled part touches but that has an `.orig`: only after the `.orig` passes the pristine guards and the parse check; otherwise it is left as it is, exit 1.
8. **Write, host first, then webview** (`writeTarget`). The `.orig` is written first, from the pristine text in memory, then the target. Every file (targets, `.orig`, state files, `settings.json`) goes through `writeAtomic`: write `<file>.ccp-tmp-<pid>` beside it, read it back and compare sha1, rename over the file, retrying a rename refused with `EPERM`, `EBUSY` or `EACCES` up to 10 times, 100 ms apart. Any failure removes the tmp and leaves the file as it was. A failed host write takes the host parts out and rebuilds the webview once without them. A failed webview write after a good host write leaves the host patched; its inserts answer only `cc_*` requests, apart from `CC-OPEN`.
9. A target whose enabled parts all failed and which has an `.orig` is left as it is: `[=] <target> left as it is: it still carries the build of a previous run`.
10. **Cache and ledger.** Each target written, restored or deliberately left gets its fingerprint in the cache; a `Fatal` or a failed write records none. A version's ledger entry gets the pristine sha1 of each built target it did not have yet. Leftover `*.ccp-tmp-*` files beside the targets and in the state folder are removed under the lock at the start of the next build or `--revert`.

**One installation's failure.** A build, `--verify` and `--ensure`
(`buildAll`) run each installation (its leftover removal and steps 1-9) inside
one `try/catch`; an error there (a target that cannot be read because another
process holds it, a folder VS Code is deleting) prints `  [!] <installation
folder>: <first line>`, gives that installation no cache entry and no ledger
addition, and the loop goes on with the next one; exit 1 (`--ensure`: a Details
entry of its systemMessage, exit 0). No stack trace is printed. Obsolete version folders that
VS Code has not deleted yet are built too; one of them held open or half deleted
gives this line instead of stopping the command.

`--revert` does not go through these steps: under the lock it writes `paused:
true` to the config first, then restores each target from its `.orig` (after the
pristine guards and the parse check; foreign markers are thrown away and named),
deletes the `.orig`, and records the fingerprints. It loads no part and no
`lib/layout.mjs`. Markers without an `.orig` are exit 1 with advice to reinstall
the extension. Each target is its own `try/catch` around read, guards, write and
unlink: an error prints `  [!] <installation folder> <target>: <first line>`, the
other target and the other installations go on, exit 1; `paused: true` stays the
first write. With an unreadable ledger it restores without the sha1 part of the
pristine guard (the marker guard and the parse check stay) and prints once
`ledger unreadable: .orig restored without the sha1 check (<ledger path>)`; the
exit code is what it would be without that.

## Markers

`ANY_MARKER = /\/\*CC-[A-Z]+(?::[\w-]+)?\*\//` - every guard sees the whole
namespace (a suffix may hold `-`, as button ids do). The owners are an engine
constant (`MARKERS`), so they are known even when a module fails to load:

| owner | target | markers |
| --- | --- | --- |
| engine (`run-plumbing`) | webview | `CC-RUN` x2 |
| `context-meter` | webview | `CC-BTN:context`, `CC-PIE` (only when the ring is drawn) |
| `chat-media` | webview | `CC-HELP`, `CC-CTX`, `CC-URL`, `CC-LINK`, `CC-MDIMG`, `CC-CODE`, `CC-QUOTE` |
| `chat-media` | host | `CC-OPEN`, `CC-CAPS`, `CC-REVEAL`, `CC-READIMG`, `CC-PHOTOS`, `CC-PS` |
| `chat-icons` | webview | `CC-SEND` x2 (only with a send button), the family `CC-ICON:*`: one `CC-ICON:<id>` per button |
| `chat-mark` | webview | `CC-MARK` |
| `chat-files` | webview | `CC-SESS`, `CC-FILES` |
| `chat-attention` | webview | `CC-ATTN` |
| `calm-bypass` | webview | `CC-CALM` |

A row name ending in `:*` is a family: `chat-icons` owns every `CC-ICON:<id>`,
whatever the config holds now, so a file built with other buttons (or by an
older build) is taken over, not refused. A file patched by v1 with its default
button carries only names of this table, so it is not foreign; v1's custom
buttons (`CC-BTN:usage`, `CC-BTN:my-cmd` and so on) are.

`OPTIONAL_MARKERS` (engine) names the markers of chat-media's optional features
(`CC-URL`, `CC-LINK`, `CC-MDIMG`, `CC-QUOTE`, host `CC-OPEN`) and the features each
carries; `--status` reads it. It must agree with `FEATURES` in `parts/chat-media.mjs`.

## The part interface

```js
export default {
  id: "chat-media",              // = file name = entry in the engine's PARTS
  targets: ["webview", "host"],  // must equal the engine's MARKERS row
  plan(target, src, ctx) {       // src: the PRISTINE copy of the target; writes nothing
    return { edits: [{ at, text }], requires: [], symbols: {}, notes: [], degraded: [] };
    // degraded is optional; or throw new ctx.LayoutError("what did not match")
  },
};
```

- `ctx` is frozen: `version, target, LayoutError, toolbar, toolbarError, options, once, count, lastBefore, firstAfter, matchBracket, escapeRe`; the helpers are bound to `src`. `toolbar` is the `Layout` of the pristine webview (for every target) or `null`, with `toolbarError` then. `options` is `{language, buttons}` from the config (`language` defaults to `"en"`, `buttons` to `[]`); parts read `ctx.options?.language ?? "en"`.
- `checkPlan` requires: `edits` is a list of insertions `{at, text}` with `0 <= at <= src.length`; every `text` carries exactly one marker, and it is on this part's row for this target (by name or by family); `requires` is a subset of `["run-plumbing"]`; `degraded`, when present, is a list of `{feature, reason}`, both non-empty one-line strings (else `degraded is not a list` or `degraded <i> is not {feature, reason} of one-line texts`, and the part is UNSAFE).
- The default export of `chat-icons` also carries `validateButtons`: `--buttons <file>` checks the list with it before anything is written.
- `run-plumbing` is impossible when `toolbar` is `null` or the panel's context is named `cc` or `ca` (its text declares both).
- `symbols` and `notes` are returned but not printed; the `layout:` line of `--verify` shows the panel's names.
- A name an insert declares itself starts with `__cc` (`__ccR`, `__ccT`, the host snippets' locals), so it can never collide with a minified name. Two exceptions, both v1 text kept byte for byte for T-E1: `run-plumbing` declares `cc` and `ca` (and is refused when the panel's context has one of those names), and the ring's IIFE in `parts/context-meter.mjs` declares `cr cu cw ct cg cm cp cf cs ce cv`. A clash of those eleven with the derived `session`, `jsx` or `jsxs` is not guarded yet (deferred): a future bundle that gives one of them such a name makes the composer throw on render. On 2.1.280 and 2.1.281 the three are `$`, `F`, `R`.

**Order at one point.** `applyEdits(src, edits)` sorts by `at`, ties in list
order: the earlier edit lands further left. The engine concatenates the lists as
`run-plumbing`, `context-meter`, `chat-media`, `chat-icons`, so the slot after
`/` reads: the ring button, then the user's buttons in list order.

**`run-plumbing`** (engine, requested by `context-meter` always and by
`chat-icons` when a command button is configured):
`,onRunSlash:__ccRun,onCanRunSlash:__ccCan/*CC-RUN*/` before the end of the panel
signature, and at the panel's call site two props that look a label up in
`<ctx>.commandRegistry` (`findCommandByLabel`) and run it (`executeCommand`).

## The composer panel: `Layout` (`lib/layout.mjs`)

Only the anchor is hardcoded; every other field is derived. Each failure is a
`LayoutError` with the message shown.

| field | derivation | error |
| --- | --- | --- |
| `anchorAt` | `ANCHOR = 'title:"Show command menu (/)"'`, exactly once | `anchor '...' found N times (expected exactly 1)` |
| `jsx`, `childrenAt` | last `children:\[([\w$]+)\(` in the 900 chars before the anchor | `no toolbar 'children:[' array before the anchor` |
| `jsxs` | last `([\w$]+)\("div",\{` before that, not after `.`/a name char; may be absent (`jsxs=-`) | - |
| `styles` | `className:([\w$]+)\.menuButton` in the same window | `no CSS-module object (className:X.menuButton)` |
| `insertFn` | `onInsertAtMention:([\w$]+)[,}]` in the same window | `no text-insertion callback (onInsertAtMention:X)` |
| `afterSlashAt` | the last `X("button",{` before the anchor must contain it; the slot is right after its closing `)` and the `,` that follows | `no button element wrapping the anchor`, `the anchor is not inside the button element it should belong to`, `unexpected token after the slash-command button element` |
| `spacerEnd` | `X("div",{className:Y.spacer}),` at most 4000 chars after the anchor | `no toolbar spacer element (right-hand group)`, `nearest spacer is N chars past the anchor ...` |
| `toolbar`, `signatureEnd` | the last `function ` or `function(` before the anchor, which must read `function X({` or, from 2.1.339, `X=memo(function({` (anything else is the error, not a search further back); the first `}){` after it, which must come before the anchor | `no toolbar component declaration (function X({...}) or X=memo(function({...}))`, `could not delimit the toolbar component signature` |
| `callPropsAt` | the only `Y(<toolbar>,{` call site; with none, from 2.1.332, the only `A=<toolbar>;` alias (from 2.1.333 also a ternary ending in it, `A=c?w:<toolbar>;`, where `w` is a memo wrapper of the toolbar that forwards every prop) and the one `Y(A,{` within 20000 after it (`callee` is the name called, `aliasAssign` the assignment) | `expected exactly 1 call site of X, found N` |
| `ctx` | last `X.commandRegistry` in the 60000 chars before the call site | `command registry not in the caller's scope (run mode impossible)` |
| - | `findCommandByLabel(` and `executeCommand(` exist in the bundle | `registry method "..." missing from the bundle` |
| `session` | `session:X` in the panel signature; optional | - |
| `hasUsage`, `usageReserve` | `<session>.usageData.value.totalTokens` between the signature and 3000 chars past the spacer, plus the stock counter's window expression (inline `contextWindow-maxOutputTokens-<n>`, or a helper `fn(a,b){return a-Math.min(b,CAP)-RES}`; from 2.1.332 the counter reads `contextWindow:<session>.contextGaugeFull.value`, a signal built with that helper, then the bundle's only such helper gives the reserve); optional, so a lost figure is no UNSAFE: T-E20 asserts it on every fixture | - |
| `pieOffAt` | the stock counter component (`X(Y,{usedTokens:`): just inside its body, if its `}){` is within 400 chars of `function Y(`; optional | - |

2.1.283: `jsx=F, jsxs=R, css=N7, insert=V, toolbar=YK0, ctx=X, session=$`.
2.1.280: `jsx=F, jsxs=R, css=M7, insert=V, toolbar=wB0, ctx=X, session=$`;
anchor @5154951, `afterSlashAt` @5155012, `signatureEnd` @5151926, `callPropsAt`
@5198124, `pieOffAt` @5150436. A `Layout` is frozen: parts share one instance.

## `context-meter`

- Edits: `/*CC-PIE*/return null;` at `pieOffAt` (switches the stock counter off) and the `/*CC-BTN:context*/` button at `afterSlashAt`. Always `requires: ["run-plumbing"]`.
- Modes: with the usage signal - ring and count (needs `jsxs` and `pieOffAt`) or count as text without them; without it - a plain `context` button. The button is disabled until `/context` is registered; the click runs `/context` through `__ccRun` (text insertion via `insertFn` only if the run prop is missing).
- Reading: `usageData.value.totalTokens` over the whole `contextWindow`, shown in whole thousands (`184k`), from a million with one decimal (`1.2M`). The window is remembered across reloads (`localStorage` key `ccBtnContextWindowFull`, global `__ccBtnWindow`); before the first completed turn it is guessed from the model id: `[1m]` at the end means 1000000 tokens, anything else 200000, and the tooltip marks the guess with `~`.
- Colour: `#6b9a5f` while below 256000 tokens and below 60 % of the window; `var(--app-claude-clay-button-orange)` otherwise.
- Tooltips and the plain button's label per language (`TEXTS` in the part); the English ones are v1's, so an English build is byte for byte v1's output (T-E1).

## `chat-media`, webview

Five anchor literals (`ANCHORS` in `parts/chat-media.mjs`), each exactly once in
the pristine webview; a pristine webview that already contains `__cc` is refused.
Four are checked up front (core); `.urlTransform||` only inside W3, so its miss
leaves md links and md images out instead of refusing the part.

| # | insert | anchor, derivation (window) | where | 2.1.280 |
| --- | --- | --- | --- | --- |
| W1 | `/*CC-HELP*/` + the helper block | `.codeBlockWrapper,`, then `children:[` after props without braces or square brackets (`...void 0,` from 2.1.331, `...q&&b()?q.codeHead(e):void 0,` from 2.1.333; `codeChildrenEnd`); the code block component = last `function (ID)\(<props children>\)\{` within 400 before it; cross-check `pre:\(<props children>\)=>(ID)\(<code>,\{(?:[^{}]*,)?children:(ID)[,}]` within 2500 after the markdown component's body, group 3 equal to group 1 (other props of the element may come before `children:`) | before `function Zy0(`, top level | @3683376 |
| W2 | `/*CC-CTX*/if(J)globalThis.__ccCtx=J;` | `` "span",{title:`Image blocked: ${ `` (2.1.333 added a second title in a `BlockedImage` branch); the markdown component `H$` = last `function (ID)\(<props content, context>\)\{` within 3000 before it | start of `H$`'s body | @3682283 |
| W3 | `/*CC-URL*/urlTransform:__ccUrl,` | react-markdown's call and the stock URL filter: see the block below the table | before `remarkPlugins:`; from 2.1.296 right after the spread `...F(a,b),`; from 2.1.301 right after the call's own `urlTransform:U,`; either way our key wins | @3682462 |
| W4 | `/*CC-LINK*/if(__ccLink($,J,Z))return;` | first `onClick:\((ID)\)=>(ID)\(\1,(ID),(<ctx>\?\.fileOpener|ID)(?:,[^()]*)?\)` within 1800 after `H$`'s body (from 2.1.282 the third argument is the chunk memo component's prop, checked against `\{(?=(?:[^{}]*,)?source:ID[,}])(?:[^{}]*,)?fileOpener:<it>[,}]` (both props, any order) between the body and the click; from 2.1.296 the call and the handler take further arguments, the platform first; from 2.1.319 the click stands in a link component of its own within 900 before `H$`, signature with `href:` and `fileOpener:`: the call must pass those two props, and the chunk component must draw it, `\(<link>,\{(?=(?:[^{}]*,)?href:)(?:[^{}]*,)?fileOpener:(ID)[,}]` within 2500 after the body with its own `fileOpener` prop, `W4 link component call`; from 2.1.333 the arrow may be a block with one statement before the call, `=>{if(b())kSe(s);<handler>(...)}`); `function <handler>\((ID),(ID),(ID)(?:,[^)]*)?\)\{` exactly once | start of the link handler `Jy0` | @3683252 |
| W5 | `/*CC-MDIMG*/{let __ccR=__ccImg(q,U);if(__ccR)return __ccR}` | first `img:\(<props src, alt>\)=>\{` within 3200 after `H$`'s body | start of the `img` component | @3683031 |
| W6 | `,/*CC-CODE*/__ccCodeBar($)` | the W1 anchor; the `]` matching its `[` (string-aware bracket scan) | before that `]`, after `<pre>` | @3683571 |
| W7 | `/*CC-QUOTE*/blockquote:__ccQuote,` | `components:(?:\{|(ID),)` within 200 after the W3 react-markdown call (from 2.1.304 a memo name: see W3 from 2.1.304); the copy button `(?<![.\w$])<jsx>\((ID),\{getText:` right at the end of the W1 anchor (window 0: the wrapper's first child); its props (`ctx.matchBracket` on that `{`) must close before W6's `]` and hold `[,{]className:<css>\.copyButton[,}]`. Only group 1 is used, so the `getText` body may be anything (2.1.330 made it a block) | first key of the components map | @3682493 |

`(ID)` is `([\w$]+)`. `<props k1, k2>` (`props()` in the part) is a
destructured parameter `{...}` holding those keys in any order among any other
props, one group per key: 2.1.286 added `links:X="live"` to the markdown
component, and a new prop does not break W1, W2 or W5. `$`, `J`, `Z`, `q`, `U` in the inserts are the derived names
of 2.1.280. W3 holds a `|`, so it stands here verbatim. The first line finds the
react-markdown call (first match within 3200 chars after `H$`'s body); the second
must match exactly once, with `<md>` = the call's group 2, and its group 2 is the
stock filter; its tail `.urlTransform||` is the anchor. From 2.1.331 `<md>` only
hands its props on as the last argument of a helper (`return H(...,e)}`), and the
same regex then runs on `function H\((ID),(ID)\)` with the second parameter:

```
(?<![.\w$])(ID)\((ID),\{(?:(remarkPlugins:)|\.\.\.(ID)\([^()]*\),)
function <md>\((ID)[^)]*\)\{[\s\S]{0,600}?\1\.urlTransform\|\|(ID)
```

**W3 from 2.1.296.** The call no longer spells `{remarkPlugins:` itself (group 3
of the first line, up to 2.1.295): it spreads a platform function first,
`F(XJ1,{...ul0(Y,X),components:{...}})` (group 4), and that function hands live
Windows links a filter of its own (`dl0`: keeps drive-path hrefs, otherwise the
stock filter). Two more lines, each exactly once, with `<plat>` = group 4 and
`<stock>` = the stock filter:

```
W3 platform options:  function <plat>\([^)]*\)\{return [^{}]*\?\{(?:[^{}]*,)?urlTransform:(ID)(?:,[^{}]*)?\}:\{(?:[^{}]*,)?urlTransform:void 0[,}]
W3 platform filter:   function <its group 1>\((ID)[^)]*\)\{[^{}]*return <stock>\(\1[,)]
```

`__ccUrl` then falls back to the platform's filter instead of the stock one, so
links that are not ours behave as without the patch; `CC-URL` goes right after
the spread, so our `urlTransform` wins.

**W3 from 2.1.301.** Math rendering came in: the chunk component reads the
platform options into names first, `let{remarkPlugins:V,urlTransform:U}=V95(Y,X),...`,
and the call spells `{remarkPlugins:` again (group 3), about 840 chars after
`H$`'s body, now with its own `urlTransform:U,` just before `components:{`. A
key spelled before that one would lose, so when the call's own keys end in
`urlTransform:(ID),` (checked on the text between the group-3 match and W7's
`components:`), `CC-URL` goes right before `components:` (`{` or, from 2.1.304,
a memo name), and `<plat>` comes
from the destructure, which must stand within 1200 chars before the call:

```
W3 platform destructure:  let\{(?:[^{}]*,)?urlTransform:<U>[,}][^=]*?=(ID)\([^()]*\)
```

The two platform lines above then apply to its group 1 unchanged. On every
shape, a `urlTransform:` left between our insert point and `components:` is
refused (`W3 own urlTransform:`): that key would win over ours. From 2.1.301
the W4, W5 and W1 `pre:` windows are wider (1800, 3200, 2500): the math code
pushed `img:` to 1495 chars after the body.

**W3 from 2.1.304.** The components map moved out of the call into a memo
built right after the destructure, `B=k0(()=>({...j10,a:...,img:...}),[Y,Z,X,V])`,
and the call passes it by name, `F(jv,{remarkPlugins:...,urlTransform:H,components:B,children:J})`,
about 1790 chars after `H$`'s body, 2382 from 2.1.334 (hence the 3200 window). W7's match then
names the memo (group 1); `CC-URL` still goes right before `components:`.
`CC-QUOTE` goes at the start of the memo's object, found as the last
`(?<![.\w$])<memo>=ID\(\(\)=>\(\{` within 1200 chars before the call, whose
object must hold `img:(` (`W7 components memo`): the memo is the map the call
draws with. The memo's dependencies need nothing new: `__ccQuote` is global.

`__ccUrl` passes a drive path (`__ccDecodeHref`) and a new-chat link
(`__ccChatLink`: `vscode://anthropic.claude-code/open?` and nothing else; the
stock filter drops every `vscode:` address). A click on a new-chat link is not
taken over: the stock handler finds no file in it, and VS Code opens its own URL
scheme from an extension webview by itself, in the window clicked in, where the
extension's `/open` handler opens a tab with the prompt typed in.

**What each derivation uses.** Every regex matches only what its insert needs;
bodies, argument lists and prop order are bounded wildcards, stable tokens
(string literals, CSS class names, prop names) and every correctness cross-check
stay. Host H1/H2 are in the next section.

| derivation | uses | matches |
| --- | --- | --- |
| channel guard | nothing (a shape guard) | `this.comms.connection.value` within 200 after `fileOpener={open:`; one `sendRequest(a,b,c,d=` |
| W2 markdown component | name `H$`, body start, `context` local | `function X({...content:,context:...})` in any prop order, within 3000 before the image-blocked anchor |
| W1 code block component | name, `children` local (W6) | `function X({...children:...})` within 400 before the W1 anchor |
| W1 `pre:` cross-check | `jsx` (group 2) | `pre:` handing its own children to the code block, any props before `children:`; from 2.1.334 the arrow may have a block body (a mermaid diagram branch first): the first call of the code block within 600 chars of it |
| css module | the CSS object | `X.codeBlockWrapper,` within 64 |
| jsxs | the name | `X("div",{...className:<css>.codeBlockWrapper` within 200 before the anchor, any props first |
| hooks useRef | group 2 | `let t=V(null)` (`;` or `,`) within 200 after the code block's `{`, and `ref:t` before W6's `]`; from 2.1.334 `ref:o` of an alias declared right after it, `o=p?.sourceRef??t` |
| hooks useRef/useEffect | group 3 | `let a=V(null);E(()=>{` within 900 before `"Copy Link"`, `V` equal to the useRef above |
| hooks useState/useCallback | groups 3, 5 | `[a,b]=S(null),c=C((` within 800 after `H$`'s body |
| W3 react-markdown call | `<md>`, `<plat>`, the insert point | `X(Y,{remarkPlugins:` or `X(Y,{...P(<any args>),` within 3200 after `H$`'s body |
| W3 filter, platform destructure, options, filter | stock filter, `<plat>`, platform filter; the last only cross-checks | any parameter list, any keys around `urlTransform:` |
| W4 link onClick | handler (group 2); href and opener cross-checked | any arguments after the third; a block body with one statement before the call |
| W4 chunk prop, link component call | cross-checks only | `source:`, `href:` and `fileOpener:` in any order |
| W4 handler signature | event, href, opener | any parameters after the third |
| W5 markdown img | `src`, `alt` locals, body start | `img:({...src:,alt:...})=>{` within 3200 after `H$`'s body (2079 on 2.1.334) |
| W6 | the `]` matching the W1 anchor's `[` | string-aware bracket scan |
| W7 components / memo | the insert point | `components:{` or `components:B,` within 200 after the call; the memo object holds `img:(` |
| W7 copy button | group 1 only | first child of the wrapper (from 2.1.334 after optional members such as `t?.tools,`), any `getText`, `className:<css>.copyButton` among its props |

**Optional features.** `FEATURES` groups the inserts. A LayoutError inside an optional feature's
derivation drops that feature's edits and is recorded as `{feature, reason}`
(the reason is the labelled message, `W7 copy button: ...`); any other error
still refuses the part (its own bug is UNSAFE, not a degradation). A failure in
core is a LayoutError for the whole part, as before.

| feature (key) | inserts | left out when |
| --- | --- | --- |
| core | `CC-HELP` (W1), `CC-CTX` (W2), `CC-CODE` (W6); host H2: `CC-CAPS`, `CC-REVEAL`, `CC-READIMG`, `CC-PHOTOS`, `CC-PS` | never: the core anchors, the channel guard, W1, W2, W6, the `pre:` cross-check, css, jsxs, the hooks, H2 or a `__cc` in the pristine copy failing makes the part UNSAFE |
| md links (`links`) | `CC-URL` (W3) + `CC-LINK` (W4) | W3 or W4 fails |
| md images (`images`) | `CC-URL` (W3) + `CC-MDIMG` (W5) | W3 or W5 fails (W5 alone is useless: the stock filter drops a drive-path `src`) |
| quote copy (`quote`) | `CC-QUOTE` (W7) | W7 fails; W7 shares the react-markdown call and its `components:` lookup with W3, so a call not found takes both W3 features and quote copy, and a memo without `img:(` takes quote copy |
| file tabs (`tabs`) | host `CC-OPEN` (H1) | H1 fails; the five H2 handlers read none of H1's names (`uri`, `path`, `exists`), so the host plan then has five edits |

`symbols` carries `markdown` only when W3 is built and `link` only when W4 is.

**History.** Seven breaks in eight weeks (2.1.286, .296, .301, .304, .319, .326,
.330), all in chat-media, each of which took the whole part down. 2.1.330 broke
three anchors at once: W7 (the copy button's `getText` became a block), H2 (a
`review_workspace_trust` branch now comes first in `processRequest`) and
chat-files' F-manager (a comma expression). The hardening after it made the
optional features degrade instead of refusing the part, and cut every anchor down
to what its insert uses (What each derivation uses, above).
2.1.331: the webview became an ES module (`import.meta`; the engine parses it with
`node --check` on a temp `.mjs`), the code block wrapper got `...void 0,` before
`children:[`, the `/compact` handler a guard, and react-markdown hands its props to a
helper that reads `urlTransform` (W3 filter).

**The helper block** (`assets/webview-helpers.js`, inserted by W1): only function
declarations at the top level, nothing runs at load; full-line `//` comments and
blank lines are dropped on insertion. Bundle names reach it only through
`__ccB()`, whose body holds the placeholders the part fills:

| placeholder | derivation | 2.1.280 |
| --- | --- | --- |
| `__CC_JSX__` | `jsx` of the W1 `pre:` cross-check | `F` |
| `__CC_JSXS__` | `(?<![.\w$])(ID)\("div",\{(?:[^{}]*,)?className:<css>\.codeBlockWrapper` within 200 before the W1 anchor; `<css>` from `(?<![.\w$])(ID)\.codeBlockWrapper,` within 64 | `R` |
| `__CC_USEREF__` | the code block's own ref: `let (ID)=(ID)\(null\)[;,]` within 200 after the code block component's `{`, group 2; the code block must pass `ref:<group 1>` before W6's `]` (`hooks useRef`) | `e` |
| `__CC_USEEFFECT__` | `let (ID)=(ID)\(null\);(ID)\(\(\)=>\{` within 900 before `"Copy Link"`, group 3; its group 2 must be `__CC_USEREF__` (`hooks useRef/useEffect`: a cross-check that the two hooks are the same bundle's) | `o` |
| `__CC_USESTATE__`, `__CC_USECALLBACK__` | `\[(ID),(ID)\]=(ID)\(null\),(ID)=(ID)\(\(` within 800 after `H$`'s body, groups 3 and 5 | `p`, `$0` |
| `__CC_URLFILTER__` | group 2 of the W3 filter regex, or from 2.1.296 the platform's filter (W3 platform options, group 1); `void 0` when W3 failed (md links and md images left out) | `$x1` |
| `__CC_COPY__`, `__CC_CSS__` | the W7 copy button component (group 1), `void 0` when quote copy is left out; the code block's CSS module (`<css>` of `__CC_JSXS__`) | `gN`, `uN` |
| `__CC_LANG__` (in `__ccTxt`, outside `__ccB()`) | the configured language | `en` |

`OPTIONAL_NAMES` (`urlFilter`, `copyButton`) are the only names `helpersText` takes
as `null`, substituted as `void 0`; any other missing name is a TypeError, and a
placeholder left after substitution is a LayoutError. Only `__ccUrl` reads
`urlFilter` and only `__ccQuote` reads `copy`, and the build wires neither in
then (no `CC-URL`, no `CC-QUOTE`), so nothing reads the `void 0`.

Channel guard: `this.comms.connection.value` within 200 chars after
`fileOpener={open:`, and `sendRequest\((ID),(ID),(ID),(ID)=` exactly once.
Requests go out as `globalThis.__ccCtx.comms.connection.value.sendRequest({type,
...})`, the path the stock `fileOpener` uses for `open_file`.

Runtime rules of the block: functions the bundle calls (`__ccUrl`,
`__ccCodeBar`, `__ccImg`, `__ccLink`) never throw and call no hooks; `__ccCard`
calls its hooks first and unconditionally and wraps everything else in
`try/catch`; all state lives in `globalThis.__ccMedia`, because the markdown
component re-creates the card on every render (a streaming answer re-renders on
every chunk); non-ASCII text appears only as JavaScript unicode escapes.

Behaviour:

- **Path:** the code element's text, joined and trimmed, is one line matching `^[A-Za-z]:[\\/][^\r\n<>"|?*]*$`; `/` becomes `\`. Kind by the last segment's extension (none after a leading dot, like `path.extname`): `png jpg jpeg webp gif bmp` image; `psd psb`; a trailing slash or no extension - folder; `pdf doc docx xls xlsx ppt pptx zip 7z rar exe dll msi tif tiff heic heif mp3 wav` - no editor; the rest - file.
- **Buttons** (`__ccButtons`), each drawn only when the host reported its capability: image - Open (`open`, and the stock `fileOpener`), Default app (`photos`), Show in folder (`reveal`); psd - Photoshop (`photoshop`), Show in folder; folder - Open folder (`reveal`, mode `open`); no editor - Show in folder; file - Open (only the `fileOpener`), Show in folder. Without Photoshop a psd card has only Show in folder, and a link click on a psd selects it in Explorer. A refused action shows "file not found" (error starting with `ENOENT`) or "could not open: <error>" under the buttons for 4 s.
- **Capabilities** (`__ccCaps`, `cc_host_caps`, 5 s): remembered for the window only when the host answered; an unpatched host answers `{type:"error"}`, which counts as no capabilities. Any other failure (timeout, no connection, a closed connection, a throw) is never remembered. It is asked again by the next card or link, and, while at least one card is subscribed, by one timer (`__ccCapsLater`, kept in `__ccState()`): 5 s, 15 s, then 60 s after the successive failures. After the third re-ask fails no timer is left; the next ordinary call (a new card, a link click) starts a new schedule. One request in flight, at most one pending timer; a timer exists only after a failed request, nothing runs at load. The first host answer ends the schedule and notifies every card (`__ccNotify(null)`).
- **Preview:** loaded when the card becomes visible (`IntersectionObserver`, disconnected after the first intersection). A card records per mount that it has been visible; on every notification for it (its path, or `null`) `__ccWake` starts `__ccLoadImage` for it once the capabilities are known and include `read_image` and its path has no preview yet, so a card that became visible before the capabilities arrived loads when they do. `__ccLoadImage` keeps its own sharing, queue and freshness rules: at most 2 card requests in flight per window, the rest queued; one request per path shared by its cards; 15 s from sending. A path answered less than 1 s ago is not asked again; otherwise the request carries `knownMtimeMs` and the host may answer `notModified`. The answer is shrunk at once to a webp thumbnail of at most 400 px on the longer side and shown at most 200 x 200 CSS px; the full data URL is not kept. The cache holds 200 paths, least recently used out first. Caption states: loading; too large (`__ccMb` megabytes rounded up, 1 MB = 1048576 bytes) with the buttons; file not found; preview unavailable (any other refusal, timeout, no connection, thumbnail failure); without `read_image` - buttons only.
- **Viewer** (`__ccViewer`): plain DOM on `document.body`, one per window, fetches the file itself outside the queue. Fit = `min(1, W/nw, H/nh)`, centred. Wheel on the overlay (non-passive, prevents page scroll) zooms by `exp(-deltaY*0.0015)` about the cursor, clamped to `[0.5*fit, 16]`; drag pans, a move over 3 px cancels the closing click; double-click fits; Esc (captured on `document`), a click on the backdrop or the close button closes and returns focus to the preview. The top bar shows the zoom percent, Default app, Show in folder and the close button.
- **Quotes** (W7, `__ccQuote`): a blockquote is drawn inside the code block's wrapper (`<css>.codeBlockWrapper`: `position:relative`, the copy button shows on hover) with the stock copy button component (`<css>.copyButton`, label `copyQuote` of `__ccTxt`); its text is `__ccQuoteText`: the quote element's `innerText` (what is rendered: paragraphs as a blank line, `<br>` as a line break, no `> `), CR removed, trailing spaces of each line dropped, three or more line breaks folded to two, trimmed. Without the CSS module or the component it renders the plain quote.
- **Links and images in answer text:** `__ccDecodeHref` is the one gate: the address must match `^(?:[A-Za-z]:(?:[\\/]|%5[Cc])|file:)`, `file:///` before a drive letter is dropped, `decodeURIComponent` runs once (the raw string if it throws), and the result must pass the path check. `__ccUrl` lets such an address through react-markdown and hands everything else to the stock filter. `__ccLink` takes a click on such a link synchronously (the stock handler cannot open it), then runs the first button of its kind (Open for a plain file). `__ccImg` renders a markdown image with a drive path as the same card; anything else keeps the stock rendering.

## `chat-media`, host (`extension.js`)

**Platform variants.** The engine passes its own platform as `ctx.options.platform`
(`win32`, or `linux` on a VS Code Remote-SSH server). `win32`, and no platform at all,
builds the texts of every earlier version byte for byte. `linux` changes two host
snippets and two webview helpers only: `CC-READIMG` requires `POSIX = /^\/(?!\/)[^\0]*$/`
instead of `DRIVE`; `CC-REVEAL` selects the path in VS Code's Explorer
(`revealInExplorer`) when `workspace.getWorkspaceFolder` knows it, and otherwise shows a
notification with Copy path and Open folder in new window (`vscode.openFolder`,
`forceNewWindow`), answering `{ok:true,outside:true}`; in `assets/webview-helpers.js` the
`//@posix` blocks of `__ccPathOf` and `__ccDecodeHref` (picked by `pickVariant` in
`parts/chat-media.mjs`) take an absolute POSIX path with at least two segments, the first
without blanks, and `file:///abs`. `CC-CAPS`, `CC-PHOTOS` and `CC-PS` are the same text:
they already check `process.platform` at run time. The Linux reveal hands `Uri.file()` of a
server path to `revealInExplorer` / `vscode.openFolder` from the remote extension host and relies
on VS Code's remote URI mapping; `remote.test.mjs` (R-9) covers it with stubs, not in a live window.
Open on a `.html` there is untried too: the Integrated Browser may get a `vscode-remote:`
address instead of `file://`.

Two places (`HOST_RES`), each regex exactly once in the pristine host; a pristine
host that already contains `__cc` is refused.

| place | regex | names | inserts |
| --- | --- | --- | --- |
| H1, folder branch of `openFile` | `let ([\w$]+)=([\w$]+)\.Uri\.file\(([\w$]+)\)(?:,([\w$]+)=!0(?:,[\w$]+=!1)?)?;try\{if\(([\w$]+)\.statSync\(\3\)\.isDirectory\(\)\)\{(?:\2\.commands\.executeCommand\("revealInExplorer",\1\)|[\w$]+\(\2\.commands\.executeCommand\("revealInExplorer",\1\)\));return\}\}catch(?:\([\w$]+\))?\{((?:\4=!1)?)(?:,[\w$]+=[\w$]+\([\w$]+\))?\}` | uri = group 1 (`W`), path = group 3 (`z`); exists flag = group 4, catch body = group 6 (from 2.1.284, see below) | `CC-OPEN` right after the match (@3479274) |
| H2, start of `processRequest` | `async processRequest\(([\w$]+),([\w$]+)\)\{(?=[^]{0,2000}?\1\.request\.type==="get_current_selection")` | request = group 1 (`$`) | right after `{` (@3470874): `CC-CAPS`, `CC-REVEAL`, `CC-READIMG`, `CC-PHOTOS`, `CC-PS` in this order (`H2_ORDER`) |

Uses: H1 - uri (group 1), path (group 3), the exists flag (group 4) and the
catch body (group 6) for the pairing check, the end of the match; H2 - the
request parameter and the end of the signature, nothing of the body. H2 is core
(checked first; failure = part UNSAFE); H1 is optional (file tabs): without it the
host plan has the five H2 edits and no `CC-OPEN`, and `symbols` lacks `uri`,
`path` and `exists`.

**H2 from 2.1.330.** `processRequest` no longer starts with the
`get_current_selection` comparison: a `review_workspace_trust` branch comes
first. H2 now asks only for that comparison within 2000 chars of the signature
(a lookahead, nothing captured from it); the other `processRequest` of the
bundle is a switch with no such comparison in reach.

**H1 from 2.1.284.** The uri line also declares an exists flag and the catch clears
it: `let z=K1.Uri.file(W),G=!0;try{...}catch{G=!1}`; after a failed
`showTextDocument` the stock code then opens an existing file with `vscode.open`
and warns about a missing one. Up to 2.1.283 the line is `let W=L$.Uri.file(z);`
and the catch is empty. H1 takes both shapes; `planHost` refuses a flag the catch
does not clear (`exists flag G and catch{} do not pair`), and a reset without a
declared flag does not match H1 at all. `CC-OPEN` goes after the catch in both. With
the flag it acts only when the flag is set (`if(G&&/\.(png|...)$/i.test(W))`, the
`exists` name of `hostSnippets`): a missing file goes on to the stock warning
instead of `vscode.open` and a tab with an error. Without the flag its text is
unchanged.

**H1 from 2.1.326.** The reveal call is wrapped in a fire-and-forget helper:
`{Xo(ae.commands.executeCommand("revealInExplorer",i));return}`. H1 takes the call
bare or wrapped once (the helper is a minified name that differs per build:
`Xo` in 2.1.326, `as` in 2.1.327); the groups and the place of `CC-OPEN` do not change.

**H1 from 2.1.336.** A second flag is declared beside the exists flag and set from the
error: `,i=!0,a=!1;try{...}catch(p){i=!1,a=ys(p)}`. H1 takes it as optional and reads
nothing of it.

The host bundle is CommonJS, so the snippets call `require("vscode" | "fs" |
"path" | "child_process")` directly; every name they declare starts with `__cc`.

Request protocol (the webview sends, the host answers):

| `type` | fields | success | failure |
| --- | --- | --- | --- |
| `cc_host_caps` | - | `{type:"cc_host_caps_response",v:1,caps:[...]}`: `open`, `reveal`, `read_image`; on Windows also `photos`, and `photoshop` only when an existing `Photoshop.exe` was found | an unpatched host answers `{type:"error"}` |
| `cc_reveal_in_os` | `path`, `mode`: `"open"` or `"select"` | `{type:"cc_reveal_in_os_response",ok:true}` | `{...,ok:false,error}` |
| `cc_read_image` | `path`, `knownMtimeMs?` | `{...,ok:true,dataUrl,size,mtimeMs}` or `{...,ok:true,notModified:true,size,mtimeMs}` | `{...,ok:false,error:"too large",size}` / `{...,ok:false,error}` |
| `cc_open_in_photos` | `path` | `{type:"cc_open_in_photos_response",ok:true}` | `{...,ok:false,error}` |
| `cc_open_in_photoshop` | `path` | `{type:"cc_open_in_photoshop_response",ok:true,exe}` | `{...,ok:false,error}` |
| `open_file` (stock) | `filePath`, `location` | `{type:"open_file_response"}`, no success flag | - |

- `CC-OPEN`, web pages: a path ending in `.html` or `.htm` goes to `workbench.action.browser.openFile` with the file `Uri` (VS Code's own "Open in Integrated Browser"; the Integrated Browser loads `file://`; `simpleBrowser.show` on desktop forwards to the same browser through `workbench.action.browser.open` and is not used). When that command rejects (missing in an older VS Code) the page goes to `vscode.open` (text) and `showWarningMessage` names the error. Same exists-flag gate as below.
- `CC-OPEN`: in `openFile`, a path ending in `png jpg jpeg gif webp bmp ico avif mp4 webm md markdown` goes to `vscode.open` (the image tab; for markdown the editor `workbench.editorAssociations` names, often the preview); the rest continues to the stock editor. From 2.1.284 only while `openFile`'s exists flag is set: a path whose `stat` failed goes on to the stock code, which warns.
- `cc_host_caps`: `photos` is advertised only on Windows; `photoshop` only after the Photoshop lookup below (with a 1.5 s `reg` timeout, since the webview waits 5 s for the answer) found an existing exe, which is then remembered for the click. The lookup sits in `try/catch`: the capabilities always answer. They are asked once per window, so a Photoshop installed later appears after a window reload.
- Every other branch that touches a path first requires `DRIVE = /^[A-Za-z]:[\\/][^:]*$/`: `\\server\share`, `\foo` and a path naming an NTFS alternate data stream (`C:\a.txt:s.png`, any colon after the drive) are refused before any `stat`. Windows file names cannot hold `:`, so no real path is lost. The webview still draws a card for such a path; its preview says "preview unavailable". `CC-OPEN` (the stock `open_file` route) does not check it: it may show a planted stream of an image-named file in VS Code's image tab, where stock VS Code would open the same stream as text, so that adds no capability.
- `cc_reveal_in_os`: `mode:"open"` on a folder spawns `explorer.exe "<folder>"` (a drive root becomes `"C:\."`); anything else runs `revealFileInOS` (select in the parent).
- `cc_read_image`: MIME by extension (`png jpg jpeg jfif gif webp svg bmp ico avif`), must be a file; over 104857600 bytes (100 MB, see [Preview ceiling](#preview-ceiling)) answers `too large` with the size and is not read; an equal `knownMtimeMs` answers `notModified`; else the file as a base64 data URL. Only `fs.promises` in this branch.
- `cc_open_in_photos`: Windows only; `png jpg jpeg jfif gif webp bmp tif tiff heic heif avif ico jxl`; spawns `explorer.exe` with the one quoted path argument - the default app for the type. Explorer's own parser treats commas specially, so a planted file whose name holds commas might make Explorer open another item than the one clicked (not verified); a fix would drop the tested support for names like `a,b.png`. Open folder (`cc_reveal_in_os`, mode `open`) passes its folder the same way.
- `cc_open_in_photoshop`: Windows only; `psd psb png jpg jpeg tif tiff webp gif bmp`. The exe (shared lookup text `psLookup`): remembered `globalThis.__ccPsExe`, else `CC_PHOTOSHOP_EXE`, else `reg query` of `HKLM\...\App Paths\Photoshop.exe` (5 s timeout, hidden; `REG_SZ` or `REG_EXPAND_SZ` with `%VAR%` expanded; HKCU is not read); a missing or vanished exe falls back to `%ProgramW6432%` (else `%ProgramFiles%`)`\Adobe\Adobe Photoshop*\Photoshop.exe`, release before beta, newest name first. The file is the only argument, as a double-click in Explorer would pass it.

**Error containment.** Every `cc_*` branch sits in `try/catch` and answers a typed
`{type:"cc_*_response",ok:false,error}` - never throws, never `{type:"error"}`
(the webview would reject and send a stray interrupt). Every `spawn` is
`detached`, `stdio:"ignore"`, has an `error` listener and is `unref()`ed: an
unhandled child `error` event takes down the whole extension host, and an
undetached Photoshop would die with the window. I/O is asynchronous except the
Photoshop exe lookup (`existsSync`, `readdirSync` on the local disk). Nothing is
inserted outside H1 and H2.

**Host harness** (`tests/host-harness.test.mjs`): runs the six inserts exactly as
`plan()` returned them for the fixture, and again built with the request named
`p`, `e`, `v`, `n`, against stubbed `vscode`, `spawn` and `execFile` and real
files in a temp folder: caps (the Photoshop and platform variants are in
`media.test.mjs`),
fall-through of unknown requests, read_image (data, `notModified`, the 100 MB
edge, refusals, no sync `fs`), drive-letter and stream refusals without `stat`,
reveal, Default app, Photoshop (`reg` timeout, cache, error event, fallback
search), `CC-OPEN` routing (with the exists flag set and cleared). Without a fixture the `plan()` variant is
skipped, so that run does not count as a pass.

## `chat-icons`

Webview only. The buttons come from `ctx.options.buttons` (the config's `buttons`),
checked by `validateButtons` on every plan: a bad list makes only this part
UNSAFE, with the first bad field named (`buttons[1].tooltip: required, 1-80
characters, ...`). No buttons: no edits, no `requires`, the note `no buttons
configured; --buttons <file> adds them`, and not even the panel is needed. With
buttons, every point comes from the panel's `Layout`; `toolbar === null` is a
`LayoutError` with its reason. Each kind of button asks only for what it uses:

| # | insert | where | when | derivation |
| --- | --- | --- | --- | --- |
| I1 | `,onSendText:__ccSendText/*CC-SEND*/` | `signatureEnd` (@5151926) | a send button exists | - |
| I2 | `onSendText:(__ccT)=>Z(__ccT,[]),/*CC-SEND*/` | `callPropsAt` (@5198124) | a send button exists | anchor `("/compact",[])` exactly once (from 2.1.334 `("/compact",[],!0)`: exactly one of the two forms); the nearest `let (ID)=\(\)=>\{` within 600 before it, whose body (`matchBracket`) ends with the statement `Z("/compact",[])}` (from 2.1.331 after a guard: `if(...)return;Z(...)`); guard: `onCompact:<group 1>` within 1500 after the call site |
| I3.. | `/*CC-ICON:<id>*/` + one button per configured button, in list order | `afterSlashAt` (@5155012), after the ring | always, with buttons | busy guard below |

- Busy guard, when a command or send button exists: `session:(ID)` from the panel signature, and `<session>.busy.value` inside the panel's body. Without the busy signal there are no buttons at all: a button that sends mid-turn and cannot be greyed out while Claude works is worse than none. Insert buttons only edit the draft, so they need neither the signal nor `CC-SEND`.
- `requires: ["run-plumbing"]` only when a command button exists.
- A command button: `disabled` while `<session>.busy.value` or while `__ccCan("<command>")` is false (the registry does not list it); tooltip then `Unavailable: Claude is still working` or `<command> is not loaded yet or not installed`; the click runs it through `__ccRun`. `__ccCan` is guarded at render: a missing prop would throw and take the composer down, not only the button.
- A send button: `disabled` while busy; the click calls `__ccSendText(text)`, which I2 wires to the panel's own send function `Z(text, [])` - what Enter does. The draft in the input is untouched; pending attachments go with the message (they go with a command button's `/<name>` too).
- An insert button: the click calls the panel's `onInsertAtMention` (`Layout.insertFn`, the callback its "Add context" menu uses), which appends the text at the end of the draft with a separating space. Never disabled while Claude works.
- Every config string reaches the bundle only through `lit()`: a JS string literal with `\`, `"` and `/` escaped and every character outside printable ASCII as a `\u` escape, so config text can never become code, close a comment or spell a marker. The one raw splice is the id in `CC-ICON:<id>`, safe by its pattern `^[a-z0-9-]{1,24}$`.
- The part's own tooltips (busy, not listed) come from its `TEXTS` table per language.
- Errors, prefixed with the step: `let ...("/compact",[]) handler: ...`, `onCompact guard: ...`, `session: no session:(ID) in the composer panel signature`, `panel body: ...`, `no busy signal`, `pristine webview already contains __cc names`, and `buttons[<i>].<field>: <why>` from `validateButtons`.
- Icons are inline SVG: the codicon font in `index.css` is a `data:` URL, and the webview's policy (`font-src ${cspSource}` in `extension.js`) does not allow `data:` fonts. `menuButton` buttons, `svg` 26 x 26 with `viewBox "-5 -5 26 26"`: the 16-unit glyph box padded by 5 on every side, so the glyph is drawn smaller and centred, meant to match the `/` icon's size. Path `fill:"currentColor"` - colour, disabled grey and theme are the stock ones. The outlines are `ICONS` at the top of `parts/chat-icons.mjs`. A `label` button is a text pill: the stock round `menuButton` gets `width:auto`, padding and a 5 px radius.

Icon attribution: the outlines of `arrow-right`, `export`, `check`, `pass`, `sync`,
`pulse`, `graph`, `comment`, `rocket`, `debug`, `trash`, `book` and `star` (the
glyph `star-full`) are glyphs of Codicons by Microsoft
(https://github.com/microsoft/vscode-codicons), licensed under CC BY 4.0
(https://creativecommons.org/licenses/by/4.0/). Changed: converted from the
codicon font the Claude Code extension ships in its `index.css` to 16 x 16 SVG
paths rounded to 0.1.

## `chat-mark` and `chat-files`

Both are webview-only and never touch `extension.js`; they call chat-media's helpers at run
time (`__ccB`, `__ccState`, `__ccCtx`, `__ccViewer`, `__ccLoadImage`, `__ccCaps`,
`__ccButtons`, `__ccAct`, `__ccPathOf`, `__ccKind`, `__ccDecodeHref`), so with
`chat-media` UNSAFE or disabled nothing of theirs shows. Each appends its helper
block at the end of the bundle (`at = src.length`): the bundle ends with
`try{sY5()}catch($){...}`, and function declarations appended after it are
hoisted, defined before `sY5` runs. With both enabled the two blocks follow part
order, `CC-MARK` first.

**`chat-mark`** - `/*CC-MARK*/` + `assets/mark-helpers.js`. No anchor; guards,
each a `LayoutError` named by its label:

| guard | what | why |
| --- | --- | --- |
| M1 | `/function ([\w$]+)\(([\w$]+)\)\{if\(!\2\.startsWith\("@"\)\|\|\2==="@"\)return \2;/` once | the function the insert goes through returns text without `@` unchanged (2.1.283: `Ev1`; 280 `ZC1`, 281 `KC1`, 282 `_v1`) |
| M2 | `.atMentionEvents.add(` once | the prompt box is the one subscriber of the emitter |
| M3 | `insertAtMention:(a,b)=>{let x=<M1 name>(a)` once | the insert really goes through M1 |
| M4 | no `__cc` in the pristine copy | - |

Runtime: the card hook in `__ccCard` calls `__ccMarkButtons(path, kind,
tooLarge, caps)` (Insert path, key `select`, always for an image while
`__ccCtx.atMentionEvents.emit` exists; Mark only with `read_image` and not `large`). Insert path and Done call
`__ccMarkInsert(text)` = `__ccCtx.atMentionEvents.emit(text)`: the prompt box
inserts at the caret with `execCommand("insertText")`, no `@` means no mention
and no attachment; a path with a space is put in double quotes. While a permission request is on screen the window drops the
text silently; nothing reports it. `__ccViewer`'s `load` handler calls
`__ccMarkViewer({path, overlay, bar, img, close, draw})`: two layers before the
bar (boxes, `pointer-events:none`; input, `auto` only in draw mode), the bar wraps
(`flexWrap`), boxes are kept per lower-cased path in `__ccState().marks` until
Clear or a reload. Coordinates are pure functions of the image's
`getBoundingClientRect()`: `__ccMarkBox` (screen points to source pixels,
clamped, under 4 screen px is no box), `__ccMarkScreen` (back). Done closes the
viewer first, then inserts `__ccMarkText`: the head `<path> (WxH), regions [x1,y1,x2,y2] in source image pixels:`
(its last part from the label table, `regions`), then one line `<n> [x1,y1,x2,y2]: ` per box; the joiner is one
constant, and `__ccMarkInsertLines` makes each break with `execCommand("insertLineBreak")`, as Shift+Enter does
(a line break inside inserted text is dropped by the prompt box). Middle-button pan is chat-media's `__ccPanBtn`.
The labels come from `__ccMarkLabels` (Insert path, Mark, Undo, Clear, Done and their tooltips).

**`chat-files`** - two inserts. F1 `/*CC-SESS*/globalThis.__ccSessions=<q>;globalThis.__ccFilesCtx=<U>;try{__ccFilesBoot()}catch(__ccE){}`
right after the statement that follows the anchor `{hostReportsDocumentCloses:!0});`
(`q=new n61(G,U);` in 2.1.283: the session manager and the window context; the
class is `y61`/`C61`/`r61`/`n61` in 280-283, the start function `uX5`/`BY5`/`mY5`/`sY5`).
F2 `/*CC-FILES*/` + `assets/files-helpers.js` at the end. Guards: the anchor once;
the statement `MANAGER_RE` right after it (F-manager: an optional `if(`, up to three argument-less calls, `q=new C(G,U)`, `;` or `,`; uses q, C, U; from 2.1.334 other statements stand between them, and `locateManager` takes the one `q=new C(G,U),` inside the condition of the first `if(` within 400 chars);
`,<q>=void 0,` (from 2.1.333 `let <q>=void 0,`) and `,<U>=new ` within 300 chars before the anchor; `activeSession=`
within the first 3000 chars of the manager class; the window row class
`class X{type;content;parentToolUseId;sdkParentToolUseId;` once; `"ReadCoalesced"`
present and `input:{fileReads:` once; no `__cc`.

**F-manager from 2.1.330.** The statement no longer ends in `;`: it goes on as a
comma expression, `c=new Rge(l,d),KHt(document);`. `CC-SESS` still goes right
after the `;` or `,`. After a comma, the insert's first assignment ends that
expression and the rest (`KHt(document);`) follows as a statement of its own, in
the same order. That is safe because the statement is a plain expression (the
binding is declared earlier, F-binding), never a declaration list, so the split
cannot turn into `let ...,x;`.

**F-manager from 2.1.333.** The assignment moved into an if condition, after a
call: `if(Jee.addSignInLook(),c=new Bz(l,u),ete.addHeaderLook(),!window...)V7e(...)`.
A statement there would not parse, so `CC-SESS` is one parenthesised comma
expression ending in `,`: `/*CC-SESS*/(globalThis.__ccSessions=<q>,globalThis.__ccFilesCtx=<U>,(()=>{try{__ccFilesBoot()}catch(__ccE){}})()),`.
The condition's value is still its last element. Inside `if(` the terminator must be `,`.

Runtime: `__ccFilesBoot` adds one fixed button (top right, `z-index:9999`) unless
`window.IS_SESSION_LIST_ONLY` or chat-media's helpers are missing. Its texts come from `__ccFilesLabels`. The panel reads
`__ccSessions.activeSession.value.messages.value` at every open - the window's
own rows, not the transcript: `row.content[i].content` is the block, subagent
rows carry `sdkParentToolUseId` (assistant) or `parentToolUseId` (user). The
window keeps at most 600 rows and trims to 500, oldest tool rows first
(`lf1=600,df1=500`), so a long chat shows only its last part. `__ccFilesCollect`
takes main-agent assistant rows: one-path fenced blocks and drive-path link
targets from text, image paths from `Read` and `ReadCoalesced`. Consecutive
successful Reads are merged by the bundle's `_b1` into one row that carries no
subagent marker, so a `ReadCoalesced` row is taken only when neither neighbour row
is a subagent's (the neighbour rule). A non-empty list with no window-shaped row
is "could not read the chat", not "empty": a changed row shape shows. While open
the panel sets `__ccState().panel` to its close function; an insert closes it.

## `chat-attention` (experimental)

`/*CC-ATTN*/` + `assets/attention-helpers.js` at the end of the webview, after `CC-FILES`. Off by
default. It reads `__ccSessions`, which `chat-files` exposes: with `chat-files` disabled or UNSAFE
the list says it could not read the chat. Guards: A1 `"data-bookmark-uuid":` once (the rendered
message carries the row's uuid); A2 the window row class with `uuid`; A3 no `__cc`.

Runtime: the block ends with one call, `__ccAttnBoot()`, which adds a fixed button (`cc-attn-button`,
22 x 22, `top:30px;right:4px`, under the files button, `z-index:9999`, an inline SVG list outline:
the codicon font is not allowed). Its click (`__ccAttnToggle`) opens a panel left of the two
buttons (`cc-attn-panel`, `top:4px;right:30px`, no backdrop, the chat stays usable) or closes it
when open; the panel's × and Esc (captured; not while the image viewer is open) close it too. The
panel lists every line of main-agent assistant text in the window's rows, in chat order, that
starts with U+2753 ❓, U+1F440 👀 or U+26A0 ⚠ (U+FE0F after it allowed; after optional `>`, a list
bullet or number, `**`), outside fenced code (`__ccAttnCollect`, `__ccAttnLines`). While open it
re-reads the rows every second and redraws only when the items changed, keeping the scroll unless
it was at the end. A click on an item finds `[data-bookmark-uuid]`, then the paragraph or list
item holding the marker whose text contains the line (else the n-th marked one), scrolls it to
the centre and outlines it for 1.6 s; a message the window has not drawn gets a line under the
list for 4 s. Nothing is counted, stored or ticked off; there is no badge and no notification.
The bar above the composer of the first version (chips, ✓, `+N`, `localStorage.ccAttnDone`) is
gone; it is in git history (commit b5e5fd9).

## `calm-bypass`

`/*CC-CALM*/` at the end of the webview: a self-calling function that adds one
`<style id="__cc-calm">` to the head (once: an element with that id stops it) holding
`assets/calm-bypass.css` without its comments. Off by default. The chat page's policy allows it
(`style-src ... 'unsafe-inline'`, set in `extension.js`). Guards: B1 `"data-permission-mode":`,
B2 `"bypassPermissions"`, B3 `"data-look"` (each at least once; the new look's switch on `<body>`);
B4 no `__cc-calm`.

The red lives in the extension's stylesheets (`webview/newLook.css` for the new look, `index.css`
for the old), which no part patches. The rules answer them by specificity, not by order, and key
on the mode attributes and class-name prefixes (`[class*="sendButton_"]`), never a build hash. New
look: `--mode-color` and `--mode-tint` back to the default mode's brand edge and brand tint on
every `[data-permission-mode=bypassPermissions]` element and on the wrapper whose form holds it
(`!important`; the wrapper keeps the stock hairline while a button has keyboard focus, high
contrast keeps its transparent tint); the send button clay orange with an ivory arrow, as in the
default and auto modes, below the stock `:disabled` rules; the mode label in
`--app-primary-foreground`, as in the other modes; the mode menu's bypass row without the red
text and the danger fill. Old look: the send button, its icons and the focus ring as in the
default mode. Both: the working spinner's glyph in its default spinner colour. Checked by eye on 2.1.346, new look,
dark theme. When an update renames a variable or a prefix, the red comes back with no UNSAFE line:
compare the stock bypass rules (`grep -o '[^{}]*bypassPermissions[^{}]*{[^}]*}' newLook.css`)
with the asset.

## State, ledger, cache, lock, hook

All paths are derived from the environment at call time (`USERPROFILE`, else
`HOME`; `CCP_STATE_DIR` for the state folder); importing the engine runs
nothing.

- **Config** `vscode-claude-code-patch.config.json`: `{"schema":"ccp-config/1","paused":false,"enabled":[...],"language":"en","buttons":[...]}`, `language` and `buttons` optional. Absent: the base parts (`DEFAULT_ENABLED` = `context-meter`, `chat-media`, `chat-mark`, `chat-files`), English, no buttons, not paused; a build by these defaults writes no file. Every write (`--enable`, `--disable`, `--language`, `--buttons`, `--revert`) keeps `language` and `buttons`. `buttons` is not checked on read: `chat-icons` checks it, so a bad list takes out only that part. Unreadable, a foreign `schema`, no boolean `paused` or no `enabled` list, an unknown part id, or a `language` other than `en` and `ru`: builds exit 1 with `fix or delete it (--revert rewrites it with the defaults)`, `--ensure` does nothing and says so in its message, `--verify` checks every part and exits 1, `--status` prints `config: UNREADABLE - ...`, and `--revert` rewrites it with the base parts and `paused: true`, keeping a `buttons` list if the file still parses (`..., its buttons kept`).
- **Ledger** `{"<version>": {"date", "targets": {"<target>": {"sha1_pristine": "<12 hex>"}}}}`; for webview a root `sha1_pristine` (v1's key) is the fallback. A known version whose pristine copy has another sha1 is refused. Unknown versions, and targets a known version has no sha1 for, are recorded after their first good build.
  - **One read per run** (`readLedger`): the writing commands read it right after taking the lock, `--verify` and `--status` without a lock. The write merges the new sha1s into that same object: an existing entry keeps every key (`date`, v1's `symbols`, `buttons`, `side`, the root `sha1_pristine`, other `targets.*`) and gets only `targets.<target>.sha1_pristine`; a new version gets `{date, targets}`. No second read, so a read that fails in the middle of a run cannot shrink the file.
  - **Unreadable** = the file exists and reading it throws, `JSON.parse` throws, or the value is not a plain object (an array included); an absent file is an empty, readable ledger. The line: `ledger <path> is unreadable (<first line of the reason>) - fix it or delete it (deleting drops the sha1 history of every version)`. A build (no flag, `--enable`, `--disable`, `--language`, `--buttons`, `--reapply`, `--dry-run`): the line, exit 1, nothing written - checked first under the lock, before the config write. `--ensure`: the fast path never reads the ledger; the slow path puts the line into the Details of its message, exit 0, nothing written. `--verify`: the line, exit 1, no trial build. `--status`: `ledger: unreadable (<reason>)` before the installations and no ledger comparison on the `.orig` lines, exit 0. `--revert`: restores without the sha1 check (above). `--forget`, `--where`, `--install-hook`, `--uninstall-hook`: unaffected. The ledger is never written while unreadable.
- **Cache** `{"schema":"ccp-cache/1","targets":{"<file>":{size,mtimeMs,featureSet}}}`. `featureSet` = the first 12 hex of the sha1 of `{enabled, language, buttons, code}`, where `code` is the sha1 of the engine, `lib/layout.mjs`, every file of the parts folder in use and every file of `assets/`, read once per run. `--ensure` stats each target; if every fingerprint matches it exits without taking the lock or reading a bundle. A new version folder, a changed file, a changed config or changed skill code sends it under the lock into a full build, after reading config and cache again. So a skill update or a repair is applied at the next session start, and a part a build left UNSAFE is tried again as soon as its code changes; until something changes, later sessions stay silent about it.
- **Lock** `vscode-claude-code-patch.lock`, opened exclusively by every writing command, which writes `<pid> <ISO time>` into it. A held lock whose text starts with a pid that is not this process and no longer runs (`process.kill(pid, 0)` throws `ESRCH`) is removed at once and taken, with `  [-] removed a lock left by a run that is no longer running (pid <n>)` (not printed under `--ensure`). Anything else - empty or other text, a live pid, `EPERM`, a lock that cannot be removed - keeps the age rule: polled every 250 ms for up to 30 s; one older than 120 s is taken as abandoned and removed. A reused pid can only make a finished run look alive, which falls back to the age rule. Not getting it: exit 1, `the lock is held by another run since <time>` (`--ensure`: in its message, exit 0).
- **Hook** in `settings.json` under `hooks.SessionStart`, one entry: `{"type":"command","command":"<node.exe>","args":["<path of the claude_code_patch.mjs that installed it>","--ensure"],"async":true,"timeout":120}`, where `command` is the absolute path of the Node that ran `--install-hook`. Ours is recognised by `claude_code_patch.mjs` in the entry's JSON; several collapse into one, and an existing one is refreshed in place. `settings.json` is copied once to `settings.json.ccp.bak` before the first hook write. `--install-hook` refuses (exit 1) under Electron and while v1's entry exists in any form (`patch_claude_code_ui.mjs`, or `run.ps1` / `run.sh` inside a `vscode-claude-chat-context-meter` folder) - so do every build and `--ensure`; the engine never edits v1's entry. From an engine outside `~/.agents/skills` and `~/.claude/skills` it installs with a warning that the hook now points into that folder. `settings.json` that does not parse is refused, untouched (`... is not valid JSON (...) - fix it first; nothing written`); for builds an unreadable `settings.json` only means no v1 hook can be seen.

## `--ensure` and its message

The hook is `async`: plain output of an async hook reaches no one. So `--ensure`
prints at most one JSON line on stdout, `{"systemMessage": "..."}`, and always
exits 0. The message starts with `Claude Code chat patch (vscode-claude-code-patch):`,
then:

- after a build that wrote: `rebuilt for <versions>; reload the VS Code window to see it (Ctrl+Shift+P -> Developer: Reload Window).`
- with parts left UNSAFE: `Not applied (UNSAFE): <parts>; ask Claude to fix the Claude Code chat patch.`
- with parts built without some features: `Partly applied (DEGRADED): <part> (<features>); ask Claude to fix the Claude Code chat patch.` After a `Not applied` sentence it ends at the features, without a second ask: `Partly applied (DEGRADED): chat-media (quote copy).`
- with any other problem and nothing UNSAFE or DEGRADED: `A problem at session start; ask Claude to check the Claude Code chat patch.`
- after any of the last three: `Details: <every problem line, joined by " | ">` (the UNSAFE and DEGRADED lines, the ledger, the lock, the config, v1's refusal, `[!]` lines).

The first sentence and the others can stand together. Like UNSAFE, DEGRADED is
reported on the session the rebuild happens; later sessions stay silent until
something changes (the cache). Nothing is printed
when every fingerprint matches, and nothing while the config is `paused`.
On any other platform the message is the `Windows and Linux only for now: ...` line.

## Reading the output in full

- `  <part>: SAFE TO PATCH` - the trial build of that part passed every check (`(dry run)` after it under `--dry-run`). `    chat-icons: nothing to insert (no buttons configured; --buttons <file> adds them)` under it: enabled without buttons, not an error.
- `  DEGRADED: <part>/<target>: <feature>: <reason>` (one per left-out feature, after the UNSAFE lines), with `  <part>: SAFE TO PATCH (degraded: <features>)` (`SAFE TO PATCH (dry run) (degraded: ...)` under `--dry-run`) or, from a build, `  [+] <part> applied (degraded: <features>)` - the part is built without those optional features (md links, md images, quote copy, file tabs); the reason is the LayoutError of the derivation that failed (`W7 copy button: ...`, `W4 link onClick: ...`, `W3 anchor: ...`, `H1 openFile folder branch: ...`). Exit 1. Self-repair, as for UNSAFE: the feature's anchor moved.
- `  UNSAFE: <part>/<target>: <ErrorName>: <message>` - the part is left out of the build on every target; the others are built. `LayoutError` means an anchor or a derivation did not match the new build (`anchor '("/compact",[])' found 0 times (expected exactly 1)`, `H2 processRequest: /.../ matched 0 times`): self-repair. Any other error name (`TypeError`, `RangeError`) is the part's code meeting a build it does not understand: the same. A plain `Error` prints no name: `UNSAFE: <part>/<target>: <message>`, as in the engine's own checks (`marker count after assembly differs from its edits`, `the host write failed`) and in `chat-icons/webview: buttons[<i>].<field>: <why>` (the config's buttons).
- `  UNSAFE: <part>/<target>: target refused: <reason>`, after a `  REFUSED <target>: <reason>` line - the file itself is refused, not an anchor. `foreign CC markers <list>`: another tool wrote `/*CC-...*/` markers; with the `.orig` present, `--revert` throws them away and names them, then build. Without an `.orig`, `--revert` refuses that target (`[!] <target> carries CC markers (<list>) but <file>.orig is missing - reinstall the extension`, exit 1) and still sets `paused`: reinstall the extension, then build (the build also clears `paused`). `... carries CC markers but ... .orig is missing`, `the pristine copy carries CC markers ...` or `the pristine copy has sha1 ..., the ledger says ...`: the pristine copy is not the extension's original; stop, tell the user, reinstalling the extension gives a clean one.
- `  UNSAFE: <part>: <reason>` - the part's module or `lib/layout.mjs` does not load, so the part is out on every target: `  UNSAFE: <part>: module did not load: <error>` or `  UNSAFE: <part>: lib/layout.mjs failed to load: <error>`. A file of the skill itself is broken.
- `  UNSAFE: <part>/<target>: build does not parse with it (<parse error>)` - the assembled target did not parse, and leaving out that part alone made every target parse: the part is out, the rest is written (step 6). Self-repair for that part.
- `  UNSAFE: parse <target>: <error>` followed by `  Fatal: <target> does not parse after the build - nothing written to any target` - no single part's removal made it parse (two parts that each break it, or only one part built); nothing is written anywhere. The engine already tried leaving out each part in turn, so `--disable <id> --dry-run` per part finds nothing new; with one part built, that part is the one. Then self-repair, on the user's word (`SKILL.md`, When something breaks).
- `  layout: not found: <reason>` - the composer panel was not recognised; `context-meter` and `chat-icons` (with buttons) are UNSAFE with the same reason; `chat-media`, `chat-mark` and `chat-files` do not depend on it.
- `ledger <path> is unreadable ...` - see the ledger above. Run the command once more (a sync client can hold the file for a moment); if it stays, tell the user and do not delete the ledger yourself: it holds the sha1 guard of every version. `--revert` still works and prints `ledger unreadable: .orig restored without the sha1 check (<path>)` once.
- `  [!] <installation folder>: <reason>` (a build, `--verify`, `--ensure`) or `  [!] <installation folder> <target>: <reason>` (`--revert`) - a file of that installation could not be read or written, usually one held by another process or an old version folder VS Code is deleting. Only that installation (or that target) is skipped; the others are built or restored; exit 1. Run the command again later. `  [!] <target>: <reason>` inside a build is a failed write of that target: the file is as it was.
- `  [-] removed a lock left by a run that is no longer running (pid <n>)` - an earlier run was killed while holding the lock; nothing to do.
- A build prints per target `[w] <target> written: <parts>`, `[=] <target> unchanged: <parts>`, `[-] <target> restored from <file>.orig, which is removed` or `[=] <target> left as it is: it still carries the build of a previous run`, then `[+] <part> applied` per part (`[+] <part> applied (degraded: <features>)` for a degraded one, or `[=] chat-icons: nothing to insert (...)`). A build without `--dry-run` that got past the ledger and the config ends with `Reload VS Code to see the change`, also after a parse `Fatal` (nothing was written) or an UNSAFE part; without a `[w]` or `[-]` line a reload changes nothing.
- `--verify` prints per installation `version <v>: in the ledger (<date>)` or `not in the ledger`, per target `clean` or `patched (<markers>)`, `.orig present|absent` and `pristine sha1 <12 hex> = ledger` (or `!= ledger <12 hex>`), and the `layout:` line with the panel's derived names. `[dry-run] would write <target>` means the build differs from the file on disk - after a skill update, a config change or a new extension build; it is not an error. `config: paused (--revert); below is what an explicit build would do` heads it while paused.

`--status` shows what is on disk: the `config:` line (`<path>` or `none, defaults`,
`paused`, `language`), `buttons: <ids>` when the config has a list, each part
enabled or disabled and whether its module loads, per target each marker with its
owner (`FOREIGN` for markers of no part), the parts the config expects (`chat-icons`
without buttons expects none), whether `.orig` exists and matches the ledger, the
`hook:` line (`installed`; `points at <engine> (missing file)` or `runs <node.exe> (missing
file)`, both ending `- run --install-hook`; `points at another copy <engine>`), and `v1 trace:` lines while anything of v1 is left (its hook entry,
or its folder under `~/.claude/skills` or `~/.agents/skills`). `note: the parts in
the file differ from the config (found: ...) - an UNSAFE part, or the build of a
previous run` follows an UNSAFE part or a build left from a previous run (also
after a skill update or a config change, until the next build). After `--revert`
it shows on every target (`found: none`) and means only that the config is paused.
`note: <part> is built without <features> (DEGRADED; missing <markers>)` follows
a part present in the file whose missing markers are all optional ones
(`OPTIONAL_MARKERS`): `note: chat-media is built without quote copy (DEGRADED;
missing CC-QUOTE)`.
With no installation found `--status` prints no installation line and still exits
0: use `--where`, which says `no Claude Code installation under <path>` (on Linux
with a note that only the Remote-SSH server copy is patched, not desktop VS Code) and exits
1. The ring is drawn when `CC-PIE (context-meter)` is listed; without it the
button shows the count as text or, on a build without the usage signal, is a plain
`context` button that runs `/context`.

## Preview ceiling

The chat webview may load files only from the extension folder, so the host reads
the whole image and posts it to the webview as one base64 string. A 19 MB,
14377 x 4819 JPEG took 1-2 s to preview and zoomed well. Past a few hundred MB
this method breaks by construction: base64 of a 384 MB file is about 512 MB of
text, the JavaScript engine's limit for one string, and decoding 350 megapixels
needs about 1.4 GB in one webview. Hence the 100 MB ceiling. Above it the card
keeps the caption and its buttons (the VS Code tab loads the file by URL, not as a
string). A rework could let the webview read files from disk directly (add the
drives to its `localResourceRoots`): no string limit and faster, but the window
that renders model output would then reach the whole disk, a security trade-off to
weigh first. The other route is a downscaled copy before posting. Neither is
planned.

## Tests

| file | covers |
| --- | --- |
| `tests/run.mjs` | the only runner |
| `layout.test.mjs` | T-E20: `Layout` on the fixture, the panel anchor renamed or doubled, `applyEdits` order, `ctx` helpers and options, the fixture loader |
| `engine.test.mjs` | T-E2..T-E28: the engine with fake parts from `tests/fixtures/fake-parts/<set>/`; the `--ensure` message, the unreadable ledger and the one-read merge, one installation's failure, the lock of a finished run. T-E10: a part that breaks the parse is `Fatal` only when it is the only part; beside another part it is `build does not parse with it`. T-E19: the host-syntax `--ensure` case with that part alone. T-E26 (set `degraded`): `DEGRADED` lines, `SAFE TO PATCH (degraded: ...)`, `--verify`/`--dry-run` exit 1, the build writes, `--ensure` says `Partly applied` alone and beside an UNSAFE part, the `--status` note. T-E27 (`bad-degraded`): an invalid `degraded` makes the part UNSAFE. T-E28 (`parse-break`): parse-failure isolation, and `Fatal` for a single part and for two breaking parts |
| `config.test.mjs` | T-C1..T-C10: the base install without a config, `language` and `buttons` kept through every write and handed to the parts, the fingerprint of the code, the `hook:` line, v1 refused in every form, Windows only, the project-copy warning, chat-icons without buttons |
| `cm-regression.test.mjs` | T-E1: the ring alone writes v1's webview byte for byte (2.1.280 reference with `index.v1.js` only), and the Russian tooltips |
| `foreign.test.mjs` | T-N1..T-N4, T-N8, T-N9, T-N11: foreign patchers (`tests/lib/xpatch.mjs`), a file v1 patched, the `CC-ICON:*` family against v1's `CC-BTN:<id>` |
| `media.test.mjs` | T-M1..T-M10 (T-M1: every anchor once and `degraded []`; T-M3b: W3 on the spread options call of 2.1.296, on the fixture or the 2.1.296 sibling, its refusals leave md links and md images out; T-M3c: W3 on the explicit `urlTransform:` of 2.1.301, same; `W4 on the link component`: a wrong prop in the click or at the call site leaves md links out, 2.1.319; H1 with the reveal call bare or wrapped in a helper, 2.1.326; T-M7: W7, and a moved components map or copy button leaves quote copy out), T-N5/T-N6 (renamed or doubled: a core anchor refuses the part, `.urlTransform||` and H1 degrade; H2 whole-site renamed or doubled refuses), T-N10 (reference only: a core derivation throws, an optional one degrades, a loosened one still matches): anchors, H1 with and without the exists flag (half a flag leaves file tabs out, `CC-OPEN` reads the flag), label tables in both languages, host capabilities (Photoshop found or not, not Windows), NTFS-stream refusals; T-M5 runs the card's effects in a small hook runtime with a fake `IntersectionObserver` (capabilities that come late, the 5/15/60 s re-ask). T-M8: `helpersText` with missing names, per-feature degradation (W7, W4, W5, W3, H1 mangled: only that feature out, the cards stay, the build parses), core sites still throw. T-M9: must still match (21 harmless variants of the webview anchors give the same names and `degraded []`), must reject (10 optional, 3 core), H2 variants. T-M10, the regression oracle: every sibling fixture 2.1.287..2.1.330 plans both targets with `degraded []`, the full marker row, builds that parse |
| `host-harness.test.mjs` | T-M4, the host harness |
| `icons.test.mjs` | T-I1..T-I6 and chat-icons' T-N5, T-N6, T-N10: points and texts, no buttons, what each kind of button asks for, Russian, the escape fuzz (quotes, `*/`, a fake marker, `</script>`, U+2028, backtick, `${`), `validateButtons` |
| `mark.test.mjs` | T-K1..T-K8: chat-mark on every fixture version found beside `CCP_FIXTURES`, its pure functions, the card hooks and the viewer in a small fake DOM, both languages |
| `files.test.mjs` | T-F1..T-F7: chat-files on every fixture version found (the F-manager statement ending in `;` or, from 2.1.330, `,`), `__ccFilesCollect` on hand-made rows and, when present, on recorded window rows (`messages` beside the fixture folders), the button and the panel |
| `attention.test.mjs` | A-1..A-8: chat-attention's marked lines (❓, 👀, ⚠), the whole chat in order without subagents, both label tables, the button and the list in a small fake DOM (open, jump, stays open, follows the chat, the button, × and Esc close it), the jump itself, and the guards A1-A3 on the fixture |
| `calm.test.mjs` | C-1..C-4: calm-bypass's stylesheet (one rule a line, every rule about the bypass mode, no build hash), the insert in a small fake DOM (one `<style>`, only once, no throw without a document), the guards B1-B4 on the fixture |
| `integration.test.mjs` | T-J1..T-J11: the real parts through the real engine in a sandbox; T-J2: H2 broken keeps chat-media UNSAFE in a build and `--ensure`, H1 broken is degraded file tabs without `CC-OPEN`; T-J7 builds the five parts other than the experimental chat-attention on every version found beside `CCP_FIXTURES`; T-J11: the W7 site mangled, through `--ensure`, `--verify`, a build and `--status`, exit 1 |
| `mirror.test.mjs` | `tools/mirror.mjs`: the mirror, the tree comparison, its guards, links and junctions, the CLI exit codes |
| `remote.test.mjs` | R-1..R-10, VS Code Remote-SSH: the Linux lookup (`-linux-` folders under `~/.vscode-server/extensions` only; Windows never looks there), the `//@win32` / `//@posix` asset variants (the Windows text is the asset without the posix blocks), POSIX paths in blocks, links, images and the files panel, plan() with `platform: "linux"` (only `CC-HELP`, `CC-REVEAL`, `CC-READIMG` differ), and the Linux host snippets on real files, with fixed names and with the names plan() derives from the fixture: caps, read_image with the 100 MB ceiling, reveal inside and outside the workspace; R-10 the Linux no-installation line and the warning for a `node` under `~/.vscode-server` at `--install-hook`. On Linux it stands in for the Windows-only host tests of `host-harness.test.mjs` |
| `prose.test.mjs` | the sentences of `SKILL.md` that carry a rule an agent must not lose |
| `run.test.mjs` | self-test of the runner: the live-copy refusals, the skip count, "a test file started without run.mjs refuses" |

Helpers in `tests/lib/`: `fixtures.mjs` (loading and checking fixtures, the skip
reasons), `sandbox.mjs` (a temp home with a copy of the fixture as an installed
extension; refuses to load outside `run.mjs`, see below), `b-harness.mjs`
(`plan()` of the real parts through `lib/layout.mjs`, no engine), `xpatch.mjs`
(the foreign patcher), `ensure.mjs` (reads the `--ensure` JSON line),
`skip-reporter.mjs` (writes each skipped test and its reason for the runner).

Run from any folder; the runner finds its skill folder by its own location. Pass
test files by absolute path: a relative one is looked up in the current folder
first, which may hold another copy of the skill.

```
CCP_FIXTURES="<fixture folder>" node "<skill folder>/tests/run.mjs"                                   # every tests/*.test.mjs
CCP_FIXTURES="<fixture folder>" node "<skill folder>/tests/run.mjs" "<skill folder>/tests/host-harness.test.mjs"
```

- `CCP_FIXTURES` names the fixture folder of one version and is required (without it the runner prints its usage and exits 2). A fixture is `index.js.orig` (pristine webview), `extension.js` (pristine host) and `manifest.json` `{"version","files":{"<name>":{"size","sha1"}}}`; [layout-recovery.md](layout-recovery.md#2-set-up-and-take-the-fixture) takes one from the installed extension. Missing files or a sha1 off the manifest fail loudly.
- **Material only the maintainer has** is optional, and the tests that need it skip with a reason: the pinned 2.1.280 reference (sizes and sha1 in `tests/lib/fixtures.mjs`) with `index.v1.js` (v1's build of it), sibling version folders next to `CCP_FIXTURES`, and recorded chat rows (`messages`). The reasons read `fixture is <version>, not 2.1.280: reference comparison skipped`, `no index.v1.js in the fixture (... author-only material): v1 comparison skipped`, `no fixture of <version> next to CCP_FIXTURES (...): author-only material`, `no fixture <version> beside ...: author-only material`, `no messages fixture in ... (real chat rows, not shipped): author-only material`: each one names `author-only material` or ends in `reference comparison skipped`. After the run the runner prints `[run.mjs] skipped: <n>, by reason:` with a count per reason. A run on a user's own fixture is green with these skips; everything else runs on the new bundles: every anchor once, every name derived, renamed or doubled anchors refused (T-N5, T-N6), the build parses, the engine and the real parts in the sandbox. Green with skips does not prove that a re-learned derivation still refuses a broken bundle: the byte-for-byte comparisons only run on the reference.
- `CCP_ALLOW_NO_FIXTURES=1` - the only bypass: fixture tests skip with a `SUITE INCOMPLETE` banner. Such a run is no verdict.
- **The runner** snapshots the real guarded paths (every installation's targets, `.orig` and tmp files, `settings.json` and its backups, the state files of this skill and of v1, absent ones included). It refuses to start (exit 2) from a live copy: an engine whose real path lies under `~/.claude` or `~/.agents/skills` (`the engine <p> lies under <dir>: run the suite in a copy outside the live folders (tools/mirror.mjs makes one)`) or the one the SessionStart hook runs; and unless `--where` in a sandbox sees only the sandbox installation. It also refuses (exit 2) a Node older than 20.10 and a `CCP_FIXTURES` inside the skill folder. Off Windows the tests whose skip reason ends in `Windows-only` (Windows file holds, the Windows host snippets) skip by design; `remote.test.mjs` covers the Linux host. It then runs `node --test --test-concurrency=1` with `USERPROFILE`, `HOME`, `APPDATA`, `LOCALAPPDATA` and `CCP_STATE_DIR` pointing at an empty bait folder and `CCP_RUN_BAIT` naming it, and snapshots again. Exit 0 green, 1 a test failed, 2 usage error, refused start, a real file changed or the bait written to. A real file changed during the run (another window's hook, an extension update) is to be investigated, not re-run away.
- **Isolation sentinel.** The test files that import `tests/lib/sandbox.mjs` (`engine`, `config`, `foreign`, `cm-regression`, `integration`; `run.test.mjs` checks the sentinel through probe files) refuse to load unless `CCP_RUN_BAIT` is set, lies under the OS temp dir, and is equal (resolved, case-insensitive) to each of `USERPROFILE`, `HOME`, `APPDATA` and `CCP_STATE_DIR`, which only `run.mjs` arranges. Started any other way (`node --test tests/engine.test.mjs`), the file fails at import with `Error: tests/lib/sandbox.mjs: not isolated - run the suite through node tests/run.mjs`: one failed test, exit 1, no test of the file run. The other test files do not check; start them through `run.mjs` too.
- Tests that spell an anchor literally instead of importing it; when that anchor is re-taught, move the literal with it:
  - panel anchor `title:"Show command menu (/)"`: `engine.test.mjs` (T-E21, which renames it and expects its error text), `layout.test.mjs` ("readToolbar never throws", the expected error text), and `tests/lib/xpatch.mjs` (`ANCHOR`, the foreign patcher). With that anchor missing, xpatch's `patch-toolbar`/`toolbar-nomark` insert at offset 9 of the file and T-N3 passes vacuously.
  - `("/compact",[])`: `icons.test.mjs` (`COMPACT`; T-N10 chat-icons and the T-I1 guards also hard-code the 2.1.280 handler `let l6=()=>{Z("/compact",[])}`) and `integration.test.mjs` (`COMPACT`, T-J6).
  - `` "span",{title:`Image blocked: ${ ``: `integration.test.mjs` (`W2`, T-J6).
  - `"revealInExplorer"` and `"get_current_selection"`: `integration.test.mjs` (T-J2) and `media.test.mjs` (T-N5/T-N6 host); `media.test.mjs` also expects `async processRequest(` exactly twice in the host, on any fixture.
  All but xpatch's fail until their literal follows the anchor; xpatch's stays green and proves nothing.
- Read the summary lines at the end (`tests N`, `pass N`, `fail N`, `skipped N`): a run with `tests 0` ran nothing. Always go through `run.mjs`; it strips `NODE_TEST_CONTEXT`, which makes a nested `node --test` report to a parent that is not listening and silently run nothing.
- The whole suite takes several minutes (about 320 tests; a slow machine or a busy disk can double it): run it in the background rather than inside a two-minute tool timeout. It needs Node 20.10 or newer (`--test-concurrency`).
- `CCP_PARTS_DIR` (a different parts folder) is a test seam; `--status` and `--where` say when it is set. The engine's `run(argv, env, io)` takes a test seam `io` (`writeFile`, `lockWaitMs`, `platform`, `node`) that the CLI never sets.
