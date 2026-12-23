import {
  ALL_PERMISSION_KEYS,
  getDefaultPermissionsForRole,
  type PermissionKey,
  type UserDTO,
  type UserPermissions,
  type UserRole
} from '../../../../../shared/types';
import { computePinDigest, hashSecret, verifySecret } from '../crypto';
import { AndroidDatabase, nowIso } from '../database';
import { PosAppError } from '../errors';
import { seedInitialDemoDataAndroid } from './seed';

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

export class AndroidAuthService {
  constructor(private readonly db: AndroidDatabase) {}

  async getSetupStatus(): Promise<{ setupCompleted: boolean; userCount: number }> {
    const settingsRow = await this.db.queryOne<{ setup_completed: number }>(
      'SELECT setup_completed FROM restaurant_settings WHERE id = 1'
    );
    const countRow = await this.db.queryOne<{ cnt: number }>('SELECT COUNT(*) as cnt FROM users');
    const userCount = Number(countRow?.cnt ?? 0);
    return {
      setupCompleted: Boolean(settingsRow?.setup_completed) && userCount > 0,
      userCount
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

  async completeInitialSetup(input: {
    restaurantName?: string;
    username: string;
    fullName?: string;
    password?: string;
    pin?: string;
  }): Promise<UserDTO> {
    const status = await this.getSetupStatus();
    if (status.setupCompleted) {
      throw new PosAppError('application', 'Initial setup has already been completed.');
    }

    const username = this.validateUsername(input.username);
    const fullName = (input.fullName ?? '').trim() || username;
    const hasPassword = Boolean(input.password && input.password.length > 0);
    const hasPin = Boolean(input.pin && input.pin.trim().length > 0);
    if (!hasPassword && !hasPin) {
      throw new PosAppError(
        'application',
        'Please provide a password or a 4-6 digit PIN for the initial Admin account.'
      );
    }

    const passwordHash = hasPassword
      ? await hashSecret(this.validatePassword(input.password!))
      : null;
    const cleanedPin = hasPin ? this.validatePin(input.pin!) : null;
    const pinHash = cleanedPin ? await hashSecret(cleanedPin) : null;
    const hmacKey = await this.db.getPinHmacKey();
    const pinDigest = cleanedPin ? await computePinDigest(cleanedPin, hmacKey) : null;
    const permissions = getDefaultPermissionsForRole('Admin');
    const now = nowIso();

    const adminId = await this.db.runInTransaction(async () => {
      const existingCount = await this.db.queryOne<{ cnt: number }>(
        'SELECT COUNT(*) as cnt FROM users'
      );
      if ((existingCount?.cnt ?? 0) > 0) {
        throw new PosAppError('application', 'An administrator account already exists.');
      }

      const info = await this.db.run(
        `INSERT INTO users (
          username, full_name, role, password_hash, pin_hash, pin_lookup_digest,
          permissions_json, is_active, created_at, updated_at
        ) VALUES (?, ?, 'Admin', ?, ?, ?, ?, 1, ?, ?)`,
        [username, fullName, passwordHash, pinHash, pinDigest, JSON.stringify(permissions), now, now]
      );

      const restName = (input.restaurantName ?? '').trim() || 'Himalayan Kitchen';
      await this.db.run(
        `UPDATE restaurant_settings
         SET restaurant_name = ?, setup_completed = 1, updated_at = ?
         WHERE id = 1`,
        [restName, now]
      );

      await seedInitialDemoDataAndroid(this.db, 12);
      return info.lastId;
    });

    const user = await this.getUserById(adminId);
    if (!user) throw new PosAppError('database', 'Failed to load created Admin user.');
    return user;
  }

  async loginWithPassword(username: string, password: string): Promise<UserDTO> {
    const cleaned = username.trim();
    if (!cleaned || !password) {
      throw new PosAppError('application', 'Username and password are required.');
    }
    const row = await this.db.queryOne<UserRow>('SELECT * FROM users WHERE username = ?', [cleaned]);
    if (!row || row.is_active !== 1) {
      throw new PosAppError('application', 'Invalid username or password.');
    }
    const ok = await verifySecret(password, row.password_hash);
    if (!ok) {
      throw new PosAppError('application', 'Invalid username or password.');
    }
    return toUserDto(row);
  }

  async loginWithPin(pin: string): Promise<UserDTO> {
    const cleaned = this.validatePin(pin);
    const hmacKey = await this.db.getPinHmacKey();
    const digest = await computePinDigest(cleaned, hmacKey);
    const row = await this.db.queryOne<UserRow>('SELECT * FROM users WHERE pin_lookup_digest = ?', [
      digest
    ]);
    if (!row || row.is_active !== 1) {
      throw new PosAppError('application', 'Invalid PIN code.');
    }
    const ok = await verifySecret(cleaned, row.pin_hash);
    if (!ok) {
      throw new PosAppError('application', 'Invalid PIN code.');
    }
    return toUserDto(row);
  }

  async verifyOverridePin(pin: string, requiredPermission: PermissionKey): Promise<UserDTO> {
    const cleaned = this.validatePin(pin);
    const hmacKey = await this.db.getPinHmacKey();
    const digest = await computePinDigest(cleaned, hmacKey);
    const row = await this.db.queryOne<UserRow>('SELECT * FROM users WHERE pin_lookup_digest = ?', [
      digest
    ]);
    if (!row || row.is_active !== 1 || !(await verifySecret(cleaned, row.pin_hash))) {
      throw new PosAppError('application', 'Invalid authorization PIN.');
    }
    const dto = toUserDto(row);
    if (!dto.permissions[requiredPermission]) {
      throw new PosAppError(
        'application',
        `${dto.fullName} (${dto.role}) does not have permission for this override.`
      );
    }
    return dto;
  }

  async getUserById(id: number): Promise<UserDTO | null> {
    const row = await this.db.queryOne<UserRow>('SELECT * FROM users WHERE id = ?', [id]);
    return row ? toUserDto(row) : null;
  }

  async listUsers(): Promise<UserDTO[]> {
    const rows = await this.db.queryAll<UserRow>('SELECT * FROM users ORDER BY id ASC');
    return rows.map(toUserDto);
  }

  async createUser(input: {
    username: string;
    fullName: string;
    role: UserRole;
    password?: string;
    pin?: string;
    permissions?: Partial<UserPermissions>;
  }): Promise<UserDTO> {
    const username = this.validateUsername(input.username);
    const fullName = input.fullName.trim();
    if (!fullName) {
      throw new PosAppError('application', 'Full name is required.');
    }
    const hasPassword = Boolean(input.password && input.password.length > 0);
    const hasPin = Boolean(input.pin && input.pin.trim().length > 0);
    if (!hasPassword && !hasPin) {
      throw new PosAppError('application', 'Provide at least a password or a 4-6 digit PIN.');
    }

    const passwordHash = hasPassword
      ? await hashSecret(this.validatePassword(input.password!))
      : null;
    const cleanedPin = hasPin ? this.validatePin(input.pin!) : null;
    const pinHash = cleanedPin ? await hashSecret(cleanedPin) : null;
    const hmacKey = await this.db.getPinHmacKey();
    const pinDigest = cleanedPin ? await computePinDigest(cleanedPin, hmacKey) : null;

    const defaults = getDefaultPermissionsForRole(input.role);
    const permissions: UserPermissions = { ...defaults, ...(input.permissions ?? {}) };
    if (input.role === 'Admin') {
      for (const k of ALL_PERMISSION_KEYS) permissions[k] = true;
    }

    const now = nowIso();
    const id = await this.db.runInTransaction(async () => {
      const dupUser = await this.db.queryOne<{ id: number }>(
        'SELECT id FROM users WHERE username = ?',
        [username]
      );
      if (dupUser) {
        throw new PosAppError('application', `Username "${username}" is already taken.`);
      }
      if (pinDigest) {
        const dupPin = await this.db.queryOne<{ id: number }>(
          'SELECT id FROM users WHERE pin_lookup_digest = ?',
          [pinDigest]
        );
        if (dupPin) {
          throw new PosAppError(
            'application',
            'This PIN is already assigned to another staff member.'
          );
        }
      }
      const info = await this.db.run(
        `INSERT INTO users (
          username, full_name, role, password_hash, pin_hash, pin_lookup_digest,
          permissions_json, is_active, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
        [
          username,
          fullName,
          input.role,
          passwordHash,
          pinHash,
          pinDigest,
          JSON.stringify(permissions),
          now,
          now
        ]
      );
      return info.lastId;
    });

    const created = await this.getUserById(id);
    if (!created) throw new PosAppError('database', 'Failed to load created user.');
    return created;
  }

  async updateUser(
    input: {
      id: number;
      username?: string;
      fullName?: string;
      role?: UserRole;
      password?: string;
      pin?: string | null;
      permissions?: Partial<UserPermissions>;
      isActive?: boolean;
    },
    actingUserId: number
  ): Promise<UserDTO> {
    const existing = await this.db.queryOne<UserRow>('SELECT * FROM users WHERE id = ?', [input.id]);
    if (!existing) {
      throw new PosAppError('application', 'User account not found.');
    }

    const nextUsername =
      input.username !== undefined ? this.validateUsername(input.username) : existing.username;
    const nextFullName =
      input.fullName !== undefined ? input.fullName.trim() : existing.full_name;
    if (!nextFullName) {
      throw new PosAppError('application', 'Full name cannot be empty.');
    }

    const nextRole = input.role ?? existing.role;
    const nextActive = input.isActive !== undefined ? (input.isActive ? 1 : 0) : existing.is_active;

    if (existing.id === actingUserId && nextActive === 0) {
      throw new PosAppError('application', 'You cannot deactivate your own active account.');
    }

    let nextPasswordHash = existing.password_hash;
    if (input.password && input.password.length > 0) {
      nextPasswordHash = await hashSecret(this.validatePassword(input.password));
    }

    let nextPinHash = existing.pin_hash;
    let nextPinDigest = existing.pin_lookup_digest;
    if (input.pin === null) {
      nextPinHash = null;
      nextPinDigest = null;
    } else if (typeof input.pin === 'string' && input.pin.trim().length > 0) {
      const cleanedPin = this.validatePin(input.pin);
      const hmacKey = await this.db.getPinHmacKey();
      const digest = await computePinDigest(cleanedPin, hmacKey);
      const dupPin = await this.db.queryOne<{ id: number }>(
        'SELECT id FROM users WHERE pin_lookup_digest = ? AND id != ?',
        [digest, input.id]
      );
      if (dupPin) {
        throw new PosAppError(
          'application',
          'This PIN is already assigned to another staff member.'
        );
      }
      nextPinHash = await hashSecret(cleanedPin);
      nextPinDigest = digest;
    }

    if (!nextPasswordHash && !nextPinHash) {
      throw new PosAppError('application', 'User must have at least a password or a PIN.');
    }

    const currentPerms = normalizePermissions(existing.role, existing.permissions_json);
    const nextPerms: UserPermissions =
      input.role && input.role !== existing.role && !input.permissions
        ? getDefaultPermissionsForRole(nextRole)
        : { ...currentPerms, ...(input.permissions ?? {}) };
    if (nextRole === 'Admin') {
      for (const k of ALL_PERMISSION_KEYS) nextPerms[k] = true;
    }

    await this.db.runInTransaction(async () => {
      if (nextUsername.toLowerCase() !== existing.username.toLowerCase()) {
        const dup = await this.db.queryOne<{ id: number }>(
          'SELECT id FROM users WHERE username = ? AND id != ?',
          [nextUsername, input.id]
        );
        if (dup) {
          throw new PosAppError('application', `Username "${nextUsername}" is already taken.`);
        }
      }

      if (existing.role === 'Admin' && (nextRole !== 'Admin' || nextActive === 0)) {
        const activeAdminCount = await this.db.queryOne<{ cnt: number }>(
          "SELECT COUNT(*) as cnt FROM users WHERE role = 'Admin' AND is_active = 1 AND id != ?",
          [input.id]
        );
        if ((activeAdminCount?.cnt ?? 0) === 0) {
          throw new PosAppError(
            'application',
            'At least one active Admin account must remain in the system.'
          );
        }
      }

      await this.db.run(
        `UPDATE users
         SET username = ?, full_name = ?, role = ?, password_hash = ?, pin_hash = ?,
             pin_lookup_digest = ?, permissions_json = ?, is_active = ?, updated_at = ?
         WHERE id = ?`,
        [
          nextUsername,
          nextFullName,
          nextRole,
          nextPasswordHash,
          nextPinHash,
          nextPinDigest,
          JSON.stringify(nextPerms),
          nextActive,
          nowIso(),
          input.id
        ]
      );
    });

    const updated = await this.getUserById(input.id);
    if (!updated) throw new PosAppError('database', 'Failed to load updated user.');
    return updated;
  }

  async deleteUser(userId: number, actingUserId: number): Promise<void> {
    if (userId === actingUserId) {
      throw new PosAppError('application', 'You cannot delete your own account while signed in.');
    }

    await this.db.runInTransaction(async () => {
      const target = await this.db.queryOne<UserRow>('SELECT * FROM users WHERE id = ?', [userId]);
      if (!target) {
        throw new PosAppError('application', 'User not found.');
      }
      if (target.role === 'Admin') {
        const otherAdmins = await this.db.queryOne<{ cnt: number }>(
          "SELECT COUNT(*) as cnt FROM users WHERE role = 'Admin' AND is_active = 1 AND id != ?",
          [userId]
        );
        if ((otherAdmins?.cnt ?? 0) === 0) {
          throw new PosAppError('application', 'Cannot delete the only active Admin account.');
        }
      }
      const orderRef = await this.db.queryOne<{ cnt: number }>(
        'SELECT COUNT(*) as cnt FROM orders WHERE created_by = ?',
        [userId]
      );
      if ((orderRef?.cnt ?? 0) > 0) {
        await this.db.run('UPDATE users SET is_active = 0, updated_at = ? WHERE id = ?', [
          nowIso(),
          userId
        ]);
      } else {
        await this.db.run('DELETE FROM users WHERE id = ?', [userId]);
      }
    });
  }
}
