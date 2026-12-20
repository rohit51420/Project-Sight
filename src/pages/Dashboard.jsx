import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  Bell,
  CalendarClock,
  CalendarDays,
  ClipboardCheck,
  FileText,
  FolderKanban,
  IndianRupee,
  Plus,
  ShieldAlert,
  TrendingUp
} from 'lucide-react';
import { Link, useOutletContext } from 'react-router-dom';
import { active, days, date, money } from '../../shared/domain.js';
import { useResource } from '../services.jsx';
import { Badge, BarDistribution, Button, Empty, Heading, Load, Panel, Progress, Table } from '../ui.jsx';

export const tenderColumns = [
  [
    'title',
    'Tender',
    row => (
      <Link className="record-link" to={'/tenders/' + row.id}>
        <strong>{row.title}</strong>
        <small>
          {row.reference} · {row.authority}
        </small>
      </Link>
    )
  ],
  ['value', 'Tender value', row => <span className="nowrap">{money(row.value)}</span>, 'num'],
  [
    'deadline',
    'Deadline',
    row => (
      <span className={'nowrap ' + (active(row) && days(row.deadline) <= 3 ? 'urgent' : '')}>
        {date(row.deadline)}
      </span>
    )
  ],
  ['status', 'Status', row => <Badge>{row.status}</Badge>],
  [
    'open',
    'View',
    row => (
      <Link className="row-arrow" aria-label={'View ' + row.title} to={'/tenders/' + row.id}>
        <ArrowUpRight size={17} aria-hidden="true" />
      </Link>
    )
  ]
];

function addDaysIso(offset) {
  return new Date(Date.now() + 19800000 + offset * 86400000).toISOString().slice(0, 10);
}

