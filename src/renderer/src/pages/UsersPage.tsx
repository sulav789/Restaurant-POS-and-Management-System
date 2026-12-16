import { useEffect, useState } from 'react';
import { Edit2, Plus, Trash2 } from 'lucide-react';
import {
  ALL_PERMISSION_KEYS,
  PERMISSION_LABELS,
  getDefaultPermissionsForRole,
  type UserDTO,
  type UserPermissions,
  type UserRole
} from '../../../shared/types';
import { useApp } from '../context/AppContext';
import { ModalDialog } from '../components/ModalDialog';

export function UsersPage() {
  const { user: currentUser, reportError } = useApp();
  const [users, setUsers] = useState<UserDTO[]>([]);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<UserDTO | null>(null);

  const [username, setUsername] = useState('');
  const [fullName, setFullName] = useState('');
  const [role, setRole] = useState<UserRole>('Cashier');
  const [password, setPassword] = useState('');
  const [pin, setPin] = useState('');
  const [isActive, setIsActive] = useState(true);
  const [permissions, setPermissions] = useState<UserPermissions>(
    getDefaultPermissionsForRole('Cashier')
  );

  async function loadUsers() {
    try {
      const list = await window.posApi.auth.listUsers();
      setUsers(list);
    } catch (err) {
      reportError(err);
    }
  }

  useEffect(() => {
    void loadUsers();
  }, []);

  function openNew() {
    setEditing(null);
    setUsername('');
    setFullName('');
    setRole('Cashier');
    setPassword('');
    setPin('');
    setIsActive(true);
    setPermissions(getDefaultPermissionsForRole('Cashier'));
    setModalOpen(true);
  }

  function openEdit(u: UserDTO) {
    setEditing(u);
    setUsername(u.username);
    setFullName(u.fullName);
    setRole(u.role);
    setPassword('');
    setPin('');
    setIsActive(u.isActive);
    setPermissions(u.permissions);
    setModalOpen(true);
  }

  async function handleSave() {
    try {
      if (editing) {
        await window.posApi.auth.updateUser({
          id: editing.id,
          username,
          fullName,
          role,
          password: password.trim() || undefined,
          pin: pin.trim() || undefined,
          permissions,
          isActive
        });
      } else {
        await window.posApi.auth.createUser({
          username,
          fullName,
          role,
          password: password.trim() || undefined,
          pin: pin.trim() || undefined,
          permissions
        });
      }
      setModalOpen(false);
      await loadUsers();
    } catch (err) {
      reportError(err);
    }
  }

  async function handleDelete(u: UserDTO) {
    try {
      await window.posApi.auth.deleteUser(u.id);
      await loadUsers();
    } catch (err) {
      reportError(err);
    }
  }

  return (
    <div className="stack-md">
      <div className="card">
        <div className="row-between" style={{ marginBottom: 12 }}>
          <div>
            <h3 className="card-title" style={{ margin: 0 }}>
              Staff Accounts &amp; Role Permissions
            </h3>
            <div className="muted">
              Manage Admin, Manager, Cashier, and Waiter accounts, PINs, and access permissions.
            </div>
          </div>
          <button type="button" className="btn btn-primary btn-sm" onClick={openNew}>
            <Plus size={15} />
            Add Staff Account
          </button>
        </div>

        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Username</th>
                <th>Full Name</th>
                <th>Role</th>
                <th>Auth Methods</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id}>
                  <td style={{ fontWeight: 700 }}>{u.username}</td>
                  <td>{u.fullName}</td>
                  <td>
                    <span className="badge badge-info">{u.role}</span>
                  </td>
                  <td>
                    {[u.hasPassword ? 'Password' : null, u.hasPin ? 'PIN' : null]
                      .filter(Boolean)
                      .join(' + ')}
                  </td>
                  <td>
                    <span className={`badge ${u.isActive ? 'badge-success' : 'badge-danger'}`}>
                      {u.isActive ? 'Active' : 'Inactive'}
                    </span>
                  </td>
                  <td>
                    <div className="row-wrap" style={{ gap: 6 }}>
                      <button type="button" className="btn btn-sm" onClick={() => openEdit(u)}>
                        <Edit2 size={13} />
                        Edit / Permissions
                      </button>
                      {u.id !== currentUser?.id ? (
                        <button
                          type="button"
                          className="btn btn-sm btn-danger"
                          onClick={() => void handleDelete(u)}
                        >
                          <Trash2 size={13} />
                          Delete
                        </button>
                      ) : null}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <ModalDialog
        open={modalOpen}
        wide
        title={editing ? `Edit Staff: ${editing.username}` : 'Create Staff Account'}
        onClose={() => setModalOpen(false)}
        footer={
          <>
            <button type="button" className="btn" onClick={() => setModalOpen(false)}>
              Cancel
            </button>
            <button type="button" className="btn btn-primary" onClick={() => void handleSave()}>
              Save Staff Account
            </button>
          </>
        }
      >
        <div className="stack-md">
          <div className="grid-3">
            <div className="field">
              <label>Username</label>
              <input
                className="input"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                required
              />
            </div>
            <div className="field">
              <label>Full Name</label>
              <input
                className="input"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                required
              />
            </div>
            <div className="field">
              <label>Role</label>
              <select
                className="select"
                value={role}
                onChange={(e) => {
                  const nextRole = e.target.value as UserRole;
                  setRole(nextRole);
                  setPermissions(getDefaultPermissionsForRole(nextRole));
                }}
              >
                <option value="Admin">Admin</option>
                <option value="Manager">Manager</option>
                <option value="Cashier">Cashier</option>
                <option value="Waiter">Waiter</option>
              </select>
            </div>
          </div>

          <div className="grid-2">
            <div className="field">
              <label>{editing ? 'New Password (leave blank to keep)' : 'Password'}</label>
              <input
                type="password"
                className="input"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </div>
            <div className="field">
              <label>{editing ? 'Reset PIN (4–6 digits, blank to keep)' : 'Quick Login PIN (4–6 digits)'}</label>
              <input
                type="password"
                inputMode="numeric"
                maxLength={6}
                className="input"
                value={pin}
                onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
              />
            </div>
          </div>

          {editing ? (
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 600 }}>
              <input
                type="checkbox"
                checked={isActive}
                onChange={(e) => setIsActive(e.target.checked)}
              />
              Account Active
            </label>
          ) : null}

          <div className="card" style={{ padding: 12 }}>
            <strong style={{ display: 'block', marginBottom: 8 }}>Granular Permissions</strong>
            <div className="grid-2">
              {ALL_PERMISSION_KEYS.map((key) => (
                <label
                  key={key}
                  style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.84rem' }}
                >
                  <input
                    type="checkbox"
                    checked={role === 'Admin' ? true : permissions[key]}
                    disabled={role === 'Admin'}
                    onChange={(e) =>
                      setPermissions((p) => ({ ...p, [key]: e.target.checked }))
                    }
                  />
                  {PERMISSION_LABELS[key]}
                </label>
              ))}
            </div>
          </div>
        </div>
      </ModalDialog>
    </div>
  );
}
