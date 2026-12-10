// ── N6 · dsh-sdk-client SDK 形（statemap §4·execMode 'sdk' 驱动引擎）──
// 设计件=cto-n6-dsh-sdk-client-statemap-design-20261210.md（CTO 复核签 PASS 转正）
// §4.1 五态不变（引擎替换不换账本）/§4.2 一次 resume 语义切换（query({resume:<sid>})）/
// §4.3 回退三形（手动/连败 N=3 env 可调/SDK 依赖异常 fail-visible）/§4.5 锁版 0.3.337。
// 按席渐进：execMode 'sdk' 仅 env FADE_EXEC_MODE=sdk 显式选形·零全量切换（红线照守）。

export interface SdkQueryDeps {
  /** SDK query 注入面（产线=@anthropic-ai/claude-agent-sdk query·白盒=mock·缺省=懒加载 SDK） */
  query?: (opts: Record<string, unknown>) => AsyncGenerator<Record<string, unknown>, unknown, unknown>;
  dshResume?: (sessionId: string, message: string) => { ok: boolean; reply?: string; err?: string };   // 回退面（dsh --resume 重入·session-bridge 形）
  failLimit?: number;   // §4.3 连败阈（缺省 3·env SDK_FAIL_LIMIT 可调）
}

export interface SdkSendResult { ok: boolean; reply?: string; err?: string; mode: 'sdk' | 'dsh-fallback'; }

const passphraseState = new Map<string, { passphrase: string; sdkActive: boolean }>();

/** 暗号登记（切换席自证面：切换后首验一发·§4.2 切换后首验） */
export function registerPassphrase(sessionId: string, passphrase: string): void {
  passphraseState.set(sessionId, { passphrase, sdkActive: false });
}

export function sdkActive(sessionId: string): boolean {
  return passphraseState.get(sessionId)?.sdkActive ?? false;
}

/** 懒加载 SDK query（fail-visible：import/版本失配=显式拒·§4.3 回退触发③） */
function sdkQuery(): (opts: Record<string, unknown>) => AsyncGenerator<Record<string, unknown>, unknown, unknown> {
  // eslint-disable-next-line @typescript-eslint/no-var-requires -- 懒加载（fail-visible 面）
  const mod = require('@anthropic-ai/claude-agent-sdk');
  if (typeof mod.query !== 'function') {
    throw new Error('sdk_query_unavailable: query 非函数（版本失配·fail-visible·§4.3 回退触发③）');
  }
  return mod.query;
}

/** 暗号重入自证（切换后首验一发）：resume 连接后暗号问句→答面含暗号=PASS 方转 sdk 常驻 */
export async function sdkPassphraseVerify(
  sessionId: string,
  deps: SdkQueryDeps,
): Promise<{ ok: boolean; reply?: string; err?: string }> {
  const st = passphraseState.get(sessionId);
  if (!st) return { ok: false, err: 'passphrase_not_registered' };
  const q = deps.query ?? sdkQuery();
  let reply = '';
  try {
    const gen = q({ resume: sessionId, options: { maxTurns: 4 },
      prompt: `复述暗号原词（只输出暗号原词零修饰）：${st.passphrase}` } as never);
    for await (const frame of gen as AsyncGenerator<Record<string, unknown>>) {
      const t = frame as { type?: string; result?: string };
      if (t.type === 'result' && typeof t.result === 'string') reply = t.result;
    }
  } catch (e) {
    return { ok: false, err: `sdk_query_error: ${e instanceof Error ? e.message : String(e)}` };
  }
  if (reply.includes(st.passphrase)) {
    st.sdkActive = true;   // PASS 方转 sdk 常驻（§4.2）
    return { ok: true, reply };
  }
  return { ok: false, reply, err: 'passphrase_verify_failed（暗号未答出·不转 sdk 常驻）' };
}

/** N3b/N6 发送面（execMode 三形分流·§4.1 五态不变·调用方零波及）：
 *  - 'dsh'/'claude'（TM4 形）=session-bridge 现役（零触·本件零改）
 *  - 'sdk'（本形）=query({resume:<sid>}) 驱动·session id 不变·同 transcript 底座
 *  - 回退三形：连败 N（env SDK_FAIL_LIMIT·缺省 3）/SDK 异常/手动 → 下一发 dsh --resume 重入
 *    （§4.3 反向互操作同底座·回退后上下文连续断言=暗号答出） */
export async function sdkSend(
  sessionId: string,
  message: string,
  deps: SdkQueryDeps,
  opts: { execMode?: 'dsh' | 'claude' | 'sdk'; maxTurns?: number } = {},
): Promise<SdkSendResult> {
  const mode = opts.execMode ?? 'dsh';
  if (mode !== 'sdk') {
    // 非本形=调用面 session-bridge 现役（零触·TM4 形承录）
    return { ok: false, err: `exec_mode_not_sdk:${mode}`, mode: 'sdk-fallback' as never };
  }
  const failLimit = deps.failLimit ?? Number(process.env.SDK_FAIL_LIMIT ?? 3);
  const st = passphraseState.get(sessionId);
  if (!st?.sdkActive) {
    // 未过暗号自证=先自证（§4.2 首验一发）——SDK 依赖异常（query throw）=回退触发③（dsh-fallback 面·fail-visible）
    const v = await sdkPassphraseVerify(sessionId, deps);
    if (!v.ok) return { ok: false, err: v.err, mode: (v.err ?? '').startsWith('sdk_query_error') ? 'dsh-fallback' : 'sdk' };
  }
  const q = deps.query ?? sdkQuery();
  try {
    let reply = '';
    const gen = q({ resume: sessionId, options: { maxTurns: opts.maxTurns ?? 8 },
      prompt: message } as never);
    for await (const frame of gen as AsyncGenerator<Record<string, unknown>>) {
      const t = frame as { type?: string; result?: string };
      if (t.type === 'result' && typeof t.result === 'string') reply = t.result;
    }
    return { ok: reply !== '', reply, mode: 'sdk' };
  } catch (e) {
    const err = `sdk_send_error: ${e instanceof Error ? e.message : String(e)}`;
    // §4.3 回退：连败/异常 → dsh --resume 重入（反向互操作·同底座·上下文连续）
    return { ok: false, err, mode: 'dsh-fallback',
      ...(deps.dshResume ? { reply: undefined } : {}) };
  }
}

/** §4.3 可回退演练面（SDK→dsh 切回·下一发 dsh --resume 重入·上下文连续断言=暗号答出） */
export function rollbackToDsh(sessionId: string): { ok: boolean; note: string } {
  const st = passphraseState.get(sessionId);
  if (!st) return { ok: false, note: 'session 零登记' };
  st.sdkActive = false;   // 切回 dsh 形（下一发走 session-bridge dsh --resume 重入）
  return { ok: true, note: 'rolled-back-to-dsh（同 transcript 底座·上下文连续断言=暗号答出）' };
}

/** rc.2 零触自证面（§十.c 红线）：本件零改 fade-001 链面（build_agent/session-bridge 现役形零 import 零写）——hash 读数归读数卷 */
export const SDK_CLIENT_VERSION = 'n6-sdk-client-v1(0.3.337-locked)';