export default function Dashboard() {
  const workspaceResource = useOutletContext();
  const [preset, setPreset] = useState('all');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');

  const query = useMemo(() => {
    const params = new URLSearchParams();
    if (preset === '30d') {
      params.set('from', addDaysIso(-30));
      params.set('to', addDaysIso(30));
    } else if (preset === '90d') {
      params.set('from', addDaysIso(-90));
      params.set('to', addDaysIso(90));
    } else if (preset === 'custom') {
      if (customFrom) params.set('from', customFrom);
      if (customTo) params.set('to', customTo);
    }
    const qs = params.toString();
    return '/analytics' + (qs ? '?' + qs : '');
  }, [preset, customFrom, customTo]);

  const analyticsResource = useResource(query);

  return (
    <Load resource={workspaceResource}>
      {({ tenders, projects, notifications }) => (
        <Load resource={analyticsResource}>
          {analytics => {
            const t = analytics.tenders;
            const p = analytics.projects;
            const c = analytics.compliance;
            const f = analytics.financialSummary;
            const open = tenders.filter(active).sort((a, b) => a.deadline.localeCompare(b.deadline));
            const milestones = projects
              .flatMap(proj =>
                proj.milestones
                  .filter(m => m.status !== 'Complete' && days(m.due) > 0)
                  .map(m => ({ ...m, project: proj }))
              )
              .sort((a, b) => a.due.localeCompare(b.due));

            const stats = [
              ['Active tenders', t.active, FileText, `${t.submitted} submitted · ${t.archived} archived`, '/tenders', 'teal'],
              ['Pipeline value', money(t.pipelineValue), IndianRupee, 'Estimated active tender value', '/tenders', 'blue'],
              ['Closing in 7 days', t.upcomingDeadlines7d, CalendarClock, `${t.overdueDeadlines} past cutoff`, '/tenders?window=week', 'amber'],
              ['Win rate', t.winRatePercent === null ? '—' : `${t.winRatePercent}%`, TrendingUp, `${t.won} won · ${t.lost} lost`, '/tenders?status=Won', 'teal'],
              ['High/Critical risk', (analytics.riskDistribution.High ?? 0) + (analytics.riskDistribution.Critical ?? 0), ShieldAlert, 'Active tenders needing review', '/tenders?risk=attention', 'red'],
              ['Compliance ready', `${c.readinessPercent}%`, ClipboardCheck, `${c.openCount} open · ${c.missing} missing`, '/tenders?compliance=open', 'violet'],
              ['Projects active', p.active, FolderKanban, `${p.total} total awarded projects`, '/projects?status=In%20Progress', 'blue'],
              ['Overdue tasks', p.overdueTasks, CalendarClock, `${p.completedTasks}/${p.totalTasks} tasks complete`, '/projects', 'red']
            ];

            const statusBars = ['Draft', 'Under Review', 'Bid Preparation', 'Submitted', 'Won', 'Lost'].map(status => ({
              label: status,
              value: t.byStatus[status] ?? 0,
              tone: status === 'Won' ? 'teal' : status === 'Lost' ? 'red' : status === 'Submitted' ? 'blue' : 'amber'
            }));

            const riskBars = ['Low', 'Medium', 'High', 'Critical'].map(level => ({
              label: level,
              value: analytics.riskDistribution[level] ?? 0,
              tone: level === 'Critical' || level === 'High' ? 'red' : level === 'Medium' ? 'amber' : 'teal'
            }));

            const quoteBars = ['Draft', 'Under Review', 'Approved', 'Sent', 'Accepted', 'Rejected'].map(status => ({
              label: status,
              value: analytics.quotations.byStatus[status] ?? 0,
              tone: status === 'Approved' || status === 'Accepted' ? 'teal' : status === 'Rejected' ? 'red' : 'blue'
            }));

            const issueCount = notifications.filter(n => !n.read).length;

            const deadlineFeed = [
              ...t.upcomingDeadlineItems.map(item => ({
                id: item.id,
                name: item.title,
                due: item.deadline,
                url: '/tenders/' + item.id,
                kind: 'Tender submission'
              })),
              ...milestones.map(m => ({
                id: m.id,
                name: m.name,
                due: m.due,
                url: '/projects/' + m.project.id,
                kind: 'Project milestone'
              }))
            ]
              .sort((a, b) => a.due.localeCompare(b.due))
              .slice(0, 6);

            return (
              <>
                <Heading
                  title="Workspace overview"
                  description="Database-backed analytics covering deadlines, bid readiness, risk, and active project delivery."
                >
                  <span className="today">
                    <CalendarDays size={16} aria-hidden="true" />
                    {date(new Date())}
                  </span>
                  <Button to="/tenders/new">
                    <Plus size={16} aria-hidden="true" />
                    New tender
                  </Button>
                </Heading>

                <div className="range-bar" role="region" aria-label="Analytics date range">
                  <span className="field-hint" style={{ fontWeight: 700, alignSelf: 'center', marginRight: 4 }}>
                    DEADLINE RANGE:
                  </span>
                  {[
                    ['all', 'All dates'],
                    ['30d', '±30 days'],
                    ['90d', '±90 days'],
                    ['custom', 'Custom']
                  ].map(([id, label]) => (
                    <Button
                      key={id}
                      variant="secondary"
                      className={preset === id ? 'active-pill' : ''}
                      aria-pressed={preset === id}
                      onClick={() => setPreset(id)}
                    >
                      {label}
                    </Button>
                  ))}
                  {preset === 'custom' && (
                    <>
                      <label className="filter" htmlFor="dash-from">
                        <span>From</span>
                        <input
                          id="dash-from"
                          type="date"
                          value={customFrom}
                          onChange={e => setCustomFrom(e.target.value)}
                        />
                      </label>
                      <label className="filter" htmlFor="dash-to">
                        <span>To</span>
                        <input
                          id="dash-to"
                          type="date"
                          value={customTo}
                          onChange={e => setCustomTo(e.target.value)}
                        />
                      </label>
                    </>
                  )}
                </div>

                {t.total === 0 && preset === 'all' && (
                  <Panel className="stack" style={{ marginBottom: 16 }}>
                    <Empty
                      title="Your workspace is empty"
                      detail="Create your first tender to track documents, BOQ estimates, compliance checklists, risk flags, and awarded projects."
                    >
                      <Button to="/tenders/new">
                        <Plus size={16} aria-hidden="true" />
                        Create first tender
                      </Button>
                    </Empty>
                  </Panel>
                )}

                <div className="stats" aria-label="Key metrics">
                  {stats.map(([title, val, Icon, caption, to, tone]) => (
                    <Link key={title} to={to} className="stat">
                      <div className="stat-top">
                        <div className={'tile ' + tone}>
                          <Icon size={17} aria-hidden="true" />
                        </div>
                        <ArrowUpRight className="stat-arrow" size={15} aria-hidden="true" />
                      </div>
                      <strong>{val}</strong>
                      <span>{title}</span>
                      <small>{caption}</small>
                    </Link>
                  ))}
                </div>

                <Panel
                  title="Financial summary (INR)"
                  aside={<span className="field-hint">Estimated &amp; awarded figures — not realized revenue</span>}
                  className="stack"
                >
                  <div className="financial-grid">
                    <div className="financial-tile">
                      <small>Active tender pipeline (est.)</small>
                      <strong>{money(f.activePipelineEstimatedValue)}</strong>
                    </div>
                    <div className="financial-tile">
                      <small>Active BOQ estimates (incl. tax)</small>
                      <strong>{money(f.activeBoqEstimatedTotal)}</strong>
                    </div>
                    <div className="financial-tile">
                      <small>Awarded tender value (Won)</small>
                      <strong>{money(f.awardedContractValue)}</strong>
                    </div>
                    <div className="financial-tile">
                      <small>Total quoted value</small>
                      <strong>{money(f.totalQuotedValue)}</strong>
                    </div>
                    <div className="financial-tile">
                      <small>Project budgets</small>
                      <strong>{money(f.projectBudgetTotal)}</strong>
                    </div>
                    <div className="financial-tile">
                      <small>Project actual spend</small>
                      <strong>{money(f.projectActualSpendTotal)}</strong>
                    </div>
                  </div>
                </Panel>

                <div className="dashboard-grid" style={{ marginTop: 16 }}>
                  <div className="dashboard-column">
                    <Panel
                      title="Tender pipeline"
                      aside={
                        <Link className="text-link" to="/tenders">
                          View all tenders <ArrowRight size={15} aria-hidden="true" />
                        </Link>
                      }
                    >
                      <div className="panel-caption">Active tenders ordered by submission deadline</div>
                      <Table columns={tenderColumns} rows={open.slice(0, 6)} empty="No active tenders" label="Active tender pipeline" />
                    </Panel>

                    <div className="dashboard-grid equal">
                      <Panel title="Risk overview" aside={<span className="field-hint">Active tenders</span>}>
                        <BarDistribution items={riskBars} label="Risk distribution across active tenders" />
                      </Panel>
                      <Panel title="Quotation status" aside={<span className="field-hint">{analytics.quotations.total} saved</span>}>
                        <BarDistribution items={quoteBars} label="Quotation status distribution" />
                      </Panel>
                    </div>

                    <Panel
                      title="Project progress"
                      aside={
                        <Link className="text-link" to="/projects">
                          View projects <ArrowRight size={15} aria-hidden="true" />
                        </Link>
                      }
                    >
                      {projects.length ? (
                        <div className="progress-list">
                          {projects.slice(0, 5).map(proj => (
                            <Link key={proj.id} to={'/projects/' + proj.id}>
                              <div>
                                <strong>{proj.name}</strong>
                                <small>
                                  {proj.client} · {proj.status}
                                </small>
                              </div>
                              <Progress value={proj.progress} label={proj.name} />
                            </Link>
                          ))}
                        </div>
                      ) : (
                        <Empty title="No awarded projects yet" detail="Move a tender to Won to create a delivery project." />
                      )}
                    </Panel>
                  </div>

                  <div className="dashboard-column">
                    <Panel title="Upcoming deadlines" aside={<CalendarDays size={16} aria-hidden="true" />}>
                      <div className="panel-caption">Submissions due within 7 days &amp; upcoming milestones</div>
                      <div className="deadlines">
                        {deadlineFeed.map(row => (
                          <Link key={row.id} to={row.url}>
                            <div className="datebox" aria-hidden="true">
                              <strong>{row.due.slice(8)}</strong>
                              <span>{date(row.due).split(' ')[1]}</span>
                            </div>
                            <div>
                              <strong>{row.name}</strong>
                              <small>
                                {row.kind} · {date(row.due)}
                              </small>
                            </div>
                            <ArrowUpRight size={15} aria-hidden="true" />
                          </Link>
                        ))}
                        {!deadlineFeed.length && <Empty title="No upcoming deadlines" />}
                      </div>
                    </Panel>

                    <Panel title="Tender status" aside={<span className="field-hint">{t.nonArchived} non-archived</span>}>
                      <BarDistribution items={statusBars} label="Tender status distribution" />
                    </Panel>

                    <Panel
                      title="Notifications"
                      aside={
                        <Link className="text-link" to="/notifications">
                          <Bell size={14} aria-hidden="true" />
                          {issueCount} unread
                        </Link>
                      }
                    >
                      <div className="feed">
                        {notifications.slice(0, 4).map(n => (
                          <Link key={n.id} to={n.link}>
                            <span className={'tile ' + (n.priority === 'High' || n.priority === 'Critical' ? 'red' : 'amber')}>
                              <Bell size={14} aria-hidden="true" />
                            </span>
                            <div>
                              <strong>{n.title}</strong>
                              <small>{n.description}</small>
                            </div>
                          </Link>
                        ))}
                        {!notifications.length && <Empty title="You’re all caught up" />}
                      </div>
                    </Panel>

                    <Panel
                      title="Recent activity"
                      aside={
                        <Link className="text-link" to="/activity">
                          View all <ArrowRight size={14} aria-hidden="true" />
                        </Link>
                      }
                    >
                      <div className="feed">
                        {analytics.recentActivity.slice(0, 5).map(a => (
                          <Link key={a.id} to={'/tenders/' + a.tender.id + '/activity'}>
                            <span className="tile teal">
                              <FileText size={14} aria-hidden="true" />
                            </span>
                            <div>
                              <strong>{a.message}</strong>
                              <small>{a.tender.title}</small>
                            </div>
                            <small>{date(a.createdAt)}</small>
                          </Link>
                        ))}
                        {!analytics.recentActivity.length && <Empty title="No tender activity yet" />}
                      </div>
                    </Panel>
                  </div>
                </div>
              </>
            );
          }}
        </Load>
      )}
    </Load>
  );
}
