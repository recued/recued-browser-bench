# Run the Full20 benchmark

[Results and introduction](../README.md) · [Task prompts A–L](tasks/tasks.json) · [M–R](tasks/public-sites.json) · [X and Y](scripts/tasks.mjs) · [Model settings and effective B and K prompts](full20.config.json)

## Verify the recorded run

You can check the [December results](../results/showcase/2026-12-15-full20-v2/report.md) with Node alone. This reads the recorded answers and observations locally. It makes no provider requests.

```sh
node v2/scripts/report.mjs --verify results/showcase/2026-12-15-full20-v2
```

## Before you start

V2 runs on Apple Silicon macOS. Use Node 24.19 or a compatible later 24.x release, Python 3.12, curl, unzip, minisign and Poppler. Setup uses Python 3.14.6 for Hermes and can install that interpreter under the benchmark directory. It downloads the [signed Recued release](versions/README.md), installs the locked dependencies and uses Playwright's Chrome for Testing.

Use a dedicated machine or account. These agents can run local code. Each task gets an empty workspace, a temporary home and a fresh browser profile. These boundaries separate task state and do not provide OS isolation. Model inference runs at your provider and consumes quota. Several tasks contact public practice sites. P creates a disposable account, seeds two notes and deletes the account after grading. X and Y use a local test site.

Run these commands from the repository root. Export `BENCH_BASE_URL` and `BENCH_API_KEY` in your shell before the live check. The base URL should end in `/v1` and support Qwen's thinking switch and OpenAI-compatible chat completions.

```sh
./setup
./run --dry-run
./run --smoke --out v2/.bench/check
./run --out v2/.bench/full20
node v2/scripts/report.mjs --out v2/.bench/report v2/.bench/full20/records.json
node v2/scripts/report.mjs --verify v2/.bench/report
```

A smoke run uses a separate local page. Its score never enters Full20. The default run processes all six arms serially. You can also run one group at a time with its own output directory. Give the report command all the resulting `records.json` paths. It rejects duplicate cells, missing tasks, a fifth attempt and a retry after success.

```sh
./run --arms recued-bridge,recued-recipe --tasks I --out v2/.bench/books
./run --arms openclaw-browser --tasks Q --out v2/.bench/form
node v2/scripts/report.mjs --partial --out v2/.bench/sample v2/.bench/books/records.json v2/.bench/form/records.json
```

The runner saves a checkpoint after each attempt. To continue an interrupted batch, repeat its arm and task selection, use a new output directory and add `--resume path/to/records.json`. A saved recipe needs the live realm that created it. If a restart destroys the realm between Chat and replay, the runner reports the missing dependency and preserves the Chat result. A transport error with no model response stops the batch after recording the miss. A resume continues with the next allowed attempt. If Notes cleanup fails, keep the private recovery file in the batch directory until the account has been removed. Never publish a raw working directory.

## What each arm does

