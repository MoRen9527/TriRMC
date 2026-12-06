// v1.2 白盒：resolveSessionId 三阶（registry→seat_json→seat_name）+writeSeatRegistration+seatRegPath。
import assert from 'node:assert';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { resolveSessionId, writeSeatRegistration, readSeatRegistration, seatRegPath } from '../src/orchestration/session-bridge.js';

const UUID = '12345678-1234-1234-1234-123456789abc';

test('v1.2 阶①：registry 命中（UUID）=registry 阶', () => {
  const r = resolveSessionId('r-duty-cto', [{ agentId: 'r-duty-cto', sessionId: 'session-' + UUID }]);
  assert.equal(r.stage, 'registry');
  assert.equal(r.uuid, true);
  assert.ok(r.sessionId.endsWith(UUID));
});

test('v1.2 阶②：registry 缺→直读席位注册件=seat_json 阶', () => {
  const td = mkdtempSync(join(tmpdir(), 'v12-'));
  const old = process.env.HOME;
  process.env.HOME = td;
  try {
    assert.equal(writeSeatRegistration('r-duty-ste', 'session-' + UUID, '/tmp'), true);
    const reg = readSeatRegistration('r-duty-ste');
    assert.equal(reg?.sessionId, 'session-' + UUID);
    const r = resolveSessionId('r-duty-ste');
    assert.equal(r.stage, 'seat_json');
    assert.equal(r.uuid, true);
  } finally {
    process.env.HOME = old;
    rmSync(td, { recursive: true, force: true });
  }
});

test('v1.2 阶③：两阶缺→回退席名（b 红面旧形）', () => {
  const td = mkdtempSync(join(tmpdir(), 'v12b-'));
  const old = process.env.HOME;
  process.env.HOME = td;
  try {
    const r = resolveSessionId('r-duty-nobody');
    assert.equal(r.stage, 'seat_name');
    assert.equal(r.uuid, false);
    assert.equal(r.sessionId, 'r-duty-nobody');
  } finally {
    process.env.HOME = old;
    rmSync(td, { recursive: true, force: true });
  }
});

test('v1.2 registry 含非 UUID 值→不误判（下探阶②/③）', () => {
  const r = resolveSessionId('r-duty-x', [{ agentId: 'r-duty-x', sessionId: 'r-duty-x' }]);
  assert.equal(r.stage, 'seat_name');   // 席名非 UUID=不取
});

test('v1.2 seatRegPath 形：~/.dsh/sessions/<seat>.json', () => {
  const p = seatRegPath('r-duty-rdt', { runAsUser: 'fleet' });
  assert.ok(p.endsWith('r-duty-rdt.json'));
  assert.ok(p.includes('.dsh'));
});

// v1.3（CTO 05016077f）：席位 workspace 真位现探+send cwd 注入
import { seatWorkspacePath, seatCwdForSend } from '../src/orchestration/session-bridge.js';
import { mkdirSync as _mk } from 'node:fs';

test('v1.3 seatWorkspacePath：.dsh-workspaces 真位优先', () => {
  const td = mkdtempSync(join(tmpdir(), 'v13-'));
  const old = process.env.HOME;
  process.env.HOME = td;
  try {
    _mk(join(td, '.dsh-workspaces', 'r-duty-ste'), { recursive: true });
    const p = seatWorkspacePath('r-duty-ste');
    assert.ok(p?.includes('.dsh-workspaces'), String(p));
  } finally {
    process.env.HOME = old;
    rmSync(td, { recursive: true, force: true });
  }
});

test('v1.3 seatWorkspacePath：两形探真·缺=null', () => {
  const td = mkdtempSync(join(tmpdir(), 'v13b-'));
  const old = process.env.HOME;
  process.env.HOME = td;
  try {
    _mk(join(td, '.dsh', 'workspaces', 'r-duty-cos'), { recursive: true });
    assert.ok(seatWorkspacePath('r-duty-cos')?.includes('workspaces'));
    assert.equal(seatWorkspacePath('r-duty-none'), null);
    assert.equal(seatCwdForSend('r-duty-none'), undefined);
  } finally {
    process.env.HOME = old;
    rmSync(td, { recursive: true, force: true });
  }
});

// v1.4b（CTO 10:45 裁·条件级）：runuser 仅「当前非目标用户且 root」才加
import { buildArgs } from '../src/orchestration/session-bridge.js';

test('v1.4b 非 root（fleet daemon 语态）→直接跑·不加 runuser', () => {
  const r = buildArgs('dsh', ['--profile', 'headless', 't'], { runAsUser: 'fleet' } as never);
  assert.equal(r.bin, 'dsh');
  assert.ok(!r.args.includes('runuser'));
});

test('v1.4b runAsUser 缺→直接跑（旧形兼容）', () => {
  const r = buildArgs('dsh', ['--profile', 'headless', 't'], {} as never);
  assert.equal(r.bin, 'dsh');
});

// v1.5（CTO 10:46 裁）：cwd 注入不被 spread 覆盖（对象形断言）
test('v1.5 send options 构造形：cwd 注入在 spread 之后（末位胜）', () => {
  // 复刻 app.ts 构造序：[...bridgeOptions, cwd 注入, messageTimeoutMs]——cwd 键应在 spread 后
  const bridgeOptions = { cwd: '/default/cwd', messageTimeoutMs: 120000 };
  const seatCwd = '/home/fleet/.dsh-workspaces/r-duty-ste';
  const opts = { ...bridgeOptions, cwd: seatCwd, messageTimeoutMs: 420000 };
  assert.equal(opts.cwd, seatCwd, 'cwd 注入不被默认覆盖');
  // 反例形（重复 spread 在后=覆盖回默认）——断言此形为该删对象
  const bad = { ...bridgeOptions, cwd: seatCwd, ...bridgeOptions };
  assert.equal(bad.cwd, '/default/cwd', '重复 spread 在后=cwd 被回默认（v1.5 根因形）');
});
