import React, { useState } from 'react';
import { ArrowRight, Building2, FileText, FolderKanban, Lock, ShieldCheck } from 'lucide-react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { Brand } from '../App.jsx';
import { request, useSession } from '../services.jsx';
import { Button, Feedback, Heading, Panel, useAction } from '../ui.jsx';

const titles = {
  login: 'Sign in to ProjectSight',
  register: 'Create an account',
  forgot: 'Reset your password',
  reset: 'Set a new password'
};

export function Auth({ mode }) {
  const { user, setUser, sessionExpired, setSessionExpired } = useSession();
  const action = useAction();
  const demo = useAction();
  const navigate = useNavigate();
  const [query] = useSearchParams();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [token, setToken] = useState('');

  if (user) return <Navigate to="/" replace />;

  const recover = mode === 'forgot';
  const reset = mode === 'reset';
  const register = mode === 'register';

  async function submit(e) {
    e.preventDefault();
    const result = await action.run(
      () =>
        request(
          'post',
          '/auth/' + mode,
          reset ? { password, token: query.get('token') } : recover ? { email } : { name, email, password }
        ),
      recover
        ? 'If the account exists, a reset link has been generated.'
        : reset
          ? 'Password updated. Sign in with your new password.'
          : 'Signed in'
    );
    if (!result.ok) return;
    if (recover) {
      setToken(result.result?.resetToken ?? '');
    } else if (reset) {
      navigate('/login');
    } else {
      setSessionExpired(false);
      setUser(result.result);
    }
  }

  return (
    <div className="auth">
      <div className="auth-side">
        <Link to="/product" aria-label="View ProjectSight product overview">
          <Brand />
        </Link>
        <div className="auth-intro">
          <div className="blueprint" aria-hidden="true">
            <Building2 size={96} strokeWidth={0.85} />
          </div>
          <h1>
            Tender &amp; contract
            <br />
            intelligence.
          </h1>
          <p>Manage tender documents, build exact minor-unit estimates, and track awarded projects in one workspace.</p>
          <div className="auth-features">
            <span>
              <FileText size={16} aria-hidden="true" />
              Tender management
            </span>
            <span>
              <ShieldCheck size={16} aria-hidden="true" />
              Compliance review
            </span>
            <span>
              <FolderKanban size={16} aria-hidden="true" />
              Project delivery
            </span>
          </div>
        </div>
        <small>Shahzad Khan Govt. Contractor &amp; Interior Decorator</small>
      </div>

      <main id="main-content" className="auth-main">
        <div className="auth-card">
          <h1>{titles[mode]}</h1>
          <p>
            {mode === 'login'
              ? 'Enter your credentials to open your workspace.'
              : register
                ? 'Set up your contractor workspace.'
                : recover
                  ? 'Enter the email address on your account.'
                  : 'Choose a password with 8 to 72 UTF-8 bytes.'}
          </p>

          {mode === 'login' && sessionExpired && (
            <div className="message warn" role="status">
              Your session has expired. Please sign in again.
            </div>
          )}

          <form key={mode} onSubmit={submit}>
            {register && (
              <label htmlFor="auth-name">
                <span>Full name</span>
                <input
                  id="auth-name"
                  autoComplete="name"
                  value={name}
                  onChange={e => setName(e.target.value)}
                  required
                  maxLength={250}
                />
              </label>
            )}
            {!reset && (
              <label htmlFor="auth-email">
                <span>Email address</span>
                <input
                  id="auth-email"
                  autoComplete="email"
                  type="email"
                  placeholder="you@company.in"
                  value={email}
                  onChange={e => setEmail(e.target.value)}
                  required
                />
              </label>
            )}
            {!recover && (
              <label htmlFor="auth-password">
                <span>Password</span>
                <input
                  id="auth-password"
                  autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                  type="password"
                  required
                  minLength={mode === 'login' ? 1 : 8}
                  maxLength={72}
                  value={password}
                  onChange={e => setPassword(e.target.value)}
                />
                {!mode.startsWith('login') && <span className="field-hint">Use 8–72 characters (max 72 UTF-8 bytes).</span>}
              </label>
            )}
            {mode === 'login' && (
              <Link className="forgot" to="/forgot">
                Forgot password?
              </Link>
            )}
            <Feedback action={action} />
            {token && recover && (
              <Link className="message info" to={'/reset?token=' + token}>
                Open local development reset link
              </Link>
            )}
            <Button className="block" type="submit" disabled={action.busy}>
              {action.busy
                ? 'Please wait…'
                : mode === 'login'
                  ? 'Sign in'
                  : register
                    ? 'Create account'
                    : recover
                      ? 'Request reset link'
                      : 'Update password'}
              <ArrowRight size={16} aria-hidden="true" />
            </Button>
          </form>

          {mode === 'login' ? (
            <>
              <div className="divider" />
              <Button
                className="block"
                variant="secondary"
                disabled={demo.busy}
                onClick={async () => {
                  const result = await demo.run(() => request('post', '/auth/demo'), '');
                  if (result.ok) {
                    setSessionExpired(false);
                    setUser(result.result);
                  }
                }}
              >
                {demo.busy ? 'Opening demo…' : 'Explore demo workspace'}
              </Button>
              <Feedback action={demo} />
              <p className="auth-bottom">
                New to ProjectSight? <Link to="/register">Create an account</Link>
              </p>
              <p className="auth-bottom">
                <Link to="/product">Product overview</Link>
              </p>
            </>
          ) : (
            <p className="auth-bottom">
              <Link to="/login">Back to sign in</Link>
            </p>
          )}
        </div>
      </main>
    </div>
  );
}

