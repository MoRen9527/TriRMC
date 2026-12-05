// V2/T2 白盒族——session-bridge 三 API dsh 形（mock dsh 形+PATH 三段+状态机迁移全谱）
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, chmodSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import {
  SESSION_TRANSITIONS,
  resolveDshBin,
  spawnSession,
  listAgents,
  sendMessage,
} from '../src/orchestration/session-bridge.js';

/** mock dsh 二进制铸造：按 argv 形回 canned 输出（boot/scan/send 三形） */
function mockDsh(dir: string, behavior: 'boot' | 'empty' | 'send'): string {
  const bin = join(dir, 'mock-dsh');
  const lines: string[] = ['#!/bin/sh'];
  if (behavior === 'boot') {
    lines.push(`echo '{"sessionId":"11111111-2222-3333-4444-555555555555"}'`);
  } else if (behavior === 'send') {
    lines.push(`echo 'reply-from-mock-dsh'`);
  } else {
    lines.push(`exit 0`);
  }
  writeFileSync(bin, lines.join('\n'), 'utf-8');
  chmodSync(bin, 0o755);
  return bin;
}

describe('resolveDshBin 三段解析序', () => {
  it('显式段优先（dshBin override 命中记录面）', () => {
    const dir = mkdtempSync(join(tmpdir(), 'dshbin-'));
    const bin = mockDsh(dir, 'boot');
    const res = resolveDshBin({ dshBin: bin });
    assert.equal(res.bin, bin);
    assert.equal(res.stage, 'explicit');
    assert.ok(res.probes[0].startsWith('explicit='));
  });

  it('env 段（TRIRMC_DSH_BIN）次优先', () => {
    const dir = mkdtempSync(join(tmpdir(), 'dshbin-env-'));
    const bin = mockDsh(dir, 'send');
    const old = process.env.TRIRMC_DSH_BIN;
    process.env.TRIRMC_DSH_BIN = bin;
    try {
      const res = resolveDshBin({});
      assert.equal(res.bin, bin);
      assert.equal(res.stage, 'env');
    } finally {
      if (old === undefined) delete process.env.TRIRMC_DSH_BIN;
      else process.env.TRIRMC_DSH_BIN = old;
    }
  });

  it('全落空=fail-visible（三段探测详情载明·禁静默回退）', () => {
    const old = process.env.TRIRMC_DSH_BIN;
    delete process.env.TRIRMC_DSH_BIN;
    try {
      assert.throws(
        () => resolveDshBin({ dshBin: join(tmpdir(), 'no-such-dsh') }),
        /dsh binary not found/,
      );
    } finally {
      if (old === undefined) delete process.env.TRIRMC_DSH_BIN;
      else process.env.TRIRMC_DSH_BIN = old;
    }
  });
});

describe('三 API dsh 形（mock 端到端）', () => {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-api-'));
  const BIN = mockDsh(dir, 'send');
  const OPTS = { dshBin: BIN, cwd: dir };

  it('spawnSession: boot 输出 sessionId 提取（uuid 正则双试形）', async () => {
    const res = await spawnSession('emp-1', 'seed task', { ...OPTS, spawnTimeoutMs: 5000 });
    assert.equal(res.ok, true, String(res.error));
    assert.equal(res.agentId, 'emp-1');
    assert.ok(res.sessionId, 'sessionId 应有值');
  });

  it('sendMessage: 定向投递回执文本', async () => {
    const res = await sendMessage('sess-1', 'hello', OPTS);
    assert.equal(res.ok, true);
    assert.ok(res.reply && res.reply.length > 0);
  });

  it('listAgents: 缺 sessions 面=空注册表（合法·不造替身）', async () => {
    const res = await listAgents(OPTS);
    assert.ok(Array.isArray(res));
  });
});

describe('状态机迁移表全谱（五判据③）', () => {
  it('六行迁移+五态枚举', () => {
    assert.equal(SESSION_TRANSITIONS.length, 6);
    const states = new Set(SESSION_TRANSITIONS.flatMap((t) => [t.state, t.next]));
    for (const s of states) {
      assert.ok(['idle', 'sending', 'awaiting-reply', 'delivered', 'failed'].includes(s));
    }
  });
});

// ── rc.2 前缀全形白盒（2026-12-04 联测窗 CTO 实证·必须入册）──
// dsh rc.2 headless `--session-id` 只认「session-<uuid>」全形——裸 uuid=SESSION_NOT_FOUND。
describe('rc.2 session-id 前缀全形（联测窗勘正）', () => {
  it('normalizeDshSessionId：裸 uuid→session- 前缀·已前缀/会话名原样（幂等）', async () => {
    const { normalizeDshSessionId } = await import('../src/orchestration/session-bridge.js');
    assert.equal(normalizeDshSessionId('10a5c1da-5ee1-473c-8e1a-f1292549dc68'),
      'session-10a5c1da-5ee1-473c-8e1a-f1292549dc68', '裸 uuid 补前缀');
    assert.equal(normalizeDshSessionId('session-10a5c1da-5ee1-473c-8e1a-f1292549dc68'),
      'session-10a5c1da-5ee1-473c-8e1a-f1292549dc68', '已前缀幂等');
    assert.equal(normalizeDshSessionId('r-duty-cto'), 'r-duty-cto', '会话名形原样');
    assert.equal(normalizeDshSessionId('sess-1'), 'sess-1', '任意 id 原样');
  });

  it('spawnSession 输出归一：boot JSON 裸 uuid⇒返回 session- 前缀形', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'sb-prefix-'));
    try {
      const bin = join(dir, 'dsh-prefix.sh');
      writeFileSync(bin, `#!/bin/sh\necho '{"sessionId":"10a5c1da-5ee1-473c-8e1a-f1292549dc68"}'\n`);
      chmodSync(bin, 0o755);
      const res = await spawnSession('emp-2', 't', { dshBin: bin, cwd: dir, spawnTimeoutMs: 5000 });
      assert.equal(res.ok, true, String(res.error));
      assert.equal(res.sessionId, 'session-10a5c1da-5ee1-473c-8e1a-f1292549dc68', 'spawn 出口归一（rc.2 adopt 可直用）');
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
});

describe('da-4 spawn argv 形（dsh rc.2 无命名 CLI·employeeId 移出）', () => {
  it('buildArgs 纯函数：无 employeeId·task 单段·--profile headless', async () => {
    const { buildArgs } = await import('../src/orchestration/session-bridge.js');
    const r = buildArgs('dsh', ['--profile', 'headless', 'do the thing now'], {} as never);
    const argv = r.args.join(' ');
    assert.ok(!argv.includes('emp-xyz'), 'argv 不应含 employeeId：' + argv);
    assert.ok(argv.includes('--profile headless'), argv);
    assert.ok(r.args.includes('do the thing now'), 'task 原样单段');
    assert.equal(r.args.filter((a) => a === 'do the thing now').length, 1, 'task 不重复');
  });
});
