import { expect, test } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import type { Warehouse } from '../src/types';

let warehouse: Warehouse;
let errors: string[];
let expectedValidationErrors: number;

test.beforeEach(async ({ page, request }) => {
  const created = await request.post('/api/warehouses/demo');
  expect(created.status()).toBe(201);
  warehouse = await created.json();
  errors = [];
  expectedValidationErrors = 0;
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  await page.addInitScript(
    (id) => localStorage.setItem('warehouse-flow-id', String(id)),
    warehouse.id,
  );
  await page.goto('/');
  await expect(page.getByLabel('当前仓库')).toHaveValue(String(warehouse.id));
  await expect(page.getByRole('button', { name: '生成拣料方案', exact: true })).toBeEnabled();
});

test.afterEach(async ({ request }) => {
  if (warehouse) {
    const current = await request.get(`/api/warehouses/${warehouse.id}`);
    if (current.ok()) {
      const response = await request.delete(
        `/api/warehouses/${warehouse.id}?expected_revision=${(await current.json()).revision}`,
      );
      expect(response.status()).toBe(204);
    }
  }
  expect(errors).toEqual(
    Array.from({ length: expectedValidationErrors }, () =>
      expect.stringMatching(
        /^Failed to load resource: the server responded with a status of 422 \((?:Unprocessable Entity)?\)$/,
      ),
    ),
  );
});

test('preview, step playback, commit, persisted history and export', async ({
  page,
  request,
}, info) => {
  await page.getByRole('button', { name: '生成拣料方案', exact: true }).click();
  await expect(page.getByRole('button', { name: '确认并扣减 58 件', exact: true })).toBeEnabled();
  await expect(page.getByRole('button', { name: '确认并扣减 58 件', exact: true })).toBeFocused();
  await expect(page.getByLabel('方案概览')).toContainText('90');
  const before = await (await request.get(`/api/warehouses/${warehouse.id}`)).json();
  expect(before.stats.units).toBe(462);
  await page.getByRole('button', { name: '下一步', exact: true }).click();
  await expect(page.getByLabel('路线播放进度')).toHaveValue('1');
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: info.outputPath('workbench-desktop.png'), fullPage: true });
  await page.getByRole('button', { name: '确认并扣减 58 件', exact: true }).click();
  await expect(page.getByText('已扣减 58 件', { exact: true })).toBeVisible();
  expect((await (await request.get(`/api/warehouses/${warehouse.id}`)).json()).stats.units).toBe(
    404,
  );
  await page.getByRole('link', { name: '作业记录', exact: true }).click();
  await page.getByRole('button', { name: '查看明细', exact: true }).click();
  await expect(page.getByRole('dialog')).toContainText('58 件');
  const downloadEvent = page.waitForEvent('download');
  await page.getByRole('button', { name: '导出完整历史快照', exact: true }).click();
  expect((await downloadEvent).suggestedFilename()).toMatch(/^pick-.*\.json$/);
  await page.getByRole('button', { name: '关闭弹窗', exact: true }).click();
  await page.reload();
  await expect(page.getByRole('button', { name: '查看明细', exact: true })).toBeVisible();
  await page.getByRole('link', { name: '库存台账', exact: true }).click();
  await page.getByLabel('搜索库存').fill('SKU-A100');
  await expect(page.locator('tbody tr').first()).toContainText('SKU-A100');
  const csvEvent = page.waitForEvent('download');
  await page.getByRole('button', { name: '导出 CSV', exact: true }).click();
  expect((await csvEvent).suggestedFilename()).toBe('warehouse-inventory.csv');
});

