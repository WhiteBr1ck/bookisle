#!/usr/bin/env node
/**
 * 簿屿 BookIsle — 独立 Docker 构建与冒烟验证脚本
 *
 * 用法：
 *   node scripts/smoke-docker.mjs
 *
 * 行为：
 *   1. 构建镜像 `bookisle:local`
 *   2. 使用临时卷与隔离端口（默认 13480:3480）启动临时容器
 *   3. 校验 GET /api/health 与 GET / 均返回 HTTP 200
 *   4. 无论成功或失败，自动停止并清理临时容器与临时卷（不污染宿主机与生产卷）
 */

import { execFileSync } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';

const IMAGE_TAG = process.env.BOOKISLE_IMAGE || 'bookisle:local';
const TEST_PORT = process.env.BOOKISLE_SMOKE_PORT || '13480';
const SUFFIX = `${Date.now()}`;
const CONTAINER_NAME = `bookisle-smoke-${SUFFIX}`;
const VOLUME_NAME = `bookisle-smoke-data-${SUFFIX}`;
const NETWORK_NAME = `bookisle-smoke-net-${SUFFIX}`;
const BASE_URL = `http://127.0.0.1:${TEST_PORT}`;

function runDocker(args, { inherit = true } = {}) {
  return execFileSync('docker', args, {
    stdio: inherit ? 'inherit' : 'pipe',
    encoding: 'utf8',
  });
}

function tryDocker(args) {
  try {
    execFileSync('docker', args, { stdio: 'pipe', encoding: 'utf8' });
  } catch {
    // ignore cleanup failures
  }
}

async function waitForHttp200(url, timeoutMs = 30000) {
  const deadline = Date.now() + timeoutMs;
  let lastError = null;

  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      const body = await res.text();
      if (res.status === 200) {
        return { status: res.status, contentType: res.headers.get('content-type') || '', body };
      }
      lastError = new Error(`Unexpected status ${res.status} from ${url}`);
    } catch (err) {
      lastError = err;
    }
    await delay(500);
  }

  throw lastError || new Error(`Timed out waiting for ${url}`);
}

async function main() {
  console.log(`[smoke] 1/4 Building Docker image ${IMAGE_TAG}...`);
  runDocker(['build', '-t', IMAGE_TAG, '.']);

  try {
    console.log(`[smoke] 2/4 Creating isolated network (${NETWORK_NAME}) & volume (${VOLUME_NAME})...`);
    runDocker(['network', 'create', NETWORK_NAME], { inherit: false });
    runDocker(['volume', 'create', VOLUME_NAME], { inherit: false });

    console.log(`[smoke] 3/4 Starting container ${CONTAINER_NAME} on 127.0.0.1:${TEST_PORT}...`);
    runDocker(
      [
        'run',
        '-d',
        '--name',
        CONTAINER_NAME,
        '--network',
        NETWORK_NAME,
        '-p',
        `127.0.0.1:${TEST_PORT}:3480`,
        '-v',
        `${VOLUME_NAME}:/data`,
        '-e',
        'TZ=Asia/Shanghai',
        IMAGE_TAG,
      ],
      { inherit: false }
    );

    console.log(`[smoke] 4/4 Probing ${BASE_URL}/api/health and ${BASE_URL}/ ...`);
    const health = await waitForHttp200(`${BASE_URL}/api/health`, 30000);
    const healthJson = JSON.parse(health.body);
    if (!healthJson.ok) {
      throw new Error(`/api/health did not return ok=true: ${health.body}`);
    }
    console.log(`[smoke] ✓ GET /api/health -> HTTP ${health.status}:`, health.body.trim());

    const root = await waitForHttp200(`${BASE_URL}/`, 15000);
    if (!root.body.toLowerCase().includes('<html')) {
      throw new Error(`GET / returned HTTP 200 but body does not look like HTML`);
    }
    console.log(
      `[smoke] ✓ GET / -> HTTP ${root.status} (${root.contentType}, ${root.body.length} bytes)`
    );

    const manifest = await waitForHttp200(`${BASE_URL}/manifest.webmanifest`, 15000);
    JSON.parse(manifest.body);
    console.log(`[smoke] ✓ GET /manifest.webmanifest -> HTTP ${manifest.status}`);

    // Confirm non-root execution and writable /data volume inside the container
    const whoami = runDocker(['exec', CONTAINER_NAME, 'id', '-un'], { inherit: false }).trim();
    console.log(`[smoke] ✓ Runtime user: ${whoami}`);
    if (whoami !== 'node') {
      throw new Error(`Expected non-root user 'node', got '${whoami}'`);
    }

    const dataFiles = runDocker(['exec', CONTAINER_NAME, 'ls', '-A', '/data'], { inherit: false })
      .trim()
      .split(/\s+/)
      .filter(Boolean);
    console.log(`[smoke] ✓ /data volume initialized:`, dataFiles.join(', '));
    if (!dataFiles.includes('bookisle.sqlite') || !dataFiles.includes('.secret')) {
      throw new Error(`Expected bookisle.sqlite and .secret in /data, got: ${dataFiles.join(', ')}`);
    }

    console.log('[smoke] All Docker smoke checks passed!');
  } catch (err) {
    console.error('[smoke] Smoke test failed:', err.message);
    try {
      const logs = runDocker(['logs', CONTAINER_NAME], { inherit: false });
      console.error('[smoke] Container logs:\n' + logs);
    } catch {
      // ignore if container never started
    }
    process.exitCode = 1;
  } finally {
    console.log('[smoke] Cleaning up temporary container, volume, and network...');
    tryDocker(['rm', '-f', CONTAINER_NAME]);
    tryDocker(['volume', 'rm', '-f', VOLUME_NAME]);
    tryDocker(['network', 'rm', NETWORK_NAME]);
  }
}

main();