export function Account({ settings = false }) {
  const { user, setUser } = useSession();
  const [form, setForm] = useState(user);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const profileAction = useAction();
  const passwordAction = useAction();
  const set = (key, value) => setForm({ ...form, [key]: value });

  return (
    <>
      <Heading
        title={settings ? 'Workspace settings' : 'Your profile'}
        description={
          settings ? 'Manage your workspace alerts and account details.' : 'Update your name, organization, and security credentials.'
        }
      />
      <div className="stack compact-panel">
        <Panel title={settings ? 'Notification preferences' : 'Account details'}>
          <form
            className="section-body"
            onSubmit={e => {
              e.preventDefault();
              profileAction.run(async () =>
                setUser(
                  await request('put', '/auth/me', {
                    name: form.name,
                    organization: form.organization,
                    alerts: form.alerts
                  })
                )
              );
            }}
          >
            <div className="fields">
              {settings ? (
                <label className="check wide" htmlFor="setting-alerts">
                  <input
                    id="setting-alerts"
                    type="checkbox"
                    checked={Boolean(form.alerts)}
                    onChange={e => set('alerts', e.target.checked)}
                  />
                  Show tender deadline, compliance, risk, and project alerts
                </label>
              ) : (
                <>
                  <label htmlFor="profile-name">
                    <span>Full name</span>
                    <input
                      id="profile-name"
                      required
                      maxLength={250}
                      value={form.name}
                      onChange={e => set('name', e.target.value)}
                    />
                  </label>
                  <label htmlFor="profile-email">
                    <span>Email address</span>
                    <input id="profile-email" readOnly value={form.email} />
                  </label>
                </>
              )}
              <label htmlFor="profile-org" className="wide">
                <span>Organization</span>
                <input
                  id="profile-org"
                  maxLength={250}
                  value={form.organization}
                  onChange={e => set('organization', e.target.value)}
                />
              </label>
            </div>
            <Feedback action={profileAction} />
            <div className="actions">
              <Button type="submit" disabled={profileAction.busy}>
                {profileAction.busy ? 'Saving…' : 'Save changes'}
              </Button>
            </div>
          </form>
        </Panel>

        {!user.demo && (
          <Panel
            title="Change password"
            aside={<Lock size={16} aria-hidden="true" />}
          >
            <form
              className="section-body"
              onSubmit={async e => {
                e.preventDefault();
                const res = await passwordAction.run(
                  () => request('post', '/auth/change-password', { currentPassword, newPassword }),
                  'Password updated. All other sessions have been signed out.'
                );
                if (res.ok) {
                  setCurrentPassword('');
                  setNewPassword('');
                }
              }}
            >
              <div className="fields">
                <label htmlFor="curr-pw">
                  <span>Current password</span>
                  <input
                    id="curr-pw"
                    type="password"
                    autoComplete="current-password"
                    required
                    maxLength={72}
                    value={currentPassword}
                    onChange={e => setCurrentPassword(e.target.value)}
                  />
                </label>
                <label htmlFor="new-pw">
                  <span>New password</span>
                  <input
                    id="new-pw"
                    type="password"
                    autoComplete="new-password"
                    required
                    minLength={8}
                    maxLength={72}
                    value={newPassword}
                    onChange={e => setNewPassword(e.target.value)}
                  />
                </label>
              </div>
              <Feedback action={passwordAction} />
              <div className="actions">
                <Button type="submit" disabled={passwordAction.busy}>
                  {passwordAction.busy ? 'Updating…' : 'Update password'}
                </Button>
              </div>
            </form>
          </Panel>
        )}

        {user.demo && (
          <div className="message info" role="status">
            You are viewing an isolated synthetic demo workspace. Password changes are disabled for demo accounts.
          </div>
        )}
      </div>
    </>
  );
}
