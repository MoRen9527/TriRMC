# TriCompany-OS（短形 TCOS）· 模块身份

- sourceOfTruth: 本文件（src/os/ 模块身份文档·CEO 三裁 2026-12-05）
- syncMode: write-only（身份文档·随模块变更）

## 定名

- **正名：TriCompany-OS**（短形 **TCOS**）
- **禁写**：`trirmc-os`（旧形仅作一期兼容字段 `legacy_service` 保留于 healthz 响应·模块自述/文档/日志一律用正名）
- 沿革：本模块起于 TriRMC 仓（DEM-028 单域版·2026-12-04 部署态测试 2026-12-05），CEO 2026-12-05 裁正名独立。

## 归属（A 档定形）

- 先放 `TriRMC/src/os/`（跑位不动·**迁移窗另件候 CTO 估排**——目标 `TriCompany/src/os/`）
- 模块定名独立于宿主仓：仓归属迁移不改变正名/短形。

## 服务面（现役形）

- 端口：**8714**（矩阵顺延 8710 RMC/8711 RLC/8712 MMC/8713 MLC/8714 OS·env 覆 `TRIRMC_OS_PORT`）
- 端点：`POST /v1/executors/register`｜`GET /v1/executors`｜`GET /v1/config/snapshot`｜`POST /v1/config/publish`（admin token 门）｜`POST /v1/notify`｜`GET /healthz`
- 出向：`dispatchAsync`（dispatch-proxy）→ executor.execute 库级面（task_dispatched 事件落 audit journal）
- env 前缀：现役 `TRIRMC_OS_*`（`TRIRMC_OS_PORT`/`TRIRMC_OS_AUDIT_PATH`/`TRIRMC_OS_ADMIN_TOKEN`）——**前缀正名（`TCOS_*`）候 CTO 裁**（双读形 `TCOS_X ?? TRIRMC_OS_X` 则部署面零改）

## 测试记录

- 部署态测试（2026-12-05）：起停两轮·a–h 全绿（卷=TMV `2026-W49/trees/os-deploytest-20261205/`）
- 派发联调（2026-12-05）：task_dispatched 正负例·daemon_task_id=task_2·零扰零触
