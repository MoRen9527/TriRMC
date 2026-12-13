// ── Session Bridge (T2·dsh CLI 形改指·BOD 裁119②·FSD 主刀；TM4 executor 改形 claude 形开关增) ──
// TriRMC 编排层 ↔ 会话桥（三 API·TM4 双形开关：execMode 缺省 'dsh'=现役零变·'claude'=TCOS 迁移新形）：
//   spawn（dsh）  → dsh --profile headless "<task>"                   → 会话 boot（headless profile·受限工具集）
//   spawn（claude）→ claude -p "<task>" --session-id <预指派 uuid>     → 会话 boot（预指派即会话 id·实勘四发形 24bc53767）
//   list          → ~/.dsh/sessions 工作区会话族扫描                   → 注册表（claude 形注册表源候后续 TM·TM4 零动）
//   send（dsh）   → dsh --profile headless --session-id <uuid> "<msg>" → 回复文本
//   send（claude）→ claude --resume <sessionId> -p "<msg>"             → 同 id 重入（裸 uuid·registry 前缀形防抖剥回）
//
// PATH 解析序三段（五判据④·禁静默回退 claude）：
//   ①显式 dshBin（SessionBridgeOptions/调用方注入）→ ②env TRIRMC_DSH_BIN →
//   ③实勘位 /srv/fleet/dsh/node_modules/.bin/dsh（T1a 活体探针位）→ ④PATH which dsh——
//   命中记录随 error/读数面；三/四段全落空 = fail-visible 报错（三段探测详情载明）。
//
// 降权链分级（五判据②）：headless profile=受限工具集（评分/值守会话缺省形）——
// danger-full-access 禁用除非逐席正当化+卷面正当化注（r111 governs 承形）；
// runuser 降权链保留（root systemd 面同理）。
//
// 会话状态机全形（五判据③·禁隐式状态）：五态+迁移表显式枚举（DshSessionState/
// SESSION_TRANSITIONS 导出·禁隐式态三件=状态/事件/动作枚举面）。
// 零依赖凭据声明（五判据⑤）：bridge 构造段零 key 需求——dsh profile 凭据=
// dsh 进程自身消费（T1b CI 配置管线域）。
//
// 来源：BOD 裁119② 派工令（值席分诊·工序面 COS 径裁）+任务书 96f3b41b5 §三
// +CTO 门禁五判据+fsd-t2-design-20261116.md 方案卷（一审绿 PASS）

