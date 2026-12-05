// tj-1 task_journal 白盒（v1 反查面·定形 f1cae10ab）：三态+merge+六必+双索引。
import assert from 'node:assert';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { McStore } from '../src/comm/mc-store.js';

function fresh(): { s: McStore; close: () => void } {
  const td = mkdtempSync(path.join(tmpdir(), 'mcj-'));
  const s = new McStore(path.join(td, 't.db'));
  return { s, close: () => s.close() };
}

test('tj-1 落账+查回（task_id/daemon_task_id 双索引）', () => {
  const { s, close } = fresh();
  const ok = s.recordTaskJournal({ taskId: 'T1', daemonTaskId: 'D1',
    dispatchedAt: '2026-12-05T07:00:00Z', targetExecutor: 'r-duty-sde', status: 'dispatched' });
  assert.strictEqual(ok, true);
  assert.strictEqual((s.getTaskJournal('T1') as Record<string, unknown>).status, 'dispatched');
  assert.strictEqual((s.getTaskJournal('D1') as Record<string, unknown>).task_id, 'T1');
  assert.strictEqual(s.getTaskJournal('nope'), null);
  close();
});

test('tj-1 merge+history（二次更新只给变更字段·旧值沿用）', () => {
  const { s, close } = fresh();
  s.recordTaskJournal({ taskId: 'T1', daemonTaskId: 'D1',
    dispatchedAt: '2026-12-05T07:00:00Z', targetExecutor: 'r-duty-sde', status: 'dispatched' });
  s.recordTaskJournal({ taskId: 'T1', daemonTaskId: 'D1', status: 'done', output: 'ok' });
  const doc = s.getTaskJournal('D1') as Record<string, unknown>;
  assert.strictEqual(doc.status, 'done');
  assert.strictEqual(doc.target_executor, 'r-duty-sde');   // 旧值沿用
  const h = doc.history as Array<Record<string, unknown>>;
  assert.ok(h.length >= 1);
  assert.ok(h.some((x) => x.field === 'status' && x.to === 'done'));
  close();
});

test('tj-1 六必缺拒（缺 dispatched_at/target_executor=拒写 false）', () => {
  const { s, close } = fresh();
  assert.strictEqual(s.recordTaskJournal({ taskId: 'T2', daemonTaskId: 'D2' }), false);
  assert.strictEqual(s.getTaskJournal('T2'), null);
  close();
});

test('tj-1 v1.1 status enum 拒（bogus_state=false）', () => {
  const { s, close } = fresh();
  const ok = s.recordTaskJournal({ taskId: 'T9', daemonTaskId: 'D9',
    dispatchedAt: '2026-12-05T07:00:00Z', targetExecutor: 'x', status: 'bogus_state' });
  assert.strictEqual(ok, false);
  assert.strictEqual(s.getTaskJournal('T9'), null);
  close();
});

test('tj-1 状态字段值域（dispatched/running/done/failed 落账形）', () => {
  const { s, close } = fresh();
  for (const st of ['dispatched', 'running', 'done', 'failed']) {
    assert.strictEqual(s.recordTaskJournal({ taskId: 'T3', daemonTaskId: 'D3',
      dispatchedAt: '2026-12-05T07:00:00Z', targetExecutor: 'x', status: st }), true);
  }
  close();
});
