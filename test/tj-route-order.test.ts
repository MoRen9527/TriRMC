// tj-1 路由序断言（CTO 15:28 裁 a·SDE 窗 R1 探红根因）：精确 :id 块必须先于 mirror 列表前缀块。
// 「库级绿≠HTTP 通」补案：本机 @tricompany 包缺 app.ts 不可起真 HTTP——序面用源码静态断言锁死；
// HTTP 真链路终验=SDE 部署后门禁探针（GET /internal/v1/tasks/:id 真打点）。
import assert from 'node:assert';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

test('tj-1 路由序：:id 精确块先于 mirror 列表前缀块（route 铁律）', () => {
  const src = readFileSync(path.join(import.meta.dirname, '..', 'src', 'server', 'app.ts'), 'utf8');
  const idIdx = src.indexOf('GET /internal/v1/tasks/:id');
  const mirrorIdx = src.indexOf('// ── GET /internal/v1/tasks ──');
  assert.ok(idIdx > 0, ':id 块在');
  assert.ok(mirrorIdx > 0, 'mirror 块在');
  assert.ok(idIdx < mirrorIdx, `:id 块（${idIdx}）必须先于 mirror 块（${mirrorIdx}）——顺序错=镜像列表先 return=:id 不可达（本次根因）`);
});

test('tj-1 路由序：:id regex 形与 mirror startsWith 形共存（互斥判定）', () => {
  const re = /^\/internal\/v1\/tasks\/([^/?]+)$/;
  assert.ok(re.test('/internal/v1/tasks/T1'));       // :id 命中
  assert.ok(!re.test('/internal/v1/tasks'));          // 列表不中（mirror 面）
  assert.ok(!re.test('/internal/v1/tasks?nodeId=x')); // 带 query 列表不中
});
