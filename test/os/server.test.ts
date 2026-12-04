// ── DEM-028 OS 服务骨架白盒族（端口避冲突形：测试用 0 临时端口）──
// 覆盖：healthz/执行端注册面（形校验+计数）/注册快照/快照拉取面/publish 版本递增+
// admin 门 401/notify 零配置体/404。
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createOsServer } from '../../src/os/server.js';

describe('OS 服务骨架（8714 形·测试零冲突端口）', () => {
  let srv: ReturnType<typeof createOsServer>;
  let base = '';

  before(async () => {
    srv = createOsServer({ port: 0, initialConfig: { mode: 'shadow' }, adminToken: 'adm-1' });
    await srv.listen();
    const addr = (srv.server.address() as { port: number }).port;
    base = `http://127.0.0.1:${addr}`;
  });
  after(async () => { await srv.close(); });

  test('healthz：ok+service+version', async () => {
    const r = await fetch(`${base}/healthz`);
    const j = await r.json() as Record<string, unknown>;
    assert.equal(r.status, 200);
    assert.equal(j.ok, true);
    assert.equal(j.service, 'trirmc-os');
    assert.equal(j.version, 1);
  });

  test('执行端注册：形校验 400 / 绿 200+计数', async () => {
    const bad = await fetch(`${base}/v1/executors/register`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ executor_id: 'BAD ID' }),
    });
    assert.equal(bad.status, 400);
    const ok = await fetch(`${base}/v1/executors/register`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ executor_id: 'daemon-rmc', capabilities: ['dsh-headless', 'session-bridge'] }),
    });
    const j = await ok.json() as { ok: boolean; consumers: number };
    assert.equal(ok.status, 200);
    assert.equal(j.ok, true);
    assert.equal(j.consumers, 1);
    const list = await (await fetch(`${base}/v1/executors`)).json() as { executors: Array<{ executor_id: string; capabilities: string[] }> };
    assert.equal(list.executors[0].executor_id, 'daemon-rmc');
    assert.deepEqual(list.executors[0].capabilities, ['dsh-headless', 'session-bridge']);
  });

  test('快照拉取面：三值+配置体（payload 单一真源）', async () => {
    const s = await (await fetch(`${base}/v1/config/snapshot`)).json() as Record<string, unknown>;
    assert.equal(s.sink_version, 1);
    assert.match(String(s.snapshot_sha256), /^[0-9a-f]{64}$/);
    assert.match(String(s.config_hash), /^[0-9a-f]{64}$/);
    assert.deepEqual(s.config, { mode: 'shadow' });
  });

  test('publish：admin 门 401 / 绿后版本+1+manifest 回载', async () => {
    const unauth = await fetch(`${base}/v1/config/publish`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ config: { mode: 'active' } }),
    });
    assert.equal(unauth.status, 401, 'admin 门 fail-closed');
    const ok = await fetch(`${base}/v1/config/publish`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-os-admin-token': 'adm-1' },
      body: JSON.stringify({ config: { mode: 'active' } }),
    });
    const j = await ok.json() as { ok: boolean; sink_version: number; manifest: { sink_version: number } };
    assert.equal(ok.status, 200);
    assert.equal(j.sink_version, 2, '版本单调 +1');
    assert.equal(j.manifest.sink_version, 2);
    // 拉取面同步新版本
    const s = await (await fetch(`${base}/v1/config/snapshot`)).json() as { sink_version: number; config: Record<string, unknown> };
    assert.equal(s.sink_version, 2);
    assert.deepEqual(s.config, { mode: 'active' });
  });

  test('notify：202 仅提示拉（零配置体）', async () => {
    const r = await fetch(`${base}/v1/notify`, { method: 'POST' });
    const j = await r.json() as Record<string, unknown>;
    assert.equal(r.status, 202);
    assert.equal(j.ok, true);
    assert.ok(!('config' in j), 'notify 零配置体（Q3 裁：payload 永远走 pull）');
  });

  test('404 面', async () => {
    const r = await fetch(`${base}/no-such`);
    assert.equal(r.status, 404);
  });
});
