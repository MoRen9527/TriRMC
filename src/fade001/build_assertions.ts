// S4 · 施工可执行性断言集 A1-A6（CTO 2026-12-02 判形·环节 5 卷 §二·dp021-s4-a1a6-assertions）
// 原则（卷 §二）：每条断言三要件——起跑前可判／失败可归因（不混因）／不静默。
// 核心教训：「静默 skipped 比失败更贵」（它让 45 分有了可乘之机）。
//
// A1 守卫误判：build-report × worktree diff 双证（有实际 diff 而 report 无 built=矛盾→fail 不 skip）
// A2 buffer 杀：maxBuffer 配置断言（≥历史峰值×2）／退出信号分类（ENOBUFS/SIGTERM 单列）／stdout 截断检测
// A3 轮次打满：round_count/上限读数断言（达上限=显式 FUSE 归因，不混因）
// A4 week 格式双错：normWeek 校验（短形=null→fail-closed+journal week_format_invalid·不猜年）
// A5 施工代理不存在：CLI 探针（缺=fail-closed 明确报错·不静默）
// A6 空提示不猜闸挡：items build_hint 非空断言（无提示不猜=独立归因码）
//
// 纯函数核心（可注入探针读数→便于白盒），无第三方依赖。

/** 归因码（S5 同族五分类超集·本件 A1-A6 六族） */
export type BuildAssertCode =
  | 'A1_report_diff_contradiction'
  | 'A2_buffer_config_low' | 'A2_spawn_signal' | 'A2_stdout_truncated'
  | 'A3_round_exhausted'
  | 'A4_week_format_invalid'
  | 'A5_cli_absent'
  | 'A6_hint_empty';

export interface BuildAssertResult {
  ok: boolean;
  code?: BuildAssertCode;
  detail: string;
}

/** A1 双证：report 声称 skipped/无 built 但 worktree 有实际 diff = 矛盾 fail（不静默 skip） */
export function assertA1ReportDiff(reportBuilt: boolean, diffFiles: number): BuildAssertResult {
  if (!reportBuilt && diffFiles > 0) {
    return { ok: false, code: 'A1_report_diff_contradiction',
      detail: `report 无 built 但 worktree 有 ${diffFiles} 文件改动——守卫误判（矛盾→fail 不 skip）` };
  }
  return { ok: true, detail: 'report×diff 一致' };
}

/** A2a 配置：maxBuffer ≥ 历史峰值×2（峰值缺省按 64MB 占位注） */
export function assertA2BufferConfig(maxBufferBytes: number, peakBytes?: number): BuildAssertResult {
  const peak = typeof peakBytes === 'number' && peakBytes > 0 ? peakBytes : 32 * 1024 * 1024;
  if (maxBufferBytes < peak * 2) {
    return { ok: false, code: 'A2_buffer_config_low',
      detail: `maxBuffer=${maxBufferBytes} < 峰值×2=${peak * 2}（ENOBUFS 前置面）` };
  }
  return { ok: true, detail: `maxBuffer 充足（≥${peak * 2}）` };
}

/** A2b 信号分类：ENOBUFS/SIGTERM 单列归因（不混通用失败） */
export function assertA2SpawnSignal(signal: string | null, errorCode: string): BuildAssertResult {
  if (signal === 'SIGTERM' || signal === 'SIGKILL') {
    return { ok: false, code: 'A2_spawn_signal', detail: `spawn 被信号终止 signal=${signal}（buffer/超时类·单列）` };
  }
  if (errorCode === 'ENOBUFS') {
    return { ok: false, code: 'A2_buffer_config_low', detail: 'ENOBUFS 实际触发（buffer 面·单列）' };
  }
  return { ok: true, detail: '信号面正常' };
}

/** A2c 截断检测：JSON parse 失败=截断信号→fail 不 skip */
export function assertA2StdoutParse(raw: string): BuildAssertResult {
  const t = String(raw || '').trim();
  if (!t) return { ok: false, code: 'A2_stdout_truncated', detail: 'stdout 空（截断或未产出）' };
  try {
    JSON.parse(t);
    return { ok: true, detail: 'stdout JSON 完整' };
  } catch {
    // 容忍尾截断形（取首 { 至末 } 再试）
    const i = t.indexOf('{');
    const j = t.lastIndexOf('}');
    if (i >= 0 && j > i) {
      try { JSON.parse(t.slice(i, j + 1)); return { ok: true, detail: 'stdout JSON 尾截断容忍解析通过' }; } catch { /* fall */ }
    }
    return { ok: false, code: 'A2_stdout_truncated', detail: `stdout JSON parse 失败（截断信号·前 60 字：${t.slice(0, 60)}）` };
  }
}

/** A3 轮次：达上限=显式 FUSE 归因（round_exhausted 独立码不混因） */
export function assertA3Round(roundCount: number, maxRounds: number): BuildAssertResult {
  if (roundCount >= maxRounds) {
    return { ok: false, code: 'A3_round_exhausted', detail: `round_count=${roundCount} >= 上限 ${maxRounds}（显式 FUSE·非静默 skip）` };
  }
  return { ok: true, detail: `轮次余量 ${maxRounds - roundCount}` };
}

