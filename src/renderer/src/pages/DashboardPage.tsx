import { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import type { DashboardSummaryDTO } from '../../../shared/types';
import { formatNpr } from '../../../shared/calculations';
import { useApp } from '../context/AppContext';
import { BarChart } from '../components/BarChart';

export function DashboardPage() {
  const { reportError } = useApp();
  const [summary, setSummary] = useState<DashboardSummaryDTO | null>(null);
  const [chartTab, setChartTab] = useState<'daily' | 'weekly' | 'monthly'>('daily');
  const [loading, setLoading] = useState(true);

  async function loadDashboard() {
    setLoading(true);
    try {
      const data = await window.posApi.reports.dashboard();
      setSummary(data);
    } catch (err) {
      reportError(err);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadDashboard();
  }, []);

  if (loading && !summary) {
    return <div className="muted">Loading management dashboard...</div>;
  }

  if (!summary) return null;

  const activeSeries =
    chartTab === 'daily'
      ? summary.dailyChart
      : chartTab === 'weekly'
        ? summary.weeklyChart
        : summary.monthlyChart;

  return (
    <div className="stack-md">
      <div className="row-between">
        <div>
          <h2 style={{ margin: 0, fontSize: '1.1rem' }}>Management Overview</h2>
          <div className="muted">Live local sales, payments, tables, and best-selling items</div>
        </div>
        <button type="button" className="btn btn-sm" onClick={() => void loadDashboard()}>
          <RefreshCw size={14} />
          Refresh
        </button>
      </div>

      {/* Fixed KPI Grid */}
      <div className="grid-4">
        <div className="kpi-card">
          <div className="kpi-label">Today&apos;s Total Sales</div>
          <div className="kpi-value">{formatNpr(summary.todayTotalSales)}</div>
          <div className="kpi-sub">Total paid settlements today</div>
        </div>

        <div className="kpi-card">
          <div className="kpi-label">Total Orders Today</div>
          <div className="kpi-value">{summary.todayOrderCount}</div>
          <div className="kpi-sub">Active &amp; completed orders</div>
        </div>

        <div className="kpi-card">
          <div className="kpi-label">Today&apos;s Cash Payments</div>
          <div className="kpi-value">{formatNpr(summary.todayCashPayments)}</div>
          <div className="kpi-sub">Cash settled today</div>
        </div>

        <div className="kpi-card">
          <div className="kpi-label">Today&apos;s QR Payments</div>
          <div className="kpi-value">{formatNpr(summary.todayQrPayments)}</div>
          <div className="kpi-sub">Fonepay, eSewa &amp; Khalti</div>
        </div>
      </div>

      {/* Table Status Summary + Sales Charts */}
      <div className="grid-3">
        <div className="card">
          <h3 className="card-title">Restaurant Tables</h3>
          <div className="stack-sm">
            <div className="row-between">
              <span>Occupied Tables</span>
              <span className="badge badge-danger num">{summary.occupiedTables}</span>
            </div>
            <div className="row-between">
              <span>Available Tables</span>
              <span className="badge badge-success num">{summary.availableTables}</span>
            </div>
            <div className="row-between">
              <span>Reserved Status</span>
              <span className="badge badge-info num">{summary.reservedTables}</span>
            </div>
          </div>
        </div>

        <div className="card" style={{ gridColumn: 'span 2' }}>
          <div className="row-between" style={{ marginBottom: 10 }}>
            <h3 className="card-title" style={{ margin: 0 }}>
              Sales Trend (NPR)
            </h3>
            <div className="row-wrap">
              <button
                type="button"
                className={`btn btn-sm ${chartTab === 'daily' ? 'btn-primary' : ''}`}
                onClick={() => setChartTab('daily')}
              >
                Daily (7d)
              </button>
              <button
                type="button"
                className={`btn btn-sm ${chartTab === 'weekly' ? 'btn-primary' : ''}`}
                onClick={() => setChartTab('weekly')}
              >
                Weekly (6w)
              </button>
              <button
                type="button"
                className={`btn btn-sm ${chartTab === 'monthly' ? 'btn-primary' : ''}`}
                onClick={() => setChartTab('monthly')}
              >
                Monthly (6m)
              </button>
            </div>
          </div>
          <BarChart
            data={activeSeries.map((pt) => ({
              label: pt.label,
              value: pt.sales,
              subLabel: `${pt.orders} orders`
            }))}
            height={190}
          />
        </div>
      </div>

      {/* Best-selling Items + Recent Orders */}
      <div className="grid-2">
        <div className="card">
          <h3 className="card-title">Popular &amp; Best-Selling Items</h3>
          {summary.bestSellingItems.length === 0 ? (
            <div className="muted">No items ordered yet.</div>
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Food Item</th>
                    <th style={{ textAlign: 'right' }}>Qty Sold</th>
                    <th style={{ textAlign: 'right' }}>Revenue</th>
                  </tr>
                </thead>
                <tbody>
                  {summary.bestSellingItems.map((item) => (
                    <tr key={item.itemName}>
                      <td>{item.itemName}</td>
                      <td className="num" style={{ textAlign: 'right', fontWeight: 700 }}>
                        {item.quantitySold}
                      </td>
                      <td className="num" style={{ textAlign: 'right' }}>
                        {formatNpr(item.revenue)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="card">
          <h3 className="card-title">Recent Orders</h3>
          {summary.recentOrders.length === 0 ? (
            <div className="muted">No orders recorded yet.</div>
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Order No</th>
                    <th>Type / Table</th>
                    <th>Status</th>
                    <th style={{ textAlign: 'right' }}>Total</th>
                  </tr>
                </thead>
                <tbody>
                  {summary.recentOrders.map((o) => (
                    <tr key={o.id}>
                      <td className="num" style={{ fontWeight: 700 }}>
                        {o.orderNumber}
                      </td>
                      <td>{o.orderType === 'dine_in' ? o.tableLabel : 'Takeaway'}</td>
                      <td>
                        <span
                          className={`badge ${
                            o.status === 'completed'
                              ? 'badge-success'
                              : o.status === 'preparing'
                                ? 'badge-warning'
                                : o.status === 'cancelled'
                                  ? 'badge-danger'
                                  : 'badge-info'
                          }`}
                        >
                          {o.status}
                        </span>
                      </td>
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
    </div>
  );
}
