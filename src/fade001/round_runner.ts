// ── FADE-001 D7 起跑接线·round_runner（loop 引擎宿主） ──
// D1 卷 cto-round-programming-design-20261119 §一 loop 本体照铸（v2 主形·WO-D7-TONIGHT §四起跑接线令面）。
// 主形定谳：loop 本体=runner 内单程序内聚循环控制流（while＋状态机）——点火后循环体内自主迭代推进；
// 前版「每轮一指令·队列接力」形=单轮开工指示器非 loop（勘正承录）。
//
// 三层判据族分野（cto-d6d7 勘面卷 §一）：挡位边（activation_gate 一次性）≠轮转边（EXIT≥95 每轮判）
// ≠质量边（retry<90 close 毕判）——本件承载轮转边+FUSE·零消费对方产物零分支交叠。
// 四分支族（§七.3）：挡位边/轮转边/质量边/续跑边（resume pending）——各读各卷。
//
// 四护栏常位（CEO 意见⑥·改造后原样保留）：
//   ①8 轮 FUSE（本件 round_count>=8 熔断·D1 §一 L21 照铸·值面=8 与 D1 定谳同值）
//   ②GLM 速率护栏=GLM 轨单跑纪律面（同窗并发 1·D1 L91 固化——值席/编排面守·本件零并发点火）
//   ③token 值面禁进转报=D-46（本件报文/载荷构造面全白名单投影·零原始卷 dump）
//   ④D-47 时刻制（本件报文落款=date 现查原值粘贴形·调用面传时刻串非件内推算）
//
// D6 gate 接线（起跑前置检查位·勘面卷 §七.2）：check_activation 判读输出挂点火前置——
// gate=ready 方可入 while 体（子进程 CLI 调 TC 检出 activation_gate.py --checks-json·施工选定形
// 候 CTO 终审注——fsd-d7-launch-wiring-preflight-20261120 §一）。
// first_round_pending=stop 语义（§三）：首轮毕（close 段毕+verdict 面）→停点挂起候 CEO 知情放行
// ——放行令=令面非时面（authority_ref 在=released·无 ref=拒绝 fail-closed）——放行一次非逐轮放行。
//
// resume 轮间指令面（D1 §六A·勘面卷 §七.3 续跑边）：retry_flag.json pending-retry 轮→
// 下轮点火指令携带 resumeStage=7（D5 拟稿 schema 承·--resume-stage 7 形）。

import { SPAWN_STAGE_TIMEOUT_MS, appendPyPath } from './chain_runner.js';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync, copyFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import path from 'node:path';
import { ignitionGate, type IgnitionEvidence } from './ipd_bridge.js';

export const FUSE_MAX_ROUNDS = 8;          // ①8 轮 FUSE 值面（D1 §一 L21 定谳值·边界案=F-2 7→8 钉）
export const EXIT_GATE = 95;               // 轮转边 EXIT≥95→prod（≥95 含边界·唯一程序自动边）
export const RESUME_STAGE_RETRY = 7;       // resume 段号=score 段（D5 拟稿 schema 承）

// P4 四态（CTO 定谳 7c389cac3 §三·CEO ③④）：prod / test / debug / joint_review（联审·debug 内嵌形——
// joint_review 为 debug 的执行子态：debug 轮产出 opinions.json 即进入联审产出面，融合后回 test）。
export type FlagState = 'debug' | 'test' | 'prod' | 'joint_review';

/** P4 六边状态机（纯函数·可测·零副作用；接线面最小侵入——骨架期零行为变化）。 */
export interface FlagSignals {
  /** DP-027 ⓐ（CTO 裁 2026-11-23）：双对象均值——E1/E2/E5 判据统一双信号；
   *  grade 源=computeJointGrade（DP-021 单一源·调用面传入·勿另算）。缺任一=无信号不转移。 */
  avgA?: number | null;
  avgB?: number | null;
  /** 展示面保留（**单 side 已废止**·不作 flag 边输入——CTO DP-027） */
  average?: number | null;
  /** 自上次 flag 切换起的轮数（E2 的 8 轮判定域） */
  roundsSinceFlag?: number | null;
  /** debug 轮 opinions 已产出且融合确认（E3 人机环信号·批准权层随 CTO 对齐） */
  opinionsFused?: boolean;
}

/** §七 state 自动升降级（CTO 方案 af3575af5 2026-11-25·判据源=进化轴 A/B 联审分）。
 *  迁移表：debug→test (A>90&&B>90) / test→prod (A>95&&B>95) /
 *  prod→test (A<95||B<95·单侧跌破) / test→debug (连续 N 轮 fail·N 纪律册 default 3)。 */
export interface StateSignals {
  a?: number | null;
  b?: number | null;
  failStreak?: number;
  failN?: number;
  /** DP-014-1（P2·CEO 11-30 21:47 裁）：进化尝试次数（≠failStreak·施工成功但分未上去也计） */
  evolveAttempts?: number;
  /** S7-ab（CTO 12-01 18:22 施工单②）：连续「a/b 未双>95」轮数（直取 joint-review）。 */
  testNoHighStreak?: number;
  /** N 落实形（CTO 12-01 21:47 裁·CEO）：上线资格——false=测试期 N=2·true=上线后 N=8（双值常量·无 env）。 */
  onlineQualified?: boolean;
}
export interface StateTransition {
  /** N 落实形（CTO 21:47）：S7-ab 实际用值（2/8）·journal 留痕 */
  ab_n?: number;
  from: FlagState;
  to: FlagState;
  rule: 'S7-debug-to-test' | 'S7-test-to-prod' | 'S7-prod-to-test' | 'S7-test-to-debug' | 'S7-test-to-debug-evolve' | 'S7-test-to-debug-ab';
  basis: [number | null, number | null];
}
/** §七：state 变更 journal（chain-journal.jsonl 追加·与 chain_runner 同文件同形） */
function appendStateJournal(runDir: string, entry: Record<string, unknown>): void {
  try {
    const line = JSON.stringify({ ts: new Date().toISOString(), ...entry }) + String.fromCharCode(10);
    writeFileSync(path.join(runDir, 'chain-journal.jsonl'), line, { flag: 'a', encoding: 'utf8' });
  } catch { /* 卷面零阻断 */ }
}

/** §五⑤：禁人工无卷改 state——runner-state.flag_state（卷侧写）与 flag.json（真源）不一致
 *  = 无卷变更（violation 记 journal·零阻断）。 */
export function stateIntegrity(
  st: { flag_state?: FlagState | null },
  flagVol: { flag: FlagState },
): string | null {
  const prev = st.flag_state ?? null;
  if (prev && prev !== flagVol.flag) {
    return `state 无卷变更：runner-state.flag_state=${prev} vs flag.json=${flagVol.flag}（需 flag 卷+journal）`;
  }
  return null;
}

export function nextStateTransition(current: FlagState, s: StateSignals): StateTransition | null {
  const a = typeof s.a === 'number' ? s.a : null;
  const b = typeof s.b === 'number' ? s.b : null;
  const n = typeof s.failN === 'number' ? s.failN : 3;
  const failStreak = s.failStreak ?? 0;
  // DP-第二轮 IPD C8（任务书 v1.4·CTO 勘正卷 a5fe2a86b 两轴分离定形·CEO 批 3382n282 门槛值确认）：
  // 运行态轴按 flag 态读门槛——debug→test=真跑联审 A/B 双>70（预发布层「账面可信线」）／
  // test→prod=双>95（生产级·现门槛照）。**仅真跑分入判定**（mock 参考分不作晋级依据=CEO
  // 红线）；版本层晋级（R→P→prod）走 version_tier_gate 四断门（ipd_stage_machine
  // assert_version_tier·不含分·1c32b8d 正式门已落）——两轴分离零互叠。
  if (current === 'debug' && a !== null && b !== null && a > 70 && b > 70) {
    return { from: 'debug', to: 'test', rule: 'S7-debug-to-test', basis: [a, b] };
  }
  if (current === 'test' && a !== null && b !== null && a > 95 && b > 95) {
    return { from: 'test', to: 'prod', rule: 'S7-test-to-prod', basis: [a, b] };
  }
  if (current === 'prod' && a !== null && b !== null && (a < 95 || b < 95)) {
    return { from: 'prod', to: 'test', rule: 'S7-prod-to-test', basis: [a, b] };
  }
  // DP-014-1（P2·CEO ㊃）：8 次进化仍非 prod → debug（每轮 CEO 手动批）——先于 failStreak 判
  // （evolve_attempts>=8 降级路径先于 FUSE：转 debug 后 flag!=test·FUSE 自然不触）
  const evA = s.evolveAttempts ?? 0;
  if (current === 'test' && evA >= 8 && !(a !== null && b !== null && a > 95 && b > 95)) {
    return { from: 'test', to: 'debug', rule: 'S7-test-to-debug-evolve', basis: [a, b] };
  }
  // S7-ab 修（CTO 2026-12-01 18:22 施工单②·CEO 令）：旧 S7-test-to-debug（failStreak 面）**废用**
  // （台账 1351：failStreak 转错对象）→ 新规则直取 joint-review a/b：连续 N 轮未双>95 → debug。

  // N 落实形（CTO 12-01 21:47 裁·CEO「测试期=2/上线后=8」）：状态派生双值常量——
  // N = onlineQualified ? 8 : 2；资格标记 st.online_qualified（首次到 prod 置 true·永久）不取当前态
  // （「上线后」含回落 test/debug 之后）。**env 主路径已删**（可手改=漂移面）。
  const _abN = s.onlineQualified ? 8 : 2;
  if (current === 'test' && (s.testNoHighStreak ?? 0) >= _abN) {
    return { from: 'test', to: 'debug', rule: 'S7-test-to-debug-ab', basis: [a, b], ab_n: _abN };
  }
  void failStreak; void n;   // 旧 failStreak 面废用保留形（规则删·字段留向后兼容）
  return null;
}

export interface FlagEdge {
  from: FlagState;
  to: FlagState;
  auto: boolean;                            // true=程序自动边 / false=人机环边（CEO/COS 批准）
  edge: 'E1_prod_low' | 'E2_test_stuck' | 'E3_debug_back' | 'E4_manual' | 'E5_test_high' | 'E6_sunday';
  reason: string;
}

/**
 * 六边转换判定（CTO 卷 §三）：
 *  E1 prod ≤95 → test（自动回退）  E2 test 8 轮未回 >95 → debug（自动）
 *  E3 debug 联审融合 → test（人机环）  E4 CEO/COS 手动 → test（setFlag 面·本函数不算）
 *  E5 test >95 → prod（自动·既有 EXIT_GATE 边保留）  E6 prod 周日迁移（cron 面·非本函数域）
 * 骨架期：本函数只判读不执行（runLoop 接线=log 面·flag 写面仍走 setFlag fail-closed）。
 */
export function nextFlagEdge(current: FlagState, s: FlagSignals): FlagEdge | null {
  // DP-027 ⓐ：双对象均值（单 side aggregate.average 已废止·不再作判据）
  const avgA = s.avgA ?? null;
  const avgB = s.avgB ?? null;
  const bothLow = avgA !== null && avgB !== null && avgA <= EXIT_GATE && avgB <= EXIT_GATE;
  const bothHigh = avgA !== null && avgB !== null && avgA > EXIT_GATE && avgB > EXIT_GATE;
  if (current === 'prod' && bothLow) {
    return { from: 'prod', to: 'test', auto: true, edge: 'E1_prod_low',
      reason: `prod dual-avg (a=${avgA}, b=${avgB}) both <= ${EXIT_GATE} -> auto fallback to test` };
  }
  if (current === 'test' && bothLow && (s.roundsSinceFlag ?? 0) >= 8) {
    return { from: 'test', to: 'debug', auto: true, edge: 'E2_test_stuck',
      reason: `test dual-avg both <= ${EXIT_GATE} for ${s.roundsSinceFlag} rounds >= 8 -> debug (7-seat joint review)` };
  }
  if (current === 'debug' && s.opinionsFused) {
    return { from: 'debug', to: 'test', auto: false, edge: 'E3_debug_back',
      reason: 'debug opinions fused (human-loop) -> back to test' };
  }
  if (current === 'test' && bothHigh) {
    return { from: 'test', to: 'prod', auto: true, edge: 'E5_test_high',
      reason: `test dual-avg (a=${avgA}, b=${avgB}) both > ${EXIT_GATE} -> prod (existing EXIT_GATE edge)` };
  }
  return null;
}

/**
 * P4 批准权分配（CEO④ 勘正形·CTO 对齐结论 2026-11-21）：`charter_approval` 字段按态分配——
 * debug 态任务书=CEO 批 / test+prod 态=COS 代批（approver 枚举 CEO|COS）。
 * 自动拾取链启用：**直接启用（CEO 决议戊 2026-11-21）**——旧口径「P6 收口后」已作废（CTO 勘正）。
 */
export function flagApprovalOwner(edge: FlagEdge): 'CEO' | 'COS' {
  return edge.to === 'debug' || edge.edge === 'E3_debug_back' ? 'CEO' : 'COS';
}

/** flag.json 卷面（D1 §二·切换权=CEO 令 authority_ref fail-closed 无 ref=拒绝） */
export interface FlagVolume {
  flag: FlagState;
  authority_ref?: string | null;           // 手动切换必载·EXIT≥95 程序边 ref=run
  switched_at?: string | null;
}

/** runner 状态卷面（round-queue/state/runner-state.json） */
export interface RunnerState {
  // A 件（CTO 设计稿 99d8c1343 §一·CEO 批 2026-11-24）：round_count=累计运行轮次（统计域·永不重置·含 debug/resume）·不再做 FUSE 判据；
  // FUSE 判据改 test_consecutive_rounds（test 态连续进化计数·退出/回 test 与点火新窗清 0）。
  round_count: number;                     // 累计运行轮次（统计域·永不重置）
  /** A 件：test 态连续进化计数（FUSE 判据域·缺省 0） */
  test_consecutive_rounds?: number;
  // ── #16 / DP-20261123-009 runId 贯穿 round 层（CTO 技术形卷 e9fb4dddc §三.1·2026-11-23）──
  // runId 根=COS 签发（launcher 外部注入式）·链层已有·本字段补轮层持久化（恢复锚/回执归属/trend 关联）。
  run_id?: string | null;
  fuse_marker?: boolean;                   // 熔断停候 CEO（fuse.marker+pending 冻结）
  resume_stage?: number | null;            // 续跑边（pending-retry 轮→下轮 resumeStage=7）
  // ── P4 状态机载体扩展（CTO 7c389cac3 §三·状态载体=runner-state 扩展）──
  flag_state?: FlagState | null;           // 现态快照（真源=flag.json·本字段=轮历史侧写）
  flag_since_round?: number | null;        // 自上次 flag 切换起的轮序（E2 的 8 轮判定域）
  fail_streak?: number;                    // §七（af3575af5）：连续失败轮数（test→debug 判据）
  // binding_weak/mount_form 于规范 v1.1 退役（TC@1bc7098·指纹=唯一绑定·宽容面删）
  // DP-057b（接线步·施工守卫回退面）：施工致败计数/待回退态（连续两次致败=停施工步转 debug）
  build_fail_streak?: number;              // 连续施工致败计数（回退不计入熔断轮次但要计数〔§4〕）
  build_rollback_pending?: boolean;        // 上轮施工待回退（未消化不叠新施工〔触发三条件③〕）
  last_build_branch?: string | null;       // 最近施工分支（回退一代定位锚）
  last_build_base?: string | null;         // 施工前基线（回退引擎定位锚·复核修2——运行期一直有赋值/读取·接口此前未声明=tsc 类型沉默实锚）
  last_build_adopt?: boolean | null;       // 分支产出时采纳态（回退门控比对·CTO ④——同上补声明）
  last_build_round?: number | null;        // DP-058-1 补③：候选产出轮（审计锚·清零判定不比较〔CTO 补勘正二〕）
  build_wait_rounds?: number | null;       // DP-058-1 补②（r7 形）：字段 retired=置 null 释放形（waiting 取消·CTO 02:28 改判）
  prev_joint_avg?: number | null;          // 上一轮联审两对象均分（回退引擎回落判定基准）
  evolve_attempts?: number;                // DP-014-1（P2）：进化尝试次数（test 态每次施工+1·回 prod/debug→test 清零·≠fail_streak）
  /** b 修（CTO 2026-12-01 18:22 施工单·CEO 令）：状态转换延后——联审判出的转态只存 pending·
   *  下一轮起始应用（setFlag+journal state_transition_applied）→本轮施工步可达。 */
  pending_state_transition?: { from: FlagState; to: FlagState; rule: string; basis: (number | null)[]; ab_n?: number } | null;
  /** S7-ab 修（CTO 施工单②）：连续「a/b 未双>95」轮数（直取 joint-review·不跨层）。 */
  test_no_high_streak?: number;
  /** N 落实形（CTO 21:47）：上线资格——首次转态到 prod 置 true·永久（N=8）；false/缺=N=2（测试期）。 */
  online_qualified?: boolean;
  // P4 批准权载体（CTO 卷 be7afadff §二·CEO 决议戊）：进化意见书（fade-001 侧称谓·CEO 12-06 裁；外包 IPD 入口形=需求说明书）派生链的审批挂载面
  pending_charter_ref?: string | null;     // 待批进化意见书引用（派生生成后挂载）
  // DP-014 守卫双修（CTO 规格 2026-11-23）：pending 所属 runId（跨 run 判重锚·旧 run 残留不挡新联审）
  charter_run_id?: string | null;
  /** DP-030（CTO 急修·一纸一轮）：裁决件消费戳 `<run_id>:<round_count>` */
  ruling_consumed_ref?: string | null;
  // charter_approval 值表登记（CTO 附注 2026-11-21·防枚举漂散·照 rubric_defect 先例）：
  //   null = 未派生（无待批进化意见书）· 'CEO'/'COS' = 待批态（属主名·钩子写入）
  //   'APPROVED_CEO'/'APPROVED_COS' = 已批态（挂载 choreography 后更新·拾取面可见）
  charter_approval?: 'CEO' | 'COS' | 'APPROVED_CEO' | 'APPROVED_COS' | null;
  /** 暂存成束送达态（成束 git push 结果·下轮重试消费面·挂载/施工核对锚） */
  charter_staging_delivered?: boolean | null;
  round_history?: Array<{ round: number; average?: number | null; flag?: FlagState | null; at?: string }> | null;
}

/** 一轮链跑结果（chain runner 适配位·节 4 spawn 七席接装） */
export interface RunResult {
  ok: boolean;
  run_dir: string;
  aggregate: { average?: number; verdict?: 'loop_exit' | 'continue' | string };
  err?: string;
  /** charter 1/2/5（CTO spec）：段门拒绝时的段名（可诊断·stop-on-non-pass） */
  failed_stage?: string;
}

export interface ChainRunner {
  run(params: RoundParams, resumeStage: number | null): Promise<RunResult>;
}

export interface RoundParams {
  run_id: string;
  /** CTO 2026-12-06 14:50 治三件（CEO 质疑缺口）：--re-verify 只读复验形（不产新件/不覆待批） */
  re_verify?: boolean;
  /** --re-verify/新 run 的修件锚（无锚=拒·re_verify_fix_ref_missing） */
  fix_ref?: string;
  [k: string]: unknown;
}

/** D6 gate 接线出参面（activation_gate.py --checks-json 出参·白名单投影） */
export interface ActivationVerdict {
  ok: boolean;
  gate: 'ready' | 'blocked';
  unmet?: string[];
  first_round_pending?: { state: 'stop' | 'released'; authority_ref?: string | null; brief?: Record<string, unknown> } | null;
  switch_announce?: Record<string, unknown> | null;
}

export interface RoundRunnerIo {
  /** 状态卷根（round-queue/）——注入面（白盒 tmp 形·产线=TriRMC 仓根 round-queue/） */
  queueRoot: string;
  /** D6 gate 判读（子进程 CLI·TC 检出路径注入——产线=/srv/fleet/TriCompany·929 现位） */
  activationProbe?: (checks: Record<string, unknown>) => ActivationVerdict;
  /** O2 件① R3 点火闸证据采集（CTO 定形 bf5f57d82·追认承录 2e1704d17·注入形照 activationProbe
   *  先例——白盒注入形·产线=collectIgnitionEvidence 文件面采集·未注入=零闸不拦照跑） */
  ignitionProbe?: (params: RoundParams) => IgnitionEvidence;
  /** 十段链 runner（注入面·节 4 spawn 七席接装） */
  chainRunner: ChainRunner;
  /** 时刻串现查面（D-47：调用面传现查原值·件内零推算零估读） */
  nowIso: () => string;
}

// ── 状态 IO（白名单投影形·D-46：零密值字段零原始卷 dump） ──────────────