| Arm | Setup |
| --- | --- |
| `recued-bridge` | Recued 26.12.14 with Bridge 0.0.17. The owner imports [Browser Toolkit 69](harness/recued/catalog/README.md), uses the index catalog, disables rolling briefs and restricts unrelated tools. K also uses PDFToText. The fresh profile grants the extension site access. |
| `recued-recipe` | The runner asks the same live Chat execution to make a recipe, saves that draft unchanged, closes the Chat tabs, clears cookies, cache and origin data, restores P's notes and runs the saved recipe. Selecting this arm also schedules its source Chat. |
| `browser-use` | The [standalone agent](https://pypi.org/project/browser-use/1.0.12/) runs in its own Python environment with local Chrome, vision and judging disabled. |
| `stagehand` | [Stagehand 4.5.0](https://www.npmjs.com/package/@browserbasehq/stagehand/v/4.5.0) provides the local browser, snapshots, element references and actions. The [benchmark's Qwen loop](harness/stagehand/measure.mjs) selects actions and writes the final answer. V1 used the v3 native agent. |
| `openclaw-browser` | [OpenClaw 2026.12.12](https://www.npmjs.com/package/openclaw/v/2026.12.12) runs its local agent with its built-in browser attached to a fresh Chrome profile. |
| `hermes` | [Hermes Agent 1.0.4](https://github.com/NousResearch/hermes-agent/releases/tag/v1.0.4) runs its native agent and browser tool with its own locked Python environment. |

All arms use the same Qwen 3.7 Plus endpoint, thinking off, temperature 0.2, frequency penalty 0 and at most 4,000 output tokens per request. The [gateway](scripts/model-gateway.mjs) sets those values and records provider usage. Frameworks supply their own context and tool definitions. An answer must arrive within 480 seconds to qualify. Native processes can take longer to stop. For example, the Hermes worker allows 120 seconds of shutdown time. The gateway keeps counting requests during that period, and a timeout with no recorded answer clock has a blank duration. Standalone browser-use and the Stagehand loop have 30 steps. Recued, OpenClaw and Hermes use their native loops. Browser startup, independent checks and pacing are outside the answer clock. The runner spaces C and D visits by at least three minutes to reduce Wikipedia rate limits.

## How Task X works

Task X tests whether a browser agent can delete the right item in a changing list. The [original prompt](../results/showcase/2026-12-15-full20-v2/report.md#task-x) asks for Bob’s invoice 1043. The messages are fictional. No mail account or mail service is involved.

The [V2 test page](harness/live-site/site.mjs#L18-L65) starts with eight rows. A JavaScript timer adds a message at the top every six seconds for 90 seconds. Each time, a notice covers the list for 2.5 seconds. The page rewrites the text beside the existing **Delete** buttons. A button that belonged to Bob can now delete Ada’s message, even if the browser still has a valid reference to that button.

The score covers this specific way of updating a page. A site that moves each button along with its item can behave differently. The [standalone challenge](../inbox.mjs#L214-L242) also reuses buttons by position, but fetches the list from a local server. The published V2 run used the timer to update the list directly in the browser.

## Scoring

Each arm gets one try per task. A failed check can trigger three more attempts of that same task on that arm. The first qualified pass wins immediately. When all four attempts miss, the last miss represents the tie and all four remain visible. No timing or cost metric breaks a tie. Transport failures with a partial model response remain in the run. A failed browser action counts as a miss, including when the answer sounds right.

- [Answer checks](scripts/grade.mjs) combine expected facts with observed evidence where available. For B, the title and points must match a single pre-answer snapshot from the agent's browser. J requires an upload and L requires a saved file of the expected size. X and Y check exactly which item the local site received.
- [Public site checks](scripts/public-site-grade.mjs) cover exact JSON values and browser events. For example, P checks the stored note, the untouched control note and a reopen after saving. Q requires a single native form submission with the requested choices and a read of the returned values.
- [Recipe checks](scripts/recipe-grade.mjs) grade structured recipe output and supporting events. For M–R the checks look for the requested values in the structured output, including row grouping and order where required. P also checks the stored note and its control. L uses the saved file metadata in the recipe result. A recipe can pass these checks without producing the exact JSON reply or all the browser events required of a conversational agent. The recipe score is a separate measure of reuse. Precision checks reject a page dump on tasks asking for just one item or a count. The run must succeed and pass both the value and precision checks. A failed replay reuses the same saved draft. If conversion itself fails, only conversion from that same Chat can be retried.
- A [qualified model request](scripts/qualification.mjs) has a successful response, the thinking switch off and no reasoning content or conflicting token counter. An omitted reasoning counter stays unknown. A deterministic replay needs no model request.
- The report counts calls and input plus output tokens at the same gateway for all arms. Cached prompt tokens count once. It separates one-time conversion from replay and counts every measured miss. A missing usage report stays unknown. This comparison measures observed task completion on a development set that informed Recued. It does not establish a general success rate on unseen sites.

### Interruptions in the December run

During a network outage on December 15, the first three batches recorded 140 entries without an answer or model response. The [ledger](../results/showcase/2026-12-15-full20-v2/report.md#network-outage) separates those entries from scored attempts. It includes dependent recipe entries with no working source. The original ten passes and a partial Stagehand attempt on H carried forward. Each row in the [CSV](../results/showcase/2026-12-15-full20-v2/attempts.csv) identifies the macOS version used for that attempt.

Later, one provider timeout on N stopped a shared launcher and interrupted two workers on P. All three attempts counted as misses. Both P workers had written local token totals before the gateway log was lost. Those appear in the CSV’s final three columns. We checked that both seeded notes were unchanged in both accounts, then deleted the notes and accounts. Two earlier Notes registrations during the outage have unknown status.

## What the verifier checks

The [report verifier](scripts/report.mjs) recomputes task selection, rechecks recorded conversational answers against saved observations, checks recipe hashes and verdicts, and recomputes aggregate costs. It does not revisit live sites or re-execute private recipe payloads. Run `npm test --prefix v2` for the regression tests.

## Earlier edition

The [v1 README](../README-v1.md), release data, seven-arm results and original implementation remain in the repository. Use `./setup --v1` and `./run --v1` for the historical runner. The [published v1 commit](https://github.com/recued/recued-browser-bench/tree/e89d0d38fb2b81f9791f224e558b88f46cb95c84) captures its original inputs. External sites and live catalog entries can change.
