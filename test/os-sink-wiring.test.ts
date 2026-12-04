// ── DEM-028 daemon 挂接线白盒族（窗序①·CTO 护栏形）──
// 覆盖：未启用=null（零行为变化）/启用=consumer+storePath 形/告警钩子接线
// （deps.warn 捕获归因码面·D-46）/构造零 throw（护栏）。
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createOsSinkWiring } from '../src/server/os-sink-wiring.js';
import type { TriMCEnv } from '../src/config/env.js';

const mkEnv = (over: Partial<TriMCEnv> = {}): TriMCEnv => ({
  port: 8710, tristacissBaseUrl: '', openclawGatewayUrl: '', vscodiumGlueBaseUrl: '',
  cwd: '/tmp', bridgeCwd: '/tmp', cronEnabled: false, mcDbPath: '/tmp/x.sqlite',
  alarmEnabled: false, osSinkEnabled: false, ...over,
} as TriMCEnv);

describe('daemon 侧 OS 下沉挂接线（createOsSinkWiring）', () => {
  test('未启用=null（影子纪律缺省 off 零行为变化）', () => {
    assert.equal(createOsSinkWiring(mkEnv({ osSinkEnabled: false })), null);
  });

  test('启用=consumer 实例+storePath 形（configDir 注入面）', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'wiring-'));
    try {
      const c = createOsSinkWiring(mkEnv({ osSinkEnabled: true, osBaseUrl: 'http://127.0.0.1:8714' }), { configDir: dir });
      assert.ok(c, '启用=构造 consumer');
      assert.equal(c.status().last_result, 'never');
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  test('告警钩子接线：拉不可达→deps.warn 捕获归因码（D-46 码面）', async () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'wiring-'));
    const warns: string[] = [];
    const orig = globalThis.fetch;
    globalThis.fetch = (async () => { throw new Error('down'); }) as typeof fetch;
    try {
      const c = createOsSinkWiring(mkEnv({ osSinkEnabled: true }), { configDir: dir, warn: (l) => warns.push(l) });
      assert.ok(c);
      await c.pullOnce();
      assert.equal(c.status().last_result, 'unreachable');
      assert.ok(warns.some((w) => w.includes('[trirmc:os-sink]') && w.includes('sink_pull_unreachable')),
        `告警钩子接线：${warns.join(' | ')}`);
      assert.ok(warns.every((w) => !w.includes('mode') && !w.includes('config:')), 'D-46 零配置值');
    } finally {
      globalThis.fetch = orig;
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
