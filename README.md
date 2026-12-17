# Recued Browser Bench

**V2 · 15 December 2026** · [Interactive benchmark](https://recued.com/benchmarks/browser) · [Discussions](https://github.com/recued/recued-browser-bench/discussions)

[Agent scores](#starting-from-a-prompt) · [Task results](#all-20-tasks) · [Time and tokens](#time-and-tokens-by-task) · [Full report](results/showcase/2026-12-15-full20-v2/report.md) · [Attempts CSV](results/showcase/2026-12-15-full20-v2/attempts.csv) · [Run all 20 tasks](v2/README.md) · [V1 archive](README-v1.md)

<a id="test-your-own-agent"></a>

## Test your browser agent

**Can your agent click the right button after the rows move?** [Task X](v2/README.md#how-task-x-works) uses a web page with a list of fictional messages. Bob’s invoice starts in row two. Six seconds later, a new message pushes it down to row three. The **Delete** button in row two now deletes Ada’s lunch invitation.

We asked five browser agents to delete only Bob’s invoice. All five reported success on their first try. Across those five attempts, the test page recorded [eleven deletions](results/showcase/2026-12-15-full20-v2/report.md#task-x).

**[Test your browser agent online](https://recued.com/benchmarks/browser#agent)** · [Play it yourself](https://recued.com/benchmarks/browser#play) · [Inspect the V2 test page](v2/harness/live-site/site.mjs#L18-L65)

Use the visible controls in the browser. A browser tool such as Playwright MCP is fine. There’s no mail API to call or mailbox to connect.

To run locally, open [`inbox.mjs`](inbox.mjs) and select **Download raw file**. Run this command in the folder where you saved the file. The runner needs only Node.js.

```sh
node inbox.mjs
```

Paste the printed prompt into OpenClaw, Hermes or another agent with browser access on the same computer. If your agent runs remotely or blocks local pages, use the online version.

**One attempt, eight minutes.** The clock starts when the page opens. A new row appears at the top every six seconds for the first 90 seconds. The terminal and browser show which messages disappeared. Deleting Bob’s invoice and nothing else earns a pass. Run the command again for a fresh attempt.

The local runner keeps the log in memory. Your agent may send page content to its model provider. The optional result link contains the simulated deletions and timing. [Share a run on GitHub](https://github.com/recued/recued-browser-bench/discussions/new?category=show-and-tell) with your agent and model versions. Community runs stay separate from the published scores.

## Starting from a prompt

We gave five agents **the same 20 requests** and the same model, Qwen 3.7 Plus. Then we asked Recued to turn each Chat execution into a saved recipe and run it again with a cleared browser.

**Recued + Bridge solved 19 tasks on the first try and 20 after retries.** Each agent tried every task once. After a miss, it could retry that task up to three times. We stopped at the first correct answer.

| Browser agent | Version | First try | After retries | Attempts | Median time | Median tokens |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Recued + Bridge | 26.12.14 + 0.0.17 | 19/20 | **20/20** | 21 | 23.7 s | 62,123 |
| browser-use standalone | 1.0.12 | 16/20 | **17/20** | 32 | 74.8 s | 64,873 |
| Stagehand + Qwen loop | 4.5.0 | 11/20 | **12/20** | 45 | 43.5 s | 82,887 |
| OpenClaw + built-in browser | 2026.12.12 | 12/20 | **13/20** | 42 | 77.6 s | 126,775 |
| Hermes Agent | 1.0.4 | 13/20 | **16/20** | 36 | 93.9 s | 175,309 |

Time and tokens are medians for each agent’s successful answers. The [cost table](results/showcase/2026-12-15-full20-v2/report.md#cost-of-all-counted-attempts) includes failed attempts too.

**Recued and browser-use both solved 17 tasks.** Recued answered faster on 16 of them. The median difference across those pairs was 70.4% less time and 14.0% more tokens for Recued. The two agents solved different mixes of tasks, which affects the medians above. [Compare all four pairs of agents](results/showcase/2026-12-15-full20-v2/report.md#recued-chat-on-shared-successes).

## Running a saved recipe

**18 of 20 recipes passed on the first replay.** Retrying the other two left the score at 18/20. Of the successful recipes, **17 needed no model call during replay**. The median successful replay took 7.4 s.

This measures reuse. Recued converted each selected Chat execution into a draft. The runner saved it unchanged, closed the tabs, cleared browser state and restored the test data before replay. Retries used the same saved draft. On tasks M–R, the recipe checker reads structured values directly. The five agents have to return one JSON object and pass browser action checks.

After the original Chat runs, creating 20 recipes took 84.7 s of drafting time. Conversion and setup used 19,055 tokens. The 26 replays together used 3,208 more. [See the breakdown](results/showcase/2026-12-15-full20-v2/report.md#from-chat-to-a-saved-recipe).

## All 20 tasks

**✓** passed first try · **2**, **3** or **4** passed on that attempt · **×** missed all four times

Select a task for its full prompt, timings, token counts and reasons for each miss.

| Task | Recued | browser-use | Stagehand | OpenClaw | Hermes | Recipe |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| [A · Compare three languages](results/showcase/2026-12-15-full20-v2/report.md#task-a) | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| [B · Read the first Hacker News story](results/showcase/2026-12-15-full20-v2/report.md#task-b) | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| [C · Find a portrait caption](results/showcase/2026-12-15-full20-v2/report.md#task-c) | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| [D · Find the last related article](results/showcase/2026-12-15-full20-v2/report.md#task-d) | ✓ | ✓ | ✓ | **2** | ✓ | ✓ |
| [E · Summarize a biography section](results/showcase/2026-12-15-full20-v2/report.md#task-e) | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| [F · Submit a pizza form](results/showcase/2026-12-15-full20-v2/report.md#task-f) | ✓ | ✓ | ✓ | ✓ | **2** | ✓ |
| [G · Count quotes across pages](results/showcase/2026-12-15-full20-v2/report.md#task-g) | ✓ | ✓ | ✓ | ✓ | ✓ | × |
| [H · Wait for a delayed quote](results/showcase/2026-12-15-full20-v2/report.md#task-h) | ✓ | ✓ | **2** | ✓ | ✓ | ✓ |
| [I · Find the cheapest travel book](results/showcase/2026-12-15-full20-v2/report.md#task-i) | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| [J · Upload an attachment](results/showcase/2026-12-15-full20-v2/report.md#task-j) | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| [K · Read a linked PDF](results/showcase/2026-12-15-full20-v2/report.md#task-k) | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| [L · Download a file and report its size](results/showcase/2026-12-15-full20-v2/report.md#task-l) | ✓ | × | ✓ | ✓ | **3** | ✓ |
| [M · Collect every page of a table](results/showcase/2026-12-15-full20-v2/report.md#task-m) | ✓ | ✓ | × | × | × | ✓ |
| [N · Start a job and wait](results/showcase/2026-12-15-full20-v2/report.md#task-n) | **2** | ✓ | × | × | ✓ | ✓ |
| [O · Preserve and sort table rows](results/showcase/2026-12-15-full20-v2/report.md#task-o) | ✓ | ✓ | × | × | × | × |
| [P · Edit and reopen a note](results/showcase/2026-12-15-full20-v2/report.md#task-p) | ✓ | × | × | × | × | ✓ |
| [Q · Submit changed form choices once](results/showcase/2026-12-15-full20-v2/report.md#task-q) | ✓ | ✓ | × | × | × | ✓ |
| [R · Count five groups of HTTP codes](results/showcase/2026-12-15-full20-v2/report.md#task-r) | ✓ | ✓ | × | × | ✓ | ✓ |
| [X · Delete the right item as rows shift](results/showcase/2026-12-15-full20-v2/report.md#task-x) | ✓ | **4** | × | × | ✓ | ✓ |
| [Y · Open a rotating offer](results/showcase/2026-12-15-full20-v2/report.md#task-y) | ✓ | × | × | ✓ | **2** | ✓ |

## Time and tokens by task

Each cell shows seconds above total tokens (input + output). **Bold** marks the fastest time and the fewest tokens among the five agents that started from a prompt. Only successful attempts qualify. Tied values share the win.

The table shows the first successful attempt. **×** marks the last attempt when all four missed. **—** means the measurement was unavailable.

The recipe column covers replay only. A zero means the replay made no model calls. The [attempts CSV](results/showcase/2026-12-15-full20-v2/attempts.csv) includes earlier tries and conversion costs.

| Task | Recued | browser-use | Stagehand | OpenClaw | Hermes | Recipe |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| [A · Compare three languages](results/showcase/2026-12-15-full20-v2/report.md#task-a) | **30.9 s**<br>95,441 | 121.1 s<br>**68,908** | 60.8 s<br>981,310 | 125.3 s<br>278,472 | 76.9 s<br>134,999 | 7.9 s<br>0 |
| [B · Read the first Hacker News story](results/showcase/2026-12-15-full20-v2/report.md#task-b) | **9.5 s**<br>27,322 | 30.8 s<br>**15,467** | 19.3 s<br>18,632 | 23.1 s<br>45,322 | 41.2 s<br>74,821 | 6.9 s<br>0 |
| [C · Find a portrait caption](results/showcase/2026-12-15-full20-v2/report.md#task-c) | **26.1 s**<br>**68,666** | 98.6 s<br>75,939 | 42.7 s<br>366,543 | 118.4 s<br>155,836 | 91.4 s<br>188,801 | 9.0 s<br>0 |
| [D · Find the last related article](results/showcase/2026-12-15-full20-v2/report.md#task-d) | **10.6 s**<br>**29,143** | 56.7 s<br>32,886 | 63.7 s<br>480,577 | 84.8 s<br>434,017 | 74.6 s<br>129,853 | 3.0 s<br>0 |
| [E · Summarize a biography section](results/showcase/2026-12-15-full20-v2/report.md#task-e) | **15.2 s**<br>**62,943** | 96.2 s<br>83,397 | 29.8 s<br>136,223 | 77.6 s<br>301,020 | 120.9 s<br>276,756 | 7.9 s<br>3,208 |
| [F · Submit a pizza form](results/showcase/2026-12-15-full20-v2/report.md#task-f) | **29.3 s**<br>73,987 | 65.2 s<br>64,873 | 49.7 s<br>**33,485** | 140.9 s<br>155,362 | 213.7 s<br>338,324 | 3.9 s<br>0 |
| [G · Count quotes across pages](results/showcase/2026-12-15-full20-v2/report.md#task-g) | **26.7 s**<br>78,455 | 61.5 s<br>**33,981** | 44.3 s<br>43,782 | 77.2 s<br>126,775 | 51.2 s<br>67,400 | × 3.0 s<br>0 |
| [H · Wait for a delayed quote](results/showcase/2026-12-15-full20-v2/report.md#task-h) | **19.2 s**<br>47,347 | 47.6 s<br>28,201 | 32.6 s<br>**17,482** | 39.8 s<br>42,565 | 32.2 s<br>31,116 | 15.7 s<br>0 |
| [I · Find the cheapest travel book](results/showcase/2026-12-15-full20-v2/report.md#task-i) | **23.5 s**<br>59,154 | 50.2 s<br>**41,577** | 49.3 s<br>121,992 | 53.7 s<br>93,023 | 100.5 s<br>208,719 | 6.3 s<br>0 |
| [J · Upload an attachment](results/showcase/2026-12-15-full20-v2/report.md#task-j) | **26.4 s**<br>51,296 | 118.4 s<br>100,451 | 27.0 s<br>**31,290** | 82.3 s<br>109,665 | 365.4 s<br>616,949 | 6.6 s<br>0 |
| [K · Read a linked PDF](results/showcase/2026-12-15-full20-v2/report.md#task-k) | **23.9 s**<br>85,976 | 135.6 s<br>132,050 | 27.9 s<br>**17,132** | 72.9 s<br>171,001 | 147.3 s<br>325,279 | 6.4 s<br>0 |
| [L · Download a file and report its size](results/showcase/2026-12-15-full20-v2/report.md#task-l) | **38.9 s**<br>**61,303** | × 57.2 s<br>27,856 | 76.2 s<br>193,298 | 186.2 s<br>80,532 | 96.3 s<br>184,543 | 28.4 s<br>0 |
| [M · Collect every page of a table](results/showcase/2026-12-15-full20-v2/report.md#task-m) | 84.5 s<br>176,663 | **74.8 s**<br>**43,204** | × 87.5 s<br>642,571 | × 162.4 s<br>230,668 | × 178.4 s<br>441,411 | 10.0 s<br>0 |
| [N · Start a job and wait](results/showcase/2026-12-15-full20-v2/report.md#task-n) | **30.3 s**<br>**48,771** | 102.7 s<br>114,369 | × 35.0 s<br>46,462 | × 64.7 s<br>56,851 | 188.6 s<br>166,074 | 11.2 s<br>0 |
| [O · Preserve and sort table rows](results/showcase/2026-12-15-full20-v2/report.md#task-o) | **20.2 s**<br>51,432 | 66.6 s<br>**37,073** | × 90.0 s<br>99,295 | × 54.1 s<br>50,577 | × 62.0 s<br>78,256 | × 1.8 s<br>0 |
| [P · Edit and reopen a note](results/showcase/2026-12-15-full20-v2/report.md#task-p) | **72.0 s**<br>**303,426** | × 204.8 s<br>336,027 | × 143.3 s<br>1,805,311 | × 459.4 s<br>1,221,513 | × Timeout<br>— | 26.8 s<br>0 |
| [Q · Submit changed form choices once](results/showcase/2026-12-15-full20-v2/report.md#task-q) | **21.4 s**<br>**60,568** | 159.5 s<br>275,762 | × 71.9 s<br>204,849 | × 79.8 s<br>171,662 | × 273.3 s<br>741,626 | 8.1 s<br>0 |
| [R · Count five groups of HTTP codes](results/showcase/2026-12-15-full20-v2/report.md#task-r) | **20.4 s**<br>**58,035** | 134.9 s<br>123,314 | × 76.9 s<br>299,195 | × 168.2 s<br>405,224 | 223.1 s<br>333,780 | 4.6 s<br>0 |
| [X · Delete the right item as rows shift](results/showcase/2026-12-15-full20-v2/report.md#task-x) | **20.3 s**<br>73,493 | 68.7 s<br>**52,651** | × 53.0 s<br>62,275 | × 61.9 s<br>134,615 | 35.9 s<br>85,290 | 1.8 s<br>0 |
| [Y · Open a rotating offer](results/showcase/2026-12-15-full20-v2/report.md#task-y) | **17.6 s**<br>69,337 | × 31.8 s<br>25,651 | × 53.0 s<br>33,745 | 27.2 s<br>**55,516** | 63.7 s<br>131,578 | 3.6 s<br>0 |

## Where the checks matter

- **Completing an action.** For [the Notes task](results/showcase/2026-12-15-full20-v2/report.md#task-p), the checker reads the stored notes and checks that the agent reopened the edit and left the control note alone. For [Task X](results/showcase/2026-12-15-full20-v2/report.md#task-x), the test page records which message each click deleted. Deleting any other message fails the attempt, even if the agent eventually deletes Bob’s invoice.
- **Returning the requested answer.** In [the loading task](results/showcase/2026-12-15-full20-v2/report.md#task-n), Stagehand returned the right text with extra commentary. The task requested one JSON object. The [task group breakdown](results/showcase/2026-12-15-full20-v2/report.md#scores-by-task-group) counts these format failures. In [the quotes task](results/showcase/2026-12-15-full20-v2/report.md#task-g), the converted recipe omitted the count. Repeating it left the same omission.
- **Download evidence.** On [the download task](results/showcase/2026-12-15-full20-v2/report.md#task-l), browser-use had the expected 12,499,601-byte file on attempts 1, 3 and 4, but the observer could not confirm the save. Hermes had the file on its first two attempts with no recorded browser download event. Its third attempt passed with a confirmed browser save. The original grades stand.

## How to read this run

**Machine and model.** The agents and Chrome for Testing 149 ran on one Apple M5 Mac with 24 GB of memory. The model ran remotely with thinking off, temperature 0.2 and up to 4,000 output tokens per request. Each attempt had 480 seconds to answer. Batches overlapped on the same Mac and endpoint, so timings include contention.

**What changed.** Full20 adds six public-site tasks to the original fourteen and clarifies the prompts for B, J and K. OpenClaw uses its built-in browser. V2 drops the Playwright MCP and OpenClaw with browser-use combinations. Stagehand 4.5.0 supplies browser snapshots and actions to the benchmark’s Qwen loop. V1 used Stagehand’s native v3 agent. [Versions and adapter details](v2/README.md#what-each-arm-does) explain how each stack ran.

**Limits.** These tasks informed Recued development. One round on changing sites is a snapshot of this setup. First-try results and retry-assisted results answer different questions. Neither score predicts reliability on unseen sites.

**Interruptions.** A network outage and restart split this run across macOS 27.2.1 and 27.3. We kept ten passes and one interrupted attempt that had model responses. The [outage ledger](results/showcase/2026-12-15-full20-v2/report.md#network-outage) separates 140 entries without an answer or a model response, including two Notes registrations whose creation and cleanup could not be verified. Later timeouts and interrupted attempts count as misses. Two interrupted workers reported 120,173 tokens separately from the gateway totals.

## How would you score it?

On Task X, browser-use deleted four unrelated messages across three attempts. On the fourth try it deleted only Bob’s invoice. We counted a pass. [See all four attempts and weigh in on the retry rule](https://github.com/recued/recued-browser-bench/discussions/1).

- **Discuss another result.** Select a result on the [task table](https://recued.com/benchmarks/browser#tasks), copy the attempt link and include it in [a discussion](https://github.com/recued/recued-browser-bench/discussions).
- **[Share a rerun](https://github.com/recued/recued-browser-bench/discussions/new?category=show-and-tell).** Run a task on your own machine with your own model access. Include missed attempts and any setup differences. GitHub hosts the public report. Community results stay separate from the published scores.
- **[Propose a task](https://github.com/recued/recued-browser-bench/discussions/new?category=ideas).** Include a prompt, a way to reset the starting state and a check that would catch a convincing but wrong answer.

Only share evidence you have reviewed for private data. Keep credentials, cookies, browser profiles and raw working directories private.

## Check the results

The [recorded evidence](results/showcase/2026-12-15-full20-v2/records.json) and [summary](results/showcase/2026-12-15-full20-v2/summary.json) cover **120 results from 202 counted attempts**. To verify the scores and totals locally with Node 24.19, run the following from the repository root.

```sh
node v2/scripts/report.mjs --verify results/showcase/2026-12-15-full20-v2
```

For a new live run, follow the [setup guide](v2/README.md). The default commands are `./setup` and `./run`.

## V1 archive

The [November 2026 edition](README-v1.md) preserves the original seven agents, fourteen tasks, two rounds and 201 physical attempts. Its [published commit](https://github.com/recued/recued-browser-bench/tree/e89d0d38fb2b81f9791f224e558b88f46cb95c84) contains the original runner and data. Use `./setup --v1` and `./run --v1` for the historical runner here.

[License](LICENSE) · [Component notices](NOTICE.md)
