import { useEffect, useState, type FormEvent } from 'react';
import type { CashSessionDTO } from '../../../shared/types';
import { formatNpr } from '../../../shared/calculations';
import { useApp } from '../context/AppContext';

export function CashPage() {
  const { reportError } = useApp();
  const [sessions, setSessions] = useState<CashSessionDTO[]>([]);
  const [active, setActive] = useState<CashSessionDTO | null>(null);
  const [openingBalance, setOpeningBalance] = useState('0');
  const [closingBalance, setClosingBalance] = useState('0');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);

  async function loadCash() {
    try {
      const [list, current] = await Promise.all([
        window.posApi.cash.list(),
        window.posApi.cash.getActive()
      ]);
      setSessions(list);
      setActive(current);
      if (current) {
        setClosingBalance(String(current.expectedCashBalance));
      }
    } catch (err) {
      reportError(err);
    }
  }

  useEffect(() => {
    void loadCash();
  }, []);

  async function handleOpen(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await window.posApi.cash.open({
        openingBalance: Number.parseFloat(openingBalance) || 0,
        notes
      });
      setNotes('');
      await loadCash();
    } catch (err) {
      reportError(err);
    } finally {
      setBusy(false);
    }
  }

  async function handleClose(e: FormEvent) {
    e.preventDefault();
    if (!active) return;
    setBusy(true);
    try {
      await window.posApi.cash.close({
        sessionId: active.id,
        closingBalance: Number.parseFloat(closingBalance) || 0,
        notes
      });
      setNotes('');
      await loadCash();
    } catch (err) {
      reportError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="stack-md">
      <div className="card">
        {!active ? (
          <form onSubmit={handleOpen} className="stack-sm">
            <h3 className="card-title" style={{ marginBottom: 4 }}>
              Open Cash Balance
            </h3>
            <div className="muted">
              Enter the opening cash float to track expected cash balance for today&apos;s cash
              payments.
            </div>
            <div className="grid-2" style={{ marginTop: 8 }}>
              <div className="field">
                <label>Opening Cash Balance (NPR)</label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  className="input num"
                  value={openingBalance}
                  onChange={(e) => setOpeningBalance(e.target.value)}
                  required
                />
              </div>
              <div className="field">
                <label>Notes (Optional)</label>
                <input
                  className="input"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                />
              </div>
            </div>
            <div>
              <button type="submit" className="btn btn-primary" disabled={busy}>
                Save Opening Balance
              </button>
            </div>
          </form>
        ) : (
          <form onSubmit={handleClose} className="stack-md">
            <div className="row-between">
              <div>
                <h3 className="card-title" style={{ margin: 0 }}>
                  Active Cash Balance ({active.sessionDate})
                </h3>
                <div className="muted">Opened by {active.openedByName}</div>
              </div>
              <span className="badge badge-success">OPEN</span>
            </div>

            <div className="grid-3">
              <div className="kpi-card">
                <div className="kpi-label">Opening Cash Balance</div>
                <div className="kpi-value">{formatNpr(active.openingBalance)}</div>
              </div>
              <div className="kpi-card">
                <div className="kpi-label">Recorded Cash Sales</div>
                <div className="kpi-value">{formatNpr(active.recordedCashSales)}</div>
              </div>
              <div className="kpi-card">
                <div className="kpi-label">Expected Cash Balance</div>
                <div className="kpi-value">{formatNpr(active.expectedCashBalance)}</div>
              </div>
            </div>

            <div className="grid-2">
              <div className="field">
                <label>Actual Closing Cash Balance (NPR)</label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  className="input num"
                  value={closingBalance}
                  onChange={(e) => setClosingBalance(e.target.value)}
                  required
                />
              </div>
              <div className="field">
                <label>Closing Notes (Optional)</label>
                <input
                  className="input"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                />
              </div>
            </div>

            <div>
              <button type="submit" className="btn btn-primary" disabled={busy}>
                Close Cash Balance
              </button>
            </div>
          </form>
        )}
      </div>

      <div className="card">
        <h3 className="card-title">Cash Balance History</h3>
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Date</th>
                <th>Status</th>
                <th style={{ textAlign: 'right' }}>Opening</th>
                <th style={{ textAlign: 'right' }}>Cash Sales</th>
                <th style={{ textAlign: 'right' }}>Expected</th>
                <th style={{ textAlign: 'right' }}>Closing</th>
                <th style={{ textAlign: 'right' }}>Variance</th>
              </tr>
            </thead>
            <tbody>
              {sessions.length === 0 ? (
                <tr>
                  <td colSpan={7} className="muted" style={{ textAlign: 'center', padding: 18 }}>
                    No cash balance records yet.
                  </td>
                </tr>
              ) : (
                sessions.map((s) => (
                  <tr key={s.id}>
                    <td>{s.sessionDate}</td>
                    <td>
                      <span
                        className={`badge ${s.status === 'open' ? 'badge-success' : 'badge-neutral'}`}
                      >
                        {s.status}
                      </span>
                    </td>
                    <td className="num" style={{ textAlign: 'right' }}>
                      {formatNpr(s.openingBalance)}
                    </td>
                    <td className="num" style={{ textAlign: 'right' }}>
                      {formatNpr(s.recordedCashSales)}
                    </td>
                    <td className="num" style={{ textAlign: 'right' }}>
                      {formatNpr(s.expectedCashBalance)}
                    </td>
                    <td className="num" style={{ textAlign: 'right' }}>
                      {s.closingBalance !== null ? formatNpr(s.closingBalance) : '—'}
                    </td>
                    <td className="num" style={{ textAlign: 'right' }}>
                      {s.variance !== null ? formatNpr(s.variance) : '—'}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
