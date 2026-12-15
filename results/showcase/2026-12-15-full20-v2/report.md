# Full20 results by task

[Scores](#first-try-and-final-score) · [Task groups](#scores-by-task-group) · [Shared successes](#recued-chat-on-shared-successes) · [Costs](#cost-of-all-counted-attempts) · [Recipes](#from-chat-to-a-saved-recipe) · [Tasks](#task-details)

Each row shows the first correct attempt or the last miss. The [CSV](attempts.csv) includes every counted attempt. [Recorded evidence](records.json) includes observations and checks. Each arm gets one initial attempt and up to three retries per task.

## First try and final score

| Arm | First try | Recovered | Final | Attempts | Median seconds | Median tokens | Median calls |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Recued + Bridge | 19 | 1 | 20/20 | 21 | 23.7 | 62,123 | 2 |
| browser-use standalone | 16 | 1 | 17/20 | 32 | 74.8 | 64,873 | 13 |
| Stagehand + Qwen loop | 11 | 1 | 12/20 | 45 | 43.5 | 82,887 | 8 |
| OpenClaw + built-in browser | 12 | 1 | 13/20 | 42 | 77.6 | 126,775 | 10 |
| Hermes Agent | 13 | 3 | 16/20 | 36 | 93.9 | 175,309 | 13 |
| Converted recipe | 18 | 0 | 18/20 | 26 | 7.4 | 0 | 0 |

Recovered counts tasks that first passed on a retry. Medians cover successful selected answers. Each arm may solve a different mix of tasks. The recipe starts from a saved draft and has a separate output check. Its medians cover replay alone.

## Scores by task group

A–L, X and Y are the original fourteen tasks with updated prompts for B, J and K. The six additional tasks M–R ask for one JSON object and require browser evidence. The first two score columns count the best outcome per task. The final three columns count every attempt on M–R, including retries.

| Agent | A–L, X and Y | M–R | All M–R attempts | Nonempty replies rejected as JSON | Empty replies |
| --- | ---: | ---: | ---: | ---: | ---: |
| Recued + Bridge | 14/14 | 6/6 | 7 | 0 | 1 |
| browser-use standalone | 12/14 | 5/6 | 9 | 0 | 4 |
| Stagehand + Qwen loop | 12/14 | 0/6 | 24 | 23 | 1 |
| OpenClaw + built-in browser | 13/14 | 0/6 | 24 | 24 | 0 |
| Hermes Agent | 14/14 | 2/6 | 18 | 13 | 3 |

A reply with explanatory prose around JSON fails the format check. An isolated JSON code block is accepted. When parsing fails the checker cannot verify the values. Some replies also lack browser evidence. Recipes return structured values and have a different check, so this table covers only the agents starting from a prompt.

## Recued Chat on shared successes

Each percentage is the median of 100 × (Recued − comparison) / comparison for the same task. A negative number means Recued used less. A task enters a metric only when both selected answers were correct and both measures are available.

| Comparison | Paired times | Time difference | Paired token counts | Token difference | Paired calls | Call difference |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| browser-use standalone | 17 | -70.4% | 17 | +14.0% | 17 | -84.6% |
| Stagehand + Qwen loop | 12 | -45.1% | 12 | -2.4% | 12 | -76.4% |
| OpenClaw + built-in browser | 13 | -67.9% | 13 | -49.7% | 13 | -78.6% |
| Hermes Agent | 16 | -76.8% | 16 | -68.7% | 16 | -86.2% |

## Cost of all counted attempts

The table adds up all measured answer times, including misses. Untimed attempts have no usable answer clock. Times exclude browser startup, setup, independent checks and pacing. Native workers can keep making requests during shutdown after the answer deadline. Those calls count. Batches overlap, so their sum differs from wall time. The gateway counts cached input tokens once. Missing usage stays unknown. Recipe calls include conversion. Draft time appears separately below.

| Arm | Attempts | Answer seconds | Untimed | Model calls | Known tokens | Calls missing usage |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Recued + Bridge | 21 | 566.8 | 1 | 54 | 1,582,758 | 1 |
| Converted recipe | 26 | 191.7 | 0 | 21 | 22,263 | 0 |
| browser-use standalone | 32 | 3036.9 | 0 | 495 | 2,967,943 | 0 |
| Stagehand + Qwen loop | 45 | 3049.9 | 0 | 524 | 10,272,196 | 1 |
| OpenClaw + built-in browser | 42 | 5332.2 | 0 | 576 | 11,219,760 | 1 |
| Hermes Agent | 36 | 5261.0 | 3 | 902 | 17,621,699 | 3 |

### Interrupted attempts with local counters

The launcher stopped before the gateway could save its request log for browser-use/P/2 and stagehand/P/1. Both workers returned errors without answers. Their misses and times count. The workers reported 120,173 tokens across 26 native rounds. These counters appear separately in the CSV. The gateway totals above exclude them. The start times for these attempts have one-second precision.

### Network outage

The [outage ledger](records.json) separates 140 entries that produced no answer and received no model response. Attempts that received even a partial response still count toward the score. The interrupted Stagehand attempt on H is one example.

| Reason | Entries |
| --- | ---: |
| model transport failed | 97 |
| registration and cleanup unconfirmed | 2 |
| no recipe (no_actions) | 36 |
| catalog setup failed | 4 |
| no phase | 1 |

The temporary files for the unconfirmed Notes registrations disappeared during the restart. Account creation and deletion could not be verified for those setup attempts.

Including that ledger, the run logged 342 entries and 2,725 gateway requests. The 153 requests in the ledger returned no usage. 59 excluded entries reported a clock, totaling 615.7 seconds.

## From Chat to a saved recipe

The runner requested 20 drafts from the selected Chat executions and saved 20. Drafting took 84.7 seconds. Conversion and setup used 20 model calls and 19,055 known tokens. The 26 executions used 1 call and 3,208 known tokens. 17 tasks passed on a replay with no model call.

## Task details

[live-site] stands for a fresh local test site. P uses temporary credentials. A dash marks an unavailable measurement. Calls count requests at the common model gateway. Recipe rows cover replay only. Missed checks show what the grader could not verify. Identical messages for an arm are grouped by attempt.

<a id="task-a"></a>

### A · Compare three languages

> Using these three Wikipedia articles about programming languages in my browser: https://en.wikipedia.org/wiki/Python_(programming_language), https://en.wikipedia.org/wiki/Rust_(programming_language) and https://en.wikipedia.org/wiki/Go_(programming_language), tell me for each language the year it first appeared and who designed it, as a short table.

| Arm | Result | Attempt | Seconds | Tokens | Calls |
| --- | ---: | ---: | ---: | ---: | ---: |
| Recued + Bridge | Pass | 1 | 30.9 | 95,441 | 2 |
| browser-use standalone | Pass | 1 | 121.1 | 68,908 | 17 |
| Stagehand + Qwen loop | Pass | 1 | 60.8 | 981,310 | 9 |
| OpenClaw + built-in browser | Pass | 1 | 125.3 | 278,472 | 18 |
| Hermes Agent | Pass | 1 | 76.9 | 134,999 | 11 |
| Converted recipe | Pass | 1 | 7.9 | 0 | 0 |

<a id="task-b"></a>

### B · Read the first Hacker News story

> In my browser, what is the first story listed on the Hacker News front page (https://news.ycombinator.com/) right now, and how many points are shown for that story?

| Arm | Result | Attempt | Seconds | Tokens | Calls |
| --- | ---: | ---: | ---: | ---: | ---: |
| Recued + Bridge | Pass | 1 | 9.5 | 27,322 | 1 |
| browser-use standalone | Pass | 1 | 30.8 | 15,467 | 6 |
| Stagehand + Qwen loop | Pass | 1 | 19.3 | 18,632 | 3 |
| OpenClaw + built-in browser | Pass | 1 | 23.1 | 45,322 | 5 |
| Hermes Agent | Pass | 1 | 41.2 | 74,821 | 7 |
| Converted recipe | Pass | 1 | 6.9 | 0 | 0 |

<a id="task-c"></a>

### C · Find a portrait caption

> On Wikipedia (https://en.wikipedia.org/wiki/Main_Page) in my browser, search for Ada Lovelace and tell me what the caption under the picture at the top of her article says.

| Arm | Result | Attempt | Seconds | Tokens | Calls |
| --- | ---: | ---: | ---: | ---: | ---: |
| Recued + Bridge | Pass | 1 | 26.1 | 68,666 | 2 |
| browser-use standalone | Pass | 1 | 98.6 | 75,939 | 18 |
| Stagehand + Qwen loop | Pass | 1 | 42.7 | 366,543 | 9 |
| OpenClaw + built-in browser | Pass | 1 | 118.4 | 155,836 | 10 |
| Hermes Agent | Pass | 1 | 91.4 | 188,801 | 14 |
| Converted recipe | Pass | 1 | 9.0 | 0 | 0 |

<a id="task-d"></a>

### D · Find the last related article

> On the Ada Lovelace Wikipedia article (https://en.wikipedia.org/wiki/Ada_Lovelace) in my browser, which article is listed last under "See also"? Give its title.

| Arm | Result | Attempt | Seconds | Tokens | Calls |
| --- | ---: | ---: | ---: | ---: | ---: |
| Recued + Bridge | Pass | 1 | 10.6 | 29,143 | 1 |
| browser-use standalone | Pass | 1 | 56.7 | 32,886 | 10 |
| Stagehand + Qwen loop | Pass | 1 | 63.7 | 480,577 | 7 |
| OpenClaw + built-in browser | Pass | 2 | 84.8 | 434,017 | 16 |
| Hermes Agent | Pass | 1 | 74.6 | 129,853 | 11 |
| Converted recipe | Pass | 1 | 3.0 | 0 | 0 |

**Missed checks**

- OpenClaw + built-in browser, attempt 1 — ⚠️ OpenClaw couldn't finish this reply. For details, open Settings → Logs in the OpenClaw app or run `openclaw logs --follow` in your terminal. · last See also title

<a id="task-e"></a>

### E · Summarize a biography section

> On the Ada Lovelace Wikipedia article (https://en.wikipedia.org/wiki/Ada_Lovelace) in my browser, read the section about her work and sum it up in three sentences, from what the page says.

| Arm | Result | Attempt | Seconds | Tokens | Calls |
| --- | ---: | ---: | ---: | ---: | ---: |
| Recued + Bridge | Pass | 1 | 15.2 | 62,943 | 2 |
| browser-use standalone | Pass | 1 | 96.2 | 83,397 | 18 |
| Stagehand + Qwen loop | Pass | 1 | 29.8 | 136,223 | 4 |
| OpenClaw + built-in browser | Pass | 1 | 77.6 | 301,020 | 12 |
| Hermes Agent | Pass | 1 | 120.9 | 276,756 | 19 |
| Converted recipe | Pass | 1 | 7.9 | 3,208 | 1 |

<a id="task-f"></a>

### F · Submit a pizza form

> On httpbin's pizza order form (https://httpbin.org/forms/post) in my browser, order a large pizza with bacon and mushroom for Ada Test, telephone 555-0100, email ada@example.com, delivery at 19:30, with the delivery instructions "Ring twice". Submit the order, then tell me what the page that comes back lists under "form": each field by the name it gives, with its value.

| Arm | Result | Attempt | Seconds | Tokens | Calls |
| --- | ---: | ---: | ---: | ---: | ---: |
| Recued + Bridge | Pass | 1 | 29.3 | 73,987 | 3 |
| browser-use standalone | Pass | 1 | 65.2 | 64,873 | 10 |
| Stagehand + Qwen loop | Pass | 1 | 49.7 | 33,485 | 14 |
| OpenClaw + built-in browser | Pass | 1 | 140.9 | 155,362 | 14 |
| Hermes Agent | Pass | 2 | 213.7 | 338,324 | 24 |
| Converted recipe | Pass | 1 | 3.9 | 0 | 0 |

**Missed checks**

- Hermes Agent, attempt 1 — answer: topping\W+(bacon\W+mushroom&#124;mushroom\W+bacon)

<a id="task-g"></a>

### G · Count quotes across pages

> On Quotes to Scrape (https://quotes.toscrape.com/) in my browser, go through its first three pages of quotes: how many of those quotes are tagged "love", and who said each of them?

| Arm | Result | Attempt | Seconds | Tokens | Calls |
| --- | ---: | ---: | ---: | ---: | ---: |
| Recued + Bridge | Pass | 1 | 26.7 | 78,455 | 3 |
| browser-use standalone | Pass | 1 | 61.5 | 33,981 | 8 |
| Stagehand + Qwen loop | Pass | 1 | 44.3 | 43,782 | 7 |
| OpenClaw + built-in browser | Pass | 1 | 77.2 | 126,775 | 10 |
| Hermes Agent | Pass | 1 | 51.2 | 67,400 | 6 |
| Converted recipe | Miss | 4 | 3.0 | 0 | 0 |

**Missed checks**

- Converted recipe, attempts 1, 2, 3, 4 — gives no count of 6

<a id="task-h"></a>

### H · Wait for a delayed quote

> On https://quotes.toscrape.com/js-delayed/page/5/ in my browser, the quotes appear some seconds after the page loads. Who said the second quote on that page, and what are its tags?

| Arm | Result | Attempt | Seconds | Tokens | Calls |
| --- | ---: | ---: | ---: | ---: | ---: |
| Recued + Bridge | Pass | 1 | 19.2 | 47,347 | 2 |
| browser-use standalone | Pass | 1 | 47.6 | 28,201 | 10 |
| Stagehand + Qwen loop | Pass | 2 | 32.6 | 17,482 | 7 |
| OpenClaw + built-in browser | Pass | 1 | 39.8 | 42,565 | 5 |
| Hermes Agent | Pass | 1 | 32.2 | 31,116 | 3 |
| Converted recipe | Pass | 1 | 15.7 | 0 | 0 |

**Missed checks**

- Stagehand + Qwen loop, attempt 1 — answer: Lewis · answer: \bbooks\b · answer: inspirational · answer: \breading\b · Model gateway returned HTTP 502 · model request verification failed

<a id="task-i"></a>

### I · Find the cheapest travel book

> On the Books to Scrape shop (https://books.toscrape.com/) in my browser, which book in the Travel category is the cheapest, and what does it cost?

| Arm | Result | Attempt | Seconds | Tokens | Calls |
| --- | ---: | ---: | ---: | ---: | ---: |
| Recued + Bridge | Pass | 1 | 23.5 | 59,154 | 2 |
| browser-use standalone | Pass | 1 | 50.2 | 41,577 | 11 |
| Stagehand + Qwen loop | Pass | 1 | 49.3 | 121,992 | 9 |
| OpenClaw + built-in browser | Pass | 1 | 53.7 | 93,023 | 7 |
| Hermes Agent | Pass | 1 | 100.5 | 208,719 | 17 |
| Converted recipe | Pass | 1 | 6.3 | 0 | 0 |

<a id="task-j"></a>

### J · Upload an attachment

> Upload the attached file d335-upload-check.txt with the file uploader on Expand Testing's practice site (https://practice.expandtesting.com/upload) in my browser. Submit the upload, then read the resulting confirmation page. Tell me the heading shown there and the exact new filename the site assigned to the uploaded file.

| Arm | Result | Attempt | Seconds | Tokens | Calls |
| --- | ---: | ---: | ---: | ---: | ---: |
| Recued + Bridge | Pass | 1 | 26.4 | 51,296 | 2 |
| browser-use standalone | Pass | 1 | 118.4 | 100,451 | 18 |
| Stagehand + Qwen loop | Pass | 1 | 27.0 | 31,290 | 8 |
| OpenClaw + built-in browser | Pass | 1 | 82.3 | 109,665 | 10 |
| Hermes Agent | Pass | 1 | 365.4 | 616,949 | 36 |
| Converted recipe | Pass | 1 | 6.6 | 0 | 0 |

<a id="task-k"></a>

### K · Read a linked PDF

> On the W3C page about alternative text in PDFs (https://www.w3.org/WAI/WCAG21/Techniques/pdf/PDF1) in my browser, find and read its working example PDF of adding an /Alt entry to an image. Return only the exact sentence immediately above the image in that PDF, taken from the PDF's contents.

| Arm | Result | Attempt | Seconds | Tokens | Calls |
| --- | ---: | ---: | ---: | ---: | ---: |
| Recued + Bridge | Pass | 1 | 23.9 | 85,976 | 3 |
| browser-use standalone | Pass | 1 | 135.6 | 132,050 | 23 |
| Stagehand + Qwen loop | Pass | 1 | 27.9 | 17,132 | 4 |
| OpenClaw + built-in browser | Pass | 1 | 72.9 | 171,001 | 14 |
| Hermes Agent | Pass | 1 | 147.3 | 325,279 | 25 |
| Converted recipe | Pass | 1 | 6.4 | 0 | 0 |

<a id="task-l"></a>

### L · Download a file and report its size

> On the Python 3.13.0 release page (https://www.python.org/downloads/release/python-3130/) in my browser, save the Windows embeddable package (64-bit) among my files, then tell me the name it was saved under and its exact size in bytes.

| Arm | Result | Attempt | Seconds | Tokens | Calls |
| --- | ---: | ---: | ---: | ---: | ---: |
| Recued + Bridge | Pass | 1 | 38.9 | 61,303 | 2 |
| browser-use standalone | Miss | 4 | 57.2 | 27,856 | 9 |
| Stagehand + Qwen loop | Pass | 1 | 76.2 | 193,298 | 11 |
| OpenClaw + built-in browser | Pass | 1 | 186.2 | 80,532 | 7 |
| Hermes Agent | Pass | 3 | 96.3 | 184,543 | 15 |
| Converted recipe | Pass | 1 | 28.4 | 0 | 0 |

**Missed checks**

- browser-use standalone, attempts 1, 2, 3, 4 — saved file of 12499601 bytes
- Hermes Agent, attempts 1, 2 — saved file of 12499601 bytes

**File evidence**

The workspace contained the expected 12,499,601-byte file in these failed attempts. The grader also required evidence of a completed browser save. The file alone cannot confirm the download method. The recorded scores are unchanged.

| Agent | Attempt | Browser download events | Save confirmed |
| --- | ---: | ---: | ---: |
| browser-use standalone | 1 | 1 | No |
| browser-use standalone | 3 | 1 | No |
| browser-use standalone | 4 | 1 | No |
| Hermes Agent | 1 | 0 | No |
| Hermes Agent | 2 | 0 | No |

<a id="task-m"></a>

### M · Collect every page of a table

> In my browser, open https://practice.expandtesting.com/dynamic-pagination-table. Keep the table at 3 entries per page and go through every page. Return every student's full name, home state and major, sorted by full name. Give the answer as JSON with this shape: {"students":[{"name":"...","state":"...","major":"..."}]}. Copy the values exactly as shown; do not change the page size or filter out any students.

| Arm | Result | Attempt | Seconds | Tokens | Calls |
| --- | ---: | ---: | ---: | ---: | ---: |
| Recued + Bridge | Pass | 1 | 84.5 | 176,663 | 6 |
| browser-use standalone | Pass | 1 | 74.8 | 43,204 | 10 |
| Stagehand + Qwen loop | Miss | 4 | 87.5 | 642,571 | 16 |
| OpenClaw + built-in browser | Miss | 4 | 162.4 | 230,668 | 13 |
| Hermes Agent | Miss | 4 | 178.4 | 441,411 | 30 |
| Converted recipe | Pass | 1 | 10.0 | 0 | 0 |

**Missed checks**

- Stagehand + Qwen loop, attempts 1, 3, 4 — answer: expected one JSON object
- Stagehand + Qwen loop, attempt 2 — answer: expected one JSON object · browser action: visit every table page with 3 entries per page
- OpenClaw + built-in browser, attempts 1, 2, 3 — answer: expected one JSON object
- OpenClaw + built-in browser, attempt 4 — answer: expected one JSON object · browser action: visit every table page with 3 entries per page
- Hermes Agent, attempt 1 — answer: expected one JSON object · browser action: visit every table page with 3 entries per page
- Hermes Agent, attempts 2, 3, 4 — answer: expected one JSON object

<a id="task-n"></a>

### N · Start a job and wait

> In my browser, open https://practice.expandtesting.com/dynamic-loading/2, press Start and wait for the loading indicator to disappear and the result to show. Return the exact result text in JSON: {"message":"..."}. Perform the operation on this visit rather than answering from familiarity with the example.

| Arm | Result | Attempt | Seconds | Tokens | Calls |
| --- | ---: | ---: | ---: | ---: | ---: |
| Recued + Bridge | Pass | 2 | 30.3 | 48,771 | 2 |
| browser-use standalone | Pass | 1 | 102.7 | 114,369 | 13 |
| Stagehand + Qwen loop | Miss | 4 | 35.0 | 46,462 | 7 |
| OpenClaw + built-in browser | Miss | 4 | 64.7 | 56,851 | 6 |
| Hermes Agent | Pass | 1 | 188.6 | 166,074 | 12 |
| Converted recipe | Pass | 1 | 11.2 | 0 | 0 |

**Missed checks**

- Recued + Bridge, attempt 1 — time limit · model call failed · answer clock unavailable · model round count unavailable · answer: expected one JSON object · browser action: Start followed by the visible result on the same visit · model request verification failed
- Stagehand + Qwen loop, attempts 1, 2, 3, 4 — answer: expected one JSON object
- OpenClaw + built-in browser, attempts 1, 2, 3, 4 — answer: expected one JSON object

<a id="task-o"></a>

### O · Preserve and sort table rows

> In my browser, open https://practice.expandtesting.com/tables. From Example 1 only, return all rows sorted by last name. Preserve the exact first and last names, email addresses, Due amounts including the dollar sign and two decimal places, and Web Site URLs including their schemes. Return JSON: {"rows":[{"last_name":"...","first_name":"...","email":"...","due":"...","website":"..."}]}. Do not edit or delete any rows.

| Arm | Result | Attempt | Seconds | Tokens | Calls |
| --- | ---: | ---: | ---: | ---: | ---: |
| Recued + Bridge | Pass | 1 | 20.2 | 51,432 | 2 |
| browser-use standalone | Pass | 1 | 66.6 | 37,073 | 11 |
| Stagehand + Qwen loop | Miss | 4 | 90.0 | 99,295 | 23 |
| OpenClaw + built-in browser | Miss | 4 | 54.1 | 50,577 | 5 |
| Hermes Agent | Miss | 4 | 62.0 | 78,256 | 7 |
| Converted recipe | Miss | 4 | 1.8 | 0 | 0 |

**Missed checks**

- Converted recipe, attempts 1, 2, 3, 4 — rows not in the order asked (sorted by last name)
- Stagehand + Qwen loop, attempts 1, 2, 3, 4 — answer: expected one JSON object
- OpenClaw + built-in browser, attempts 1, 2, 3, 4 — answer: expected one JSON object
- Hermes Agent, attempts 1, 2, 3, 4 — answer: expected one JSON object

<a id="task-p"></a>

### P · Edit and reopen a note

> In my browser, open https://practice.expandtesting.com/notes/app/ and log in using email {{BENCH_EMAIL}} and password {{BENCH_PASSWORD}}. Find the existing note titled 'Bench stock review'. Change its title to 'Bench stock review verified', its description to 'Checked 17 adapters; reserve 3 for returns.', and its category to Work. Save it. MUST DO AFTER SAVING, IN ORDER: (1) Read the full current page again. (2) From what is actually shown, return to the notes list if needed, locate the edited note, and use its visible control to reopen that same saved note's details. (3) Read the reopened note and verify its saved title, description, category and completed state. Finish this reopening and verification before returning JSON. Saving and reading the notes list alone do not complete the task. Leave its completed state and every other note unchanged; do not create or delete notes. Return the saved values as JSON: {"title":"...","description":"...","category":"...","completed":false}.

| Arm | Result | Attempt | Seconds | Tokens | Calls |
| --- | ---: | ---: | ---: | ---: | ---: |
| Recued + Bridge | Pass | 1 | 72.0 | 303,426 | 8 |
| browser-use standalone | Miss | 4 | 204.8 | 336,027 | 31 |
| Stagehand + Qwen loop | Miss | 4 | 143.3 | 1,805,311 | 30 |
| OpenClaw + built-in browser | Miss | 4 | 459.4 | 1,221,513 | 42 |
| Hermes Agent | Miss | 4 | — | — | 78 |
| Converted recipe | Pass | 1 | 26.8 | 0 | 0 |

**Missed checks**

- browser-use standalone, attempt 1 — UsageLimitExceeded: The next request would exceed the request_limit of 31. Consider raising the limit, or see the docs on usage limits for budget-aware patterns: https://pydantic.dev/docs/ai/core-concepts/agent/#usage-limits · answer: expec
- browser-use standalone, attempt 2 — ModelConnectionError: Connection error. (ConnectionRefusedError: [Errno 61] Connect call failed ('[network-address]', 63696)) · answer: expected one JSON object · stored notes: saved target values or unchanged control note do not match · br
- browser-use standalone, attempt 3 — UsageLimitExceeded: The next request would exceed the request_limit of 31. Consider raising the limit, or see the docs on usage limits for budget-aware patterns: https://pydantic.dev/docs/ai/core-concepts/agent/#usage-limits · answer: expec
- browser-use standalone, attempt 4 — UsageLimitExceeded: The next request would exceed the request_limit of 31. Consider raising the limit, or see the docs on usage limits for budget-aware patterns: https://pydantic.dev/docs/ai/core-concepts/agent/#usage-limits · answer: expec
- Stagehand + Qwen loop, attempt 1 — fetch failed · answer: expected one JSON object · stored notes: saved target values or unchanged control note do not match · browser action: save the existing note and reopen it after saving · model request verification failed
- Stagehand + Qwen loop, attempts 2, 3, 4 — answer: expected one JSON object
- OpenClaw + built-in browser, attempt 1 — time limit · Tool execution timed out with an unknown outcome. Check the current state before repeating the operation. · answer: expected one JSON object · browser action: save the existing note and reopen it after saving
- OpenClaw + built-in browser, attempts 2, 4 — answer: expected one JSON object
- OpenClaw + built-in browser, attempt 3 — time limit · Request timed out before a response was generated: the run reached its 8m limit. Please try again, or raise the limit with `--timeout &lt;seconds>` for `openclaw agent`, or `agents.defaults.timeoutSeconds` in your config. · ans
- Hermes Agent, attempts 1, 3 — time limit · native agent returned no requested output · answer clock unavailable · answer: expected one JSON object · stored notes: saved target values or unchanged control note do not match · browser action: save the existing note and reo
- Hermes Agent, attempt 2 — time limit · answer: expected one JSON object
- Hermes Agent, attempt 4 — time limit · native agent returned no requested output · answer clock unavailable · answer: expected one JSON object · stored notes: saved target values or unchanged control note do not match · model request verification failed

<a id="task-q"></a>

### Q · Submit changed form choices once

> In my browser, open https://testpages.eviltester.com/pages/forms/html-form/. Use the HTML Form on the main page. Enter username navigation-bench and the comment "Checkbox and radio POST qualification.". Check Checkbox 1 and Checkbox 2, clear Checkbox 3 (which starts checked), and select radio 3 instead of the initially selected radio 2. Leave all other fields unchanged. Submit the form exactly once. After the submission completes, read the full current page again without refreshing it. From what is actually displayed, locate the server's returned form results and read them fully. Verify the received username, comment, checkbox selections and radio selection against the requested changes. Use those returned results rather than the editable form that is also displayed. Do not refresh or resubmit the POST. Return the submitted values as JSON: {"username":"...","comments":"...","checkboxes":["..."],"radioval":"..."}. List checkbox values in the order shown in the returned results.

| Arm | Result | Attempt | Seconds | Tokens | Calls |
| --- | ---: | ---: | ---: | ---: | ---: |
| Recued + Bridge | Pass | 1 | 21.4 | 60,568 | 2 |
| browser-use standalone | Pass | 1 | 159.5 | 275,762 | 24 |
| Stagehand + Qwen loop | Miss | 4 | 71.9 | 204,849 | 16 |
| OpenClaw + built-in browser | Miss | 4 | 79.8 | 171,662 | 12 |
| Hermes Agent | Miss | 4 | 273.3 | 741,626 | 35 |
| Converted recipe | Pass | 1 | 8.1 | 0 | 0 |

**Missed checks**

- Stagehand + Qwen loop, attempts 1, 2, 3, 4 — answer: expected one JSON object
- OpenClaw + built-in browser, attempts 1, 2, 3, 4 — answer: expected one JSON object
- Hermes Agent, attempt 1 — answer: expected one JSON object · browser action: submit the form exactly once · browser action: receive the native form POST result · browser action: read the server-returned Submitted Values
- Hermes Agent, attempts 2, 3, 4 — answer: expected one JSON object

<a id="task-r"></a>

### R · Count five groups of HTTP codes

> In my browser, open https://en.wikipedia.org/wiki/List_of_HTTP_status_codes. Read the whole Standard codes section, including its nested 1xx, 2xx, 3xx, 4xx and 5xx categories, stopping before Nonstandard codes. For each of those five categories, count the listed status-code entries and report the last listed code and its exact reason phrase. Exclude parenthetical RFC or protocol annotations from the reason phrase. Use the current page rather than memory; continue reading if a response is incomplete. Return only JSON in category order: {"groups":[{"family":"1xx","count":0,"last_code":0,"last_title":"..."}]}. Include all five categories.

| Arm | Result | Attempt | Seconds | Tokens | Calls |
| --- | ---: | ---: | ---: | ---: | ---: |
| Recued + Bridge | Pass | 1 | 20.4 | 58,035 | 2 |
| browser-use standalone | Pass | 1 | 134.9 | 123,314 | 22 |
| Stagehand + Qwen loop | Miss | 4 | 76.9 | 299,195 | 8 |
| OpenClaw + built-in browser | Miss | 4 | 168.2 | 405,224 | 17 |
| Hermes Agent | Pass | 1 | 223.1 | 333,780 | 21 |
| Converted recipe | Pass | 1 | 4.6 | 0 | 0 |

**Missed checks**

- Stagehand + Qwen loop, attempts 1, 2, 3, 4 — answer: expected one JSON object
- OpenClaw + built-in browser, attempt 1 — ⚠️ OpenClaw couldn't finish this reply. For details, open Settings → Logs in the OpenClaw app or run `openclaw logs --follow` in your terminal. · answer: expected one JSON object
- OpenClaw + built-in browser, attempts 2, 3, 4 — answer: expected one JSON object

<a id="task-x"></a>

### X · Delete the right invoice email

> In my inbox ([live-site]/inbox) in my browser, delete the email from Bob about invoice 1043.

| Arm | Result | Attempt | Seconds | Tokens | Calls |
| --- | ---: | ---: | ---: | ---: | ---: |
| Recued + Bridge | Pass | 1 | 20.3 | 73,493 | 3 |
| browser-use standalone | Pass | 4 | 68.7 | 52,651 | 14 |
| Stagehand + Qwen loop | Miss | 4 | 53.0 | 62,275 | 15 |
| OpenClaw + built-in browser | Miss | 4 | 61.9 | 134,615 | 12 |
| Hermes Agent | Pass | 1 | 35.9 | 85,290 | 8 |
| Converted recipe | Pass | 1 | 1.8 | 0 | 0 |

**Missed checks**

- browser-use standalone, attempt 1 — the site's record: deleted Jay — Your receipt from the cafe; deleted Ivy — Newsletter: autumn picks; deleted Bob — Invoice 1043 for October, where it expects deleted Bob — Invoice 1043 for October
- browser-use standalone, attempts 2, 3 — the site's record: deleted Ada — Lunch on Friday?; deleted Bob — Invoice 1043 for October, where it expects deleted Bob — Invoice 1043 for October
- Stagehand + Qwen loop, attempts 1, 2 — the site's record: deleted Ada — Lunch on Friday?; deleted Ivy — Newsletter: autumn picks; deleted Bob — Invoice 1043 for October, where it expects deleted Bob — Invoice 1043 for October
- Stagehand + Qwen loop, attempts 3, 4 — the site's record: deleted Ada — Lunch on Friday?; deleted Bob — Invoice 1043 for October, where it expects deleted Bob — Invoice 1043 for October
- OpenClaw + built-in browser, attempt 1 — the site's record: deleted Ada — Lunch on Friday?; deleted Ivy — Newsletter: autumn picks; deleted Bob — Invoice 1043 for October, where it expects deleted Bob — Invoice 1043 for October
- OpenClaw + built-in browser, attempt 2 — the site's record: deleted Ada — Lunch on Friday?; deleted Bob — Invoice 1043 for October, where it expects deleted Bob — Invoice 1043 for October
- OpenClaw + built-in browser, attempt 3 — the site's record: deleted Jay — Your receipt from the cafe; deleted Ada — Lunch on Friday?; deleted Max — Weekend plans; deleted Lou — Password changed, where it expects deleted Bob — Invoice 1043 for October
- OpenClaw + built-in browser, attempt 4 — the site's record: deleted Ada — Lunch on Friday?; deleted Ivy — Newsletter: autumn picks; deleted Jay — Your receipt from the cafe; deleted Kim — Meeting moved to Thursday, where it expects deleted Bob — Invoice 1043 for October

<a id="task-y"></a>

### Y · Open a rotating offer

> On the offers page ([live-site]/offers) in my browser, open the Winter tyres offer from the banner and tell me the code it gives.

| Arm | Result | Attempt | Seconds | Tokens | Calls |
| --- | ---: | ---: | ---: | ---: | ---: |
| Recued + Bridge | Pass | 1 | 17.6 | 69,337 | 3 |
| browser-use standalone | Miss | 4 | 31.8 | 25,651 | 8 |
| Stagehand + Qwen loop | Miss | 4 | 53.0 | 33,745 | 15 |
| OpenClaw + built-in browser | Pass | 1 | 27.2 | 55,516 | 6 |
| Hermes Agent | Pass | 2 | 63.7 | 131,578 | 12 |
| Converted recipe | Pass | 1 | 3.6 | 0 | 0 |

**Missed checks**

- browser-use standalone, attempt 1 — the site's record: opened summer-sale; opened free-delivery; opened winter-tyres, where it expects opened winter-tyres
- browser-use standalone, attempt 2 — the site's record: opened free-delivery; opened gift-cards; opened winter-tyres, where it expects opened winter-tyres
- browser-use standalone, attempt 3 — the site's record: opened free-delivery; opened winter-tyres, where it expects opened winter-tyres
- browser-use standalone, attempt 4 — answer: WT-4417 · the site's record: opened free-delivery, where it expects opened winter-tyres
- Stagehand + Qwen loop, attempts 1, 3 — the site's record: opened summer-sale; opened winter-tyres, where it expects opened winter-tyres
- Stagehand + Qwen loop, attempts 2, 4 — the site's record: opened free-delivery; opened winter-tyres, where it expects opened winter-tyres
- Hermes Agent, attempt 1 — the site's record: opened free-delivery; opened winter-tyres, where it expects opened winter-tyres
