import type { AppErrorCategory, AppErrorInfo } from '../../shared/types';

export class PosAppError extends Error {
  public readonly category: AppErrorCategory;
  public readonly details?: string;

  constructor(category: AppErrorCategory, message: string, details?: string) {
    super(message);
    this.name = 'PosAppError';
    this.category = category;
    this.details = details;
  }

  toInfo(): AppErrorInfo {
    return {
      category: this.category,
      message: this.message,
      details: this.details
    };
  }
}

export function classifyError(err: unknown): AppErrorInfo {
  if (err instanceof PosAppError) {
    return err.toInfo();
  }
  const message = err instanceof Error ? err.message : String(err);
  const lower = message.toLowerCase();
  if (lower.includes('sqlite') || lower.includes('database') || lower.includes('constraint')) {
    return { category: 'database', message: 'A local database error occurred.', details: message };
  }
  if (lower.includes('printer') || lower.includes('print')) {
    return { category: 'printer', message: 'A receipt printer error occurred.', details: message };
  }
  if (lower.includes('enoent') || lower.includes('eperm') || lower.includes('ebusy') || lower.includes('enospc')) {
    return { category: 'storage', message: 'A local storage error occurred.', details: message };
  }
  return { category: 'application', message: message || 'An unexpected application error occurred.' };
}
