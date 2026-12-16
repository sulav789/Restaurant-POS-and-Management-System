import type {
  PaymentMethod,
  ReceiptWidth,
  RestaurantSettingsDTO,
  ThemeMode
} from '../../shared/types';
import { PosDatabase, nowIso } from '../db/connection';
import { PosAppError } from '../utils/errors';

interface SettingsRow {
  id: number;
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

const VALID_PAYMENT_METHODS: PaymentMethod[] = ['cash', 'fonepay', 'esewa', 'khalti'];

function parsePaymentMethods(raw: string): PaymentMethod[] {
  try {
    const parsed = JSON.parse(raw) as unknown[];
    const filtered = parsed.filter((m): m is PaymentMethod =>
      VALID_PAYMENT_METHODS.includes(m as PaymentMethod)
    );
    return filtered.length > 0 ? filtered : ['cash'];
  } catch {
    return ['cash', 'fonepay', 'esewa', 'khalti'];
  }
}

export interface UpdateSettingsInput {
  restaurantName?: string;
  address?: string;
  phone?: string;
  tagline?: string;
  receiptFooter?: string;
  serviceChargeEnabled?: boolean;
  serviceChargePercent?: number;
  receiptWidth?: ReceiptWidth;
  printerName?: string;
  enabledPaymentMethods?: PaymentMethod[];
  themeMode?: ThemeMode;
}

export class SettingsService {
  constructor(private readonly db: PosDatabase) {}

  getSettings(): RestaurantSettingsDTO {
    const row = this.db.raw
      .prepare('SELECT * FROM restaurant_settings WHERE id = 1')
      .get() as SettingsRow | undefined;

    if (!row) {
      throw new PosAppError('database', 'Restaurant settings record not found.');
    }

    return {
      restaurantName: row.restaurant_name,
      address: row.address,
      phone: row.phone,
      tagline: row.tagline,
      receiptFooter: row.receipt_footer,
      currencyCode: row.currency_code,
      serviceChargeEnabled: row.service_charge_enabled === 1,
      serviceChargePercent: Number(row.service_charge_percent),
      receiptWidth: row.receipt_width,
      printerName: row.printer_name,
      enabledPaymentMethods: parsePaymentMethods(row.enabled_payment_methods_json),
      themeMode: row.theme_mode,
      setupCompleted: row.setup_completed === 1,
      updatedAt: row.updated_at
    };
  }

  updateSettings(input: UpdateSettingsInput): RestaurantSettingsDTO {
    const current = this.getSettings();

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

    const enabledMethods =
      input.enabledPaymentMethods !== undefined
        ? input.enabledPaymentMethods.filter((m) => VALID_PAYMENT_METHODS.includes(m))
        : current.enabledPaymentMethods;

    if (enabledMethods.length === 0) {
      throw new PosAppError('application', 'At least one payment method must remain enabled.');
    }

    const receiptWidth: ReceiptWidth =
      input.receiptWidth === '58mm' || input.receiptWidth === '80mm'
        ? input.receiptWidth
        : current.receiptWidth;

    const themeMode: ThemeMode =
      input.themeMode === 'light' || input.themeMode === 'dark'
        ? input.themeMode
        : current.themeMode;

    const now = nowIso();
    this.db.raw
      .prepare(
        `UPDATE restaurant_settings
         SET restaurant_name = ?,
             address = ?,
             phone = ?,
             tagline = ?,
             receipt_footer = ?,
             service_charge_enabled = ?,
             service_charge_percent = ?,
             receipt_width = ?,
             printer_name = ?,
             enabled_payment_methods_json = ?,
             theme_mode = ?,
             updated_at = ?
         WHERE id = 1`
      )
      .run(
        restaurantName,
        input.address !== undefined ? input.address.trim() : current.address,
        input.phone !== undefined ? input.phone.trim() : current.phone,
        input.tagline !== undefined ? input.tagline.trim() : current.tagline,
        input.receiptFooter !== undefined ? input.receiptFooter.trim() : current.receiptFooter,
        (input.serviceChargeEnabled ?? current.serviceChargeEnabled) ? 1 : 0,
        serviceChargePercent,
        receiptWidth,
        input.printerName !== undefined ? input.printerName.trim() : current.printerName,
        JSON.stringify(enabledMethods),
        themeMode,
        now
      );

    return this.getSettings();
  }
}
