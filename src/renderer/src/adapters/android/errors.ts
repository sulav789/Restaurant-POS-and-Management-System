import type { AppErrorCategory } from '../../../../shared/types';

export class PosAppError extends Error {
  public readonly category: AppErrorCategory;
  public readonly details?: string;

  constructor(category: AppErrorCategory, message: string, details?: string) {
    super(message);
    this.name = 'PosAppError';
    this.category = category;
    this.details = details;
  }
}
