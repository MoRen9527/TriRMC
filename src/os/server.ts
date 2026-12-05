// ── OS 服务骨架（DEM-028·单机双进程 OS 侧·端口 8714）──
// 裁定承录（ac7a51890）：OS 端口=8714 核准（矩阵顺延 8710 RMC/8711 RLC/8712 MMC/
// 8713 MLC/8714 OS）；三端点核准：①执行端注册（daemon→OS·含能力声明）②任务派发
// （OS→daemon·派发载体沿用 internal/v1 族形·本 OS 的服务端只提供下发调用面）
// ③下沉快照 GET /v1/config/snapshot（Q3 拉形）。
// 硬约束：新写不迁移/影子运行（不触 8710 在役）/端口矩阵锁死（8714·env 可覆）/
// 下沉三件套 fail-closed/D-46 值面零回显。
//
// 端点形（本骨架 v1·以裁面为准）：
//   GET  /healthz               → {ok, service:'tri-company-os', legacy_service:'trirmc-os', version, uptime_s}
//   POST /v1/executors/register → body{executor_id, capabilities[]} → {ok:true}（注册表内存面）
//   GET  /v1/executors          → {ok, executors:[...]}（注册快照·审计面）
//   GET  /v1/config/snapshot    → ConfigSnapshot（三值+配置体·payload 单一真源）
//   POST /v1/config/publish     → body{config} → 版本 +1 重生快照（OS 改配置面·admin token 门）
//   POST /v1/notify             → {ok}（仅「立即拉」通知面·零配置体·Q3 裁）
// 任务派发面（OS→daemon）走 DaemonDispatchExecutor（trilc-executor.ts）——OS 作为
// 调用方出去，不入本 server 端点。
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import { buildSnapshot, type ConfigSnapshot, type SinkManifest } from './config-snapshot.js';
import { AuditJournal } from './audit-journal.js';

export const OS_DEFAULT_PORT = 8714;

/** 审计 journal 生产路径解析（CTO 补笔令 2026-12-04）：env 可覆·缺省落 cwd data/os/audit.jsonl。 */
export function resolveOsAuditPath(env: Record<string, string | undefined> = process.env): string {
  // env 前缀双读（CTO 裁 2026-12-05·TCOS 优先·旧名 TRIRMC_OS_* 兜底=部署面零改）
  const rawAudit = env.TCOS_AUDIT_PATH ?? env.TRIRMC_OS_AUDIT_PATH;
  const fromEnv = typeof rawAudit === 'string' ? rawAudit.trim() : '';
  if (fromEnv) return fromEnv;
  return path.resolve('data', 'os', 'audit.jsonl');
}

export interface OsServerOptions {
  host?: string;
  port?: number;
  /** OS 配置体初值（下沉源·运营面注入）。 */
  initialConfig?: Record<string, unknown>;
  /** admin 门 token（publish 面·缺省=开放形零变——生产候配）。 */
  adminToken?: string;
  /** 审计 journal 落盘路径（验收④·缺省=零落盘）。 */
  auditPath?: string;
}

interface ExecutorRegistration {
  executor_id: string;
  capabilities: string[];
  registered_at: string;
}