export function readFlag(io: RoundRunnerIo): FlagVolume {
  const p = path.join(io.queueRoot, 'state', 'flag.json');
  // DP-038/T4（任务书 v2·CEO 批 2026-11-24）：缺省=**debug**（M3-v2 门控起点）——
  // 原「缺省=test 直进形」注释废（D1 §二缺省面修订）；历史 test 态语义冻结（resume9-12 不回改·文档注）
  if (!existsSync(p)) return { flag: 'debug' };
  const vol = JSON.parse(readFileSync(p, 'utf8')) as FlagVolume;
  // P4 四态域（CTO 7c389cac3 §三）：prod/test/debug/joint_review（joint_review=debug 执行子态）
  if (vol.flag !== 'debug' && vol.flag !== 'test' && vol.flag !== 'prod' && vol.flag !== 'joint_review') {
    throw new Error(`flag.json flag 值出四态域: ${String(vol.flag)}`);
  }
  return vol;
}

/** DP-038/T4 ②：首轮 state 建立**显式写** flag.json(debug)（不依赖 readFlag 缺省直进）——
 *  缺文件才写=迁移兼容（③旧 state/queue 无 flag→补 debug 缺省·既有 state 零改）。 */
export function ensureFlagInit(io: RoundRunnerIo): void {
  const p = path.join(io.queueRoot, 'state', 'flag.json');
  if (existsSync(p)) return;
  const dir = path.join(io.queueRoot, 'state');
  mkdirSync(dir, { recursive: true });
  const vol: FlagVolume = { flag: 'debug', authority_ref: 'init:default-debug (DP-038/T4)',
                            switched_at: io.nowIso() };
  writeFileSync(p, JSON.stringify(vol, null, 2) + String.fromCharCode(10), 'utf8');
}

/** set_flag（D1 §二：手动切换必载 authority_ref 无 ref=拒绝 fail-closed·EXIT≥95 程序边=唯一自动写面） */
export function setFlag(io: RoundRunnerIo, flag: FlagState, authorityRef: string | null,
                        st?: RunnerState): void {
  if (authorityRef === null || !String(authorityRef).trim()) {
    throw new Error('set_flag 拒绝：authority_ref 必载（CEO 切换权 fail-closed·无 ref=拒绝）');
  }
  const dir = path.join(io.queueRoot, 'state');
  mkdirSync(dir, { recursive: true });
  const vol: FlagVolume = { flag, authority_ref: String(authorityRef), switched_at: io.nowIso() };
  writeFileSync(path.join(dir, 'flag.json'), JSON.stringify(vol, null, 2) + '\n', 'utf8');
  // A 件 ③b/⑤（CTO 2026-11-24 补·DCA 首案）：转 test（E2 真路径）=新连续周期——清计数并持久化
  if (st && flag === 'test') {
    st.test_consecutive_rounds = 0;
    writeRunnerState(io, st);
  }
}

export function readRunnerState(io: RoundRunnerIo): RunnerState {
  const p = path.join(io.queueRoot, 'state', 'runner-state.json');
  if (!existsSync(p)) return { round_count: 0, resume_stage: null, run_id: null };
  return JSON.parse(readFileSync(p, 'utf8')) as RunnerState;
}

export function writeRunnerState(io: RoundRunnerIo, st: RunnerState): void {
  const dir = path.join(io.queueRoot, 'state');
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, 'runner-state.json'), JSON.stringify(st, null, 2) + '\n', 'utf8');
}

// ── D6 gate 接线（起跑前置检查位·子进程 CLI 调 TC 检出） ────────────────

export interface GateProbePaths {
  /** TC 检出根（产线=/srv/fleet/TriCompany·929 现位·河源 blob 全等已钉 D7 验证段） */
  triCompanyRoot: string;
  pythonBin?: string;                      // 缺省 python3
}

/**
 * check_activation 子进程 CLI 探（施工选定形候 CTO 终审注）。
 * 判据采集位=调用面（值席/runner 起跑前采集 A1-A4）——本面只喂入+读出参零判读。
 */
export function probeActivationGate(paths: GateProbePaths, checks: Record<string, unknown>): ActivationVerdict {
  const py = paths.pythonBin ?? 'python3';
  const gateScript = path.join(paths.triCompanyRoot, 'runtime', 'cognition', 'activation_gate.py');
  const out = execFileSync(py, [gateScript, '--checks-json', JSON.stringify(checks)], {
    encoding: 'utf8',
    timeout: 30_000,
  });
  return JSON.parse(out) as ActivationVerdict;
}

// ── O2 件① R3 点火闸·证据采集薄壳（CTO 定形 bf5f57d82+追认承录 2e1704d17） ──

/** 件③ feed 输入锚（rc.3 点火 charter/manifest input 段引用形·RoundParams.input_anchor 窄化目标） */
export interface InputAnchor { path: string; sha256: string; }

export interface IgnitionCollectOpts {
  /** rev-parse 回落形锚（CTO 追认③·显式锚 ref 优先——缺省双双=HEAD）
   *  如实注：manifest 家族活体无 commit 锚（fe2b rc.1 实锚·勘定卷 bb11bc80c）→现行恒走回落形 */
  baseRev?: string;
  headRev?: string;
  /** rev-parse 注入面（白盒 tmp 形·产线缺省=execFileSync git rev-parse） */
  revParse?: (ref: string) => string;
}

/**
 * IgnitionEvidence 四字段采集（文件面薄壳·照 ipd_bridge.ts 头注「env/文件面薄壳由调用方
 * （round_runner）注入」自述形·纯函数判定零改照守）：
 *   base/head = manifest.json base_commit/head_commit 字段优先（确定性）·缺→rev-parse 回落（如实注）；
 *   closeout_ready = close-acceptance.json 存在 && manifest.run_state==='ok'
 *     （CTO 追认①·活体勘定 close-acceptance 无 ready 状态字段→对表合取形）；
 *   ceo_approved = ceo-ruling.json 存在 && decision==='approved'
 *     （decision 主键名·round_runner L2247 CTO 键名 drift 勘正承录对齐）。
 * 零抛形：卷面缺/坏=对应字段如实 false/空——拒形交 ignitionGate 纯函数判·采集面零阻断。
 */
export function collectIgnitionEvidence(runDir: string, opts: IgnitionCollectOpts = {}): IgnitionEvidence {
  let manifest: Record<string, unknown> = {};
  try {
    manifest = JSON.parse(readFileSync(path.join(runDir, 'manifest.json'), 'utf8')) as Record<string, unknown>;
  } catch { /* 缺/坏=空形如实 */ }
  let base_commit = typeof manifest.base_commit === 'string' ? manifest.base_commit : '';
  let head_commit = typeof manifest.head_commit === 'string' ? manifest.head_commit : '';
  if (!base_commit || !head_commit) {
    // 回落 rev-parse（CTO 追认③·定形「缺失回落 rev-parse 并如实注」）
    const rp = opts.revParse ?? ((ref: string) =>
      execFileSync('git', ['rev-parse', ref], { encoding: 'utf8' }).trim());
    try {
      base_commit = base_commit || rp(opts.baseRev ?? 'HEAD');
      head_commit = head_commit || rp(opts.headRev ?? 'HEAD');
    } catch { /* rev-parse 败=空·gate 拒形承 */ }
  }
  const closeout_ready = existsSync(path.join(runDir, 'close-acceptance.json'))
    && String(manifest.run_state ?? '') === 'ok';
  let ceo_approved = false;
  try {
    const ruling = JSON.parse(readFileSync(path.join(runDir, 'ceo-ruling.json'), 'utf8')) as Record<string, unknown>;
    ceo_approved = String(ruling.decision ?? '') === 'approved';
  } catch { /* 缺/坏=false 如实 */ }
  return { base_commit, head_commit, closeout_ready, ceo_approved };
}

// ── loop 引擎本体（D1 §一 while 体照铸） ──────────────────────────────

export interface LoopExitReason {
  kind: 'prod' | 'fuse' | 'failed' | 'first_round_pending';
  detail: string;                          // 白名单投影面（D-46：零密值零原始 payload dump）
}

export interface LoopOutcome {
  exit: LoopExitReason | null;             // null=非终出局（保留扩展）
  rounds_run: number;
  final_state: RunnerState;
  /** DP-037/T5（任务书 v2）：已尝试轮数（含未完成即失败的当前轮）——上报面区分 rounds_run */
  rounds_started: number;
}

/**
 * loop 引擎宿主（D1 §一主形）：点火后单进程自主迭代——
 * 状态机四支（225 款二）：debug=体内候裁决／test=直进／EXIT≥95=break+flag→prod／8 轮 FUSE=break 熔断。
 * prod 不入本循环（点火面拦截→单轮直走形·调用面守）。
 */
// ── DP-第二轮 C5 门族（任务书 v1.4 C5 行·kickoff 2026-12-07·可测形模块级抽函数）──

/** C5②（run_state 单源·manifest/close/notify 三账同源）：权威=close.json#run_state（TC 权威
 *  判定·七席门族）；manifest（close_cli 落）与 notify_done.json（notify 段·缺席=skipped 合法形）
 *  须同值（close 侧 'succeeded'=manifest 侧 'ok' 同语义归一）；divergent=拒因具名。零 throw。 */
export function runStateTriSource(runDir: string): {
  ok: boolean; close: string | null; manifest: string | null; notify: string | null; reason?: string;
} {
  const readRs = (f: string): string | null => {
    try {
      const d = JSON.parse(readFileSync(path.join(runDir, f), 'utf8')) as Record<string, unknown>;
      const v = d.run_state;
      return v === undefined || v === null ? null : String(v);
    } catch { return null; }
  };
  try {
    const norm = (v: string | null): string | null => (v === 'succeeded' ? 'ok' : v);
    const close = norm(readRs('close.json'));
    const manifest = norm(readRs('manifest.json'));
    const notify = norm(readRs('notify_done.json'));
    const cmp = [manifest, notify].filter((v) => v !== null);
    if (close !== null && cmp.length > 0 && cmp.some((v) => v !== close)) {
      return { ok: false, close, manifest, notify,
        reason: `run_state_tri_source_divergent: close=${close} manifest=${manifest} notify=${notify}（C5② 单源拒）` };
    }
    if (close === null && (manifest !== null || notify !== null)) {
      return { ok: false, close, manifest, notify,
        reason: 'run_state_tri_source_divergent: 权威卷 close.json 缺而后续账在（C5② 单源拒）' };
    }
    return { ok: true, close, manifest, notify };
  } catch (e) {
    return { ok: false, close: null, manifest: null, notify: null,
      reason: `tri-source read error: ${e instanceof Error ? e.message : String(e)}` };
  }
}

/** C5③（P9 retry 字段面·loop 侧）：轮失败分级（拒因具名·err 尾判·零 throw）。 */
export function classifyRoundFailure(run: { err?: string; failed_stage?: string }): string {
  const e = String(run.err ?? '');
  if (run.failed_stage) return 'stage_fail';
  if (/partial/.test(e)) return 'run_state_partial';
  if (/门拒|gate/i.test(e)) return 'gate_fail';
  if (/rc=3|halt_pending/.test(e)) return 'halt_pending_ruling';
  if (/timeout|ETIMEDOUT/i.test(e)) return 'timeout';
  return 'stage_fail';
}

/** C5⑥（rc.2 前置⑧·runner-state 归零）：防 r12 遗留假熔断——归零域=熔断/续跑/连败/
 *  施工回退/进化计数/pending 转态/消费戳 ref；round_count=统计域**永不重置**（A 件）；
 *  pending_charter_ref/charter_run_id 跨归零保留（候裁件保全·C5① 分判面）。flag_state 照
 *  flag.json 真源重读。journal runner_state_reset 留痕（runDir 载时）。 */
export function resetRunnerState(io: RoundRunnerIo, st: RunnerState, reason: string, runDir?: string): RunnerState {
  const zeroed: string[] = [];
  const z = (k: keyof RunnerState, v: unknown): void => {
    if (st[k] !== v) { zeroed.push(String(k)); (st as unknown as Record<string, unknown>)[k] = v; }
  };
  z('fuse_marker', false);
  z('resume_stage', null);
  z('fail_streak', 0);
  z('test_consecutive_rounds', 0);
  z('test_no_high_streak', 0);
  z('evolve_attempts', 0);
  z('build_fail_streak', 0);
  z('build_rollback_pending', false);
  z('build_wait_rounds', null);
  z('pending_state_transition', null);
  z('ruling_consumed_ref', null);
  try { st.flag_state = readFlag(io).flag; } catch { /* flag 读败=face 留旧值（真源面零阻断） */ }
  writeRunnerState(io, st);
  if (runDir) {
    appendStateJournal(runDir, { event: 'runner_state_reset', zeroed, reason,
      round_count_kept: st.round_count });
  }
  return st;
}

/** DP-第二轮 C6（kickoff 2026-12-07·P10 CFO 口径·点火闸实装）：cost_preauth 预授权闸——
 *  四态（missing/expired/run_id_mismatch/cap_exceeded）+cap 三面（cap_field_mismatch 坏形/
 *  cap_over_hard_limit >10 不可放大/cap_exceeded run 累计）+version_tier=prerelease 必填。
 *  mock 双免（FADE_MOCK/devmock- 前缀）=研发 mock 豁免同形。TC 侧 assert_cost_preauth 同谱
 *  （字段名统一 cap_cny·CTO 16:26 裁/CFO 21:38 认·run 累计=cost-log/mock-cost delta_cny 合计）。
 *  版本差实锚：本函数 v12-sessionid-resolve 线有形（d76de17·四态注释但 cap 同未实装）未并
 *  sg dev——本席照 kickoff spec 于 sg dev 铸形（并线时近同形低冲突）。零 throw。 */
export function checkCostPreauth(runDir: string, runId: string): { ok: boolean; code?: string; detail?: string } {
  try {
    const rid = String(runId ?? '');
    const mock = ['1', 'true', 'yes'].includes(String(process.env.FADE_MOCK ?? '').toLowerCase()) || rid.startsWith('devmock-');
    if (mock) return { ok: true, code: 'mock_exempt' };
    const fp = path.join(String(runDir ?? ''), 'cost-preauth.json');
    if (!existsSync(fp)) {
      return { ok: false, code: 'cost_preauth_missing', detail: 'cost-preauth.json 缺（预发布 run 须 CFO 预授权面）' };
    }
    let doc: Record<string, unknown>;
    try {
      doc = JSON.parse(readFileSync(fp, 'utf8')) as Record<string, unknown>;
      // CTO 2026-12-06 18:09 裁（形差假拒闭环）：兼容嵌套 {cost_preauth:{…}}/平铺两形
      const _inner = doc.cost_preauth;
      if (_inner && typeof _inner === 'object') doc = _inner as Record<string, unknown>;
    } catch {
      return { ok: false, code: 'cost_preauth_missing', detail: '预授权件不可解析' };
    }
    if (!String(doc.approved_by ?? '').trim()) {
      return { ok: false, code: 'cost_preauth_missing', detail: '预授权面 approved_by 缺' };
    }
    // C6/P10②：version_tier=prerelease 必填
    if (String(doc.version_tier ?? '').trim() !== 'prerelease') {
      return { ok: false, code: 'preauth_version_tier_missing',
        detail: `version_tier=${JSON.stringify(doc.version_tier)} ≠ prerelease（P10② 必填）` };
    }
    // CTO 2026-12-06 16:26 对齐：expired/run_id_mismatch 两态
    const exp = String(doc.expires_at ?? '').trim();
    if (exp) {
      const t = Date.parse(exp);
      if (Number.isNaN(t)) return { ok: false, code: 'cost_preauth_missing', detail: `expires_at 坏形: ${exp}` };
      if (t < Date.now()) return { ok: false, code: 'cost_preauth_expired', detail: `预授权已过期（${exp}）` };
    }
    const prid = String(doc.run_id ?? '').trim();
    if (prid && rid.trim() && prid !== rid.trim()) {
      return { ok: false, code: 'cost_preauth_run_id_mismatch', detail: `预授权 run_id=${prid} ≠ ${rid}` };
    }
    // C6/P10② cap 三面：cap_cny 坏形=cap_field_mismatch；>10=cap_over_hard_limit（clamp 不可放大）；
    // run 累计（cost-log/mock-cost delta_cny 合计·TC writer 形三键序）>cap=cap_exceeded。
    const capRaw: unknown = doc.cap_cny;
    if (capRaw !== undefined && capRaw !== null && typeof capRaw !== 'number') {
      return { ok: false, code: 'cap_field_mismatch', detail: `cap_cny=${JSON.stringify(capRaw)} 非数值（P10② cap 对齐 cap_cny）` };
    }
    const cap = Math.min(typeof capRaw === 'number' ? capRaw : 10, 10);   // ≤10 硬上限不可放大
    let total = 0;
    for (const logName of ['cost-log.jsonl', 'mock-cost.jsonl']) {
      try {
        const lp = path.join(String(runDir ?? ''), logName);
        if (!existsSync(lp)) continue;
        for (const line of readFileSync(lp, 'utf8').split('\n')) {
          if (!line.trim()) continue;
          try {
            const rec = JSON.parse(line) as Record<string, unknown>;
            const v = rec.delta_cny ?? rec.cost_cny ?? rec.cost;
            if (typeof v === 'number') total += v;
          } catch { /* 坏行零计 */ }
        }
      } catch { /* 读败零计 */ }
    }
    if (total > cap) {
      return { ok: false, code: 'cost_cap_exceeded', detail: `run 累计 ${total.toFixed(4)} CNY > 上限 ${cap.toFixed(2)}（即停等批）` };
    }
    return { ok: true, code: 'ok' };
  } catch (e) {
    return { ok: false, code: 'cost_preauth_missing', detail: `checkCostPreauth 异常: ${e instanceof Error ? e.message : String(e)}` };
  }
}
// ── v12 并线增量（mrg-1·COS+COO 联署·kickoff 20261207-v12-merge-w62）： ──
// 三笔高冲突语义归一=C6 后铸为准（checkCostPreauth 上方 C6 形·cap 实装+version_tier 面
// +四态/嵌套解包全含=v12 三笔〔173a424/de586b4/d76de17〕增量语义已吸收）；本段=v12 增量
// 函数（interlockExitCode 治三件②锚+checkPendingCharterInterlock 联锁/作废件 skip/mock 双免
// /TMV 判据·两笔中冲突手工+四笔低机械归此）。

/**
 * CTO 2026-12-06 14:50 治三件（CEO 质疑缺口）①联锁②锚：
 * 扫 <run-dir>/charter-staging/<RID>/charter-*.json——未签（signed 缺/0/false/空）且非 --re-verify
 * 放行→拒启动 ignite_refused_pending_charter（exit 4 映射在调用面）；--re-verify 须带 --fix-ref
 * （无锚=拒 re_verify_fix_ref_missing）。坏件=未签面保守（fail-closed）。
 */
/** CTO 2026-12-06 15:01 修（负例自测）：联锁拒绝→exit 4 判据纯函数（ignite 面消费）——
 *  refused 分支须显式退出码 4（拒读打印 ✓ 但 exit=0 非 fail-closed）。 */
export function interlockExitCode(exit: LoopExitReason | null | undefined): number {
  const d = String((exit as { detail?: string } | null)?.detail ?? '');
  if (exit && exit.kind === 'failed'
      && (d.startsWith('ignite_refused_pending_charter') || d.startsWith('re_verify_fix_ref_missing'))) {
    return 4;
  }
  return 0;
}


/** CTO 2026-12-06 7008b0559 §二（成本门·正式·FSD 实施）：run 启动面 cost_preauth 前置断言——
 *  预发布（非 mock）run 无 <run-dir>/cost-preauth.json（approved_by 缺）=blocked cost_preauth_missing；
 *  mock run（env FADE_MOCK=1 或 run_id devmock- 前缀）免（两账隔离族形）。 */


