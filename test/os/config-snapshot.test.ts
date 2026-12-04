// ── DEM-028 下沉三件套白盒族（Q3 裁形·fail-closed 面）──
// 覆盖：三值生成面/canonicalJson 键序无关/verifySnapshot 全等+三拒因/selfConsistent 篡改检出。
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSnapshot, verifySnapshot, selfConsistent, canonicalJson, sha256Hex,
  type SinkManifest,
} from '../../src/os/config-snapshot.js';

const manifestOf = (s: ReturnType<typeof buildSnapshot>): SinkManifest => ({
  sink_version: s.sink_version, snapshot_sha256: s.snapshot_sha256, config_hash: s.config_hash,
});

describe('下沉三件套：生成面', () => {
  test('三值齐+sink_version 校验（≥1 整数）', () => {
    const s = buildSnapshot({ a: 1 }, 3);
    assert.equal(s.sink_version, 3);
    assert.match(s.snapshot_sha256, /^[0-9a-f]{64}$/);
    assert.match(s.config_hash, /^[0-9a-f]{64}$/);
    assert.deepEqual(s.config, { a: 1 });
    assert.ok(s.generated_at);
    assert.throws(() => buildSnapshot({}, 0), /sink_version/);
    assert.throws(() => buildSnapshot({}, 1.5), /sink_version/);
  });

  test('canonicalJson 键序无关（同语义同指纹）', () => {
    assert.equal(canonicalJson({ b: 2, a: 1 }), canonicalJson({ a: 1, b: 2 }));
    const s1 = buildSnapshot({ b: 2, a: 1 }, 1, 'T');
    const s2 = buildSnapshot({ a: 1, b: 2 }, 1, 'T');
    assert.equal(s1.snapshot_sha256, s2.snapshot_sha256, '键序差异零指纹漂移');
    assert.equal(s1.config_hash, s2.config_hash);
  });

  test('配置值变⇒双哈希变（内容敏感性）', () => {
    const a = buildSnapshot({ a: 1 }, 1);
    const b = buildSnapshot({ a: 2 }, 1);
    assert.notEqual(a.snapshot_sha256, b.snapshot_sha256);
    assert.notEqual(a.config_hash, b.config_hash);
  });

  test('快照值面深拷贝（外部引用变异零污染）', () => {
    const cfg = { nested: { v: 1 } };
    const s = buildSnapshot(cfg, 1);
    cfg.nested.v = 999;
    assert.equal((s.config.nested as { v: number }).v, 1, '快照不被外部引用变异污染');
  });
});

describe('下沉三件套：verifySnapshot 对表拒载（fail-closed）', () => {
  test('三值全等→ok', () => {
    const s = buildSnapshot({ a: 1 }, 2);
    assert.deepEqual(verifySnapshot(manifestOf(s), manifestOf(s)), { ok: true });
  });

  test('三拒因各一（版本/快照哈希/语义哈希）', () => {
    const s = buildSnapshot({ a: 1 }, 2);
    assert.deepEqual(verifySnapshot({ ...manifestOf(s), sink_version: 1 }, manifestOf(s)),
      { ok: false, reason: 'version_mismatch' });
    assert.deepEqual(verifySnapshot({ ...manifestOf(s), snapshot_sha256: '0'.repeat(64) }, manifestOf(s)),
      { ok: false, reason: 'snapshot_sha_mismatch' });
    assert.deepEqual(verifySnapshot({ ...manifestOf(s), config_hash: '1'.repeat(64) }, manifestOf(s)),
      { ok: false, reason: 'config_hash_mismatch' });
  });

  test('selfConsistent：完整快照过·篡改 config 检出', () => {
    const s = buildSnapshot({ a: 1 }, 2);
    assert.equal(selfConsistent(s), true);
    const tampered = { ...s, config: { a: 2 } };
    assert.equal(selfConsistent(tampered), false, '途中篡改检出（三值自洽面）');
  });

  test('sha256Hex 基形（已知向量）', () => {
    assert.equal(sha256Hex('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });
});
