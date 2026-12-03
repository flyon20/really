import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import {
  ArrowDownToLine,
  ArrowRight,
  Box,
  Boxes,
  Check,
  CircleHelp,
  Clock3,
  Compass,
  Grid2X2,
  LayoutDashboard,
  LoaderCircle,
  Map,
  Maximize,
  Minus,
  MousePointer2,
  Package,
  Pause,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Settings2,
  ShieldCheck,
  SkipForward,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import { api, ApiError, jsonBody } from './api';
import WarehouseMap from './components/WarehouseMap';
import Inspector from './components/Inspector';
import Modal from './components/Modal';
import OrderPanel, { type OrderInput } from './components/OrderPanel';
import { AisleForm, WarehouseForm } from './components/WarehouseForms';
import type {
  LayoutWrite,
  PickPlan,
  PickSummary,
  Point,
  Warehouse,
  WarehouseSummary,
} from './types';
import { typeNames } from './types';

const WarehouseScene = lazy(() => import('./components/WarehouseScene'));
const tabs = [
  { id: 'picking', label: '拣料工作台', icon: LayoutDashboard },
  { id: 'modeling', label: '仓库建模', icon: Grid2X2 },
  { id: 'inventory', label: '库存台账', icon: Boxes },
  { id: 'history', label: '作业记录', icon: Clock3 },
] as const;
type Tab = (typeof tabs)[number]['id'];
const getTab = (): Tab =>
  tabs.find((tab) => `#${tab.id}` === window.location.hash)?.id ?? 'picking';
const number = (value: number) => value.toLocaleString('zh-CN');

function download(name: string, text: string, mime = 'application/json') {
  const url = URL.createObjectURL(new Blob([text], { type: `${mime};charset=utf-8` }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = name;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function App() {
  const [tab, setTab] = useState<Tab>(getTab);
  const [warehouses, setWarehouses] = useState<WarehouseSummary[]>([]);
  const [warehouseId, setWarehouseId] = useState<number | null>(null);
  const [warehouse, setWarehouse] = useState<Warehouse | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [health, setHealth] = useState<{ database: boolean; redis: boolean } | null>(null);
  const [selected, setSelected] = useState<Point | null>(null);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [compact, setCompact] = useState(() => window.matchMedia('(max-width: 1020px)').matches);
  const [view, setView] = useState<'2d' | '3d'>('2d');
  const [zoom, setZoom] = useState(1);
  const [showRoute, setShowRoute] = useState(true);
  const [lines, setLines] = useState<OrderInput[]>([
    { sku: 'SKU-A100', quantity: '45' },
    { sku: 'SKU-B200', quantity: '8' },
    { sku: 'SKU-C300', quantity: '5' },
  ]);
  const [plan, setPlan] = useState<PickPlan | null>(null);
  const [step, setStep] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('ALL');
  const [history, setHistory] = useState<PickSummary[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyDetail, setHistoryDetail] = useState<PickPlan | null>(null);
  const [modal, setModal] = useState<'create' | 'settings' | 'aisle' | 'help' | null>(null);
  const [confirmation, setConfirmation] = useState<{
    title: string;
    message: string;
    action: () => Promise<void>;
  } | null>(null);
  const requestKey = useRef('');
  const mainRef = useRef<HTMLElement>(null);
  const inspectorRef = useRef<HTMLElement>(null);
  const mapRef = useRef<HTMLElement>(null);
  const orderRef = useRef<HTMLElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);
  const [reducedMotion] = useState(
    () => window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  );

  useEffect(() => {
    const media = window.matchMedia('(max-width: 1020px)');
    const listener = () => setCompact(media.matches);
    media.addEventListener('change', listener);
    return () => media.removeEventListener('change', listener);
  }, []);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(''), 5000);
    return () => clearTimeout(timer);
  }, [notice]);

  useEffect(() => {
    const listener = () => {
      setTab(getTab());
      setPlaying(false);
    };
    window.addEventListener('hashchange', listener);
    return () => window.removeEventListener('hashchange', listener);
  }, []);

  useEffect(() => {
    let cancelled = false;
    api<WarehouseSummary[]>('/warehouses')
      .then((list) => {
        if (cancelled) return;
        setWarehouses(list);
        const stored = Number(localStorage.getItem('warehouse-flow-id'));
        setWarehouseId(list.find((item) => item.id === stored)?.id ?? list[0]?.id ?? null);
        if (!list.length) setLoading(false);
      })
      .catch((e) => {
        if (!cancelled) {
          setError(e.message);
          setLoading(false);
        }
      });
    api<{ database: boolean; redis: boolean }>('/health')
      .then((value) => {
        if (!cancelled) setHealth(value);
      })
      .catch(() => {
        if (!cancelled) setHealth(null);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (warehouseId === null) return;
    let cancelled = false;
    setLoading(true);
    setWarehouse(null);
    setPlan(null);
    setSelected(null);
    setDetailsOpen(false);
    setStep(0);
    setPlaying(false);
    api<Warehouse>(`/warehouses/${warehouseId}`)
      .then((value) => {
        if (!cancelled) {
          setWarehouse(value);
          localStorage.setItem('warehouse-flow-id', String(value.id));
        }
      })
      .catch((e) => {
        if (!cancelled) setError(e.message);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [warehouseId]);

  useEffect(() => {
    if (!playing || !plan) return;
    if (step >= plan.steps) {
      setPlaying(false);
      return;
    }
    const timer = setTimeout(
      () => setStep((value) => Math.min(value + 1, plan.steps)),
      600 / speed,
    );
    return () => clearTimeout(timer);
  }, [playing, plan, step, speed]);

  useEffect(() => {
    if (tab !== 'history' || !warehouse) return;
    let cancelled = false;
    setHistoryLoading(true);
    api<PickSummary[]>(`/warehouses/${warehouse.id}/picks`)
      .then((rows) => {
        if (!cancelled) setHistory(rows);
      })
      .catch((e) => {
        if (!cancelled) setError(e.message);
      })
      .finally(() => {
        if (!cancelled) setHistoryLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [tab, warehouse]);

  function navigate(next: Tab, keepDetails = false) {
    window.location.hash = next;
    setTab(next);
    setPlaying(false);
    setDetailsOpen(keepDetails);
    setNotice('');
  }
  function inspectLocation(point: Point) {
    setError('');
    setSelected(point);
    setDetailsOpen(true);
    if (!compact && tab === 'modeling') {
      requestAnimationFrame(() => inspectorRef.current?.focus());
    }
  }
  function invalidatePlan() {
    setPlan(null);
    setStep(0);
    setPlaying(false);
  }
  function acceptWarehouse(value: Warehouse, invalidate = true) {
    setWarehouse(value);
    setWarehouseId(value.id);
    setWarehouses((list) =>
      list.some((w) => w.id === value.id)
        ? list.map((w) => (w.id === value.id ? value : w))
        : [...list, value],
    );
    if (invalidate) invalidatePlan();
  }
  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await action();
    } catch (e) {
      let message = e instanceof Error ? e.message : '操作失败，请重试。';
      if (e instanceof ApiError && Array.isArray(e.details))
        message +=
          '：' +
          e.details
            .map((s: { sku: string; shortage: number }) => `${s.sku} 缺 ${s.shortage} 件`)
            .join('，');
      setError(message);
    } finally {
      setBusy(false);
    }
  }
  async function refresh() {
    await run(async () => {
      const list = await api<WarehouseSummary[]>('/warehouses');
      setWarehouses(list);
      if (warehouseId && list.some((w) => w.id === warehouseId))
        acceptWarehouse(await api(`/warehouses/${warehouseId}`));
      else {
        setWarehouseId(list[0]?.id ?? null);
        setWarehouse(null);
      }
      setHealth(await api('/health'));
      setNotice('数据已更新');
    });
  }
  async function preview() {
    if (!warehouse) return;
    await run(async () => {
      const result = await api<PickPlan>(
        `/warehouses/${warehouse.id}/picks/preview`,
        jsonBody('POST', {
          items: lines.map((line) => ({ sku: line.sku, quantity: Number(line.quantity) })),
        }),
      );
      setPlan(result);
      setStep(0);
      setPlaying(false);
      setShowRoute(true);
      requestKey.current = crypto.randomUUID();
      requestAnimationFrame(() => {
        if (compact) {
          mapRef.current?.focus({ preventScroll: true });
          mapRef.current?.scrollIntoView({ block: 'start' });
        } else confirmRef.current?.focus({ preventScroll: true });
      });
    });
  }
  async function commit() {
    if (!warehouse || !plan || plan.committed) return;
    await run(async () => {
      const result = await api<PickPlan>(
        `/warehouses/${warehouse.id}/picks`,
        jsonBody('POST', {
          items: plan.items,
          expected_revision: plan.revision,
          idempotency_key: requestKey.current,
        }),
      );
      setPlan(result);
      acceptWarehouse(await api(`/warehouses/${warehouse.id}`), false);
      requestAnimationFrame(() => orderRef.current?.focus({ preventScroll: true }));
    });
  }
  async function saveLayout(locations: LayoutWrite[], delete_ids: number[] = []) {
    if (!warehouse) return;
    const result = await api<Warehouse>(
      `/warehouses/${warehouse.id}/layout`,
      jsonBody('PUT', { expected_revision: warehouse.revision, locations, delete_ids }),
    );
    acceptWarehouse(result);
    setNotice('库位已保存');
  }
  function exportInventory() {
    if (!warehouse) return;
    const rows = [
      ['库位', 'X', 'Y', '类型', 'SKU', '可用数量', '优先级'],
      ...warehouse.locations.flatMap((loc) =>
        Object.entries(loc.inventory).map(([sku, qty]) => [
          loc.code,
          loc.x,
          loc.y,
          typeNames[loc.storage_type],
          sku,
          qty,
          loc.picking_priority,
        ]),
      ),
    ];
    download(
      'warehouse-inventory.csv',
      '\uFEFF' +
        rows
          .map((row) => row.map((value) => `"${String(value).replaceAll('"', '""')}"`).join(','))
          .join('\r\n'),
      'text/csv',
    );
  }

  const currentLocation = warehouse?.locations.find(
    (loc) => loc.x === selected?.x && loc.y === selected?.y,
  );
  const activeTab = tabs.find((item) => item.id === tab)!;
  const inventoryRows =
    warehouse?.locations
      .flatMap((loc) =>
        Object.entries(loc.inventory).map(([sku, quantity]) => ({ ...loc, sku, quantity })),
      )
      .filter(
        (row) =>
          (filter === 'ALL' || row.storage_type === filter) &&
          `${row.sku} ${row.code}`.toLowerCase().includes(query.toLowerCase()),
      ) ?? [];
  const inspector = (
    <Inspector
      key={`${selected?.x},${selected?.y}:${warehouse?.revision}`}
      point={selected}
      location={currentLocation}
      editing={tab === 'modeling'}
      busy={busy}
      onEdit={() => {
        setView('2d');
        navigate('modeling', compact);
        if (!compact) requestAnimationFrame(() => inspectorRef.current?.focus());
      }}
      onSave={async (value, wholeAisle) => {
        await run(async () => {
          const changes =
            wholeAisle && currentLocation?.aisle_id
              ? warehouse!.locations
                  .filter((loc) => loc.aisle_id === currentLocation.aisle_id)
                  .map((loc) => ({
                    x: loc.x,
                    y: loc.y,
                    storage_type: loc.storage_type,
                    inventory: loc.inventory,
                    picking_priority: loc.picking_priority,
                    aisle_id: value.aisle_id,
                    direction: value.direction,
                    ...(loc.id === currentLocation.id ? value : {}),
                  }))
              : [value];
          await saveLayout(changes);
          setDetailsOpen(false);
        });
      }}
      onDelete={(wholeAisle) => {
        if (!currentLocation || !warehouse) return;
        const ids = wholeAisle
          ? warehouse.locations
              .filter((loc) => loc.aisle_id === currentLocation.aisle_id)
              .map((loc) => loc.id)
          : [currentLocation.id];
        setConfirmation({
          title: wholeAisle ? '删除整条巷道' : '删除库位',
          message: `将移除 ${ids.length} 个库位及其中的库存，恢复为通道。此操作不可撤销。`,
          action: async () => {
            await saveLayout([], ids);
            setConfirmation(null);
            setSelected(null);
          },
        });
      }}
    />
  );

  const orderPanel = warehouse && (
    <section className="panel">
      <OrderPanel
        warehouse={warehouse}
        lines={lines}
        onChange={(value) => {
          setLines(value);
          invalidatePlan();
        }}
        plan={plan}
        busy={busy}
        onPreview={preview}
        onCommit={commit}
        confirmRef={confirmRef}
        onViewRoute={() => {
          mapRef.current?.focus({ preventScroll: true });
          mapRef.current?.scrollIntoView({ block: 'start' });
        }}
        onViewHistory={() => navigate('history')}
      />
    </section>
  );

  return (
    <div className="app-shell">
      <a
        className="skip-link"
        href="#main-content"
        onClick={(event) => {
          event.preventDefault();
          mainRef.current?.focus();
        }}
      >
        跳到主要内容
      </a>
      <aside className="sidebar">
        <a className="brand" href="#picking" onClick={() => navigate('picking')}>
          <span className="brand-mark">
            <Box size={25} strokeWidth={1.6} />
          </span>
          <span>
            <strong>
              仓流<span className="brand-dot">.</span>
            </strong>
          </span>
        </a>
        <nav aria-label="主导航">
          {tabs.map((item) => (
            <a
              key={item.id}
              href={`#${item.id}`}
              className={`nav-item ${tab === item.id ? 'active' : ''}`}
              aria-current={tab === item.id ? 'page' : undefined}
              onClick={() => navigate(item.id)}
            >
              <item.icon size={19} strokeWidth={1.7} />
              <span>{item.label}</span>
              {tab === item.id && <span className="nav-dot" />}
            </a>
          ))}
        </nav>
      </aside>
      <div className="main-shell">
        <header className="topbar">
          <div className="warehouse-picker">
            <Box size={19} aria-hidden="true" />
            {warehouses.length ? (
              <select
                aria-label="当前仓库"
                value={warehouseId ?? ''}
                disabled={busy}
                onChange={(e) => {
                  setError('');
                  setNotice('');
                  setWarehouseId(Number(e.target.value));
                }}
              >
                {warehouses.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
              </select>
            ) : (
              <span>仓库</span>
            )}
          </div>
          <div className="topbar-right">
            <span className={`connection ${health?.database ? 'connected' : ''}`}>
              <i />
              {health?.database ? (health.redis ? '已连接' : '缓存离线') : '未连接'}
            </span>
            <button className="icon-button" onClick={refresh} disabled={busy} aria-label="刷新数据">
              <RefreshCw size={17} className={busy ? 'spin' : ''} />
            </button>
            <button
              className="icon-button"
              aria-label="查看使用说明"
              title="使用说明"
              onClick={() => setModal('help')}
            >
              <CircleHelp size={18} />
            </button>
          </div>
        </header>
        <main ref={mainRef} id="main-content" tabIndex={-1}>
          <div className="page-heading">
            <h1>{activeTab.label}</h1>
            <div className="heading-actions">
              <button
                className="button secondary"
                onClick={() => {
                  setError('');
                  setModal('create');
                }}
                disabled={busy}
              >
                <Plus size={16} />
                新建仓库
              </button>
              {warehouse && (
                <button
                  className="button secondary"
                  disabled={busy}
                  onClick={() => {
                    setError('');
                    setModal('settings');
                  }}
                >
                  <Settings2 size={16} />
                  仓库设置
                </button>
              )}
              {warehouse && tab === 'modeling' && (
                <button
                  className="button secondary"
                  onClick={() =>
                    download('warehouse-layout.json', JSON.stringify(warehouse, null, 2))
                  }
                >
                  <ArrowDownToLine size={16} />
                  导出布局
                </button>
              )}
            </div>
          </div>
          {error && (
            <div className="alert error" role="alert">
              <span>{error}</span>
              <button
                className="icon-button"
                aria-label="关闭错误提示"
                onClick={() => setError('')}
              >
                <X size={16} />
              </button>
            </div>
          )}
          {notice && (
            <div className="alert success" role="status">
              <Check size={17} />
              <span>{notice}</span>
              <button className="icon-button" aria-label="关闭提示" onClick={() => setNotice('')}>
                <X size={16} />
              </button>
            </div>
          )}
          {loading ? (
            <div className="loading-state">
              <LoaderCircle className="spin" size={30} />
              <h3>加载中…</h3>
            </div>
          ) : !warehouse ? (
            <section className="welcome">
              <div className="welcome-grid">
                <Boxes size={80} strokeWidth={1} />
                <span className="welcome-route" />
              </div>
              <h2>还没有仓库</h2>
              <p>新建仓库，或使用示例数据体验拣料。</p>
              <div>
                <button
                  className="button primary"
                  disabled={busy}
                  onClick={() =>
                    run(async () => {
                      const value = await api<Warehouse>('/warehouses/demo', { method: 'POST' });
                      acceptWarehouse(value);
                      setNotice('示例仓库已创建');
                    })
                  }
                >
                  <SparkleIcon />
                  创建示例仓库
                </button>
                <button className="button secondary" onClick={() => setModal('create')}>
                  创建空白仓库
                  <ArrowRight size={16} />
                </button>
              </div>
            </section>
          ) : (
            <>
              {tab !== 'history' && (
                <section className="warehouse-summary" aria-label="仓库概览">
                  <span>
                    库位 <strong>{number(warehouse.stats.locations)}</strong>
                  </span>
                  <span>
                    库存 <strong>{number(warehouse.stats.units)}</strong> 件
                  </span>
                  <span>
                    物料 <strong>{warehouse.stats.skus}</strong> 种
                  </span>
                  <span>
                    {warehouse.width} × {warehouse.height} 网格
                  </span>
                </section>
              )}
              {(tab === 'picking' || tab === 'modeling') && (
                <>
                  <div className={`workspace-grid ${tab}`}>
                    {compact && tab === 'picking' && (
                      <aside
                        className="details-column"
                        ref={orderRef}
                        tabIndex={-1}
                        aria-label="拣料订单"
                      >
                        {orderPanel}
                      </aside>
                    )}
                    <section className="map-card" ref={mapRef} tabIndex={-1} aria-label="仓库地图">
                      <div className="map-toolbar">
                        <div className="map-title">
                          <Map size={18} />
                          <strong>仓库地图</strong>
                        </div>
                        <div className="map-toolbar-actions">
                          {compact && tab === 'picking' && (
                            <button
                              className="text-button"
                              onClick={() => {
                                const target = confirmRef.current ?? orderRef.current;
                                target?.focus({ preventScroll: true });
                                target?.scrollIntoView({ block: 'center' });
                              }}
                            >
                              返回订单
                            </button>
                          )}
                          <div className="view-switch" role="group" aria-label="地图视图">
                            <button
                              className={view === '2d' ? 'active' : ''}
                              onClick={() => setView('2d')}
                              aria-pressed={view === '2d'}
                            >
                              <Grid2X2 size={14} />
                              2D 网格
                            </button>
                            <button
                              className={view === '3d' ? 'active' : ''}
                              onClick={() => setView('3d')}
                              aria-pressed={view === '3d'}
                            >
                              <Box size={14} />
                              3D 空间
                            </button>
                          </div>
                        </div>
                      </div>
                      <div className="map-subbar">
                        {selected ? (
                          <button className="text-button" onClick={() => inspectLocation(selected)}>
                            <MousePointer2 size={14} />
                            {currentLocation?.code ?? `(${selected.x}, ${selected.y})`} ·{' '}
                            {tab === 'modeling' ? '编辑' : '详情'}
                          </button>
                        ) : (
                          <span>{tab === 'modeling' ? '选择格子编辑' : '选择库位查看'}</span>
                        )}
                        <div>
                          {tab === 'modeling' && (
                            <button
                              className="button secondary"
                              onClick={() => {
                                setError('');
                                setModal('aisle');
                              }}
                            >
                              <Plus size={14} />
                              批量建巷道
                            </button>
                          )}
                          {view === '2d' && (
                            <>
                              <button
                                className="icon-button"
                                aria-label="缩小地图"
                                disabled={zoom <= 0.8}
                                onClick={() => setZoom(Math.max(0.8, zoom - 0.2))}
                              >
                                <Minus size={15} />
                              </button>
                              <button
                                className="zoom-label"
                                onClick={() => setZoom(1)}
                                aria-label="重置地图缩放"
                              >
                                {Math.round(zoom * 100)}%
                              </button>
                              <button
                                className="icon-button"
                                aria-label="放大地图"
                                disabled={zoom >= 2}
                                onClick={() => setZoom(Math.min(2, zoom + 0.2))}
                              >
                                <Plus size={15} />
                              </button>
                              <button
                                className="icon-button"
                                aria-label="适配地图"
                                onClick={() => setZoom(1)}
                              >
                                <Maximize size={14} />
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                      {view === '2d' ? (
                        <WarehouseMap
                          warehouse={warehouse}
                          selected={selected}
                          onSelect={setSelected}
                          onActivate={inspectLocation}
                          plan={tab === 'picking' ? plan : null}
                          step={step}
                          showRoute={showRoute}
                          zoom={zoom}
                        />
                      ) : (
                        <Suspense
                          fallback={
                            <div className="scene loading-state">
                              <LoaderCircle className="spin" />
                              <p>正在加载三维空间…</p>
                            </div>
                          }
                        >
                          <WarehouseScene
                            warehouse={warehouse}
                            plan={tab === 'picking' && showRoute ? plan : null}
                            step={step}
                            onSelect={inspectLocation}
                          />
                        </Suspense>
                      )}
                      <div className="map-legend">
                        <span>
                          <i className="legend-square floor" />
                          地堆区
                        </span>
                        <span>
                          <i className="legend-square rack" />
                          高架区 ↑↓
                        </span>
                        <span>
                          <i className="legend-square blocked" />
                          障碍
                        </span>
                        <span>
                          <i className="legend-square start" />
                          出入口
                        </span>
                        {tab === 'picking' && plan && (
                          <label>
                            <input
                              type="checkbox"
                              checked={showRoute}
                              onChange={(e) => setShowRoute(e.target.checked)}
                            />
                            <i className="legend-route" />
                            拣料路线
                          </label>
                        )}
                      </div>
                      {tab === 'picking' && plan && (
                        <div className="playback">
                          <div className="playback-controls">
                            <button
                              className="play-button"
                              disabled={!plan || reducedMotion}
                              aria-label={playing ? '暂停播放' : '播放路线'}
                              onClick={() => {
                                if (plan && step >= plan.steps) setStep(0);
                                setPlaying(!playing);
                              }}
                            >
                              {playing ? (
                                <Pause size={16} />
                              ) : (
                                <Play size={16} fill="currentColor" />
                              )}
                            </button>
                            <button
                              className="icon-button"
                              disabled={!plan}
                              aria-label="重播路线"
                              onClick={() => {
                                setStep(0);
                                setPlaying(false);
                              }}
                            >
                              <RotateCcw size={16} />
                            </button>
                            <button
                              className="icon-button"
                              disabled={!plan || step >= plan.steps}
                              aria-label="下一步"
                              onClick={() => {
                                setPlaying(false);
                                setStep(step + 1);
                              }}
                            >
                              <SkipForward size={16} />
                            </button>
                          </div>
                          <div className="playback-track">
                            <div>
                              <span>{reducedMotion ? '逐步查看' : '路线回放'}</span>
                              <small>
                                {step} / {plan?.steps ?? 0} 步
                              </small>
                            </div>
                            <input
                              aria-label="路线播放进度"
                              type="range"
                              min="0"
                              max={plan?.steps || 1}
                              value={step}
                              disabled={!plan}
                              onChange={(e) => {
                                setPlaying(false);
                                setStep(Number(e.target.value));
                              }}
                            />
                          </div>
                          <select
                            className="speed-select"
                            aria-label="播放速度"
                            value={speed}
                            onChange={(e) => setSpeed(Number(e.target.value))}
                          >
                            <option value="1">1×</option>
                            <option value="2">2×</option>
                            <option value="4">4×</option>
                          </select>
                        </div>
                      )}
                    </section>
                    {!compact && (
                      <aside
                        className="details-column"
                        ref={orderRef}
                        tabIndex={-1}
                        aria-label={tab === 'picking' ? '拣料订单' : '库位编辑'}
                      >
                        {tab === 'picking' ? (
                          orderPanel
                        ) : (
                          <section className="panel" ref={inspectorRef} tabIndex={-1}>
                            {inspector}
                          </section>
                        )}
                      </aside>
                    )}
                  </div>
                  {tab === 'picking' && plan && (
                    <section className="allocation-card">
                      <div className="section-heading">
                        <h3>
                          拣料明细 <span className="count-badge">{plan.allocations.length}</span>
                        </h3>
                        <div className="allocation-actions">
                          <span className="algorithm-badge">
                            <ShieldCheck size={14} />
                            {plan.optimal ? '精确最优' : '启发式优化'}
                          </span>
                          <button
                            className="button secondary"
                            onClick={() =>
                              download('picking-plan.json', JSON.stringify(plan, null, 2))
                            }
                          >
                            <ArrowDownToLine size={15} />
                            导出拣料单
                          </button>
                        </div>
                      </div>
                      <AllocationTable plan={plan} onSelect={inspectLocation} />
                    </section>
                  )}
                </>
              )}
              {tab === 'inventory' && (
                <section className="data-card">
                  <div className="section-heading">
                    <div>
                      <h3>库存明细</h3>
                    </div>
                    <button className="button secondary" onClick={exportInventory}>
                      <ArrowDownToLine size={15} />
                      导出 CSV
                    </button>
                  </div>
                  <div className="table-filters">
                    <label className="search-field">
                      <Search size={17} />
                      <input
                        aria-label="搜索库存"
                        placeholder="搜索 SKU 或库位编号"
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                      />
                    </label>
                    <label className="filter-select">
                      <SlidersHorizontal size={16} />
                      <select
                        aria-label="库位类型筛选"
                        value={filter}
                        onChange={(e) => setFilter(e.target.value)}
                      >
                        <option value="ALL">所有存储类型</option>
                        <option value="FLOOR">地堆库位</option>
                        <option value="RACK">高架库位</option>
                      </select>
                    </label>
                    <span className="muted">{inventoryRows.length} 条记录</span>
                  </div>
                  <div className="table-scroll">
                    <table>
                      <thead>
                        <tr>
                          <th>物料 SKU</th>
                          <th>所在库位</th>
                          <th>存储类型</th>
                          <th>拣料优先级</th>
                          <th className="numeric">可用数量</th>
                          <th>操作</th>
                        </tr>
                      </thead>
                      <tbody>
                        {inventoryRows.map((row) => (
                          <tr key={`${row.id}-${row.sku}`}>
                            <td>
                              <span className="sku-cell">
                                <Package size={16} />
                                <code>{row.sku}</code>
                              </span>
                            </td>
                            <td>
                              <code>{row.code}</code>
                            </td>
                            <td>
                              <span className={`type-badge ${row.storage_type.toLowerCase()}`}>
                                {typeNames[row.storage_type]}
                              </span>
                            </td>
                            <td>{row.picking_priority}</td>
                            <td className="numeric">
                              <strong>{number(row.quantity)}</strong> <small>件</small>
                            </td>
                            <td>
                              <button
                                className="text-button"
                                onClick={() => {
                                  setSelected(row);
                                  setView('2d');
                                  navigate('modeling', compact);
                                }}
                              >
                                编辑库位
                                <ArrowRight size={14} />
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {!inventoryRows.length && (
                      <div className="table-empty">
                        <Search size={23} />
                        没有匹配的库存记录
                      </div>
                    )}
                  </div>
                </section>
              )}
              {tab === 'history' && (
                <section className="data-card">
                  <div className="section-heading">
                    <div>
                      <h3>最近 30 次作业</h3>
                    </div>
                    <span className="subtle-tag">{history.length} 次作业</span>
                  </div>
                  {historyLoading ? (
                    <div className="table-empty">
                      <LoaderCircle className="spin" />
                      正在读取作业记录
                    </div>
                  ) : (
                    <div className="table-scroll">
                      <table>
                        <thead>
                          <tr>
                            <th>作业编号</th>
                            <th>确认时间</th>
                            <th>拣料库位</th>
                            <th>物料数量</th>
                            <th>路径长度</th>
                            <th>操作</th>
                          </tr>
                        </thead>
                        <tbody>
                          {history.map((row) => (
                            <tr key={row.id}>
                              <td>
                                <code>PK-{row.id.slice(0, 8).toUpperCase()}</code>
                              </td>
                              <td>
                                {new Date(row.created_at).toLocaleString('zh-CN', {
                                  hour12: false,
                                })}
                              </td>
                              <td>{row.stop_count} 个</td>
                              <td>{row.total_quantity} 件</td>
                              <td>
                                <strong>{row.distance}</strong> 米
                              </td>
                              <td>
                                <button
                                  className="text-button"
                                  onClick={() =>
                                    run(async () =>
                                      setHistoryDetail(
                                        await api(`/warehouses/${warehouse.id}/picks/${row.id}`),
                                      ),
                                    )
                                  }
                                >
                                  查看明细
                                  <ArrowRight size={14} />
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                      {!history.length && (
                        <div className="table-empty">
                          <Clock3 size={25} />
                          <span>暂无作业记录</span>
                          <button className="text-button" onClick={() => navigate('picking')}>
                            去拣料
                            <ArrowRight size={14} />
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </section>
              )}
            </>
          )}
        </main>
      </div>
      {warehouse &&
        selected &&
        detailsOpen &&
        (tab === 'picking' || (tab === 'modeling' && compact)) && (
          <Modal
            title={tab === 'modeling' ? '编辑库位' : '库位详情'}
            onClose={() => {
              if (!busy) setDetailsOpen(false);
            }}
          >
            {error && (
              <p className="form-error" role="alert">
                {error}
              </p>
            )}
            {inspector}
          </Modal>
        )}
      {modal && (
        <Modal
          title={
            modal === 'create'
              ? '创建新仓库'
              : modal === 'settings'
                ? '仓库设置'
                : modal === 'aisle'
                  ? '批量创建高架巷道'
                  : '使用说明'
          }
          onClose={() => {
            if (!busy) setModal(null);
          }}
        >
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
          {(modal === 'create' || modal === 'settings') && (
            <WarehouseForm
              warehouse={modal === 'settings' ? (warehouse ?? undefined) : undefined}
              busy={busy}
              onSave={(data) =>
                run(async () => {
                  const value = await api<Warehouse>(
                    modal === 'create' ? '/warehouses' : `/warehouses/${warehouse!.id}`,
                    jsonBody(modal === 'create' ? 'POST' : 'PUT', {
                      ...data,
                      ...(modal === 'settings' ? { expected_revision: warehouse!.revision } : {}),
                    }),
                  );
                  acceptWarehouse(value);
                  setModal(null);
                  setNotice('仓库已保存');
                })
              }
            />
          )}
          {modal === 'settings' && warehouse && (
            <div className="danger-zone">
              <button
                className="text-button danger-text"
                onClick={() => {
                  setModal(null);
                  setConfirmation({
                    title: '删除当前仓库',
                    message: `将永久删除「${warehouse.name}」的所有库位、库存及作业记录。`,
                    action: async () => {
                      await api(
                        `/warehouses/${warehouse.id}?expected_revision=${warehouse.revision}`,
                        { method: 'DELETE' },
                      );
                      const remaining = warehouses.filter((w) => w.id !== warehouse.id);
                      setWarehouses(remaining);
                      setWarehouseId(remaining[0]?.id ?? null);
                      setWarehouse(null);
                      invalidatePlan();
                      setConfirmation(null);
                      setNotice('仓库已删除');
                    },
                  });
                }}
              >
                <Trash2 size={15} />
                删除仓库
              </button>
            </div>
          )}
          {modal === 'aisle' && warehouse && (
            <AisleForm
              warehouse={warehouse}
              busy={busy}
              onSave={(data) =>
                run(async () => {
                  if (data.from > data.to) throw new Error('结束行不能小于起始行');
                  if (
                    warehouse.locations.some(
                      (loc) => loc.x === data.x && loc.y >= data.from && loc.y <= data.to,
                    )
                  )
                    throw new Error('目标坐标已有库位，请选择空白通道');
                  await saveLayout(
                    Array.from({ length: data.to - data.from + 1 }, (_, index) => ({
                      x: data.x,
                      y: data.from + index,
                      storage_type: 'RACK',
                      direction: data.direction,
                      aisle_id: data.aisle,
                      picking_priority: 5,
                      inventory: {},
                    })),
                  );
                  setModal(null);
                })
              }
            />
          )}
          {modal === 'help' && (
            <div className="help-content">
              <ol>
                <li>
                  <strong>配置空间</strong>
                  <p>
                    创建仓库，在建模页选择格子，配置地堆、高架和库存。高架巷道应同列连续，且两端保留通道。
                  </p>
                </li>
                <li>
                  <strong>规划拣料</strong>
                  <p>
                    填写 SKU 与数量，先预览分配和路线。高优先级库存先分配，路径从 (0,0) 出发并返回。
                  </p>
                </li>
                <li>
                  <strong>确认与回看</strong>
                  <p>确认后才扣减库存。使用播放或下一步查看动线，历史记录可以查看和导出。</p>
                </li>
              </ol>
              <div className="tip">
                12 个及以下拣料点求精确最优，13–40 个使用启发式优化。每次最多 40 个拣料点。
              </div>
              <button className="button primary full" onClick={() => setModal(null)}>
                关闭
              </button>
            </div>
          )}
        </Modal>
      )}
      {confirmation && (
        <Modal
          title={confirmation.title}
          onClose={() => {
            if (!busy) setConfirmation(null);
          }}
        >
          <p className="confirm-message">{confirmation.message}</p>
          {error && (
            <p role="alert" className="form-error">
              {error}
            </p>
          )}
          <div className="modal-actions">
            <button
              className="button secondary"
              disabled={busy}
              onClick={() => setConfirmation(null)}
            >
              取消
            </button>
            <button
              className="button danger"
              disabled={busy}
              onClick={() => run(confirmation.action)}
            >
              确认删除
            </button>
          </div>
        </Modal>
      )}
      {historyDetail && (
        <Modal
          title={`拣料单 PK-${historyDetail.id?.slice(0, 8).toUpperCase()}`}
          onClose={() => setHistoryDetail(null)}
        >
          <p className="form-note">
            历史快照 · {historyDetail.distance} 米 · {historyDetail.total_quantity} 件 ·{' '}
            {historyDetail.optimal ? '精确最优' : '启发式优化'}
          </p>
          <AllocationTable plan={historyDetail} />
          <button
            className="button primary full"
            onClick={() =>
              download(`pick-${historyDetail.id}.json`, JSON.stringify(historyDetail, null, 2))
            }
          >
            <ArrowDownToLine size={16} />
            导出完整历史快照
          </button>
        </Modal>
      )}
    </div>
  );
}

function SparkleIcon() {
  return <Compass size={17} />;
}
function AllocationTable({
  plan,
  onSelect,
}: {
  plan: PickPlan;
  onSelect?: (point: Point) => void;
}) {
  return (
    <div className="table-scroll">
      <table>
        <thead>
          <tr>
            <th>顺序</th>
            <th>来源库位</th>
            <th>存储类型</th>
            <th>物料 SKU</th>
            <th className="numeric">分配数量</th>
            <th>优先级</th>
          </tr>
        </thead>
        <tbody>
          {plan.allocations.map((row) => (
            <tr key={`${row.location_id}-${row.sku}`}>
              <td>
                <span className="stop-pill">{String(row.stop).padStart(2, '0')}</span>
              </td>
              <td>
                {onSelect ? (
                  <button className="text-button mono" onClick={() => onSelect(row)}>
                    {row.code}
                  </button>
                ) : (
                  <code>{row.code}</code>
                )}
              </td>
              <td>
                <span className={`type-badge ${row.storage_type.toLowerCase()}`}>
                  {typeNames[row.storage_type]}
                </span>
              </td>
              <td>
                <code>{row.sku}</code>
              </td>
              <td className="numeric">
                <strong>{row.quantity}</strong>
                <small> 件</small>
              </td>
              <td>
                <span className="priority-badge">P{row.priority}</span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
