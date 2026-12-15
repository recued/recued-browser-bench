import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';


const root = fileURLToPath(new URL('../', import.meta.url));
process.chdir(root);
const [nodeMajor, nodeMinor] = process.versions.node.split('.').map(Number);
if (!(nodeMajor === 24 && nodeMinor >= 16 || nodeMajor === 26 && nodeMinor >= 1 || nodeMajor > 26)) throw new Error('OpenClaw requires Node 24.16+ in the 24.x line, or Node 26.1+. This bench is qualified with Node 24.19.0.');
const runtime = join(root, '.bench');
mkdirSync(runtime, { recursive: true });
const pubkey = 'RWTil936tuWhcHNYDf4Ras3oygZ3YYRo1VNcslibSfACY9e6piKLxf8v';
const hash = p => createHash('sha256').update(readFileSync(p)).digest('hex');
function run(command, args, options = {}) {
  const result = spawnSync(command, args, { stdio: 'inherit', ...options });
  if (result.status !== 0) throw new Error(`${command} failed (${result.status ?? result.error?.code}).`);
}
function available(command) {
  return !spawnSync(command, ['--version'], { stdio: 'ignore' }).error;
}
if (!available('minisign')) throw new Error('Install minisign first: brew install minisign (macOS), apt-get install minisign (Debian/Ubuntu).');
if (!available('pdftotext')) throw new Error('Task K needs poppler: brew install poppler (macOS), apt-get install poppler-utils (Debian/Ubuntu).');
const platform = { darwin: 'macos', linux: 'linux', win32: 'windows' }[process.platform];
if (!platform || !['x64', 'arm64'].includes(process.arch)) throw new Error('No pinned Recued binary for this platform.');
const triple = `${platform}-${process.arch}`;
const manifestPath = join(root, 'versions/manifest.json');
if (hash(manifestPath) !== '736fbbe2ca6b02427648cefedb3a97ab1451279ec037b0ab783d4c8e37e9e909') throw new Error('Pinned manifest changed.');
run('minisign', ['-V', '-m', manifestPath, '-x', `${manifestPath}.minisig`, '-P', pubkey]);
const manifest = JSON.parse(readFileSync(manifestPath));
if (manifest.sequence !== 61 || manifest.channels.stable.version !== '26.12.14') throw new Error('Wrong Recued manifest.');
if (Date.parse(manifest.expires_at) <= Date.now()) throw new Error('Pinned release manifest expired.');
const install = join(runtime, 'recued');
mkdirSync(join(install, 'lib'), { recursive: true });
for (const [key, target] of [[triple, join(install, platform === 'windows' ? 'recued.exe' : 'recued')], [`lib-${triple}`, join(install, 'lib/better_sqlite3.node')]]) {
  const artifact = manifest.channels.stable.artifacts[key];
  const url = new URL(artifact.url);
  if (url.origin !== 'https://releases.recued.com' || !url.pathname.startsWith('/artifacts/61/')) throw new Error('Unexpected artifact origin.');
  if (!existsSync(target) || hash(target) !== artifact.sha256) {
    const temporary = `${target}.download`;
    try {
      run('curl', ['--fail', '--location', '--silent', '--show-error', '--retry', '4', '--retry-all-errors', '--connect-timeout', '30', '--max-time', '600', artifact.url, '-o', temporary]);
      if (hash(temporary) !== artifact.sha256) throw new Error(`SHA-256 mismatch: ${key}`);
      renameSync(temporary, target);
    } finally { rmSync(temporary, { force: true }); }
  }
  writeFileSync(`${target}.minisig`, artifact.sig);
  run('minisign', ['-V', '-m', target, '-x', `${target}.minisig`, '-P', pubkey]);
  chmodSync(target, 0o755);
}
run(join(install, platform === 'windows' ? 'recued.exe' : 'recued'), ['--version']);
const bridge = join(root, 'versions/recued-bridge-0.0.17.zip');
if (hash(bridge) !== 'e831259113eb337506816bed91e8ced3899aefc6fd76d041fff6f1251e218d36') throw new Error('Bridge ZIP checksum mismatch.');
rmSync(join(runtime, 'bridge'), { recursive: true, force: true });
run('unzip', ['-q', bridge, '-d', join(runtime, 'bridge')]);
