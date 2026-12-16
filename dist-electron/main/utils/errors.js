"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.PosAppError = void 0;
exports.classifyError = classifyError;
class PosAppError extends Error {
    category;
    details;
    constructor(category, message, details) {
        super(message);
        this.name = 'PosAppError';
        this.category = category;
        this.details = details;
    }
    toInfo() {
        return {
            category: this.category,
            message: this.message,
            details: this.details
        };
    }
}
exports.PosAppError = PosAppError;
function classifyError(err) {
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
//# sourceMappingURL=errors.js.map