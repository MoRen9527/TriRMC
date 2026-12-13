import { createServer, type Server } from 'node:http';
import * as path from 'node:path';
import { readFileSync } from 'node:fs';
import { resolveStorePath } from '@tricompany/agent-core';
import type { TriMCEnv } from '../config/env.js';
import { createOsSinkWiring } from './os-sink-wiring.js';
import {
  createCronService,
  createCronRouteHandler,
  createCronAlarmFromEnv,
  type CronService,
} from '../cron/index.js';
import { TaskController } from '../task-controller/controller.js';
import { createModelClient, type Message } from 'trimodel';
import { agentLoop } from '../agent-loop/loop.js';
import type { AgentEvent } from '../agent-loop/loop.js';
import { assemblePipelineOptions } from '../pipeline/assemble.js';
import type { AgentContract } from '../contracts/agent-contract.js';
import type { AgentTier } from '../agent-loop/permissions.js';
import { arbitrate } from '../comm/arbitration.js';
import { McStore } from '../comm/mc-store.js';
import { MirrorStore } from '../mirror/store.js';
import type { MirrorTaskStatus } from '../mirror/types.js';
import {
  spawnSession,
  listAgents,
  sendMessage,
  resolveSessionId,
  seatCwdForSend,
  sessionCwdForSend,
  writeSeatRegistration,
  buildRegistry,
  type AgentSession,
  type SessionBridgeOptions,
} from '../orchestration/session-bridge.js';
import {
  readConfigSyncStatus,
  resolveDefaultModel,
  resolveFlashModel,
} from '../config-sync/index.js';
import { defaultConfigDir } from '../config-sync/status.js';
// LG-058 P1：TriModel 卡面 tier1 拉取（config-cache 泛化服务域面接入）
import {
  applyKeyCacheToEnvironment,
  clearKeyCache,
  describeConfig,
  getKeyCache,
  initKeyCache,
  onKeyCacheUpdated,
  refreshNow,
  stopKeyCache,
  verifyPull,
} from '../config/key-cache.js';
import { resolveDefaultModelDetailed } from '../config-sync/default-model.js';

