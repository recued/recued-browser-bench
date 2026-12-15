# Hermes Agent

The [v1.0.4 source](https://github.com/NousResearch/hermes-agent/releases/tag/v1.0.4)
is pinned by archive hash in [setup.mjs](setup.mjs). The source package uses
a placeholder version of 0.0.0. Setup installs its frozen uv lock and editable
package under the benchmark's private directory with Python 3.14.6 and
browser-harness 0.1.13.

Each task gets an empty home, workspace and profile. The native `AIAgent`
uses `browser_exec`. Browser startup and passive observer attachment precede
the answer clock. The clock ends on the final visible answer, with the native
response timestamp as a fallback. The observer follows browser replacement
and records file activity. The [accounting plugin](observe.py) keeps native
request metadata for diagnostics. The shared gateway provides the comparative
model request and token counts.

Run `./run --arms hermes --smoke` from the repository root to check a local
fixture before measuring live tasks.
