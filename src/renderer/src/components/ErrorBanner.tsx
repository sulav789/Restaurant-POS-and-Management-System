import { AlertTriangle, X } from 'lucide-react';
import type { AppErrorCategory, AppErrorInfo } from '../../../shared/types';

const CATEGORY_TITLES: Record<AppErrorCategory, string> = {
  application: 'Application Error',
  database: 'Database Error',
  printer: 'Printer Error',
  storage: 'Local Storage Error'
};

export function ErrorBanner({
  error,
  onDismiss
}: {
  error: AppErrorInfo | null;
  onDismiss: () => void;
}) {
  if (!error) return null;

  return (
    <div className="error-banner" role="alert">
      <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
        <AlertTriangle size={20} style={{ color: 'var(--danger)', flexShrink: 0, marginTop: 2 }} />
        <div>
          <div className="error-banner-title">{CATEGORY_TITLES[error.category]}</div>
          <div className="error-banner-msg">{error.message}</div>
          {error.details ? (
            <div className="muted" style={{ marginTop: 4, fontSize: '0.78rem' }}>
              {error.details}
            </div>
          ) : null}
        </div>
      </div>
      <button type="button" className="btn btn-sm" aria-label="Dismiss error" onClick={onDismiss}>
        <X size={15} />
      </button>
    </div>
  );
}