export function checkPendingCharterInterlock(params: {
  runDir?: string; run_id?: string; re_verify?: boolean; fix_ref?: string; tmvRoot?: string; toWeek?: string;
}): { blocked: boolean; code?: string; detail?: string; pending_files?: string[] } {
  const runDir = String(params.runDir ?? '');
  if (params.re_verify && !String(params.fix_ref ?? '').trim()) {
    return { blocked: true, code: 're_verify_fix_ref_missing',
      detail: '--re-verify 须带 --fix-ref <commit>（无锚=拒）' };
  }
  // CTO 14:55：判据位已移 TMV 面——runDir 不再参与扫描（保留参面兼容调用）
  // CTO 2026-12-06 14:55 判据位修：charter 成束落位=**TMV 仓面**（原 <run-dir>/charter-staging 恒空=放行漏拦）
  const _tmv = String(params.tmvRoot ?? '');
  const _tw = String(params.toWeek ?? '');
  let stagingRoot = '';
  if (_tmv && _tw) {
    const _op = path.join(_tmv, 'docs', 'workflow', 'operating-records');
    const _wk = resolveWeekDir(_op, _tw).week;
    if (_wk) stagingRoot = path.join(_op, _wk, 'charter-staging');
  }
  // CTO 2026-12-06 16:27 裁：研发 mock 双免（与 cost_preauth mock_exempt 同形）——run-id devmock-
  // 前缀/manifest.mock/FADE_MOCK=1→联锁 skip（mock run 不产真 charter·dev-stage artifact 语义）+journal
  const _rid0 = String(params.run_id ?? '');
  const _envMock0 = ['1', 'true', 'yes'].includes(String(process.env.FADE_MOCK ?? '').toLowerCase());
  let _manMock0 = false;
  try {
    const _mf0 = path.join(String(params.runDir ?? ''), 'version-manifest.json');
    if (existsSync(_mf0)) _manMock0 = JSON.parse(readFileSync(_mf0, 'utf8')).mock === true;
  } catch { _manMock0 = false; }
  if (_rid0.startsWith('devmock-') || _envMock0 || _manMock0) {
    appendStateJournal(String(params.runDir ?? ''), { event: 'charter_mock_skipped', run_id: _rid0 });
    return { blocked: false, code: 'charter_mock_skipped' };
  }
  if (!stagingRoot) return { blocked: false };   // 两表面缺=零待批（放行照前）
  const pend: string[] = [];
  try {
    for (const rid of readdirSync(stagingRoot)) {
      const rd2 = path.join(stagingRoot, rid);
      let names: string[] = [];
      try { names = readdirSync(rd2); } catch { continue; }
      for (const fn2 of names) {
        if (!/^charter-.*\.json$/.test(fn2)) continue;
        // CTO 2026-12-06 16:24 裁（保留扫描面·skip 判据）：同目录 INVALIDATED-dev-stage-artifact.md（or
        // INVALIDATED-*.md 无效标记面）存在→该件作废 skip（非有效 pending·journal 留痕不静默）；无标记→仍拒
        let _invalidated = false;
        try {
          _invalidated = names.some((n2) => /^INVALIDATED-.*\.md$/.test(n2));
        } catch { _invalidated = false; }
        if (_invalidated) {
          appendStateJournal(runDir, { event: 'charter_invalidated_skipped', file: fn2, rid });
          continue;
        }
        const fp = path.join(rd2, fn2);
        try {
          const doc = JSON.parse(readFileSync(fp, 'utf8')) as Record<string, unknown>;
          // CTO 2026-12-06 17:14 裁（mock 产物隔离·双保险）：mock:true 水印件 skip（不触联锁）
          if (doc.mock === true) continue;
          const sv = doc.signed;
          const isSigned = !(sv === undefined || sv === null || sv === 0 || sv === '0'
            || sv === false || sv === '');
          if (!isSigned) pend.push(fp);
        } catch { pend.push(fp); }
      }
    }
  } catch { /* 目录缺=零待批 */ }
  if (pend.length && !params.re_verify) {
    return { blocked: true, code: 'ignite_refused_pending_charter',
      detail: '待批件未签 ' + pend.length + ' 件——候 CEO 签批 or --re-verify（须 --fix-ref）',
      pending_files: pend.slice(0, 3) };
  }
  return { blocked: false };

}

export async function runLoop(io: RoundRunnerIo, ignite: { params: RoundParams; checks?: Record<string, unknown> }): Promise<LoopOutcome> {
  ensureFlagInit(io);   // DP-038/T4 ②：初始化断言（首轮显式写 debug·缺省不再承担直进面）
  // CTO 2026-12-06 14:50 治三件（CEO 质疑缺口）：启动联锁——待批未签→拒启动（--re-verify 例外须 --fix-ref）
  const _ilock = checkPendingCharterInterlock({ runDir: String(ignite.params.runDir ?? ''), run_id: String(ignite.params.run_id ?? ''), re_verify: ignite.params.re_verify, fix_ref: ignite.params.fix_ref, tmvRoot: String(ignite.params.tmvRoot ?? ''), toWeek: String(ignite.params.toWeek ?? '') });
  if (_ilock.blocked) {
    return { exit: { kind: 'failed', detail: `${_ilock.code}: ${_ilock.detail ?? ''}` }, rounds_run: 0,
      final_state: readRunnerState(io), rounds_started: 0 };
  }
  const flagVol = readFlag(io);
  if (flagVol.flag === 'prod') {
    throw new Error('prod 不入 loop（点火面拦截→单轮直走形·D1 §一 prod 分支）');
  }
  const st = readRunnerState(io);
  let rounds = 0;
  let roundsStarted = 0;   // DP-037/T5：尝试轮计数（轮首+1·失败轮计入·上报面）
  let params = ignite.params;
  // #16（DP-009·CTO e9fb4dddc）：链层 runId 注入轮态（老 state 无此字段=宽容补写·随既有 writeRunnerState 落盘）
  st.run_id = (params.run_id as string | undefined) ?? null;
  // DP-第二轮 C5⑥（rc.2 前置⑧·任务书 C5 行）：runner-state 归零——防 r12 遗留假熔断。
  // params.reset_runner_state=true → 点火一次性归零（round_count 统计域永不重置·A 件；
  // 候裁件 ref 保全）·用毕清键（零重复归零）。独立 queue-root 注入面=io.queueRoot 既有形。
  if (params.reset_runner_state === true) {
    try { resetRunnerState(io, st, 'rc2-前置⑧ runner-state 归零（reset_runner_state·防 r12 遗留假熔断）',
      String(params.runDir ?? '')); } catch { /* 归零面零阻断 */ }
    params.reset_runner_state = false;
  }
  // DP-第二轮 C6（点火闸实装·P10 CFO 口径）：cost_preauth 预授权闸——**test 态（预发布）才闸**
  // （preauth 件 version_tier=prerelease 面=预发布 run 语义·P10②；debug=研发面零闸·零新闸面破既有）；
  // 红=拒点火 fail-closed（cap_exceeded 分支·run 累计>cap→拒·≤10 硬上限不可放大；mock 双免同形）。
  // 回退锚 env FADE_COST_PREAUTH_GATE=0（照 chainGateStrict 回退锚先例形）。
  if (readFlag(io).flag === 'test' && process.env.FADE_COST_PREAUTH_GATE !== '0') {
    const _cpg = checkCostPreauth(String(ignite.params.runDir ?? ''), String(ignite.params.run_id ?? ''));
    if (!_cpg.ok) {
      return {
        exit: { kind: 'failed', detail: `cost_preauth 拒点火（${_cpg.code}: ${_cpg.detail}）——C6/P10 点火闸 fail-closed` },
        rounds_run: 0,
        rounds_started: 0,
        final_state: st,
      };
    }
  }
  // A 件 ③b：点火新窗——flag≠test 清连续计数并持久化（test 窗保留续算·E2/E3 转换后已清）
  if (readFlag(io).flag !== 'test') {
    if ((st.test_consecutive_rounds ?? 0) !== 0) {
      st.test_consecutive_rounds = 0;
      writeRunnerState(io, st);   // 清写持久化（否则终态读回暖态）
    }
  }

  // 起跑前置检查位（D6 gate 接线·gate=ready 方可入轮——D7 验证段四锚承录）
  // A1-A4 状态采集喂入：采集位=调用面（值席起跑前采集）·runner 只透传零判读（勘面卷 §三.4 承）
  let gateVerdict: ActivationVerdict | null = null;
  if (io.activationProbe) {
    const v = io.activationProbe(ignite.checks ?? {});
    if (!v.ok || v.gate !== 'ready') {
      return {
        exit: { kind: 'failed', detail: `activation gate blocked（unmet=${(v.unmet ?? []).join(',')}）——起跑门闭 fail-closed` },
        rounds_run: 0,
        rounds_started: 0,
        final_state: st,
      };
    }
    gateVerdict = v;
  }

  // ── O2 件① R3 点火闸接线（CTO 定形 bf5f57d82·追认承录 2e1704d17·起跑区三闸同族位第四闸）──
  // ignitionGate 纯函数判定（ipd_bridge 本体零改·证据采集薄壳注入形照头注自述）——
  // 拒形=点火链中止+run journal 落 ignition_refused 事件（具名码照守·detail 随·fail-closed）。
  // 件③ feed 锚（rc.3 input 段引用束 sha256 字节级对表·漂移拒具名码）+rc.2 参考注（只注不入
  // input 对象·BOD 令如实注参考面）同域接线。
  if (io.ignitionProbe) {
    const _ev = io.ignitionProbe(params);
    const _g = ignitionGate(_ev);
    if (!_g.ok) {
      appendStateJournal(String(params.runDir ?? ''), { event: 'ignition_refused', code: _g.code, detail: _g.detail });
      return { exit: { kind: 'failed', detail: `ignition refused（${_g.code}: ${_g.detail}）——R3 点火闸 fail-closed` },
        rounds_run: 0, rounds_started: 0, final_state: st };
    }
    // 件③ feed 锚校验（input_anchor 显式带时·sha256 字节级对表——校验锚非密值·全值入 journal 对表可读）
    const _ia = params.input_anchor as InputAnchor | undefined;
    if (_ia && typeof _ia === 'object' && typeof _ia.path === 'string' && typeof _ia.sha256 === 'string') {
      let _actual = '';
      try { _actual = createHash('sha256').update(readFileSync(_ia.path)).digest('hex'); } catch { /* 读败=漂移拒形 */ }
      if (_actual !== _ia.sha256) {
        const _d = `input 锚漂移（expect=${_ia.sha256} actual=${_actual || '∅'} path=${_ia.path}）`;
        appendStateJournal(String(params.runDir ?? ''), { event: 'ignition_refused', code: 'ignition_refused_input_anchor_mismatch', detail: _d });
        return { exit: { kind: 'failed', detail: `ignition refused（ignition_refused_input_anchor_mismatch: ${_d}）——件③ feed 校验 fail-closed` },
          rounds_run: 0, rounds_started: 0, final_state: st };
      }
    }
    // rc.2 两席意见参考注（只注不入 input 对象·journal 注记面·BOD 令如实注）
    if (typeof params.rc2_ref_note === 'string' && params.rc2_ref_note.trim()) {
      appendStateJournal(String(params.runDir ?? ''), { event: 'rc2_ref_note', note: params.rc2_ref_note.slice(0, 300) });
    }
  }

  // 首轮知情停点消费面（resume_stage 续跑边·pending-retry 轮下轮=--resume-stage 7 形）
  const resumeStage = st.resume_stage ?? null;

  let _returnConsumed = false;
  for (;;) { // while True（D1 §一）
    // ── 债①（CTO 2025-12-02 05:07 增量单·§一.3-3 机械形）：回给程序点承载面──────────────
    // 起跑前断言：runDir/closeout.json（COS 收口产物）存在且 overall=ready → 断言候选三件齐
    // （candidate_branch/base_sha/run_id）——缺=拒点火 fail-closed+journal candidate_three_missing。
    // 通过+首次消费 → flag==='test' 时 evolve_attempts+1+journal evolve_attempt（原 loop 内
    // built 面语义复原·防 8 次上限规则静默退化）。_returnConsumed 保同 run 内幂等。
    // D-1 修（PM 2026-12-02 05:15 裁·到期关）：消费戳**落盘**（runDir/.return-point-consumed.json·
    // 一纸一轮戳形）——跨 run 崩溃重启不记忆=内存态缺陷→evolve 虚高→8 次上限提前熔断（N=2 敏感）。
    // 戳命中（candidate_branch 同）=已消费→skip；未命中且 closeout ready→断言+消费+写戳。
    const _stampPath = path.join(String(params.runDir ?? ''), '.return-point-consumed.json');
    if (!_returnConsumed) {
      const _coPath = path.join(String(params.runDir ?? ''), 'closeout.json');
      if (existsSync(_coPath)) {
        try {
          const _co = JSON.parse(readFileSync(_coPath, 'utf8')) as Record<string, unknown>;
          if (String(_co.overall ?? '') === 'ready') {
            _returnConsumed = true;
            let _alreadyDone = false;
            // D-1：戳先判后写（命中同 candidate_branch=已消费 skip）
            try {
              if (existsSync(_stampPath)) {
                const _st = JSON.parse(readFileSync(_stampPath, 'utf8')) as Record<string, unknown>;
                if (String(_st.candidate_branch ?? '') === String(((_co.candidate ?? {}) as Record<string, unknown>).candidate_branch ?? '')) {
                  _returnConsumed = true;
                  _alreadyDone = true;
                  appendStateJournal(String(params.runDir ?? ''), { event: 'return_point_already_consumed', candidate_branch: _st.candidate_branch ?? null });
                }
              }
            } catch { /* 戳读败零阻断 */ }
            if (_alreadyDone) { /* 已消费：跳过断言/计数（D-1） */ } else {
            const _cand = ((_co.candidate ?? {}) as Record<string, unknown>);
            const _three = [String(_cand.candidate_branch ?? ''), String(_cand.base_sha ?? ''), String(_cand.run_id ?? '')];
            if (_three.some((v) => !v)) {
              appendStateJournal(String(params.runDir ?? ''), { event: 'candidate_three_missing', candidate: _cand });
              return { exit: { kind: 'failed', detail: 'candidate_three_missing（回给程序点三件不齐·拒点火 fail-closed）' }, rounds_run: rounds, rounds_started: roundsStarted, final_state: st };
            }
            if (readFlag(io).flag === 'test') {
              const _from = st.evolve_attempts ?? 0;
              st.evolve_attempts = _from + 1;
              appendStateJournal(String(params.runDir ?? ''), {
                event: 'evolve_attempt', from: _from, to: st.evolve_attempts,
                attempts: st.evolve_attempts, grade: st.prev_joint_avg ?? null,
                via: 'return_point', candidate_branch: _three[0],
              });
              writeRunnerState(io, st);
            }
            appendStateJournal(String(params.runDir ?? ''), { event: 'return_point_consumed', candidate_branch: _three[0], base_sha: _three[1], run_id: _three[2] });
            try {
              writeFileSync(_stampPath, JSON.stringify({ candidate_branch: _three[0], base_sha: _three[1], run_id: _three[2], consumed_at: io.nowIso() }, null, 2) + String.fromCharCode(10), 'utf8');
            } catch { /* 戳写败零阻断（留痕不阻轮） */ }
            }   // end !_alreadyDone（D-1 消费面）
          }
        } catch { /* closeout 读败零阻断（留痕不阻轮） */ }
      }
    }
    // V2a（CTO 2026-12-01 21:26 裁·双面同写）：轮首基线对表 flag.json vs runner-state.flag_state——
    // 不等→journal state_face_divergence_baseline+**以 flag.json（值席面）为准**同步续跑
    {
      const _fv0 = readFlag(io).flag;
      if (st.flag_state && st.flag_state !== _fv0) {
        appendStateJournal(String(params.runDir ?? ''), { event: 'state_face_divergence_baseline', flag_json: _fv0, state_face: st.flag_state });
        st.flag_state = _fv0;
        writeRunnerState(io, st);
      }
    }
    // b 修（CTO 2026-12-01 18:22 施工单·CEO 令）：应用上轮 pending 转态（本轮起始·EXIT 轮不计 rounds）
    if (st.pending_state_transition) {
      const _pt = st.pending_state_transition;
      if (_pt.rule === 'S7-test-to-prod' || _pt.rule === 'S7-debug-to-test' || _pt.rule === 'S7-test-to-debug-evolve' || _pt.rule === 'S7-test-to-debug-ab') {
        st.evolve_attempts = 0;
      }
      if (_pt.to === 'prod') {
        st.test_consecutive_rounds = 0;
        if (!st.online_qualified) {   // N 落实形：deferred 应用达 prod 同置位
          st.online_qualified = true;
          appendStateJournal(String(params.runDir ?? ''), { event: 'online_qualified_earned', rule: _pt.rule, at_round: st.round_count });
        }
      }
      setFlag(io, _pt.to, `auto:s7:${_pt.rule}`, st);
      st.flag_state = _pt.to;
      st.flag_since_round = st.round_count;
      st.pending_state_transition = null;
      writeRunnerState(io, st);
      appendStateJournal(String(params.runDir ?? ''), { event: 'state_transition_applied', from: _pt.from, to: _pt.to, rule: _pt.rule, basis: _pt.basis, ab_n: _pt.ab_n ?? null });
      // V2b（CTO 21:26 裁）：应用段后断言两面相等——不等→journal+fail-closed 拒
      if (st.flag_state !== _pt.to || readFlag(io).flag !== _pt.to) {
        appendStateJournal(String(params.runDir ?? ''), { event: 'state_face_divergence_post_apply', expect: _pt.to, flag_json: readFlag(io).flag, state_face: st.flag_state });
        return { exit: { kind: 'failed', detail: `state_face_divergence_post_apply（expect=${_pt.to}）` }, rounds_run: rounds, rounds_started: roundsStarted, final_state: st };
      }
      if (_pt.to === 'prod') {
        if ((st.fail_streak ?? 0) !== 0) { st.fail_streak = 0; writeRunnerState(io, st); }
        return { exit: { kind: 'prod', detail: `EXIT(deferred ${_pt.rule})→prod` }, rounds_run: rounds, rounds_started: roundsStarted, final_state: st };
      }
    }
    roundsStarted += 1;   // DP-037/T5：每轮尝试即计
    const run = await io.chainRunner.run(params, resumeStage);   // 十段链+Skill 段程序化 spawn（节 4 接装）
    if (!run.ok) {                                               // 款三纪律：段报错停 fail-closed
      st.fail_streak = (st.fail_streak ?? 0) + 1;
      // DP-第二轮 C5③（P9 retry 字段面·loop 侧）：round_fail 事件补 retry_seq/retry_of/failure_class
      // （retry_seq=连续失败计数·retry_of=resume 链 ref·failure_class=分级拒因具名）
      appendStateJournal(String(params.runDir ?? ''), { event: 'round_fail',
        run_id: String(params.run_id ?? ''), retry_seq: st.fail_streak,
        retry_of: (resumeStage !== null ? `resume-stage-${resumeStage}` : null),
        failure_class: classifyRoundFailure(run),
        failed_stage: run.failed_stage ?? null, err_tail: String(run.err ?? '').slice(-200) });
      maybeChainFailRollback(io, st, params);
      writeRunnerState(io, st);
      return { exit: { kind: 'failed', detail: `run failed: ${run.err ?? 'unknown'}` }, rounds_run: rounds, rounds_started: roundsStarted, final_state: st };
    }
    const verdict = run.aggregate.verdict;
    // ── v7 轮末钩（CTO ce26401a9·loop 层）：十段全毕 → 七席联审（两对象）→opinions→生成器→pending ──
    const _jr = await runJointReviewHook(io, st, params);
    // ── v2.4.0 批后钩（CEO 20:39 令·形件 §一.3 交出点）：hook 返回后无条件挂载/派发——
    // 每轮执行·不依赖 debug 态（施工移 loop 外·派工即交·runLoop 并行继续）。fail-open 零阻断。
    try { await mountAndDispatch(io, st, params); } catch { /* 交接面零阻断 */ }
    // DP-014-1（P2·CTO 裁 §五段二）：EXIT 统一双维口径（a>95&&b>95）——均分 loop_exit 退役
    // （均分 95 可能 a=100/b=90 → prod→test 立刻拉回=抖动空转实锚）
    const _jGrade = (_jr && typeof _jr === 'object' && 'grade' in _jr) ? (_jr as { grade: JointGrade }).grade : null;
    const _bothHighExit = _jGrade !== null && _jGrade.a !== null && _jGrade.b !== null
      && _jGrade.a > EXIT_GATE && _jGrade.b > EXIT_GATE;
    // 兼容面（如实注·候 CTO 裁）：联审缺席（runDir 未设/联审脚本缺→grade null）时 fallback 链
    // verdict=loop_exit——真实运行联审每轮跑（runDir 恒设）→双维主导；测试/直连面无联审面
    const _exitFallback = _jGrade === null && verdict === 'loop_exit';
    // CTO 10:04 必加 B（生产面守卫）：runDir 已设（生产运行）且 grade null → 联审缺席=异常告警
    // （把「真实运行联审每轮跑」假设变成可验事实·不静默走 fallback）
    if (typeof params.runDir === 'string' && params.runDir && _jGrade === null) {
      appendStateJournal(String(params.runDir), { event: 'joint_review_absent_in_prod', verdict });
    }
    if (_exitFallback) {
      // CTO 10:04 必加 A：fallback 退出留痕（非双维退出审计可见——verdict=十段链 aggregate 判决）
      appendStateJournal(String(params.runDir ?? ''), { event: 'exit_fallback_chain_verdict', verdict });
    }
    if (_bothHighExit || _exitFallback) {                        // 双维 >95=prod（统一口径·fallback 兼容面）
      if (flagVol.flag === 'test') {
        // b 修（CTO 18:22 施工单·CEO 令）：test 态联审不立即转态——只存 pending·下轮起始应用
        // （本轮施工步可达=进化不被转产截断）
        st.pending_state_transition = { from: 'test', to: 'prod', rule: 'S7-test-to-prod', basis: [_jGrade?.a ?? null, _jGrade?.b ?? null] };
        appendStateJournal(String(params.runDir ?? ''), { event: 'state_transition_pending', from: 'test', to: 'prod', rule: 'S7-test-to-prod', ref: run.run_dir });
        writeRunnerState(io, st);
        // 不 return——继续本轮（施工步可达）
      } else {
        st.test_consecutive_rounds = 0;   // A 件 ③b：退出 test 清连续计数
        st.evolve_attempts = 0;           // DP-014-1：回 prod 清零进化计数
        setFlag(io, 'prod', `run:${run.run_dir}`);                 // 唯一程序自动边（EXIT2·sanctioned）
        // N 落实形（CTO 21:47）：首次达 prod=上线资格置位（永久·回落不取消）
        if (!st.online_qualified) {
          st.online_qualified = true;
          appendStateJournal(String(params.runDir ?? ''), { event: 'online_qualified_earned', rule: 'S7-test-to-prod', at_round: st.round_count });
        }
        if ((st.fail_streak ?? 0) !== 0) { st.fail_streak = 0; }
        writeRunnerState(io, st);
        return { exit: { kind: 'prod', detail: `EXIT dual>${EXIT_GATE}→prod（ref=${run.run_dir}）` }, rounds_run: rounds, rounds_started: roundsStarted, final_state: st };
      }
    }
    // DP-027 ⓑ（CTO 裁）：M9 FUSE 按态收窄——仅 test 态熔断；debug 不熔断（审批步 M4-v2 节流为界·如实注）；prod 不入 loop（起跑拦截既有）
    // §七⑤：人工改 state 无卷校验（runner-state.flag_state vs flag.json·violation 记 journal 零阻断）
    try {
      const _viol = stateIntegrity(st, flagVol);
      if (_viol) appendStateJournal(String(params.runDir ?? ''), { event: 'state_violation', detail: _viol });
    } catch { /* 零阻断 */ }
    if (flagVol.flag === 'test' && (st.test_consecutive_rounds ?? 0) >= FUSE_MAX_ROUNDS) {   // ①8 轮 FUSE（7→8 边界=F-2 钉）
      st.fuse_marker = true;
      writeRunnerState(io, st);                                  // 熔断停候 CEO（fuse.marker+pending 冻结）
      return { exit: { kind: 'fuse', detail: `FUSE 熔断（round_count=${st.round_count}>=${FUSE_MAX_ROUNDS}）候 CEO` }, rounds_run: rounds, rounds_started: roundsStarted, final_state: st };
    }
    // 首轮毕知情停点消费（勘面卷 §三.4 执行面：停面+呈报+候令 loop 体域随铸·preflight 节 3）
    // 放行令=令面非时面：authority_ref 在=released·无 ref=拒绝 fail-closed——放行一次非逐轮（gateVerdict 仅首轮毕查）
    if (rounds === 0 && gateVerdict?.first_round_pending) {
      const frp = gateVerdict.first_round_pending;
      const released = frp.state === 'released' && !!(frp.authority_ref && String(frp.authority_ref).trim());
      if (!released) {
        // 呈报载荷出链=白名单投影（D-46）：大白话一行+停面态声明·零原始 brief dump
        const plainLine = frp.brief && typeof frp.brief['plain_line'] === 'string' ? String(frp.brief['plain_line']) : '';
        return {
          exit: {
            kind: 'first_round_pending',
            detail: `首轮毕知情停点（state=${frp.state}·authority_ref=${frp.authority_ref ? '在' : '缺'}）——停面候 CEO 知情放行${plainLine ? `｜${plainLine}` : ''}`,
          },
          rounds_run: rounds,
          rounds_started: rounds,
          final_state: st,
        };
      }
      // released → 放行落下迭代（放行一次非逐轮·后续轮零复查 gateVerdict）
    }
    if (flagVol.flag === 'debug') {                              // 体内候裁决事件（notice-202 门=事件源单值）
      // P4 tie 位移（CTO ce26401a9 v7）：生成器链上移轮末钩（runJointReviewHook 内），本块仅裁决事件。
      const ruling = await awaitCeoRuling(io, st, params);                   // continue/terminate/absent 三态
      if (ruling === 'terminate') {
        return { exit: { kind: 'failed', detail: 'CEO ruling=terminate' }, rounds_run: rounds, rounds_started: roundsStarted, final_state: st };
      }
      if (ruling === 'absent') {
        return { exit: null, rounds_run: rounds, rounds_started: roundsStarted, final_state: st }; // 挂起（不迭代·fail-closed·候裁决投递）
      }
      // continue=批准 → 挂载+派发（v2.4.0：debug 块保留调用·主交接点=批后钩 mountAndDispatch）
      await mountAndDispatch(io, st, params);
      // 落下迭代
    } // test=直进下轮迭代（不候裁决）
    // DP-014-4（M2-1 骨架 §四）：test 态无已签件→生成 1 件草稿（FADE_CHARTER_AUTOGEN=1 时）
    try { await maybeAutogenDraft(io, st, params, String(params.runDir ?? '')); } catch { /* 生成面零阻断 */ }
    // ── DP-017 时序改造（CEO 20:39 令·v2.4.0 §二 #1）：施工移 loop 外（席位协作·COS 收口）——
    // 本块只记「待施工」语义（悬挂标记·供外部拾取 dispatch 面），**不再机器 spawn**；
    // runCharterBuild 保留为独立入口（供席位/COS 调用·函数本体零改）。
    // 如实注债（候 CTO 判落点）：evolve_attempts+1 原挂「loop 内 built」面——施工移外后
    // 计数载体=外部收口面（cos_closeout ready/候选 bind 时 +1？）·本笔暂缺·P3-v2 债登记。
    if (readFlag(io).flag === 'test') {
      appendStateJournal(String(params.runDir ?? ''), { event: 'build_pending_external', run_id: String(params.run_id ?? '') });
    }
    // 铸件族窗 clear-write 修形（CTO 裁·2026-11-22 A 部署）：resume 轮毕清写——防放行态下二次点火
    // 陈旧 resume_stage 静默跳段（三形态实锤：continue 轮毕不清→同段重复→FUSE）。写前清=fail-safe 形。
    st.resume_stage = null;
    if (flagVol.flag === 'test') {   // A 件 ③a：test 态每轮完成连续计数 +1
      st.test_consecutive_rounds = (st.test_consecutive_rounds ?? 0) + 1;
    }
    st.round_count += 1;
    writeRunnerState(io, st);
    rounds += 1;
    params = nextRoundParams(st, params);                        // 自主迭代推进（非外部队列接力·款一勘正主形）
  }
}

