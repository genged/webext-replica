# Architecture and scope of webext-replica

**Proposed boundary.** The replica owns the contract an MV3 extension can exercise through `chrome.*`: which APIs are visible, what calls return or reject with, what state later calls observe, and which events reach which listeners. A unit test can supply an external fact, such as a click, a navigation, or a worker stopping. Chrome owns the machinery that produces those facts in a running browser. Reading a document ID and reading a screenshot both use extension APIs, but only the former can be answered from tab state. The screenshot's pixels require a rendered page.

## How a test runs

```mermaid
flowchart TD
    R["Vitest or Jest setup"] -->|fresh replica per test| B
    E["Extension under test"] --> C["Global chrome facade"]
    C --> A["API visibility, validation and handlers"]
    A <--> B["In-memory state, contexts, events and task queues"]
    T["Test code"] --> U["replica controls for seeds, user actions, worker and clock"]
    U --> B
    B -->|events and messages| E
```

For example, seeding a tab gives the extension something to find with `chrome.tabs.query()`. The test can stop its worker and inspect what survives the restart. Both entry points use the same tab, storage and worker state. A worker restart can therefore test the extension's recovery logic without waiting for Chrome's idle timer. [Runner integration](src/runner.ts) · [Global facade](src/index.ts) · [Test controls](src/control/index.ts) · [API assembly](src/fake/chrome.ts) · [Worker lifecycle](src/fake/worker.ts)

## How behavior earns verification

```mermaid
flowchart LR
    C["Shared behavior case"] --> R["Recorder in real Chrome"]
    C --> F["Case runner in the replica"]
    R -->|normalize| O["Checked-in recording"]
    F -->|normalize| A["Actual trace"]
    O --> M["Byte-for-byte match gate"]
    A --> M
```

The recorder can use real pages, browser UI and OS input. Their presence in this path creates no dependency on a renderer or an OS input simulator in a consumer's unit test. The case determines the strength of the evidence. For example, the tab capture case observes image format prefixes, invalid-window behavior and a quota. Comparing pixels would require a separate browser test. [Recorder](recorder/run.ts) · [Fake case runner](harness/run-fake.ts) · [Normalization](harness/normalize.ts) · [Match gate](tools/gates/match.ts) · [Capture case](cases/tabs/capture-language.case.ts)

## Where the existing implementation sits

