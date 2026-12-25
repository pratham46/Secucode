import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth, useSession } from '../../auth/AuthContext';
import { applyTheme, loadTheme, type ThemeChoice } from '../../theme/theme';
import { Button, Card, InfoBar, TextField } from '../../ui';
import { secretOf, SecretField, textOf, useForm } from '../admin/form';
import '../admin/admin.css';

const CHOICES: { value: ThemeChoice; label: string }[] = [
  { value: 'system', label: 'Use system setting' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
];

export function SettingsPage() {
  const { logout } = useAuth();
  const session = useSession();
  const navigate = useNavigate();
  const [theme, setTheme] = useState(loadTheme);
  const [busy, setBusy] = useState(false);

  function choose(choice: ThemeChoice) {
    setTheme(choice);
    applyTheme(choice);
  }

  async function signOut() {
    setBusy(true);
    await logout();
    navigate('/login', { replace: true });
  }

  return (
    <>
      <h1 className="title">Settings</h1>
      <div className="settings">
        <div className="stack">
          <Card className="stack">
            <h2 className="subtitle">Account</h2>
            <p>{session.user.fullName} <span className="secondary">({session.user.username}{session.roleNames && `, ${session.roleNames}`})</span></p>
            <div><Button onClick={signOut} busy={busy}>Sign out</Button></div>
          </Card>
          <Card className="stack">
            <h2 className="subtitle">Appearance</h2>
            <fieldset className="stack" style={{ border: 0, padding: 0, margin: 0, gap: 8 }}>
              <legend className="sr-only">Theme</legend>
              {CHOICES.map(c => (
                <label key={c.value} className="check">
                  <input type="radio" name="theme" value={c.value} checked={theme === c.value} onChange={() => choose(c.value)} />
                  <span>{c.label}</span>
                </label>
              ))}
            </fieldset>
          </Card>
        </div>
        <div className="stack">
          <SecretCard what="password" about="Changing it signs you out everywhere else." />
          {session.isStudent && <SecretCard what="PIN" about="You type it to start an exam." />}
        </div>
      </div>
    </>
  );
}

function SecretCard({ what, about }: { what: 'password' | 'PIN'; about: string }) {
  const { api } = useAuth();
  const [changed, setChanged] = useState(0); // a new key empties the fields
  const pin = what === 'PIN';
  const field = pin ? 'newPin' : 'newPassword';
  const form = useForm(async d => {
    const current = secretOf(d, 'currentPassword');
    if (pin) await api.post('/api/auth/change-pin', { currentPassword: current, newPin: textOf(d, field) });
    else await api.changePassword(current, secretOf(d, field));
    setChanged(n => n + 1);
  });
  return (
    <Card>
      <form className="stack" key={changed} onSubmit={form.onSubmit}>
        <h2 className="subtitle">Change {what}</h2>
        <p className="secondary">{about}</p>
        <TextField name="currentPassword" label="Current password" type="password" autoComplete="current-password" required error={form.error('currentPassword')} />
        <SecretField pin={pin} name={field} label={`New ${what}`} hint={pin ? '4 to 6 digits.' : 'At least 6 characters.'} error={form.error(field)} />
        {form.bar}
        {changed > 0 && !form.bar && !form.busy && !form.error('currentPassword') && !form.error(field) && <InfoBar kind="success" title={pin ? 'PIN changed.' : 'Password changed.'}>{pin ? '' : 'You are signed out everywhere else.'}</InfoBar>}
        <div><Button type="submit" busy={form.busy}>Change {what}</Button></div>
      </form>
    </Card>
  );
}
