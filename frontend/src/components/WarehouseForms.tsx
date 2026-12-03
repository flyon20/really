import { useState } from 'react';
import type { Direction, Warehouse } from '../types';

export function WarehouseForm({
  warehouse,
  busy,
  onSave,
}: {
  warehouse?: Warehouse;
  busy: boolean;
  onSave: (data: { name: string; width: number; height: number; cell_size: number }) => void;
}) {
  const [name, setName] = useState(warehouse?.name ?? '我的智慧仓库');
  const [width, setWidth] = useState(warehouse?.width ?? 18);
  const [height, setHeight] = useState(warehouse?.height ?? 12);
  const [size, setSize] = useState(warehouse?.cell_size ?? 1.5);
  return (
    <form
      className="form-stack"
      onSubmit={(e) => {
        e.preventDefault();
        onSave({ name, width, height, cell_size: size });
      }}
    >
      <label>
        仓库名称
        <input value={name} maxLength={80} required onChange={(e) => setName(e.target.value)} />
      </label>
      <div className="form-two">
        <label>
          网格列数 X
          <input
            type="number"
            value={width}
            min="4"
            max="40"
            required
            onChange={(e) => setWidth(Number(e.target.value))}
          />
        </label>
        <label>
          网格行数 Y
          <input
            type="number"
            value={height}
            min="4"
            max="40"
            required
            onChange={(e) => setHeight(Number(e.target.value))}
          />
        </label>
      </div>
      <label>
        单格长度（米）
        <input
          type="number"
          value={size}
          min="0.1"
          max="10"
          step="0.1"
          required
          onChange={(e) => setSize(Number(e.target.value))}
        />
      </label>
      <p className="form-note">(0,0) 固定为出入口。缩小仓库前，请先移除超出新边界的库位。</p>
      <button className="button primary full" disabled={busy}>
        {busy ? '正在保存…' : warehouse ? '保存仓库设置' : '创建仓库'}
      </button>
    </form>
  );
}

export function AisleForm({
  warehouse,
  busy,
  onSave,
}: {
  warehouse: Warehouse;
  busy: boolean;
  onSave: (data: {
    aisle: string;
    x: number;
    from: number;
    to: number;
    direction: Direction;
  }) => void;
}) {
  const [aisle, setAisle] = useState(
    `A${String(new Set(warehouse.locations.filter((l) => l.aisle_id).map((l) => l.aisle_id)).size + 1).padStart(2, '0')}`,
  );
  const [x, setX] = useState(6);
  const [from, setFrom] = useState(2);
  const [to, setTo] = useState(Math.min(8, warehouse.height - 2));
  const [direction, setDirection] = useState<Direction>('NORTH_TO_SOUTH');
  return (
    <form
      className="form-stack"
      onSubmit={(e) => {
        e.preventDefault();
        onSave({ aisle, x, from, to, direction });
      }}
    >
      <label>
        巷道编号
        <input value={aisle} onChange={(e) => setAisle(e.target.value)} maxLength={32} required />
      </label>
      <label>
        所在列 X
        <input
          type="number"
          value={x}
          min="0"
          max={warehouse.width - 1}
          onChange={(e) => setX(Number(e.target.value))}
          required
        />
      </label>
      <div className="form-two">
        <label>
          起始行 Y
          <input
            type="number"
            value={from}
            min="1"
            max={warehouse.height - 2}
            onChange={(e) => setFrom(Number(e.target.value))}
            required
          />
        </label>
        <label>
          结束行 Y
          <input
            type="number"
            value={to}
            min={from}
            max={warehouse.height - 2}
            onChange={(e) => setTo(Number(e.target.value))}
            required
          />
        </label>
      </div>
      <label>
        单行方向
        <select value={direction} onChange={(e) => setDirection(e.target.value as Direction)}>
          <option value="NORTH_TO_SOUTH">北 → 南 ↓</option>
          <option value="SOUTH_TO_NORTH">南 → 北 ↑</option>
        </select>
      </label>
      <div className="tip">批量创建连续高架库位，优先级为 5。两端需保留通道，不覆盖已有库位。</div>
      <button className="button primary full" disabled={busy}>
        创建整条巷道
      </button>
    </form>
  );
}
