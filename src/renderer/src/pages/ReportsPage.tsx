import { useEffect, useState } from 'react';
import { FileDown, FileSpreadsheet } from 'lucide-react';
import type { SalesReportDTO } from '../../../shared/types';
import { formatNpr } from '../../../shared/calculations';
import { useApp } from '../context/AppContext';
import { BarChart } from '../components/BarChart';

function todayIsoDate(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate()
  ).padStart(2, '0')}`;
}

export function ReportsPage() {
  const { user, reportError } = useApp();
  const [period, setPeriod] = useState<'daily' | 'weekly' | 'monthly'>('daily');
  const [anchorDate, setAnchorDate] = useState(todayIsoDate());
  const [report, setReport] = useState<SalesReportDTO | null>(null);
  const [busy, setBusy] = useState(false);

  async function loadReport() {
    try {
      const data = await window.posApi.reports.sales({ period, anchorDate });
      setReport(data);
    } catch (err) {
      reportError(err);
    }
  }

  useEffect(() => {
    void loadReport();
  }, [period, anchorDate]);

  async function handleExportExcel() {
    setBusy(true);
    try {
      await window.posApi.reports.exportExcel({ period, anchorDate });
    } catch (err) {
      reportError(err, 'storage');
    } finally {
      setBusy(false);
    }
  }

  async function handleExportPdf() {
    setBusy(true);
    try {
      await window.posApi.reports.exportPdf({ period, anchorDate });
    } catch (err) {
      reportError(err, 'storage');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="stack-md">
      {/* Controls */}
      <div className="card">
        <div className="row-between">
          <div className="row-wrap">
            <button
              type="button"
              className={`btn ${period === 'daily' ? 'btn-primary' : ''}`}
              onClick={() => setPeriod('daily')}
            >
              Daily Report
            </button>
            <button
              type="button"
              className={`btn ${period === 'weekly' ? 'btn-primary' : ''}`}
              onClick={() => setPeriod('weekly')}
            >
              Weekly Report
            </button>
            <button
              type="button"
              className={`btn ${period === 'monthly' ? 'btn-primary' : ''}`}
              onClick={() => setPeriod('monthly')}
            >
              Monthly Report
            </button>
            <input
              type="date"
              className="input"
              style={{ width: 165 }}
              value={anchorDate}
              onChange={(e) => setAnchorDate(e.target.value)}
            />
          </div>

          {user?.permissions.export_reports ? (
            <div className="row-wrap">
              <button
                type="button"
                className="btn"
                disabled={busy}
                onClick={() => void handleExportExcel()}
              >
                <FileSpreadsheet size={16} />
                Export Excel (.xlsx)
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={busy}
                onClick={() => void handleExportPdf()}
              >
                <FileDown size={16} />
                Export PDF (.pdf)
              </button>
            </div>
          ) : null}
        </div>
      </div>

      {report ? (
        <>
          <div className="grid-4">
            <div className="kpi-card">
              <div className="kpi-label">Total Sales ({report.startDate} to {report.endDate})</div>
              <div className="kpi-value">{formatNpr(report.totalSales)}</div>
            </div>
            <div className="kpi-card">
              <div className="kpi-label">Total Paid Orders</div>
              <div className="kpi-value">{report.totalOrders}</div>
            </div>
            <div className="kpi-card">
              <div className="kpi-label">Service Charge Collected</div>
              <div className="kpi-value">{formatNpr(report.totalServiceCharge)}</div>
            </div>
            <div className="kpi-card">
              <div className="kpi-label">Discounts Given</div>
              <div className="kpi-value">{formatNpr(report.totalDiscount)}</div>
            </div>
          </div>

          <div className="grid-2">
            <div className="card">
              <h3 className="card-title">Sales Trend</h3>
              <BarChart
                data={report.trend.map((t) => ({
                  label: t.label,
                  value: t.sales,
                  subLabel: `${t.orders} orders`
                }))}
                height={200}
              />
            </div>

            <div className="card">
              <h3 className="card-title">Payment Method Comparison</h3>
              <BarChart
                data={report.paymentBreakdown.map((p) => ({
                  label: p.method.toUpperCase(),
                  value: p.amount,
                  subLabel: `${p.transactionCount} txns`
                }))}
                height={200}
              />
            </div>
          </div>

          <div className="grid-2">
            <div className="card">
              <h3 className="card-title">Best-Selling Food Items</h3>
              {report.bestSellingItems.length === 0 ? (
                <div className="muted">No paid items in this period.</div>
              ) : (
                <div className="table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Item</th>
                        <th style={{ textAlign: 'right' }}>Qty</th>
                        <th style={{ textAlign: 'right' }}>Revenue</th>
                      </tr>
                    </thead>
                    <tbody>
                      {report.bestSellingItems.map((it) => (
                        <tr key={it.itemName}>
                          <td>{it.itemName}</td>
                          <td className="num" style={{ textAlign: 'right' }}>
                            {it.quantitySold}
                          </td>
                          <td className="num" style={{ textAlign: 'right', fontWeight: 700 }}>
                            {formatNpr(it.revenue)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div className="card">
              <h3 className="card-title">Orders in Period</h3>
              {report.orders.length === 0 ? (
                <div className="muted">No orders recorded in this period.</div>
              ) : (
                <div className="table-wrap" style={{ maxHeight: 320, overflowY: 'auto' }}>
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Order No</th>
                        <th>Type</th>
                        <th>Payment</th>
                        <th style={{ textAlign: 'right' }}>Total</th>
                      </tr>
                    </thead>
                    <tbody>
                      {report.orders.map((o) => (
                        <tr key={o.orderNumber}>
                          <td className="num">{o.orderNumber}</td>
                          <td>{o.orderType === 'dine_in' ? o.tableLabel : 'Takeaway'}</td>
                          <td>{o.paymentStatus}</td>
                          <td className="num" style={{ textAlign: 'right', fontWeight: 700 }}>
                            {formatNpr(o.totalAmount)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
}
