import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { DatabaseBackup, FolderOpen, HardDriveDownload, RotateCcw } from 'lucide-react';
import type { BackupRecordDTO } from '../../../shared/types';
import { useApp } from '../context/AppContext';
import { ModalDialog } from '../components/ModalDialog';

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function BackupPage() {
  const { refreshBootstrap, reportError } = useApp();
  const [backups, setBackups] = useState<BackupRecordDTO[]>([]);
  const [busy, setBusy] = useState(false);
  const [confirmRestorePath, setConfirmRestorePath] = useState<string | null>(null);
  const [restoreFromFilePrompt, setRestoreFromFilePrompt] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  async function loadBackups() {
    try {
      const list = await window.posApi.backup.list();
      setBackups(list);
    } catch (err) {
      reportError(err, 'storage');
    }
  }

  useEffect(() => {
    void loadBackups();
  }, []);

  async function handleManualSaveAs() {
    setBusy(true);
    try {
      await window.posApi.backup.createManual();
      await loadBackups();
    } catch (err) {
      reportError(err, 'storage');
    } finally {
      setBusy(false);
    }
  }

  async function handleQuickBackup() {
    setBusy(true);
    try {
      await window.posApi.backup.createAutoNow();
      await loadBackups();
    } catch (err) {
      reportError(err, 'storage');
    } finally {
      setBusy(false);
    }
  }

  async function handleConfirmedRestore() {
    if (!confirmRestorePath && window.posApi.backup.restoreFromContent) {
      setRestoreFromFilePrompt(false);
      fileInputRef.current?.click();
      return;
    }
    setBusy(true);
    try {
      const target = confirmRestorePath ?? undefined;
      setConfirmRestorePath(null);
      setRestoreFromFilePrompt(false);
      const res = await window.posApi.backup.restore(target);
      if (res) {
        await refreshBootstrap();
        await loadBackups();
      }
    } catch (err) {
      reportError(err, 'database');
    } finally {
      setBusy(false);
    }
  }

  async function handleMobileFilePicked(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !window.posApi.backup.restoreFromContent) return;
    setBusy(true);
    try {
      const text = await file.text();
      const ok = await window.posApi.backup.restoreFromContent(text, file.name);
      if (ok) {
        await refreshBootstrap();
        await loadBackups();
      }
    } catch (err) {
      reportError(err, 'database');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="stack-md">
      <input
        ref={fileInputRef}
        type="file"
        accept=".json,.posbackup,application/json"
        style={{ display: 'none' }}
        onChange={(e) => void handleMobileFilePicked(e)}
      />
      <div className="card">
        <div className="row-between">
          <div>
            <h3 className="card-title" style={{ margin: 0 }}>
              Local Backup &amp; Restore
            </h3>
            <div className="muted">
              Automatic daily backups run locally. Every backup includes orders, payments, menu,
              categories, users, settings, and reports.
            </div>
          </div>

          <div className="row-wrap">
            <button
              type="button"
              className="btn"
              disabled={busy}
              onClick={() => void handleQuickBackup()}
            >
              <DatabaseBackup size={16} />
              Create Quick Backup
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={busy}
              onClick={() => void handleManualSaveAs()}
            >
              <HardDriveDownload size={16} />
              Save Backup As...
            </button>
            <button
              type="button"
              className="btn btn-danger"
              disabled={busy}
              onClick={() => setRestoreFromFilePrompt(true)}
            >
              <FolderOpen size={16} />
              Restore From File...
            </button>
          </div>
        </div>
      </div>

      <div className="card">
        <h3 className="card-title">Recorded Local Backups</h3>
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Type</th>
                <th>Created At</th>
                <th>Size</th>
                <th>SHA-256 Checksum</th>
                <th>File Path</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {backups.length === 0 ? (
                <tr>
                  <td colSpan={6} className="muted" style={{ textAlign: 'center', padding: 18 }}>
                    No local backups recorded yet.
                  </td>
                </tr>
              ) : (
                backups.map((b) => (
                  <tr key={b.id}>
                    <td>
                      <span
                        className={`badge ${
                          b.backupType === 'auto'
                            ? 'badge-info'
                            : b.backupType === 'pre_restore'
                              ? 'badge-warning'
                              : 'badge-success'
                        }`}
                      >
                        {b.backupType}
                      </span>
                    </td>
                    <td style={{ fontSize: '0.82rem' }}>
                      {new Date(b.createdAt).toLocaleString()}
                    </td>
                    <td className="num">{formatBytes(b.fileSizeBytes)}</td>
                    <td className="num" style={{ fontSize: '0.75rem' }}>
                      {b.checksumSha256.slice(0, 14)}...
                    </td>
                    <td style={{ fontSize: '0.78rem', maxWidth: 280, wordBreak: 'break-all' }}>
                      {b.filePath}
                    </td>
                    <td>
                      <button
                        type="button"
                        className="btn btn-sm"
                        disabled={busy}
                        onClick={() => setConfirmRestorePath(b.filePath)}
                      >
                        <RotateCcw size={13} />
                        Restore
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Explicit Confirmation Dialog Before Replacing Existing Data */}
      <ModalDialog
        open={Boolean(confirmRestorePath) || restoreFromFilePrompt}
        title="Confirm Database Restoration"
        onClose={() => {
          setConfirmRestorePath(null);
          setRestoreFromFilePrompt(false);
        }}
        footer={
          <>
            <button
              type="button"
              className="btn"
              onClick={() => {
                setConfirmRestorePath(null);
                setRestoreFromFilePrompt(false);
              }}
            >
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-danger"
              disabled={busy}
              onClick={() => void handleConfirmedRestore()}
            >
              {busy ? 'Restoring...' : 'Yes, Verify & Restore Data'}
            </button>
          </>
        }
      >
        <div className="stack-sm">
          <p style={{ margin: 0 }}>
            Restoring from a backup replaces the current active database with the selected backup
            snapshot.
          </p>
          <p className="muted" style={{ margin: 0 }}>
            For safety, the backup file will be verified for SQLite integrity first, and an automatic{' '}
            <strong>pre-restore snapshot</strong> of your current data will be saved before
            restoration.
          </p>
          {confirmRestorePath ? (
            <div className="card" style={{ padding: 10, fontSize: '0.82rem', wordBreak: 'break-all' }}>
              Target File: {confirmRestorePath}
            </div>
          ) : null}
        </div>
      </ModalDialog>
    </div>
  );
}
