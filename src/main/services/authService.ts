import crypto from 'node:crypto';
import {
  ALL_PERMISSION_KEYS,
  getDefaultPermissionsForRole,
  type PermissionKey,
  type UserDTO,
  type UserPermissions,
  type UserRole
} from '../../shared/types';
import { PosDatabase, nowIso } from '../db/connection';
import { seedInitialDemoData } from '../db/seed';
import { PosAppError } from '../utils/errors';

interface UserRow {
  id: number;
  username: string;
  full_name: string;
  role: UserRole;
  password_hash: string | null;
  pin_hash: string | null;
  pin_lookup_digest: string | null;
  permissions_json: string;
  is_active: number;
  created_at: string;
  updated_at: string;
}

function hashSecret(plain: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(plain, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifySecret(plain: string, storedHash: string | null): boolean {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, hexKey] = storedHash.split(':');
  if (!salt || !hexKey) return false;
  const derived = crypto.scryptSync(plain, salt, 64);
  const storedBuf = Buffer.from(hexKey, 'hex');
  if (derived.length !== storedBuf.length) return false;
  return crypto.timingSafeEqual(derived, storedBuf);
}

function computePinDigest(pin: string, hmacKey: string): string {
  return crypto.createHmac('sha256', hmacKey).update(pin).digest('hex');
}

function normalizePermissions(role: UserRole, rawJson: string): UserPermissions {
  const defaults = getDefaultPermissionsForRole(role);
  try {
    const parsed = JSON.parse(rawJson) as Partial<UserPermissions>;
    const normalized = { ...defaults };
    for (const key of ALL_PERMISSION_KEYS) {
      if (typeof parsed[key] === 'boolean') {
        normalized[key] = parsed[key] as boolean;
      }
    }
    if (role === 'Admin') {
      for (const key of ALL_PERMISSION_KEYS) normalized[key] = true;
    }
    return normalized;
  } catch {
    return defaults;
  }
}

function toUserDto(row: UserRow): UserDTO {
  return {
    id: row.id,
    username: row.username,
    fullName: row.full_name,
    role: row.role,
    permissions: normalizePermissions(row.role, row.permissions_json),
    hasPassword: Boolean(row.password_hash),
    hasPin: Boolean(row.pin_hash),
    isActive: row.is_active === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

export interface InitialSetupInput {
  restaurantName?: string;
  username: string;
  fullName?: string;
  password?: string;
  pin?: string;
}

export interface CreateUserInput {
  username: string;
  fullName: string;
  role: UserRole;
  password?: string;
  pin?: string;
  permissions?: Partial<UserPermissions>;
}

export interface UpdateUserInput {
  id: number;
  username?: string;
  fullName?: string;
  role?: UserRole;
  password?: string;
  pin?: string | null;
  permissions?: Partial<UserPermissions>;
  isActive?: boolean;
}

export class AuthService {
  constructor(private readonly db: PosDatabase) {}

  getSetupStatus(): { setupCompleted: boolean; userCount: number } {
    const settingsRow = this.db.raw
      .prepare('SELECT setup_completed FROM restaurant_settings WHERE id = 1')
      .get() as { setup_completed: number } | undefined;
    const countRow = this.db.raw.prepare('SELECT COUNT(*) as cnt FROM users').get() as {
      cnt: number;
    };
    return {
      setupCompleted: Boolean(settingsRow?.setup_completed) && countRow.cnt > 0,
      userCount: countRow.cnt
    };
  }

  private validateUsername(username: string): string {
    const cleaned = username.trim();
    if (cleaned.length < 3 || cleaned.length > 32) {
      throw new PosAppError('application', 'Username must be between 3 and 32 characters.');
    }
    if (!/^[a-zA-Z0-9_.-]+$/.test(cleaned)) {
      throw new PosAppError(
        'application',
        'Username may only contain letters, numbers, underscores, hyphens, and dots.'
      );
    }
    return cleaned;
  }

  private validatePassword(password: string): string {
    if (password.length < 4) {
      throw new PosAppError('application', 'Password must be at least 4 characters long.');
    }
    return password;
  }

  private validatePin(pin: string): string {
    const cleaned = pin.trim();
    if (!/^\d{4,6}$/.test(cleaned)) {
      throw new PosAppError('application', 'PIN must be 4 to 6 numeric digits.');
    }
    return cleaned;
  }

  completeInitialSetup(input: InitialSetupInput): UserDTO {
    const username = this.validateUsername(input.username);
    const fullName = (input.fullName || input.username).trim();
    const password = input.password?.trim() ? this.validatePassword(input.password) : null;
    const pin = input.pin?.trim() ? this.validatePin(input.pin.trim()) : null;

    if (!password && !pin) {
      throw new PosAppError(
        'application',
        'Please provide a password, a PIN, or both for the initial Admin account.'
      );
    }

    return this.db.runInTransaction(() => {
      const existingUsers = (
        this.db.raw.prepare('SELECT COUNT(*) as cnt FROM users').get() as { cnt: number }
      ).cnt;
      const settings = this.db.raw
        .prepare('SELECT setup_completed FROM restaurant_settings WHERE id = 1')
        .get() as { setup_completed: number };

      if (existingUsers > 0 || settings.setup_completed === 1) {
        throw new PosAppError(
          'application',
          'Initial setup has already been completed. Only one initial Admin setup is allowed.'
        );
      }

      const now = nowIso();
      const hmacKey = this.db.getPinHmacKey();
      const passwordHash = password ? hashSecret(password) : null;
      const pinHash = pin ? hashSecret(pin) : null;
      const pinDigest = pin ? computePinDigest(pin, hmacKey) : null;
      const permissions = getDefaultPermissionsForRole('Admin');

      const info = this.db.raw
        .prepare(
          `INSERT INTO users (
            username, full_name, role, password_hash, pin_hash, pin_lookup_digest,
            permissions_json, is_active, created_at, updated_at
          ) VALUES (?, ?, 'Admin', ?, ?, ?, ?, 1, ?, ?)`
        )
        .run(
          username,
          fullName,
          passwordHash,
          pinHash,
          pinDigest,
          JSON.stringify(permissions),
          now,
          now
        );

      const restaurantName = input.restaurantName?.trim() || 'Himalayan Kitchen';
      this.db.raw
        .prepare(
          `UPDATE restaurant_settings
           SET restaurant_name = ?, setup_completed = 1, updated_at = ?
           WHERE id = 1`
        )
        .run(restaurantName, now);

      // Initialize editable sample data once during first setup
      seedInitialDemoData(this.db, 12);

      const created = this.db.raw
        .prepare('SELECT * FROM users WHERE id = ?')
        .get(Number(info.lastInsertRowid)) as unknown as UserRow;
      return toUserDto(created);
    });
  }

  loginWithPassword(username: string, password: string): UserDTO {
    const cleaned = username.trim();
    if (!cleaned || !password) {
      throw new PosAppError('application', 'Username and password are required.');
    }

    const row = this.db.raw
      .prepare('SELECT * FROM users WHERE username = ? COLLATE NOCASE')
      .get(cleaned) as UserRow | undefined;

    if (!row || row.is_active !== 1 || !verifySecret(password, row.password_hash)) {
      throw new PosAppError('application', 'Invalid username or password.');
    }
    return toUserDto(row);
  }

  loginWithPin(pin: string): UserDTO {
    const cleaned = this.validatePin(pin);
    const hmacKey = this.db.getPinHmacKey();
    const digest = computePinDigest(cleaned, hmacKey);

    const row = this.db.raw
      .prepare('SELECT * FROM users WHERE pin_lookup_digest = ?')
      .get(digest) as UserRow | undefined;

    if (!row || row.is_active !== 1 || !verifySecret(cleaned, row.pin_hash)) {
      throw new PosAppError('application', 'Invalid staff PIN.');
    }
    return toUserDto(row);
  }

  verifyOverridePin(pin: string, requiredPermission: PermissionKey): UserDTO {
    const user = this.loginWithPin(pin);
    if (!user.permissions[requiredPermission]) {
      throw new PosAppError(
        'application',
        'This staff member is not authorized for this action.'
      );
    }
    return user;
  }

  getUserById(userId: number): UserDTO | null {
    const row = this.db.raw.prepare('SELECT * FROM users WHERE id = ?').get(userId) as
      | UserRow
      | undefined;
    return row ? toUserDto(row) : null;
  }

  listUsers(): UserDTO[] {
    const rows = this.db.raw
      .prepare('SELECT * FROM users ORDER BY role ASC, username ASC')
      .all() as unknown as UserRow[];
    return rows.map(toUserDto);
  }

  createUser(input: CreateUserInput): UserDTO {
    const username = this.validateUsername(input.username);
    const fullName = input.fullName.trim();
    if (!fullName) {
      throw new PosAppError('application', 'Full name is required.');
    }
    const password = input.password?.trim() ? this.validatePassword(input.password) : null;
    const pin = input.pin?.trim() ? this.validatePin(input.pin.trim()) : null;

    if (!password && !pin) {
      throw new PosAppError('application', 'Each staff account needs a password, a PIN, or both.');
    }

    return this.db.runInTransaction(() => {
      const existingUsername = this.db.raw
        .prepare('SELECT id FROM users WHERE username = ? COLLATE NOCASE')
        .get(username);
      if (existingUsername) {
        throw new PosAppError('application', `Username "${username}" is already in use.`);
      }

      const hmacKey = this.db.getPinHmacKey();
      const pinDigest = pin ? computePinDigest(pin, hmacKey) : null;
      if (pinDigest) {
        const existingPin = this.db.raw
          .prepare('SELECT id FROM users WHERE pin_lookup_digest = ?')
          .get(pinDigest);
        if (existingPin) {
          throw new PosAppError(
            'application',
            'This PIN is already assigned to another staff member. Please choose a unique PIN.'
          );
        }
      }

      const defaults = getDefaultPermissionsForRole(input.role);
      const mergedPermissions: UserPermissions = {
        ...defaults,
        ...(input.permissions || {})
      };
      if (input.role === 'Admin') {
        for (const key of ALL_PERMISSION_KEYS) mergedPermissions[key] = true;
      }

      const now = nowIso();
      const info = this.db.raw
        .prepare(
          `INSERT INTO users (
            username, full_name, role, password_hash, pin_hash, pin_lookup_digest,
            permissions_json, is_active, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`
        )
        .run(
          username,
          fullName,
          input.role,
          password ? hashSecret(password) : null,
          pin ? hashSecret(pin) : null,
          pinDigest,
          JSON.stringify(mergedPermissions),
          now,
          now
        );

      const created = this.db.raw
        .prepare('SELECT * FROM users WHERE id = ?')
        .get(Number(info.lastInsertRowid)) as unknown as UserRow;
      return toUserDto(created);
    });
  }

  updateUser(input: UpdateUserInput, actingUserId: number): UserDTO {
    return this.db.runInTransaction(() => {
      const existing = this.db.raw
        .prepare('SELECT * FROM users WHERE id = ?')
        .get(input.id) as UserRow | undefined;
      if (!existing) {
        throw new PosAppError('application', 'User account not found.');
      }

      const nextUsername =
        input.username !== undefined ? this.validateUsername(input.username) : existing.username;
      if (nextUsername.toLowerCase() !== existing.username.toLowerCase()) {
        const collision = this.db.raw
          .prepare('SELECT id FROM users WHERE username = ? COLLATE NOCASE AND id != ?')
          .get(nextUsername, input.id);
        if (collision) {
          throw new PosAppError('application', `Username "${nextUsername}" is already in use.`);
        }
      }

      const nextFullName =
        input.fullName !== undefined ? input.fullName.trim() : existing.full_name;
      if (!nextFullName) {
        throw new PosAppError('application', 'Full name cannot be empty.');
      }

      const nextRole = input.role ?? existing.role;
      const nextIsActive = input.isActive !== undefined ? (input.isActive ? 1 : 0) : existing.is_active;

      if (existing.role === 'Admin' && (nextRole !== 'Admin' || nextIsActive === 0)) {
        const otherActiveAdmins = (
          this.db.raw
            .prepare(
              "SELECT COUNT(*) as cnt FROM users WHERE role = 'Admin' AND is_active = 1 AND id != ?"
            )
            .get(input.id) as { cnt: number }
        ).cnt;
        if (otherActiveAdmins === 0) {
          throw new PosAppError(
            'application',
            'At least one active Admin account must remain in the system.'
          );
        }
      }

      if (input.id === actingUserId && nextIsActive === 0) {
        throw new PosAppError('application', 'You cannot deactivate your own active session account.');
      }

      let nextPasswordHash = existing.password_hash;
      if (input.password !== undefined && input.password.trim() !== '') {
        nextPasswordHash = hashSecret(this.validatePassword(input.password));
      }

      let nextPinHash = existing.pin_hash;
      let nextPinDigest = existing.pin_lookup_digest;
      if (input.pin === null) {
        nextPinHash = null;
        nextPinDigest = null;
      } else if (input.pin !== undefined && input.pin.trim() !== '') {
        const cleanedPin = this.validatePin(input.pin);
        const hmacKey = this.db.getPinHmacKey();
        const digest = computePinDigest(cleanedPin, hmacKey);
        const collision = this.db.raw
          .prepare('SELECT id FROM users WHERE pin_lookup_digest = ? AND id != ?')
          .get(digest, input.id);
        if (collision) {
          throw new PosAppError(
            'application',
            'This PIN is already assigned to another staff member.'
          );
        }
        nextPinHash = hashSecret(cleanedPin);
        nextPinDigest = digest;
      }

      if (!nextPasswordHash && !nextPinHash) {
        throw new PosAppError(
          'application',
          'Account must retain either a password or a PIN for authentication.'
        );
      }

      const currentPerms = normalizePermissions(existing.role, existing.permissions_json);
      let nextPerms: UserPermissions;
      if (input.role && input.role !== existing.role && !input.permissions) {
        nextPerms = getDefaultPermissionsForRole(nextRole);
      } else {
        nextPerms = {
          ...currentPerms,
          ...(input.permissions || {})
        };
      }
      if (nextRole === 'Admin') {
        for (const key of ALL_PERMISSION_KEYS) nextPerms[key] = true;
      }

      const now = nowIso();
      this.db.raw
        .prepare(
          `UPDATE users
           SET username = ?, full_name = ?, role = ?, password_hash = ?, pin_hash = ?,
               pin_lookup_digest = ?, permissions_json = ?, is_active = ?, updated_at = ?
           WHERE id = ?`
        )
        .run(
          nextUsername,
          nextFullName,
          nextRole,
          nextPasswordHash,
          nextPinHash,
          nextPinDigest,
          JSON.stringify(nextPerms),
          nextIsActive,
          now,
          input.id
        );

      const updated = this.db.raw
        .prepare('SELECT * FROM users WHERE id = ?')
        .get(input.id) as unknown as UserRow;
      return toUserDto(updated);
    });
  }

  deleteUser(userId: number, actingUserId: number): void {
    if (userId === actingUserId) {
      throw new PosAppError('application', 'You cannot delete the currently signed-in account.');
    }

    this.db.runInTransaction(() => {
      const existing = this.db.raw
        .prepare('SELECT * FROM users WHERE id = ?')
        .get(userId) as UserRow | undefined;
      if (!existing) {
        throw new PosAppError('application', 'User account not found.');
      }

      if (existing.role === 'Admin') {
        const otherAdmins = (
          this.db.raw
            .prepare("SELECT COUNT(*) as cnt FROM users WHERE role = 'Admin' AND id != ?")
            .get(userId) as { cnt: number }
        ).cnt;
        if (otherAdmins === 0) {
          throw new PosAppError('application', 'Cannot delete the only Admin account.');
        }
      }

      const hasHistory = (
        this.db.raw
          .prepare(
            `SELECT (
              (SELECT COUNT(*) FROM orders WHERE created_by = ?) +
              (SELECT COUNT(*) FROM payments WHERE confirmed_by = ?) +
              (SELECT COUNT(*) FROM cash_sessions WHERE opened_by = ? OR closed_by = ?)
            ) as cnt`
          )
          .get(userId, userId, userId, userId) as { cnt: number }
      ).cnt;

      if (hasHistory > 0) {
        // Deactivate cleanly if referenced by historical transactions to preserve audit integrity
        // OR wait: requirement says "Admin can delete staff accounts" - let's check if FK blocks hard delete!
        // If user has orders, FK on orders(created_by) would fail hard delete unless deactivated or reassigned.
        // Wait: let's check! If we soft-deactivate vs hard-delete: if no orders exist, hard DELETE; if referenced by orders, throw clear error OR allow reassign/deactivate!
        throw new PosAppError(
          'application',
          'This staff account has recorded orders or payments. Deactivate the account instead of deleting it to preserve sales records.'
        );
      }

      this.db.raw.prepare('DELETE FROM users WHERE id = ?').run(userId);
    });
  }
}