/** @internal v7 loop 尾段七席联审轮末钩（CEO 任务书 v7·CTO ce26401a9 定形·loop 层非 fade 段）：
 *  十段全毕（run.ok）后发起七席联审（两对象×各席≥3 部门维度）→opinions.json（schema 2.0.0·
 *  improvements 五字段）→ 生成器 → 任务书 → pending_charter_ref 写（与 P4 钩子同链）。
 *  env LOOP_JOINT_REVIEW=0 可关（回滚锚）；fail-closed：联审败=state 不动+stderr 留痕；幂等：已有待批不重复。 */
/** DP-20261123-021（CTO 规格·CEO 令准）：联审 grade 判定（单一源）——
 *  A/B = mean-of-seat-means（优先取 joint-review.seat_means·缺则由 faces 现算，聚合口径不变）；
 *  门槛：debug 态 A>90 且 B>90 = bothPass（达标轮不生成 charter）。 */
export interface JointGrade { a: number | null; b: number | null; bothPass: boolean; }
// CTO 2026-12-06 10:55 裁（与 S7 状态门槛两常量分立·评分轴单源）：charter-skip 判据 90→95
export const JOINT_GRADE_THRESHOLD = 95;

export function computeJointGrade(jr: unknown): JointGrade {
  const doc = (jr ?? {}) as { seat_means?: { a?: number | null; b?: number | null }; faces?: Record<string, unknown> };
  let a: number | null = doc.seat_means?.a ?? null;
  let b: number | null = doc.seat_means?.b ?? null;
  if ((a === null || b === null) && doc.faces) {
    const as: number[] = []; const bs: number[] = [];
    for (const f of Object.values(doc.faces)) {
      const face = (f ?? {}) as { absent?: boolean; dimensions?: Array<{ object?: string; score?: number }> };
      if (face.absent) continue;
      const da = (face.dimensions ?? []).filter((x) => x?.object === 'a' && typeof x?.score === 'number').map((x) => x.score as number);
      const db = (face.dimensions ?? []).filter((x) => x?.object === 'b' && typeof x?.score === 'number').map((x) => x.score as number);
      if (da.length) as.push(da.reduce((s, v) => s + v, 0) / da.length);
      if (db.length) bs.push(db.reduce((s, v) => s + v, 0) / db.length);
    }
    if (a === null && as.length) a = Math.round((as.reduce((s, v) => s + v, 0) / as.length) * 100) / 100;
    if (b === null && bs.length) b = Math.round((bs.reduce((s, v) => s + v, 0) / bs.length) * 100) / 100;
  }
  const bothPass = a !== null && b !== null && a > JOINT_GRADE_THRESHOLD && b > JOINT_GRADE_THRESHOLD;
  return { a, b, bothPass };
}

// CAO 批门规范 v1.1（TC@1bc7098+e11f1e0）：指纹/门实现收口 charter_fingerprint.ts
// （生成侧签名/消费侧校验/测试三方共用·零循环依赖）——本件留兼容薄封装。
export { fingerprintBytes, charterGateCheck } from './charter_fingerprint.js';
import { charterGateCheck } from './charter_fingerprint.js';
import type { CharterGateCode } from './charter_fingerprint.js';
import { getBuildAgent, type BuildAgentSpec } from './build_agent.js';
import { preRunAsserts } from './build_assertions.js';

/** 兼容封装：从盘件路径跑全序门（规范 v1.1·指纹=唯一内容绑定）。commit/
 *  contentSha16 两形参降信息字段**不判**（门从盘件内嵌 cao_approval 取指纹）——
 *  锚验分支 hash-object/rev-parse/ANCHOR_MISMATCH/binding_weak/mount_form/
 *  (a)(b) 宽容面全退役（TC@1bc7098 §三B）。 */
export function verifyCharterContentAnchor(
  charterPath: string, _commitInfo?: string, _contentSha16Deprecated?: string,
): { state: 'ok' | 'mismatch' | 'tool_fail'; code: CharterGateCode; note: string } {
  let raw: import('node:buffer').Buffer;
  try { raw = readFileSync(charterPath); }
  catch (e) {
    return { state: 'tool_fail', code: 'GATE_TOOL_FAIL',
      note: `charter 读取失败（${e instanceof Error ? e.message : String(e)}）·取值失败≠空值放行` };
  }
  const r = charterGateCheck(raw);
  const state: 'ok' | 'mismatch' | 'tool_fail' =
    r.code === 'PASS' ? 'ok' : r.code === 'GATE_TOOL_FAIL' ? 'tool_fail' : 'mismatch';
  return { state, code: r.code, note: r.detail };
}

/** CAO 一致性清单 #5（拒因三要素）：唯一判据 approved===true；
 *  C1-C5 属 CAO 检查面（引用只给路径不复写：standard-templates/taskcharter-check-spec-v1.0.md）。 */
export interface CaoGate { ok: boolean; code?: string; reason?: string; detail?: string;
  expected?: string; fix?: string }
export function caoApprovalGate(a: Record<string, unknown> | undefined): CaoGate {
  if (a && a.approved === true) return { ok: true };
  const detail = (a == null) ? 'cao_approval 块缺失' : `approved=${String(a.approved)}（需 true）`;
  return {
    ok: false,
    code: 'CAO_NOT_APPROVED',
    reason: 'CAO 批缺失·拒挂任务书',
    detail,
    expected: 'approved: true',
    fix: '请 CAO 批后写 cao_approval 块（approved: true·余字段供核不供判）',
  };
}

export async function runJointReviewHook(io: RoundRunnerIo, st: RunnerState, params: RoundParams): Promise<{ grade: JointGrade; charter: 'skipped' | 'attempted' } | void> {
  if (process.env.LOOP_JOINT_REVIEW === '0') return;
  const runDir = typeof params.runDir === 'string' ? params.runDir : '';
  if (!runDir) return;
  // DP-014 守卫双修（CTO 规格·2026-11-23）：①approved 态不挡——已批/mount 后跨 run 放行新联审；
  // ②pending 仅当属**本 run**（charter_run_id===params.run_id）才短路（幂等）——旧 run 残留 pending 不挡。
  const _approved = st.charter_approval === 'APPROVED_CEO' || st.charter_approval === 'APPROVED_COS';
  if (!_approved && st.pending_charter_ref && st.charter_run_id === params.run_id) return;   // 幂等（本 run）
  const cogDir = process.env.TRICO_COGNITION_DIR ?? '/srv/fleet/TriCompany/runtime/cognition';
  const script = path.join(cogDir, 'loop_joint_review_spawn.py');
  if (!existsSync(script)) { console.error('[fade001:joint-review] script missing (fail-closed): ' + script); return; }
  const py = process.env.FADE_PYTHON ?? 'python3';
  // DP-20261123-014（CTO 规格·DP-012 同族）：hook spawn 子进程 env/cwd 自足——
  // 联审七席 spawn 不再依赖调用方 env（ModuleNotFoundError 面修·cwd=TC 检出根·PYTHONPATH append）。
  const _tcRoot = path.dirname(path.dirname(cogDir));
  // v8 item13（CPO spec 7afd95a2a）：模式判据=态 flag（prod 且未禁 lite）→lite；debug/test→full（现行为不变）
  const reviewMode: 'lite' | 'full' = ((process.env.LOOP_JOINT_REVIEW_LITE !== '0') && readFlag(io).flag === 'prod') ? 'lite' : 'full';
  const r = spawnSync(py, [script, '--run-dir', runDir, '--run-id', String(params.run_id ?? ''),
    '--review-mode', reviewMode], {
    encoding: 'utf8',
    timeout: SPAWN_STAGE_TIMEOUT_MS,
    cwd: _tcRoot,
    env: { ...process.env, PYTHONPATH: appendPyPath(process.env.PYTHONPATH, _tcRoot) },
  });
  if (r.status !== 0) {
    console.error('[fade001:joint-review] spawn rc=' + String(r.status) + ' (fail-closed): ' + String((r.stderr ?? '').slice(-200)));
    return;
  }
  // ── 阶段1 完成：读联审卷→grade（A/B 聚合口径不变·单一源 computeJointGrade）──
  let grade: JointGrade = { a: null, b: null, bothPass: false };
  try {
    const jr = JSON.parse(readFileSync(path.join(runDir, 'joint-review.json'), 'utf8'));
    grade = computeJointGrade(jr);
  } catch (e) {
    console.error('[fade001:joint-review] joint-review.json unreadable（grade unknown·按未达标走 charter 链）: '
      + (e instanceof Error ? e.message : String(e)));
  }
  // DP-057b 回退引擎（采纳态·均分回落路）：回落 >10=回退一代+计数
  try {
    maybeScoreDropRollback(io, st, params, grade);
    if (grade.a !== null && grade.b !== null) st.prev_joint_avg = (grade.a + grade.b) / 2;
    // retry 消费面（CTO 18:22 施工单③）：迁移 retry 判据在 score_cli.migration_verdict
    // （total_score<=90→retry·引擎层 verdict 不变）。**retry 动作只在 a/b 双>95 时触发**
    // （进化优先不 retry）——今晚只落判据不落动作·触发件=P3-v2 债（本轮不实现）。
    digestCandidateIfReady(io, st, runDir, {
      gradeAbsent: grade.a === null && grade.b === null,   // 评分缺席实况（r7 journal 面）
      // bsAction 不传=退用形（施工段 bs 作用域不可达清零点·round_count-1 补偿形照 CTO 锚）
    });   // DP-058-2 r7 修形（释放/归零拆两件）
  } catch { /* 回退引擎零阻断 */ }
  // ── §七 state 自动升降级（CTO 方案 af3575af5·判据源=进化轴 A/B）──
  try {
    const _cur = readFlag(io).flag;
    // S7-ab（施工单②）：streak 维护——本轮联审 a/b 双>95→清 0；否则 +1（直取 joint-review·不跨层）
    if (grade.a !== null && grade.b !== null) {
      st.test_no_high_streak = (grade.a > 95 && grade.b > 95) ? 0 : (st.test_no_high_streak ?? 0) + 1;
    }
    const _tr = nextStateTransition(_cur, {
      a: grade.a, b: grade.b, failStreak: st.fail_streak ?? 0,
      failN: Number(process.env.FADE_STATE_FAIL_N ?? '3'),
      evolveAttempts: st.evolve_attempts ?? 0,   // DP-014-1：8 次上限规则输入
      // 入参映射：持久态 st.test_no_high_streak（snake·字段声明）→ 纯函数入参 s.testNoHighStreak
      // （camel·StateSignals/S7-ab 判定）——两处都对·防「streak 永不累积」误读（CTO 21:28 注）
      testNoHighStreak: st.test_no_high_streak ?? 0,   // S7-ab 输入
      onlineQualified: st.online_qualified ?? false,   // N 落实形映射（CTO 21:47·camel↔snake）
    });
    if (_tr) {
      // b 修（CTO 18:22 施工单）：**只存 pending 不立即 setFlag**——下轮起始统一应用
      // （清零语义/flag 面/应用 journal 全在下轮应用点；本轮施工步可达）
      st.pending_state_transition = _tr;
      writeRunnerState(io, st);
      appendStateJournal(runDir, { event: 'state_transition_pending', from: _tr.from, to: _tr.to,
        basis: _tr.basis, rule: _tr.rule, ab_n: _tr.ab_n ?? null });
      console.error(`[fade001:state] pending ${_tr.from}->${_tr.to} (${_tr.rule}) basis=${JSON.stringify(_tr.basis)}`);
    } else {
      appendStateJournal(runDir, { event: 'state_check', current: _cur,
        basis: [grade.a, grade.b], rule: null });
    }
  } catch (e) {
    console.error('[fade001:state] transition hook error (zero-break): ' + (e instanceof Error ? e.message : String(e)));
  }
  // ── 阶段2：条件 charter（DP-021·CTO 裁）——达标轮 skip 留痕；未达标轮照现生成器链 ──
  const _patchConsumption = (): void => {
    // v8 item13：consumption_ratio=charter_items/opinions_total（charter 侧回填·双模式均有值）
    try {
      const jp = path.join(runDir, 'joint-review.json');
      const jd = JSON.parse(readFileSync(jp, 'utf8')) as Record<string, unknown>;
      const opsTotal = Number((jd.opinions_total as number | undefined) ?? 0);
      let chItems = 0;
      if (st.pending_charter_ref) {
        try {
          const cd = JSON.parse(readFileSync(st.pending_charter_ref, 'utf8')) as Record<string, unknown>;
          const arr = (cd.items ?? cd.charter_items ?? []) as unknown[];
          chItems = Array.isArray(arr) ? arr.length : 0;
        } catch { chItems = 0; }
      }
      jd.review_mode = jd.review_mode ?? reviewMode;
      jd.consumption_ratio = opsTotal > 0 ? Number((chItems / opsTotal).toFixed(3)) : null;
      writeFileSync(jp, JSON.stringify(jd, null, 2) + String.fromCharCode(10), 'utf8');
    } catch { /* 留痕面零阻断 */ }
  };
  if (grade.bothPass) {
    _patchConsumption();
    try {
      writeFileSync(path.join(runDir, 'charter-skip.json'),
        JSON.stringify({ reason: 'A/B passed', gate: `a>${JOINT_GRADE_THRESHOLD} && b>${JOINT_GRADE_THRESHOLD}`, grade }, null, 2) + String.fromCharCode(10), 'utf8');
    } catch { /* 留痕面零阻断 */ }
    console.error(`[fade001:charter-hook] skipped: A/B passed (a=${String(grade.a)}, b=${String(grade.b)})`);
    backfillFromJoint(runDir);
    recomputeScoreFromJoint(runDir, params, py, cogDir, process.env);
    return { grade, charter: 'skipped' as const };
  }
  await tryCharterHook(io, st, params);   // opinions.json → 生成器 → pending 写（P4 tie 位移后同链复用）
  // ②（CEO 三层合流 2026-11-26）：链后联审（轮末钩）之后——COS final-summary 判断式收口→close.json#/final
  if (process.env.FADE_COS_FINAL !== '0') {
    try {
      const _fs = path.join(cogDir, 'cos_final_summary_spawn.py');
      if (existsSync(_fs)) {
        spawnSync(py, [_fs, '--run-dir', runDir, '--run-id', String(params.run_id ?? '')], {
          encoding: 'utf8', timeout: SPAWN_STAGE_TIMEOUT_MS, cwd: _tcRoot,
          env: { ...process.env, PYTHONPATH: appendPyPath(process.env.PYTHONPATH, _tcRoot) },
        });
      }
    } catch { /* 零阻断 */ }
  }
  _patchConsumption();
  backfillFromJoint(runDir);
  recomputeScoreFromJoint(runDir, params, py, cogDir, process.env);
  return { grade, charter: 'attempted' as const };
}

