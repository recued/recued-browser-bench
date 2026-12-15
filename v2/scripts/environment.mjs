import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

export const root = fileURLToPath(new URL('../', import.meta.url));
const local = path => join(root, path);
const read = path => JSON.parse(readFileSync(local(path)));
const check = (path, expected) => assert.equal(createHash('sha256').update(readFileSync(local(path))).digest('hex'), expected, path);
const exec = (cmd, ...args) => execFileSync(cmd, args, { encoding: 'utf8' }).trim();
export function installed(arms) {
  const chromiumPath = chromium.executablePath();
  const version = exec(chromiumPath, '--version');
  const versions = { node: process.version, machine: exec('sysctl', '-n', 'machdep.cpu.brand_string'),
    memory: Number(exec('sysctl', '-n', 'hw.memsize')), os: exec('sw_vers','-productVersion'), platform: process.platform + '-' + process.arch,
    playwright: read('node_modules/playwright/package.json').version, chromium: version };
  assert.equal(versions.platform, 'darwin-arm64');
  assert.equal(versions.playwright, '1.61.1');
  const installation = { chromium: chromiumPath, browsersPath: dirname(dirname(dirname(dirname(dirname(dirname(chromiumPath)))))) };
  if (arms.includes('recued-bridge')) {
    const manifest = read('versions/manifest.json'), release = manifest.channels.stable;
    versions.recued = release.version;
    versions.bridge = read('.bench/bridge/manifest.json').version;
    versions.binary_sha256 = release.artifacts['macos-arm64'].sha256;
    versions.sqlite_sha256 = release.artifacts['lib-macos-arm64'].sha256;
    versions.bridge_zip_sha256 = 'e831259113eb337506816bed91e8ced3899aefc6fd76d041fff6f1251e218d36';
    assert.equal(versions.recued, '26.12.14');
    assert.equal(versions.bridge, '0.0.17');
    check('versions/manifest.json', '736fbbe2ca6b02427648cefedb3a97ab1451279ec037b0ab783d4c8e37e9e909');
    check('.bench/recued/recued', versions.binary_sha256);
    check('.bench/recued/lib/better_sqlite3.node', versions.sqlite_sha256);
    check('versions/recued-bridge-0.0.17.zip', versions.bridge_zip_sha256);
    installation.binary = local('.bench/recued/recued');
  }
  if (arms.includes('browser-use')) {
    installation.python = local('.bench/venv/bin/python');
    versions.browser_use = exec(installation.python,'-I','-c','from importlib.metadata import version;print(version("browser-use"))');
    assert.equal(versions.browser_use,'1.0.12');
  }
  if (arms.includes('stagehand')) {
    versions.stagehand = read('node_modules/@browserbasehq/stagehand/package.json').version;
    assert.equal(versions.stagehand,'4.5.0');
  }
  if (arms.includes('openclaw-browser')) {
    const base = 'harness/openclaw/runtime/node_modules/openclaw/';
    versions.openclaw = read(base + 'package.json').version;
    assert.equal(versions.openclaw,'2026.12.12');
    installation.openclawCli = local(base + 'openclaw.mjs');
    assert(existsSync(installation.openclawCli));
  }
  if (arms.includes('hermes')) {
    const { hermesPython, hermesSource, ...hermes } = read('.bench/hermes-installation.json');
    assert.equal(hermes.hermes,'1.0.4');
    assert(existsSync(hermesPython));
    Object.assign(versions, hermes);
    Object.assign(installation, { hermesPython, hermesSource });
  }
  return { installation, versions };
}