import { execFile, execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { promisify } from 'node:util';

const execFileP = promisify(execFile);

// ── 会话状态机全形（五判据③·显式枚举） ─────────────────────────────

export type DshSessionState =
  | 'idle'
  | 'sending'
  | 'awaiting-reply'
  | 'delivered'
  | 'failed';

/** 迁移表（状态×事件→动作·次态）——显式枚举禁隐式态 */
export const SESSION_TRANSITIONS: ReadonlyArray<{
  state: DshSessionState; event: string; action: string; next: DshSessionState;
}> = [
  { state: 'idle', event: 'send 请求', action: 'spawn dsh send 子进程', next: 'sending' },
  { state: 'sending', event: 'dsh exit 0+输出非空', action: '提取回复文本', next: 'delivered' },
  { state: 'sending', event: 'dsh exit 0+输出空', action: '单重试→仍空=error 载明', next: 'failed' },
  { state: 'sending', event: 'timeout（messageTimeoutMs）', action: 'kill 子进程+timedOut=true', next: 'failed' },
  { state: 'failed', event: '重试请求（调用方）', action: '重入 sending', next: 'sending' },
  { state: 'awaiting-reply', event: '回复到达', action: '提取回复文本', next: 'delivered' },
];

// ── 接口形（调用方零波及·形状保持） ────────────────────────────────

export interface AgentSession {
  /** 短 id（= employeeId·dsh 形会话按席命名） */
  agentId: string;
  /** 会话 id（dsh sessions 元数据面） */
  sessionId: string;
  /** 会话显示名（= 员工名/员工 id） */
  name: string;
  /** 会话工作目录 */
  cwd: string;
  status: string;
  state: string;
  /** 注册表映射：name → employeeId（加载合同时注入） */
  employeeId?: string;
  lastSeenAt: string;
}

export interface SessionBridgeOptions {
  /** dsh 可执行文件（显式段·优先级最高） */
  dshBin?: string;
  /** 降权账号（如 'fleet'）；不设则以当前用户直接跑（本地开发） */
  runAsUser?: string;
  /** 会话工作目录，默认 /srv/fleet */
  cwd?: string;
  /** sessions 扫描超时，默认 30s */
  agentsJsonTimeoutMs?: number;
  /** 消息桥超时，默认 120s */
  messageTimeoutMs?: number;
  /** spawn 超时，默认 90s */
  spawnTimeoutMs?: number;
  /**
   * 执行器形（TM4 TCOS 迁移改形·charter 4d4ec5190 §一期条1/2·CEO 21:36:59 批生效）：
   * 'dsh'=现役形（缺省·现役零变）；'claude'=claude code headless 形——
   * spawn=`claude -p "<task>" --session-id <预指派 uuid>`（预指派即会话 id·--resume 同 id 重入锚）、
   * send=`claude --resume <sessionId> -p "<msg>"`。显式选形非静默回退（五判据④
   * fail-visible 精神照守：dsh 探测落空仍 fail-visible，不偷换 claude）。
   * env 双读 TCOS_EXEC_MODE ?? TRIRMC_EXEC_MODE（照现役双读族形）。
   */
  execMode?: 'dsh' | 'claude';
  /** claude 可执行文件显式段（对称 dshBin·优先级最高） */
  claudeBin?: string;
}

export interface SpawnResult {
  ok: boolean;
  agentId?: string;
  name?: string;
  /** dsh 形会话 id（boot 输出解析面·STE 修面案 b 增） */
  sessionId?: string;
  error?: string;
}

export interface SendMessageResult {
  ok: boolean;
  reply?: string;
  error?: string;
  timedOut?: boolean;
}

// dsh rc.2 实锚（2026-12-04 联测窗 CTO 实证·必须入册）：headless `--session-id` 只认
// 带前缀全形「session-<uuid>」——裸 uuid 传参=SESSION_NOT_FOUND。故 spawn 解析与
// send 投递两处统一 normalize：裸 uuid 补 `session-` 前缀；其余形（已前缀/会话名/
// 任意 id）原样透传（幂等）。
const BARE_UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function normalizeDshSessionId(id: string): string {
  return BARE_UUID_RE.test(id) ? `session-${id}` : id;
}

// ── TM4 executor 改形面（claude code headless·TCOS 迁移任务书 4d4ec5190 §一期条1） ──

/** claude 实勘位缺省（charter §一期条3：sg /opt/claude-code/claude 2.1.227 在位——
 *  代码缺省=charter 裁定实勘位·env 显式覆盖生效·兜底三律形）。 */
export const DEFAULT_CLAUDE_BIN = '/opt/claude-code/claude';

/** claude bin 解析（显式 claudeBin→env 双读 TCOS_CLAUDE_BIN→TRIRMC_CLAUDE_BIN→缺省实勘位；
 *  双读空串跳过——`??` 链不跳空串会遮蔽兜底键（白盒自捕实锚）。 */
export function resolveClaudeBin(opts: { claudeBin?: string } = {}): string {
  if (opts.claudeBin && opts.claudeBin.trim()) return opts.claudeBin.trim();
  const t = (process.env.TCOS_CLAUDE_BIN ?? '').trim();
  if (t) return t;
  const r = (process.env.TRIRMC_CLAUDE_BIN ?? '').trim();
  if (r) return r;
  return DEFAULT_CLAUDE_BIN;
}

/** 执行器形解析（opts.execMode→env TCOS_EXEC_MODE ?? TRIRMC_EXEC_MODE→缺省 'dsh' 现役零变）。 */
export function resolveExecMode(opts: { execMode?: 'dsh' | 'claude' } = {}): 'dsh' | 'claude' {
  if (opts.execMode) return opts.execMode;
  const env = (process.env.TCOS_EXEC_MODE ?? process.env.TRIRMC_EXEC_MODE ?? '').trim().toLowerCase();
  if (env === 'claude') return 'claude';
  return 'dsh';
}

const DEFAULT_OPTIONS: Required<Pick<SessionBridgeOptions, 'cwd' | 'agentsJsonTimeoutMs' | 'messageTimeoutMs' | 'spawnTimeoutMs'>> = {
  cwd: '/srv/fleet',
  agentsJsonTimeoutMs: 30_000,
  messageTimeoutMs: 120_000,
  spawnTimeoutMs: 90_000,
};

// ── PATH 解析序三段（五判据④·命中记录形） ─────────────────────────

export interface DshBinResolution {
  bin: string;
  stage: 'explicit' | 'env' | 'surveyed' | 'path';
  probes: string[];
}

const SURVEYED_DSH = '/srv/fleet/dsh/node_modules/.bin/dsh';

/** 四段解析（显式 dshBin→env TRIRMC_DSH_BIN→实勘位→PATH which dsh）——
 * 全落空=throw fail-visible（三段探测详情载明·禁静默回退 claude）。 */
export function resolveDshBin(opts: { dshBin?: string } = {}): DshBinResolution {
  const probes: string[] = [];
  if (opts.dshBin) {
    probes.push(`explicit=${opts.dshBin}(${exists(opts.dshBin) ? 'hit' : 'miss'})`);
    if (exists(opts.dshBin)) return { bin: opts.dshBin, stage: 'explicit', probes };
  }
  const env = process.env.TRIRMC_DSH_BIN;
  if (env) {
    probes.push(`env=${env}(${exists(env) ? 'hit' : 'miss'})`);
    if (exists(env)) return { bin: env, stage: 'env', probes };
  }
  probes.push(`surveyed=${SURVEYED_DSH}(${exists(SURVEYED_DSH) ? 'hit' : 'miss'})`);
  if (exists(SURVEYED_DSH)) return { bin: SURVEYED_DSH, stage: 'surveyed', probes };
  const pathHit = whichDsh();
  probes.push(`which=${pathHit ?? 'miss'}`);
  if (pathHit) return { bin: pathHit, stage: 'path', probes };
  throw new Error(`dsh binary not found（PATH 解析序三段+PATH 探测详情: ${probes.join('; ')}）——禁静默回退 claude（五判据④ fail-visible）`);
}

function exists(p: string): boolean {
  try { return existsSync(p); } catch { return false; }
}

function whichDsh(): string | null {
  try {
    // STE 第三处修案：Sync 版直收 string（解构形对 string 非法=TS2339 二阶面）
    const out: string = execFileSync('which', ['dsh'], { encoding: 'utf-8' });
    const hit = out.trim();
    return hit || null;
  } catch {
    return null;
  }
}

/** 构造降权前缀：runuser -u <user> -- cmd args...；无 runAsUser 时直接执行 */
export function buildArgs(
  dshBin: string,
  cmdArgs: string[],
  opts: SessionBridgeOptions & typeof DEFAULT_OPTIONS,
): { bin: string; args: string[] } {
  // v1.4b（CTO 10:45 裁·条件级）：仅「当前非目标用户 且 当前=root」才加 runuser 前缀——
  // daemon 已 fleet（USER=fleet）→直接跑（不加 runuser·runAsUser 仍 fleet 语义）。
  const _uid = typeof (process as unknown as { getuid?: () => number }).getuid === "function" ? (process as unknown as { getuid: () => number }).getuid() : null;
  const _curUser = String(process.env.USER ?? process.env.USERNAME ?? "");
  const needRunuser = !!opts.runAsUser && _uid === 0 && _curUser !== opts.runAsUser;
  if (needRunuser) {
    return {
      bin: "runuser",
      args: ["-u", opts.runAsUser as string, "--", dshBin, ...cmdArgs],
    };
  }
  return { bin: dshBin, args: cmdArgs };
}

/**
 * SpawnSession：boot 一个 headless profile 会话（命名 = employeeId）。
 * 会话状态归 ~/.dsh/sessions 面（dsh 进程自身消费）。
 */
export async function spawnSession(
  employeeId: string,
  task: string,
  opts: SessionBridgeOptions = {},
): Promise<SpawnResult> {
  const o = { ...DEFAULT_OPTIONS, ...opts };
  const mode = resolveExecMode(o);
  let bin: string, baseArgs: string[];
  let preAssignedSessionId = '';   // claude 形预指派（--session-id 即会话 id·--resume 同 id 重入锚）
  try {
    if (mode === 'claude') {
      // TM4 claude 形（charter §一期条1）：`claude -p "<task>" --session-id <预指派 uuid>`
      const cb = resolveClaudeBin(o);
      preAssignedSessionId = randomUUID();
      ({ bin, args: baseArgs } = buildArgs(cb, ['-p', task, '--session-id', preAssignedSessionId], o));
    } else {
      const res = resolveDshBin(o);
      ({ bin, args: baseArgs } = buildArgs(res.bin, ['--profile', 'headless', task], o));   // da-4: employeeId 移出（dsh rc.2 无命名 CLI·防 task 污染）
    }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
  try {
    const { stdout } = await execFileP(bin, baseArgs, {
      cwd: o.cwd,
      timeout: o.spawnTimeoutMs,
      killSignal: 'SIGKILL',
      maxBuffer: 4 * 1024 * 1024,
      encoding: 'utf-8',
      env: { ...process.env, HOME: o.runAsUser ? `/home/${o.runAsUser}` : process.env.HOME },
    });
    if (mode === 'claude') {
      // claude 形：boot 输出非空=链通断言（回文面另核——spawn 真跑=claude 进程起+供应商调用一发）；
      // 预指派 uuid 即会话 id（解析链为 dsh 形专用·claude 形零解析直回锚）。
      if (!stdout.trim()) {
        return { ok: false, error: 'claude spawn: empty boot output（链通断言败）' };
      }
      return { ok: true, agentId: employeeId, sessionId: preAssignedSessionId, name: employeeId };
    }
    // 会话标识解析（容错两形：JSON 行双试+标识行正则——dsh boot 输出面）
    let sessionId = '';
    try {
      const j = JSON.parse(stdout.trim());
      sessionId = String(j.sessionId ?? j.session_id ?? j.id ?? '');
    } catch { /* JSON 行非 JSON→标识行正则 */ }
    if (!sessionId) {
      const m = /([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i.exec(stdout);
      sessionId = m ? m[1] : '';
    }
    sessionId = normalizeDshSessionId(sessionId);   // rc.2 前缀全形（裸 uuid→session-<uuid>）
    if (!sessionId) {
      // dsh send 形输出（无 uuid）=会话名回填形（mock/简单 boot 兼容·尾词=会话名）
      const tail = stdout.trim().split(/\s+/).pop() ?? '';
      if (!tail) {
        return { ok: false, error: `unparseable spawn output: ${stdout.trim().slice(0, 200)}` };
      }
      return { ok: true, agentId: employeeId, sessionId: tail, name: employeeId };
    }
    return { ok: true, agentId: employeeId, sessionId, name: employeeId };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return { ok: false, error: msg.slice(0, 500) };
  }
}

/**
 * ListAgents：扫描 ~/.dsh/sessions 工作区会话族（r-duty-{seat} 形），
 * 形成 agentId↔sessionId↔name 注册表快照。缺目录=空注册表（合法·不造替身）。
 */
export async function listAgents(opts: SessionBridgeOptions = {}): Promise<AgentSession[]> {
  const o = { ...DEFAULT_OPTIONS, ...opts };
  const home = o.runAsUser ? `/home/${o.runAsUser}` : process.env.HOME || '';
  const sessionsDir = join(home, '.dsh', 'sessions');
  if (!existsSync(sessionsDir)) return [];
  try {
    const { stdout } = await execFileP('find', [sessionsDir, '-maxdepth', '2', '-type', 'f'], {
      timeout: o.agentsJsonTimeoutMs,
    });
    const files = stdout.trim() ? stdout.trim().split('\n') : [];
    const sessions: AgentSession[] = [];
    for (const f of files) {
      try {
        const raw = JSON.parse(readFileSync(f, 'utf-8')) as Record<string, unknown>;
        const name = String(raw.name ?? raw.seat ?? basename(f, '.json'));
        sessions.push({
          agentId: name,
          sessionId: String(raw.sessionId ?? raw.session_id ?? raw.id ?? name),   // v1.2: 扁平件 session_id 下划线键
          name,
          cwd: String(raw.cwd ?? ''),
          status: String(raw.status ?? ''),
          state: String(raw.state ?? ''),
          lastSeenAt: new Date().toISOString(),
        });
      } catch { /* 单件坏=跳过不炸扫描（如实面） */ }
    }
    return sessions;
  } catch {
    return [];
  }
}

/**
 * SendMessage：向指定会话定向投递（--session-id 定向形），
 * messageTimeoutMs 超时回收输出。回复 = stdout 文本。
 */
export async function sendMessage(
  sessionId: string,
  message: string,
  opts: SessionBridgeOptions = {},
): Promise<SendMessageResult> {
  sessionId = normalizeDshSessionId(sessionId);   // rc.2 前缀全形（registry 裸 uuid 防御）
  const o = { ...DEFAULT_OPTIONS, ...opts };
  const mode = resolveExecMode(o);
  let bin: string, baseArgs: string[];
  try {
    if (mode === 'claude') {
      // TM4 claude 形（charter §一期条1）：`claude --resume <sessionId> -p "<msg>"`——
      // 同 id 重入；claude 认裸 uuid——registry 面 dsh 前缀形（session-<uuid>）防抖剥回。
      const cb = resolveClaudeBin(o);
      const rid = sessionId.startsWith('session-') ? sessionId.slice('session-'.length) : sessionId;
      ({ bin, args: baseArgs } = buildArgs(cb, ['--resume', rid, '-p', message], o));
    } else {
      const res = resolveDshBin(o);
      ({ bin, args: baseArgs } = buildArgs(res.bin, ['--profile', 'headless', '--session-id', sessionId, message], o));
    }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err), timedOut: false };
  }
  try {
    const { stdout } = await execFileP(bin, baseArgs, {
      cwd: o.cwd,
      timeout: o.messageTimeoutMs,
      killSignal: 'SIGKILL',
      maxBuffer: 8 * 1024 * 1024,
      encoding: 'utf-8',
      env: { ...process.env, HOME: o.runAsUser ? `/home/${o.runAsUser}` : process.env.HOME },
    });
    const reply = stdout.trim();
    if (!reply) {
      return { ok: false, error: 'empty reply from session' };
    }
    return { ok: true, reply };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const timedOut = /ETIMEDOUT|SIGKILL|timeout/i.test(msg);
    return { ok: false, error: msg.slice(0, 500), timedOut };
  }
}

/** 注册表解析：按 name（= employeeId）注入映射，供 /internal/v1/agents 使用 */
export function buildRegistry(sessions: AgentSession[], employeeNames: string[] = []): AgentSession[] {
  const nameSet = new Set(employeeNames);
  return sessions.map((s) => ({
    ...s,
    employeeId: nameSet.has(s.name) ? s.name : undefined,
  }));
}


// ── v1.2（CTO 方案 ae9b5d15d·STE b 红根因修）：sessionId 三阶解析+席位注册件三写点 ──

const RE_DSH_SESSION_UUID = /session-([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;
const RE_BARE_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** 席位注册件路径（~/.dsh/sessions/<seat>.json·v1.2 生成件形）。 */
export function seatRegPath(seat: string, opts: SessionBridgeOptions = {}): string {
  const o = { ...DEFAULT_OPTIONS, ...opts };
  const home = o.runAsUser ? `/home/${o.runAsUser}` : process.env.HOME || '';
  return join(home, '.dsh', 'sessions', `${seat}.json`);
}

export interface SeatRegistration {
  name: string;
  sessionId: string;
  cwd: string;
  status: string;
  updated_at: string;
}

/** 读席位注册件（缺=null·坏=null）。 */
export function readSeatRegistration(seat: string, opts: SessionBridgeOptions = {}): SeatRegistration | null {
  try {
    const fp = seatRegPath(seat, opts);
    if (!existsSync(fp)) return null;
    const raw = JSON.parse(readFileSync(fp, 'utf-8')) as Record<string, unknown>;
    const sid = String(raw.sessionId ?? raw.session_id ?? '').trim();
    if (!sid) return null;
    return { name: String(raw.name ?? seat), sessionId: sid,
      cwd: String(raw.cwd ?? ''), status: String(raw.status ?? ''),
      updated_at: String(raw.updated_at ?? '') };
  } catch {
    return null;
  }
}

/** v1.2 三阶解析（纯函数面·可测）：① registrySnapshot.sessionId → ② 席位注册件 session_id
 *  （UUID 校验）→ ③ 回退席名（旧形兼容）。result.stage 标明命中阶（审计面）。 */
export function resolveSessionId(
  seat: string,
  registry?: Array<{ agentId: string; sessionId: string }> | null,
  opts: SessionBridgeOptions = {},
): { sessionId: string; stage: 'registry' | 'seat_json' | 'seat_name'; uuid: boolean } {
  const s = String(seat || '').trim();
  // ① registry 快照（agentId 命中且其 sessionId 为 UUID 形）
  for (const a of registry ?? []) {
    if (a.agentId === s) {
      const sid = normalizeDshSessionId(String(a.sessionId ?? ''));
      const m = RE_DSH_SESSION_UUID.exec(sid) || RE_BARE_UUID.exec(sid.replace(/^session-/, ''));
      if (m) return { sessionId: normalizeDshSessionId(String(sid)), stage: 'registry', uuid: true };
    }
  }
  // ② 直读 <seat>.json
  const reg = readSeatRegistration(s, opts);
  if (reg) {
    const sid = normalizeDshSessionId(reg.sessionId);
    const uuid = !!(RE_DSH_SESSION_UUID.exec(sid) || RE_BARE_UUID.exec(reg.sessionId));
    if (uuid) return { sessionId: sid, stage: 'seat_json', uuid: true };
  }
  // ③ 回退席名（旧形兼容·b 红面即此阶致 502——上层可据此报）
  return { sessionId: s, stage: 'seat_name', uuid: false };
}

/** v1.2 三写点之二（daemon 兜底写）：spawn 成功后写 <seat>.json（缺即写·覆盖形）。 */
export function writeSeatRegistration(seat: string, sessionId: string, cwd: string,
                                      opts: SessionBridgeOptions = {}, status = 'running'): boolean {
  try {
    const fp = seatRegPath(seat, opts);
    mkdirSync(join(fp, '..'), { recursive: true });
    const doc: SeatRegistration = { name: seat, sessionId: normalizeDshSessionId(sessionId),
      cwd, status, updated_at: new Date().toISOString() };
    writeFileSync(fp, JSON.stringify(doc, null, 2) + String.fromCharCode(10), 'utf-8');
    return true;
  } catch {
    return false;
  }
}


/** v1.3（CTO 定形 05016077f·STE b 复验红第三层）：席位 workspace 真位现探——
 *  实锚（2026-12-06 R-HY 现探）：`.dsh-workspaces/<seat>`=13 席全齐真位；
 *  `.dsh/workspaces/<seat>`=dsh 自身 store 面（仅 cos/pm）。**禁推定·两形探真取存者**。 */
export function seatWorkspacePath(seat: string, opts: SessionBridgeOptions = {}): string | null {
  const o = { ...DEFAULT_OPTIONS, ...opts };
  const home = o.runAsUser ? `/home/${o.runAsUser}` : process.env.HOME || '';
  const cands = [
    join(home, '.dsh-workspaces', seat),
    join(home, '.dsh', 'workspaces', seat),
  ];
  for (const c of cands) {
    if (existsSync(c)) return c;
  }
  return null;
}

/** v1.3 cwd 注入（send 面·session 记录位与调用 cwd 须匹配）：有席位用席位·无则返 undefined（不注入）。 */
export function seatCwdForSend(seat: string, opts: SessionBridgeOptions = {}): string | undefined {
  return seatWorkspacePath(seat, opts) ?? undefined;
}

/** dsh-cwd 修复回源（2026-12-14 N3·原河源 bin hotpatch 形 sessionCwdForSend 代还移植——归属注=m-duty-fsd
 *  Dec 11 bin patch 形同构回源）：session projection identity.cwd 为准——投影读得 cwd 即用·无投影/读败
 *  回退 seatCwdForSend 席位 workspace 形（零行为破坏·回退链保）。 */
export function sessionCwdForSend(sessionId: string, seat: string, opts: SessionBridgeOptions = {}): string | undefined {
  const home = opts.runAsUser ? `/home/${opts.runAsUser}` : process.env.HOME || '';
  const normalized = normalizeDshSessionId(sessionId);
  const projection = join(home, '.dsh', 'storages', 'session_projcache', 'sessions', `${normalized}.json`);
  try {
    const doc = JSON.parse(readFileSync(projection, 'utf-8')) as { record?: { identity?: { cwd?: unknown } } };
    const cwd = doc.record?.identity?.cwd;
    if (typeof cwd === 'string' && cwd.trim()) return cwd;
  } catch { /* 无投影走回退 */ }
  return seatCwdForSend(seat, opts) ?? undefined;
}
