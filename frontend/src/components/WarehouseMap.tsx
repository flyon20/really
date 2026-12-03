import { useMemo, useRef } from 'react';
import type { KeyboardEvent } from 'react';
import type { PickPlan, Point, Warehouse } from '../types';
import { typeNames } from '../types';

interface Props {
  warehouse: Warehouse;
  selected: Point | null;
  onSelect: (point: Point) => void;
  onActivate?: (point: Point) => void;
  plan: PickPlan | null;
  step: number;
  showRoute: boolean;
  zoom: number;
}

const SIZE = 36;
const PAD = 32;

export default function WarehouseMap({
  warehouse,
  selected,
  onSelect,
  onActivate = onSelect,
  plan,
  step,
  showRoute,
  zoom,
}: Props) {
  const root = useRef<SVGSVGElement>(null);
  const byPoint = useMemo(
    () => new Map(warehouse.locations.map((loc) => [`${loc.x},${loc.y}`, loc])),
    [warehouse],
  );
  const stops = new Map(plan?.stops.map((p, i) => [`${p.x},${p.y}`, i + 1]));
  const width = warehouse.width * SIZE + PAD * 2;
  const height = warehouse.height * SIZE + PAD * 2;
  const center = (p: Point) => `${PAD + p.x * SIZE + SIZE / 2},${PAD + p.y * SIZE + SIZE / 2}`;
  const walker = plan?.route[Math.min(step, plan.route.length - 1)];

  function keyboard(event: KeyboardEvent<SVGGElement>, x: number, y: number) {
    const delta: Record<string, [number, number]> = {
      ArrowLeft: [-1, 0],
      ArrowRight: [1, 0],
      ArrowUp: [0, -1],
      ArrowDown: [0, 1],
    };
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      onActivate({ x, y });
    }
    if (delta[event.key]) {
      event.preventDefault();
      const [dx, dy] = delta[event.key];
      const next = {
        x: Math.min(warehouse.width - 1, Math.max(0, x + dx)),
        y: Math.min(warehouse.height - 1, Math.max(0, y + dy)),
      };
      onSelect(next);
      root.current?.querySelector<SVGGElement>(`[data-cell="${next.x},${next.y}"]`)?.focus();
    }
  }

  return (
    <div className="map-scroll" aria-label="仓库二维网格，可用方向键选择库位">
      <svg
        ref={root}
        className="warehouse-map"
        viewBox={`0 0 ${width} ${height}`}
        style={{ width: `${zoom * 100}%`, minWidth: zoom > 1 ? width * zoom : undefined }}
        role="group"
        aria-label={`${warehouse.name}，${warehouse.width} 列 ${warehouse.height} 行`}
      >
        <defs>
          <pattern
            id="obstacle"
            width="6"
            height="6"
            patternUnits="userSpaceOnUse"
            patternTransform="rotate(45)"
          >
            <rect width="6" height="6" fill="#e4e8e7" />
            <line y2="6" stroke="#c7cfcc" strokeWidth="2" />
          </pattern>
          <marker
            id="route-arrow"
            markerWidth="5"
            markerHeight="5"
            refX="4"
            refY="2.5"
            orient="auto"
          >
            <path d="M0,0 L5,2.5 L0,5" fill="none" stroke="#df8734" strokeWidth="1.1" />
          </marker>
        </defs>
        <rect x="0" y="0" width={width} height={height} fill="#fafcfb" rx="8" />
        {Array.from({ length: warehouse.width }, (_, x) => (
          <text
            key={`x${x}`}
            x={PAD + x * SIZE + SIZE / 2}
            y="19"
            textAnchor="middle"
            className="coordinate"
          >
            {String(x).padStart(2, '0')}
          </text>
        ))}
        {Array.from({ length: warehouse.height }, (_, y) => (
          <text
            key={`y${y}`}
            x="14"
            y={PAD + y * SIZE + 22}
            textAnchor="middle"
            className="coordinate"
          >
            {String(y).padStart(2, '0')}
          </text>
        ))}
        {Array.from({ length: warehouse.height }, (_, y) =>
          Array.from({ length: warehouse.width }, (_, x) => {
            const loc = byPoint.get(`${x},${y}`);
            const start = x === 0 && y === 0;
            const isSelected = selected?.x === x && selected?.y === y;
            const stop = stops.get(`${x},${y}`);
            const px = PAD + x * SIZE,
              py = PAD + y * SIZE;
            const cls = loc?.storage_type.toLowerCase() ?? 'aisle';
            return (
              <g
                key={`${x},${y}`}
                data-cell={`${x},${y}`}
                className={`map-cell ${cls} ${isSelected ? 'selected' : ''} ${start ? 'start' : ''}`}
                tabIndex={isSelected || (!selected && start) ? 0 : -1}
                role="button"
                aria-label={
                  start
                    ? '起终点 (0,0)'
                    : `${loc?.code ?? '通道'} (${x},${y})${loc ? ` ${typeNames[loc.storage_type]}，库存 ${Object.values(loc.inventory).reduce((a, b) => a + b, 0)}` : ''}`
                }
                aria-pressed={isSelected}
                onKeyDown={(e) => keyboard(e, x, y)}
                onClick={(event) => {
                  event.currentTarget.focus();
                  onActivate({ x, y });
                }}
              >
                <rect
                  x={px + 2}
                  y={py + 2}
                  width={SIZE - 4}
                  height={SIZE - 4}
                  rx={loc ? 4 : 2}
                  fill={loc?.storage_type === 'BLOCKED' ? 'url(#obstacle)' : undefined}
                />
                {loc?.storage_type === 'FLOOR' && (
                  <>
                    <path
                      d={`M${px + 9} ${py + 13}h18M${px + 9} ${py + 22}h18`}
                      className="floor-lines"
                    />
                    {loc.direction !== 'BIDIRECTIONAL' && (
                      <text x={px + 18} y={py + 24} className="direction-arrow">
                        {loc.direction === 'NORTH_TO_SOUTH' ? '↓' : '↑'}
                      </text>
                    )}
                  </>
                )}
                {loc?.storage_type === 'RACK' && (
                  <>
                    <path
                      d={`M${px + 7} ${py + 7}v22M${px + 29} ${py + 7}v22`}
                      className="rack-lines"
                    />
                    <text x={px + 18} y={py + 25} className="direction-arrow">
                      {loc.direction === 'NORTH_TO_SOUTH' ? '↓' : '↑'}
                    </text>
                  </>
                )}
                {start && (
                  <>
                    <path
                      d={`m${px + 10} ${py + 16} 8-6 8 6v11H${px + 10}Z`}
                      fill="none"
                      stroke="white"
                      strokeWidth="1.8"
                    />
                    <path
                      d={`M${px + 16} ${py + 27}v-8h4v8`}
                      fill="none"
                      stroke="white"
                      strokeWidth="1.4"
                    />
                  </>
                )}
                {stop && showRoute && (
                  <circle
                    cx={px + 29}
                    cy={py + 7}
                    r="7.6"
                    fill="#df8734"
                    stroke="white"
                    strokeWidth="1.5"
                  />
                )}
                {stop && showRoute && (
                  <text x={px + 29} y={py + 10} className="stop-number">
                    {stop}
                  </text>
                )}
              </g>
            );
          }),
        )}
        {showRoute && plan && (
          <g pointerEvents="none">
            <polyline
              points={plan.route.map(center).join(' ')}
              fill="none"
              stroke="#ed9b50"
              strokeWidth="3.5"
              strokeOpacity=".65"
              strokeLinejoin="round"
            />
            {plan.route
              .slice(1)
              .map(
                (p, i) =>
                  i % 3 === 0 && (
                    <line
                      key={i}
                      x1={PAD + plan.route[i].x * SIZE + SIZE / 2}
                      y1={PAD + plan.route[i].y * SIZE + SIZE / 2}
                      x2={PAD + p.x * SIZE + SIZE / 2}
                      y2={PAD + p.y * SIZE + SIZE / 2}
                      stroke="#df8734"
                      strokeWidth="2"
                      markerEnd="url(#route-arrow)"
                    />
                  ),
              )}
            <polyline
              points={plan.route
                .slice(0, step + 1)
                .map(center)
                .join(' ')}
              fill="none"
              stroke="#155e4f"
              strokeWidth="4"
              strokeLinejoin="round"
            />
            {walker && (
              <g
                transform={`translate(${PAD + walker.x * SIZE + SIZE / 2},${PAD + walker.y * SIZE + SIZE / 2})`}
              >
                <circle r="9" fill="#164d40" stroke="white" strokeWidth="3" />
                <circle r="2" fill="white" />
              </g>
            )}
          </g>
        )}
        <text x={PAD} y={height - 7} className="coordinate">
          北 ↑ · 每格 {warehouse.cell_size} 米
        </text>
        <text x={width - PAD} y={height - 7} textAnchor="end" className="coordinate">
          出入口 (0, 0)
        </text>
      </svg>
    </div>
  );
}
