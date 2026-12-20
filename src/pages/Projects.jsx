import React, { useMemo, useState } from 'react';
import { ArrowLeft, ArrowUpRight, Bell, CheckCheck, Columns3, Edit3, LayoutList, RotateCcw } from 'lucide-react';
import { Link, useOutletContext, useParams, useSearchParams } from 'react-router-dom';
import { date, days, money } from '../../shared/domain.js';
import { fields } from '../../shared/forms.js';
import { request, useResource } from '../services.jsx';
import {
  Badge,
  Button,
  Empty,
  Feedback,
  Heading,
  Load,
  Modal,
  Pagination,
  Panel,
  Progress,
  RecordForm,
  SearchBox,
  Table,
  useAction
} from '../ui.jsx';
import { Register, milestoneColumns, taskColumns } from './Registers.jsx';

export function Projects() {
  const [params, setParams] = useSearchParams();
  const [searchInput, setSearchInput] = useState(params.get('q') ?? '');

  const set = (key, value) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    if (key !== 'page') next.set('page', '1');
    setParams(next);
  };

  const apiPath = useMemo(() => {
    const q = new URLSearchParams(params);
    if (!q.has('limit')) q.set('limit', '10');
    if (!q.has('page')) q.set('page', '1');
    return '/projects?' + q.toString();
  }, [params]);

  const resource = useResource(apiPath, { withMeta: true });

  return (
    <>
      <Heading title="Projects" description="Track awarded work, project budgets, spend, and delivery milestones." />
      <Panel title="Project register">
        <div className="filters">
          <SearchBox
            value={searchInput}
            onChange={v => {
              setSearchInput(v);
              set('q', v.trim());
            }}
            placeholder="Search project, client or manager"
          />
          <label className="filter" htmlFor="proj-status">
            <span>Status</span>
            <select
              id="proj-status"
              value={params.get('status') ?? ''}
              onChange={e => set('status', e.target.value)}
            >
              <option value="">All</option>
              {['Planning', 'In Progress', 'On Hold', 'Complete'].map(s => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </label>
          <Button
            variant="secondary"
            onClick={() => {
              setSearchInput('');
              setParams({});
            }}
          >
            <RotateCcw size={14} aria-hidden="true" />
            Clear
          </Button>
        </div>

        <Load resource={resource}>
          {(projects, meta) => (
            <>
              <Table
                rows={projects}
                empty="No projects match this view"
                label="Awarded projects register"
                columns={[
                  [
                    'name',
                    'Project',
                    p => (
                      <Link className="record-link" to={'/projects/' + p.id}>
                        <strong>{p.name}</strong>
                        <small>{p.client}</small>
                      </Link>
                    )
                  ],
                  ['manager', 'Manager'],
                  ['status', 'Status', p => <Badge>{p.status}</Badge>],
                  ['budget', 'Budget', p => money(p.budget), 'num'],
                  ['end', 'Target end', p => date(p.end)],
                  ['progress', 'Progress', p => <Progress value={p.progress} label={p.name} />],
                  [
                    'open',
                    'View',
                    p => (
                      <Link className="row-arrow" to={'/projects/' + p.id} aria-label={'Open ' + p.name}>
                        <ArrowUpRight size={16} aria-hidden="true" />
                      </Link>
                    )
                  ]
                ]}
              />
              <Pagination meta={meta} onPage={n => set('page', String(n))} singular="project" />
            </>
          )}
        </Load>
      </Panel>
    </>
  );
}

export function ProjectDetail() {
  const { id } = useParams();
  const url = '/projects/' + id;
  const resource = useResource(url);
  const workspace = useOutletContext();
  const [edit, setEdit] = useState(false);
  const [view, setView] = useState('table');
  const reload = () => {
    resource.reload();
    workspace.reload();
  };

  return (
    <Load resource={resource}>
      {p => {
        const completed = p.tasks.filter(row => row.status === 'Complete').length;
        const overdue = p.tasks.filter(row => row.status !== 'Complete' && days(row.due) <= 0).length;
        const utilization = p.budget ? (100 * p.actual) / p.budget : 0;
        const remaining = p.budget - p.actual;
        const upcoming = p.milestones
          .filter(row => row.status !== 'Complete' && days(row.due) > 0)
          .sort((a, b) => a.due.localeCompare(b.due));

        return (
          <div className="stack">
            <div>
              <Button to="/projects" variant="link">
                <ArrowLeft size={16} aria-hidden="true" />
                Back to projects
              </Button>
              <Heading title={p.name} description={p.client + ' · ' + p.manager}>
                <Button variant="secondary" onClick={() => setEdit(true)}>
                  <Edit3 size={15} aria-hidden="true" />
                  Edit project
                </Button>
              </Heading>
              <div className="detail-meta">
                <Badge>{p.status}</Badge>
                <span>
                  {date(p.start)} – {date(p.end)}
                </span>
                <Link className="text-link" to={'/tenders/' + p.parentId}>
                  View awarded tender
                </Link>
              </div>
            </div>

            <div className="dashboard-grid equal">
              <Panel title="Delivery progress">
                <div className="section-body">
                  <Progress value={p.progress} label="Delivery progress" />
                  <div className="summary-grid">
                    <div>
                      <small>Completed tasks</small>
                      <strong>
                        {completed} / {p.tasks.length}
                      </strong>
                    </div>
                    <div>
                      <small>Overdue tasks</small>
                      <strong className={overdue > 0 ? 'urgent' : ''}>{overdue}</strong>
                    </div>
                    <div>
                      <small>Next milestone</small>
                      <strong>{upcoming.length ? `${upcoming[0].name} · ${date(upcoming[0].due)}` : '—'}</strong>
                    </div>
                  </div>
                </div>
              </Panel>
              <Panel title="Budget utilization">
                <div className="section-body">
                  <Progress value={Math.min(100, utilization)} label="Budget utilization" />
                  <div className="summary-grid" style={{ gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' }}>
                    <div>
                      <small>Project budget</small>
                      <strong>{money(p.budget)}</strong>
                    </div>
                    <div>
                      <small>Estimated cost</small>
                      <strong>{money(p.estimated)}</strong>
                    </div>
                    <div>
                      <small>Actual spend</small>
                      <strong>
                        {money(p.actual)}
                        {p.budget ? ` (${Math.round(utilization)}%)` : ''}
                      </strong>
                    </div>
                    <div>
                      <small>Budget remaining</small>
                      <strong className={remaining < 0 ? 'urgent' : ''}>{money(remaining)}</strong>
                    </div>
                  </div>
                </div>
              </Panel>
            </div>

            <div>
              <div className="heading-actions" style={{ marginBottom: 8 }}>
                <Button
                  variant="secondary"
                  aria-pressed={view === 'table'}
                  className={view === 'table' ? 'active-pill' : ''}
                  onClick={() => setView('table')}
                >
                  <LayoutList size={14} aria-hidden="true" />
                  Table view
                </Button>
                <Button
                  variant="secondary"
                  aria-pressed={view === 'board'}
                  className={view === 'board' ? 'active-pill' : ''}
                  onClick={() => setView('board')}
                >
                  <Columns3 size={14} aria-hidden="true" />
                  Board view
                </Button>
              </div>

              {view === 'table' ? (
                <Register
                  title="Project tasks"
                  singular="Task"
                  type="project_tasks"
                  columns={taskColumns}
                  rows={p.tasks}
                  url={url + '/tasks'}
                  reload={reload}
                />
              ) : (
                <Panel title="Project tasks board">
                  <div className="board-grid">
                    {['Pending', 'In Progress', 'Complete'].map(status => {
                      const items = p.tasks.filter(t => t.status === status);
                      return (
                        <div className="board-col" key={status}>
                          <h3>
                            <span>{status}</span>
                            <span>{items.length}</span>
                          </h3>
                          {items.map(task => {
                            const isOverdue = task.status !== 'Complete' && days(task.due) <= 0;
                            return (
                              <article className={'task-card ' + (isOverdue ? 'overdue' : '')} key={task.id}>
                                <strong>{task.name}</strong>
                                <small>{task.assignee}</small>
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                                  <Badge>{task.priority}</Badge>
                                  <small className={isOverdue ? 'urgent' : ''}>
                                    {isOverdue ? 'Overdue · ' : 'Due '}
                                    {date(task.due)}
                                  </small>
                                </div>
                              </article>
                            );
                          })}
                          {!items.length && <small className="muted">No tasks</small>}
                        </div>
                      );
                    })}
                  </div>
                </Panel>
              )}
            </div>

            <Register
              title="Project milestones"
              singular="Milestone"
              type="project_milestones"
              columns={milestoneColumns}
              rows={p.milestones}
              url={url + '/milestones'}
              reload={reload}
            />

            {edit && (
              <Modal title="Edit project" onClose={() => setEdit(false)}>
                <RecordForm
                  fields={fields.projects}
                  initial={p}
                  onSave={data => request('put', url, data)}
                  onCancel={saved => {
                    setEdit(false);
                    if (saved) reload();
                  }}
                />
              </Modal>
            )}
          </div>
        );
      }}
    </Load>
  );
}

export function Notifications() {
  const workspace = useOutletContext();
  const [params, setParams] = useSearchParams();
  const unreadOnly = params.get('unreadOnly') === 'true';
  const page = params.get('page') ?? '1';
  const action = useAction();

  const resource = useResource(`/notifications?limit=20&page=${page}&unreadOnly=${unreadOnly}`, { withMeta: true });

  function mark(id, read) {
    return action.run(async () => {
      await request('put', '/notifications', { id, read });
      resource.reload();
      workspace.reload();
    }, read ? 'Marked as read' : 'Marked as unread');
  }

  return (
    <Load resource={resource}>
      {(rows, meta) => {
        const unreadCount = meta?.unreadCount ?? 0;
        return (
          <>
            <Heading title="Notifications" description="Review deadline, compliance, risk, and project alerts.">
              <Button
                variant="secondary"
                disabled={!unreadCount || action.busy}
                onClick={() => mark(undefined, true)}
              >
                <CheckCheck size={15} aria-hidden="true" />
                Mark all as read
              </Button>
            </Heading>
            <Panel
              title="Inbox"
              aside={
                <label className="check" htmlFor="unread-only-toggle">
                  <input
                    id="unread-only-toggle"
                    type="checkbox"
                    checked={unreadOnly}
                    onChange={e => setParams(e.target.checked ? { unreadOnly: 'true', page: '1' } : { page: '1' })}
                  />
                  Unread only ({unreadCount})
                </label>
              }
            >
              <Feedback action={action} />
              {rows.length ? (
                <div className="notification-list">
                  {rows.map(row => (
                    <article key={row.id} className={row.read ? '' : 'unread'}>
                      <span className={'tile ' + (row.priority === 'High' || row.priority === 'Critical' ? 'red' : 'teal')}>
                        <Bell size={16} aria-hidden="true" />
                      </span>
                      <Link to={row.link}>
                        <strong>{row.title}</strong>
                        <small>{row.description}</small>
                        <small>{new Date(row.timestamp).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}</small>
                      </Link>
                      <Badge>{row.priority}</Badge>
                      <Button variant="secondary" disabled={action.busy} onClick={() => mark(row.id, !row.read)}>
                        Mark {row.read ? 'unread' : 'read'}
                      </Button>
                    </article>
                  ))}
                </div>
              ) : (
                <Empty title="You’re all caught up" />
              )}
              <Pagination
                meta={meta}
                onPage={n => setParams(unreadOnly ? { unreadOnly: 'true', page: String(n) } : { page: String(n) })}
                singular="alert"
              />
            </Panel>
          </>
        );
      }}
    </Load>
  );
}

export function ActivityPage() {
  const [params, setParams] = useSearchParams();
  const page = params.get('page') ?? '1';
  const resource = useResource(`/activity?limit=20&page=${page}`, { withMeta: true });

  return (
    <>
      <Heading title="Workspace activity" description="Chronological audit trail across all tenders in your workspace." />
      <Panel title="Activity history">
        <Load resource={resource}>
          {(rows, meta) => (
            <>
              <div className="activity section-body">
                {rows.map(a => (
                  <article key={a.id}>
                    <span aria-hidden="true" />
                    <div style={{ flex: 1 }}>
                      <strong>{a.message}</strong>
                      <small>
                        <Link className="text-link" to={'/tenders/' + a.tender.id + '/activity'}>
                          {a.tender.reference} · {a.tender.title}
                        </Link>
                        {' · '}
                        {new Date(a.createdAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}
                      </small>
                    </div>
                  </article>
                ))}
                {!rows.length && <Empty title="No activity recorded yet" />}
              </div>
              <Pagination meta={meta} onPage={n => setParams({ page: String(n) })} singular="event" />
            </>
          )}
        </Load>
      </Panel>
    </>
  );
}