export function createOsServer(opts: OsServerOptions = {}) {
  const host = opts.host ?? '127.0.0.1';
  const port = opts.port ?? OS_DEFAULT_PORT;
  const startedAt = Date.now();
  const executors = new Map<string, ExecutorRegistration>();
  const audit = opts.auditPath ? new AuditJournal(opts.auditPath) : null;
  let sinkVersion = 1;
  let snapshot: ConfigSnapshot = buildSnapshot(opts.initialConfig ?? {}, sinkVersion);

  const json = (res: ServerResponse, code: number, body: unknown): void => {
    res.writeHead(code, { 'content-type': 'application/json' });
    res.end(JSON.stringify(body));
  };
  const readBody = async (req: IncomingMessage): Promise<string> => {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    return Buffer.concat(chunks).toString('utf-8');
  };
  const adminOk = (req: IncomingMessage): boolean =>
    !opts.adminToken || req.headers['x-os-admin-token'] === opts.adminToken;

  const server = createServer((req, res) => {
    void (async () => {
      try {
        const url = req.url ?? '';

        if (url === '/healthz' && req.method === 'GET') {
          json(res, 200, {
            ok: true, service: 'tri-company-os', legacy_service: 'trirmc-os', port,
            version: snapshot.sink_version,
            uptime_s: Math.floor((Date.now() - startedAt) / 1000),
          });
          return;
        }

        // ① 执行端注册（daemon→OS·能力声明）
        if (url === '/v1/executors/register' && req.method === 'POST') {
          let body: { executor_id?: unknown; capabilities?: unknown };
          try { body = JSON.parse(await readBody(req)) as typeof body; }
          catch { json(res, 400, { ok: false, error: 'invalid_json' }); return; }
          const id = typeof body.executor_id === 'string' ? body.executor_id.trim() : '';
          if (!id || !/^[a-z0-9][a-z0-9._-]*$/.test(id)) {
            json(res, 400, { ok: false, error: 'executor_id 越形（[a-z0-9._-]·首字符字母数字）' });
            return;
          }
          const capabilities = Array.isArray(body.capabilities)
            ? body.capabilities.filter((c): c is string => typeof c === 'string')
            : [];
          executors.set(id, { executor_id: id, capabilities, registered_at: new Date().toISOString() });
          audit?.record({ event: 'executor_registered', executor_id: id, capabilities });
          json(res, 200, { ok: true, executor_id: id, consumers: executors.size });
          return;
        }

        if (url === '/v1/executors' && req.method === 'GET') {
          json(res, 200, { ok: true, executors: [...executors.values()] });
          return;
        }

        // ③ 下沉快照面（daemon 拉·payload 单一真源）
        if (url === '/v1/config/snapshot' && req.method === 'GET') {
          json(res, 200, snapshot);
          return;
        }

        // OS 改配置面（版本 +1·重生快照——admin 门 fail-closed）
        if (url === '/v1/config/publish' && req.method === 'POST') {
          if (!adminOk(req)) { json(res, 401, { ok: false, error: 'unauthorized' }); return; }
          let body: { config?: unknown };
          try { body = JSON.parse(await readBody(req)) as typeof body; }
          catch { json(res, 400, { ok: false, error: 'invalid_json' }); return; }
          if (!body.config || typeof body.config !== 'object' || Array.isArray(body.config)) {
            json(res, 400, { ok: false, error: 'config 须为对象' });
            return;
          }
          sinkVersion += 1;
          snapshot = buildSnapshot(body.config as Record<string, unknown>, sinkVersion);
          audit?.record({ event: 'config_published', sink_version: snapshot.sink_version,
            snapshot_sha256: snapshot.snapshot_sha256, config_hash: snapshot.config_hash });
          json(res, 200, { ok: true, sink_version: snapshot.sink_version, manifest: manifestOf(snapshot) });
          return;
        }

        // ③验收④ 审计读面（机器可读 JSON·非日志文本）
        if (url.startsWith('/v1/audit') && req.method === 'GET') {
          if (!audit) { json(res, 404, { ok: false, error: 'audit_not_enabled' }); return; }
          const q = new URL(url, 'http://x').searchParams;
          const limit = Math.min(Math.max(parseInt(q.get('limit') ?? '100', 10) || 100, 1), 1000);
          json(res, 200, { ok: true, entries: audit.read(limit) });
          return;
        }

        // Q3 裁：push 只做「立即拉」通知（零配置体）
        if (url === '/v1/notify' && req.method === 'POST') {
          json(res, 202, { ok: true, hint: 'pull: GET /v1/config/snapshot' });
          return;
        }

        json(res, 404, { ok: false, error: 'not_found' });
      } catch (e) {
        json(res, 500, { ok: false, error: e instanceof Error ? e.message.slice(0, 160) : 'internal' });
      }
    })();
  });

  return {
    server,
    listen: () => new Promise<void>((resolve) => server.listen(port, host, resolve)),
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
    /** 测试/审计面读数。 */
    state: () => ({ port, sink_version: snapshot.sink_version, snapshot, executors: [...executors.keys()], audit: audit?.read(1000) ?? [] }),
  };
}

function manifestOf(s: ConfigSnapshot): SinkManifest {
  return { sink_version: s.sink_version, snapshot_sha256: s.snapshot_sha256, config_hash: s.config_hash };
}

// main-guard（dist/dev 双态）：argv[1] 与 import.meta.url 同文件即主入口——
// 实弹窗坑勘正（2026-12-04）：原 endsWith('os/server.ts') 只匹配 dev/tsx 形，
// dist/src/os/server.js 直跑静默零监听（实测 ECONNREFUSED 实锚）。
const IS_MAIN = (() => {
  try {
    return process.argv[1] !== undefined
      && pathToFileURL(process.argv[1]).href === import.meta.url;
  } catch { return false; }
})();
if (IS_MAIN) {
  const osPort = Number(process.env.TCOS_PORT ?? process.env.TRIRMC_OS_PORT ?? OS_DEFAULT_PORT);
  const srv = createOsServer({
    port: osPort,
    adminToken: (process.env.TCOS_ADMIN_TOKEN ?? process.env.TRIRMC_OS_ADMIN_TOKEN) || undefined,
    // 验收④生产形（CTO 补笔令）：start:os 起法 /v1/audit 可读——auditPath 注入
    auditPath: resolveOsAuditPath(),
  });
  srv.listen().then(() => {
    console.log(`[tri-company-os] listening on http://127.0.0.1:${osPort}（影子运行·daemon 8710 零触）`);
  });
}
