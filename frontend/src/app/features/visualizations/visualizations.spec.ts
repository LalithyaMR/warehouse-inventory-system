import { PLATFORM_ID } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { of } from 'rxjs';

import { ItemsService } from '../items/items.service';
import { StockBalancesService } from '../stock-balances/stock-balances.service';
import { StockIssuesService } from '../stock-issues/stock-issues.service';
import { StockReceiptsService } from '../stock-receipts/stock-receipts.service';
import { DashboardSummaryApiService } from '../dashboard/dashboard-summary-api.service';
import { WarehousesService } from '../warehouses/warehouses.service';
import { Visualizations } from './visualizations';

describe('Visualizations low stock analysis', () => {
  let fixture: ComponentFixture<Visualizations>;

  beforeEach(async () => {
    const balances = [
      {
        itemId: 1,
        itemCode: 'ITM-1',
        itemName: 'Cotton',
        warehouseId: 1,
        warehouseName: 'North',
        availableQuantity: 10,
        reorderLevel: 20,
        lowStock: true,
      },
      {
        itemId: 1,
        itemCode: 'ITM-1',
        itemName: 'Cotton',
        warehouseId: 2,
        warehouseName: 'South',
        availableQuantity: 5,
        reorderLevel: 20,
        lowStock: true,
      },
      {
        itemId: 2,
        itemCode: 'ITM-2',
        itemName: 'Mobile',
        warehouseId: 1,
        warehouseName: 'North',
        availableQuantity: 2,
        reorderLevel: 12,
        lowStock: true,
      },
      {
        itemId: 3,
        itemCode: 'ITM-3',
        itemName: 'Laptop',
        warehouseId: 1,
        warehouseName: 'North',
        availableQuantity: 1,
        reorderLevel: 10,
        lowStock: true,
      },
      {
        itemId: 4,
        itemCode: 'ITM-4',
        itemName: 'At minimum',
        warehouseId: 1,
        warehouseName: 'North',
        availableQuantity: 10,
        reorderLevel: 10,
        lowStock: true,
      },
      {
        itemId: 5,
        itemCode: 'ITM-5',
        itemName: 'Healthy stock',
        warehouseId: 1,
        warehouseName: 'North',
        availableQuantity: 30,
        reorderLevel: 20,
        lowStock: false,
      },
    ];
    const serviceMock = {
      loading$: of(false),
      loadError$: of(null),
    };

    await TestBed.configureTestingModule({
      imports: [Visualizations],
      providers: [
        { provide: PLATFORM_ID, useValue: 'server' },
        {
          provide: ItemsService,
          useValue: { ...serviceMock, items$: of([]) },
        },
        {
          provide: WarehousesService,
          useValue: { ...serviceMock, warehouses$: of([]) },
        },
        {
          provide: StockBalancesService,
          useValue: { ...serviceMock, balances$: of(balances) },
        },
        {
          provide: StockReceiptsService,
          useValue: { ...serviceMock, receipts$: of([]) },
        },
        {
          provide: StockIssuesService,
          useValue: { ...serviceMock, issues$: of([]) },
        },
        {
          provide: DashboardSummaryApiService,
          useValue: { ...serviceMock, summary$: of(null) },
        },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(Visualizations);
    fixture.detectChanges();
  });

  it('aggregates warehouse balances by item and ranks five unique item rows', () => {
    const table = fixture.nativeElement.querySelector('.low-stock-table') as HTMLTableElement;
    const headings = Array.from(table.querySelectorAll('thead th'), (cell) =>
      cell.textContent?.trim(),
    );
    const rows = Array.from(table.querySelectorAll('tbody tr')) as HTMLTableRowElement[];

    expect(headings).toEqual([
      'Item Name',
      'Item Code',
      'Total Available Stock',
      'Minimum Stock',
      'Shortage',
      'Status',
    ]);
    expect(rows).toHaveLength(5);
    expect(rows.map((row) => row.cells[0].textContent?.trim())).toEqual([
      'Mobile',
      'Laptop',
      'Cotton',
      'At minimum',
      'Healthy stock',
    ]);
    expect(rows.map((row) => row.cells[5].textContent?.trim())).toEqual([
      'Critical',
      'Low',
      'Low',
      'At Minimum',
      'In Stock',
    ]);
    expect(rows[2].cells[1].textContent).toContain('ITM-1');
    expect(rows[2].cells[2].textContent).toContain('15');
    expect(rows[2].cells[3].textContent).toContain('20');
    expect(rows[2].cells[4].textContent).toContain('5');
    expect(rows[2].cells.length).toBe(6);
    expect(fixture.nativeElement.querySelector('.low-stock-card')?.textContent).not.toContain(
      'North',
    );
    expect(fixture.nativeElement.querySelector('.low-stock-card')?.textContent).not.toContain(
      'South',
    );
  });

  it('counts unique low-stock items and totals shortages from aggregated displayed items', () => {
    const summary = fixture.nativeElement.querySelector('.low-stock-summary') as HTMLElement;

    expect(summary.textContent).toContain('Total Low Stock Items');
    expect(summary.textContent).toContain('4');
    expect(summary.textContent).toContain('5 / 5');
    expect(summary.textContent).toContain('24 units');
    expect(fixture.nativeElement.querySelectorAll('.low-stock-card canvas').length).toBe(1);
  });
});