/** 链后联审后重算 score（CTO 裁 2026-11-26·段序族第 5 面修 a·SDE 施工）：
 *  score 段（段 6）早于链后联审 → improvement_block 的 cur joint-review 缺席致 checked 永 false
 *  （score_engine.py L744 early-return 铁证）。联审落卷后本函数 spawn score_cli 重算 score.json——
 *  improvement_block 即有 cur jr（params min_rate/k 由 CEO 给值后即活·零改码）。幂等/零炸。 */
export function recomputeScoreFromJoint(
  runDir: string,
  params: Record<string, unknown>,
  py: string,
  cogDir: string,
  env: NodeJS.ProcessEnv,
): void {
  try {
    const script = path.join(cogDir, 'score_cli.py');
    if (!existsSync(script)) return;
    const _tcRoot = path.dirname(path.dirname(cogDir));
    const r = spawnSync(py, [script, '--run-dir', runDir,
      '--run-id', String(params.run_id ?? ''),
      '--from-week', String(params.fromWeek ?? ''),
      '--to-week', String(params.toWeek ?? '')], {
      encoding: 'utf8', timeout: SPAWN_STAGE_TIMEOUT_MS, cwd: _tcRoot,
      env: { ...env, PYTHONPATH: appendPyPath(env.PYTHONPATH, _tcRoot) },
    });
    if (r.status !== 0) {
      console.error('[fade001:score-backfill] score_cli rc=' + String(r.status) + ' (zero-break): '
        + String((r.stderr ?? '').slice(-200)));
    }
  } catch (e) {
    console.error('[fade001:score-backfill] error (zero-break): ' + (e instanceof Error ? e.message : String(e)));
  }
}

/** 链后联审回填（CEO 批三层①技术面·2026-11-26·SDE 施工；形照 score backfill 族）：
 *  joint-review.json 落卷后回填——①close.json：seven_seats（source='joint'·present/missing 实读）
 *  +refill_summary（joint.refill 真值·items_consumed>0）；②score-skill.json：ab_columns
 *  （按 faces dimensions a/b 各席均值）；③charter-*.json：只待办（refill 判 fixed 的 opinion 排除——
 *  CEO 令「未结账禁入下轮」；charter_generator 当前无此过滤，generator 侧根治另件）。
 *  幂等（重跑同值）/零炸（try 内 fail-open·stderr 留痕）。 */
export function backfillFromJoint(runDir: string): void {
  try {
    const jrPath = path.join(runDir, 'joint-review.json');
    if (!existsSync(jrPath)) return;
    const jr = JSON.parse(readFileSync(jrPath, 'utf8')) as Record<string, unknown>;
    const faces = ((jr.faces ?? {}) as Record<string, Record<string, unknown>>);
    const SEATS7 = ['cos', 'coo', 'cao', 'cpo', 'cto', 'cho', 'cfo'];
    const present = SEATS7.filter((s) => faces[s] && !faces[s].absent);
    const missing = SEATS7.filter((s) => !(faces[s] && !faces[s].absent));
    const rf = ((jr.refill ?? {}) as Record<string, unknown>);
    const rfItems = Array.isArray(rf.items) ? (rf.items as Array<Record<string, unknown>>) : [];
    // ① close.json：seven_seats + refill_summary 真值
    const cp = path.join(runDir, 'close.json');
    if (existsSync(cp)) {
      const c = JSON.parse(readFileSync(cp, 'utf8')) as Record<string, unknown>;
      c.seven_seats = {
        ok: missing.length === 0, present, missing,
        source: 'joint', degraded: missing.length > 0,
        reason: '链后联审回填（backfill-after-joint·2026-11-26）',
      };
      const by: Record<string, number> = {};
      for (const it of rfItems) { const k = String(it?.status ?? 'unknown'); by[k] = (by[k] ?? 0) + 1; }
      const fixedN = by['fixed'] ?? 0;
      c.refill_summary = {
        total: rfItems.length, by_status: by, items_consumed: rfItems.length,
        digest_rate: rfItems.length ? Number((fixedN / rfItems.length).toFixed(3)) : null,
        items_ok: rf.ok ?? null, missing: rf.missing ?? [],
      };
      writeFileSync(cp, JSON.stringify(c, null, 2) + '\n', 'utf8');
    }
    // ② score-skill.json：ab_columns（各席 a/b 列均值）
    const sp = path.join(runDir, 'score-skill.json');
    if (existsSync(sp)) {
      const ss = JSON.parse(readFileSync(sp, 'utf8')) as Record<string, unknown>;
      const mean = (v: number[]): number | null =>
        v.length ? Math.round((v.reduce((s, x) => s + x, 0) / v.length) * 100) / 100 : null;
      const ab: Record<string, { a: number | null; b: number | null }> = {};
      for (const [seat, f] of Object.entries(faces)) {
        if (!f || (f as Record<string, unknown>).absent) continue;
        const dims = Array.isArray((f as Record<string, unknown>).dimensions)
          ? ((f as Record<string, unknown>).dimensions as Array<Record<string, unknown>>) : [];
        const da = dims.filter((x) => String(x?.object).toLowerCase() === 'a' && typeof x?.score === 'number').map((x) => x.score as number);
        const db = dims.filter((x) => String(x?.object).toLowerCase() === 'b' && typeof x?.score === 'number').map((x) => x.score as number);
        ab[seat] = { a: mean(da), b: mean(db) };
      }
      ss.ab_columns = ab;
      writeFileSync(sp, JSON.stringify(ss, null, 2) + '\n', 'utf8');
    }
    // ③ charter-*.json：只待办（fixed 排除·CEO 令）
    const fixedIds = new Set(
      rfItems.filter((x) => String(x?.status) === 'fixed').map((x) => String(x?.prev_opinion_id)),
    );
    if (fixedIds.size) {
      for (const fn of readdirSync(runDir)) {
        if (!/^charter-.*\.json$/.test(fn)) continue;
        const chp = path.join(runDir, fn);
        let ch: Record<string, unknown>;
        try { ch = JSON.parse(readFileSync(chp, 'utf8')) as Record<string, unknown>; } catch { continue; }
        const arr = ch.items;
        if (!Array.isArray(arr)) continue;
        const before = arr.length;
        const kept = (arr as Array<Record<string, unknown>>).filter((it) => !fixedIds.has(String(it?.opinion_id)));
        ch.items = kept;
        ch.aggregation = {
          ...(((ch.aggregation ?? {}) as Record<string, unknown>)),
          pending_only_filter: { excluded_fixed: before - kept.length, note: 'CEO 令：charter 只待办（fixed 排除·backfill-after-joint 2026-11-26）' },
        };
        writeFileSync(chp, JSON.stringify(ch, null, 2) + '\n', 'utf8');
      }
    }
  } catch (e) {
    console.error('[fade001:backfill] joint backfill error (zero-break): ' + (e instanceof Error ? e.message : String(e)));
  }
}

/** @internal P4 接线件（COO 派工 2026-11-21）：debug 联审毕→生成器调用钩子（COS 契约冻结面）。
 *  本钩子=debug 态专用·approver 恒 CEO（CTO 终审附注）；若将来多态复用→改走 flagApprovalOwner 派生。
 *  幂等：pending_charter_ref 已在=不重复生成；fail-closed：生成器拒/异常=state 不动，stderr 如实留痕。 */
export async function tryCharterHook(io: RoundRunnerIo, st: RunnerState, params: RoundParams): Promise<void> {
  // CTO 12-06 14:50 治三件：--re-verify 只读复验形——不产新件/不覆待批（staging 写面全 skip 观察）
  if (params.re_verify) {
    appendStateJournal(String(params.runDir ?? ''), { event: 'charter_staging_skip_reverify', fix_ref: String(params.fix_ref ?? '') });
    return;
  }
  const runDir = typeof params.runDir === 'string' ? params.runDir : '';
  if (!runDir) return;
  const opinionsPath = path.join(runDir, 'opinions.json');
  if (!existsSync(opinionsPath)) return;                        // 联审未产=零行为（no-op）
  // DP-第二轮 C5①（任务书 C5 行·charter_hook 首份成束分判）：判据=**同 run_id 已有 charter 才
  // skip**——首份照产（不受批态影响·成束入仓=前置④）；--re-verify 只 skip 第二份（重入防重复
  // 成束——approved 绕过幂等守卫的重入形=本门拦）。charter-skip.json 非任务书零计。
  try {
    const _existing = readdirSync(runDir)
      .filter((f) => f.startsWith('charter-') && f.endsWith('.json') && f !== 'charter-skip.json');
    if (_existing.length > 0) {
      appendStateJournal(runDir, { event: 'charter_skip_second', run_id: String(params.run_id ?? ''),
        existing: _existing.length, note: '同 run_id 已有 charter（C5① 首份成束分判·第二份 skip）' });
      return;
    }
  } catch { /* 目录读败=照产链（留痕零阻断） */ }
  // DP-014 守卫双修同判形：approved 不挡·pending 属本 run 才短路
  const _ap = st.charter_approval === 'APPROVED_CEO' || st.charter_approval === 'APPROVED_COS';
  if (!_ap && st.pending_charter_ref && st.charter_run_id === params.run_id) return;   // 幂等：本 run 已挂待批不重复
  try {
    const mod = await import('./charter_generator.js');
    // S3-1（CEO 第一问）：能力项通道输入——joint-review faces 随 opts 传入（A/B 低分维度→能力项）
    let _faces: Record<string, unknown> | undefined;
    try {
      const _jp = path.join(runDir, 'joint-review.json');
      if (existsSync(_jp)) _faces = (JSON.parse(readFileSync(_jp, 'utf8')) as Record<string, unknown>).faces as Record<string, unknown> | undefined;
    } catch { _faces = undefined; }
    const res = mod.generateCharterFromFile(opinionsPath, { approver: 'CEO', faces: _faces });  // debug 链=CEO 批（CEO④ 形）
    if (!res.ok || !res.charter) {
      console.error(`[fade001:charter-hook] generator rejected（fail-closed 不写 pending）: ${res.reason ?? 'unknown'}`);
      return;
    }
    // CAO 批机器门（消费处语义·复核修1 落定）：approved/指纹核验**只在消费处判**（挂载步/施工步两处已加）；
    // 生成处序=生成→写件→**落暂存成束**→记待批——未签件照写照送签（拒形=「不置 pending+留痕」非在写件前 return）。
    const _caoA = (res.charter as unknown as Record<string, unknown>).cao_approval as
      Record<string, unknown> | undefined;
    const _gate = caoApprovalGate(_caoA);
    const stamp = io.nowIso().replace(/[-:.]/g, '');
    const charterPath = path.join(runDir, `charter-${stamp}.json`);
    writeFileSync(charterPath, JSON.stringify(res.charter, null, 2) + String.fromCharCode(10), 'utf8');
    // ── 签批通路·段一（CTO 定形卷 87d78f1b3 §3·复核修9 落在批门之前+成束形+本仓 tmvRoot 形）：
    // 生成、写件、**落暂存成束**（任务书连同来源件同束·断言全部束内仓内相对路径·原件只进溯源字段）、
    // 记待批——批门只在消费处判（挂载步/施工步·两处已加）。失败只留痕不阻轮。
    try {
      // R3 修（CTO 施工单）：toWeek（服务下一轮）+长格式归一（短形→null→fail-closed 拒+journal）
      // COS/CTO 12-06 13:31 裁：normWeek（仅 long）→resolveWeekDir（短形唯一后缀推/不猜年/ambiguous 拒·零语义放松）
      const tmvRootS = String(params.tmvRoot ?? '');
      const _wkStage = resolveWeekDir(path.join(tmvRootS, 'docs', 'workflow', 'operating-records'), params.toWeek);
      const week = _wkStage.week;
      const runId = String(params.run_id ?? 'unknown');
      if (!week) {
        appendStateJournal(String(params.runDir ?? ''), { event: 'week_format_invalid', where: 'charter-staging', got: String(params.toWeek ?? '') });
      } else if (tmvRootS) {
        // 修9：暂存仓=本仓（TMV·当周目录——挂载步已用的同仓根参数），非 TriCompany
        // CTO 2026-12-06 17:14 裁（mock 产物隔离）：mock run 成束落 mock-charter-staging/（mock 命名空间·不混真面）
        const _stgName = (['1', 'true', 'yes'].includes(String(process.env.FADE_MOCK ?? '').toLowerCase()) || String(params.run_id ?? '').startsWith('devmock-')) ? 'mock-charter-staging' : 'charter-staging';
        const stageDir = path.join(tmvRootS, 'docs', 'workflow', 'operating-records', week, _stgName, runId);
        mkdirSync(stageDir, { recursive: true });
        // 成束：进化意见书（fade-001 侧称谓·CEO 12-06 裁）+ 来源件（同束·断言写束内仓内相对路径；原件只进溯源字段〔CTO 修1〕）
        const srcDir = path.join(stageDir, 'sources');
        mkdirSync(srcDir, { recursive: true });
        const stageFile = path.join(stageDir, `charter-${io.nowIso().replace(/[-:.]/g, '')}.json`);
        const baseDoc = JSON.parse(readFileSync(charterPath, 'utf8')) as Record<string, unknown>;
        const stageDoc: Record<string, unknown> = { ...baseDoc,
          source_assertion: {
            charter: 'TriMetaverse/' + path.relative(tmvRootS, stageFile).replace(/\\/g, '/'),
            sources_dir: 'TriMetaverse/' + path.relative(tmvRootS, srcDir).replace(/\\/g, '/'),
            origin_trace: { run_dir: runDir, origin_file: path.basename(charterPath) },   // 原件只作溯源信息
            staged_at: io.nowIso(),
          } };
        writeFileSync(stageFile, JSON.stringify(stageDoc, null, 2) + '\n', 'utf8');
        // 来源件入库（计划/收尾/清单三件=签批侧 C5/C6 可核素材）
        for (const fn of ['plan.json', 'close.json', 'execution-manifest.json']) {
          const fp2 = path.join(runDir, fn);
          if (existsSync(fp2)) copyFileSync(fp2, path.join(srcDir, fn));
        }
        const rel = (p: string) => path.relative(tmvRootS, p).replace(/\\/g, '/');
        // 修9：先拉取再推（推被拒=拒形）+推不出=「暂存未送达」明确记（下轮重试）
        const pull = spawnSync('git', ['-C', tmvRootS, 'pull', '--ff-only', 'origin', 'dev'], { encoding: 'utf8', timeout: 120_000 });
        const g1 = spawnSync('git', ['-C', tmvRootS, 'add', rel(stageFile), rel(srcDir)], { encoding: 'utf8', timeout: 30_000 });
        const c1 = spawnSync('git', ['-C', tmvRootS, '-c', 'user.name=fleet-runner', '-c', 'user.email=fleet@r-hy', 'commit', '-m', `chore(charter-staging): ${runId} 待批任务书成束落暂存（签批通路段一）`], { encoding: 'utf8', timeout: 30_000 });
        const p1 = spawnSync('git', ['-C', tmvRootS, 'push', 'origin', 'dev'], { encoding: 'utf8', timeout: 120_000 });
        const delivered = p1.status === 0;
        st.charter_staging_delivered = delivered;   // 「暂存未送达」显式态（下轮重试消费面）
        console.error(`[fade001:charter-staging] bundle=${stageFile} pull_rc=${pull.status} add_rc=${g1.status} commit_rc=${c1.status} push_rc=${p1.status} delivered=${delivered}`);
      } else {
        console.error('[fade001:charter-staging] tmvRoot missing（束位未知·留痕不阻轮）');
      }
    } catch (e) {
      console.error(`[fade001:charter-staging] stage/commit/push failed（留痕不阻轮）: ${e instanceof Error ? e.message : String(e)}`);
    }
    // CAO 批门规范 v1.1（TC@1bc7098 §三B）+ caoApprovalGate（消费处语义·复核修1）：
    // 两层拒形=「不置 pending+留痕」（未签件保留=待签·**不 rm**——rm 会让暂存件/待签件消失）。
    // CTO 2026-12-06 14:30 修（charter-hook obj undefined reading 'commit'）：_caoA 可缺
    // （cao_approval 键无）——可选链守卫（gate 面自判 undefined 拒照）
    const _anchor = verifyCharterContentAnchor(charterPath,
      String(_caoA?.commit ?? ''),
      String(_caoA?.content_sha256_16 ?? ''));
    const gateOk = _gate.ok && _anchor.state === 'ok';
    if (!gateOk) {
      console.error('[fade001:charter-hook] ' + JSON.stringify({
        ok: false, pending_set: false,
        code: _gate.ok ? _anchor.code : _gate.code,
        reason: !_gate.ok
          ? (_gate.reason ?? 'CAO 批缺失·拒挂任务书')
          : (_anchor.state === 'tool_fail'
            ? '批门工具/解析失败（fail-closed）·拒挂'
            : (_anchor.code === 'FINGERPRINT_MISSING'
              ? 'content_sha256_16 缺失（无指纹即不能挂）·拒挂'
              : '批了·但内容变了（批失效）·须重签·拒挂')),
        detail: !_gate.ok ? String(_gate.detail ?? '') : String(_anchor.note ?? ''),
        expected: _gate.ok
          ? (_anchor.code === 'FINGERPRINT_MISSING'
            ? 'cao_approval.content_sha256_16=规范化指纹（严格 UTF-8·两键置空·CRLF→LF·sha256 前 16）'
            : '内容与批指纹一致')
          : 'approved: true（CAO 签批）',
        fix: !_gate.ok ? 'CAO 签批（charter_sign）后重挂' : 'CAO 重签（写入 content_sha256_16 规范化指纹）后重挂',
        note: '生成件照写照送签（段一成束已落）——拒=消费处不挂不施工·非销毁',
      }));
      return;   // 不置 pending（消费处 gate 会再判——挂载/施工步独立过门）
    }

    // E3（CEO 进化架构 2026-11-26）：独立进化任务书（capability 项·COS 树协议消费）
    try {
      const evo = (res as { evolution?: unknown }).evolution;
      if (evo) {
        writeFileSync(path.join(runDir, `evolution-charter-${stamp}.json`),
          JSON.stringify(evo, null, 2) + String.fromCharCode(10), 'utf8');
      }
    } catch { /* 产出侧零阻断 */ }
    writeFileSync(charterPath, JSON.stringify(res.charter, null, 2) + '\n', 'utf8');
    // DP-057a 残项（CTO 注记1·时序缺口修）：charter_ref 写入挪到任务书生成器写完之后
    // ——close_skill 收尾段补写已删（两头错开引用恒空+续跑同目录记旧值防）。
    try {
      const emPath = path.join(runDir, 'execution-manifest.json');
      if (existsSync(emPath)) {
        const emDoc = JSON.parse(readFileSync(emPath, 'utf8')) as Record<string, unknown>;
        emDoc.charter_ref = charterPath;
        writeFileSync(emPath, JSON.stringify(emDoc, null, 1) + '\n', 'utf8');
      }
    } catch { /* 清单补写零阻断（fail-open·链尾 merge 形兜底） */ }
    st.pending_charter_ref = charterPath;
    st.charter_approval = 'CEO';
    st.charter_run_id = (params.run_id as string | undefined) ?? null;   // DP-014：判重锚=本 run
    writeRunnerState(io, st);
  } catch (e) {
    console.error(`[fade001:charter-hook] generator unavailable（fail-closed）: ${e instanceof Error ? e.message : String(e)}`);
  }
}

// ── R3 定形（CTO 2026-12-01 施工单）：周格式归一 normWeek ─────────────────────
// 长格式 ^\d{4}-W\d{2}$ 原样返回；短格式（W48 类）→ null（调用方 fail-closed 拒+
// journal week_format_invalid·不猜年——今晚实害=短形目录 W48/charter-staging 两笔）。
export function normWeek(w: unknown): string | null {
  const s = typeof w === 'string' ? w.trim() : '';
  if (/^\d{4}-W\d{2}$/.test(s)) return s;
  return null;
}

/** a/d 债（CTO 2026-12-02 08:30 定形）：week 解析短形探测（**不猜年**）——长形原样；短形 W49
 *  扫 operating-records 下唯一 `-W49` 后缀目录；零/多命中=ambiguous；其它=invalid。 */
export function resolveWeekDir(operatingRoot: string, raw: unknown): { week: string | null; code: 'long' | 'inferred' | 'ambiguous' | 'invalid'; candidates?: string[] } {
  const s = typeof raw === 'string' ? raw.trim() : '';
  if (/^\d{4}-W\d{2}$/.test(s)) return { week: s, code: 'long' };
  const m = /^W\d{2}$/.exec(s);
  if (!m) return { week: null, code: 'invalid' };
  const cands: string[] = [];
  try {
    for (const d of readdirSync(operatingRoot)) {
      if (/^\d{4}-W\d{2}$/.test(d) && d.endsWith('-' + s)) cands.push(d);
    }
  } catch { /* 扫败=零候选 */ }
  if (cands.length === 1) return { week: cands[0], code: 'inferred', candidates: cands };
  return { week: null, code: 'ambiguous', candidates: cands };
}

