# Release artifacts

The signed [manifest](manifest.json) for sequence 61 pins Recued 26.12.14
and its native SQLite add-on. Setup verifies the manifest, hashes and detached
signatures using the Recued release key.

[Bridge 0.0.17](recued-bridge-0.0.17.zip) is the 19-file release-tag build
from the [published source](https://github.com/recued/recued/tree/v26.12.14/apps/bridge).
This is the packaged extension loaded locally. The run does not depend on an
extension store rollout. Its SHA-256 is
`e831259113eb337506816bed91e8ced3899aefc6fd76d041fff6f1251e218d36`.

The runner grants site access in a private unpacked copy so a headless profile
can visit the tasks. The shipped JavaScript stays unchanged. The extension
retains its [AGPL license](../../LICENSES/AGPL-3.0-only.txt).
