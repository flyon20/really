import { useState } from 'react';
import { Layers3, Pencil, Plus, Save, Trash2, X } from 'lucide-react';
import type { Direction, LayoutWrite, Location, Point, StorageType } from '../types';
import { directionNames, typeNames } from '../types';

interface Props {
  point: Point | null;
  location: Location | undefined;
  editing: boolean;
  busy: boolean;
  onSave: (value: LayoutWrite, wholeAisle: boolean) => Promise<void>;
  onDelete: (wholeAisle: boolean) => void;
  onEdit?: () => void;
}

export default function Inspector({
  point,
  location,
  editing,
  busy,
  onSave,
  onDelete,
  onEdit,
}: Props) {
  const [kind, setKind] = useState<StorageType>(location?.storage_type ?? 'FLOOR');
  const [direction, setDirection] = useState<Direction>(location?.direction ?? 'BIDIRECTIONAL');
  const [aisle, setAisle] = useState(location?.aisle_id ?? '');
  const [priority, setPriority] = useState(location?.picking_priority ?? 10);
  const [stock, setStock] = useState(() =>
    Object.entries(location?.inventory ?? {}).map(([sku, qty]) => ({ sku, qty })),
  );
  const [error, setError] = useState('');
  if (!point)
    return (
      <div className="inspector-empty">
        <div className="empty-icon">
          <Layers3 size={26} />
        </div>
        <h3>选择库位</h3>
        <p>{editing ? '点击格子编辑，空白格可新增库位。' : '点击格子查看库存。'}</p>
      </div>
    );
  if (point.x === 0 && point.y === 0)
    return (
      <div className="inspector-empty">
        <div className="empty-icon">
          <Layers3 size={26} />
        </div>
        <h3>出入口 (0, 0)</h3>
        <p>路线起终点，不能设置库位。</p>
      </div>
    );

  async function save(event: React.SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!point) return;
    setError('');
    const inventory: Record<string, number> = {};
    if (kind !== 'BLOCKED') {
      for (const row of stock) {
        const sku = row.sku.trim().toUpperCase();
        if (!sku || !/^[A-Z0-9][A-Z0-9_.-]{0,39}$/.test(sku)) {
          setError('SKU 需为 1–40 位英文大写字母、数字、点、下划线或连字符。');
          return;
        }
        if (sku in inventory) {
          setError('同一库位不能重复填写 SKU。');
          return;
        }
        if (!Number.isInteger(row.qty) || row.qty < 0 || row.qty > 1_000_000) {
          setError('库存数量需为 0–1,000,000 的整数。');
          return;
        }
        inventory[sku] = row.qty;
      }
    }
    await onSave(
      {
        ...point,
        storage_type: kind,
        direction: kind === 'BLOCKED' ? 'BIDIRECTIONAL' : direction,
        aisle_id: kind === 'RACK' ? aisle : null,
        picking_priority: kind === 'BLOCKED' ? 0 : priority,
        inventory,
      },
      Boolean(location?.aisle_id && kind === 'RACK'),
    );
  }

  return (
    <div className="inspector">
      <div className="panel-heading">
        <div>
          <h3>{location?.code ?? '空白格'}</h3>
        </div>
        <span className="coord-pill">
          {point.x}, {point.y}
        </span>
      </div>
      {!editing ? (
        <>
          <dl className="property-list">
            <div>
              <dt>存储类型</dt>
              <dd>{location ? typeNames[location.storage_type] : '通道'}</dd>
            </div>
            <div>
              <dt>通行方向</dt>
              <dd>{location ? directionNames[location.direction] : '双向通行'}</dd>
            </div>
            <div>
              <dt>拣料优先级</dt>
              <dd>{location?.picking_priority ?? '—'}</dd>
            </div>
            {location?.aisle_id && (
              <div>
                <dt>所属巷道</dt>
                <dd>{location.aisle_id}</dd>
              </div>
            )}
          </dl>
          <h4>库位库存</h4>
          {Object.entries(location?.inventory ?? {}).map(([sku, qty]) => (
            <div className="stock-line" key={sku}>
              <code>{sku}</code>
              <strong>
                {qty}
                <small> 件</small>
              </strong>
            </div>
          ))}
          {!Object.keys(location?.inventory ?? {}).length && <p className="muted">暂无库存</p>}
          {onEdit && (
            <button className="button primary full edit-location" onClick={onEdit} disabled={busy}>
              <Pencil size={16} />
              {location ? '编辑库位' : '新增库位'}
            </button>
          )}
        </>
      ) : (
        <form onSubmit={save} className="form-stack">
          <label>
            存储类型
            <select
              value={kind}
              onChange={(e) => {
                const next = e.target.value as StorageType;
                setKind(next);
                if (next === 'RACK' && direction === 'BIDIRECTIONAL')
                  setDirection('NORTH_TO_SOUTH');
              }}
            >
              <option value="FLOOR">地堆库位</option>
              <option value="RACK">高架库位</option>
              <option value="BLOCKED">障碍区域</option>
            </select>
          </label>
          {kind !== 'BLOCKED' && (
            <>
              <label>
                通行方向
                <select
                  value={direction}
                  onChange={(e) => setDirection(e.target.value as Direction)}
                >
                  {kind !== 'RACK' && <option value="BIDIRECTIONAL">双向通行</option>}
                  <option value="NORTH_TO_SOUTH">北 → 南 ↓</option>
                  <option value="SOUTH_TO_NORTH">南 → 北 ↑</option>
                </select>
              </label>
              {kind === 'RACK' && (
                <label>
                  巷道编号
                  <input
                    value={aisle}
                    onChange={(e) => setAisle(e.target.value)}
                    maxLength={32}
                    required
                  />
                </label>
              )}
              <label>
                拣料优先级
                <input
                  type="number"
                  min="0"
                  max="1000"
                  step="1"
                  value={priority}
                  onChange={(e) => setPriority(Number(e.target.value))}
                  required
                />
                <small>数值越大越优先</small>
              </label>
              <div className="stock-editor">
                <div className="section-line">
                  <h4>库存明细</h4>
                  <button
                    type="button"
                    className="text-button"
                    onClick={() => setStock([...stock, { sku: '', qty: 0 }])}
                  >
                    <Plus size={14} /> 添加
                  </button>
                </div>
                {stock.map((row, index) => (
                  <div className="stock-edit-row" key={index}>
                    <input
                      aria-label={`库存 SKU ${index + 1}`}
                      placeholder="SKU-A100"
                      value={row.sku}
                      onChange={(e) =>
                        setStock(
                          stock.map((r, i) =>
                            i === index ? { ...r, sku: e.target.value.toUpperCase() } : r,
                          ),
                        )
                      }
                      required
                    />
                    <input
                      type="number"
                      aria-label={`库存数量 ${index + 1}`}
                      value={row.qty}
                      min="0"
                      max="1000000"
                      step="1"
                      onChange={(e) =>
                        setStock(
                          stock.map((r, i) =>
                            i === index ? { ...r, qty: Number(e.target.value) } : r,
                          ),
                        )
                      }
                      required
                    />
                    <button
                      className="icon-button"
                      type="button"
                      aria-label={`移除库存行 ${index + 1}`}
                      onClick={() => setStock(stock.filter((_, i) => i !== index))}
                    >
                      <X size={14} />
                    </button>
                  </div>
                ))}
              </div>
            </>
          )}
          {location?.aisle_id && kind === 'RACK' && (
            <p className="form-note">编号、方向同步整巷；库存仅修改本库位。</p>
          )}
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
          <button className="button primary full" disabled={busy}>
            <Save size={16} /> 保存库位
          </button>
          {location && (
            <button
              className="button danger-ghost full"
              type="button"
              disabled={busy}
              onClick={() => onDelete(Boolean(location.aisle_id))}
            >
              <Trash2 size={15} /> {location.aisle_id ? '删除整条巷道' : '删除库位'}
            </button>
          )}
        </form>
      )}
    </div>
  );
}