/** DP-017 时序改造 v2.4.0（CEO 20:39 令·形件 §二 #2）：批后挂载/派发——**不依赖 debug 态**
 *  （批后动作·runJointReviewHook 返回后无条件调用=交接点 §一.3 交出点）。
 *  = tryCharterMount（挂载原逻辑·保留）+ 拾取派发（charter_pickup --dispatch·两账幂等·
 *  deliver 后 wake 必跟由 Python 件内保证）。debug 块保留调用（向后兼容）。
 *  fail-open：派发面异常零阻断（留痕不阻轮）。 */
export async function mountAndDispatch(io: RoundRunnerIo, st: RunnerState, params: RoundParams): Promise<void> {
  await tryCharterMount(io, st, params);   // 树面发布保留（不产派工·B 方案 COS 08:52）
  const _runId = String(params.run_id ?? '');
  const _runDirJ = String(params.runDir ?? '');
  try {
    const tmvRootS = String(params.tmvRoot ?? '');
    // a）B 方案降形（COS 08:52 令·CTO 排期）：**移 dispatch spawn→dispatch_pending_alert**——
    // 批后钩扫 staging 已签件·对「picked 账无记录」→journal 告警 {charters:[ids]}·不自动派。
    // 派工=外部席位协作面（收口链）职责；本件只报警不漏报（静默=零派工不可见实锚）。
    const _opRoot = path.join(tmvRootS, 'docs', 'workflow', 'operating-records');
    const _wk = resolveWeekDir(_opRoot, params.toWeek);
    if (_wk.code === 'inferred') {
      appendStateJournal(_runDirJ, { event: 'week_inferred', raw: params.toWeek ?? null, resolved: _wk.week });
    }
    if (!tmvRootS || !_wk.week) {
      if (_wk.code === 'ambiguous') {
        appendStateJournal(_runDirJ, { event: 'mount_skipped_week_ambiguous', toWeek_raw: params.toWeek ?? null, candidates: _wk.candidates ?? [] });
      } else {
        appendStateJournal(_runDirJ, { event: 'mount_skipped_week_invalid', toWeek_raw: params.toWeek ?? null, run_id: _runId });
      }
      return;
    }
    const stagingRoot = path.join(tmvRootS, 'docs', 'workflow', 'operating-records', _wk.week, 'charter-staging');
    if (!existsSync(stagingRoot)) {
      appendStateJournal(_runDirJ, { event: 'mount_skipped_no_staging', stagingRoot });
      return;
    }
    // 已签件扫描（staging 束目录 *.json·authorization.approved 或 cao_approval.approved·有 items）
    const signed: Array<{ id: string; path: string }> = [];
    const walk = (dir: string): void => {
      let ents: string[] = [];
      try { ents = readdirSync(dir); } catch { return; }
      for (const e of ents) {
        const fp = path.join(dir, e);
        let st2: { isDirectory: () => boolean } | null = null;
        try { st2 = statSync(fp); } catch { continue; }
        if (st2.isDirectory()) { walk(fp); continue; }
        if (!e.endsWith('.json') || e === 'closeout.json' || e === 'candidate.json') continue;
        try {
          const d = JSON.parse(readFileSync(fp, 'utf8')) as Record<string, unknown>;
          const auth = (d.authorization ?? {}) as Record<string, unknown>;
          const cao = (d.cao_approval ?? {}) as Record<string, unknown>;
          const items = Array.isArray(d.items) ? (d.items as unknown[]) : [];
          if (!items.length) continue;
          if (auth.status === 'approved' || cao.approved === true) {
            const id = String(d.task_id ?? path.basename(fp));
            signed.push({ id, path: fp });
          }
        } catch { /* 单件读败零阻断 */ }
      }
    };
    walk(stagingRoot);
    // DP-第二轮 C5④（P7 审批链面）：已签件 approval 事件落 state journal（chain-journal 同文件
    // 同形）——审批链动作审计面补 loop 侧（chain_runner 侧 approval_chain=preflight 读数形·本件=签批落地形）。
    if (signed.length > 0) {
      appendStateJournal(_runDirJ, { event: 'approval_chain_signed', run_id: _runId,
        charters: signed.map((s) => s.id).slice(0, 8), count: signed.length });
    }
    // picked 账（pickup-state.json·Python 件同源）
    const picked = new Set<string>();
    try {
      const stp = path.join(_runDirJ || '.', 'pickup-state.json');
      if (existsSync(stp)) {
        const sdoc = JSON.parse(readFileSync(stp, 'utf8')) as Record<string, unknown>;
        for (const k of Object.keys((sdoc.picked ?? {}) as Record<string, unknown>)) picked.add(k);
      }
    } catch { /* 账读败=全量告警（宁漏报面零阻断） */ }
    const pending = signed.filter((s) => !picked.has(s.id));
    if (pending.length > 0) {
      appendStateJournal(_runDirJ, { event: 'dispatch_pending_alert', run_id: _runId, charters: pending.map((s) => s.id) });
    } else {
      appendStateJournal(_runDirJ, { event: 'dispatch_pending_zero', run_id: _runId, signed: signed.length });
    }
  } catch { /* 告警面零阻断（fail-open·B 方案派工=外部面） */ }
}

/** @internal P4 挂载 choreography（CTO 裁 2026-11-21·第三形）：CEO 批准后任务书挂
 *  trees/<week>/trees/fade001-evolve-<ts>/（复制形·拾取面扫描要实体）。链序=生成→CEO 批→挂载→拾取
 *  （挂树=发布行为·未批不发布）；三形照役：fail-closed（失败=state 不动+stderr）/幂等（APPROVED_* 不重复）/
 *  树规范（operating-records 周目录·禁仓库根）。 */
