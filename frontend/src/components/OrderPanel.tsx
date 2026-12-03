import { useRef, type RefObject } from 'react';
import { Check, Minus, Plus, Route, ShoppingBag } from 'lucide-react';
import type { PickPlan, Warehouse } from '../types';

export interface OrderInput {
  sku: string;
  quantity: string;
}
interface Props {
  warehouse: Warehouse;
  lines: OrderInput[];
  onChange: (lines: OrderInput[]) => void;
  plan: PickPlan | null;
  busy: boolean;
  onPreview: () => void;
  onCommit: () => void;
  onViewRoute: () => void;
  onViewHistory: () => void;
  confirmRef: RefObject<HTMLButtonElement | null>;
}

export default function OrderPanel({
  warehouse,
  lines,
  onChange,
  plan,
  busy,
  onPreview,
  onCommit,
  onViewRoute,
  onViewHistory,
  confirmRef,
}: Props) {
  const addedLine = useRef(false);
  return (
    <div className="order-panel">
      <div className="panel-heading">
        <div>
          <h3>拣料订单</h3>
        </div>
        <ShoppingBag size={20} className="muted" />
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onPreview();
        }}
      >
        <fieldset disabled={busy}>
          <div className="order-column-label">
            <span>物料 / SKU</span>
            <span>需求数量</span>
          </div>
          <datalist id="sku-options">
            {Object.keys(warehouse.sku_totals).map((sku) => (
              <option key={sku} value={sku} />
            ))}
          </datalist>
          <div className="order-lines">
            {lines.map((line, index) => (
              <div className="order-line" key={index}>
                <div>
                  <input
                    ref={(input) => {
                      if (input && addedLine.current && index === lines.length - 1) {
                        input.focus();
                        addedLine.current = false;
                      }
                    }}
                    aria-label={`订单 SKU ${index + 1}`}
                    list="sku-options"
                    placeholder="选择或输入 SKU"
                    value={line.sku}
                    required
                    maxLength={40}
                    pattern={'[A-Z0-9][A-Z0-9_.\\-]{0,39}'}
                    onChange={(e) =>
                      onChange(
                        lines.map((row, i) =>
                          i === index ? { ...row, sku: e.target.value.toUpperCase() } : row,
                        ),
                      )
                    }
                  />
                  <small>
                    可用 <b>{warehouse.sku_totals[line.sku] ?? 0}</b> 件
                  </small>
                </div>
                <input
                  type="number"
                  aria-label={`订单数量 ${index + 1}`}
                  min="1"
                  max="1000000"
                  step="1"
                  required
                  value={line.quantity}
                  onChange={(e) =>
                    onChange(
                      lines.map((row, i) =>
                        i === index ? { ...row, quantity: e.target.value } : row,
                      ),
                    )
                  }
                />
                <button
                  type="button"
                  className="icon-button remove-line"
                  disabled={lines.length === 1 || busy}
                  onClick={() => onChange(lines.filter((_, i) => i !== index))}
                  aria-label={`移除订单行 ${index + 1}`}
                >
                  <Minus size={15} />
                </button>
              </div>
            ))}
          </div>
          <button
            type="button"
            className="add-line"
            disabled={lines.length >= 50 || busy}
            onClick={() => {
              addedLine.current = true;
              onChange([...lines, { sku: '', quantity: '1' }]);
            }}
          >
            <Plus size={15} /> 添加物料
          </button>
          <div className="order-total">
            <span>{lines.length} 项物料</span>
            <span>
              合计{' '}
              <strong>{lines.reduce((sum, row) => sum + (Number(row.quantity) || 0), 0)}</strong> 件
            </span>
          </div>
          {(!plan || plan.committed) && (
            <button className="button primary full" disabled={busy}>
              <Route size={17} />
              {busy ? '正在处理…' : '生成拣料方案'}
            </button>
          )}
        </fieldset>
      </form>
      {plan && (
        <div className="route-summary" aria-label="方案概览">
          <div>
            <span>路线</span>
            <strong>
              {plan.distance}
              <small> 米</small>
            </strong>
          </div>
          <div>
            <span>拣料点</span>
            <strong>
              {plan.stops.length}
              <small> 个</small>
            </strong>
          </div>
          <span className="route-saving">较顺序拣料缩短 {plan.savings_percent}%</span>
          <button className="text-button" onClick={onViewRoute}>
            <Route size={14} />
            查看路线
          </button>
        </div>
      )}
      {plan && !plan.committed && (
        <div className="confirm-plan">
          <span>待确认 · 未扣库存</span>
          <button
            className="button primary full"
            ref={confirmRef}
            disabled={busy || plan.revision !== warehouse.revision}
            onClick={onCommit}
          >
            <Check size={16} /> 确认并扣减 {plan.total_quantity} 件
          </button>
        </div>
      )}
      {plan?.committed && (
        <div className="success-note" role="status">
          <Check size={17} />
          <span>已扣减 {plan.total_quantity} 件</span>
          <button className="text-button" onClick={onViewHistory}>
            查看记录
          </button>
        </div>
      )}
      {!plan && <p className="preview-hint">生成方案不会扣减库存</p>}
    </div>
  );
}