test('model a location, add inventory, create an aisle, then delete it', async ({
  page,
  request,
}) => {
  await page.getByRole('link', { name: '仓库建模', exact: true }).click();
  await page.locator('[data-cell="1,1"]').click();
  await page.getByRole('button', { name: '添加', exact: true }).click();
  await page.getByLabel('库存 SKU 1').fill('NEW-SKU');
  await page.getByLabel('库存数量 1').fill('25');
  await page.getByRole('button', { name: '保存库位', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'F-01-01', exact: true })).toBeVisible();
  const saved = await (await request.get(`/api/warehouses/${warehouse.id}`)).json();
  expect(saved.sku_totals['NEW-SKU']).toBe(25);
  await page.getByRole('button', { name: '批量建巷道', exact: true }).click();
  await page.getByLabel('所在列 X').fill('6');
  await page.getByLabel('起始行 Y').fill('2');
  await page.getByLabel('结束行 Y').fill('8');
  await page.getByRole('button', { name: '创建整条巷道', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.locator('[data-cell="6,4"]').click();
  await page
    .getByRole('combobox', { name: '通行方向', exact: true })
    .selectOption('SOUTH_TO_NORTH');
  await page.getByRole('button', { name: '保存库位', exact: true }).click();
  await expect(page.getByText('库位已保存', { exact: true })).toBeVisible();
  const updated = await (await request.get(`/api/warehouses/${warehouse.id}`)).json();
  const aisle = updated.locations.filter((loc: { x: number }) => loc.x === 6);
  expect(aisle).toHaveLength(7);
  expect(
    aisle.every((loc: { direction: string }) => loc.direction === 'SOUTH_TO_NORTH'),
  ).toBeTruthy();
  await page.getByRole('button', { name: '删除整条巷道', exact: true }).click();
  await page.getByRole('button', { name: '确认删除', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(
    (await (await request.get(`/api/warehouses/${warehouse.id}`)).json()).locations.filter(
      (loc: { x: number }) => loc.x === 6,
    ),
  ).toHaveLength(0);
});

test('3D loads and renders without browser errors', async ({ page }, info) => {
  await page.getByRole('button', { name: '3D 空间', exact: true }).click();
  await expect(page.locator('.scene canvas')).toBeVisible();
  await expect(page.locator('.scene-hint')).toBeVisible();
  await page.locator('.scene').screenshot({ path: info.outputPath('warehouse-3d.png') });
  await page.getByRole('button', { name: '2D 网格', exact: true }).click();
  await expect(page.getByRole('button', { name: '起终点 (0,0)', exact: true })).toBeVisible();
});

test('375px responsive layout and reduced motion retain complete workflow', async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.reload();
  await page.getByRole('button', { name: '生成拣料方案', exact: true }).click();
  await expect(page.getByRole('button', { name: '确认并扣减 58 件', exact: true })).toBeVisible();
  const size = await page.evaluate(() => ({
    scroll: document.documentElement.scrollWidth,
    width: innerWidth,
  }));
  expect(size.scroll).toBeLessThanOrEqual(size.width + 1);
  await expect(page.getByRole('button', { name: '播放路线', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: '下一步', exact: true }).click();
  await expect(page.getByLabel('路线播放进度')).toHaveValue('1');
  await page.screenshot({ path: info.outputPath('workbench-mobile.png'), fullPage: true });
  await page.setViewportSize({ width: 812, height: 375 });
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
  ).toBeTruthy();
});

test('accessible controls, keyboard map and AA color contrast', async ({ page }, info) => {
  const start = page.getByRole('button', { name: '起终点 (0,0)', exact: true });
  await start.focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('[data-cell="1,0"]')).toBeFocused();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog', { name: '库位详情' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-cell="1,0"]')).toBeFocused();
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
    .analyze();
  await info.attach('accessibility', {
    body: JSON.stringify(results.violations, null, 2),
    contentType: 'application/json',
  });
  expect(
    results.violations.map((issue) => ({
      id: issue.id,
      impact: issue.impact,
      nodes: issue.nodes.map((node) => ({ target: node.target, summary: node.failureSummary })),
    })),
  ).toEqual([]);

  await page.getByRole('button', { name: '生成拣料方案', exact: true }).click();
  await expect(page.getByRole('button', { name: '确认并扣减 58 件', exact: true })).toBeEnabled();
  const withPlan = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
    .analyze();
  expect(
    withPlan.violations.map((issue) => ({
      id: issue.id,
      nodes: issue.nodes.map((node) => node.target),
    })),
  ).toEqual([]);
  await page.getByRole('link', { name: '库存台账', exact: true }).click();
  const inventory = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
    .analyze();
  expect(
    inventory.violations.map((issue) => ({
      id: issue.id,
      nodes: issue.nodes.map((node) => node.target),
    })),
  ).toEqual([]);

  for (const [label, hash] of [
    ['仓库建模', '#modeling'],
    ['库存台账', '#inventory'],
    ['作业记录', '#history'],
  ]) {
    await page.getByRole('link', { name: label, exact: true }).click();
    await page.getByRole('link', { name: '跳到主要内容', exact: true }).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('main')).toBeFocused();
    await expect(page).toHaveURL(new RegExp(`${hash}$`));
    await expect(page.getByRole('heading', { level: 1 })).toContainText(label);
  }
});

