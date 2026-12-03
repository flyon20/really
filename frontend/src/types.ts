export type StorageType = 'FLOOR' | 'RACK' | 'BLOCKED';
export type Direction = 'BIDIRECTIONAL' | 'NORTH_TO_SOUTH' | 'SOUTH_TO_NORTH';
export interface Point {
  x: number;
  y: number;
}
export interface Location extends Point {
  id: number;
  code: string;
  storage_type: StorageType;
  direction: Direction;
  aisle_id: string | null;
  picking_priority: number;
  inventory: Record<string, number>;
}
export interface WarehouseSummary {
  id: number;
  name: string;
  width: number;
  height: number;
  revision: number;
}
export interface Warehouse extends WarehouseSummary {
  cell_size: number;
  locations: Location[];
  sku_totals: Record<string, number>;
  stats: { locations: number; floor: number; rack: number; skus: number; units: number };
}
export interface OrderLine {
  sku: string;
  quantity: number;
}
export interface Allocation extends Point {
  location_id: number;
  code: string;
  storage_type: StorageType;
  priority: number;
  sku: string;
  quantity: number;
  stop: number;
}
export interface PickPlan {
  id: string | null;
  warehouse_id: number;
  warehouse_name: string;
  revision: number;
  committed_revision?: number;
  committed: boolean;
  created_at: string | null;
  items: OrderLine[];
  allocations: Allocation[];
  route: Point[];
  stops: Point[];
  distance: number;
  baseline_distance: number;
  savings_percent: number;
  steps: number;
  algorithm: string;
  optimal: boolean;
  total_quantity: number;
}
export interface PickSummary {
  id: string;
  created_at: string;
  distance: number;
  total_quantity: number;
  stop_count: number;
  algorithm: string;
}
export interface LayoutWrite {
  x: number;
  y: number;
  storage_type: StorageType;
  direction: Direction;
  aisle_id: string | null;
  picking_priority: number;
  inventory: Record<string, number>;
}
export const typeNames: Record<StorageType, string> = {
  FLOOR: '地堆库位',
  RACK: '高架库位',
  BLOCKED: '障碍区域',
};
export const directionNames: Record<Direction, string> = {
  BIDIRECTIONAL: '双向通行',
  NORTH_TO_SOUTH: '北 → 南 ↓',
  SOUTH_TO_NORTH: '南 → 北 ↑',
};