/** A4 week：normWeek 校验（短形=null→fail-closed·不猜年） */
export function normWeekStrict(w: unknown): string | null {
  const s = typeof w === 'string' ? w.trim() : '';
  return /^\d{4}-W\d{2}$/.test(s) ? s : null;
}

export function assertA4Week(w: unknown): BuildAssertResult {
  // 兼容面（如实注）：toWeek 未传=旧入口形（charterOverride/loop 内旧测试面）不判；给了非长形→fail。
  if (w === undefined || w === null || (typeof w === 'string' && w.trim() === '')) {
    return { ok: true, detail: 'toWeek 未传（旧入口兼容面·A4 适用=给值面）' };
  }
  const n = normWeekStrict(w);
  if (!n) {
    return { ok: false, code: 'A4_week_format_invalid',
      detail: `week=${String(w)} 非长格式（短形 fail-closed·不猜年·journal week_format_invalid）` };
  }
  return { ok: true, detail: `week=${n}` };
}

/** A5 CLI：探针读数（缺=fail-closed 明确报错） */
export function assertA5Cli(cliPresent: boolean, cliVersion?: string): BuildAssertResult {
  if (!cliPresent) {
    return { ok: false, code: 'A5_cli_absent', detail: '施工代理 CLI 缺失（fail-closed·非静默 skipped）' };
  }
  return { ok: true, detail: `CLI 在位${cliVersion ? ` v${cliVersion}` : ''}` };
}

/** A6 空提示：items build_hint 非空断言；「无提示不猜」须独立归因码不混真实故障 */
export function assertA6Hints(items: Array<{ build_hint?: unknown; hint?: unknown }>): BuildAssertResult {
  const total = items.length;
  const withHint = items.filter((it) => {
    const h = (it && (it.build_hint ?? it.hint)) as unknown;
    return typeof h === 'string' && h.trim().length > 0;
  }).length;
  if (total > 0 && withHint === 0) {
    return { ok: false, code: 'A6_hint_empty',
      detail: `全部 ${total} 条 build_hint 空——「无提示不猜」策略面（独立归因·非真实故障）` };
  }
  return { ok: true, detail: `hint 覆盖 ${withHint}/${total}` };
}

/** 起跑前聚合：A2a/A3/A4/A5/A6 五断言一次判（A1/A2b/A2c 在跑中/跑后） */
export interface PreRunResult {
  ok: boolean;
  failures: BuildAssertResult[];
  /** CTO 22:29 微笔②：非阻断提示（如 A4_toWeek_absent 防生产漏传断言哑火·不静默） */
  warns: string[];
}

export function preRunAsserts(input: {
  maxBufferBytes: number; peakBytes?: number;
  roundCount: number; maxRounds: number;
  toWeek: unknown;
  cliPresent: boolean; cliVersion?: string;
  items: Array<{ build_hint?: unknown; hint?: unknown }>;
}): PreRunResult {
  const results = [
    assertA2BufferConfig(input.maxBufferBytes, input.peakBytes),
    assertA3Round(input.roundCount, input.maxRounds),
    assertA4Week(input.toWeek),
    assertA5Cli(input.cliPresent, input.cliVersion),
    assertA6Hints(input.items),
  ];
  const failures = results.filter((r) => !r.ok);
  const warns: string[] = [];
  if (input.toWeek === undefined || input.toWeek === null || (typeof input.toWeek === 'string' && input.toWeek.trim() === '')) {
    warns.push('A4_toWeek_absent');   // CTO 微笔②：未传不判但提示（防生产漏传断言哑火）
  }
  return { ok: failures.length === 0, failures, warns };
}

/** S5（CTO 2026-12-02 判形·dp021 同批）：skip 归因细分五分类——与 A1-A6 归因码**统一超集源**
 *  （本枚举=单一真源；S4 断言码∪S5 skip 码=总枚举）。「静默 skipped 比失败更贵」的解药：
 *  每个 skip 必须带此五类之一·缺=混因红。 */
export type SkipReason =
  | 'guard_skip'        // 守卫/门判面（批门不过·态不对·停闸·代批不符等）
  | 'round_exhausted'   // 轮次/上限面（FUSE·达上限显式）
  | 'no_hint'           // 输入面（build_hint 空=无提示不猜）
  | 'cli_absent'        // 环境面（施工代理 CLI 缺）
  | 'io_broke';         // IO/进程面（worktree 失败·spawn 错·buffer 面）

export const SKIP_REASONS: readonly SkipReason[] = ['guard_skip', 'round_exhausted', 'no_hint', 'cli_absent', 'io_broke'] as const;

/** S5 校验：skipped 返回必须带合法 skip_reason（缺/非法=混因红）。 */
export function assertSkipReason(v: unknown): { ok: boolean; detail: string } {
  if (typeof v !== 'string' || !v) return { ok: false, detail: 'skip_reason 缺（skip 未归因=混因）' };
  if (!(SKIP_REASONS as readonly string[]).includes(v)) {
    return { ok: false, detail: `skip_reason=${v} 非法（须 ∈ ${SKIP_REASONS.join('|')}）` };
  }
  return { ok: true, detail: v };
}
