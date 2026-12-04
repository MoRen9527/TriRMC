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

  test('版本不齐⇒拒用+告警+现值保留（fail-closed 零清空）', async () => {
    const dir = mkDir();
    try {
      const v1 = buildSnapshot({ mode: 'a' }, 1);
      const c = new SinkConsumer(opts(dir, v1));
      await c.pullOnce();
      const alerts: Array<{ code: string; reason?: string }> = [];
      // 现值=v1{mode:'a'}（首拉已落盘）；再拉同版本异体 v1{mode:'b'}=sha 拒载面
      const sameVerDifferent = buildSnapshot({ mode: 'b' }, 1);
      const c2 = new SinkConsumer(opts(dir, sameVerDifferent, { onAlert: (a: { code: string; reason?: string }) => alerts.push(a) }));
      const st2 = await c2.pullOnce();   // 新实例但同 storePath——readHeld 读入现值 a 面
      assert.equal(st2.last_result, 'rejected', '同版本异体=拒载（readHeld 现值面参与对表）');
      assert.equal(st2.last_reason, 'snapshot_sha_mismatch');
      assert.equal(alerts.at(-1)?.code, 'sink_rejected');
      assert.equal(alerts.at(-1)?.reason, 'snapshot_sha_mismatch');
      // 现值保留（磁盘仍是 a 面不被 b 覆盖）
      const disk = JSON.parse(readFileSync(path.join(dir, 'sink-config.json'), 'utf-8')) as { config: Record<string, unknown> };
      assert.deepEqual(disk.config, { mode: 'a' }, '拒载=现值保留零清空');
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
