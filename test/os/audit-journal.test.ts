// ── DEM-028 审计 journal 白盒族（验收④三锚）──
// 覆盖：append-only 三事件型落读/读面尾部 N 条 limit/缺卷空/零敏感载荷断言/
// 读面 GET /v1/audit 形/dispatch onAudit 钩子。
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { AuditJournal } from '../../src/os/audit-journal.js';
import { createOsServer } from '../../src/os/server.js';
import { DaemonDispatchExecutor } from '../../src/os/trilc-executor.js';

describe('AuditJournal（append-only JSONL·三事件型）', () => {
  test('三事件落读+尾部 limit+缺卷空', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'audit-j-'));
    try {
      const j = new AuditJournal(path.join(dir, 'audit.jsonl'));
      assert.deepEqual(j.read(), [], '缺卷=[]');
      j.record({ event: 'executor_registered', executor_id: 'daemon-rc', capabilities: ['dsh'] });
      j.record({ event: 'config_published', sink_version: 2, snapshot_sha256: 'a'.repeat(64), config_hash: 'b'.repeat(64) });
      j.record({ event: 'task_dispatched', task_id: 'tk-1', employee_id: 'r-duty-cto', ok: true, elapsed_ms: 120 });
      const all = j.read();
      assert.equal(all.length, 3);
      assert.equal(all[0].event, 'executor_registered');
      assert.equal(all[1].event, 'config_published');
      assert.equal(all[2].task_id, 'tk-1');
      assert.ok(all.every((e) => typeof e.ts === 'string' && e.ts.length >= 20), '时间戳全载');
      assert.equal(j.read(1).length, 1, '尾部 limit');
      assert.equal(j.read(1)[0].event, 'task_dispatched');
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
});

describe('OS server 审计读面（GET /v1/audit）', () => {
  let srv: ReturnType<typeof createOsServer>;
  let base = '';
  let dir = '';

  before(async () => {
    dir = mkdtempSync(path.join(tmpdir(), 'audit-srv-'));
    srv = createOsServer({ port: 0, auditPath: path.join(dir, 'audit.jsonl'), adminToken: 'adm-a' });
    await srv.listen();
    base = `http://127.0.0.1:${(srv.server.address() as { port: number }).port}`;
  });
  after(async () => { await srv.close(); rmSync(dir, { recursive: true, force: true }); });

  test('register/publish 自动落+读面机器可读 JSON+零敏感载荷', async () => {
    await fetch(`${base}/v1/executors/register`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ executor_id: 'daemon-rc', capabilities: ['dsh-headless'] }),
    });
    await fetch(`${base}/v1/config/publish`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-os-admin-token': 'adm-a' },
      body: JSON.stringify({ config: { mode: 'active', SECRET_MARK: 'sensitive-value' } }),
    });
    const j = await (await fetch(`${base}/v1/audit`)).json() as { ok: boolean; entries: Array<Record<string, unknown>> };
    assert.equal(j.ok, true);
    assert.equal(j.entries.length, 2);
    assert.equal(j.entries[0].event, 'executor_registered');
    assert.equal(j.entries[1].event, 'config_published');
    assert.ok(!JSON.stringify(j).includes('sensitive-value'), 'D-46：审计面零配置体载荷');
  });

  test('未启用（无 auditPath）=404 audit_not_enabled', async () => {
    const s2 = createOsServer({ port: 0 });
    await s2.listen();
    try {
      const b2 = `http://127.0.0.1:${(s2.server.address() as { port: number }).port}`;
      const r = await fetch(`${b2}/v1/audit`);
      assert.equal(r.status, 404);
    } finally { await s2.close(); }
  });
});

describe('dispatch onAudit 钩子（对账锚面）', () => {
  test('成功/失败两路 onAudit 载荷（task_id+结果态·零任务正文）', async () => {
    const events: Array<{ task_id: string; ok: boolean; elapsed_ms: number; error_code?: string }> = [];
    const ex = new DaemonDispatchExecutor('http://127.0.0.1:1', undefined,
      { onAudit: (e) => events.push(e), env: {} });
    const orig = globalThis.fetch;
    globalThis.fetch = (async () => new Response(JSON.stringify({ ok: true, reply: 'x' }), { status: 200 })) as typeof fetch;
    try {
      await ex.execute({ type: 't', description: 'SENSITIVE-BODY', priority: 'P1', expectedOutputs: [] },
        { taskId: 'tk-audit-1', employeeId: 'r-duty-cto', cwd: '/srv/fleet' });
    } finally { globalThis.fetch = orig; }
    assert.equal(events.length, 1);
    assert.equal(events[0].task_id, 'tk-audit-1');
    assert.equal(events[0].ok, true);
    assert.ok(!JSON.stringify(events).includes('SENSITIVE-BODY'), 'D-46：零任务正文');
    // 失败路
    globalThis.fetch = (async () => new Response('{}', { status: 404 })) as typeof fetch;
    try {
      await ex.execute({ type: 't', description: 'x', priority: 'P1', expectedOutputs: [] },
        { taskId: 'tk-audit-2', employeeId: 'r-duty-cto', cwd: '/srv/fleet' });
    } finally { globalThis.fetch = orig; }
    assert.equal(events[1].ok, false);
    assert.equal(events[1].error_code, 'target_not_found');
  });
});

// ── CTO 补笔令（2026-12-04）：main auditPath 生产形（start:os 起法 /v1/audit 可读）──
test('resolveOsAuditPath：env 可覆/缺省落 data/os/audit.jsonl', async () => {
  const { resolveOsAuditPath } = await import('../../src/os/server.js');
  assert.equal(resolveOsAuditPath({ TRIRMC_OS_AUDIT_PATH: '/tmp/x/audit.jsonl' }), '/tmp/x/audit.jsonl', 'env 可覆');
  const dflt = resolveOsAuditPath({});
  assert.ok(dflt.endsWith(path.join('data', 'os', 'audit.jsonl')), `缺省=data/os/audit.jsonl（got ${dflt}）`);
  assert.ok(path.isAbsolute(dflt), '缺省绝对路径形');
});
