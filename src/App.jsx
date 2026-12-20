import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  Bell,
  Building2,
  ChevronDown,
  FileText,
  FolderKanban,
  LayoutDashboard,
  LogOut,
  Menu,
  Search,
  Settings,
  UserRound,
  X
} from 'lucide-react';
import { Link, Navigate, NavLink, Outlet, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { useResource, useSession, request } from './services.jsx';
import { Button, ErrorBoundary, Feedback, useAction } from './ui.jsx';
import { Auth, Account } from './pages/Auth.jsx';
import Landing from './pages/Landing.jsx';
import Dashboard from './pages/Dashboard.jsx';
import { TenderList, TenderForm } from './pages/Tenders.jsx';
import TenderDetail from './pages/TenderDetail.jsx';
import { ActivityPage, Projects, ProjectDetail, Notifications } from './pages/Projects.jsx';
import { authModes, protectedRoutes, publicRoutes } from '../shared/routes.js';

export function Brand() {
  return (
    <div className="brand">
      <span>
        <Building2 size={20} aria-hidden="true" />
      </span>
      <div>
        Project<span>Sight</span>
        <small>CONTRACTOR WORKSPACE</small>
      </div>
    </div>
  );
}

const main = [
  ['/', 'Overview', LayoutDashboard],
  ['/tenders', 'Tenders', FileText],
  ['/projects', 'Projects', FolderKanban],
  ['/notifications', 'Notifications', Bell],
  ['/activity', 'Activity', Activity]
];

function GlobalSearch() {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [state, setState] = useState({ loading: false, data: null, error: '' });
  const wrapRef = useRef(null);

  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed) {
      setState({ loading: false, data: null, error: '' });
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => {
      setState(s => ({ ...s, loading: true, error: '' }));
      request('get', '/search?limit=5&q=' + encodeURIComponent(trimmed), undefined, { signal: controller.signal })
        .then(data => setState({ loading: false, data, error: '' }))
        .catch(err => {
          if (err?.name === 'CanceledError' || err?.code === 'ERR_CANCELED') return;
          setState({ loading: false, data: null, error: 'Search unavailable' });
        });
    }, 250);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query]);

  useEffect(() => {
    const onDocClick = e => {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) setOpen(false);
    };
    const onKey = e => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKey);
    };
  }, []);

  const results = state.data?.results;
  const groups = results
    ? [
        ['Tenders', results.tenders, r => ['/tenders/' + r.id, r.title, `${r.reference} · ${r.status}`]],
        ['Documents', results.documents, r => [`/tenders/${r.tenderId}/documents`, r.name, r.tenderTitle]],
        ['Projects', results.projects, r => ['/projects/' + r.id, r.name, `${r.client} · ${r.status}`]],
        ['Compliance', results.compliance, r => [`/tenders/${r.tenderId}/compliance`, r.name, `${r.tenderTitle} · ${r.status}`]],
        ['BOQ Items', results.boq, r => [`/tenders/${r.tenderId}/boq`, r.name, `${r.tenderTitle} · ${r.category}`]]
      ].filter(([, list]) => list?.length > 0)
    : [];

  return (
    <div className="global-search-wrap" ref={wrapRef}>
      <label className="global-search">
        <Search size={15} aria-hidden="true" />
        <input
          type="search"
          aria-label="Search workspace"
          placeholder="Search tenders, docs, projects…"
          value={query}
          onFocus={() => setOpen(true)}
          onChange={e => {
            setQuery(e.target.value);
            setOpen(true);
          }}
        />
        {query && (
          <button
            type="button"
            className="button icon"
            aria-label="Clear search"
            onClick={() => {
              setQuery('');
              setOpen(false);
            }}
          >
            <X size={14} aria-hidden="true" />
          </button>
        )}
      </label>

      {open && query.trim().length > 0 && (
        <div className="search-popover" role="region" aria-label="Search results" aria-live="polite">
          {state.loading && <p style={{ padding: 8 }}>Searching…</p>}
          {state.error && (
            <p className="message danger" role="alert">
              {state.error}
            </p>
          )}
          {!state.loading && !state.error && groups.length === 0 && (
            <p style={{ padding: 8 }}>No matches for “{query.trim()}”.</p>
          )}
          {groups.map(([groupLabel, list, mapItem]) => (
            <div className="search-group" key={groupLabel}>
              <div className="search-group-title">{groupLabel}</div>
              {list.map(item => {
                const [to, title, sub] = mapItem(item);
                return (
                  <Link
                    key={item.id}
                    to={to}
                    className="search-result"
                    onClick={() => {
                      setOpen(false);
                      setQuery('');
                    }}
                  >
                    <div>
                      <strong>{title}</strong>
                      <small>{sub}</small>
                    </div>
                  </Link>
                );
              })}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function Breadcrumbs({ pathname }) {
  const parts = pathname.split('/').filter(Boolean);
  if (parts.length === 0) {
    return (
      <>
        <span>Workspace</span>
        <span className="slash" aria-hidden="true">
          /
        </span>
        <strong>Overview</strong>
      </>
    );
  }

  const labelMap = {
    tenders: 'Tenders',
    new: 'New tender',
    edit: 'Edit',
    projects: 'Projects',
    notifications: 'Notifications',
    activity: 'Activity',
    profile: 'Profile',
    settings: 'Settings',
    documents: 'Documents',
    boq: 'BOQ',
    estimate: 'Cost estimate',
    compliance: 'Compliance',
    requirements: 'Compliance',
    risk: 'Risk',
    decision: 'Bid / no-bid',
    quotation: 'Quotation'
  };

  return (
    <>
      <Link to="/">Workspace</Link>
      {parts.map((part, idx) => {
        const isLast = idx === parts.length - 1;
        const label = labelMap[part] ?? (part.length > 20 ? 'Details' : part);
        const target = '/' + parts.slice(0, idx + 1).join('/');
        return (
          <React.Fragment key={target}>
            <span className="slash" aria-hidden="true">
              /
            </span>
            {isLast ? <strong>{label}</strong> : <Link to={target}>{label}</Link>}
          </React.Fragment>
        );
      })}
    </>
  );
}

function Shell() {
  const { user, setUser } = useSession();
  const location = useLocation();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [menu, setMenu] = useState(false);
  const menuRef = useRef(null);
  const action = useAction();
  const resource = useResource('/workspace?alerts=' + user.alerts);
  const count = resource.data?.notifications.filter(n => !n.read).length ?? 0;

  useEffect(() => {
    const onKey = e => {
      if (e.key === 'Escape') {
        setOpen(false);
        setMenu(false);
      }
    };
    const onDocClick = e => {
      if (menuRef.current && !menuRef.current.contains(e.target)) setMenu(false);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onDocClick);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onDocClick);
    };
  }, []);

  const initials = (user.name || 'U')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map(w => w[0].toUpperCase())
    .join('');

  return (
    <div className="shell">
      <a className="skip-link" href="#main-content">
        Skip to main content
      </a>
      {open && (
        <button type="button" className="overlay" aria-label="Close navigation" onClick={() => setOpen(false)} />
      )}
      <aside className={'sidebar ' + (open ? 'open' : '')} aria-label="Workspace sidebar">
        <Link to="/" onClick={() => setOpen(false)}>
          <Brand />
        </Link>
        <nav aria-label="Main navigation">
          <div className="nav-label">WORKSPACE</div>
          {main.map(([to, label, Icon]) => (
            <NavLink end={to === '/'} key={to} to={to} onClick={() => setOpen(false)}>
              <Icon size={17} aria-hidden="true" />
              <span>{label}</span>
              {label === 'Notifications' && count > 0 && <span className="nav-count">{count}</span>}
            </NavLink>
          ))}
          <div className="nav-label second">PREFERENCES</div>
          <NavLink to="/profile" onClick={() => setOpen(false)}>
            <UserRound size={17} aria-hidden="true" />
            <span>Profile</span>
          </NavLink>
          <NavLink to="/settings" onClick={() => setOpen(false)}>
            <Settings size={17} aria-hidden="true" />
            <span>Settings</span>
          </NavLink>
        </nav>
        <div className="org">
          <div className="org-icon">
            <Building2 size={16} aria-hidden="true" />
          </div>
          <div>
            <strong>{user.organization || 'My workspace'}</strong>
            <small>{user.demo ? 'Demo workspace' : 'Contractor workspace'}</small>
          </div>
        </div>
      </aside>

      <div className="app-body">
        <header className="topbar">
          <div className="crumb">
            <Button
              variant="icon"
              className="menu-toggle"
              aria-label="Open navigation"
              aria-expanded={open}
              onClick={() => setOpen(!open)}
            >
              <Menu size={20} aria-hidden="true" />
            </Button>
            <Breadcrumbs pathname={location.pathname} />
          </div>
          <GlobalSearch />
          <div className="top-actions">
            {user.demo && (
              <span className="demo-label">
                <span />
                Demo data
              </span>
            )}
            <NavLink className="bell" aria-label={`Notifications, ${count} unread`} to="/notifications">
              <Bell size={18} aria-hidden="true" />
              {count > 0 && <i aria-hidden="true" />}
            </NavLink>
            <div className="account" ref={menuRef}>
              <button
                type="button"
                className="account-trigger"
                aria-expanded={menu}
                aria-haspopup="menu"
                aria-label="Account menu"
                onClick={() => setMenu(!menu)}
              >
                <span className="avatar" aria-hidden="true">
                  {initials}
                </span>
                <ChevronDown size={14} aria-hidden="true" />
              </button>
              {menu && (
                <div className="account-menu" role="menu">
                  <div className="account-menu-head">
                    <strong>{user.name}</strong>
                    <small>{user.email}</small>
                  </div>
                  <NavLink role="menuitem" to="/profile" onClick={() => setMenu(false)}>
                    <UserRound size={15} aria-hidden="true" />
                    Profile
                  </NavLink>
                  <NavLink role="menuitem" to="/settings" onClick={() => setMenu(false)}>
                    <Settings size={15} aria-hidden="true" />
                    Settings
                  </NavLink>
                  <Button
                    role="menuitem"
                    variant="secondary"
                    disabled={action.busy}
                    onClick={() =>
                      action.run(async () => {
                        await request('post', '/auth/logout');
                        setUser(null);
                        navigate('/login', { replace: true });
                      }, '')
                    }
                  >
                    <LogOut size={15} aria-hidden="true" />
                    Sign out
                  </Button>
                  <Feedback action={action} />
                </div>
              )}
            </div>
          </div>
        </header>

        <main id="main-content" tabIndex={-1}>
          <Outlet context={resource} />
        </main>
      </div>
    </div>
  );
}

function RootEntry() {
  const { user, startup, initialize } = useSession();
  if (user === undefined) return <div className="center" role="status">Loading ProjectSight…</div>;
  if (startup) {
    return (
      <div className="center" role="alert">
        <p>{startup}</p>
        <Button onClick={initialize}>Retry</Button>
      </div>
    );
  }
  return user ? <Shell /> : <Landing />;
}

function Guard() {
  const { user, startup, initialize } = useSession();
  if (user === undefined) return <div className="center" role="status">Loading ProjectSight…</div>;
  if (startup) {
    return (
      <div className="center" role="alert">
        <p>{startup}</p>
        <Button onClick={initialize}>Retry</Button>
      </div>
    );
  }
  return user ? <Shell /> : <Navigate to="/login" replace />;
}

export default function App() {
  return (
    <ErrorBoundary>
      <Routes>
        <Route path={publicRoutes.product} element={<Landing />} />
        {authModes.map(mode => (
          <Route key={mode} path={'/' + mode} element={<Auth mode={mode} />} />
        ))}
        <Route path="/" element={<RootEntry />}>
          <Route index element={<Dashboard />} />
        </Route>
        <Route element={<Guard />}>
          <Route path={protectedRoutes.tenders} element={<TenderList />} />
          <Route path={protectedRoutes.newTender} element={<TenderForm />} />
          <Route path={protectedRoutes.editTender} element={<TenderForm />} />
          <Route path={protectedRoutes.tenderDetail} element={<TenderDetail />} />
          <Route path={protectedRoutes.projects} element={<Projects />} />
          <Route path={protectedRoutes.projectDetail} element={<ProjectDetail />} />
          <Route path={protectedRoutes.notifications} element={<Notifications />} />
          <Route path={protectedRoutes.activity} element={<ActivityPage />} />
          <Route path={protectedRoutes.profile} element={<Account />} />
          <Route path={protectedRoutes.settings} element={<Account settings />} />
          <Route
            path={protectedRoutes.notFound}
            element={
              <div className="empty">
                <strong>Page not found</strong>
                <span>The requested route does not exist in ProjectSight.</span>
                <Button to="/">Back to overview</Button>
              </div>
            }
          />
        </Route>
      </Routes>
    </ErrorBoundary>
  );
}
