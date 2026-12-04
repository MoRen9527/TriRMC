// ── DEM-028 OS 对照测试锚（CTO 裁「语义照抄·对照测试锚」承录）──
// 目的：OS 侧复制件与 daemon 侧原件的行为等价断言——两侧独立演进后若语义漂移，
// 本族即红（分叉哨兵）。覆盖六件面的代表函数（同输入断言同输出·JSON 深比）：
// capability-router.route / employee-scheduler.transition,isTimedOut,getConfig /
// cost-controller.estimateCost,checkBudget,getModelTierPolicy / dispatch-proxy.dispatch
// （mock executor 注入同形）/ employee-registry.resolveContracts 面（contracts 同源引用，
// 编译面已同一文件）。
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import * as osRouter from '../../src/os/capability-router.js';
import * as orgRouter from '../../src/orchestration/capability-router.js';
import * as osSched from '../../src/os/employee-scheduler.js';
import * as orgSched from '../../src/orchestration/employee-scheduler.js';
import * as osCost from '../../src/os/cost-controller.js';
import * as orgCost from '../../src/orchestration/cost-controller.js';
import * as osDispatch from '../../src/os/dispatch-proxy.js';
import * as orgDispatch from '../../src/orchestration/dispatch-proxy.js';
import type { EmployeeRecord, TaskRecord } from '../../src/os/types.js';

const mkEmp = (id: string, over: Partial<EmployeeRecord> = {}): EmployeeRecord => ({
  employeeId: id,
  contract: {
    agent_id: id, version: '1.0',
    identity: { display_name: id, family: 'Role', role: 'r', description: 'd', user_invocable: true },
    responsibilities: [{ description: 'resp' }],
    outputs: { expected: [] },
    tools: [],
  } as unknown as EmployeeRecord['contract'],
  status: { state: 'active', since: '2026-01-01T00:00:00Z' },
  currentLoad: 0,
  maxConcurrentTasks: 3,
  activeSkills: [],
  costProfile: { dailyTokenBudget: 100000, modelTier: 'balanced', maxCostPerTask: 1, monthlyCostCap: 20 },
  reportingChain: [id, 'ceo'],
  ...over,
});

const mkTask = (over: Partial<TaskRecord> = {}): TaskRecord => ({
  taskId: 't1', type: 'review', priority: 'P1', description: 'd', expectedOutputs: [],
  state: 'queued', requester: 'cos', createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z', retryCount: 0, ...over,
});

describe('DEM-028 OS 对照锚：六件代表函数同输入同输出', () => {
  test('route：同员工池+同任务⇒同 RoutingDecision', () => {
    const emps = [mkEmp('a'), mkEmp('b', { currentLoad: 2 })];
    const task = { type: 'review', expectedOutputs: [] };
    const osOut = osRouter.route(emps, task);
    const orgOut = orgRouter.route(emps, task);
    assert.deepEqual(JSON.parse(JSON.stringify(osOut)), JSON.parse(JSON.stringify(orgOut)));
  });

  test('transition：各态同事件⇒同结果', () => {
    for (const st of ['queued', 'assigned', 'running', 'escalated'] as const) {
      const osOut = osSched.transition(mkTask({ state: st }), 'assign' as never, 'a');
      const orgOut = orgSched.transition(mkTask({ state: st }), 'assign' as never, 'a');
      assert.deepEqual(JSON.parse(JSON.stringify(osOut)), JSON.parse(JSON.stringify(orgOut)), `state=${st}`);
    }
  });

  test('isTimedOut/getConfig 同形', () => {
    const t = mkTask({ state: 'running', createdAt: new Date(Date.now() - 10_000).toISOString() });
    assert.equal(osSched.isTimedOut(t, 5_000), orgSched.isTimedOut(t, 5_000));
    assert.deepEqual(osSched.getConfig(), orgSched.getConfig());
  });

  test('estimateCost/checkBudget/getModelTierPolicy 同形', () => {
    for (const tier of ['thinking', 'balanced', 'fast'] as const) {
      assert.deepEqual(
        JSON.parse(JSON.stringify(osCost.getModelTierPolicy(tier))),
        JSON.parse(JSON.stringify(orgCost.getModelTierPolicy(tier))), `tier=${tier}`);
    }
    // 签名实锚：estimateCost(employee, expectedOutputs)·checkBudget(employee, tokens, cost)
    const est = (m: typeof osCost | typeof orgCost) =>
      JSON.parse(JSON.stringify(m.estimateCost(mkEmp('a'), ['o1', 'o2'])));
    assert.deepEqual(est(osCost), est(orgCost));
    const cb = (m: typeof osCost | typeof orgCost) =>
      JSON.parse(JSON.stringify(m.checkBudget(mkEmp('a'), 1000, 0.01)));
    assert.deepEqual(cb(osCost), cb(orgCost));
  });

  test('dispatch：mock executor 同形⇒同 DispatchResult', async () => {
    const deps = (mod: typeof osDispatch | typeof orgDispatch) => ({
      loadRegistry: () => ({ employees: [mkEmp('a')], errors: [] }),
      executor: {
        execute: async () => ({ ok: true, output: 'done' }),
      },
      createTask: (req: { description: string }) => mkTask({ description: req.description }),
      recordCost: () => {},
    });
    const req = () => ({ task: { type: 'review', priority: 'P1' as const, description: 'x', expectedOutputs: [] }, requester: 'cos' });
    const osOut = await osDispatch.dispatchAsync(req(), deps(osDispatch) as never);
    const orgOut = await orgDispatch.dispatchAsync(req(), deps(orgDispatch) as never);
    // trace 含时间戳/任务号差异（createdAt 现取·task-<ts>-<n>）——规范化去噪后深比
    const norm = (o: unknown): unknown => {
      const j = JSON.parse(JSON.stringify(o)) as Record<string, unknown>;
      return { success: j.success, assignedTo: j.assignedTo ?? null, output: j.output ?? null,
        executionError: j.executionError ?? null };
    };
    assert.deepEqual(norm(osOut), norm(orgOut));
  });
});
