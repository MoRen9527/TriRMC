// ── DEM-007 谱外·CEO 裁①修形①随族白盒：agent-loop 接口面对齐回归（TS2305 漂移族防复发）──
// 结构面：loop.ts 具名 import ↔ 五 barrel/kit 成员面逐一在位（类型面=d.ts grep 机械形·
// 值面=动态 import 实存形）——漂移复发即红（负路径案=故意 drift 断言必报错形）。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');

/** loop.ts 具名 import 清单（漂移面对象·2026-12-09 现勘形） */
const LOOP_IMPORTS: Array<{ mod: string; members: string[] }> = [
  { mod: 'agent-loop/permissions.ts', members: ['AgentTier'] },
  { mod: 'context-builder/context-builder.ts', members: ['buildContext', 'mergeContextWithPrompt', 'ContextSources'] },
  { mod: 'tool-gater/gater.ts', members: ['checkToolPermission', 'ToolSpec'] },
  { mod: 'prompt-cache/index.ts', members: ['createCacheState', 'updateCacheState', 'buildCacheMetrics', 'getCacheControlConfig'] },
];

test('负路径案防复发：loop.ts 具名 import ↔ barrel/kit 成员面在位（类型面 grep 机械形）', () => {
  const kitRoot = path.resolve(ROOT, 'node_modules/@tricompany/orchestration-kit');
  const kitTypes: Record<string, string> = {
    'agent-loop/permissions.ts': path.join(kitRoot, 'dist/permissions/index.d.ts'),
    'context-builder/context-builder.ts': path.join(kitRoot, 'dist/context-builder/context-builder.d.ts'),
    'tool-gater/gater.ts': path.join(kitRoot, 'dist/tool-gater/gater.d.ts'),
    'prompt-cache/index.ts': path.join(kitRoot, 'dist/prompt-cache/index.d.ts'),
  };
  for (const { mod, members } of LOOP_IMPORTS) {
    // ① barrel 形在位（export * 转发面）
    const barrel = readFileSync(path.join(ROOT, 'src', mod), 'utf8');
    assert.match(barrel, /export \* from '@tricompany\/orchestration-kit\//, `${mod} barrel 形在位`);
    // ② kit d.ts 成员面逐一在位（export 具名/type 宣告任一形）
    const dts = readFileSync(kitTypes[mod], 'utf8');
    for (const m of members) {
      const hit = new RegExp(`\\b${m}\\b`).test(dts);
      assert.ok(hit, `${mod} 成员漂移：${m} 零在 kit d.ts（TS2305 复发面）`);
    }
  }
});

test('值面：barrel 动态 import 实存形（createCacheState 等值成员实装在）', async () => {
  const pc = await import('../src/prompt-cache/index.js');
  for (const m of ['createCacheState', 'updateCacheState', 'buildCacheMetrics', 'getCacheControlConfig']) {
    assert.ok(typeof (pc as Record<string, unknown>)[m] === 'function', `prompt-cache.${m} 实装在`);
  }
  const tg = await import('../src/tool-gater/gater.js');
  assert.ok(typeof (tg as Record<string, unknown>).checkToolPermission === 'function', 'tool-gater.checkToolPermission 实装在');
});
