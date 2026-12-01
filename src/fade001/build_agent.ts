// DP-20261130-012（CTO 21:25 方案 TMV 61e70aaf2）：runner→dsh 接线·施工代理抽象层
// 一处抽象·两实现——claudeAgent（现形·全部加固保留）与 dshAgent（headless CLI 形）。
// 切换=env FADE_BUILD_AGENT（claude|dsh·缺省 claude=现行为不动）。
// dsh 形：`dsh --profile headless --json -`（stdin 喂 prompt·stdout=NDJSON 事件流·零凭据面）。
//   参数映射缺口（如实）：maxTurns/tools/disallowedTools/deny 在 dsh 形无 CLI 对应——由 dsh
//   profile（fade-build·SDE 建）承载；本层原样透传 spec 字段但不拼对应的 CLI 参数。
//   回执形：第一版取「原样返回 stdout·调用方只判 rc/超时」（CTO §五·最小改）。
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';

export interface BuildAgentSpec {
  prompt: string;
  cwd: string;
  env: NodeJS.ProcessEnv;        // 已含 env 白名单+stripModelSuffix 后值
  timeoutMs: number;
  maxBuffer: number;
  maxTurns: number;
  allowedTools: string[];        // claude: --allowedTools（dsh: profile 面承载·本层不拼参）
  disallowedTools: string[];     // claude: --disallowedTools（同上）
  tools: string[];               // claude: --tools（同上）
  model: string;                 // claude: --model（空=不传）
  settingsPath: string;          // claude: --settings（dsh 不使用）
  mcpConfigPath: string;         // claude: --mcp-config（dsh 不使用）
}

export interface BuildAgentRun {
  status: number | null;
  signal: string | null;
  stdout: string;
  stderr: string;
  errorCode: string;             // ENOENT=二进制缺 / 空=正常路径
}

export interface BuildAgent {
  name: string;
  run(spec: BuildAgentSpec): BuildAgentRun;
}

/** claude 形（现行为·参数顺序与加固面逐字保留——零行为变化约束）。 */
export const claudeAgent: BuildAgent = {
  name: 'claude',
  run(spec: BuildAgentSpec): BuildAgentRun {
    // Windows 执行形（P3 冲刺实锚·2026-12-01）：**直连 claude.exe + shell:false**——
    // 旧形 claude.cmd+shell:true 经 cmd 双层引号解析：--allowedTools 值含空格（Bash(git add:*)）
    // 被拆成多 token→新版 CLI 严判「was read as a value of --allowedTools, not as a prompt」
    // （P3 三轮同败实锚）。exe 路径=nvm4w/nodejs/node_modules/@anthropic-ai/claude-code/bin/claude.exe
    // （process.execPath 同级解析）；找不到=fallback .cmd+shell（旧形）。
    let claudeExe = process.platform === 'win32' ? 'claude.cmd' : 'claude';
    let useShell = process.platform === 'win32';
    if (process.platform === 'win32') {
      const exeCand = path.join(path.dirname(process.execPath), 'node_modules', '@anthropic-ai', 'claude-code', 'bin', 'claude.exe');
      if (existsSync(exeCand)) { claudeExe = exeCand; useShell = false; }
    }
    const modelFlag = spec.model ? ['--model', spec.model] : [];
    const r = spawnSync(claudeExe, ['-p', '--output-format', 'json', '--max-turns', String(spec.maxTurns), ...modelFlag,
      '--tools', spec.tools.join(','),
      '--disallowedTools', spec.disallowedTools.join(','),
      '--settings', spec.settingsPath.replace(/\\/g, '/'),
      '--allowedTools', spec.allowedTools.join(','),
      '--dangerously-skip-permissions',
      '--strict-mcp-config', '--mcp-config', spec.mcpConfigPath], {
      cwd: spec.cwd, encoding: 'utf8', timeout: spec.timeoutMs, env: spec.env,
      maxBuffer: spec.maxBuffer,
      input: spec.prompt,
      shell: useShell,
    });
    return {
      status: r.status ?? null,
      signal: r.signal ?? null,
      stdout: String(r.stdout ?? ''),
      stderr: String(r.stderr ?? ''),
      errorCode: (r.error as NodeJS.ErrnoException | undefined)?.code ?? '',
    };
  },
};

/** dsh 形（headless CLI·零凭据面）：`dsh --profile <p> --json -`（TRIRMC_DSH_PROFILE 缺省 fade-build·TRIRMC_DSH_BIN 缺省 dsh）·stdin 喂 prompt。
 *  权限面缺口（如实）：claude 形的 --tools/--allowedTools/--disallowedTools/--settings deny 在
 *  dsh 形无对应 CLI——迁 fade-build profile（SDE 建·禁网与否由 profile 能力定·缺口报 CTO）。
 *  --session-id 不用（每次新会话·防跨轮串态·CTO §四.3）。 */
export const dshAgent: BuildAgent = {
  name: 'dsh',
  run(spec: BuildAgentSpec): BuildAgentRun {
    const bin = process.env.TRIRMC_DSH_BIN || 'dsh';
    const profile = process.env.TRIRMC_DSH_PROFILE || 'fade-build';   // CTO 21:31 定稿：缺省 fade-build（SDE 建·河源）
    // P1 第四件（BOD 2026-11-30 23:05·CTO 复核面）：egress allowlist 代理注入——河源
    // /home/fleet/dsh-egress-proxy.js（127.0.0.1:8899·CONNECT-only·白名单 api.deepseek.com/
    // open.bigmodel.cn/registry.npmjs.org/pypi.org/files.pythonhosted.org·审计 dsh-egress-audit.log）。
    // NO_PROXY 置空=不豁免任何域（模型域也走代理受白名单约束）。只动本分支·claudeAgent 零改。
    const dshEnv: NodeJS.ProcessEnv = {
      ...spec.env,
      HTTP_PROXY: 'http://127.0.0.1:8899',
      HTTPS_PROXY: 'http://127.0.0.1:8899',
      NO_PROXY: '',
    };
    const r = spawnSync(bin, ['--profile', profile, '--json', '-'], {
      cwd: spec.cwd, encoding: 'utf8', timeout: spec.timeoutMs, env: dshEnv,
      maxBuffer: spec.maxBuffer,
      input: spec.prompt,        // prompt 全走 stdin（`-`）
      shell: process.platform === 'win32',
    });
    const stderr = String(r.stderr ?? '');
    return {
      status: r.status ?? null,
      signal: r.signal ?? null,
      stdout: String(r.stdout ?? ''),   // NDJSON 事件流·第一版原样返回（调用方判 rc）
      stderr,
      errorCode: (r.error as NodeJS.ErrnoException | undefined)?.code ?? '',
    };
  },
};

/** env 切换：FADE_BUILD_AGENT=claude|dsh（缺省 claude=现行为不动——CTO 21:26:30 约束）。 */
export function getBuildAgent(env: NodeJS.ProcessEnv = process.env): BuildAgent {
  const which = String(env.FADE_BUILD_AGENT || 'claude').toLowerCase();
  return which === 'dsh' ? dshAgent : claudeAgent;
}
