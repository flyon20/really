# 仓流 · Warehouse Flow

仓库库位建模、按优先级分配库存，以及遵守单行巷道规则的拣料路线优化。

后端使用 **Python / FastAPI / SQLAlchemy**，前端使用 **React / TypeScript / Three.js**。MySQL 保存业务数据，Redis 缓存仓库快照和路线预览。2D 网格用于建模和拣料回放，3D 视图用于空间查看。

## 功能

- 仓库与库位 CRUD，支持地堆、高架、障碍、SKU 库存、拣料优先级和整条巷道编辑。
- 多 SKU 订单按库存优先级分配，支持跨库位拆分；缺货或路径不可达时整单失败。
- 有向网格约束巷道入口、出口和行驶方向，路线从 `(0,0)` 出发并返回。
- 最多 12 个拣料点使用 Held–Karp 精确求解；13–40 个点使用最近邻和有向 2-opt。
- 预览与库存扣减分离，确认时重新计算，并通过事务、版本校验和幂等键保护库存。
- 路线步进与播放、分配明细、库存台账、CSV 导出、作业历史和 JSON 导出。
- 2D/3D 切换、移动端布局、键盘操作和弹窗焦点管理。

## 本地运行

需要 Python 3.12、Node.js 22.12+、npm 10.5.1+、MySQL 8.4 和 Redis。

先准备本地 MySQL、Redis，并在 MySQL 中创建使用 `utf8mb4` 的 `warehouse_flow` 数据库。为应用使用只访问该数据库的账号。以下命令使用 PowerShell，在仓库根目录执行。

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r backend\requirements.txt
Copy-Item .env.example .env
```

编辑 `.env`，将数据库及 Redis 连接中的占位密码替换为自己的本地配置。密码中的特殊字符需要 URL 编码；主机、端口、库名可按本地环境调整。后端会读取根目录 `.env`，同名环境变量优先。

| 变量 | 用途 |
|---|---|
| `DATABASE_URL` | SQLAlchemy MySQL 连接，驱动为 `mysql+pymysql` |
| `REDIS_URL` | Redis 连接 |
| `CORS_ORIGINS` | JSON 数组形式的前端来源列表 |
| `CACHE_TTL` | 缓存有效期，单位为秒 |

启动后端：

```powershell
cd backend
..\.venv\Scripts\python.exe -m alembic upgrade head
..\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8008
```

在另一个终端启动前端：

```powershell
cd frontend
npm ci
npm run dev
```

打开 `http://127.0.0.1:5173`。前端开发服务器将 `/api` 代理到本机 `8008` 端口；交互式 API 文档位于 `http://127.0.0.1:8008/docs`。首次打开页面可点击“创建示例仓库”生成样例布局和库存。

Linux/macOS 可使用 `.venv/bin/python` 执行对应后端命令。数据库迁移需显式执行，应用启动时不会自动建表或导入样例数据。HTTP 入口的认证、访问控制和限流由运行环境提供；上述开发命令仅绑定本机地址。

## 验证

后端算法与 API 测试默认使用内存数据库，不依赖运行中的 MySQL：

```powershell
cd backend
..\.venv\Scripts\python.exe -m pytest -q
..\.venv\Scripts\python.exe -m ruff check .
..\.venv\Scripts\python.exe -m ruff format --check .
```

真实 MySQL/Redis 集成测试需要先启动本地后端，并显式设置测试地址。测试会创建临时仓库并清理自己创建的数据：

```powershell
$env:WAREHOUSE_TEST_URL = 'http://127.0.0.1:8008'
..\.venv\Scripts\python.exe -m pytest -q tests/test_mysql_integration.py
Remove-Item Env:\WAREHOUSE_TEST_URL
```

前端构建与格式检查：

```powershell
cd frontend
npm run build
npm run format:check
```

前后端均启动后执行 `npm run test:e2e`。浏览器测试默认使用已安装的 Chrome，可通过 `PLAYWRIGHT_CHANNEL` 选择浏览器，通过 `WAREHOUSE_WEB_URL` 指定本地前端地址。

## 目录

```text
backend/
  app/domain.py           # 库存分配、有向图、BFS、Held–Karp、2-opt
  app/main.py             # REST API、预览、确认和历史记录
  app/models.py           # 仓库、库位库存和拣料记录
  app/services.py         # 布局变更、快照和样例数据
  app/database.py         # 数据库会话与事务
  app/cache.py            # Redis 缓存与故障降级
  migrations/            # Alembic 数据库迁移
  tests/                 # 算法、API 和数据库集成测试
frontend/
  src/components/        # 地图、3D、订单、库位编辑与弹窗
  src/App.tsx            # 工作台、建模、库存与历史页面
  tests/                 # 浏览器工作流与可访问性测试
docs/
  architecture.md        # 架构、需求映射与交互规则
  api-and-algorithm.md    # API、交通规则、算法与事务约定
```

## 算法

先合并订单中的重复 SKU，再按 `(-priority, y, x, id)` 排序分配库存。对固定的分配结果建立有向无权网格，用 BFS 计算关键点之间的最短路径，再优化访问顺序并拼接逐格路线。

精确算法保证的是**当前分配库位集合**上的最短闭环；不会改变库存优先级，也不联合搜索所有可能的库存分配。大订单使用启发式，并在结果中明确标注。仓库上限为 `40 × 40`，单次最多 50 行订单、40 个拣料点。

[架构与需求映射](docs/architecture.md) · [API 与算法约定](docs/api-and-algorithm.md)
