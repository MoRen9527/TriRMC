// ── N6 白盒：dsh-sdk-client SDK 形（statemap §4·五态不变/一次 resume 切换/回退三形）──
// 运行形：node --import tsx --test test/orchestration/sdk-client.test.ts
// SDK query=mock 注入形（真跑面=真会话窗·本族=机械语义面）·负路径案具名
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  registerPassphrase, sdkActive, sdkPassphraseVerify, sdkSend, rollbackToDsh,
  type SdkQueryDeps,
} from '../../src/orchestration/sdk-client.js';

/** mock query 工厂：脚本应答表（prompt 含暗号→答暗号·含问题→答案）·零真 SDK */
function mockQuery(responder: (prompt: string) => string): SdkQueryDeps['query'] {
  return (async function* (opts: Record<string, unknown>) {
    const prompt = String(opts.prompt ?? '');
    yield { type: 'assistant', text: 'thinking' };
    yield { type: 'result', result: responder(prompt) };
  }) as SdkQueryDeps['query'];
}
const DSH: SdkQueryDeps['dshResume'] = (sid, msg) => ({ ok: true, reply: `dsh-resumed[${sid}]:${msg.slice(-20)}` });

test('§4.2 切换后首验：暗号重入 PASS → sdk 常驻转正（session id 不变·resume 语义）', async () => {
  const sid = 'sess-n6-a1';
  registerPassphrase(sid, 'TMV-7742');
  const deps: SdkQueryDeps = { query: mockQuery((p) => (p.includes('TMV-7742') ? 'TMV-7742' : '?')) };
  const v = await sdkPassphraseVerify(sid, { ...deps, dshResume: DSH });
  assert.equal(v.ok, true);
  assert.equal(sdkActive(sid), true, 'PASS 方转 sdk 常驻');
  const sent = await sdkSend(sid, '问题面', { ...deps, dshResume: DSH }, { execMode: 'sdk' });
  assert.equal(sent.ok, true);
  assert.equal(sent.mode, 'sdk');
});

test('负路径案：暗号未答出 → 不转 sdk 常驻（passphrase_verify_failed 具名）', async () => {
  const sid = 'sess-n6-b1';
  registerPassphrase(sid, 'TMV-8888');
  const deps: SdkQueryDeps = { query: mockQuery(() => '答非所问'), dshResume: DSH };
  const v = await sdkPassphraseVerify(sid, deps);
  assert.equal(v.ok, false);
  assert.match(v.err ?? '', /passphrase_verify_failed/);
  assert.equal(sdkActive(sid), false);
});

test('§4.3 回退三形①手动：rollbackToDsh → sdkActive 清零（下一发 dsh --resume 重入）', () => {
  const sid = 'sess-n6-c1';
  registerPassphrase(sid, 'P-1');
  const deps: SdkQueryDeps = { query: mockQuery((p) => (p.includes('P-1') ? 'P-1' : 'ok')), dshResume: DSH };
  void deps;
  assert.equal(rollbackToDsh(sid).ok, true);
  assert.equal(sdkActive(sid), false, '切回 dsh 形');
  assert.match(rollbackToDsh('ghost-sess').note, /零登记/);
});

test('§4.3 回退触发③：SDK 依赖异常（query throw）→ fail-visible 具名回退面', async () => {
  const sid = 'sess-n6-d1';
  registerPassphrase(sid, 'P-2');
  const deps: SdkQueryDeps = {
    query: (async function* () { throw new Error('sdk dependency anomaly'); }) as SdkQueryDeps['query'],
    dshResume: DSH,
  };
  const sent = await sdkSend(sid, 'msg', deps, { execMode: 'sdk' });
  assert.equal(sent.ok, false);
  assert.equal(sent.mode, 'dsh-fallback');
  assert.match(sent.err ?? '', /sdk_query_error.*sdk dependency anomaly/);   // 首验面 throw=verifier 路径具名（fail-visible 同源）
});

test('非 sdk 模式分流：execMode dsh/claude → 调用面 session-bridge 现役（本件零涉）', async () => {
  const sent = await sdkSend('sess-x', 'msg', { query: mockQuery(() => 'x'), dshResume: DSH }, { execMode: 'dsh' });
  assert.match(sent.err ?? '', /exec_mode_not_sdk:dsh/);
  const sent2 = await sdkSend('sess-x', 'msg', { query: mockQuery(() => 'x'), dshResume: DSH }, { execMode: 'claude' });
  assert.match(sent2.err ?? '', /exec_mode_not_sdk:claude/);
});