test('location details lead directly to editing and preserve the order draft', async ({
  page,
  request,
}) => {
  await expect(page.locator('.allocation-card')).toHaveCount(0);
  await expect(page.getByLabel('路线播放进度')).toHaveCount(0);
  await page.getByRole('button', { name: '添加物料', exact: true }).click();
  await expect(page.getByLabel('订单 SKU 4', { exact: true })).toBeFocused();
  await page.getByRole('button', { name: '移除订单行 4', exact: true }).click();
  await page.getByLabel('订单数量 1', { exact: true }).fill('42');
  await page.locator('[data-cell="2,3"]').click();
  const details = page.getByRole('dialog', { name: '库位详情' });
  await expect(details).toContainText('F-02-03');
  await details.getByRole('button', { name: '编辑库位', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page).toHaveURL(/#modeling$/);
  await page.getByLabel('库存数量 1', { exact: true }).fill('21');
  await page.getByRole('button', { name: '保存库位', exact: true }).click();
  await expect(page.getByText('库位已保存', { exact: true })).toBeVisible();
  const current = await (await request.get(`/api/warehouses/${warehouse.id}`)).json();
  const location = current.locations.find(
    (loc: { x: number; y: number }) => loc.x === 2 && loc.y === 3,
  );
  expect(Object.values(location.inventory)[0]).toBe(21);
  await page.getByRole('link', { name: '拣料工作台', exact: true }).click();
  await expect(page.getByLabel('订单数量 1', { exact: true })).toHaveValue('42');
});

test('mobile order and route shortcuts plus inline location editing', async ({
  page,
  request,
}, info) => {
  await page.setViewportSize({ width: 375, height: 812 });
  const order = page.getByRole('complementary', { name: '拣料订单' });
  const map = page.getByRole('region', { name: '仓库地图', exact: true });
  expect((await order.boundingBox())!.y).toBeLessThan((await map.boundingBox())!.y);
  await page.getByRole('button', { name: '生成拣料方案', exact: true }).click();
  await expect(page.getByRole('button', { name: '确认并扣减 58 件', exact: true })).toBeEnabled();
  await expect(map).toBeInViewport();
  await page.getByRole('button', { name: '返回订单', exact: true }).click();
  await expect(order).toBeInViewport();
  await expect(page.getByRole('button', { name: '确认并扣减 58 件', exact: true })).toBeFocused();
  await expect(
    page.getByRole('button', { name: '确认并扣减 58 件', exact: true }),
  ).toBeInViewport();
  await expect(page.getByRole('button', { name: '生成拣料方案', exact: true })).toHaveCount(0);
  await page.getByLabel('订单数量 1', { exact: true }).fill('43');
  await expect(page.getByRole('button', { name: '生成拣料方案', exact: true })).toBeEnabled();
  await expect(page.getByLabel('方案概览')).toHaveCount(0);
  await page.getByRole('link', { name: '仓库建模', exact: true }).click();
  await page.locator('[data-cell="2,3"]').click();
  const editor = page.getByRole('dialog', { name: '编辑库位' });
  await expect(editor).toBeVisible();
  await page.getByLabel('库存数量 1', { exact: true }).fill('19');
  await editor.getByRole('button', { name: '保存库位', exact: true }).click();
  await expect(editor).toHaveCount(0);
  const current = await (await request.get(`/api/warehouses/${warehouse.id}`)).json();
  const location = current.locations.find(
    (loc: { x: number; y: number }) => loc.x === 2 && loc.y === 3,
  );
  expect(Object.values(location.inventory)[0]).toBe(19);
  await page.getByRole('link', { name: '库存台账', exact: true }).click();
  await page.getByRole('button', { name: '编辑库位', exact: true }).first().click();
  await expect(page.getByRole('dialog', { name: '编辑库位' })).toBeVisible();
  await page.screenshot({ path: info.outputPath('mobile-location-editor.png') });
  const accessibility = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa'])
    .analyze();
  expect(
    accessibility.violations.map((issue) => ({
      id: issue.id,
      nodes: issue.nodes.map((node) => node.target),
    })),
  ).toEqual([]);
  await page.getByRole('button', { name: '删除库位', exact: true }).click();
  const confirmation = page.getByRole('dialog', { name: '删除库位', exact: true });
  await expect(confirmation).toBeVisible();
  await confirmation.getByRole('button', { name: '取消', exact: true }).click();
  await expect(page.getByRole('button', { name: '删除库位', exact: true })).toBeFocused();
  await page.getByRole('button', { name: '删除库位', exact: true }).click();
  await page.getByRole('button', { name: '确认删除', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  const removed = await (await request.get(`/api/warehouses/${warehouse.id}`)).json();
  expect(
    removed.locations.some((loc: { x: number; y: number }) => loc.x === 2 && loc.y === 3),
  ).toBe(false);
});

test('mobile location validation keeps the editor and draft available', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.getByRole('link', { name: '仓库建模', exact: true }).click();
  await page.locator('[data-cell="1,1"]').click();
  const editor = page.getByRole('dialog', { name: '编辑库位' });
  await editor.getByRole('combobox', { name: '存储类型', exact: true }).selectOption('RACK');
  await editor.getByLabel('巷道编号', { exact: true }).fill('A01');
  expectedValidationErrors = 1;
  const rejected = page.waitForResponse(
    (response) =>
      response.url().endsWith(`/warehouses/${warehouse.id}/layout`) &&
      response.request().method() === 'PUT',
  );
  await editor.getByRole('button', { name: '保存库位', exact: true }).click();
  expect((await rejected).status()).toBe(422);
  await expect(editor.getByRole('alert')).toBeVisible();
  await expect(editor.getByLabel('巷道编号', { exact: true })).toHaveValue('A01');
  await editor.getByRole('combobox', { name: '存储类型', exact: true }).selectOption('FLOOR');
  await editor
    .getByRole('combobox', { name: '通行方向', exact: true })
    .selectOption('BIDIRECTIONAL');
  await editor.getByRole('button', { name: '保存库位', exact: true }).click();
  await expect(editor).toHaveCount(0);
  await expect(page.getByText('库位已保存', { exact: true })).toBeVisible();
});
