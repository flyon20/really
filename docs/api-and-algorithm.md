# API 与算法约定

API 前缀 `/api`。交互文档 `/docs`。x 向东、y 向南，原点 `(0,0)` 固定为出入口。

## API

| 方法 / 路径 | 说明 |
|---|---|
| GET `/health` | MySQL 与 Redis 健康状态 |
| GET / POST `/warehouses` | 仓库列表、创建空仓 |
| POST `/warehouses/demo` | 显式新建示例仓库 |
| GET / PUT / DELETE `/warehouses/{id}` | 仓库快照、配置更新、删除 |
| GET / POST `/warehouses/{id}/locations` | 库位列表、创建库位 |
| GET / PUT / DELETE `/warehouses/{id}/locations/{location_id}` | 库位读取、更新、删除 |
| PUT `/warehouses/{id}/layout` | 原子批量新增/更新/删除，适合整条高架巷道 |
| POST `/warehouses/{id}/picks/preview` | 无库存副作用的完整预览 |
| POST `/warehouses/{id}/picks` | 确认分配、扣减库存、保存不可变结果 |
| GET `/warehouses/{id}/picks` | 最近作业，默认 30，最多 100 条 |
| GET `/warehouses/{id}/picks/{pick_id}` | 历史结果完整快照 |

写入库位、布局和仓库需要 `expected_revision`；DELETE 通过查询参数提供。确认拣料还需要 8–64 字符的 `idempotency_key`。同键同订单返回既有结果，同键不同订单返回 409。请求 JSON 未声明字段拒绝接收。

预览请求示例：

```json
{"items":[{"sku":"SKU-A100","quantity":45},{"sku":"SKU-B200","quantity":8}]}
```

确认请求：

```json
{
  "items": [{"sku":"SKU-A100","quantity":45},{"sku":"SKU-B200","quantity":8}],
  "expected_revision": 2,
  "idempotency_key": "generate-a-new-uuid-for-each-order"
}
```

响应包括 `allocations`、逐格 `route`、首次访问 `stops`、`steps`、米制 `distance`、同图基线 `baseline_distance`、优化率、算法名称和 `optimal`。

常见错误：`INSUFFICIENT_STOCK`、`UNREACHABLE`、`STALE_REVISION`、`IDEMPOTENCY_CONFLICT`、`INVALID_AISLE`、`INVALID_AISLE_END`。所有失败均不产生部分库存扣减。具体缺货列表在 `details`。

## 交通模型

空格为双向通道。FLOOR 可双向或南北单向；RACK 必须单向。同一巷道同 x、连续 y、方向一致，两端保留双向节点。RACK 格代表高架巷道的拣料通行节点，不是不可通行的货架实体；BLOCKED 才是障碍。

仅连接上下左右相邻格。一条边必须同时满足源和目的格的通行方向；涉及单向格的横向边被移除。这同时约束入巷、巷内行驶和出巷。

## 分配与优化

1. 合并重复 SKU 需求。
2. 对库位按 `(-priority, y, x, id)` 排序，逐个分配；同优先级确定性排序。
3. 检查所有 SKU 足量；任意缺货立即失败。
4. 对起终点和分配库位用有向 BFS 计算最短路径及距离矩阵；任意必需节点不能互达时失败。
5. 最多 12 个拣料点使用 Held–Karp 子集动态规划，时间 O(n²·2ⁿ)、空间 O(n·2ⁿ)，在该静态有向无权图、固定分配库位集合上求最短闭环，不联合搜索库存分配方案。
6. 更多点使用最近邻与最多 4 轮有向 2-opt。每次计算完整候选路线代价，不使用仅适合对称距离的四边差公式；与稳定坐标基线取较好起点，结果不会比该基线更差。
7. 拼接逐格路线；经过目标点时按第一次到达排序，避免同一库位重复拣料展示。

一次最多 50 行订单、40 个拣料点，仓库最多 40×40 格。超过限制返回明确错误，建议拆单。结果没有宣称启发式一定全局最优。

## 事务和缓存

所有同仓库写操作先 `SELECT ... FOR UPDATE` 锁仓库行，随后检查版本、读取/修改库位，保存记录并递增版本。确认时重新计算，不相信客户端分配或路线。

FastAPI 的数据库依赖使用 `scope="function"`，在成功响应前执行 COMMIT。这样调用方在收到成功后立即读取，可以看到新版本。真实 MySQL 测试覆盖竞争订单和相同幂等键重试。

Redis 仅缓存快照/预览，key 含仓库 id、revision 和订单摘要。Redis 不负责业务扣减锁；其不可用时仍能正确计算和落库。

设关键点数为 k、网格顶点/边数为 V/E，BFS 总开销为 O(k(V+E))。当前实现还保存所有关键点间的完整路径，最坏恢复时间和存储开销为 O(k²V)，不是仅保存 O(k²) 距离矩阵。