export async function tryCharterMount(io: RoundRunnerIo, st: RunnerState, params: RoundParams): Promise<void> {
  if (!st.pending_charter_ref || !existsSync(st.pending_charter_ref)) return;
  if (st.charter_approval === 'APPROVED_CEO' || st.charter_approval === 'APPROVED_COS') return;  // 幂等
  // R5 修（CTO 12-01 施工单·消费方在位断言）：拾取器=charter_pickup.py（TRICO_COGNITION_DIR 下
  // 存在即在位）。不存在→告警+mount_skipped_no_consumer+不挂（fail 早：不静默生产无消费者实体；
  // 调度面 daemon cron 记 P3-v2 债首版不查）。env 未设→不挂（fail-closed）。
  const cogDir = process.env.TRICO_COGNITION_DIR ?? '';
  if (!cogDir) {
    appendStateJournal(String(params.runDir ?? ''), { event: 'mount_skipped_no_consumer', reason: 'TRICO_COGNITION_DIR unset' });
    console.error('[fade001:charter-mount] TRICO_COGNITION_DIR unset（fail-closed·不挂）');
    return;
  }
  if (!existsSync(path.join(cogDir, 'charter_pickup.py'))) {
    appendStateJournal(String(params.runDir ?? ''), { event: 'mount_skipped_no_consumer', reason: 'charter_pickup.py absent', cog_dir: cogDir });
    console.error(`[fade001:charter-mount] 消费方不在位（${path.join(cogDir, 'charter_pickup.py')} 缺）——不挂（R5 fail 早）`);
    return;
  }
  // 签批通路·段三（定形卷 §3·过门才暴露）：挂载步先过批门再挂进拾取面（fail-closed 不挂）
  try {
    const g = charterGateCheck(readFileSync(st.pending_charter_ref));
    if (g.code !== 'PASS') {
      console.error(`[fade001:charter-mount] gate not PASS (${g.code})——不挂载: ${g.detail}`);
      return;
    }
  } catch (e) {
    console.error(`[fade001:charter-mount] gate check failed (fail-closed): ${e instanceof Error ? e.message : String(e)}`);
    return;
  }
  // R3 修：toWeek（服务下一轮）+长格式归一（短形→null→fail-closed）
  const tmvRoot = typeof params.tmvRoot === 'string' ? params.tmvRoot : '';
  // COS/CTO 12-06 13:31 裁：resolveWeekDir（短形后缀推/不猜年/ambiguous 拒·零语义放松）
  const _wkMount = resolveWeekDir(path.join(tmvRoot, 'docs', 'workflow', 'operating-records'), params.toWeek);
  const week = _wkMount.week;
  if (!tmvRoot || !week) {
    appendStateJournal(String(params.runDir ?? ''), { event: 'week_format_invalid', where: 'charter-mount', got: String(params.toWeek ?? '') });
    console.error('[fade001:charter-mount] tmvRoot/toWeek(长格式) missing (fail-closed)'); return;
  }
  // CTO 12-06 14:50 治三件③：同 run 重跑禁产第二份（exist→skip 观察·待批唯一=第 7 跑那份）
  try {
    const _treesRoot = path.join(tmvRoot, 'docs', 'workflow', 'operating-records', week, 'trees');
    for (const _tn of readdirSync(_treesRoot)) {
      if (!_tn.startsWith('fade001-evolve-')) continue;
      const _mp = path.join(_treesRoot, _tn, 'mount-manifest.json');
      if (!existsSync(_mp)) continue;
      try {
        const _md = JSON.parse(readFileSync(_mp, 'utf8')) as Record<string, unknown>;
        if (String(_md.run_id ?? '') === String(params.run_id ?? '')) {
          appendStateJournal(String(params.runDir ?? ''), { event: 'mount_skipped_existing', run_id: String(params.run_id ?? ''), tree: _tn });
          console.error(`[fade001:charter-mount] 同 run 已挂（${_tn}）——skip 观察不新写`);
          return;
        }
      } catch { /* 坏 manifest=继续扫 */ }
    }
  } catch { /* trees 目录缺=零既有 */ }
  const stamp = io.nowIso().replace(/[-:.]/g, '');
  const dir = path.join(tmvRoot, 'docs', 'workflow', 'operating-records', week, 'trees', `fade001-evolve-${stamp}`);
  try {
    mkdirSync(dir, { recursive: true });
    copyFileSync(st.pending_charter_ref, path.join(dir, path.basename(st.pending_charter_ref)));
    st.charter_approval = st.charter_approval === 'COS' ? 'APPROVED_COS' : 'APPROVED_CEO';
    writeRunnerState(io, st);
    // R1（CTO 施工单·TMV 65b5ba089·21:26 勘正）：mount-manifest.json 落树——R5 断言先于本段。
    // Z2 勘正（CTO 自领施工单原前提笔误）：charter_sha16==cao_approval 指纹前 16（两处同·同源对表锚）；
    // snapshot_sha256=**源件原始 bytes sha256 全值 64 hex**（二进制对表锚·验证器对源件重算比对——
    // 签后文件 bytes sha 与内容指纹不等是设计内：指纹算于两键置空+checks 插入后形态）。
    // 候选三元与 closeout 同值面=候选未产→三元空串+journal manifest_candidate_pending。
    try {
      const cdoc = JSON.parse(readFileSync(st.pending_charter_ref, 'utf8')) as Record<string, unknown>;
      const cao16 = String(((cdoc.cao_approval as Record<string, unknown> | undefined)?.content_sha256_16) ?? '');
      const charterSha16 = cao16.slice(0, 16);
      const itemsCount = Array.isArray(cdoc.items) ? (cdoc.items as unknown[]).length : 0;
      const candBranch = String(st.last_build_branch ?? '');
      const candBase = String(st.last_build_base ?? '');
      let headSha = '';
      try { headSha = execFileSync('git', ['-C', tmvRoot, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(); } catch { headSha = ''; }
      const manifest: Record<string, unknown> = {
        manifest_version: '1.0.0',
        run_id: String(params.run_id ?? ''),
        task_id: String(cdoc.task_id ?? ''),
        candidate_branch: candBranch,
        base_sha: candBase || headSha,
        charter_ref: `TriMetaverse/${path.relative(tmvRoot, path.join(dir, path.basename(st.pending_charter_ref))).replace(/\\/g, '/')}`,
        charter_sha16: charterSha16,
        mounted_at: io.nowIso(),
        items_count: itemsCount,
        source: {
          staging_path: `TriMetaverse/${path.relative(tmvRoot, st.pending_charter_ref).replace(/\\/g, '/')}`,
          snapshot_sha256: createHash('sha256').update(readFileSync(st.pending_charter_ref)).digest('hex'),   // Z2 勘正：源件 bytes sha 全值 64 hex
        },
      };
      if (!candBranch || !candBase) {
        appendStateJournal(String(params.runDir ?? ''), { event: 'manifest_candidate_pending', run_id: String(params.run_id ?? '') });
      }
      writeFileSync(path.join(dir, 'mount-manifest.json'), JSON.stringify(manifest, null, 2) + String.fromCharCode(10), 'utf8');
    } catch (e) {
      console.error(`[fade001:charter-mount] manifest write failed (留痕不阻): ${e instanceof Error ? e.message : String(e)}`);
    }
  } catch (e) {
    console.error(`[fade001:charter-mount] mount failed (fail-closed): ${e instanceof Error ? e.message : String(e)}`);
  }
}

// ── DP-057b：任务书执行接线（COS 代裁台账 1219·链外独立步·不进十段链）────────
// 方案=cto-charter-execution-wiring-proposal-20261129.md（TMV 29ea1a794）+裁决三点：
// 触发三条件（test 态／本轮批门 PASS 任务书／上轮未待回退）；施工=隔离工作树无头
// 代理会话；四道硬约束=路径白名单／体量上限（首期≤8 文件·400 行）／时限／只落分支
// fade001/evolve/<run_id>/r<round>；守卫=diff 路径白名单内+冻结清单零触+体量+自测——
// 不绿不采纳留痕；回退规则（采纳态活）：链败或均分回落>10 分=回退一代+施工致败计数·
// 连续两次致败=停施工步转 debug。**默认影子形（r50）**=施工+守卫+报告落·不采纳不切
// 链根；采纳开关 env FADE_CHARTER_BUILD_ADOPT=1（r51／CEO 演练轮）。
const BUILD_MAX_FILES = 8;
const BUILD_MAX_LINES = 400;
const BUILD_TIMEOUT_MS = 90 * 60 * 1000;
const BUILD_TARGET_HINT_KEY = 'build_hint';   // 无提示=跳过不猜（§3·生成器侧字段）
const BUILD_PATH_WHITELIST = [
  'TriCompany/runtime/cognition/',
  'TriCompany/docs/standard-templates/',
];
const BUILD_FROZEN_PREFIXES = [
  // CTO 复核修8（真实路径列全）：三道闸在 scripts/ops/gate+挂载门+签批命令+链启动器+运行器本体+批门件
  'TriCompany/scripts/ops/gate/',              // 三道闸（d47/d100/d101·真实路径）
  'TriCompany/runtime/cognition/tree_mount_gate.py',   // 挂载门
  'TriCompany/runtime/cognition/charter_sign.py',      // 签批命令
  'TriCompany/runtime/cognition/chain_runner.py',      // 链启动器
  'TriCompany/runtime/cognition/preflight.py',         // 预检裁决门
  'TriRMC/src/fade001/round_runner.ts',        // 运行器本体（runLoop 骨架）
  'TriRMC/src/fade001/charter_fingerprint.ts', // 批门件
];
// 施工代理工具白名单（CTO 复核修4·四约束执行面）：只读写工作树文件+git 三样+跑测试
// 传形注（CTO 探针实锚）：项内禁空格——`python -m pytest` 经 cmd shell 拆断为 unknown option '-m'
// → 前缀形 `Bash(python:*)`/`Bash(npx:*)` 覆盖
const BUILD_ALLOWED_TOOLS = [
  'Read', 'Write', 'Edit', 'Glob', 'Grep',
  'Bash(git add:*)', 'Bash(git commit:*)', 'Bash(git diff:*)', 'Bash(git log:*)', 'Bash(git status:*)',
  'Bash(python:*)', 'Bash(npx:*)',
];
// 施工代理 env 白名单（不透传守护进程 env·令牌类零透传）：系统面+显式工作树位
const BUILD_ENV_ALLOW = ['PATH', 'SystemRoot', 'TEMP', 'TMP', 'HOME', 'USERPROFILE', 'APPDATA',
  'POWERSHELL_UPDATECHECK', 'LANG', 'LC_ALL', 'PYTHONIOENCODING',
  'GIT_AUTHOR_NAME', 'GIT_AUTHOR_EMAIL', 'GIT_COMMITTER_NAME', 'GIT_COMMITTER_EMAIL',
  // 施工代理运行必需（无则 rc=1 即退实锚）：LLM 供给面（base/key/model 名）——
  // 令牌与运行器同源·完全零令牌透传=代理无法跑（如实申报 CTO·零令牌形另议）
  'ANTHROPIC_API_KEY', 'ANTHROPIC_BASE_URL', 'ANTHROPIC_MODEL',
  'ANTHROPIC_DEFAULT_SONNET_MODEL', 'ANTHROPIC_DEFAULT_OPUS_MODEL',
  'ANTHROPIC_DEFAULT_HAIKU_MODEL', 'ANTHROPIC_DEFAULT_FABLE_MODEL'];

/** DP-009 三修①（CTO 15:51:44 终裁）：spawn claude 子进程前剥 model 后缀。
 *  [1M] 是 CC 客户端开关（主会话发请求前由客户端剥除）——子进程若继承未剥 env 会
 *  unrecognized_model（r50 重跑实锚）。**真 ID 唯一源=_MODEL 剥后缀**；**否决全局去后缀**
 *  （为子进程兼容牺牲主会话 1M 上下文=本末倒置）；**否决用 _NAME 替代**（展示名非协议值·
 *  今天恰等于真 ID 是巧合·改名就坏）。**凡 spawn claude 的件统一调用此函数**。
 *  断言：env 内 model 值含 [ 即 strip（防新后缀形态如 [2M]）。 */
export function stripModelSuffix(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const KEYS = ['ANTHROPIC_MODEL', 'ANTHROPIC_DEFAULT_OPUS_MODEL', 'ANTHROPIC_DEFAULT_SONNET_MODEL',
    'ANTHROPIC_DEFAULT_HAIKU_MODEL', 'ANTHROPIC_DEFAULT_FABLE_MODEL'];
  const out: NodeJS.ProcessEnv = { ...env };
  for (const k of KEYS) {
    const v = out[k];
    if (typeof v !== 'string') continue;
    if (v.includes('[')) out[k] = v.replace(/\[[^\]]*\]$/, '');   // 断言形：含 [ 即剥末段后缀
  }
  return out;
}

export interface BuildStepResult {
  action: 'built' | 'skipped' | 'guard-rejected' | 'failed';   // S4（dp021）：断言失败=fail 归因（禁回 skipped）
  /** S5（CTO 判形）：skip 归因五分类（guard_skip/round_exhausted/no_hint/cli_absent/io_broke·缺=混因） */
  skip_reason?: 'guard_skip' | 'round_exhausted' | 'no_hint' | 'cli_absent' | 'io_broke';
  reason: string;
  branch?: string;
  build_report_ref?: string;
  stderr_tail?: string;   // DP-009 退修②（CTO 15:27）：guard-rejected 可观测面（r.stderr 尾 500）
  signal?: string | null; // DP-009 三修②（CTO 15:51:44）：rc=null 定性面（spawnSync signal）
  stdout_tail?: string;   // DP-009 五修①（CTO 16:27）：第三可观测面（r.stdout 尾 500·第四轮盲判处）
  error_code?: string;    // DP-009 三修②：spawn 错误码（r.error?.code·ENOENT/ETIMEDOUT 等）
}

// ── DP-057b 第二批：回退引擎（裁决 §4·采纳态硬前置·CTO 21:27 令可开·21:31 复核三修落定）────
// 触发（采纳态）：链失败 或 联审两对象均分较上一轮回落 >BUILD_ROLLBACK_DROP。
// 动作：回退一代（分支重置到**施工前基线** st.last_build_base——非父提交猜形〔复核修2〕）
// + build_fail_streak 计数（照实·含回退 git 动作失败形〔复核修3〕）+ 连续 ≥2=setFlag debug（真切态）。
// 复核修1：回退完成（含失败形）清 build_rollback_pending——否则施工步触发条件③死锁。
// 校验（复核修3）：update-ref/rev-parse 返回值必校验——失败 rolled=false+detail 写明·留痕看得见。
const BUILD_ROLLBACK_DROP = 10;

export interface RollbackResult { rolled: boolean; streak: number; stopBuild: boolean; detail: string }

/** 回退一代：分支重置到施工前基线（st.last_build_base）·致败计数·连续两次致败=setFlag debug 真切态。
 *  基线取不到=如实报「基线不明不回退」（不猜父提交〔复核修2〕）。 */
export function rollbackLastBuild(io: RoundRunnerIo, st: RunnerState, tcBase: string, runDir?: string): RollbackResult {
  st.build_fail_streak = (st.build_fail_streak ?? 0) + 1;
  const streak = st.build_fail_streak;
  const stop = streak >= 2;
  // 复核修1：回退动作完成（成功或失败）都清待回退标记——否则施工步触发条件③死锁
  st.build_rollback_pending = false;
  // DP-058-1 补②锚（r7 形）：回退清候选→释放字段置 null（消化清零或回退清候选时归 0）
  st.build_wait_rounds = null;
  st.last_build_round = null;
  const base = st.last_build_base;
  if (!base) {
    st.last_build_branch = null;
    return { rolled: false, streak, stopBuild: stop,
      detail: `基线不明不回退（last_build_base 缺）·致败计数=${streak}${stop ? '·连续两次=转debug' : ''}` };
  }
  const branch = st.last_build_branch ?? '';
  if (!branch) {
    st.last_build_base = null;
    return { rolled: false, streak, stopBuild: stop,
      detail: `分支不明不回退·致败计数=${streak}${stop ? '·连续两次=转debug' : ''}` };
  }
  // 校验分支存在
  const chk = spawnSync('git', ['-C', tcBase, 'rev-parse', '--verify', `refs/heads/${branch}`], { encoding: 'utf8', timeout: 30_000 });
  if (chk.status !== 0) {
    st.last_build_base = null; st.last_build_branch = null;
    return { rolled: false, streak, stopBuild: stop,
      detail: `回退失败：分支 ${branch} 不存在（${(chk.stderr || '').slice(-60)}）·致败计数=${streak}照实${stop ? '·连续两次=转debug' : ''}` };
  }
  // 回退=分支重置到施工前基线
  const upd = spawnSync('git', ['-C', tcBase, 'update-ref', `refs/heads/${branch}`, base], { encoding: 'utf8', timeout: 30_000 });
  if (upd.status !== 0) {
    return { rolled: false, streak, stopBuild: stop,
      detail: `回退失败：update-ref rc=${upd.status}（${(upd.stderr || '').slice(-60)}）·致败计数=${streak}照实` };
  }
  st.last_build_base = null; st.last_build_branch = null;
  // 连续两次致败=真切态（CTO 硬缺口①修：setFlag 为导出独立函数·非 io 方法——
  //  真 io 下 io?.setFlag 恒 undefined=切态永不发生实锚修）
  if (stop) {
    try {
      setFlag(io, 'debug', `build-fail-streak:${streak}`);
      st.flag_state = 'debug';
    } catch { /* 切态失败留痕于调用方 */ }
  }
  // cto-7（CTO 18:07 复工令）：**回滚演练生产形锚**——回退成功即落 rollback-drill.json
  // （run_id 同串·head_after=施工前基线·pending=false·streak 递增）→close 面校验（缺 drill=门拒）
  try {
    if (runDir) {
      writeFileSync(path.join(runDir, 'rollback-drill.json'), JSON.stringify({
        rollback_drill_version: '1.0.0', at: io.nowIso(),
        branch, head_after: base, pending: false, streak,
      }, null, 2) + String.fromCharCode(10), 'utf8');
    }
  } catch { /* drill 写败零阻断 */ }
  return { rolled: true, streak, stopBuild: stop, detail: `回退一代到基线 ${base.slice(0, 8)}·致败计数=${streak}${stop ? '·连续两次=已切debug' : ''}` };
}

/** DP-057b 接线·链败路（runLoop 链失败时调·采纳态+分支在+分支采纳态与当前一致才回退）*/
export function maybeChainFailRollback(io: RoundRunnerIo, st: RunnerState, params: RoundParams): void {
  if (process.env.FADE_CHARTER_BUILD_ADOPT !== '1' || !st.last_build_branch) return;
  // CTO ④（影子/采纳边界）：分支产出时采纳态与当前不一致=影子轮致败不算采纳头上——清字段不回退
  if (st.last_build_adopt !== true) {
    appendStateJournal(String(params.runDir ?? ''), { event: 'build_rollback_skipped', reason: 'shadow-branch-under-new-adopt', cleared: ['last_build_branch', 'last_build_base', 'build_fail_streak'] });
    st.last_build_branch = null; st.last_build_base = null; st.build_fail_streak = 0;
    st.build_wait_rounds = null; st.last_build_round = null;   // DP-058-1 补②锚（r7 形）：候选清→置 null
    return;
  }
  const tcBase = process.env.TRICO_TC_ROOT ?? '';
  if (!tcBase) {
    appendStateJournal(String(params.runDir ?? ''), { event: 'build_rollback_skipped', reason: 'tc_root_missing' });
    return;
  }
  const rb = rollbackLastBuild(io, st, tcBase, String(params.runDir ?? '') || undefined);
  appendStateJournal(String(params.runDir ?? ''), { event: 'build_rollback', trigger: 'chain_fail', streak: rb.streak, stop: rb.stopBuild, detail: rb.detail });
  console.error(`[fade001:build-rollback] ${rb.detail}`);
}

/** DP-057b 接线·均分回落路（轮末钩后调·回落 >BUILD_ROLLBACK_DROP 才回退）*/
/**
 * DP-058-2 r7 修形（CTO 02:35:43 释放与归零拆两件事·CTO 自领 r5 之错承录）：
 * 候选消化=无条件释放六字段（候选三键面中即释放——**不以 streak>0 为 digest 之门**
 * ：从未致败的正常路径轮 N built→轮 N+1 往轮候选必释放·否则条 1 形同虚设回退引擎
 * 守不到任何候选 streak 每轮洗掉 FUSE 永不触发）；**仅 streak>0 才归零**（journal
 * streak_cleared=true+from=streak——streak=0 零归零动作 journal streak_cleared=false）。
 * 往轮判定（CTO 02:28 必修①·3d6d8f8 漏实现）：bs.action !== 'built'（本轮未新建
 * 候选=分支必为往轮）——bs 不可达清零点则退用 last_build_round < round_count - 1
 * （round_count 在施工后自增·补偿形照 CTO 补勘正二）。评分缺席（02:28 改判取代
 * 等待形）：过渡期照清·journal grade_absent 面载（r51 合入主干任务书必须加回评分
 * 在位判——合入未评审候选=真风险）。
 * @param opts.bsAction 施工步返回 action（可达时优先·不可达省略走退用形）
 * @param opts.gradeAbsent 评分缺席实况（hook 调用点传 grade.a/b 双 null 形）
 * @returns 是否发生消化释放。
 */
export function digestCandidateIfReady(
  io: RoundRunnerIo,
  st: RunnerState,
  runDir: string,
  opts: { bsAction?: string; gradeAbsent?: boolean } = {},
): boolean {
  if (process.env.FADE_CHARTER_BUILD_ADOPT !== '1'
      || st.last_build_adopt !== true || !st.last_build_branch) {
    return false;
  }
  // 往轮判定（必修①）：bs 可达=bs.action !== 'built'；不可达=退用
  // last_build_round < round_count - 1（自增补偿形）
  if (opts.bsAction !== undefined) {
    if (opts.bsAction === 'built') return false;   // 当轮 built=不释放无 journal
  } else if (st.last_build_round != null && st.last_build_round >= st.round_count - 1) {
    return false;                                   // 退用形：当轮 built（round 记本轮）
  }
  const streak = st.build_fail_streak ?? 0;
  const streakCleared = streak > 0;
  st.last_build_branch = null;      // r7 形：无条件释放五字段置 null
  st.last_build_base = null;
  st.last_build_adopt = null;
  st.last_build_round = null;
  st.build_wait_rounds = null;
  if (streakCleared) st.build_fail_streak = 0;   // 仅 streak>0 归零（释放与归零拆两件事）
  writeRunnerState(io, st);
  appendStateJournal(runDir, { event: 'candidate_digested',
    grade_absent: opts.gradeAbsent === true, streak_cleared: streakCleared,
    ...(streakCleared ? { from: streak } : {}) });
  return true;
}

export function maybeScoreDropRollback(io: RoundRunnerIo, st: RunnerState, params: RoundParams, grade: JointGrade): void {
  if (process.env.FADE_CHARTER_BUILD_ADOPT !== '1' || !st.last_build_branch) return;
  if (st.last_build_adopt !== true) {
    // 软缺口③（CTO 修单）：与链败路对称——影子清也落 skipped 留痕
    appendStateJournal(String(params.runDir ?? ''), { event: 'build_rollback_skipped', reason: 'shadow-branch-under-new-adopt', cleared: ['last_build_branch', 'last_build_base', 'build_fail_streak'] });
    st.last_build_branch = null; st.last_build_base = null; st.build_fail_streak = 0;
    st.build_wait_rounds = null; st.last_build_round = null;   // DP-058-1 补②锚（r7 形）：候选清→置 null
    return;
  }
  if (grade.a === null || grade.b === null) return;
  const curAvg = (grade.a + grade.b) / 2;
  const prevAvg = st.prev_joint_avg ?? null;
  if (!isScoreDrop(prevAvg, curAvg)) return;
  const tcBase = process.env.TRICO_TC_ROOT ?? '';
  if (!tcBase) {
    appendStateJournal(String(params.runDir ?? ''), { event: 'build_rollback_skipped', reason: 'tc_root_missing' });
    return;
  }
  const rb = rollbackLastBuild(io, st, tcBase, String(params.runDir ?? '') || undefined);
  appendStateJournal(String(params.runDir ?? ''), { event: 'build_rollback', trigger: 'score_drop', prev_avg: prevAvg, cur_avg: curAvg, streak: rb.streak, stop: rb.stopBuild, detail: rb.detail });
  console.error(`[fade001:build-rollback] ${rb.detail}（prev=${prevAvg} cur=${curAvg}）`);
}

/** 均分回落判定（联审两对象均分·与上一轮比较）：回落 >BUILD_ROLLBACK_DROP =真 */
export function isScoreDrop(prevAvg: number | null, curAvg: number | null): boolean {
  if (prevAvg === null || curAvg === null) return false;
  return (prevAvg - curAvg) > BUILD_ROLLBACK_DROP;
}

/** 守卫：diff 路径全在白名单内+冻结清单零触+体量≤上限——越界不采纳（§4 第二道） */
export function buildGuard(changedFiles: string[], lineDelta: number, tcRoot: string): { ok: boolean; reason: string } {   // CTO 12:46 修：Path 类型名误写（本意 string）
  if (changedFiles.length > BUILD_MAX_FILES) return { ok: false, reason: `体量超限：${changedFiles.length} 文件 > ${BUILD_MAX_FILES}` };
  if (Math.abs(lineDelta) > BUILD_MAX_LINES) return { ok: false, reason: `体量超限：${Math.abs(lineDelta)} 行 > ${BUILD_MAX_LINES}` };
  // 修6（CTO 探针形落定）：施工工作树=TriCompany 仓→diff 吐**相对形**（runtime/cognition/x.py）——
  // 归一=补仓名前缀再比对（白名单与冻结清单同一套归一）；**冻结判定提白名单前**（拒因准）。
  const normalize = (f: string): string => {
    let n = f.replace(/\\/g, '/').replace(/^\.\//, '');
    if (!n.startsWith('TriCompany/') && !n.startsWith('TriRMC/')) n = 'TriCompany/' + n;   // 施工基座仓相对形补仓名
    return n;
  };
  for (const f of changedFiles) {
    const norm = normalize(f);
    // DP-009 五轮实锚（CTO 16:47 前·代理真提交后被误拒）：build-report.json=任务书强制
    // 产物（落仓根）·非施工改动——白名单/冻结之外豁免（其余路径照判）
    if (norm === 'TriCompany/build-report.json') continue;
    if (BUILD_FROZEN_PREFIXES.some((p) => norm === p || norm.startsWith(p))) return { ok: false, reason: `碰冻结清单：${norm}（整轮施工作废）` };
    const inWl = BUILD_PATH_WHITELIST.some((p) => norm.startsWith(p));
    if (!inWl) return { ok: false, reason: `路径越白名单：${norm}` };
  }
  return { ok: true, reason: '守卫全过' };
}

/** DP-057b 主步：链外独立施工步（触发三条件→隔离施工→守卫→留痕三态落运行目录） */
/** 修乙（CTO 20:59）：条目施工提示读取——build_hint 优先·fallback target（只此两键·禁猜其他·
 *  双缺=空串→跳过）。导出供断言测试。 */
export function buildHintOf(it: Record<string, unknown>): string {
  const h = it[BUILD_TARGET_HINT_KEY];
  if (typeof h === 'string' && h.trim()) return h;
  const t = it.target;
  return typeof t === 'string' && t.trim() ? t : '';
}

/** DP-014-4（P2·M2-1 骨架 TMV cf2210aee §四接入点）：test 态无已签件且 evolve<8 → 生成 1 件草稿。
 *  特征开关 FADE_CHARTER_AUTOGEN=1（缺省关）。生成=python charter_draft_gen（template 形·零模型调用
 *  ——dsh 引擎形候河源二期·CTO 复核面「走 dsh 代理不裸跑」在 template 形=不调任何模型更保守）。
 *  成功 journal charter_draft_ready·失败 journal charter_draft_rejected{code}·本轮不施工（等签）。 */
export async function maybeAutogenDraft(io: RoundRunnerIo, st: RunnerState, params: RoundParams, runDir: string): Promise<void> {
  if (process.env.FADE_CHARTER_AUTOGEN !== '1') return;
  const flag = readFlag(io).flag;
  if (flag !== 'test') return;
  if ((st.evolve_attempts ?? 0) >= 8) return;
  const week = normWeek(params.toWeek);   // R3：toWeek+长格式（短形=null→静默早退·生成面零阻断）
  const tmvRootS = String(params.tmvRoot ?? '');
  const runId = String(params.run_id ?? '');
  if (!tmvRootS || !runId || !runDir || !week) return;
  const stagingRoot = path.join(tmvRootS, 'docs', 'workflow', 'operating-records', week, 'charter-staging');
  const stageDir = path.join(stagingRoot, runId);
  if (existsSync(stageDir) && readdirSync(stageDir).some((f) => f.endsWith('.json'))) return;   // 有件=走施工/等签面
  const tcRoot = String(process.env.TRICO_TC_ROOT ?? '');
  if (!tcRoot) return;
  const py = process.env.FADE_PYTHON ?? 'python3';
  try {
    const r = spawnSync(py, ['-m', 'runtime.cognition.charter_draft_gen',
      '--run-dir', runDir, '--run-id', runId, '--staging-dir', stagingRoot,
      '--evolve-attempts', String(st.evolve_attempts ?? 0)], {
      cwd: tcRoot, encoding: 'utf8', timeout: 120_000,
      env: { ...process.env, PYTHONPATH: appendPyPath(process.env.PYTHONPATH, tcRoot) },
    });
    if (r.status === 0) {
      appendStateJournal(runDir, { event: 'charter_draft_ready', run_id: runId, attempts: st.evolve_attempts ?? 0 });
    } else {
      let code = '';
      try { code = String((JSON.parse(String(r.stdout ?? '{}')) as Record<string, unknown>).code ?? ''); } catch { code = ''; }
      appendStateJournal(runDir, { event: 'charter_draft_rejected', run_id: runId, code: code || `rc=${r.status}`, tail: String(r.stderr ?? '').slice(-200) });
    }
  } catch (e) {
    appendStateJournal(runDir, { event: 'charter_draft_rejected', run_id: runId, code: 'spawn_error', detail: e instanceof Error ? e.message : String(e) });
  }
}

// ── DP-016-4（CEO 2026-12-01 13:36 批·P3 synthetic 兜底·三限定）──────────────
// 背景：本地联审七席 absent（dsh 缺失·台账 1341/1342）→ synthetic 兜底分可能流入采纳门。
// 三限定：①grade.source="synthetic" 标记（类型面）②双前置门对 synthetic 拒
// （code=grade_synthetic_not_adoptable）③synthetic-* 文件名前缀（产物可辨）。
// 纯新增拒因·既有九案（C4-b 九案+L2-1）零改。

/** grade 来源标记：真联审="joint"；兜底="synthetic"（不可采纳）。 */
export interface GradeSourceMark {
  a?: number | null;
  b?: number | null;
  source?: 'joint' | 'synthetic' | string;
}

/** 双前置门的评分面对 synthetic 拒（DP-016-4 ②）：a/b 非 null 且在位≠synthetic 才可采纳。
 *  grade_absent=缺分；grade_synthetic_not_adoptable=兜底分（须真联审 grade）。 */
export function adoptScoreGate(grade: GradeSourceMark | null): { ok: boolean; code?: string; detail?: string } {
  if (!grade) return { ok: false, code: 'grade_absent', detail: 'grade 缺（双前置门·评分不在位）' };
  if (typeof grade.a !== 'number' || typeof grade.b !== 'number') {
    return { ok: false, code: 'grade_absent', detail: `a=${String(grade.a)} b=${String(grade.b)}（须双维非 null）` };
  }
  if (String(grade.source ?? '') === 'synthetic') {
    return { ok: false, code: 'grade_synthetic_not_adoptable', detail: 'synthetic 兜底分不可采纳（须真联审 grade·a/b 非 null 且 source=joint）' };
  }
  return { ok: true };
}

/** synthetic 产物文件名前缀（DP-016-4 ③）：兜底产物可辨（synthetic-<kind>-<ts>.json）。 */
export function syntheticFileName(kind: string, ts: string): string {
  const safe = ts.replace(/[-:.]/g, '');
  return `synthetic-${kind}-${safe}.json`;
}

export async function runCharterBuild(io: RoundRunnerIo, st: RunnerState, params: RoundParams, runDir: string, charterOverride?: string, outsideLoop?: boolean, itemsRange?: string): Promise<BuildStepResult> {
  // ── S4（CTO 2026-12-02 判形·dp021）：施工可执行性断言集起跑前五断言（A2a/A3/A4/A5/A6）——
  // 失败=**fail 归因码+journal build_assert_fail{code}**·禁任何形态回落到 skipped（「静默 skipped
  // 比失败更贵」）。A1/A2b/A2c 在跑中/跑后由调用面（build-report×diff 双证/信号/截断）消费断言库。
  {
    const _pre = preRunAsserts({
      maxBufferBytes: Number(process.env.FADE_BUILD_MAXBUFFER ?? String(64 * 1024 * 1024)),
      roundCount: st.round_count ?? 0,
      maxRounds: Number(process.env.FADE_MAX_ROUNDS ?? '8'),
      toWeek: params.toWeek,
      cliPresent: true,   // CLI 探针在 agent 层（claude/dsh 二形·此处占位 true；agent 缺=spawn 层 A5 明报）
      items: [],          // items 面在 charter 解析后补判（A6 在施工前二次断言）
    });
    for (const w of (_pre.warns ?? [])) {
      appendStateJournal(runDir, { event: w, run_id: String(params.run_id ?? '') });   // CTO 22:29 微笔②
    }
    if (!_pre.ok) {
      for (const f of _pre.failures) {
        appendStateJournal(runDir, { event: 'build_assert_fail', code: f.code, detail: f.detail });
      }
      return { action: 'failed', reason: `build_assert_fail: ${_pre.failures.map((f) => f.code).join(',')}` } as BuildStepResult;
    }
  }
  const flag = readFlag(io).flag;
  // 复核修2：消费对象=**签过的暂存件**（charterOverride 显式或按运行号到暂存束取签过件·先拉取再过门）
  // ——运行目录里那份是未签件（生成形），不能作施工输入。
  const tcCand = process.env.TRICO_TC_ROOT || '';
  const tcBase = tcCand && existsSync(tcCand) ? tcCand : '';
  if (!tcBase) return { action: 'skipped', reason: 'TRICO_TC_ROOT 未设（施工基座未知·不猜）', skip_reason: 'guard_skip' };
  let charterRef = charterOverride || '';
  if (!charterRef) {
    // 修3+修4（CTO 复核）：消费仓=段一用的**本仓**（tmvRoot——束落在本仓当周目录）·先拉取；
    // 文件名不猜——扫束目录下**全部 JSON**·取过批门的那个。
    const week = normWeek(params.toWeek);   // R3：toWeek+长格式（短形=null→束面跳过·skip 留痕）
    const tmvRootS = String(params.tmvRoot ?? '');
    if (tmvRootS && week) {
      try {
        spawnSync('git', ['-C', tmvRootS, 'pull', '--ff-only', 'origin', 'dev'], { encoding: 'utf8', timeout: 120_000 });
      } catch { /* 拉取失败不阻（束缺席→skip 留痕） */ }
      const stageDir = path.join(tmvRootS, 'docs', 'workflow', 'operating-records', week, 'charter-staging', String(params.run_id ?? ''));
      if (existsSync(stageDir)) {
        const cands = readdirSync(stageDir).filter((f) => f.endsWith('.json')).sort();
        for (const c of cands) {
          try {
            if (charterGateCheck(readFileSync(path.join(stageDir, c))).code === 'PASS') {
              charterRef = path.join(stageDir, c);
              break;
            }
          } catch { /* 坏卷跳过 */ }
        }
      }
    }
  }
  if (!charterRef || !existsSync(charterRef)) return { action: 'skipped', reason: '暂存束无签过任务书（生成件不进施工·段一/段二通路未通）', skip_reason: 'no_hint' };
  let gatePass = false;
  try {
    gatePass = charterGateCheck(readFileSync(charterRef)).code === 'PASS';
  } catch { gatePass = false; }
  // ── DP-014-2（P2 §五之二三处出入·COS 代批层 2）：施工步前判定 ─────────────
  // ①停闸独立件（不借 flag_state）：runDir/stop_gate.json 存在即停·journal evolve_stopped_gate
  try {
    const _sg = path.join(runDir, 'stop_gate.json');
    if (existsSync(_sg)) {
      const _sgv = JSON.parse(readFileSync(_sg, 'utf8')) as Record<string, unknown>;
      appendStateJournal(runDir, { event: 'evolve_stopped_gate', stopped_by: _sgv.stopped_by ?? null, reason: _sgv.reason ?? null, at: _sgv.at ?? null });
      return { action: 'skipped', reason: `进化停闸（${String(_sgv.stopped_by ?? '?')}：${String(_sgv.reason ?? '')}）`, skip_reason: 'guard_skip' };
    }
  } catch { /* 停闸读取零阻断（坏卷=照常判·不静默放行另议） */ }
  // ②COS 代批三层 2 判（纯件面层 1 已过=gatePass；层 2=运行期态对照）
  let _authz: Record<string, unknown> = {};
  try {
    const _ca = JSON.parse(readFileSync(charterRef, 'utf8')) as Record<string, unknown>;
    _authz = (_ca.authorization as Record<string, unknown>) ?? {};
  } catch { _authz = {}; }
  if (String(_authz.mode ?? '') === 'cos_delegated') {
    // ③判据三：test 态 ∧ batch_no===evolve_attempts（双写一真源·件上留痕 vs 运行期真源）∧ <8
    if (flag !== 'test') {
      appendStateJournal(runDir, { event: 'evolve_batch_mismatch', why: 'not_test', flag });
      return { action: 'skipped', reason: `代批件须 test 态施工（现 flag=${flag}）`, skip_reason: 'guard_skip' };
    }
    const _bn = Number(_authz.batch_no);
    const _evA = st.evolve_attempts ?? 0;
    if (_bn !== _evA) {
      appendStateJournal(runDir, { event: 'evolve_batch_mismatch', why: 'batch_no_ne_state', batch_no: _authz.batch_no, evolve_attempts: _evA });
      return { action: 'skipped', reason: `代批件 batch_no=${String(_authz.batch_no)} ≠ 运行期 evolve_attempts=${_evA}（防绕过·双写一真源）`, skip_reason: 'guard_skip' };
    }
    if (_evA >= 8) {
      appendStateJournal(runDir, { event: 'evolve_batch_mismatch', why: 'attempts_ge_8', evolve_attempts: _evA });
      return { action: 'skipped', reason: `进化已达 8 次上限（evolve_attempts=${_evA}·转 debug 候 CEO 手动批）`, skip_reason: 'round_exhausted' };
    }
    appendStateJournal(runDir, {
      event: 'charter_delegated_approved',
      batch_no: _authz.batch_no ?? null, batch_cap: _authz.batch_cap ?? null,
      score_at_entry: _authz.score_at_entry ?? null,
      fingerprint: String((_authz as Record<string, unknown>).delegation_ref ?? ''),
      cos_sign_at: String(_authz.approved_at ?? ''),
    });
  }
  // 触发三条件（裁决附加：步结果三态逐轮落运行目录）+复核修3（采纳开关=拒绝·回退引擎后批）
  // CTO 二轮裁：循环外显式调用（outsideLoop·人或席位按派工发起）不受态判定约束——其余三条件照旧
  if (flag !== 'test' && !outsideLoop) return { action: 'skipped', reason: `flag=${flag}（非 test 不接·debug 走挂树通道）`, skip_reason: 'guard_skip' };
  if (!gatePass) return { action: 'skipped', reason: `任务书未过批门（${charterRef}）`, skip_reason: 'guard_skip' };
  if (st.build_rollback_pending) return { action: 'skipped', reason: '上轮施工待回退（回退未消化·不叠新施工）', skip_reason: 'guard_skip' };
  const adopt = process.env.FADE_CHARTER_BUILD_ADOPT === '1';
  // DP-058-1 补①（阻断级·CTO 勘正：回退判定之后·streak 判定之前）：仅采纳态加
  // 上轮候选未消化不叠新施工道——影子态不加（每轮建新分支无害·不触发回退）。
  if (adopt && st.last_build_branch) {
    // r7 改判（02:28 取代等待形）：过渡期照清留痕零 waiting 面——评分缺席=消化面
    // grade_absent 承载·补①道只记 skipped 事件（build_candidate_waiting 取消）
    appendStateJournal(String(params.runDir ?? ''), { event: 'build_step_skipped', reason: 'candidate_undigested' });
    return { action: 'skipped', reason: '上轮候选未消化·不叠新施工（采纳态）', skip_reason: 'guard_skip' };
  }
  if ((st.build_fail_streak ?? 0) >= 2) return { action: 'skipped', reason: '连续两次施工致败——施工步停·转 debug 候 CEO', skip_reason: 'guard_skip' };
  const runId = String(params.run_id ?? `r${st.round_count ?? 0}`);
  const round = st.round_count ?? 0;
  const branch = `fade001/evolve/${runId}/r${round + 1}`;
  // 工作树：主检出 sibling 隔离 worktree（TriCompany 仓·第一期施工面=链认知代码）
  const wtPath = path.join(path.dirname(tcBase), `fade001-evolve-wt-${runId}-r${round + 1}`);
  const wtAdd = spawnSync('git', ['-C', tcBase, 'worktree', 'add', wtPath, '-b', branch], { encoding: 'utf8', timeout: 60_000 });
  if (wtAdd.status !== 0) return { action: 'skipped', reason: `worktree 建立失败: ${(wtAdd.stderr || '').slice(-120)}`, skip_reason: 'io_broke' };
  const baseCommit = (spawnSync('git', ['-C', wtPath, 'rev-parse', 'HEAD'], { encoding: 'utf8', timeout: 30_000 }).stdout || '').trim();
  // 任务书条目→施工指令（无提示条目=跳过不猜〔§3〕；文档/制度类不施工退文档线）
  let items: Array<Record<string, unknown>> = [];
  try {
    const ch = JSON.parse(readFileSync(charterRef, 'utf8')) as Record<string, unknown>;
    items = Array.isArray(ch.items) ? (ch.items as Array<Record<string, unknown>>) : [];
  } catch { return { action: 'skipped', reason: '任务书解析失败（不猜）' }; }
  // 单条影子形（CTO 裁 20:38）：--items N-M 条目范围（1 基闭区间·抽一条验通路不跑全量）
  let scoped = items;
  if (itemsRange) {
    const mR = itemsRange.match(/^(\d+)-(\d+)$/);
    if (mR) scoped = items.slice(Number(mR[1]) - 1, Number(mR[2]));
  }
  // 修乙（CTO 20:59）：build_hint 读法 fallback target——库内版签批件 0 build_hint·
  // target 74/74 全有（语义=目标工件路径）·只 fallback target 禁猜其他字段（守无提示不猜）；
  // 双缺=跳过（buildable 空→skipped 不动）。读取逻辑=buildHintOf（模块级·供断言测试）
  const buildable = scoped.filter((it) => buildHintOf(it).trim() !== '');
  if (!buildable.length) return { action: 'skipped', reason: '任务书条目零 build_hint 且零 target（无提示不猜·跳过）' };
  // 河源运行目录路径→开发区工作树路径映射（过渡形：hint 全为 /srv/fleet 绝对路径·
  // worktree=同构仓检出——代理在 worktree 内按映射路径可真改。根治=生成器出模板形+仓内相对 hint）
  const wtPosix = wtPath.replace(/\\/g, '/');
  const tmvPosix = String(params.tmvRoot ?? '').replace(/\\/g, '/');
  const pathMap = (t: string) => t
    .replace(/\/srv\/fleet\/TriCompany/g, wtPosix)
    .replace(/\/srv\/fleet\/TriMetaverse/g, tmvPosix);
  const itemLines = buildable.map((it, i) =>
    `${i + 1}. [${String(it.opinion_id ?? '?')}] ${String(it.title ?? '')}\n   目标提示(${BUILD_TARGET_HINT_KEY}): ${pathMap(buildHintOf(it))}\n   change: ${pathMap(String(it.change ?? ''))}\n   verify: ${pathMap(String(it.verify ?? ''))}\n   rollback: ${pathMap(String(it.rollback ?? ''))}`).join('\n');
  const prompt = [
    '你是 fade-001 施工代理（DP-057b·隔离工作树无头会话）。逐条完成下列任务书条目的代码改动。',
    `硬约束五条：①**先**写 build-report.json 骨架（items 全量 done=false 先行落盘）·每完成一条即时更新；②每条完成后立即 git add -A && git commit——未 commit=该条未完成；③路径白名单=${BUILD_PATH_WHITELIST.join('、')}（越界=整轮作废）；④冻结清单零触=${BUILD_FROZEN_PREFIXES.join('、')}；⑤体量上限 ≤${BUILD_MAX_FILES} 文件 · ${BUILD_MAX_LINES} 行 · 只提交到当前分支（禁止 merge/push）。`,
    '产出：每条要么有对应提交，要么在 build-report.json 明示不做理由；映射不到的条目原样标注。',
    'build-report.json 落仓库根：{items:[{opinion_id,done:boolean,files:[],selftest:string,skip_reason?}],totals:{files,lines}}。',
    '（commit 已提为硬约束①·此处不再重复）',
    '任务书条目：', itemLines,
  ].join('\n');
  // 复核修4：施工代理权限约束（工具白名单+env 白名单——令牌类零透传·非守护进程完整环境）
  const buildEnv: NodeJS.ProcessEnv = {};
  for (const k of BUILD_ENV_ALLOW) if (process.env[k] !== undefined) buildEnv[k] = process.env[k];
  // DP-009 三修①：spawn 前剥 model 后缀（真 ID=_MODEL 剥 [1M] 等·见 stripModelSuffix 注释）
  const strippedEnv = stripModelSuffix(buildEnv);
  strippedEnv.CLAUDECODE = '';
  // DP-057b 增项（COS 台账 1281·CTO 08:18 读数）：工具面真限定三件（--tools 最小集/
  // --disallowedTools 排除/--settings deny 规则）——**设置件定义补齐**（21:31 前替换时漏保留·实锚修）
  const buildSettings = {
    permissions: { deny: ['Bash(git push:*)', 'Bash(git merge:*)', 'Bash(git remote:*)',
      'Bash(git fetch:*)', 'Bash(git pull:*)', 'Bash(curl:*)', 'Bash(wget:*)', 'WebFetch', 'WebSearch'] },
  };
  const settingsPath = path.join(wtPath, 'build-settings.json');
  const emptyMcpPath = path.join(wtPath, 'empty-mcp.json').replace(/\\/g, '/');
  writeFileSync(emptyMcpPath, JSON.stringify({ mcpServers: {} }, null, 2) + '\n', 'utf8');
  writeFileSync(settingsPath, JSON.stringify(buildSettings, null, 2) + '\n', 'utf8');
  // DP-20261130-012（CTO 21:25 方案 TMV 61e70aaf2）:施工代理走抽象层 build_agent——
  // env FADE_BUILD_AGENT=claude|dsh（缺省 claude=现行为不动）·四约束/守卫/report 零改
  const _agent = getBuildAgent();
  const _spec: BuildAgentSpec = {
    prompt, cwd: wtPath, env: strippedEnv, timeoutMs: BUILD_TIMEOUT_MS,
    maxBuffer: 64 * 1024 * 1024,
    maxTurns: 80,
    allowedTools: BUILD_ALLOWED_TOOLS,
    disallowedTools: ['WebFetch', 'WebSearch', 'NotebookEdit', 'EnterWorktree', 'ExitWorktree', 'Monitor', 'PushNotification'],
    tools: ['Read', 'Edit', 'Write', 'Glob', 'Grep', 'Bash'],
    model: strippedEnv.ANTHROPIC_MODEL || '',
    settingsPath, mcpConfigPath: emptyMcpPath,
  };
  const r = _agent.run(_spec);   // claudeAgent 现形全加固保留·dshAgent headless 形（零凭据面）
  // 守卫（第二道·复核修5/6/7）：基 commit=建树时 HEAD——diff base..HEAD 真算+提交号前进判（非 commit 词面）+shortstat 真行数
  const headCommit = (spawnSync('git', ['-C', wtPath, 'rev-parse', 'HEAD'], { encoding: 'utf8', timeout: 30_000 }).stdout || '').trim();
  const advanced = !!baseCommit && !!headCommit && baseCommit !== headCommit;   // 修5：提交号前进=真施工
  const gDiff = spawnSync('git', ['-C', wtPath, 'diff', '--name-only', `${baseCommit}..${headCommit}`], { encoding: 'utf8', timeout: 30_000 });
  const gStat = spawnSync('git', ['-C', wtPath, 'diff', '--shortstat', `${baseCommit}..${headCommit}`], { encoding: 'utf8', timeout: 30_000 });
  const changedFiles = (gDiff.stdout || '').split('\n').map((x) => x.trim()).filter(Boolean);
  const sm = (gStat.stdout || '').match(/(\d+) files? changed(?:, (\d+) insertions?\(\+\))?(?:, (\d+) deletions?\(-\))?/);
  const lineDelta = sm ? Number(sm[2] ?? 0) + Number(sm[3] ?? 0) : 0;   // 修7：真行数（+/-合计）
  // DP-009 五修②（CTO 16:27·无条件证据快照·守卫判定前）：不只 reportOk——git status/diff/log
  // 三读数无条件落 evidence-<round>/（第四轮打满时「连做了多少都不知道」教训修）+report 存在则附
  try {
    if (existsSync(runDir)) {
      const evDir = path.join(runDir, `evidence-${round}`);
      mkdirSync(evDir, { recursive: true });
      const _cap = (cmd: string[]) => { try { return spawnSync('git', ['-C', wtPath, ...cmd], { encoding: 'utf8', timeout: 30_000 }).stdout || ''; } catch { return ''; } };
      writeFileSync(path.join(evDir, 'git-status.txt'), _cap(['status', '--short']), 'utf8');
      writeFileSync(path.join(evDir, 'git-diff-stat.txt'), _cap(['diff', '--stat']), 'utf8');
      writeFileSync(path.join(evDir, 'git-log.txt'), _cap(['log', '--oneline', '-3']), 'utf8');
      const _brp = path.join(wtPath, 'build-report.json');
      if (existsSync(_brp)) copyFileSync(_brp, path.join(evDir, 'build-report.json'));
    }
  } catch { /* 证据快照零阻断 */ }
  const guard = buildGuard(changedFiles, lineDelta, path.dirname(wtPath));
  const reportOk = existsSync(path.join(wtPath, 'build-report.json'));
  const result: BuildStepResult = guard.ok && advanced && r.status === 0 && reportOk
    ? { action: 'built', reason: `施工完成（影子态·不采纳——基 ${baseCommit.slice(0, 8)}→${headCommit.slice(0, 8)}·${changedFiles.length} 文件 ${lineDelta} 行）`, branch, build_report_ref: 'build-report.json' }
    : { action: 'guard-rejected', reason: `施工未过守卫: ${guard.reason}${advanced ? '' : '（提交号未前进=未真施工）'}${reportOk ? '' : '（build-report.json 缺）'} rc=${r.status}`, stderr_tail: String(r.stderr ?? '').slice(-500), stdout_tail: String(r.stdout ?? '').slice(-500), signal: r.signal ?? null, error_code: r.errorCode || '' };
  // 三态落运行目录（execution-manifest 补 build_report_ref+步结果+守卫读数）
  try {
    if (existsSync(runDir)) {
      const emPath = path.join(runDir, 'execution-manifest.json');
      if (existsSync(emPath)) {
        const em = JSON.parse(readFileSync(emPath, 'utf8')) as Record<string, unknown>;
        em.build_step = { round, action: result.action, reason: result.reason, branch: result.branch ?? null,
          base_commit: baseCommit || null, head_commit: headCommit || null, changed_files: changedFiles, line_delta: lineDelta, adopt };
        if (result.action === 'built') {
          em.build_report_ref = path.join(wtPath, 'build-report.json');
          st.last_build_base = baseCommit;   // 复核修2：施工前基线记入 state（回退引擎从这里取）
          st.last_build_branch = branch;
          st.last_build_adopt = adopt;       // CTO ④：记分支产出时采纳态（回退门控比对用）
          st.last_build_round = round;       // DP-058-1 补③：候选产出轮（审计锚·不分 adopt）
        }
        writeFileSync(emPath, JSON.stringify(em, null, 1) + '\n', 'utf8');
      }
      writeFileSync(path.join(runDir, 'evolve.sha'), `${branch}\n${result.action}\n`, 'utf8');
    }
  } catch { /* 留痕零阻断 */ }
  // CTO 23:34 裁（cleanup 保留策略·BOD 转）：evidence_captured 先落 journal→再清 worktree——
  // **保留面=分支** `fade001/evolve/<run>/<r>`（轻量引用·防 git gc·事后 git show 可取 diff=复核前提）·
  // worktree 可清（重）但清前 build-report/git-log/diff-stat 已复制 runDir/evidence-<round>/（守卫判定前）·
  // 清理触发=journal evidence_captured 之后。built 态分支保留待复核（其余态同形·分支本就留）。
  captureEvidenceThenCleanup(String(params.runDir ?? ''), wtPath, tcBase, round, {
    action: result.action, branch, head_commit: headCommit || null, base_commit: baseCommit || null,
  });
  return result;
}

/** cleanup 保留策略（CTO 23:34 裁·抽函数供白盒）：journal evidence_captured→清 worktree。
 *  分支不删（保留面·复核前提）；journal 失败不阻清理（留痕零阻断）。 */
export function captureEvidenceThenCleanup(
  runDir: string, wtPath: string, tcBase: string, round: number,
  meta: { action: string; branch: string; head_commit: string | null; base_commit: string | null },
): void {
  try {
    appendStateJournal(runDir, {
      event: 'evidence_captured',
      action: meta.action,
      branch: meta.branch,                     // 分支保留=复核前提（不删）
      base_commit: meta.base_commit,
      head_commit: meta.head_commit,
      evidence_dir: `evidence-${round}`,
      report_kept: meta.action === 'built',    // built=保留待复核·其余照旧清
    });
  } catch { /* 留痕零阻断 */ }
  try {
    spawnSync('git', ['-C', tcBase, 'worktree', 'remove', '--force', wtPath], { encoding: 'utf8', timeout: 60_000 });
  } catch { /* 清理零阻断 */ }
}

/** CEO 裁决事件源（round-queue/state/ceo-ruling.json 落卷=体内 await 事件源·>72h 升级催办挂起保持） */
async function awaitCeoRuling(io: RoundRunnerIo, st: RunnerState, params: RoundParams): Promise<'continue' | 'terminate' | 'absent'> {
  const p = path.join(io.queueRoot, 'state', 'ceo-ruling.json');
  if (!existsSync(p)) return 'absent';
  let vol: { ruling?: string; run_id?: string; round_count?: number; signed_at?: string };
  try {
    vol = JSON.parse(readFileSync(p, 'utf8'));
  } catch {
    return 'absent';
  }
  // DP-030 防御面（CTO 急修·与 preflight check_ceo_ruling 同构）：
  // ①三绑：run_id 匹配本 run + round_count 必带 + signed_at；⑤旧件缺键=absent 不认（旧 continue 作废需重签）
  const rid = String(params.run_id ?? '');
  if (!vol?.run_id || vol.round_count === undefined || !vol.signed_at) {
    console.error('[fade001:ceo-ruling] rejected: legacy file missing run_id/round_count/signed_at (DP-030)');
    return 'absent';
  }
  if (String(vol.run_id) !== rid) {
    console.error(`[fade001:ceo-ruling] rejected: cross-run file run_id=${String(vol.run_id)} != ${rid} (DP-030)`);
    return 'absent';
  }
  // ②一纸一轮：消费戳比对
  const ref = `${vol.run_id}:${vol.round_count}`;
  if (st.ruling_consumed_ref === ref) {
    console.error(`[fade001:ceo-ruling] rejected: already consumed ${ref} (DP-030)`);
    return 'absent';
  }
  // CTO 2026-11-23 键名 drift 修：同工件两键名（preflight 读 decision / 本面旧读 ruling）——decision 主·ruling 兼容
  const decision = String((vol as { decision?: string }).decision ?? vol.ruling ?? '').toLowerCase();
  if (decision === 'continue') {
    st.ruling_consumed_ref = ref;   // ③消费即写戳（下一轮不可复用）
    writeRunnerState(io, st);
    return 'continue';
  }
  if (decision === 'terminate') return 'terminate';
  return 'absent';
}

/** 轮间参数推进（自主迭代·白名单投影零密值） */
function nextRoundParams(st: RunnerState, prev: RoundParams): RoundParams {
  return { ...prev, round: (typeof prev.round === 'number' ? prev.round : 0) + 1, round_count: st.round_count };
}
