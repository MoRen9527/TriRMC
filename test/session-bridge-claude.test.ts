// TM4 executor 改形白盒族——session-bridge claude 形（mode 开关+spawn 预指派+send 同 id 重入）
// 令源：TCOS 迁移任务书 4d4ec5190 §一期条1/2（CEO 21:36:59 批生效）+实勘四发形 24bc53767
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { mkdtempSync, writeFileSync, chmodSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  resolveClaudeBin,
  resolveExecMode,
  DEFAULT_CLAUDE_BIN,
  spawnSession,
  sendMessage,
} from '../src/orchestration/session-bridge.js';

/** mock claude 二进制铸造：argv 记录到 <dir>/argv.json + canned 输出（boot/send/empty 三形） */
function mockClaude(dir: string, behavior: 'boot' | 'send' | 'empty'): string {
  const bin = join(dir, 'mock-claude');
  const lines: string[] = ['#!/bin/sh', `printf '%s\\n' "$@" >> ${JSON.stringify(join(dir, 'argv.json'))}`];
  if (behavior === 'boot') {
    lines.push(`echo 'boot-ok-from-mock-claude'`);
  } else if (behavior === 'send') {
    lines.push(`echo 'reply-from-mock-claude'`);
  } else {
    lines.push(`exit 0`);
  }
  writeFileSync(bin, lines.join('\n'), 'utf-8');
  chmodSync(bin, 0o755);
  return bin;
}

function readArgv(dir: string): string[] {
  return readFileSync(join(dir, 'argv.json'), 'utf-8').trim().split('\n');
}

describe('resolveClaudeBin 三段', () => {
  it('显式 claudeBin 优先', () => {
    assert.equal(resolveClaudeBin({ claudeBin: '/x/claude' }), '/x/claude');
  });
  it('env 双读 TCOS_ 优先·TRIRMC_ 兜底·全空=缺省实勘位', () => {
    const oldT = process.env.TCOS_CLAUDE_BIN;
    const oldR = process.env.TRIRMC_CLAUDE_BIN;
    try {
      process.env.TCOS_CLAUDE_BIN = '/t/claude';
      process.env.TRIRMC_CLAUDE_BIN = '/r/claude';
      assert.equal(resolveClaudeBin({}), '/t/claude');
      process.env.TCOS_CLAUDE_BIN = '';
      assert.equal(resolveClaudeBin({}), '/r/claude');
      process.env.TRIRMC_CLAUDE_BIN = '';
      assert.equal(resolveClaudeBin({}), DEFAULT_CLAUDE_BIN);
    } finally {
      if (oldT === undefined) delete process.env.TCOS_CLAUDE_BIN; else process.env.TCOS_CLAUDE_BIN = oldT;
      if (oldR === undefined) delete process.env.TRIRMC_CLAUDE_BIN; else process.env.TRIRMC_CLAUDE_BIN = oldR;
    }
  });
});

describe('resolveExecMode 三态', () => {
  it('opts 优先·env 双读·缺省 dsh（现役零变）', () => {
    const oldT = process.env.TCOS_EXEC_MODE;
    const oldR = process.env.TRIRMC_EXEC_MODE;
    try {
      delete process.env.TCOS_EXEC_MODE;
      delete process.env.TRIRMC_EXEC_MODE;
      assert.equal(resolveExecMode({}), 'dsh');
      assert.equal(resolveExecMode({ execMode: 'claude' }), 'claude');
      process.env.TCOS_EXEC_MODE = 'claude';
      assert.equal(resolveExecMode({}), 'claude');
      delete process.env.TCOS_EXEC_MODE;
      process.env.TRIRMC_EXEC_MODE = 'claude';
      assert.equal(resolveExecMode({}), 'claude');
      delete process.env.TRIRMC_EXEC_MODE;
      assert.equal(resolveExecMode({}), 'dsh');
    } finally {
      if (oldT === undefined) delete process.env.TCOS_EXEC_MODE; else process.env.TCOS_EXEC_MODE = oldT;
      if (oldR === undefined) delete process.env.TRIRMC_EXEC_MODE; else process.env.TRIRMC_EXEC_MODE = oldR;
    }
  });
});

