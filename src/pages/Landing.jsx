import React from 'react';
import {
  ArrowRight,
  Building2,
  Calculator,
  CheckCircle2,
  ClipboardCheck,
  FileSearch,
  FolderKanban,
  Lock,
  ShieldAlert
} from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { Brand } from '../App.jsx';
import { request, useSession } from '../services.jsx';
import { Button, Feedback, useAction } from '../ui.jsx';

const features = [
  [
    FileSearch,
    'Tender & Document Workspace',
    'Centralize PDF, DOC, DOCX, and UTF-8 text tender packs with SHA-256 checksums, bounded worker extraction, and evidence-backed findings.'
  ],
  [
    Calculator,
    'Minor-Unit BOQ & Quotations',
    'Build bills of quantities, apply overhead, contingency, profit, and GST in exact paise arithmetic, export CSV/JSON, and print clean quotations.'
  ],
  [
    ClipboardCheck,
    'Compliance Readiness',
    'Track registration, technical, financial, and certificate requirements with expiry alerts, missing-document flags, and readiness percentages.'
  ],
  [
    ShieldAlert,
    'Explainable Risk & Bid Review',
    'Review deterministic rule-based risk flags and weighted bid/no-bid scoring. Final commercial decisions remain strictly under user control.'
  ],
  [
    FolderKanban,
    'Awarded Project Delivery',
    'Convert won tenders directly into project plans with budgets, estimated vs. actual spend, milestones, and overdue task boards.'
  ],
  [
    Lock,
    'Tenant Isolation & Security',
    'Server-side sessions, CSRF/Origin validation, bcrypt password hashing, account-level rate limiting, and strict per-account ownership checks.'
  ]
];

export default function Landing() {
  const { user, setUser, setSessionExpired } = useSession();
  const demo = useAction();
  const navigate = useNavigate();

  async function openDemo() {
    const result = await demo.run(() => request('post', '/auth/demo'), '');
    if (result.ok) {
      setSessionExpired(false);
      setUser(result.result);
      navigate('/', { replace: true });
    }
  }

  return (
    <div className="landing">
      <header className="landing-header">
        <Link to={user ? '/' : '/product'} aria-label="ProjectSight home">
          <Brand />
        </Link>
        <nav className="landing-nav" aria-label="Public navigation">
          {user ? (
            <Button to="/">Open workspace</Button>
          ) : (
            <>
              <Button variant="secondary" to="/login">
                Sign in
              </Button>
              <Button to="/register">
                Create account <ArrowRight size={15} aria-hidden="true" />
              </Button>
            </>
          )}
        </nav>
      </header>

      <main>
        <section className="landing-hero">
          <div className="landing-hero-inner">
            <div>
              <span className="demo-label">
                <span />
                Construction &amp; Procurement Operations
              </span>
              <h1>Tender, estimate, and deliver contracts from one workspace.</h1>
              <p>
                ProjectSight helps civil, interior, and MEP contracting teams move from tender intake and document
                analysis through BOQ pricing, compliance review, quotation export, and awarded project execution.
              </p>
              <div className="landing-cta">
                {user ? (
                  <Button to="/">
                    Go to dashboard <ArrowRight size={16} aria-hidden="true" />
                  </Button>
                ) : (
                  <>
                    <Button to="/register">
                      Start free workspace <ArrowRight size={16} aria-hidden="true" />
                    </Button>
                    <Button variant="secondary" disabled={demo.busy} onClick={openDemo}>
                      {demo.busy ? 'Opening demo…' : 'Explore demo workspace'}
                    </Button>
                  </>
                )}
              </div>
              <Feedback action={demo} />
            </div>

            <aside className="landing-spec-card" aria-label="Platform scope summary">
              <h2>Supported Capabilities</h2>
              <ul>
                <li>
                  <CheckCircle2 size={16} aria-hidden="true" />
                  <span>Full tender lifecycle from Draft through Won, Lost, or Archived</span>
                </li>
                <li>
                  <CheckCircle2 size={16} aria-hidden="true" />
                  <span>Safe PDF, DOC, DOCX, and TXT extraction in bounded worker processes</span>
                </li>
                <li>
                  <CheckCircle2 size={16} aria-hidden="true" />
                  <span>Exact minor-unit INR calculations shared across UI, API, and CSV exports</span>
                </li>
                <li>
                  <CheckCircle2 size={16} aria-hidden="true" />
                  <span>Database-backed pipeline, compliance, risk, and project analytics</span>
                </li>
                <li>
                  <CheckCircle2 size={16} aria-hidden="true" />
                  <span>MySQL 8 relational storage with versioned advisory-locked migrations</span>
                </li>
              </ul>
            </aside>
          </div>
        </section>

        <section className="landing-section" aria-labelledby="capabilities-heading">
          <h2 id="capabilities-heading">Built for practical contracting workflows</h2>
          <p>Every module connects directly to persistent backend storage with account-level isolation.</p>
          <div className="landing-grid">
            {features.map(([Icon, title, desc]) => (
              <article className="feature-card" key={title}>
                <div className="tile teal">
                  <Icon size={18} aria-hidden="true" />
                </div>
                <h3>{title}</h3>
                <p>{desc}</p>
              </article>
            ))}
          </div>

          <div className="edition-note">
            <h3>Edition &amp; Availability Notice</h3>
            <p>
              ProjectSight currently operates as a self-hosted / synthetic-data engineering release candidate. Online
              billing, paid subscriptions, and automated checkout are <strong>not active</strong>. Any future commercial
              hosting tiers or external AI integrations will require explicit configuration, legal review, and
              production approval before accepting live customer data.
            </p>
          </div>
        </section>
      </main>

      <footer className="landing-footer">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Building2 size={16} aria-hidden="true" />
          <span>ProjectSight · Tender &amp; Contract Management Workspace</span>
        </div>
        <nav aria-label="Footer navigation" style={{ display: 'flex', gap: 16 }}>
          <Link to="/login">Sign in</Link>
          <Link to="/register">Register</Link>
        </nav>
      </footer>
    </div>
  );
}
