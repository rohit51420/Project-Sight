import React, { Component, useEffect, useId, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock,
  FolderOpen,
  Info,
  LoaderCircle,
  Search,
  X,
  XCircle
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { issue } from './services.jsx';

export class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }
  static getDerivedStateFromError(error) {
    return { error };
  }
  componentDidCatch() {
    // Error is rendered safely via UI fallback without exposing sensitive internals
  }
  render() {
    if (this.state.error) {
      return (
        <div className="center" role="alert">
          <AlertCircle size={32} aria-hidden="true" />
          <h1>Something went wrong</h1>
          <p>The view encountered an unexpected error. Reload or return to overview.</p>
          <div className="heading-actions">
            <Button onClick={() => this.setState({ error: null })}>Try again</Button>
            <Button variant="secondary" to="/" onClick={() => this.setState({ error: null })}>
              Back to overview
            </Button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export function Button({ to, children, variant = 'primary', className = '', ...props }) {
  const classes = 'button ' + variant + (className ? ' ' + className : '');
  return to ? (
    <Link to={to} className={classes} {...props}>
      {children}
    </Link>
  ) : (
    <button type="button" className={classes} {...props}>
      {children}
    </button>
  );
}

const badgeMap = {
  Won: ['green', CheckCircle2],
  Complete: ['green', CheckCircle2],
  Analyzed: ['green', CheckCircle2],
  Low: ['green', CheckCircle2],
  Approved: ['green', CheckCircle2],
  Accepted: ['green', CheckCircle2],
  'In Progress': ['green', Clock],
  'Under Review': ['blue', Info],
  Submitted: ['blue', Info],
  Processing: ['blue', LoaderCircle],
  Sent: ['blue', Info],
  'Bid Preparation': ['amber', Clock],
  Pending: ['amber', Clock],
  'On Hold': ['amber', AlertTriangle],
  Medium: ['amber', AlertTriangle],
  High: ['red', AlertTriangle],
  Critical: ['red', XCircle],
  Missing: ['red', XCircle],
  Failed: ['red', XCircle],
  Rejected: ['red', XCircle],
  Lost: ['red', XCircle]
};

export function Badge({ children }) {
  const [color, Icon] = badgeMap[children] ?? ['neutral', Info];
  return (
    <span className={'badge ' + color}>
      <Icon size={12} aria-hidden="true" className={children === 'Processing' ? 'spin' : ''} />
      {children}
    </span>
  );
}

export function Empty({ title = 'No records yet', detail, children }) {
  return (
    <div className="empty">
      <FolderOpen size={26} aria-hidden="true" />
      <strong>{title}</strong>
      {detail && <span>{detail}</span>}
      {children}
    </div>
  );
}

export function Load({ resource, children }) {
  if (resource.error) {
    return (
      <div className="empty" role="alert">
        <AlertCircle size={26} aria-hidden="true" />
        <strong>{resource.error}</strong>
        <Button variant="secondary" onClick={resource.reload}>
          Try again
        </Button>
      </div>
    );
  }
  if (!resource.data) {
    return (
      <div className="empty" role="status" aria-live="polite">
        <LoaderCircle className="spin" size={24} aria-hidden="true" />
        Loading workspace…
      </div>
    );
  }
  return children(resource.data, resource.meta);
}

export function InputFields({ fields, values, setValues }) {
  const prefix = useId();
  return (
    <div className="fields">
      {fields.map(([key, label, type]) => {
        const numeric = ['number', 'percent', 'quantity'].includes(type);
        const value = values[key] ?? (Array.isArray(type) ? type[0] : '');
        const fieldId = `${prefix}-${key}`;
        const required = !['optional', 'optionalDate', 'textarea'].includes(type);
        const change = e =>
          setValues({
            ...values,
            [key]: numeric && e.target.value !== '' ? Number(e.target.value) : e.target.value
          });
        return (
          <label key={key} htmlFor={fieldId} className={type === 'textarea' ? 'wide' : ''}>
            <span>
              {label}
              {!required && <span className="field-hint"> (optional)</span>}
            </span>
            {Array.isArray(type) ? (
              <select id={fieldId} value={value} onChange={change}>
                {type.map(option => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </select>
            ) : type === 'textarea' ? (
              <textarea id={fieldId} rows={3} maxLength={12000} value={value} onChange={change} />
            ) : (
              <input
                id={fieldId}
                required={required}
                type={numeric ? 'number' : ['date', 'optionalDate'].includes(type) ? 'date' : 'text'}
                min={numeric ? (type === 'quantity' ? 0.01 : 0) : undefined}
                max={numeric ? (type === 'percent' ? 100 : type === 'quantity' ? 1e6 : 1e9) : undefined}
                step={numeric ? 0.01 : undefined}
                maxLength={key === 'reference' ? 80 : 250}
                value={value}
                onChange={change}
              />
            )}
          </label>
        );
      })}
    </div>
  );
}

export function defaults(fields) {
  return Object.fromEntries(
    fields.map(([key, , type]) => [
      key,
      Array.isArray(type) ? type[0] : ['number', 'percent', 'quantity'].includes(type) ? (type === 'quantity' ? 1 : 0) : ''
    ])
  );
}

export function useAction() {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [success, setSuccess] = useState('');

  async function run(fn, message = 'Saved successfully') {
    if (busy) return { ok: false };
    setBusy(true);
    setError('');
    setSuccess('');
    try {
      const result = await fn();
      if (message) setSuccess(message);
      return { ok: true, result };
    } catch (err) {
      setError(issue(err));
      return { ok: false };
    } finally {
      setBusy(false);
    }
  }

  return { run, busy, error, success, clear: () => { setError(''); setSuccess(''); } };
}

export function Feedback({ action }) {
  if (action.error) {
    return (
      <div className="message danger" role="alert">
        <AlertCircle size={16} aria-hidden="true" />
        <span>{action.error}</span>
      </div>
    );
  }
  if (action.success) {
    return (
      <div className="message" role="status" aria-live="polite">
        <Check size={16} aria-hidden="true" />
        <span>{action.success}</span>
      </div>
    );
  }
  return null;
}

export function RecordForm({ fields, initial, onSave, onCancel, label = 'Save changes' }) {
  const [values, setValues] = useState(() => ({ ...defaults(fields), ...initial }));
  const action = useAction();

  return (
    <form
      onSubmit={async event => {
        event.preventDefault();
        const { ok, result } = await action.run(() => onSave(values));
        if (ok) onCancel?.(result);
      }}
    >
      <InputFields fields={fields} values={values} setValues={setValues} />
      <Feedback action={action} />
      <div className="actions">
        {onCancel && (
          <Button variant="secondary" onClick={() => onCancel()}>
            Cancel
          </Button>
        )}
        <Button type="submit" disabled={action.busy}>
          {action.busy ? 'Saving…' : label}
        </Button>
      </div>
    </form>
  );
}

export function Modal({ title, onClose, children }) {
  const dialog = useRef(null);
  const triggerRef = useRef(null);

  useEffect(() => {
    triggerRef.current = document.activeElement;
    const node = dialog.current;
    if (node && !node.open) node.showModal();
    return () => {
      if (node?.open) node.close();
      if (triggerRef.current && typeof triggerRef.current.focus === 'function') {
        triggerRef.current.focus();
      }
    };
  }, []);

  return (
    <dialog
      ref={dialog}
      onCancel={event => {
        event.preventDefault();
        onClose();
      }}
      onClick={event => {
        if (event.target === dialog.current) onClose();
      }}
      aria-label={title}
    >
      <div className="modal-head">
        <h2>{title}</h2>
        <Button variant="icon" aria-label="Close dialog" onClick={onClose}>
          <X size={19} aria-hidden="true" />
        </Button>
      </div>
      <div className="modal-body">{children}</div>
    </dialog>
  );
}

export function ConfirmDialog({ title, message, confirmLabel = 'Confirm', danger = false, onConfirm, onClose }) {
  const action = useAction();
  return (
    <Modal title={title} onClose={onClose}>
      <p>{message}</p>
      <Feedback action={action} />
      <div className="actions">
        <Button variant="secondary" onClick={onClose}>
          Cancel
        </Button>
        <Button
          variant={danger ? 'danger-btn' : 'primary'}
          disabled={action.busy}
          onClick={async () => {
            const res = await action.run(onConfirm, '');
            if (res.ok) onClose();
          }}
        >
          {action.busy ? 'Working…' : confirmLabel}
        </Button>
      </div>
    </Modal>
  );
}

export function Table({ columns, rows, empty = 'No records found', label }) {
  return rows.length ? (
    <div className="table-scroll">
      <table aria-label={label}>
        <thead>
          <tr>
            {columns.map(([key, colLabel, , cls]) => (
              <th key={key} scope="col" className={cls || ''}>
                {colLabel}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr key={row.id ?? index}>
              {columns.map(([key, , render, cls]) => (
                <td key={key} className={cls || ''}>
                  {render ? render(row) : row[key] === '' ? '—' : row[key] ?? '—'}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  ) : (
    <Empty title={empty} />
  );
}

export function Pagination({ meta, onPage, singular = 'record', plural }) {
  if (!meta) return null;
  const page = meta.page ?? 1;
  const totalPages = meta.totalPages ?? 1;
  const total = meta.total ?? 0;
  const limit = meta.limit ?? 10;
  const start = total === 0 ? 0 : (page - 1) * limit + 1;
  const end = Math.min(total, page * limit);
  const label = total === 1 ? singular : plural ?? singular + 's';

  return (
    <nav className="pagination" aria-label="Pagination">
      <span>
        {total === 0 ? `0 ${label}` : `Showing ${start}–${end} of ${total} ${label}`}
      </span>
      <div>
        <Button variant="secondary" disabled={page <= 1} onClick={() => onPage(page - 1)}>
          Previous
        </Button>
        <span aria-current="page">
          Page {page} of {totalPages}
        </span>
        <Button variant="secondary" disabled={page >= totalPages} onClick={() => onPage(page + 1)}>
          Next
        </Button>
      </div>
    </nav>
  );
}

export function SearchBox({ value, onChange, placeholder = 'Search…' }) {
  return (
    <label className="search">
      <Search size={16} aria-hidden="true" />
      <input
        type="search"
        aria-label={placeholder}
        placeholder={placeholder}
        value={value}
        onChange={e => onChange(e.target.value)}
      />
    </label>
  );
}

export function Progress({ value, label = 'Progress' }) {
  const clamped = Math.max(0, Math.min(100, Number(value) || 0));
  return (
    <div className="progress">
      <progress aria-label={label} max="100" value={clamped} />
      <span>{Math.round(clamped)}%</span>
    </div>
  );
}

export function BarDistribution({ items, tone = 'teal', label = 'Distribution chart' }) {
  const max = Math.max(1, ...items.map(item => Number(item.value) || 0));
  return (
    <div className="distribution" role="img" aria-label={label}>
      {items.map(item => {
        const pct = Math.round(((Number(item.value) || 0) / max) * 100);
        const fillTone = item.tone ?? tone;
        return (
          <div className="distribution-row" key={item.label}>
            <span title={item.label}>{item.label}</span>
            <div className="bar-track" aria-hidden="true">
              <div className={'bar-fill ' + fillTone} style={{ width: `${pct}%` }} />
            </div>
            <strong>{item.display ?? item.value}</strong>
          </div>
        );
      })}
    </div>
  );
}

export function Heading({ title, description, children }) {
  return (
    <div className="heading">
      <div>
        <h1>{title}</h1>
        {description && <p>{description}</p>}
      </div>
      {children && <div className="heading-actions">{children}</div>}
    </div>
  );
}

export function Panel({ title, aside, children, className = '' }) {
  return (
    <section className={'panel ' + className}>
      {title && (
        <header className="panel-header">
          <h2>{title}</h2>
          {aside}
        </header>
      )}
      {children}
    </section>
  );
}