| Existing implementation | Scope judgment |
| --- | --- |
| Tab order, activation, document IDs, port disconnects and storage surviving a worker restart | **Keep.** An extension can observe these through successive calls or events. They need shared state across APIs. An independent stub for every call would lose that behavior. [Tab strip](src/fake/tabs.ts) · [Ports](src/fake/ports.ts) · [Recorded behaviors](SPEC.md#what-the-recorder-measured) |
| Capture returns a one-pixel image. Content settings and privacy settings store values and report changes. | **Good stopping points.** Test image format and quota, settings lookup, precedence and notifications here. Test image contents and the effects of settings on an actual page in Chrome. [Capture case](cases/tabs/capture-language.case.ts) · [Settings evidence](SPEC.md#what-the-recorder-measured) |
| A navigation synthesizes a main-frame request, authentication challenges, redirects and a favicon request. Downloads use fixture bodies and in-memory item state. | **Contain.** These sequences let an extension test its listeners and decisions. The favicon is already a hand-modeled page-loading detail. Keep the recorded sequences. Use a real server and Chrome when correctness depends on discovering resources, transport, cache behavior or file contents actually saved to disk. [Request simulation](src/fake/network.ts) · [Auth case](cases/webRequest/auth.case.ts) · [Downloads](src/fake/downloads.ts) |
| Zoom round-tripping has a private fixed-point implementation of logarithm and exponentiation. A JSON syntax reader reproduces serde's error positions for manifest permission warnings. | **Existing reimplementation of lower-level machinery.** Both serve observable contracts. The zoom case exposes a rounding difference even at a factor of 99. Preserve those results. I would accept a smaller equivalent implementation that passes the same evidence and avoid growing either helper into a general library. The project already delegates public-suffix data to a dependency. [Zoom math](src/fake/libm.ts) · [Zoom case](cases/tabs/discard-history-zoom.case.ts) · [JSON diagnostics](src/fake/serde-json.ts) · [Manifest case](cases/management/permission-warnings.case.ts) · [Site handling](src/fake/sites.ts) |
| Content scripts use host module loaders. Inline user scripts run through the host JavaScript engine with an extension messaging context. Page history and fragment changes have explicit test controls. | **Keep the delegation and the controls.** They let tests observe delivery, sender identity and navigation events. Browser-world isolation, page script execution order and DOM behavior require a Chrome integration test. [Content loaders](src/fake/content.ts) · [User scripts](src/fake/userscripts.ts) · [Page actions](src/fake/pagescript.ts) |

## Decisions on the proposed gaps

| Proposal | Verdict and practical boundary | Evidence or proposed check |
| --- | --- | --- |
| Honor the HTTP method in `declarativeNetRequest.testMatchOutcome()` | **Reasonable.** The caller supplies the method. The replica evaluates included and excluded methods against the supplied method, defaulting to GET. No request needs to go over the network. [Matcher](src/fake/network.ts) · [Existing rules case](cases/declarativeNetRequest/rules.case.ts) | Recorded GET-only, POST-only and POST-excluding rules with otherwise identical inputs. Omitting the method matched explicit GET in each case. |
| Honor `documentIds` in script injection | **Reasonable for the modeled document.** The tab already gets a new ID on commit and messaging already filters by document ID. Injection now checks the whole list before executing in that document. [Injection](src/fake/scripting.ts) · [Tab navigation and messaging](src/fake/tabs.ts) | Recorded navigation in one tab. Chrome rejects the old ID, accepts the new one and rejects a list containing both. [Case](cases/scripting/execute.case.ts) |
| Support `allFrames` on a page with child frames | **Reasonable for routing to explicitly supplied frame identities if a test needs it. Unreasonable to derive a live frame tree from page markup.** The current case uses a single-frame page. Frame creation, nested navigation and renderer lifetimes would be a separate scope decision. [Content contexts](src/fake/content.ts) · [Injection case](cases/scripting/execute.case.ts) | Use a real two-frame fixture to measure frame IDs and result delivery before designing any test control. Use Chrome directly for assertions about which frames the page creates. |
| Run a registered inline user script on navigation | **Reasonable for a matching top-level document and an extension-visible effect.** Registered inline sources now use the same messaging implementation as immediate execution. **Unreasonable** to promise page-world isolation, DOM access or timing relative to page scripts through this mechanism. [Registration loader](src/fake/content.ts) · [Execution](src/fake/userscripts.ts) · [Registry case](cases/userScripts/register.case.ts) | A navigation case records the marker, sender and document identity on matching URLs and an empty message list on excluded URLs. [Navigation case](cases/userScripts/navigation.case.ts) A test about changing the page title belongs in Chrome. |
| Make CSS injection affect the page | **Unreasonable.** Selector parsing, the cascade, computed style, layout and paint belong to a browser. **Reasonable** to cover measured argument, file, permission and target errors for the extension API. A successful call alone cannot establish that a sidebar became hidden. [CSS handlers](src/fake/scripting.ts) · [Injection case](cases/scripting/execute.case.ts) | Record call outcomes for specific API gaps. In a Chrome integration test, load a fixture with the sidebar, inject the stylesheet, inspect its computed visibility, remove the stylesheet and check visibility again. |

## Applying the boundary to the next request

Write down the exact assertion the extension author wants to make. If its answer follows from an API argument, existing state and a recorded transition, it fits the replica. If it needs an external event, see whether one explicit input can drive the extension's response. For example, a worker-stop control can exercise cleanup; an assertion about *when Chrome chooses to stop the worker* belongs in Chrome. If the answer depends on the page, network or operating system doing the work, put the assertion in an integration test against that system.

A recording establishes what happened for its inputs. It does not oblige the project to implement the subsystem that produced the result. For accepted behavior, record a discriminating case first and keep the byte-for-byte gate. For a deliberate limit inside an otherwise verified API, describe what the case actually exercises alongside the existing [limits of the evidence](SPEC.md#known-limits-of-the-evidence).
