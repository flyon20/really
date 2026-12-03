# Warehouse Flow · 智慧仓库

智慧仓库库位建模与拣料动线优化项目。通过二维网格描述仓库布局，结合库位类型、通行方向、库存数量和拣料优先级，组织从订单输入到拣料规划的业务流程。

## 主要功能

- **库位建模**：描述仓库尺寸、库位坐标、平面库位、高架巷道及障碍，校验通行方向和库存输入。
- **库存分配**：合并相同 SKU 的订单需求，按优先级拆分到多个库位，提供缺货明细。
- **路径计算**：基于有向图计算最短路径，处理单向通行和目标不可达的情况。
- **订单接口**：围绕仓库创建、拣料预览和确认设计接口，使用版本号和幂等键表达提交约束。

## 技术栈

| 层次 | 技术 |
| --- | --- |
| 开发语言 | Python 3.12+ |
| API 与输入校验 | FastAPI、Pydantic |
| 数据建模 | SQLAlchemy |
| 数据存储与缓存 | MySQL、Redis |
| 测试与代码检查 | pytest、Ruff |

## 目录结构

```text
backend/
  app/                  数据模型、输入校验、算法与接口
  tests/                自动化测试
  requirements.txt      Python 依赖
  pyproject.toml        测试与代码检查配置
docs/                   业务流程与设计说明
```

## 运行测试

在仓库根目录创建并激活 Python 虚拟环境后执行：

```bash
python -m pip install -r backend/requirements.txt
cd backend
python -m pytest -q
python -m ruff check app tests
```

测试覆盖输入校验、库存拆分、缺货反馈、有向路径及接口参数传递。