export function createTriMCApp(env: TriMCEnv) {
  // DEM-028 窗序①：daemon 侧 OS 下沉挂接线（缺省 off·失败不阻塞 boot·CTO 护栏形）
  const osSink = createOsSinkWiring(env);
  const taskController = new TaskController();
  const mirrorStore = new MirrorStore();
  // LG-058 P1：let——卡面 cache 更新回调需重建客户端（trimodel createModelClient
  // 构造期冻结 config，env apply 后须重读；RLC 形态=每用例现场建，此处闭包单例）
  let modelClient = createModelClient();
  // LG-032 案 a 件②：MC 服务面台账（sqlite）——心跳接收/replay 仲裁 seq 连续性/
  // tasks/result 回传三台账。sqlite 打开失败降级 null（台账缺席不阻塞服务面主链）。
  let mcStore: McStore | null = null;
  try {
    mcStore = new McStore(env.mcDbPath);
  } catch (err) {
    console.error(`[trirmc:mc] mc-store open failed (${env.mcDbPath}): ${(err as Error).message}`);
  }
  // tj-1（v1 反查面·定形 f1cae10ab §三）：开关 TCOS_TASK_JOURNAL/TRIRMC_OS_TASK_JOURNAL——
  // **写点实时读**（白盒/单进程态=热生效无需重启·STE 三态测简单化·CTO 判收注留痕）。
  // 部署态注（CTO 15:25 裁·STE 勘正）：生产 daemon 经 systemd/启动器继承 env 快照——
  // 改开关**仍须重启窗**（环境快照面非本函数读点面·防后人误省重启窗）。
  const taskJournalEnabled = (): boolean => {
    const v = (process.env.TCOS_TASK_JOURNAL ?? process.env.TRIRMC_OS_TASK_JOURNAL ?? 'on').toLowerCase();
    return v !== 'off' && v !== '0' && v !== 'false';
  };

  let server: Server | null = null;

  // 心跳超时扫描定时器（heartbeat-dualrun-contract v1.0 §3.3）：
  // 每 10s 扫节点心跳表，超阈值（30s 常规 / 180s degraded）→ markNodeUnknown
  let heartbeatScanTimer: ReturnType<typeof setInterval> | null = null;

  // ── M1 Phase-2: Session Bridge（编排层 ↔ 官方 claude 会话）──
  const bridgeOptions: SessionBridgeOptions = {
    runAsUser: env.runAsUser,
    cwd: env.bridgeCwd,
  };

  // ── Cron scheduler（cron 域，r1-2）──
  // 日志目录默认与 agent-core job-store 同根：$TRIRMC_CONFIG_DIR/cron/logs。
  const cronLogDir =
    env.cronLogDir ??
    path.join(process.env.TRIRMC_CONFIG_DIR ?? path.resolve('data'), 'cron', 'logs');
  const cronService: CronService | null = env.cronEnabled
    ? createCronService({ logDir: cronLogDir })
    : null;
  const handleCronRoutes = cronService ? createCronRouteHandler(cronService) : null;
  // FADE-001 告警闸（job 级独立 timer·与 executor 平行）——随 cron 服务启停。
  // 通道=SMTP 主形（TRIRMC_ALARM_SMTP_*）+HTTP 辅形（TRIRMC_ALARM_HTTP_URL·8712 NOTIFY 端点实位施工窗活体勘）；
  // 零通道配置=disabled（本地开发零告警噪声）。
  const cronAlarm = cronService
    ? createCronAlarmFromEnv({
        enabled: env.alarmEnabled,
        smtp:
          env.alarmSmtpHost && env.alarmSmtpFrom && env.alarmSmtpTo
            ? {
                host: env.alarmSmtpHost,
                port: env.alarmSmtpPort ?? 465,
                user: env.alarmSmtpUser,
                pass: env.alarmSmtpPass,
                from: env.alarmSmtpFrom,
                to: env.alarmSmtpTo,
              }
            : undefined,
        httpUrl: env.alarmHttpUrl,
        httpToken: env.alarmHttpToken,
      })
    : null;

  /** 最近一次注册表快照（ListAgents 采集结果） */
  let registrySnapshot: AgentSession[] = [];

  async function handleChat(req: { body: string }): Promise<object> {
    let parsed: { model?: string; messages?: Message[] };
    try {
      parsed = JSON.parse(req.body);
    } catch {
      return { error: 'invalid_json' };
    }

    const { model, messages } = parsed;
    if (!model || !messages || !Array.isArray(messages)) {
      return { error: 'missing model or messages' };
    }

    try {
      const response = await modelClient.chat(model, messages);
      return { ok: true, ...response };
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      if (msg.startsWith('Unknown model')) {
        return { error: 'unknown_model', message: msg, available: modelClient.listModels() };
      }
      return { error: 'model_error', message: msg };
    }
  }

  return {
    async start(): Promise<void> {
      server = createServer(async (req, res) => {
        if (req.url === '/healthz') {
          // cron 块对齐 TriLC app.ts healthz：{enabled, jobCount, degraded, consecutiveFailures}
          // （enabled = service running；字段名与 TriLC healthz 一致）
          const cronStatus = cronService ? await cronService.getStatus() : null;
          // B8② 形移植（TriMLC dca3447·RHY-T1①）: seats 九字段段——拉 keeper /seats（口文件=
          // storePath 邻面 b8-dispatch-port.txt·1.5s fail-soft 零阻主面·keeper 不可达=null 如实）
          let seatsHealth: { seats: unknown; degraded: boolean } | null = null;
          try {
            const portFile = path.join(path.dirname(resolveStorePath()), 'b8-dispatch-port.txt');
            const kp = Number(readFileSync(portFile, 'utf-8').trim());
            if (Number.isFinite(kp) && kp > 0) {
              const ac = new AbortController();
              const t = setTimeout(() => ac.abort(), 1500);
              const r = await fetch(`http://127.0.0.1:${kp}/seats`, { signal: ac.signal });
              clearTimeout(t);
              if (r.ok) {
                const doc = await r.json() as { seats?: unknown; degraded?: boolean };
                seatsHealth = { seats: doc.seats ?? null, degraded: Boolean(doc.degraded) };
              }
            }
          } catch { seatsHealth = null; }
          res.writeHead(200, { 'content-type': 'application/json' });
          res.end(
            JSON.stringify({
              ok: true,
              service: 'trirmc',
              // LG-032 案 a：MC 服务面台账自检（sqlite 打开成功=ok）
              mcLedger: mcStore ? 'ok' : 'unavailable',
              // FADE-001 F5（观测投影形 c2）: store/log 真值面直读——运维定位
              // 从「猜 env 键」变「healthz 读真值」。纯增量零行为变化。
              storePath: resolveStorePath(),
              // B8② 形移植（RHY-T1①）: seats 九字段段+degraded 汇总（writer_count>1=degraded·keeper 不可达=null 如实）
              seats: seatsHealth?.seats ?? null,
              seats_degraded: seatsHealth?.degraded ?? false,
              logPath: cronLogDir,
              cron: cronStatus
                ? {
                    enabled: cronStatus.running,
                    jobCount: cronStatus.jobCount,
                    degraded: cronStatus.degraded,
                    consecutiveFailures: cronStatus.consecutiveFailures,
                  }
                : {
                    enabled: false,
                    jobCount: 0,
                    degraded: false,
                    consecutiveFailures: 0,
                  },
            }),
          );
          return;
        }

        // ── 内部面鉴权（P0 加固 2026-08-25：8710 公网可达，/internal/* 原零鉴权
        // 且 cron job 可执行任意 bash = 未认证 RCE 面）。
        // fail-closed 化（2026-12-14 件③·CTO 裁承·残债 B1-1 同判清零）：门恒启用——
        // TRIRMC_INTERNAL_TOKEN 未配置时 /internal/* 一律 401，token 供给为部署前置件。 ──
        const internalToken = process.env.TRIRMC_INTERNAL_TOKEN ?? '';
        if ((req.url ?? '').startsWith('/internal/')) {
          const h = req.headers;
          const supplied = Array.isArray(h['x-internal-token'])
            ? h['x-internal-token'][0]
            : (typeof h.authorization === 'string' && h.authorization.startsWith('Bearer ')
                ? h.authorization.slice(7)
                : h['x-internal-token']);
          if (!supplied || supplied !== internalToken) {
            res.writeHead(401, { 'content-type': 'application/json' });
            res.end(JSON.stringify({ error: 'unauthorized: missing or invalid X-Internal-Token' }));
            return;
          }
        }

        // ── GET /internal/v1/agents ──
        // M1 Phase-2: 会话注册表（claude agents --json 采集 + employeeId 映射）
        if (req.url === '/internal/v1/agents' && req.method === 'GET') {
          const sessions = await listAgents(bridgeOptions);
          registrySnapshot = buildRegistry(sessions);
          res.writeHead(200, { 'content-type': 'application/json' });
          res.end(
            JSON.stringify({
              ok: true,
              count: registrySnapshot.length,
              fetchedAt: new Date().toISOString(),
              agents: registrySnapshot,
            }),
          );
          return;
        }

        // ── POST /internal/v1/agents/{id}/message ──
        // M1 Phase-2: SendMessage 桥 → 状态机 queued→running→completed/failed
        const agentMessageMatch = /^\/internal\/v1\/agents\/([^/]+)\/message$/.exec(req.url ?? '');
        if (agentMessageMatch && req.method === 'POST') {
          const chunks: Buffer[] = [];
          for await (const chunk of req) {
            chunks.push(chunk);
          }
          const raw = Buffer.concat(chunks).toString('utf-8');
          let body: { message?: string };
          try {
            body = JSON.parse(raw);
          } catch {
            res.writeHead(400, { 'content-type': 'application/json' });
            res.end(JSON.stringify({ ok: false, error: 'invalid_json' }));
            return;
          }
          if (!body.message || typeof body.message !== 'string' || body.message.trim().length === 0) {
            res.writeHead(400, { 'content-type': 'application/json' });
            res.end(JSON.stringify({ ok: false, error: 'bad_request', message: 'message is required' }));
            return;
          }

          // 寻址：sessionId 精确 → agentId 精确 → name 匹配（如未命中，拉一次实时注册表兜底）
          const lookupKey = agentMessageMatch[1];
          let session = registrySnapshot.find(
            (s) => s.sessionId === lookupKey || s.agentId === lookupKey || s.name === lookupKey,
          );
          if (!session) {
            registrySnapshot = buildRegistry(await listAgents(bridgeOptions));
            session = registrySnapshot.find(
              (s) => s.sessionId === lookupKey || s.agentId === lookupKey || s.name === lookupKey,
            );
          }
          if (!session) {
            res.writeHead(404, { 'content-type': 'application/json' });
            res.end(JSON.stringify({ ok: false, error: 'agent_not_found', key: lookupKey }));
            return;
          }

          // 状态机：queued → running
          const task = taskController.createTask(body.message, 'normal');
          taskController.updateTaskStatus(task.taskId, 'running');

          // P1·LG-087 段B：per-message timeout 覆盖形（读件回签型投递方自带 timeoutMs·普通收令缺省维持 120s）
          // 夹紧 30s-600s 防滥用；读件回签型建议 420_000（300-600 段中值·定值候补投耗时样本勘正）
          const rawTimeout = (body as { timeoutMs?: unknown }).timeoutMs;
          const perCallTimeout =
            typeof rawTimeout === "number" && Number.isFinite(rawTimeout)
              ? Math.min(Math.max(rawTimeout, 30_000), 600_000)
              : bridgeOptions.messageTimeoutMs;
          // v1.2（CTO ae9b5d15d·STE b 红修）：sessionId 三阶解析——registry 席名非 UUID 时下探
          // 席位注册件；两阶皆无 UUID=502 明报（不盲传席名致 bridge_failed 静默）。
          const _rid = resolveSessionId(session.agentId || session.name, registrySnapshot as Array<{ agentId: string; sessionId: string }>, bridgeOptions);
          if (!_rid.uuid) {
            res.writeHead(502, { 'content-type': 'application/json' });
            res.end(JSON.stringify({ ok: false, error: 'bridge_failed',
              detail: `sessionId 不可解析（registry/席位件皆无 UUID·stage=${_rid.stage}）——v1.2 三阶解析拒盲传` }));
            return;
          }
          const bridge = await sendMessage(_rid.sessionId, body.message, {
            ...bridgeOptions,
            cwd: sessionCwdForSend(_rid.sessionId, session.agentId || session.name, bridgeOptions) ?? bridgeOptions.cwd,   // v1.3+dsh-cwd 回源 N3 2026-12-14（session projection identity.cwd 为准·投影无则席位 workspace 回退）
            messageTimeoutMs: perCallTimeout,
          });
          if (bridge.ok) {
            const done = taskController.completeTask(task.taskId, bridge.reply ?? '');
            res.writeHead(200, { 'content-type': 'application/json' });
            res.end(
              JSON.stringify({
                ok: true,
                agent: { agentId: session.agentId, name: session.name, sessionId: session.sessionId },
                task: done,
                reply: bridge.reply,
              }),
            );
          } else {
            const failed = taskController.failTask(task.taskId, bridge.error ?? 'bridge_failed');
            res.writeHead(502, { 'content-type': 'application/json' });
            res.end(
              JSON.stringify({
                ok: false,
                error: 'bridge_failed',
                timedOut: bridge.timedOut ?? false,
                task: failed,
              }),
            );
          }
          return;
        }

        // ── POST /internal/v1/agents ──
        // M1 Phase-2: spawn 新会话（body: { name, task }）
        if (req.url === '/internal/v1/agents' && req.method === 'POST') {
          const chunks: Buffer[] = [];
          for await (const chunk of req) {
            chunks.push(chunk);
          }
          const raw = Buffer.concat(chunks).toString('utf-8');
          let body: { name?: string; task?: string; cwd?: string };
          try {
            body = JSON.parse(raw);
          } catch {
            res.writeHead(400, { 'content-type': 'application/json' });
            res.end(JSON.stringify({ ok: false, error: 'invalid_json' }));
            return;
          }
          if (!body.name || typeof body.name !== 'string' || !body.task || typeof body.task !== 'string') {
            res.writeHead(400, { 'content-type': 'application/json' });
            res.end(JSON.stringify({ ok: false, error: 'bad_request', message: 'name and task are required' }));
            return;
          }
          const spawned = await spawnSession(body.name, body.task, bridgeOptions);
          // v1.2 三写点之二（daemon 兜底写）：spawn 成功→写 <seat>.json（缺即写·覆盖形）
          if (spawned.ok && spawned.agentId && spawned.sessionId) {
            try { writeSeatRegistration(spawned.agentId, spawned.sessionId, String(body.cwd ?? ''), bridgeOptions); } catch { /* 注册面零阻断 */ }
          }
          if (!spawned.ok || !spawned.agentId) {
            res.writeHead(502, { 'content-type': 'application/json' });
            res.end(JSON.stringify({ ok: false, error: 'spawn_failed', message: spawned.error }));
            return;
          }
          registrySnapshot = buildRegistry(await listAgents(bridgeOptions));
          res.writeHead(200, { 'content-type': 'application/json' });
          res.end(JSON.stringify({ ok: true, agentId: spawned.agentId, name: spawned.name }));
          return;
        }

        if (req.url === '/hello' && req.method === 'GET') {
          try {
            // 模型名三级解析 flash 变体（§四）：applied catalog flash 别名 > 兜底常量
            const response = await modelClient.chat(await resolveFlashModel(), [
              {
                role: 'system',
                content:
                  'You are TriMetaverse AI. Greet the user warmly in 1-2 sentences. Mention you are part of the TriMetaverse ecosystem and ready to serve.',
              },
              { role: 'user', content: 'Say hello!' },
            ]);
            res.writeHead(200, { 'content-type': 'application/json' });
            res.end(
              JSON.stringify({
                ok: true,
                greeting: response.content,
                model: response.model,
                usage: response.usage,
              }),
            );
          } catch (error) {
            const msg = error instanceof Error ? error.message : String(error);
            if (msg.startsWith('Unknown model')) {
              res.writeHead(400, { 'content-type': 'application/json' });
              res.end(
                JSON.stringify({
                  error: 'unknown_model',
                  message: msg,
                  available: modelClient.listModels(),
                }),
              );
              return;
            }
            res.writeHead(500, { 'content-type': 'application/json' });
            res.end(JSON.stringify({ error: 'model_error', message: msg }));
          }
          return;
        }

        // ── POST /internal/v1/tasks/mirror ──
        // S7: Receive task state snapshots from TriLC nodes.
        // CPO Q6c + CTO §7.2 S7.
        if (req.url === '/internal/v1/tasks/mirror' && req.method === 'POST') {
          const chunks: Buffer[] = [];
          for await (const chunk of req) {
            chunks.push(chunk);
          }
          const raw = Buffer.concat(chunks).toString('utf-8');

          // ① 校验 body
          let body: { nodeId?: string; tasks?: unknown[] };
          try {
            body = JSON.parse(raw);
          } catch {
            res.writeHead(400, { 'content-type': 'application/json' });
            res.end(JSON.stringify({ ok: false, error: 'invalid_json', message: 'Request body must be valid JSON' }));
            return;
          }

          if (!body.nodeId || typeof body.nodeId !== 'string') {
            res.writeHead(400, { 'content-type': 'application/json' });
            res.end(JSON.stringify({ ok: false, error: 'bad_request', message: 'nodeId is required' }));
            return;
          }

          if (!Array.isArray(body.tasks) || body.tasks.length === 0) {
            res.writeHead(400, { 'content-type': 'application/json' });
            res.end(JSON.stringify({ ok: false, error: 'bad_request', message: 'tasks must be a non-empty array' }));
            return;
          }

          // ② 校验每个 task
          for (let i = 0; i < body.tasks.length; i++) {
            const t = body.tasks[i] as Record<string, unknown>;
            if (!t.taskId || typeof t.taskId !== 'string') {
              res.writeHead(400, { 'content-type': 'application/json' });
              res.end(JSON.stringify({
                ok: false,
                error: 'bad_request',
                message: `tasks[${i}]: taskId is required`,
              }));
              return;
            }
          }

          // ③ mirror
          const mirrored = mirrorStore.mirror(
            body.nodeId,
            body.tasks as Array<{
              taskId: string;
              title: string;
              status: MirrorTaskStatus;
              summary: string;
              updatedAt: string;
            }>,
          );

          res.writeHead(200, { 'content-type': 'application/json' });
          res.end(JSON.stringify({ ok: true, mirrored }));
          return;
        }

        // tj-1（v1 反查面·定形 §四）：GET /internal/v1/tasks/:id（X-Internal-Token 经鉴权块）
        {
          const _tjMatch = /^\/internal\/v1\/tasks\/([^/?]+)$/.exec(req.url ?? '');
          if (_tjMatch && req.method === 'GET') {
            if (!taskJournalEnabled() || !mcStore) {
              res.writeHead(404, { 'content-type': 'application/json' });
              res.end(JSON.stringify({ status: 'fail', code: 'journal_disabled' }));
              return;
            }
            let _task: Record<string, unknown> | null = null;
            try { _task = mcStore.getTaskJournal(decodeURIComponent(_tjMatch[1])); } catch { _task = null; }
            if (!_task) {
              res.writeHead(404, { 'content-type': 'application/json' });
              res.end(JSON.stringify({ status: 'fail', code: 'task_not_found' }));
              return;
            }
            res.writeHead(200, { 'content-type': 'application/json' });
            res.end(JSON.stringify({ status: 'ok', task: _task }));
            return;
          }
        }

        // ── GET /internal/v1/tasks ──
        // S7: Query unified task state across all TriLC nodes.
        if (req.url?.startsWith('/internal/v1/tasks') && req.method === 'GET') {
          const urlObj = new URL(req.url, `http://${req.headers.host ?? 'localhost'}`);
          const nodeId = urlObj.searchParams.get('nodeId') ?? undefined;
          const status = urlObj.searchParams.get('status') as MirrorTaskStatus | undefined;
          const limit = parseInt(urlObj.searchParams.get('limit') ?? '50', 10);
          const offset = parseInt(urlObj.searchParams.get('offset') ?? '0', 10);

          const result = mirrorStore.query({ nodeId, status, limit, offset });

          res.writeHead(200, { 'content-type': 'application/json' });
          res.end(JSON.stringify(result));
          return;
        }

        // ── 2.1/2.2: POST /internal/v1/tasks/result ──
        // TriLC callback: task completed or failed, update TaskController.
        if (req.url === '/internal/v1/tasks/result' && req.method === 'POST') {
          const chunks: Buffer[] = [];
          for await (const chunk of req) chunks.push(chunk);
          let body: { taskId?: string; sessionId?: string; status?: string; result?: string; error?: string };
          try {
            body = JSON.parse(Buffer.concat(chunks).toString('utf-8'));
          } catch {
            res.writeHead(400, { 'content-type': 'application/json' });
            res.end(JSON.stringify({ ok: false, error: 'invalid_json' }));
            return;
          }

          // Match by taskId (from dispatch) or sessionId (TriLC internal)
          const lookupId = body.taskId ?? body.sessionId;
          if (!lookupId) {
            res.writeHead(400, { 'content-type': 'application/json' });
            res.end(JSON.stringify({ ok: false, error: 'taskId or sessionId required' }));
            return;
          }

          // LG-032 案 a 容错加固：completeTask/failTask 对未知 taskId 会 throw——
          // 回调面必须恒返 JSON（TriRLC 回调消费端），异常不炸 socket。
          try {
            if (body.status === 'success') {
              taskController.completeTask(lookupId, body.result ?? '');
              console.log(`[trimc:task] result received: task=${lookupId} status=success`);
            } else {
              taskController.failTask(lookupId, body.error ?? 'task_error');
              console.log(`[trimc:task] result received: task=${lookupId} status=failed error=${body.error ?? 'unknown'}`);
            }
          } catch (err) {
            // 未知任务（TriLC 本地会话回调等）落台账记录即可，不作为服务面错误
            console.warn(`[trimc:task] result for unknown task ${lookupId}: ${(err as Error).message}`);
          }

          // LG-032 案 a 件②：回传台账落 sqlite（回调面切换后 TriRMC 侧对账源）。
          try {
            mcStore?.recordTaskResult(body);
            // tj-1：task_journal 旁挂写（开关 on·六必缺=warn 不落·零阻断）
            if (mcStore && taskJournalEnabled()) {
              const okJ = mcStore.recordTaskJournal({
                taskId: body.taskId,
                daemonTaskId: (body as Record<string, unknown>).daemonTaskId as string | undefined,
                project: (body as Record<string, unknown>).project as string | undefined,
                prdBranch: (body as Record<string, unknown>).prdBranch as string | undefined,
                stage: (body as Record<string, unknown>).stage as number | undefined,
                dispatchedAt: (body as Record<string, unknown>).dispatchedAt as string | undefined,
                targetExecutor: (body as Record<string, unknown>).targetExecutor as string | undefined,
                status: body.status === 'success' ? 'done' : (body.status ?? 'dispatched'),
                output: body.result, error: body.error,
                osRunId: (body as Record<string, unknown>).osRunId as string | undefined,
              });
              if (!okJ) console.warn('[trimc:tj] task_journal 六必缺（拒写·零阻断）');
            }
          } catch (err) {
            console.error(`[trirmc:mc] task-result ledger write failed: ${(err as Error).message}`);
          }

          res.writeHead(200, { 'content-type': 'application/json' });
          res.end(JSON.stringify({ ok: true, taskId: lookupId }));
          return;
        }

        if (req.url === '/internal/v1/tasks' && req.method === 'POST') {
          res.writeHead(202, { 'content-type': 'application/json' });
          res.end(JSON.stringify(taskController.acceptPlaceholder()));
          return;
        }

        if (req.url === '/internal/v1/chat' && req.method === 'POST') {
          const chunks: Buffer[] = [];
          for await (const chunk of req) {
            chunks.push(chunk);
          }
          const body = Buffer.concat(chunks).toString('utf-8');
          const result = await handleChat({ body });
          const statusCode = 'error' in result ? (result.error === 'invalid_json' ? 400 : 422) : 200;
          res.writeHead(statusCode, { 'content-type': 'application/json' });
          res.end(JSON.stringify(result));
          return;
        }

        if (req.url?.startsWith('/internal/v1/agent') && req.method === 'POST') {
          const chunks: Buffer[] = [];
          for await (const chunk of req) {
            chunks.push(chunk);
          }
          const raw = Buffer.concat(chunks).toString('utf-8');
          let parsed: {
            model?: string;
            systemPrompt?: string;
            messages?: Message[];
            maxTurns?: number;
            contract?: AgentContract;
            tier?: AgentTier;
            cwd?: string;
          };
          try {
            parsed = JSON.parse(raw);
          } catch {
            res.writeHead(400, { 'content-type': 'application/json' });
            res.end(JSON.stringify({ error: 'invalid_json' }));
            return;
          }

          // ── Pipeline Assembly (when contract is present) ──
          let loopOptions: Parameters<typeof agentLoop>[0];
          const hasContract = !!parsed.contract;

          if (hasContract) {
            try {
              const assembly = await assemblePipelineOptions({
                contract: parsed.contract!,
                tier: parsed.tier ?? 'main',
                cwd: parsed.cwd ?? env.cwd,
                maxTurns: parsed.maxTurns ?? 25,
                model: parsed.model,
                memdirPath: env.memdirPath,
                systemPromptOverride: parsed.systemPrompt,
              }, { resolveDefaultModel });
              loopOptions = {
                ...assembly.options,
                messages: parsed.messages ?? [],
              };
            } catch (err) {
              const msg = err instanceof Error ? err.message : String(err);
              res.writeHead(500, { 'content-type': 'application/json' });
              res.end(JSON.stringify({ error: 'pipeline_assembly_error', message: msg }));
              return;
            }
          } else {
            // ── Legacy raw mode (backward compatible) ──
            loopOptions = {
              model: parsed.model ?? (await resolveDefaultModel()),
              systemPrompt: parsed.systemPrompt ?? '',
              messages: parsed.messages ?? [],
              maxTurns: parsed.maxTurns ?? 25,
            };
          }

          // ── SSE vs JSON mode detection ──
          const urlObj = new URL(req.url, `http://${req.headers.host ?? 'localhost'}`);
          const wantsSSE =
            urlObj.searchParams.get('stream') === 'true' ||
            req.headers.accept?.includes('text/event-stream');

          if (wantsSSE) {
            // ── SSE streaming mode ──
            res.writeHead(200, {
              'content-type': 'text/event-stream',
              'cache-control': 'no-cache',
              'connection': 'keep-alive',
              'x-accel-buffering': 'no',
            });

            const writeSSE = (eventType: string, data: object) => {
              res.write(`event: ${eventType}\ndata: ${JSON.stringify(data)}\n\n`);
            };

            try {
              for await (const event of agentLoop(loopOptions)) {
                writeSSE(event.type, event);
              }
              res.write('data: [DONE]\n\n');
              res.end();
            } catch (err) {
              const msg = err instanceof Error ? err.message : String(err);
              writeSSE('error', { type: 'error', message: msg });
              res.write('data: [DONE]\n\n');
              res.end();
            }
            return;
          }

          // ── JSON mode ──
          const events: AgentEvent[] = [];
          try {
            for await (const event of agentLoop(loopOptions)) {
              events.push(event);
            }
            res.writeHead(200, { 'content-type': 'application/json' });
            res.end(JSON.stringify({ ok: true, turns: events.filter((e) => e.type === 'loop_end').length > 0 ? 'completed' : 'no_turns', events }));
          } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            res.writeHead(500, { 'content-type': 'application/json' });
            res.end(JSON.stringify({ error: 'agent_error', message: msg, events }));
          }
          return;
        }

        // ── POST /internal/v1/heartbeat ──
        // Enhanced heartbeat from TriLC nodes. CTO-008-M §3.5.
        if (req.url === '/internal/v1/heartbeat' && req.method === 'POST') {
          const chunks: Buffer[] = [];
          for await (const chunk of req) {
            chunks.push(chunk);
          }
          const raw = Buffer.concat(chunks).toString('utf-8');
          let hb: {
            nodeId?: string;
            state?: string;
            queueSize?: number;
            uptimeSeconds?: number;
            agentCoreVersion?: string;
          };
          try {
            hb = JSON.parse(raw);
          } catch {
            res.writeHead(400, { 'content-type': 'application/json' });
            res.end(JSON.stringify({ error: 'invalid_json' }));
            return;
          }
          // 心跳登记（heartbeat-dualrun-contract v1.0 §3.3）：
          // 合法心跳 → 节点心跳表登记（2 次回归 known 由 recordNodeHeartbeat 处理）
          if (hb.nodeId) {
            mirrorStore.recordNodeHeartbeat(hb.nodeId, hb.state ?? 'unknown-state');
          }
          // LG-032 案 a 件②：心跳台账落 sqlite（验证门读数源）。
          try {
            mcStore?.recordHeartbeat({
              nodeId: hb.nodeId ?? 'unknown',
              state: hb.state,
              queueSize: hb.queueSize,
              uptimeSeconds: hb.uptimeSeconds,
              agentCoreVersion: hb.agentCoreVersion,
            });
          } catch (err) {
            console.error(`[trirmc:mc] heartbeat ledger write failed: ${(err as Error).message}`);
          }
          res.writeHead(200, { 'content-type': 'application/json' });
          res.end(
            JSON.stringify({
              ok: true,
              serverTime: Date.now(),
              nodeId: hb.nodeId ?? 'unknown',
              // v1 载荷（pull-on-heartbeat 案 a-1 选型）：暂无下派待办，恒空数组；
              // pendingCommands 为方案表字段名，commands 为历史兼容别名（同值）。
              pendingCommands: [] as string[],
              commands: [] as string[],
            }),
          );
          return;
        }

        // ── GET /internal/v1/events/seq-report（LG-032 案 a 验证门读数：replay seq 连续性）──
        if (req.url?.startsWith('/internal/v1/events/seq-report') && req.method === 'GET') {
          const urlObj = new URL(req.url, `http://${req.headers.host ?? 'localhost'}`);
          const nodeId = urlObj.searchParams.get('nodeId');
          if (!nodeId || !mcStore) {
            res.writeHead(!mcStore ? 503 : 400, { 'content-type': 'application/json' });
            res.end(JSON.stringify(!mcStore ? { ok: false, error: 'mc_ledger_unavailable' } : { ok: false, error: 'nodeId_required' }));
            return;
          }
          res.writeHead(200, { 'content-type': 'application/json' });
          res.end(JSON.stringify({ ok: true, report: mcStore.seqGapReport(nodeId) }));
          return;
        }

        // ── /internal/v1/cron/* ──
        // cron 路由（r1-2）：add/list/update/remove/run/log/status，委托 src/cron/routes.ts
        if (
          handleCronRoutes &&
          req.url?.startsWith('/internal/v1/cron') &&
          (await handleCronRoutes(req, res))
        ) {
          return;
        }

        // ── GET /internal/v1/config/sync/status ──
        // i4-2 §三.3：五维同步接收侧状态（只读）。数据源 = TRIRMC_CONFIG_DIR/
        // init-sync/ 磁盘真源 + fleet 工作树 HEAD（git 只读）；pending = fleet
        // bundle 与 applied 版本差（同步未达呈现代理）——协同确认 §七 的
        // 服务器侧事实源。消费面读取时解析（D3），无跨进程 IPC。
        if (req.url === '/internal/v1/config/sync/status' && req.method === 'GET') {
          try {
            const payload = await readConfigSyncStatus();
            res.writeHead(200, { 'content-type': 'application/json' });
            res.end(JSON.stringify(payload));
          } catch (err) {
            res.writeHead(500, { 'content-type': 'application/json' });
            res.end(JSON.stringify({ ok: false, error: 'config_sync_status_unavailable', message: (err as Error).message }));
          }
          return;
        }

        // ── LG-058 P1：config 卡面五路由（形态对标 TriRLC；§4.3 层级合并投影）──
        // CLI 经此触发 daemon 进程内执行（「即时生效」=刷新+env apply 落运行态）。
        if (req.url === '/internal/v1/config/pull' && req.method === 'POST') {
          try {
            const result = await refreshNow();
            res.writeHead(200, { 'content-type': 'application/json' });
            res.end(JSON.stringify(result));
          } catch (err) {
            res.writeHead(500, { 'content-type': 'application/json' });
            res.end(JSON.stringify({ error: 'config_pull_failed', message: (err as Error).message }));
          }
          return;
        }
        if (req.url === '/internal/v1/config/show' && req.method === 'GET') {
          // cache 梯核心字段四域面同构（A5 四面对表）+ 服务域面 §4.3 全梯
          // 归因扩展字段 ladder（env 逃生门/卡面/bundle/常量合并视图）。
          const show = describeConfig();
          const ladder = await resolveDefaultModelDetailed();
          res.writeHead(200, { 'content-type': 'application/json' });
          res.end(JSON.stringify({ object: 'config.show', ...show, ladder }));
          return;
        }
        if (req.url === '/internal/v1/config/verify' && req.method === 'POST') {
          try {
            const report = await verifyPull();
            res.writeHead(200, { 'content-type': 'application/json' });
            res.end(JSON.stringify({ object: 'config.verify', ...report }));
          } catch (err) {
            res.writeHead(500, { 'content-type': 'application/json' });
            res.end(JSON.stringify({ error: 'config_verify_failed', message: (err as Error).message }));
          }
          return;
        }
        if (req.url === '/internal/v1/config/cache' && req.method === 'GET') {
          res.writeHead(200, { 'content-type': 'application/json' });
          res.end(JSON.stringify({ object: 'config.cache', ...describeConfig() }));
          return;
        }
        if (req.url === '/internal/v1/config/cache' && req.method === 'DELETE') {
          const result = clearKeyCache();
          console.log(`[trirmc:keys] config cache cleared via internal API (hadCache=${result.hadCache}, removed=${result.removedFiles.length})`);
          res.writeHead(200, { 'content-type': 'application/json' });
          res.end(JSON.stringify({ object: 'config.cache-cleared', ...result }));
          return;
        }

        // ── POST /internal/v1/events/replay ──
        // Offline event replay from TriLC nodes. CTO-008-M §3.3.2.
        // M.5: Conflict arbitration integrated — arbitrate() detects double-assignment etc.
        if (req.url === '/internal/v1/events/replay' && req.method === 'POST') {
          const chunks: Buffer[] = [];
          for await (const chunk of req) {
            chunks.push(chunk);
          }
          const raw = Buffer.concat(chunks).toString('utf-8');
          let body: { nodeId?: string; connectionId?: string; events?: Array<{ eventId?: string; type?: string; timestamp?: number; seqNo?: number; payload?: unknown }> };
          try {
            body = JSON.parse(raw);
          } catch {
            res.writeHead(400, { 'content-type': 'application/json' });
            res.end(JSON.stringify({ error: 'invalid_json' }));
            return;
          }
          if (!body.nodeId || !Array.isArray(body.events)) {
            res.writeHead(400, { 'content-type': 'application/json' });
            res.end(JSON.stringify({ error: 'missing_nodeId_or_events' }));
            return;
          }
          // LG-026 P4 a-harden（BOD 裁示 2026-09-08）：eventId 存在性前置校验——
          // 防「accepted 假成功+台账静默缺行」（undefined eventId 绑定失败被
          // try/catch 吞成 warning 的假成功形态，P4 a 项实勘）。
          const invalidEvents = (body.events as Array<{ eventId?: unknown }>).filter((e) => !e || typeof e.eventId !== 'string' || !e.eventId);
          if (invalidEvents.length > 0) {
            res.writeHead(400, { 'content-type': 'application/json' });
            res.end(JSON.stringify({ error: 'invalid_event_payload', detail: `${invalidEvents.length} event(s) missing eventId` }));
            return;
          }
          const result = arbitrate(body.nodeId, body.events as Array<{ eventId: string; type: string; timestamp: number; seqNo: number; payload: unknown }>);
          // LG-032 案 a 件②：仲裁存储落 sqlite（eventId 幂等+seq 连续性读数源）。
          try {
            mcStore?.recordReplayBatch(body.nodeId, body.connectionId ?? '', body.events as never, result.conflicts);
          } catch (err) {
            console.error(`[trirmc:mc] replay ledger write failed: ${(err as Error).message}`);
          }
          res.writeHead(200, { 'content-type': 'application/json' });
          res.end(
            JSON.stringify({
              ok: true,
              accepted: result.accepted,
              conflicts: result.conflicts,
              lastSeqNo: result.lastSeqNo,
            }),
          );
          return;
        }

        if (req.url === '/hello-pro' && req.method === 'GET') {
          try {
            // 模型名三级解析 default 变体（§四）：env > applied > 兜底常量
            const response = await modelClient.chat(await resolveDefaultModel(), [
              {
                role: 'system',
                content:
                  'You are TriMetaverse AI Pro. Think step by step, then give a short answer in 1-2 sentences.',
              },
              { role: 'user', content: 'Explain TriMetaverse in one sentence.' },
            ]);
            res.writeHead(200, { 'content-type': 'application/json' });
            res.end(
              JSON.stringify({
                ok: true,
                model: response.model,
                content: response.content,
                reasoning: response.reasoning_content,
                usage: response.usage,
              }),
            );
          } catch (error) {
            const msg = error instanceof Error ? error.message : String(error);
            res.writeHead(500, { 'content-type': 'application/json' });
            res.end(JSON.stringify({ error: 'model_error', message: msg }));
          }
          return;
        }

        res.writeHead(404, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: 'not_found' }));
      });

      await new Promise<void>((resolve, reject) => {
        server!.on('error', reject);
        // P0 加固配套（B2 教训）：默认仅绑定 loopback；显式 TRIRMC_HOST 可覆盖
        const bindHost = process.env.TRIRMC_HOST ?? '127.0.0.1';
        server!.listen(env.port, bindHost, () => resolve());
      });

      // Read the actual port (in case port 0 was used for OS-assigned port)
      const addr = server!.address();
      if (addr && typeof addr === 'object') {
        env.port = addr.port;
      }

      console.log(`[trirmc] listening on :${env.port}`);

      // ── LG-058 P1：TriModel 卡面 tier1 拉取接线（§4.3 梯；boot 非阻塞失败不拦启动）──
      // 形态对标 TriRLC app.ts start() Step 2b。TRIRMC_TRIMODEL_API_URL 未设=
      // tier1 关闭（env/bundle/常量梯照常——部署面未配端点不损既有行为）。
      try {
        onKeyCacheUpdated((cache) => {
          applyKeyCacheToEnvironment(cache);
          modelClient = createModelClient();
        });
        const trimodelApiUrl = process.env.TRIRMC_TRIMODEL_API_URL;
        if (trimodelApiUrl) {
          await initKeyCache(trimodelApiUrl, defaultConfigDir(), process.env.TRIMODEL_API_TOKEN);
          const initialKeyCache = getKeyCache();
          if (initialKeyCache) {
            applyKeyCacheToEnvironment(initialKeyCache);
            modelClient = createModelClient();
          }
        } else {
          console.warn('[trirmc:keys] TRIRMC_TRIMODEL_API_URL 未设——卡面 tier1 关闭（env/bundle 梯照常）');
        }
      } catch (err) {
        console.warn('[trirmc:keys] key cache init failed (continue boot):', (err as Error).message);
      }

      // Cron scheduler：server listen 后装配（stale-run 恢复 + 调度循环）
      await cronService?.start();

      // FADE-001 告警闸：随 cron 服务启动（独立 60s tick·读 job-store 判定）
      cronAlarm?.start();

      // FADE-001 F5: store/log 真值面启动日志一行（与 healthz 投影同源）
      console.log(`[trirmc:cron] store=${resolveStorePath()} logs=${cronLogDir}`);

      // 心跳超时扫描：10s 周期（与 heartbeatIntervalMs 对齐）
      heartbeatScanTimer = setInterval(() => {
        mirrorStore.scanStaleNodes();
      }, 10_000);
      heartbeatScanTimer.unref?.();
      // DEM-028：下沉消费 boot 拉+周期（SinkConsumer 内部零 throw·不阻塞本序）
      osSink?.start();
    },
    get port(): number {
      return env.port;
    },
    async stop(): Promise<void> {
      osSink?.stop();
      stopKeyCache();
      cronAlarm?.stop();
      cronService?.stop();
      if (heartbeatScanTimer) {
        clearInterval(heartbeatScanTimer);
        heartbeatScanTimer = null;
      }
      if (server) {
        await new Promise<void>((resolve, reject) => {
          server!.close((err) => (err ? reject(err) : resolve()));
        });
        server = null;
      }
      mcStore?.close();
    },
  };
}