import { DecimalPipe, isPlatformBrowser } from '@angular/common';
import {
  AfterViewInit,
  Component,
  ElementRef,
  OnDestroy,
  PLATFORM_ID,
  ViewChild,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import type { Chart, ChartConfiguration, ChartType, Plugin } from 'chart.js';

import { DashboardSummaryApiService } from '../dashboard/dashboard-summary-api.service';
import { ItemsService } from '../items/items.service';
import { StockBalance } from '../stock-balances/stock-balance.model';
import { StockBalancesService } from '../stock-balances/stock-balances.service';
import { StockIssuesService } from '../stock-issues/stock-issues.service';
import { StockReceiptsService } from '../stock-receipts/stock-receipts.service';
import { WarehousesService } from '../warehouses/warehouses.service';

type ChartKey =
  | 'availableStock'
  | 'warehouseDistribution'
  | 'receiptsIssues'
  | 'lowStock'
  | 'shortageHistogram'
  | 'monthlyMovement'
  | 'warehouseStack';

type CardTone = 'green' | 'blue' | 'orange' | 'red' | 'purple';

type LowStockStatus = 'Critical' | 'Low' | 'At Minimum' | 'In Stock' | 'Unavailable';

interface TooltipContext {
  tooltip: {
    opacity: number;
    caretX: number;
    caretY: number;
    dataPoints: Array<{ dataIndex: number }>;
  };
}

interface TooltipRow {
  label: string;
  value: string;
  color?: string;
}

interface SummaryCard {
  label: string;
  value: number | null;
  detail: string;
  icon: 'items' | 'stock' | 'warehouse' | 'alert';
  tone: CardTone;
}

interface InsightCard {
  label: string;
  value: string;
  detail: string;
  tone: CardTone;
}

interface AvailableStockRow {
  itemId: number;
  itemName: string;
  itemCode: string;
  unit: string;
  available: number;
  warehouseCount: number;
}

interface WarehouseDistributionRow {
  warehouseId: number;
  warehouseName: string;
  available: number;
  itemCount: number;
  percentage: number;
}

interface WarehouseStackRow {
  warehouseId: number;
  warehouseName: string;
  total: number;
  itemIds: Set<number>;
  categoryTotals: Map<string, number>;
}

interface LowStockRow {
  itemId: number;
  itemCode: string;
  itemName: string;
  warehouseId: number;
  warehouseName: string;
  unit: string;
  available: number | null;
  minimum: number | null;
  shortage: number | null;
  status: LowStockStatus;
  dataUnavailable: boolean;
}

interface ItemStockRow {
  itemId: number;
  itemCode: string;
  itemName: string;
  unit: string;
  available: number | null;
  minimum: number | null;
  shortage: number | null;
  status: LowStockStatus;
  dataUnavailable: boolean;
}

type AvailableItemStockRow = ItemStockRow & {
  available: number;
  minimum: number;
  shortage: number;
};

interface MonthlyPeriod {
  key: string;
  label: string;
  fullLabel: string;
  receipts: number;
  issues: number;
  net: number;
}

interface ShortageBin {
  from: number;
  to: number;
  label: string;
  frequency: number;
}

interface ChartData {
  availableStockRows: AvailableStockRow[];
  warehouseDistributionRows: WarehouseDistributionRow[];
  lowStockRows: LowStockRow[];
  itemStockRows: ItemStockRow[];
  monthlyPeriods: MonthlyPeriod[];
  warehouseStackRows: WarehouseStackRow[];
  warehouseStackCategories: string[];
}

const CHART_COLORS = ['#2e9e6b', '#2f6fed', '#f39c12', '#dc3545', '#8058c9', '#14919b', '#d97706'];

@Component({
  selector: 'app-visualizations',
  imports: [DecimalPipe],
  templateUrl: './visualizations.html',
  styleUrl: './visualizations.css',
})
export class Visualizations implements AfterViewInit, OnDestroy {
  @ViewChild('availableStockCanvas')
  private availableStockCanvas?: ElementRef<HTMLCanvasElement>;
  @ViewChild('warehouseDistributionCanvas')
  private warehouseDistributionCanvas?: ElementRef<HTMLCanvasElement>;
  @ViewChild('receiptsIssuesCanvas')
  private receiptsIssuesCanvas?: ElementRef<HTMLCanvasElement>;
  @ViewChild('lowStockCanvas')
  private lowStockCanvas?: ElementRef<HTMLCanvasElement>;
  @ViewChild('lowStockWrap')
  private lowStockWrap?: ElementRef<HTMLDivElement>;
  @ViewChild('lowStockTooltip')
  private lowStockTooltip?: ElementRef<HTMLDivElement>;
  @ViewChild('shortageHistogramCanvas')
  private shortageHistogramCanvas?: ElementRef<HTMLCanvasElement>;
  @ViewChild('monthlyMovementCanvas')
  private monthlyMovementCanvas?: ElementRef<HTMLCanvasElement>;
  @ViewChild('warehouseStackCanvas')
  private warehouseStackCanvas?: ElementRef<HTMLCanvasElement>;
  @ViewChild('warehouseStackWrap')
  private warehouseStackWrap?: ElementRef<HTMLDivElement>;
  @ViewChild('warehouseStackTooltip')
  private warehouseStackTooltip?: ElementRef<HTMLDivElement>;

  private readonly platformId = inject(PLATFORM_ID);
  private readonly itemsService = inject(ItemsService);
  private readonly warehousesService = inject(WarehousesService);
  private readonly balancesService = inject(StockBalancesService);
  private readonly receiptsService = inject(StockReceiptsService);
  private readonly issuesService = inject(StockIssuesService);
  private readonly summaryService = inject(DashboardSummaryApiService);

  private readonly items = toSignal(this.itemsService.items$, { initialValue: [] });
  private readonly warehouses = toSignal(this.warehousesService.warehouses$, { initialValue: [] });
  private readonly balances = toSignal(this.balancesService.balances$, { initialValue: [] });
  private readonly receipts = toSignal(this.receiptsService.receipts$, { initialValue: [] });
  private readonly issues = toSignal(this.issuesService.issues$, { initialValue: [] });
  private readonly summary = toSignal(this.summaryService.summary$, { initialValue: null });

  private readonly itemsLoading = toSignal(this.itemsService.loading$, { initialValue: false });
  private readonly warehousesLoading = toSignal(this.warehousesService.loading$, {
    initialValue: false,
  });
  private readonly balancesLoading = toSignal(this.balancesService.loading$, {
    initialValue: false,
  });
  private readonly receiptsLoading = toSignal(this.receiptsService.loading$, {
    initialValue: false,
  });
  private readonly issuesLoading = toSignal(this.issuesService.loading$, {
    initialValue: false,
  });
  private readonly summaryLoading = toSignal(this.summaryService.loading$, {
    initialValue: false,
  });

  private readonly itemsLoadError = toSignal(this.itemsService.loadError$, { initialValue: null });
  private readonly warehousesLoadError = toSignal(this.warehousesService.loadError$, {
    initialValue: null,
  });
  private readonly balancesLoadError = toSignal(this.balancesService.loadError$, {
    initialValue: null,
  });
  private readonly receiptsLoadError = toSignal(this.receiptsService.loadError$, {
    initialValue: null,
  });
  private readonly issuesLoadError = toSignal(this.issuesService.loadError$, {
    initialValue: null,
  });
  private readonly summaryLoadError = toSignal(this.summaryService.loadError$, {
    initialValue: null,
  });

  private readonly itemMap = computed(() => new Map(this.items().map((item) => [item.id, item])));
  private readonly warehouseMap = computed(
    () => new Map(this.warehouses().map((warehouse) => [warehouse.id, warehouse])),
  );

  protected readonly loading = computed(
    () =>
      this.itemsLoading() ||
      this.warehousesLoading() ||
      this.balancesLoading() ||
      this.receiptsLoading() ||
      this.issuesLoading() ||
      this.summaryLoading(),
  );

  protected readonly loadError = computed(
    () =>
      this.itemsLoadError() !== null ||
      this.warehousesLoadError() !== null ||
      this.balancesLoadError() !== null ||
      this.receiptsLoadError() !== null ||
      this.issuesLoadError() !== null ||
      this.summaryLoadError() !== null,
  );

  protected readonly chartData = computed<ChartData>(() => this.buildChartData());

  protected readonly cards = computed<SummaryCard[]>(() => {
    const summary = this.summaryLoadError() ? null : this.summary();
    return [
      {
        label: 'Total Items',
        value: summary?.totalItems ?? (this.itemsLoadError() ? null : this.items().length),
        detail: 'Catalog items',
        icon: 'items',
        tone: 'green',
      },
      {
        label: 'Available Stock',
        value:
          summary?.totalStockQuantity ??
          (this.balancesLoadError()
            ? null
            : this.balances().reduce((total, balance) => total + balance.availableQuantity, 0)),
        detail: 'Units on hand',
        icon: 'stock',
        tone: 'blue',
      },
      {
        label: 'Warehouses',
        value:
          summary?.totalWarehouses ??
          (this.warehousesLoadError() ? null : this.warehouses().length),
        detail: 'Active locations',
        icon: 'warehouse',
        tone: 'orange',
      },
      {
        label: 'Low Stock Items',
        value:
          summary?.lowStockItems ??
          (this.balancesLoadError() ? null : this.chartData().lowStockRows.length),
        detail: 'Need restocking',
        icon: 'alert',
        tone: 'red',
      },
    ];
  });

  protected readonly monthlyTotals = computed(() => {
    const periods = this.chartData().monthlyPeriods;
    const receipts = periods.reduce((total, period) => total + period.receipts, 0);
    const issues = periods.reduce((total, period) => total + period.issues, 0);
    return { receipts, issues, net: receipts - issues, positiveMonths: periods.filter((period) => period.net > 0).length };
  });

  protected readonly lowStockSummary = computed(() => {
    const rows = this.chartData().lowStockRows.filter((row) => !row.dataUnavailable);
    return {
      count: rows.length,
      shortage: rows.reduce((total, row) => total + (row.shortage ?? 0), 0),
      outOfStock: rows.filter((row) => row.available !== null && row.available <= 0).length,
    };
  });

  protected readonly unavailableLowStockCount = computed(
    () => this.chartData().lowStockRows.filter((row) => row.dataUnavailable).length,
  );

  protected readonly lowStockBalanceCount = computed(() => {
    return this.chartData().itemStockRows.filter(
      (row) =>
        !row.dataUnavailable &&
        row.available !== null &&
        row.minimum !== null &&
        row.available <= row.minimum,
    ).length;
  });

  protected readonly lowStockShortageRows = computed(() =>
    this.chartData().lowStockRows.filter(
      (row) => !row.dataUnavailable && row.shortage !== null && row.shortage > 0,
    ),
  );

  protected readonly criticalLowStockRows = computed(() =>
    this.selectCriticalLowStockRows(this.chartData().itemStockRows),
  );

  protected readonly criticalLowStockShortage = computed(() =>
    this.criticalLowStockRows().reduce((total, row) => total + (row.shortage ?? 0), 0),
  );

  protected readonly shortageHistogram = computed(() =>
    this.buildShortageHistogram(this.lowStockShortageRows()),
  );

  protected readonly insights = computed<InsightCard[]>(() => {
    const data = this.chartData();
    const totals = this.monthlyTotals();
    const topWarehouse = data.warehouseDistributionRows[0];
    const topItem = data.availableStockRows[0];
    return [
      {
        label: '12-month net movement',
        value: this.signedNumber(totals.net),
        detail: `${this.formatNumber(totals.receipts)} in / ${this.formatNumber(totals.issues)} out`,
        tone: totals.net >= 0 ? 'green' : 'red',
      },
      {
        label: 'Restock gap',
        value: this.formatNumber(this.lowStockSummary().shortage),
        detail: `${this.lowStockSummary().count} items at or below minimum`,
        tone: 'orange',
      },
      {
        label: 'Largest stock location',
        value: topWarehouse?.warehouseName ?? 'No data',
        detail: topWarehouse
          ? `${this.formatNumber(topWarehouse.available)} units · ${topWarehouse.itemCount} items`
          : 'Add warehouse balances to compare',
        tone: 'blue',
      },
      {
        label: 'Highest stock item',
        value: topItem?.itemName ?? 'No data',
        detail: topItem ? `${this.formatNumber(topItem.available)} units on hand` : 'No balances recorded',
        tone: 'purple',
      },
    ];
  });

  protected readonly hasAvailableStock = computed(() => this.chartData().availableStockRows.length > 0);
  protected readonly hasWarehouseStock = computed(
    () => this.chartData().warehouseDistributionRows.length > 0,
  );
  protected readonly hasLowStock = computed(() => this.chartData().lowStockRows.length > 0);
  protected readonly hasCriticalLowStock = computed(() => this.criticalLowStockRows().length > 0);
  protected readonly hasShortageHistogram = computed(() => this.shortageHistogram().length > 0);
  protected readonly hasMonthlyMovement = computed(
    () =>
      this.chartData().monthlyPeriods.some((period) => period.receipts > 0 || period.issues > 0),
  );
  protected readonly hasWarehouseStack = computed(() => this.chartData().warehouseStackRows.length > 0);

  protected readonly lowStockChartHeight = computed(() =>
    Math.max(190, 75 + this.criticalLowStockRows().length * 32),
  );

  private readonly chartsReady = signal(false);
  private readonly charts = new Map<ChartKey, { destroy(): void }>();
  private readonly numberFormatter = new Intl.NumberFormat();
  private chartConstructor?: typeof Chart;
  private chartModulePromise?: Promise<typeof Chart>;
  private chartSyncVersion = 0;
  private destroyed = false;

  constructor() {
    effect(() => {
      const data = this.chartData();
      if (!this.chartsReady() || !isPlatformBrowser(this.platformId)) {
        return;
      }
      void this.syncCharts(data);
    });
  }

  ngOnInit(): void {
    if (!isPlatformBrowser(this.platformId)) {
      return;
    }

    if (!this.itemsLoading()) this.itemsService.reloadItems();
    if (!this.warehousesLoading()) this.warehousesService.reloadWarehouses();
    if (!this.receiptsLoading()) this.receiptsService.reloadReceipts();
    if (!this.issuesLoading()) this.issuesService.reloadIssues();
    if (!this.summaryLoading()) this.summaryService.reloadSummary();
    this.balancesService.reloadBalances();
  }

  ngAfterViewInit(): void {
    if (isPlatformBrowser(this.platformId)) {
      this.chartsReady.set(true);
    }
  }

  ngOnDestroy(): void {
    this.destroyed = true;
    this.destroyCharts();
  }

  protected refreshData(): void {
    this.itemsService.reloadItems();
    this.warehousesService.reloadWarehouses();
    this.receiptsService.reloadReceipts();
    this.issuesService.reloadIssues();
    this.summaryService.reloadSummary();
    this.balancesService.reloadBalances();
  }

  protected formatNumber(value: number): string {
    return this.numberFormatter.format(Math.round(value));
  }

  protected signedNumber(value: number): string {
    return `${value > 0 ? '+' : value < 0 ? '-' : ''}${this.formatNumber(Math.abs(value))}`;
  }

  private buildChartData(): ChartData {
    const monthlyPeriods = this.buildMonthlyPeriods();
    const availableStockRows = this.buildAvailableStockRows();
    const lowStockRows = this.buildLowStockRows();
    const itemStockRows = this.buildItemStockRows();
    const warehouseAggregates = this.buildWarehouseAggregates();
    const warehouseTotal = warehouseAggregates.reduce((total, row) => total + row.total, 0);

    return {
      availableStockRows,
      warehouseDistributionRows: warehouseAggregates.map((row) => ({
        warehouseId: row.warehouseId,
        warehouseName: row.warehouseName,
        available: row.total,
        itemCount: row.itemIds.size,
        percentage: warehouseTotal > 0 ? Math.round((row.total / warehouseTotal) * 100) : 0,
      })),
      lowStockRows,
      itemStockRows,
      monthlyPeriods,
      warehouseStackRows: warehouseAggregates,
      warehouseStackCategories: this.buildCategoryNames(warehouseAggregates),
    };
  }

  private buildAvailableStockRows(): AvailableStockRow[] {
    const aggregates = new Map<
      number,
      { row: AvailableStockRow; warehouses: Set<number> }
    >();
    for (const balance of this.balances()) {
      const item = this.itemMap().get(balance.itemId);
      const current = aggregates.get(balance.itemId);
      if (current) {
        current.row.available += balance.availableQuantity;
        current.warehouses.add(balance.warehouseId);
        continue;
      }
      aggregates.set(balance.itemId, {
        row: {
          itemId: balance.itemId,
          itemName: balance.itemName || item?.name || `Item #${balance.itemId}`,
          itemCode: balance.itemCode || item?.sku || '—',
          unit: item?.unit ?? '',
          available: balance.availableQuantity,
          warehouseCount: 1,
        },
        warehouses: new Set([balance.warehouseId]),
      });
    }
    return [...aggregates.values()]
      .map((entry) => ({ ...entry.row, warehouseCount: entry.warehouses.size }))
      .sort((left, right) => right.available - left.available);
  }

  private buildWarehouseAggregates(): WarehouseStackRow[] {
    const aggregates = new Map<number, WarehouseStackRow>();
    for (const warehouse of this.warehouses()) {
      aggregates.set(warehouse.id, {
        warehouseId: warehouse.id,
        warehouseName: warehouse.name,
        total: 0,
        itemIds: new Set<number>(),
        categoryTotals: new Map<string, number>(),
      });
    }
    for (const balance of this.balances()) {
      const warehouse = aggregates.get(balance.warehouseId) ?? {
        warehouseId: balance.warehouseId,
        warehouseName:
          balance.warehouseName || this.warehouseMap().get(balance.warehouseId)?.name || `Warehouse #${balance.warehouseId}`,
        total: 0,
        itemIds: new Set<number>(),
        categoryTotals: new Map<string, number>(),
      };
      const category = this.itemMap().get(balance.itemId)?.category?.trim() || 'Uncategorised';
      warehouse.total += balance.availableQuantity;
      warehouse.itemIds.add(balance.itemId);
      warehouse.categoryTotals.set(
        category,
        (warehouse.categoryTotals.get(category) ?? 0) + balance.availableQuantity,
      );
      aggregates.set(balance.warehouseId, warehouse);
    }
    return [...aggregates.values()]
      .filter((row) => row.total > 0)
      .sort((left, right) => right.total - left.total);
  }

  private buildCategoryNames(rows: WarehouseStackRow[]): string[] {
    const categories = new Set<string>();
    for (const row of rows) {
      for (const category of row.categoryTotals.keys()) {
        categories.add(category);
      }
    }
    return [...categories].sort((left, right) => left.localeCompare(right));
  }

  private buildLowStockRows(): LowStockRow[] {
    const rows: LowStockRow[] = [];
    for (const balance of this.balances()) {
      const item = this.itemMap().get(balance.itemId);
      const available = this.readQuantity(balance.availableQuantity);
      const minimum = this.readQuantity(balance.reorderLevel) ?? this.readQuantity(item?.minStock);
      const rowBase = {
        itemId: balance.itemId,
        itemCode: balance.itemCode || item?.sku || '—',
        itemName: balance.itemName || item?.name || `Item #${balance.itemId}`,
        warehouseId: balance.warehouseId,
        warehouseName:
          balance.warehouseName ||
          this.warehouseMap().get(balance.warehouseId)?.name ||
          `Warehouse #${balance.warehouseId}`,
        unit: item?.unit ?? '',
      };

      if (available === null || minimum === null) {
        rows.push({
          ...rowBase,
          available,
          minimum,
          shortage: null,
          status: 'Unavailable',
          dataUnavailable: true,
        });
        continue;
      }
      if (available > minimum) {
        continue;
      }
      const shortage = minimum - available;
      rows.push({
        ...rowBase,
        available,
        minimum,
        shortage,
        status: this.statusFor(shortage),
        dataUnavailable: false,
      });
    }
    return rows.sort(
      (left, right) =>
        (right.shortage ?? 0) - (left.shortage ?? 0) ||
        left.itemName.localeCompare(right.itemName) ||
        left.warehouseName.localeCompare(right.warehouseName),
    );
  }

  private buildItemStockRows(): ItemStockRow[] {
    const balancesByItem = new Map<number, StockBalance[]>();
    for (const balance of this.balances()) {
      const itemBalances = balancesByItem.get(balance.itemId) ?? [];
      itemBalances.push(balance);
      balancesByItem.set(balance.itemId, itemBalances);
    }

    return [...balancesByItem.entries()].map(([itemId, balances]): ItemStockRow => {
      const item = this.itemMap().get(itemId);
      const firstBalance = balances[0];
      const itemCode = firstBalance.itemCode || item?.sku || '—';
      const itemName = firstBalance.itemName || item?.name || `Item #${itemId}`;
      const minimum =
        balances
          .map((balance) => this.readQuantity(balance.reorderLevel))
          .find((quantity) => quantity !== null) ??
        this.readQuantity(item?.minStock);
      let totalAvailable = 0;
      let hasUnavailableQuantity = false;

      for (const balance of balances) {
        const quantity = this.readQuantity(balance.availableQuantity);
        if (quantity === null) {
          hasUnavailableQuantity = true;
        } else {
          totalAvailable += quantity;
        }
      }

      const available = hasUnavailableQuantity ? null : totalAvailable;
      if (available === null || minimum === null) {
        return {
          itemId,
          itemCode,
          itemName,
          unit: item?.unit ?? '',
          available,
          minimum,
          shortage: null,
          status: 'Unavailable',
          dataUnavailable: true,
        };
      }

      const shortage = Math.max(minimum - available, 0);
      return {
        itemId,
        itemCode,
        itemName,
        unit: item?.unit ?? '',
        available,
        minimum,
        shortage,
        status: this.itemStatusFor(available, minimum, shortage),
        dataUnavailable: false,
      };
    });
  }

  private readQuantity(value: unknown): number | null {
    if (value === null || value === undefined || value === '') {
      return null;
    }
    const quantity = typeof value === 'number' ? value : Number(value);
    return Number.isFinite(quantity) ? quantity : null;
  }

  private statusFor(shortage: number): LowStockStatus {
    if (shortage >= 10) return 'Critical';
    if (shortage > 0) return 'Low';
    return 'At Minimum';
  }

  private itemStatusFor(
    available: number,
    minimum: number,
    shortage: number,
  ): LowStockStatus {
    return available > minimum ? 'In Stock' : this.statusFor(shortage);
  }

  private selectCriticalLowStockRows(rows: ItemStockRow[]): AvailableItemStockRow[] {
    return [...rows]
      .filter(
        (row): row is AvailableItemStockRow =>
          !row.dataUnavailable &&
          row.available !== null &&
          row.minimum !== null &&
          row.shortage !== null,
      )
      .sort(
        (left, right) =>
          right.shortage - left.shortage ||
          left.itemName.localeCompare(right.itemName) ||
          left.itemId - right.itemId,
      )
      .slice(0, 5);
  }

  private buildShortageHistogram(rows: LowStockRow[]): ShortageBin[] {
    const shortages = rows
      .map((row) => row.shortage)
      .filter((shortage): shortage is number => shortage !== null && shortage > 0)
      .sort((left, right) => left - right);
    if (shortages.length === 0) {
      return [];
    }

    const maxShortage = shortages[shortages.length - 1];
    const binSize = Math.max(1, Math.ceil(maxShortage / 5));
    const binCount = Math.ceil(maxShortage / binSize);
    return Array.from({ length: binCount }, (_, index) => {
      const from = index * binSize + 1;
      const to = (index + 1) * binSize;
      return {
        from,
        to,
        label: from === to ? `${this.formatNumber(from)}` : `${this.formatNumber(from)}–${this.formatNumber(to)}`,
        frequency: shortages.filter((shortage) => shortage >= from && shortage <= to).length,
      };
    });
  }

  private buildMonthlyPeriods(): MonthlyPeriod[] {
    const today = new Date();
    const periods = Array.from({ length: 12 }, (_, index) => {
      const date = new Date(today.getFullYear(), today.getMonth() - (11 - index), 1);
      return {
        key: this.monthKey(date),
        label: date.toLocaleDateString(undefined, { month: 'short' }),
        fullLabel: date.toLocaleDateString(undefined, { month: 'long', year: 'numeric' }),
        receipts: 0,
        issues: 0,
        net: 0,
      };
    });
    const allowedKeys = new Set(periods.map((period) => period.key));
    const receipts = this.sumByMonth(
      this.receipts().map((receipt) => ({
        date: receipt.receiptDate,
        quantity: receipt.quantityReceived,
      })),
      allowedKeys,
    );
    const issues = this.sumByMonth(
      this.issues().map((issue) => ({ date: issue.issueDate, quantity: issue.quantityIssued })),
      allowedKeys,
    );
    return periods.map((period) => {
      const received = receipts.get(period.key) ?? 0;
      const issued = issues.get(period.key) ?? 0;
      return { ...period, receipts: received, issues: issued, net: received - issued };
    });
  }

  private sumByMonth(
    entries: Array<{ date: string; quantity: number }>,
    allowedKeys: Set<string>,
  ): Map<string, number> {
    const totals = new Map<string, number>();
    for (const entry of entries) {
      const date = this.parseDate(entry.date);
      if (!date) continue;
      const key = this.monthKey(date);
      if (!allowedKeys.has(key)) continue;
      totals.set(key, (totals.get(key) ?? 0) + entry.quantity);
    }
    return totals;
  }

  private parseDate(value: string): Date | null {
    const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
    if (match) {
      const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
      return Number.isNaN(date.getTime()) ? null : date;
    }
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
  }

  private monthKey(date: Date): string {
    const month = String(date.getMonth() + 1).padStart(2, '0');
    return `${date.getFullYear()}-${month}`;
  }

  private colorAt(index: number): string {
    return CHART_COLORS[index % CHART_COLORS.length];
  }

  private statusColor(row: LowStockRow): string {
    if (row.status === 'Critical') return '#b42318';
    if (row.status === 'Low') return '#dc3545';
    if (row.status === 'At Minimum') return '#f39c12';
    if (row.status === 'In Stock') return '#2e9e6b';
    return '#9aa7b8';
  }

  private itemStockBarColor(row: AvailableItemStockRow): string {
    if (row.available < row.minimum) return '#dc3545';
    if (row.available > row.minimum) return '#2e9e6b';
    return '#f39c12';
  }

  private quantityLabel(value: number | null): string {
    return value === null ? 'Unavailable' : `${this.formatNumber(value)} units`;
  }

  private unitSuffix(unit: string): string {
    return unit ? ` ${unit}` : '';
  }

  private baseOptions(legendPosition: 'top' | 'bottom' = 'top') {
    return {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: 'index' as const, intersect: false },
      plugins: {
        legend: {
          display: true,
          position: legendPosition,
          labels: {
            usePointStyle: true,
            pointStyle: 'circle' as const,
            boxWidth: 8,
            padding: 12,
            color: '#526074',
            font: { size: 11 },
          },
        },
        tooltip: {
          enabled: true,
          backgroundColor: '#18212f',
          padding: 10,
          displayColors: true,
        },
      },
    };
  }

  private quantityAxis() {
    return {
      beginAtZero: true,
      grid: { color: '#eef1f5' },
      ticks: {
        color: '#667085',
        callback: (value: string | number) => this.formatNumber(Number(value)),
      },
    };
  }

  private async loadChartConstructor(): Promise<typeof Chart> {
    if (this.chartConstructor) return this.chartConstructor;
    if (!this.chartModulePromise) {
      this.chartModulePromise = import('chart.js/auto').then((module) => module.default);
    }
    this.chartConstructor = await this.chartModulePromise;
    return this.chartConstructor;
  }

  private async syncCharts(data: ChartData): Promise<void> {
    const version = ++this.chartSyncVersion;
    const ChartCtor = await this.loadChartConstructor();
    if (this.destroyed || version !== this.chartSyncVersion) {
      return;
    }

    this.destroyCharts();
    const base = this.baseOptions();

    const lowStockValueLabels: Plugin<'bar'> = {
      id: 'lowStockValueLabels',
      afterDatasetsDraw: (chart) => {
        const context = chart.ctx;
        context.save();
        context.font = '600 10px Manrope, sans-serif';
        context.fillStyle = '#374151';
        context.textAlign = 'left';
        context.textBaseline = 'middle';
        chart.data.datasets.forEach((dataset, datasetIndex) => {
          const meta = chart.getDatasetMeta(datasetIndex);
          if (meta.hidden) return;
          meta.data.forEach((element, dataIndex) => {
            const bar = element as unknown as { x: number; y: number; base: number };
            const rawValue = dataset.data[dataIndex];
            const value = typeof rawValue === 'number' ? rawValue : Number(rawValue ?? 0);
            const label = this.quantityLabel(value);
            const labelWidth = context.measureText(label).width;
            const barEnd = Math.max(bar.x, bar.base);
            let x = barEnd + 6;
            if (x + labelWidth > chart.chartArea.right) {
              x = barEnd - labelWidth - 6;
            }
            x = Math.max(chart.chartArea.left + 2, x);
            context.fillText(label, x, bar.y);
          });
        });
        context.restore();
      },
    };

    const histogramFrequencyLabels: Plugin<'bar'> = {
      id: 'histogramFrequencyLabels',
      afterDatasetsDraw: (chart) => {
        const context = chart.ctx;
        context.save();
        context.font = '600 10px Manrope, sans-serif';
        context.fillStyle = '#374151';
        context.textAlign = 'center';
        context.textBaseline = 'bottom';
        chart.data.datasets.forEach((dataset, datasetIndex) => {
          const meta = chart.getDatasetMeta(datasetIndex);
          if (meta.hidden) return;
          meta.data.forEach((element, dataIndex) => {
            const value = Number(dataset.data[dataIndex] ?? 0);
            if (value <= 0) return;
            context.fillText(this.formatNumber(value), element.x, element.y - 7);
          });
        });
        context.restore();
      },
    };

    this.createChart(ChartCtor, 'receiptsIssues', this.receiptsIssuesCanvas, {
      type: 'bar',
      data: {
        labels: data.monthlyPeriods.map((period) => period.label),
        datasets: [
          {
            label: 'Stock Receipts',
            data: data.monthlyPeriods.map((period) => period.receipts),
            backgroundColor: CHART_COLORS[0],
            borderRadius: 5,
            maxBarThickness: 32,
          },
          {
            label: 'Stock Issues',
            data: data.monthlyPeriods.map((period) => period.issues),
            backgroundColor: CHART_COLORS[3],
            borderRadius: 5,
            maxBarThickness: 32,
          },
        ],
      },
      options: {
        ...base,
        scales: {
          x: { grid: { display: false }, ticks: { color: '#667085' } },
          y: this.quantityAxis(),
        },
        plugins: {
          ...base.plugins,
          tooltip: {
            ...base.plugins.tooltip,
            callbacks: {
              title: (items) => {
                const index = items[0]?.dataIndex ?? 0;
                return data.monthlyPeriods[index]?.fullLabel ?? items[0]?.label ?? '';
              },
              label: (context) =>
                `${context.dataset.label}: ${this.formatNumber(Number(context.parsed.y))} units`,
              afterBody: (items) => {
                const period = data.monthlyPeriods[items[0]?.dataIndex ?? 0];
                if (!period) return [];
                const difference = period.receipts - period.issues;
                return [
                  `Receipts: ${this.formatNumber(period.receipts)} units`,
                  `Issues: ${this.formatNumber(period.issues)} units`,
                  `Difference: ${this.signedNumber(difference)} units`,
                ];
              },
            },
          },
        },
      },
    });

    const lineBase = this.baseOptions();
    this.createChart(ChartCtor, 'monthlyMovement', this.monthlyMovementCanvas, {
      type: 'line',
      data: {
        labels: data.monthlyPeriods.map((period) => period.label),
        datasets: [
          {
            label: 'Stock Receipts',
            data: data.monthlyPeriods.map((period) => period.receipts),
            borderColor: CHART_COLORS[0],
            backgroundColor: CHART_COLORS[0],
            tension: 0.32,
            borderWidth: 2.5,
            pointRadius: 4,
            pointHoverRadius: 6,
          },
          {
            label: 'Stock Issues',
            data: data.monthlyPeriods.map((period) => period.issues),
            borderColor: CHART_COLORS[1],
            backgroundColor: CHART_COLORS[1],
            tension: 0.32,
            borderWidth: 2.5,
            pointRadius: 4,
            pointHoverRadius: 6,
          },
          {
            label: 'Net Movement',
            data: data.monthlyPeriods.map((period) => period.net),
            borderColor: CHART_COLORS[4],
            backgroundColor: CHART_COLORS[4],
            borderDash: [6, 4],
            tension: 0.32,
            borderWidth: 2.5,
            pointRadius: 4,
            pointHoverRadius: 6,
          },
        ],
      },
      options: {
        ...lineBase,
        scales: {
          x: { grid: { display: false }, ticks: { color: '#667085' } },
          y: {
            beginAtZero: false,
            grid: { color: '#eef1f5' },
            ticks: {
              color: '#667085',
              callback: (value) => this.formatNumber(Number(value)),
            },
          },
        },
        plugins: {
          ...lineBase.plugins,
          tooltip: {
            ...lineBase.plugins.tooltip,
            callbacks: {
              title: (items) => {
                const index = items[0]?.dataIndex ?? 0;
                return data.monthlyPeriods[index]?.fullLabel ?? items[0]?.label ?? '';
              },
              label: (context) =>
                `${context.dataset.label}: ${this.signedNumber(Number(context.parsed.y))} units`,
              afterBody: (items) => {
                const period = data.monthlyPeriods[items[0]?.dataIndex ?? 0];
                return period
                  ? [`Net movement: ${this.signedNumber(period.net)} units`]
                  : [];
              },
            },
          },
        },
      },
    });

    const criticalRows = this.selectCriticalLowStockRows(data.itemStockRows);
    this.createChart(ChartCtor, 'lowStock', this.lowStockCanvas, {
      type: 'bar',
      data: {
        labels: criticalRows.map((row) => row.itemName),
        datasets: [
          {
            label: 'Available Stock',
            data: criticalRows.map((row) => row.available),
            backgroundColor: criticalRows.map((row) => this.itemStockBarColor(row)),
            borderRadius: 5,
            maxBarThickness: 18,
          },
          {
            label: 'Minimum Stock',
            data: criticalRows.map((row) => row.minimum),
            backgroundColor: '#cbd7e6',
            borderRadius: 5,
            maxBarThickness: 18,
          },
        ],
      },
      options: {
        ...base,
        indexAxis: 'y',
        scales: {
          x: {
            ...this.quantityAxis(),
            grace: '12%',
            title: {
              display: true,
              text: 'Quantity',
              color: '#667085',
              font: { size: 10, weight: 'normal' },
            },
          },
          y: {
            grid: { display: false },
            ticks: {
              color: '#263449',
              font: { size: 11 },
              autoSkip: false,
              callback: (_value, index) => {
                const row = criticalRows[index];
                return row?.itemName ?? '';
              },
            },
            title: {
              display: true,
              text: 'Item',
              color: '#667085',
              font: { size: 10, weight: 'normal' },
            },
          },
        },
        plugins: {
          ...base.plugins,
          tooltip: {
            enabled: false,
            external: (context) => {
              const row = criticalRows[context.tooltip.dataPoints[0]?.dataIndex ?? 0];
              if (!row) return;
              const suffix = this.unitSuffix(row.unit);
                const availableColor = this.itemStockBarColor(row);
              this.renderTooltip(
                context,
                this.lowStockTooltip,
                this.lowStockWrap,
                  'Item stock detail',
                [
                  { label: 'Item name', value: row.itemName },
                  { label: 'Item code', value: row.itemCode },
                  {
                    label: 'Total available stock across all warehouses',
                    value: `${this.formatNumber(row.available)}${suffix}`,
                    color: availableColor,
                  },
                  {
                    label: 'Minimum stock',
                    value: `${this.formatNumber(row.minimum)}${suffix}`,
                    color: '#cbd7e6',
                  },
                  {
                    label: 'Shortage quantity',
                    value: `${this.formatNumber(row.shortage)}${suffix}`,
                    color: '#dc3545',
                  },
                  { label: 'Stock status', value: row.status, color: availableColor },
                ],
              );
            },
          },
        },
      },
      plugins: [lowStockValueLabels],
    });

    const histogramRows = this.buildShortageHistogram(data.lowStockRows);
    this.createChart(ChartCtor, 'shortageHistogram', this.shortageHistogramCanvas, {
      type: 'bar',
      data: {
        labels: histogramRows.map((bin) => bin.label),
        datasets: [
          {
            label: 'Number of items',
            data: histogramRows.map((bin) => bin.frequency),
            backgroundColor: '#2f6fed',
            borderRadius: 5,
            maxBarThickness: 52,
          },
        ],
      },
      options: {
        ...base,
        scales: {
          x: {
            grid: { display: false },
            ticks: { color: '#526074', maxRotation: 0, autoSkip: false },
            title: {
              display: true,
              text: 'Shortage quantity ranges (units)',
              color: '#667085',
              font: { size: 10, weight: 'normal' },
            },
          },
          y: {
            beginAtZero: true,
            grid: { color: '#eef1f5' },
            ticks: {
              color: '#667085',
              precision: 0,
              stepSize: 1,
              callback: (value) => this.formatNumber(Number(value)),
            },
            title: {
              display: true,
              text: 'Number of items',
              color: '#667085',
              font: { size: 10, weight: 'normal' },
            },
          },
        },
        plugins: {
          ...base.plugins,
          legend: { display: false },
          tooltip: {
            ...base.plugins.tooltip,
            callbacks: {
              title: (items) => {
                const bin = histogramRows[items[0]?.dataIndex ?? 0];
                return bin ? `Shortage ${bin.label} units` : '';
              },
              label: (context) => {
                const frequency = Number(context.parsed.y ?? 0);
                return `${frequency} ${frequency === 1 ? 'item' : 'items'}`;
              },
            },
          },
        },
      },
      plugins: [histogramFrequencyLabels],
    });

    this.createChart(ChartCtor, 'warehouseStack', this.warehouseStackCanvas, {
      type: 'bar',
      data: {
        labels: data.warehouseStackRows.map((row) => row.warehouseName),
        datasets: data.warehouseStackCategories.map((category, index) => ({
          label: category,
          data: data.warehouseStackRows.map((row) => row.categoryTotals.get(category) ?? 0),
          backgroundColor: this.colorAt(index),
          borderRadius: 4,
          borderSkipped: false as const,
          maxBarThickness: 70,
        })),
      },
      options: {
        ...base,
        scales: {
          x: {
            stacked: true,
            grid: { display: false },
            ticks: {
              color: '#526074',
              callback: (_value, index) => {
                const row = data.warehouseStackRows[index];
                return row
                  ? [row.warehouseName, `${this.formatNumber(row.total)} units`]
                  : '';
              },
            },
          },
          y: { stacked: true, ...this.quantityAxis() },
        },
        plugins: {
          ...base.plugins,
          tooltip: {
            enabled: false,
            external: (context) => {
              const row = data.warehouseStackRows[context.tooltip.dataPoints[0]?.dataIndex ?? 0];
              if (!row) return;
              const breakdown = data.warehouseStackCategories
                .map((category, index) => ({
                  label: category,
                  value: `${this.formatNumber(row.categoryTotals.get(category) ?? 0)} units`,
                  color: this.colorAt(index),
                }))
                .filter((entry, index) => (row.categoryTotals.get(data.warehouseStackCategories[index]) ?? 0) > 0);
              this.renderTooltip(context, this.warehouseStackTooltip, this.warehouseStackWrap, row.warehouseName, [
                { label: 'Total stock', value: `${this.formatNumber(row.total)} units` },
                ...breakdown,
              ]);
            },
          },
        },
      },
    });

    this.createChart(ChartCtor, 'availableStock', this.availableStockCanvas, {
      type: 'bar',
      data: {
        labels: data.availableStockRows.map((row) => row.itemName),
        datasets: [
          {
            label: 'Available stock',
            data: data.availableStockRows.map((row) => row.available),
            backgroundColor: data.availableStockRows.map((_, index) => this.colorAt(index)),
            borderRadius: 6,
            maxBarThickness: 48,
          },
        ],
      },
      options: {
        ...base,
        scales: {
          x: {
            grid: { display: false },
            ticks: { color: '#667085', maxRotation: 45, minRotation: 0 },
          },
          y: this.quantityAxis(),
        },
        plugins: {
          ...base.plugins,
          tooltip: {
            ...base.plugins.tooltip,
            callbacks: {
              title: (items) => data.availableStockRows[items[0]?.dataIndex ?? 0]?.itemName ?? items[0]?.label ?? '',
              label: (context) =>
                `Available: ${this.formatNumber(Number(context.parsed.y))}${this.unitSuffix(data.availableStockRows[context.dataIndex]?.unit ?? '')}`,
              afterBody: (items) => {
                const row = data.availableStockRows[items[0]?.dataIndex ?? 0];
                return row
                  ? [`Item code: ${row.itemCode}`, `Warehouses holding stock: ${row.warehouseCount}`]
                  : [];
              },
            },
          },
        },
      },
    });

    const doughnutBase = this.baseOptions('bottom');
    this.createChart(ChartCtor, 'warehouseDistribution', this.warehouseDistributionCanvas, {
      type: 'doughnut',
      data: {
        labels: data.warehouseDistributionRows.map((row) => row.warehouseName),
        datasets: [
          {
            label: 'Available stock',
            data: data.warehouseDistributionRows.map((row) => row.available),
            backgroundColor: data.warehouseDistributionRows.map((_, index) => this.colorAt(index)),
            borderColor: '#ffffff',
            borderWidth: 3,
            hoverOffset: 8,
          },
        ],
      },
      options: {
        ...doughnutBase,
        cutout: '64%',
        plugins: {
          ...doughnutBase.plugins,
          legend: {
            ...doughnutBase.plugins.legend,
            labels: {
              ...doughnutBase.plugins.legend.labels,
              generateLabels: (chart) => {
                const values = chart.data.datasets[0]?.data ?? [];
                return data.warehouseDistributionRows.map((row, index) => ({
                  text: `${row.warehouseName}: ${this.formatNumber(Number(values[index] ?? 0))} (${row.percentage}%)`,
                  fillStyle: this.colorAt(index),
                  strokeStyle: '#ffffff',
                  hidden: false,
                  index,
                }));
              },
            },
          },
          tooltip: {
            ...doughnutBase.plugins.tooltip,
            callbacks: {
              title: (items) =>
                data.warehouseDistributionRows[items[0]?.dataIndex ?? 0]?.warehouseName ?? items[0]?.label ?? '',
              label: (context) => {
                const row = data.warehouseDistributionRows[context.dataIndex];
                return row
                  ? ` ${this.formatNumber(row.available)} units (${row.percentage}% of stock)`
                  : '';
              },
              afterLabel: (context) => {
                const row = data.warehouseDistributionRows[context.dataIndex];
                return row ? `Items stored: ${row.itemCount}` : '';
              },
            },
          },
        },
      },
    });
  }

  private renderTooltip(
    context: TooltipContext,
    tooltipRef: ElementRef<HTMLDivElement> | undefined,
    wrapRef: ElementRef<HTMLDivElement> | undefined,
    title: string,
    rows: TooltipRow[],
  ): void {
    const tooltip = tooltipRef?.nativeElement;
    const wrap = wrapRef?.nativeElement;
    if (!tooltip || !wrap) return;

    const info = context.tooltip;
    if (!info.opacity || info.dataPoints.length === 0) {
      tooltip.style.display = 'none';
      return;
    }

    tooltip.replaceChildren();
    const heading = document.createElement('div');
    heading.className = 'rich-tooltip-title';
    heading.textContent = title;
    tooltip.appendChild(heading);

    for (const row of rows) {
      const line = document.createElement('div');
      line.className = 'rich-tooltip-row';
      const label = document.createElement('span');
      label.textContent = row.label;
      const value = document.createElement('strong');
      value.textContent = row.value;
      if (row.color) {
        const dot = document.createElement('i');
        dot.className = 'rich-tooltip-dot';
        dot.style.background = row.color;
        label.prepend(dot);
      }
      line.append(label, value);
      tooltip.appendChild(line);
    }

    tooltip.style.display = 'block';
    const left = this.clamp(info.caretX + 14, 8, wrap.clientWidth - tooltip.offsetWidth - 8);
    const preferredTop = info.caretY - tooltip.offsetHeight - 12;
    const belowTop = info.caretY + 14;
    const top =
      preferredTop >= 8 && preferredTop + tooltip.offsetHeight <= wrap.clientHeight - 8
        ? preferredTop
        : this.clamp(belowTop, 8, wrap.clientHeight - tooltip.offsetHeight - 8);
    tooltip.style.left = `${left}px`;
    tooltip.style.top = `${top}px`;
  }

  private clamp(value: number, minimum: number, maximum: number): number {
    return Math.max(minimum, Math.min(value, Math.max(minimum, maximum)));
  }

  private createChart<TType extends ChartType>(
    ChartCtor: typeof Chart,
    key: ChartKey,
    canvasRef: ElementRef<HTMLCanvasElement> | undefined,
    config: ChartConfiguration<TType>,
  ): void {
    if (!canvasRef) return;
    const chart = new ChartCtor(canvasRef.nativeElement, config);
    this.charts.set(key, chart);
  }

  private destroyCharts(): void {
    for (const chart of this.charts.values()) {
      chart.destroy();
    }
    this.charts.clear();
  }
}
