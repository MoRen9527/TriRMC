// ── OS 侧执行器（DEM-028 Q5 裁形：OS 不直调 dsh → proxy 至 daemon 派发端点）──
// 裁定承录（cto-dem028-technical-rulings-20261204 ac7a51890）：
//   「trilc-executor 面=OS 侧执行器抽象接口（executor interface）·实现=proxy 至 daemon
//    派发端点（Q2②）；T2 已合入 dev=基础在链——只需 OS 侧 executor adapter 接线（一行
//    族形接口），不重改 session-bridge。」
// 全链形：OS dispatch → 本 executor → POST daemon /internal/v1/agents/{employeeId}/message
//   → daemon session-bridge（T2 dsh 形）→ dsh --profile headless 单链。
// 与 src/orchestration/trilc-executor.ts（TriLC tasks/submit+SSE 旧形）区别：
//   旧形对接 TriLC 老服务端点；本件对接 TriRMC daemon 现役 internal/v1 族（agents message
//   端点=T2 桥面——寻址 name 匹配键形照 daemon app.ts）。
// 行为对齐原「执行器接口」：implements DispatchExecutor（dispatch-proxy 消费面
//   execute(task, ctx)→{ok,output?,error?}）。
import type { DispatchExecutor } from './dispatch-proxy.js';

const TASK_TIMEOUT_MS = 300_000; // 300s·照原 executor 面

/**
 * OS 侧执行器：把 OS 编排决策 proxy 至 TriRMC daemon 的 internal/v1 桥面。
 *
 * @param daemonBaseUrl daemon 面（缺省 http://127.0.0.1:8710——矩阵 RMC 位）
 * @param taskResultCallback 可选：执行毕回调（成功/失败·OS 侧任务账同步用）
 */
export interface DaemonExecutorOptions {
  /** 内部面 token（T4 插件同形：daemon TRIRMC_INTERNAL_TOKEN 设门时须携带·D-46 零回显）。 */
  internalToken?: string;
  /** env 域注入缝（测试面·缺省 process.env）。 */
  env?: Record<string, string | undefined>;
  /** 审计钩子（验收④ dispatch 事件·task_id+daemon_task_id（对账锚双域 id）+结果态·
   *  零任务正文——D-46）。 */
  onAudit?: (entry: { task_id: string; employee_id: string; ok: boolean; elapsed_ms: number; error_code?: string; daemon_task_id?: string }) => void;
}

export class DaemonDispatchExecutor implements DispatchExecutor {
  private daemonBaseUrl: string;
  private taskResultCallback?: (
    taskId: string, status: 'success' | 'failed', output?: string, error?: string,
  ) => void;
  private opts: DaemonExecutorOptions;

  constructor(
    daemonBaseUrl = 'http://127.0.0.1:8710',
    taskResultCallback?: DaemonDispatchExecutor['taskResultCallback'],
    opts: DaemonExecutorOptions = {},
  ) {
    this.daemonBaseUrl = daemonBaseUrl.replace(/\/$/, '');
    this.taskResultCallback = taskResultCallback;
    this.opts = opts;
  }

  async execute(
    task: { type: string; description: string; priority: string; expectedOutputs: string[]; decisionType?: string },
    ctx: { taskId: string; employeeId: string; cwd: string },
  ): Promise<{ ok: boolean; output?: string; error?: string }> {
    // daemon 桥面寻址（app.ts：sessionId/agentId/name 三键匹配——name=员工名形接受）
    const url = `${this.daemonBaseUrl}/internal/v1/agents/${encodeURIComponent(ctx.employeeId)}/message`;
    const signal = AbortSignal.timeout(TASK_TIMEOUT_MS);
    const t0 = Date.now();
    const emitAudit = (ok: boolean, errorCode?: string, daemonTaskId?: string): void => {
      try {
        this.opts.onAudit?.({ task_id: ctx.taskId, employee_id: ctx.employeeId,
          ok, elapsed_ms: Date.now() - t0,
          ...(errorCode ? { error_code: errorCode } : {}),
          ...(daemonTaskId ? { daemon_task_id: daemonTaskId } : {}) });
      } catch { /* 审计面零阻断 */ }
    };
    const envDomain = this.opts.env ?? (process.env as Record<string, string | undefined>);
    const internalToken = (this.opts.internalToken ?? envDomain.TRIRMC_INTERNAL_TOKEN ?? '').trim();
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: internalToken
          ? { 'content-type': 'application/json', 'x-internal-token': internalToken }
          : { 'content-type': 'application/json' },
        body: JSON.stringify({ message: task.description }),
        signal,
      });
      const doc = (await res.json().catch(() => null)) as
        | { ok?: boolean; reply?: string; error?: string; timedOut?: boolean }
        | null;
      if (res.ok && doc?.ok) {
        const output = String(doc.reply ?? '');
        this.notifyResult(ctx.taskId, 'success', output);
        // 对账锚（验收④③）：daemon 回执 task 对象 id 随审计——双域 id 同事件链
        const dTask = (doc as { task?: { taskId?: unknown; id?: unknown } }).task;
        const daemonTaskId = dTask && (typeof dTask.taskId === 'string' ? dTask.taskId
          : typeof dTask.id === 'string' ? dTask.id : undefined) || undefined;
        emitAudit(true, undefined, daemonTaskId);
        return { ok: true, output };
      }
      const err = res.status === 404
        ? 'daemon: target not found（执行端未注册/员工名无匹配）'
        : res.status === 502
          ? `daemon: bridge_failed${doc?.timedOut ? '（timedOut）' : ''}`
          : `daemon dispatch returned ${res.status}`;
      this.notifyResult(ctx.taskId, 'failed', undefined, err);
      emitAudit(false, res.status === 404 ? 'target_not_found' : res.status === 502 ? 'bridge_failed' : `status_${res.status}`);
      return { ok: false, error: err };
    } catch (e) {
      const err = e instanceof Error ? `daemon unreachable: ${e.message.slice(0, 120)}` : String(e);
      this.notifyResult(ctx.taskId, 'failed', undefined, err);
      emitAudit(false, 'unreachable');
      return { ok: false, error: err };
    }
  }

  private notifyResult(taskId: string, status: 'success' | 'failed', output?: string, error?: string): void {
    try {
      this.taskResultCallback?.(taskId, status, output, error);
    } catch { /* 回调零阻断（照原 executor 纪律） */ }
  }
}
