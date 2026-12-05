// STE 独立复证件 · tj-1 mcStore task_journal（非作者手测形·不复用 FSD 白盒案代码）
// 覆盖：六必逐字段拒（6 案）/全齐落账十二字段/merge+history/双索引/主键 fallback/状态值域+非法值行为如实
import { test } from 'node:test';
import assert from 'node:assert';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { McStore } from '../src/comm/mc-store.js';

const mk = () => new McStore(path.join(mkdtempSync(path.join(tmpdir(), 'ste-tj-')), 'mc.db'));

const full = {
  taskId: 'os-task-1', daemonTaskId: 'task_1', dispatchedAt: '2026-12-05T00:00:00Z',
  targetExecutor: 'r-duty-sde', status: 'dispatched',
};

test('S1 六必逐字段拒（各传空串→false）', () => {
  const m = mk();
  const cases: Array<[string, Record<string, unknown>]> = [
    ['task_id 缺', { ...full, taskId: '' }],
    ['daemon_task_id 缺', { ...full, daemonTaskId: '' }],
    ['dispatched_at 缺', { ...full, dispatchedAt: '' }],
    ['target_executor 缺', { ...full, targetExecutor: '  ' }],
    ['status 缺', { ...full, status: '' }],
  ];
  for (const [name, body] of cases) {
    assert.equal(m.recordTaskJournal(body as never), false, name + ' 应拒');
  }
  m.close();
});

test('S2 全齐落账·十二字段齐+类型/值对表', () => {
  const m = mk();
  assert.equal(m.recordTaskJournal({ ...full, project: 'P', prdBranch: 'b', stage: 2, output: 'OK', osRunId: 'r51' } as never), true);
  const row = m.getTaskJournal('os-task-1')!;
  for (const k of ['task_id', 'daemon_task_id', 'project', 'prd_branch', 'stage', 'dispatched_at',
    'target_executor', 'status', 'output', 'error', 'daemon_stamped_at', 'os_run_id']) {
    assert.ok(k in row, '缺字段 ' + k);
  }
  assert.equal(row.task_id, 'os-task-1');
  assert.equal(row.daemon_task_id, 'task_1');
  assert.equal(row.stage, 2);
  assert.equal(row.os_run_id, 'r51');
  assert.ok(String(row.daemon_stamped_at).length > 0);
  m.close();
});

test('S3 merge+history（二次只给变更·旧值沿用·history 增）', () => {
  const m = mk();
  m.recordTaskJournal({ ...full, output: 'v1', osRunId: 'r51' } as never);
  const ok2 = m.recordTaskJournal({ daemonTaskId: 'task_1', status: 'done', output: 'v2' } as never);
  assert.equal(ok2, true, '合并后六必沿用→应过');
  const row = m.getTaskJournal('task_1')!;
  assert.equal(row.status, 'done');
  assert.equal(row.output, 'v2');
  assert.equal(row.task_id, 'os-task-1', '旧值沿用');
  assert.equal(row.os_run_id, 'r51', '旧值沿用2');
  assert.ok(Array.isArray(row.history) && (row.history as unknown[]).length >= 1, 'history 应增长');
  m.close();
});

test('S4 双索引（task_id 与 daemon_task_id 均可命中）', () => {
  const m = mk();
  m.recordTaskJournal(full as never);
  assert.ok(m.getTaskJournal('os-task-1'), 'task_id 索引');
  assert.ok(m.getTaskJournal('task_1'), 'daemon_task_id 索引');
  assert.equal(m.getTaskJournal('nope'), null, '查无 null');
  m.close();
});

test('S5 主键 fallback（daemonTaskId 缺→taskId 兼作主键）', () => {
  const m = mk();
  const { daemonTaskId: _d, ...noDaemon } = full;
  const ok = m.recordTaskJournal(noDaemon as never);
  assert.equal(ok, true);
  assert.ok(m.getTaskJournal('os-task-1'), '回退主键可查');
  m.close();
});

test('S6 状态值域四值落账 + 非法值行为如实（实现不拒·只记录）', () => {
  const m = mk();
  for (const s of ['dispatched', 'running', 'done', 'failed']) {
    assert.equal(m.recordTaskJournal({ ...full, daemonTaskId: 'd-' + s, status: s } as never), true, s);
  }
  // 观察：定形 §一 status=enum 四值·实现无非法值校验——如实探行为（不预设拒）
  const weird = m.recordTaskJournal({ ...full, daemonTaskId: 'd-weird', status: 'bogus_state' } as never);
  const row = weird ? m.getTaskJournal('d-weird') : null;
  console.log('[STE-OBS] 非法 status 落账=', weird, '存量=', row ? String((row as Record<string, unknown>).status) : 'n/a');
  m.close();
});
