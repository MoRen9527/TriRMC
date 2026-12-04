// ── DEM-028 OS 执行器白盒族（Q5 裁形：proxy 至 daemon 派发端点）──
// 覆盖：POST 形断言（url/body=app.ts agents message 契约）/200 回载+回调/404/502+timedOut/
// 网络不可达/回调零阻断。
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { DaemonDispatchExecutor } from '../../src/os/trilc-executor.js';

const task = { type: 'T', description: '测试任务正文', priority: 'P1', expectedOutputs: [] };
const ctx = { taskId: 'tk-1', employeeId: 'cto', cwd: '/srv/fleet' };

/** fetch stub 注入（临时替换 globalThis.fetch·测试毕即还原）。 */
async function withFetch<T>(stub: (url: string, init: RequestInit) => Promise<Response>, fn: () => Promise<T>): Promise<T> {
  const orig = globalThis.fetch;
  globalThis.fetch = ((url: string | URL | Request, init?: RequestInit) => stub(String(url), init ?? {})) as typeof fetch;
  try { return await fn(); } finally { globalThis.fetch = orig; }
}

describe('DaemonDispatchExecutor（OS→daemon 派发·Q5 裁形）', () => {
  test('200 面：POST 形断言+reply 回载+success 回调', async () => {
    const events: string[] = [];
    const ex = new DaemonDispatchExecutor('http://127.0.0.1:8710', (taskId, status, output) => {
      events.push(`${taskId}:${status}:${output}`);
    });
    const out = await withFetch(async (url, init) => {
      assert.equal(url, 'http://127.0.0.1:8710/internal/v1/agents/cto/message', 'url=daemon 桥面寻址');
      assert.equal(init.method, 'POST');
      assert.deepEqual(JSON.parse(String(init.body)), { message: '测试任务正文' });
      return new Response(JSON.stringify({ ok: true, reply: 'B 应答文本' }), { status: 200 });
    }, () => ex.execute(task, ctx));
    assert.equal(out.ok, true);
    assert.equal(out.output, 'B 应答文本');
    assert.deepEqual(events, ['tk-1:success:B 应答文本']);
  });

  test('404 面：not found 错误+failed 回调', async () => {
    const events: string[] = [];
    const ex = new DaemonDispatchExecutor(undefined, (tid, st) => { events.push(`${tid}:${st}`); });
    const out = await withFetch(async () =>
      new Response(JSON.stringify({ ok: false, error: 'agent_not_found' }), { status: 404 }),
      () => ex.execute(task, ctx));
    assert.equal(out.ok, false);
    assert.match(String(out.error), /not found/);
    assert.deepEqual(events, ['tk-1:failed']);
  });

  test('502 面：bridge_failed+timedOut 载明', async () => {
    const ex = new DaemonDispatchExecutor();
    const out = await withFetch(async () =>
      new Response(JSON.stringify({ ok: false, timedOut: true }), { status: 502 }),
      () => ex.execute(task, ctx));
    assert.equal(out.ok, false);
    assert.match(String(out.error), /bridge_failed（timedOut）/);
  });

  test('网络不可达面：unreachable 载明', async () => {
    const ex = new DaemonDispatchExecutor();
    const out = await withFetch(async () => { throw new Error('ECONNREFUSED'); },
      () => ex.execute(task, ctx));
    assert.equal(out.ok, false);
    assert.match(String(out.error), /daemon unreachable/);
  });

  test('回调抛错零阻断（照原 executor 纪律）', async () => {
    const ex = new DaemonDispatchExecutor(undefined, () => { throw new Error('cb-boom'); });
    const out = await withFetch(async () =>
      new Response(JSON.stringify({ ok: true, reply: 'ok' }), { status: 200 }),
      () => ex.execute(task, ctx));
    assert.equal(out.ok, true, '回调异常不影响执行结果');
  });

  test('baseUrl 尾斜杠归一', async () => {
    const ex = new DaemonDispatchExecutor('http://127.0.0.1:8710/');
    const out = await withFetch(async (url) => {
      assert.equal(url, 'http://127.0.0.1:8710/internal/v1/agents/cto/message', '尾斜杠归一');
      return new Response(JSON.stringify({ ok: true, reply: 'x' }), { status: 200 });
    }, () => ex.execute(task, ctx));
    assert.equal(out.ok, true);
  });
});

// ── token 面补测（基线实例联测窗 2026-12-04·T4 插件同形·daemon 门设时须携带）──
test('T4/DEM-028: token 面——opts.internalToken 设=POST 头带 x-internal-token', async () => {
  const ex = new DaemonDispatchExecutor('http://127.0.0.1:8710', undefined, { internalToken: 'tok-os-1' });
  const out = await withFetch(async (_url, init) => {
    const h = init.headers as Record<string, string>;
    assert.equal(h['x-internal-token'], 'tok-os-1');
    return new Response(JSON.stringify({ ok: true, reply: 'r' }), { status: 200 });
  }, () => ex.execute(task, ctx));
  assert.equal(out.ok, true);
});

test('T4/DEM-028: token 面——env 域注入形+零值省略', async () => {
  const ex = new DaemonDispatchExecutor(undefined, undefined, { env: { TRIRMC_INTERNAL_TOKEN: 'tok-env-2' } });
  await withFetch(async (_url, init) => {
    const h = init.headers as Record<string, string>;
    assert.equal(h['x-internal-token'], 'tok-env-2', 'env 域 token 携带');
    return new Response(JSON.stringify({ ok: true, reply: 'r' }), { status: 200 });
  }, () => ex.execute(task, ctx));
  const ex2 = new DaemonDispatchExecutor(undefined, undefined, { env: {} });
  await withFetch(async (_url, init) => {
    const h = init.headers as Record<string, string>;
    assert.ok(!('x-internal-token' in h), '零值省略（既有开放形零变）');
    return new Response(JSON.stringify({ ok: true, reply: 'r' }), { status: 200 });
  }, () => ex2.execute(task, ctx));
});

test('T4/DEM-028: 401 面——门拒=错误载 status 零 token 回显（D-46）', async () => {
  const ex = new DaemonDispatchExecutor(undefined, undefined, { internalToken: 'tok-x' });
  const out = await withFetch(async () =>
    new Response(JSON.stringify({ error: 'unauthorized: missing or invalid X-Internal-Token' }), { status: 401 }),
    () => ex.execute(task, ctx));
  assert.equal(out.ok, false);
  assert.match(String(out.error), /daemon dispatch returned 401/);
  assert.ok(!String(out.error).includes('tok-x'), 'token 值零回显（D-46）');
});
