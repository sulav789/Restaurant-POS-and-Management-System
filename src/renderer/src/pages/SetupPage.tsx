import { useState, type FormEvent } from 'react';
import { Store, ShieldCheck } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { ErrorBanner } from '../components/ErrorBanner';

export function SetupPage() {
  const { refreshBootstrap, reportError, errorAlert, clearError } = useApp();
  const [restaurantName, setRestaurantName] = useState('Himalayan Kitchen');
  const [username, setUsername] = useState('admin');
  const [fullName, setFullName] = useState('Owner');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [pin, setPin] = useState('');
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    clearError();

    if (password && password !== confirmPassword) {
      reportError(new Error('Passwords do not match.'));
      return;
    }

    setSubmitting(true);
    try {
      await window.posApi.auth.completeInitialSetup({
        restaurantName,
        username,
        fullName,
        password: password || undefined,
        pin: pin || undefined
      });
      await refreshBootstrap();
    } catch (err) {
      reportError(err);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="auth-screen">
      <div className="auth-card">
        <div className="row-between" style={{ marginBottom: 14 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <Store size={26} style={{ color: 'var(--accent)' }} />
            <div>
              <h1 style={{ margin: 0, fontSize: '1.2rem' }}>Initial POS Setup</h1>
              <div className="muted">Single-device offline installation</div>
            </div>
          </div>
          <ShieldCheck size={22} style={{ color: 'var(--success)' }} />
        </div>

        <ErrorBanner error={errorAlert} onDismiss={clearError} />

        <p className="muted" style={{ marginTop: 0 }}>
          Create the primary Admin account to unlock your Restaurant POS. Sample menu items and tables
          will be initialized in your local database and can be customized anytime.
        </p>

        <form onSubmit={handleSubmit} className="stack-sm">
          <div className="field">
            <label htmlFor="setup-restaurant">Restaurant Name</label>
            <input
              id="setup-restaurant"
              className="input"
              value={restaurantName}
              onChange={(e) => setRestaurantName(e.target.value)}
              required
            />
          </div>

          <div className="grid-2">
            <div className="field">
              <label htmlFor="setup-username">Admin Username</label>
              <input
                id="setup-username"
                className="input"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                required
                autoFocus
              />
            </div>

            <div className="field">
              <label htmlFor="setup-fullname">Owner / Admin Name</label>
              <input
                id="setup-fullname"
                className="input"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                required
              />
            </div>
          </div>

          <div className="grid-2">
            <div className="field">
              <label htmlFor="setup-password">Password (Optional if PIN set)</label>
              <input
                id="setup-password"
                type="password"
                className="input"
                placeholder="Min 4 characters"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </div>

            <div className="field">
              <label htmlFor="setup-confirm">Confirm Password</label>
              <input
                id="setup-confirm"
                type="password"
                className="input"
                placeholder="Re-enter password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
              />
            </div>
          </div>

          <div className="field">
            <label htmlFor="setup-pin">Quick Login PIN (4–6 numeric digits)</label>
            <input
              id="setup-pin"
              type="password"
              inputMode="numeric"
              maxLength={6}
              className="input"
              placeholder="e.g. 1234"
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
            />
          </div>

          <button
            type="submit"
            className="btn btn-primary btn-lg"
            style={{ marginTop: 8 }}
            disabled={submitting}
          >
            {submitting ? 'Initializing Local Database...' : 'Complete Initial Setup'}
          </button>
        </form>
      </div>
    </div>
  );
}
