import type {
  PaymentMethod,
  ReceiptWidth,
  RestaurantSettingsDTO,
  ThemeMode
} from '../../../../../shared/types';
import { AndroidDatabase, nowIso } from '../database';
import { PosAppError } from '../errors';

interface SettingsRow {
  restaurant_name: string;
  address: string;
  phone: string;
  tagline: string;
  receipt_footer: string;
  currency_code: string;
  service_charge_enabled: number;
  service_charge_percent: number;
  receipt_width: ReceiptWidth;
  printer_name: string;
  enabled_payment_methods_json: string;
  theme_mode: ThemeMode;
  setup_completed: number;
  updated_at: string;
}

const VALID_METHODS: PaymentMethod[] = ['cash', 'fonepay', 'esewa', 'khalti'];

export class AndroidSettingsService {
  constructor(private readonly db: AndroidDatabase) {}

  async getSettings(): Promise<RestaurantSettingsDTO> {
    const row = await this.db.queryOne<SettingsRow>(
      'SELECT * FROM restaurant_settings WHERE id = 1'
    );
    if (!row) {
      throw new PosAppError('database', 'Restaurant settings record is missing.');
    }

    let methods: PaymentMethod[] = ['cash', 'fonepay', 'esewa', 'khalti'];
    try {
      const parsed = JSON.parse(row.enabled_payment_methods_json) as PaymentMethod[];
      const filtered = parsed.filter((m) => VALID_METHODS.includes(m));
      if (filtered.length > 0) methods = filtered;
    } catch {
      // keep default
    }

    return {
      restaurantName: row.restaurant_name,
      address: row.address,
      phone: row.phone,
      tagline: row.tagline,
      receiptFooter: row.receipt_footer,
      currencyCode: row.currency_code || 'NPR',
      serviceChargeEnabled: row.service_charge_enabled === 1,
      serviceChargePercent: Number(row.service_charge_percent),
      receiptWidth: row.receipt_width === '58mm' ? '58mm' : '80mm',
      printerName: row.printer_name ?? '',
      enabledPaymentMethods: methods,
      themeMode: row.theme_mode === 'dark' ? 'dark' : 'light',
      setupCompleted: row.setup_completed === 1,
      updatedAt: row.updated_at
    };
  }

  async updateSettings(input: Partial<RestaurantSettingsDTO>): Promise<RestaurantSettingsDTO> {
    const current = await this.getSettings();

    const restaurantName =
      input.restaurantName !== undefined ? input.restaurantName.trim() : current.restaurantName;
    if (!restaurantName) {
      throw new PosAppError('application', 'Restaurant name cannot be empty.');
    }

    const serviceChargePercent =
      input.serviceChargePercent !== undefined
        ? Number(input.serviceChargePercent)
        : current.serviceChargePercent;
    if (Number.isNaN(serviceChargePercent) || serviceChargePercent < 0 || serviceChargePercent > 100) {
      throw new PosAppError('application', 'Service charge percentage must be between 0 and 100.');
    }

    const enabledPaymentMethods =
      input.enabledPaymentMethods !== undefined
        ? input.enabledPaymentMethods.filter((m) => VALID_METHODS.includes(m))
        : current.enabledPaymentMethods;
    if (enabledPaymentMethods.length === 0) {
      throw new PosAppError('application', 'At least one payment method must remain enabled.');
    }

    const receiptWidth: ReceiptWidth =
      input.receiptWidth !== undefined
        ? input.receiptWidth === '58mm'
          ? '58mm'
          : '80mm'
        : current.receiptWidth;

    const themeMode: ThemeMode =
      input.themeMode !== undefined
        ? input.themeMode === 'dark'
          ? 'dark'
          : 'light'
        : current.themeMode;

    await this.db.run(
      `UPDATE restaurant_settings
       SET restaurant_name = ?,
           address = ?,
           phone = ?,
           tagline = ?,
           receipt_footer = ?,
           currency_code = 'NPR',
           service_charge_enabled = ?,
           service_charge_percent = ?,
           receipt_width = ?,
           printer_name = ?,
           enabled_payment_methods_json = ?,
           theme_mode = ?,
           updated_at = ?
       WHERE id = 1`,
      [
        restaurantName,
        input.address !== undefined ? input.address.trim() : current.address,
        input.phone !== undefined ? input.phone.trim() : current.phone,
        input.tagline !== undefined ? input.tagline.trim() : current.tagline,
        input.receiptFooter !== undefined ? input.receiptFooter.trim() : current.receiptFooter,
        (input.serviceChargeEnabled ?? current.serviceChargeEnabled) ? 1 : 0,
        serviceChargePercent,
        receiptWidth,
        input.printerName !== undefined ? input.printerName.trim() : current.printerName,
        JSON.stringify(enabledPaymentMethods),
        themeMode,
        nowIso()
      ]
    );

    return this.getSettings();
  }
}
