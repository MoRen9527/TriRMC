// ── DEM-028 daemon 侧下沉消费白盒族（Q3 拉形·对表拒载·fail-closed）──
// 覆盖：首拉 apply（原子落盘+三值入持）/三拒因各一（拒用+告警+现值保留）/拉不可达
// （现值保留不阻塞）/快照不自洽（篡改检出拒载）/boot+周期/stop/apply 回调。
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { SinkConsumer } from '../../src/config/sink-consumer.js';
import { buildSnapshot } from '../../src/os/config-snapshot.js';

const mkFetch = (snap: unknown) => (async () =>
  new Response(JSON.stringify(snap), { status: 200 })) as unknown as typeof fetch;

describe('daemon 侧下沉消费（SinkConsumer·Q3 裁形）', () => {
  const mkDir = () => mkdtempSync(path.join(tmpdir(), 'sink-c-'));
  const opts = (dir: string, snap: unknown, extra: Record<string, unknown> = {}) => ({
    storePath: path.join(dir, 'sink-config.json'),
    fetchImpl: mkFetch(snap),
    intervalMs: 60_000,
    ...extra,
  });

  test('首拉 apply：原子落盘+三值入持+applied 回调', async () => {
    const dir = mkDir();
    try {
      const snap = buildSnapshot({ mode: 'shadow' }, 1);
      const applied: number[] = [];
      const c = new SinkConsumer(opts(dir, snap, { onApplied: (s: { sink_version: number }) => applied.push(s.sink_version) }));
      const st = await c.pullOnce();
      assert.equal(st.last_result, 'applied');
      assert.equal(st.held?.sink_version, 1);
      const disk = JSON.parse(readFileSync(path.join(dir, 'sink-config.json'), 'utf-8')) as { config: Record<string, unknown> };
      assert.deepEqual(disk.config, { mode: 'shadow' });
      assert.deepEqual(applied, [1]);
      // 本地持有面读回
      const held = c.readHeld();
      assert.equal(held?.snapshot.sink_version, 1);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  test('R2 ①升级 applied：held v1→拉 v2（版本递增）⇒apply+盘更新+回调', async () => {
    const dir = mkDir();
    try {
      const v1 = buildSnapshot({ mode: 'a' }, 1);
      const applied: number[] = [];
      const c = new SinkConsumer(opts(dir, v1));
      await c.pullOnce();
      const v2 = buildSnapshot({ mode: 'b' }, 2);
      const c2 = new SinkConsumer(opts(dir, v2, { onApplied: (s: { sink_version: number }) => applied.push(s.sink_version) }));
      const st = await c2.pullOnce();
      assert.equal(st.last_result, 'applied', '版本递增=升级 apply');
      assert.equal(st.held?.sink_version, 2);
      const disk = JSON.parse(readFileSync(path.join(dir, 'sink-config.json'), 'utf-8')) as { config: Record<string, unknown> };
      assert.deepEqual(disk.config, { mode: 'b' }, '盘面升级');
      assert.deepEqual(applied, [2]);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  test('R2 ②同体 no-op：held v1→拉同 v1⇒noop 幂等·零告警', async () => {
    const dir = mkDir();
    try {
      const v1 = buildSnapshot({ mode: 'a' }, 1);
      const alerts: string[] = [];
      const c = new SinkConsumer(opts(dir, v1, { onAlert: (a: { code: string }) => alerts.push(a.code) }));
      await c.pullOnce();
      const c2 = new SinkConsumer(opts(dir, v1, { onAlert: (a: { code: string }) => alerts.push(a.code) }));
      const st = await c2.pullOnce();
      assert.equal(st.last_result, 'noop', '同体=幂等零动作');
      assert.deepEqual(alerts, [], '零告警');
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  test('R2 ③同体异体拒：held v1{a}→拉 v1{b}⇒rejected 细分 reason+现值保留', async () => {
    const dir = mkDir();
    try {
      const v1a = buildSnapshot({ mode: 'a' }, 1);
      await new SinkConsumer(opts(dir, v1a)).pullOnce();
      const alerts: Array<{ code: string; reason?: string }> = [];
      const v1b = buildSnapshot({ mode: 'b' }, 1);
      const c = new SinkConsumer(opts(dir, v1b, { onAlert: (a: { code: string; reason?: string }) => alerts.push(a) }));
      const st = await c.pullOnce();
      assert.equal(st.last_result, 'rejected', '同版本异体=拒');
      assert.equal(st.last_reason, 'snapshot_sha_mismatch');
      assert.equal(alerts.at(-1)?.code, 'sink_rejected');
      const disk = JSON.parse(readFileSync(path.join(dir, 'sink-config.json'), 'utf-8')) as { config: Record<string, unknown> };
      assert.deepEqual(disk.config, { mode: 'a' }, '现值保留零清空');
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  test('R2 ④倒退拒：held v2→拉 v1⇒rejected version_rollback+现值保留', async () => {
    const dir = mkDir();
    try {
      const v2 = buildSnapshot({ mode: 'b' }, 2);
      await new SinkConsumer(opts(dir, v2)).pullOnce();
      const alerts: Array<{ code: string; reason?: string }> = [];
      const v1 = buildSnapshot({ mode: 'a' }, 1);
      const c = new SinkConsumer(opts(dir, v1, { onAlert: (a: { code: string; reason?: string }) => alerts.push(a) }));
      const st = await c.pullOnce();
      assert.equal(st.last_result, 'rejected');
      assert.equal(st.last_reason, 'version_rollback');
      assert.equal(alerts.at(-1)?.reason, 'version_rollback');
      const disk = JSON.parse(readFileSync(path.join(dir, 'sink-config.json'), 'utf-8')) as { config: Record<string, unknown> };
      assert.deepEqual(disk.config, { mode: 'b' }, '倒退拒=现值保留（防回滚）');
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  test('R2 ⑤跳版 applied：held v1→拉 v3⇒apply（拉取总取最新体）', async () => {
    const dir = mkDir();
    try {
      const v1 = buildSnapshot({ mode: 'a' }, 1);
      await new SinkConsumer(opts(dir, v1)).pullOnce();
      const v3 = buildSnapshot({ mode: 'c' }, 3);
      const c = new SinkConsumer(opts(dir, v3));
      const st = await c.pullOnce();
      assert.equal(st.last_result, 'applied', '跳版 v1→v3 亦 apply');
      assert.equal(st.held?.sink_version, 3);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  test('拉不可达⇒告警+现值保留（不阻塞本域）', async () => {
    const dir = mkDir();
    try {
      const v1 = buildSnapshot({ mode: 'a' }, 1);
      const c = new SinkConsumer(opts(dir, v1));
      await c.pullOnce();
      const alerts: string[] = [];
      const bad = new SinkConsumer({
        storePath: path.join(dir, 'sink-config.json'),
        fetchImpl: (async () => { throw new Error('ECONNREFUSED'); }) as unknown as typeof fetch,
        onAlert: (a: { code: string }) => alerts.push(a.code),
      });
      const st = await bad.pullOnce();
      assert.equal(st.last_result, 'unreachable');
      assert.deepEqual(alerts, ['sink_pull_unreachable']);
      const disk = JSON.parse(readFileSync(path.join(dir, 'sink-config.json'), 'utf-8')) as { config: Record<string, unknown> };
      assert.deepEqual(disk.config, { mode: 'a' }, '不可达=现值保留');
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  test('快照不自洽（途中篡改）⇒拒载+告警', async () => {
    const dir = mkDir();
    try {
      const good = buildSnapshot({ mode: 'a' }, 1);
      const tampered = { ...good, config: { mode: 'HACKED' } };   // 三值旧/配置新=不自洽
      const alerts: Array<{ code: string; reason?: string }> = [];
      const c = new SinkConsumer(opts(dir, tampered, { onAlert: (a: { code: string; reason?: string }) => alerts.push(a) }));
      const st = await c.pullOnce();
      assert.equal(st.last_result, 'rejected');
      assert.equal(st.last_reason, 'snapshot_inconsistent');
      assert.equal(alerts[0]?.reason, 'snapshot_inconsistent');
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  test('boot+周期+stop（短间隔实测）', async () => {
    const dir = mkDir();
    try {
      const snap = buildSnapshot({ mode: 'a' }, 1);
      let pulls = 0;
      const countingFetch = (async () => { pulls += 1; return new Response(JSON.stringify(snap), { status: 200 }); }) as unknown as typeof fetch;
      const c = new SinkConsumer(opts(dir, null, { fetchImpl: countingFetch, intervalMs: 30 }));
      c.start();
      await new Promise((r) => setTimeout(r, 100));
      c.stop();
      const at = pulls;
      assert.ok(pulls >= 2, `boot 一次+周期≥1（实拉 ${pulls}）`);
      await new Promise((r) => setTimeout(r, 80));
      assert.equal(pulls, at, 'stop 后零新拉');
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
});
