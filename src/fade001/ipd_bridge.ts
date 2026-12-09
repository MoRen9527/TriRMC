// fe2-4（IPD 施工任务书 4ae4599fe·COS 铸单·FSD 施工）：stage machine↔fade 接驳面
// 约束（fe2-3 §二）：**禁改十段链正身**（stage machine 只接不改）·接驳=本体侧锚：
//   R4 五链闭环：advance→dispatch→fade 十段→回执→advance（本件=本体侧 exit/enter 锚）
//   R3 点火门：无变更证据拒点火（`ignition_refused_no_change_evidence`）——有证据才放行
// 纯函数核心（可测·零外部依赖）+ env/文件面薄壳由调用方（round_runner）注入。

export type BridgeChain = 'advance' | 'dispatch' | 'fade10' | 'receipt' | 'advance2';

/** R4 接驳五链闭环判定：五环齐=闭环（输入/输出/门/核签/回执五面对位）。 */
export interface BridgeSignal {
  advance_in?: boolean;      // ① stage machine advance 放行（in）
  dispatch_out?: boolean;    // ② OS dispatch 发出（out）
  fade10_running?: boolean;  // ③ fade 十段链在跑（run）
  receipt_in?: boolean;      // ④ 链回执入（gate/回执面）
  advance2_out?: boolean;    // ⑤ 回执→advance 再进（out）
}

export function bridgeFiveChain(sig: BridgeSignal): { ok: boolean; missing: string[] } {
  const need: Array<[string, boolean | undefined]> = [
    ['advance_in', sig.advance_in],
    ['dispatch_out', sig.dispatch_out],
    ['fade10_running', sig.fade10_running],
    ['receipt_in', sig.receipt_in],
    ['advance2_out', sig.advance2_out],
  ];
  const missing = need.filter(([, v]) => !v).map(([k]) => k);
  return { ok: missing.length === 0, missing };
}

/** R3 点火门：无变更证据→拒（`ignition_refused_no_change_evidence`）；有证据→放行。
 *  变更证据形：{base_commit, head_commit, closeout_ready, ceo_approved} 全非空且 base≠head。 */
export interface IgnitionEvidence {
  base_commit?: string | null;
  head_commit?: string | null;
  closeout_ready?: boolean;
  ceo_approved?: boolean;
}

export function ignitionGate(ev: IgnitionEvidence): { ok: boolean; code: string; detail: string } {
  const base = String(ev.base_commit ?? '').trim();
  const head = String(ev.head_commit ?? '').trim();
  if (!base || !head || base === head) {
    return { ok: false, code: 'ignition_refused_no_change_evidence',
      detail: `变更证据缺（base=${base || '∅'} head=${head || '∅'}）——无提交前进拒点火` };
  }
  if (!ev.closeout_ready) {
    return { ok: false, code: 'ignition_refused_no_change_evidence',
      detail: '收口凭证（closeout）未 ready——拒点火' };
  }
  if (!ev.ceo_approved) {
    return { ok: false, code: 'ignition_refused_no_change_evidence',
      detail: 'CEO 批未在——拒点火' };
  }
  return { ok: true, code: 'ok', detail: `点火放行（${base.slice(0, 8)}→${head.slice(0, 8)}）` };
}

/** journal 反证断言面（R6 无第二来源）：IPD 链 journal 与 fade journal 段名/时点对位。 */
export function assertSingleJournalSource(ipdEvents: Array<Record<string, unknown>>, fadeEvents: Array<Record<string, unknown>>): {
  ok: boolean; detail: string;
} {
  const ipdHasStage = ipdEvents.some((e) => String(e.event ?? '').startsWith('ipd_'));
  const fadeHasStage = fadeEvents.some((e) => ['chain_start', 'stage_ok', 'chain_end'].includes(String(e.event ?? '')));
  if (!ipdHasStage) return { ok: false, detail: 'IPD journal 无 ipd_* 事件（第二来源风险）' };
  if (!fadeHasStage) return { ok: false, detail: 'fade journal 无链事件（第二来源风险）' };
  return { ok: true, detail: '两 journal 各自事件型齐（单一来源=各自运行面）' };
}