describe('spawnSession claude 形（TM4 §一期条1）', () => {
  it('预指派 uuid 回填 SpawnResult·argv=[-p, task, --session-id, uuid]', async (ctx) => {
    if (process.platform === 'win32') { ctx.skip('POSIX-only mock (sh script; Windows execFile cannot exec it; verified on sg Linux)'); return; }

    const dir = mkdtempSync(join(tmpdir(), 'claude-sp-'));
    const bin = mockClaude(dir, 'boot');
    const r = await spawnSession('probe-seat', 'Reply with just OK', { execMode: 'claude', claudeBin: bin, cwd: dir });
    assert.equal(r.ok, true);
    assert.equal(r.agentId, 'probe-seat');
    assert.match(r.sessionId ?? '', /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);
    const argv = readArgv(dir);
    assert.deepEqual(argv, ['-p', 'Reply with just OK', '--session-id', r.sessionId]);
    rmSync(dir, { recursive: true, force: true });
  });
  it('空 boot 输出=链通断言败（具名 error·不造 ok）', async (ctx) => {
    if (process.platform === 'win32') { ctx.skip('POSIX-only mock (sh script; Windows execFile cannot exec it; verified on sg Linux)'); return; }

    const dir = mkdtempSync(join(tmpdir(), 'claude-sp-empty-'));
    const bin = mockClaude(dir, 'empty');
    const r = await spawnSession('probe-seat', 'x', { execMode: 'claude', claudeBin: bin, cwd: dir });
    assert.equal(r.ok, false);
    assert.match(r.error ?? '', /empty boot output/);
    rmSync(dir, { recursive: true, force: true });
  });
});

describe('sendMessage claude 形（--resume 同 id 重入）', () => {
  it('argv=[--resume, 裸uuid, -p, msg]·回复=stdout', async (ctx) => {
    if (process.platform === 'win32') { ctx.skip('POSIX-only mock (sh script; Windows execFile cannot exec it; verified on sg Linux)'); return; }

    const dir = mkdtempSync(join(tmpdir(), 'claude-send-'));
    const bin = mockClaude(dir, 'send');
    const r = await sendMessage('aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee', 'ping', { execMode: 'claude', claudeBin: bin, cwd: dir });
    assert.equal(r.ok, true);
    assert.equal(r.reply, 'reply-from-mock-claude');
    const argv = readArgv(dir);
    assert.deepEqual(argv, ['--resume', 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee', '-p', 'ping']);
    rmSync(dir, { recursive: true, force: true });
  });
  it('registry 面 dsh 前缀形防抖剥回裸 uuid', async (ctx) => {
    if (process.platform === 'win32') { ctx.skip('POSIX-only mock (sh script; Windows execFile cannot exec it; verified on sg Linux)'); return; }

    const dir = mkdtempSync(join(tmpdir(), 'claude-send-pfx-'));
    const bin = mockClaude(dir, 'send');
    await sendMessage('session-aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee', 'ping', { execMode: 'claude', claudeBin: bin, cwd: dir });
    const argv = readArgv(dir);
    assert.equal(argv[1], 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee');
    rmSync(dir, { recursive: true, force: true });
  });
});

describe('缺省零变回归（现役 dsh 形不被误切）', () => {
  it('不设 execMode·env 不设→resolveExecMode=dsh', () => {
    const oldT = process.env.TCOS_EXEC_MODE;
    const oldR = process.env.TRIRMC_EXEC_MODE;
    try {
      delete process.env.TCOS_EXEC_MODE;
      delete process.env.TRIRMC_EXEC_MODE;
      assert.equal(resolveExecMode({ execMode: undefined }), 'dsh');
    } finally {
      if (oldT === undefined) delete process.env.TCOS_EXEC_MODE; else process.env.TCOS_EXEC_MODE = oldT;
      if (oldR === undefined) delete process.env.TRIRMC_EXEC_MODE; else process.env.TRIRMC_EXEC_MODE = oldR;
    }
  });
});
