import { useEffect, useState, type FormEvent } from 'react';
import { RefreshCw, Save } from 'lucide-react';
import type { PaymentMethod, PrinterDeviceDTO, ReceiptWidth, ThemeMode } from '../../../shared/types';
import { useApp } from '../context/AppContext';

const ALL_METHODS: Array<{ key: PaymentMethod; label: string }> = [
  { key: 'cash', label: 'Cash (NPR)' },
  { key: 'fonepay', label: 'Fonepay QR (Manual Staff Confirm)' },
  { key: 'esewa', label: 'eSewa QR (Manual Staff Confirm)' },
  { key: 'khalti', label: 'Khalti QR (Manual Staff Confirm)' }
];

export function SettingsPage() {
  const { settings, refreshSettings, reportError } = useApp();
  const [restaurantName, setRestaurantName] = useState('');
  const [address, setAddress] = useState('');
  const [phone, setPhone] = useState('');
  const [tagline, setTagline] = useState('');
  const [receiptFooter, setReceiptFooter] = useState('');
  const [serviceChargeEnabled, setServiceChargeEnabled] = useState(true);
  const [serviceChargePercent, setServiceChargePercent] = useState('10');
  const [receiptWidth, setReceiptWidth] = useState<ReceiptWidth>('80mm');
  const [printerName, setPrinterName] = useState('');
  const [enabledPaymentMethods, setEnabledPaymentMethods] = useState<PaymentMethod[]>([
    'cash',
    'fonepay',
    'esewa',
    'khalti'
  ]);
  const [themeMode, setThemeMode] = useState<ThemeMode>('light');
  const [tableCount, setTableCount] = useState('12');

  const [printers, setPrinters] = useState<PrinterDeviceDTO[]>([]);
  const [savedNotice, setSavedNotice] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!settings) return;
    setRestaurantName(settings.restaurantName);
    setAddress(settings.address);
    setPhone(settings.phone);
    setTagline(settings.tagline);
    setReceiptFooter(settings.receiptFooter);
    setServiceChargeEnabled(settings.serviceChargeEnabled);
    setServiceChargePercent(String(settings.serviceChargePercent));
    setReceiptWidth(settings.receiptWidth);
    setPrinterName(settings.printerName);
    setEnabledPaymentMethods(settings.enabledPaymentMethods);
    setThemeMode(settings.themeMode);
  }, [settings]);

  async function loadPrintersAndTables() {
    try {
      const [printerList, tableList] = await Promise.all([
        window.posApi.printer.list(),
        window.posApi.tables.list()
      ]);
      setPrinters(printerList);
      setTableCount(String(tableList.length));
    } catch (err) {
      reportError(err, 'printer');
    }
  }

  useEffect(() => {
    void loadPrintersAndTables();
  }, []);

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setSavedNotice(false);
    try {
      await window.posApi.settings.update({
        restaurantName,
        address,
        phone,
        tagline,
        receiptFooter,
        serviceChargeEnabled,
        serviceChargePercent: Number.parseFloat(serviceChargePercent) || 0,
        receiptWidth,
        printerName,
        enabledPaymentMethods,
        themeMode
      });
      const targetCount = Number.parseInt(tableCount, 10);
      if (!Number.isNaN(targetCount)) {
        await window.posApi.tables.configureCount(targetCount);
      }
      await refreshSettings();
      setSavedNotice(true);
    } catch (err) {
      reportError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={handleSave} className="stack-md" style={{ maxWidth: 860 }}>
      <div className="card stack-md">
        <h3 className="card-title" style={{ margin: 0 }}>
          Restaurant Details
        </h3>
        <div className="grid-2">
          <div className="field">
            <label>Restaurant Name</label>
            <input
              className="input"
              value={restaurantName}
              onChange={(e) => setRestaurantName(e.target.value)}
              required
            />
          </div>
          <div className="field">
            <label>Phone Number</label>
            <input
              className="input"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
            />
          </div>
        </div>
        <div className="grid-2">
          <div className="field">
            <label>Address</label>
            <input
              className="input"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
            />
          </div>
          <div className="field">
            <label>Tagline / Subtitle</label>
            <input
              className="input"
              value={tagline}
              onChange={(e) => setTagline(e.target.value)}
            />
          </div>
        </div>
        <div className="field">
          <label>Receipt Footer Message</label>
          <input
            className="input"
            value={receiptFooter}
            onChange={(e) => setReceiptFooter(e.target.value)}
          />
        </div>
      </div>

      <div className="card stack-md">
        <h3 className="card-title" style={{ margin: 0 }}>
          Billing, Service Charge &amp; Tables
        </h3>
        <div className="grid-3">
          <div className="field">
            <label>Currency</label>
            <input className="input" value="NPR (Nepalese Rupee)" disabled />
          </div>
          <div className="field">
            <label>Service Charge (%)</label>
            <input
              type="number"
              min={0}
              max={100}
              step="0.1"
              className="input num"
              disabled={!serviceChargeEnabled}
              value={serviceChargePercent}
              onChange={(e) => setServiceChargePercent(e.target.value)}
            />
          </div>
          <div className="field">
            <label>Total Restaurant Tables</label>
            <input
              type="number"
              min={0}
              max={200}
              className="input num"
              value={tableCount}
              onChange={(e) => setTableCount(e.target.value)}
            />
          </div>
        </div>
        <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 600 }}>
          <input
            type="checkbox"
            checked={serviceChargeEnabled}
            onChange={(e) => setServiceChargeEnabled(e.target.checked)}
          />
          Apply Service Charge to Orders (No automatic tax calculation is applied)
        </label>

        <div>
          <strong style={{ display: 'block', marginBottom: 8, fontSize: '0.88rem' }}>
            Enabled Payment Methods
          </strong>
          <div className="grid-2">
            {ALL_METHODS.map((m) => (
              <label
                key={m.key}
                style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.88rem' }}
              >
                <input
                  type="checkbox"
                  checked={enabledPaymentMethods.includes(m.key)}
                  onChange={(e) => {
                    if (e.target.checked) {
                      setEnabledPaymentMethods((p) => [...p, m.key]);
                    } else {
                      setEnabledPaymentMethods((p) => p.filter((x) => x !== m.key));
                    }
                  }}
                />
                {m.label}
              </label>
            ))}
          </div>
        </div>
      </div>

      <div className="card stack-md">
        <div className="row-between">
          <h3 className="card-title" style={{ margin: 0 }}>
            Thermal Receipt Printer &amp; Appearance
          </h3>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => void loadPrintersAndTables()}
          >
            <RefreshCw size={14} />
            Refresh Printers
          </button>
        </div>

        <div className="grid-3">
          <div className="field">
            <label>Thermal Paper Width</label>
            <select
              className="select"
              value={receiptWidth}
              onChange={(e) => setReceiptWidth(e.target.value as ReceiptWidth)}
            >
              <option value="80mm">80mm Thermal</option>
              <option value="58mm">58mm Thermal</option>
            </select>
          </div>
          <div className="field">
            <label>Target Printer</label>
            <select
              className="select"
              value={printerName}
              onChange={(e) => setPrinterName(e.target.value)}
            >
              <option value="">System Default / Prompt</option>
              {printers.map((p) => (
                <option key={p.name} value={p.name}>
                  {p.displayName}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label>Interface Theme</label>
            <select
              className="select"
              value={themeMode}
              onChange={(e) => setThemeMode(e.target.value as ThemeMode)}
            >
              <option value="light">Light Mode</option>
              <option value="dark">Dark Mode</option>
            </select>
          </div>
        </div>
      </div>

      <div className="row-between">
        <div>
          {savedNotice ? (
            <span className="badge badge-success">Settings saved to local database.</span>
          ) : null}
        </div>
        <button type="submit" className="btn btn-primary btn-lg" disabled={busy}>
          <Save size={16} />
          Save Restaurant Settings
        </button>
      </div>
    </form>
  );
}
