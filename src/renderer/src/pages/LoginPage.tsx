import { useState, type FormEvent } from 'react';
import { Delete, KeyRound, Moon, Sun, UserCheck } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { ErrorBanner } from '../components/ErrorBanner';

export function LoginPage() {
  const { settings, setUserSession, reportError, errorAlert, clearError, toggleTheme } = useApp();
  const [mode, setMode] = useState<'pin' | 'password'>('pin');
  const [pin, setPin] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);

  async function submitPin(currentPin: string) {
    if (currentPin.length < 4) {
      reportError(new Error('Enter a 4 to 6 digit staff PIN.'));
      return;
    }
    clearError();
    setBusy(true);
    try {
      const user = await window.posApi.auth.loginWithPin(currentPin);
      setUserSession(user);
    } catch (err) {
      reportError(err);
      setPin('');
    } finally {
      setBusy(false);
    }
  }

  async function handlePasswordLogin(e: FormEvent) {
    e.preventDefault();
    clearError();
    setBusy(true);
    try {
      const user = await window.posApi.auth.loginWithPassword(username, password);
      setUserSession(user);
    } catch (err) {
      reportError(err);
    } finally {
      setBusy(false);
    }
  }

  function pressDigit(d: string) {
    if (pin.length >= 6 || busy) return;
    setPin((prev) => prev + d);
  }

  return (
    <div className="auth-screen">
      <div className="auth-card">
        <div className="row-between" style={{ marginBottom: 14 }}>
          <div>
            <h1 style={{ margin: 0, fontSize: '1.22rem' }}>
              {settings?.restaurantName || 'Restaurant POS'}
            </h1>
            <div className="muted">Offline Staff Sign-In</div>
          </div>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => void toggleTheme()}
            title="Toggle Light / Dark mode"
          >
            {settings?.themeMode === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
          </button>
        </div>

        <ErrorBanner error={errorAlert} onDismiss={clearError} />

        <div className="grid-2" style={{ marginBottom: 16 }}>
          <button
            type="button"
            className={`btn ${mode === 'pin' ? 'btn-primary' : ''}`}
            onClick={() => {
              clearError();
              setMode('pin');
            }}
          >
            <KeyRound size={16} />
            Quick PIN
          </button>
          <button
            type="button"
            className={`btn ${mode === 'password' ? 'btn-primary' : ''}`}
            onClick={() => {
              clearError();
              setMode('password');
            }}
          >
            <UserCheck size={16} />
            Username &amp; Password
          </button>
        </div>

        {mode === 'pin' ? (
          <div className="stack-sm">
            <div className="field">
              <label htmlFor="pin-input">Enter Staff PIN (4–6 digits)</label>
              <input
                id="pin-input"
                type="password"
                inputMode="numeric"
                maxLength={6}
                className="input"
                style={{
                  textAlign: 'center',
                  fontSize: '1.35rem',
                  letterSpacing: '0.35em',
                  fontWeight: 700
                }}
                value={pin}
                onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void submitPin(pin);
                }}
                autoFocus
              />
            </div>

            <div className="pin-grid">
              {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((digit) => (
                <button
                  key={digit}
                  type="button"
                  className="pin-key"
                  onClick={() => pressDigit(digit)}
                >
                  {digit}
                </button>
              ))}
              <button
                type="button"
                className="pin-key"
                style={{ fontSize: '0.92rem' }}
                onClick={() => setPin('')}
              >
                Clear
              </button>
              <button type="button" className="pin-key" onClick={() => pressDigit('0')}>
                0
              </button>
              <button
                type="button"
                className="pin-key"
                aria-label="Backspace"
                onClick={() => setPin((p) => p.slice(0, -1))}
              >
                <Delete size={20} style={{ verticalAlign: 'middle' }} />
              </button>
            </div>

            <button
              type="button"
              className="btn btn-primary btn-lg"
              style={{ marginTop: 8 }}
              disabled={busy || pin.length < 4}
              onClick={() => void submitPin(pin)}
            >
              {busy ? 'Verifying...' : 'Sign In with PIN'}
            </button>
          </div>
        ) : (
          <form onSubmit={handlePasswordLogin} className="stack-sm">
            <div className="field">
              <label htmlFor="login-user">Username</label>
              <input
                id="login-user"
                className="input"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                required
                autoFocus
              />
            </div>
            <div className="field">
              <label htmlFor="login-pass">Password</label>
              <input
                id="login-pass"
                type="password"
                className="input"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
            </div>
            <button type="submit" className="btn btn-primary btn-lg" disabled={busy}>
              {busy ? 'Signing In...' : 'Sign In'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
