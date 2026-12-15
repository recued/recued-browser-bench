# Browser tools for v2

The [release tag](https://github.com/recued/recued/tree/v26.12.14/community)
provides Browser Toolkit 69. The benchmark wraps each of its 17 recipes with
its original ID, version and publisher. [The pins](pins.json) cover the exact
bytes that the runner reads. The owner imports those recipes into a disposable
realm through the public save RPC, reads them back, checks their content and
grants access. [The contract](../../../scripts/browser-scope.mjs) revokes a
fixed list of unrelated grants and disables rolling briefs. The model gateway
leaves the resulting catalog intact.

For task K, the installer also verifies the [PDFToText 5 catalog](pdftotext-pins.json)
against recued.com and installs it through marketplace preview and install by
slug. Each operation runs with the local Poppler executable. The installer
stops on catalog drift. Keep historical results tied to their original pins.
