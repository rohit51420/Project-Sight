import React, { useState } from 'react';
import { Copy, Download, Edit3, Plus, Trash2 } from 'lucide-react';
import { categories, complianceStatuses, date, lineAmount, money, readiness } from '../../shared/domain.js';
import { fields } from '../../shared/forms.js';
import { request } from '../services.jsx';
import { Badge, Button, ConfirmDialog, Feedback, Modal, Panel, Progress, RecordForm, SearchBox, Table, useAction } from '../ui.jsx';

export const itemColumns = [
  [
    'name',
    'Item',
    r => (
      <div className="record-link">
        <strong>{r.name}</strong>
        <small>{r.description}</small>
      </div>
    )
  ],
  ['category', 'Category'],
  ['unit', 'Unit'],
  ['quantity', 'Quantity', r => r.quantity, 'num'],
  ['rate', 'Rate', r => money(r.rate), 'num'],
  ['amount', 'Amount', r => money(lineAmount(r.quantity, r.rate)), 'num']
];

export const complianceColumns = [
  ['name', 'Requirement'],
  ['category', 'Category'],
  ['status', 'Status', r => <Badge>{r.status}</Badge>],
  ['document', 'Required document'],
  ['missingDocument', 'Missing document'],
  ['priority', 'Priority', r => <Badge>{r.priority}</Badge>],
  ['expiry', 'Expiry', r => date(r.expiry)],
  ['remarks', 'Remarks']
];

export const taskColumns = [
  ['name', 'Task'],
  ['assignee', 'Assignee'],
  ['start', 'Start', r => date(r.start)],
  ['due', 'Due', r => date(r.due)],
  ['status', 'Status', r => <Badge>{r.status}</Badge>],
  ['priority', 'Priority', r => <Badge>{r.priority}</Badge>]
];

export const milestoneColumns = [
  ['name', 'Milestone'],
  ['due', 'Date', r => date(r.due)],
  ['status', 'Status', r => <Badge>{r.status}</Badge>]
];

export function Register({
  title,
  singular,
  type,
  columns,
  rows,
  url,
  reload,
  tools = false,
  duplicate = false,
  exportUrl = '',
  children
}) {
  const [editing, setEditing] = useState(null);
  const [removing, setRemoving] = useState(null);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('');
  const action = useAction();

  const filtered = rows.filter(
    row =>
      (!category || row.category === category) &&
      [row.name, row.description, row.category, row.document].some(value =>
        value?.toLowerCase().includes(search.trim().toLowerCase())
      )
  );

  const controls = [
    'actions',
    'Actions',
    row => (
      <div className="row-actions">
        <Button variant="icon" aria-label={'Edit ' + row.name} onClick={() => setEditing(row)}>
          <Edit3 size={15} aria-hidden="true" />
        </Button>
        {duplicate && (
          <Button
            variant="icon"
            aria-label={'Duplicate ' + row.name}
            disabled={action.busy}
            onClick={() =>
              action.run(async () => {
                await request('post', url, { ...row, name: row.name.slice(0, 243) + ' (copy)' });
                reload();
              }, 'Item duplicated')
            }
          >
            <Copy size={15} aria-hidden="true" />
          </Button>
        )}
        <Button variant="icon" aria-label={'Remove ' + row.name} onClick={() => setRemoving(row)}>
          <Trash2 size={15} aria-hidden="true" />
        </Button>
      </div>
    )
  ];

  return (
    <Panel
      title={title}
      aside={
        <div className="heading-actions">
          {exportUrl && rows.length > 0 && (
            <a className="button secondary" href={'/api' + exportUrl + '?format=csv'}>
              <Download size={14} aria-hidden="true" />
              Export CSV
            </a>
          )}
          <Button onClick={() => setEditing({})}>
            <Plus size={15} aria-hidden="true" />
            Add {singular.toLowerCase()}
          </Button>
        </div>
      }
    >
      {children}
      {tools && (
        <div className="filters">
          <SearchBox value={search} onChange={setSearch} placeholder="Search BOQ items" />
          <label className="filter" htmlFor="boq-cat-filter">
            <span>Category</span>
            <select id="boq-cat-filter" value={category} onChange={e => setCategory(e.target.value)}>
              <option value="">All</option>
              {categories.map(c => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </label>
        </div>
      )}
      <Feedback action={action} />
      <Table columns={[...columns, controls]} rows={filtered} label={title} />

      {editing && (
        <Modal title={(editing.id ? 'Edit ' : 'Add ') + singular.toLowerCase()} onClose={() => setEditing(null)}>
          <RecordForm
            fields={fields[type]}
            initial={editing}
            onSave={data => request(editing.id ? 'put' : 'post', url + (editing.id ? '/' + editing.id : ''), data)}
            onCancel={saved => {
              setEditing(null);
              if (saved) reload();
            }}
          />
        </Modal>
      )}

      {removing && (
        <ConfirmDialog
          title={'Remove ' + singular.toLowerCase()}
          message={`Remove "${removing.name}"?`}
          confirmLabel="Remove"
          danger
          onClose={() => setRemoving(null)}
          onConfirm={async () => {
            await request('delete', url + '/' + removing.id);
            reload();
          }}
        />
      )}
    </Panel>
  );
}

export function Compliance({ data, url, reload }) {
  const counts = Object.fromEntries(
    complianceStatuses.map(status => [status, data.requirements.filter(r => r.status === status).length])
  );
  return (
    <Register
      title="Compliance checklist"
      singular="Requirement"
      type="compliance_requirements"
      columns={complianceColumns}
      rows={data.requirements}
      url={url + '/compliance'}
      reload={reload}
    >
      <div className="compliance-progress">
        <strong>Overall compliance</strong>
        <Progress value={readiness(data.requirements)} label="Overall compliance readiness" />
        <div className="compliance-pills">
          {complianceStatuses.map(status => (
            <span key={status} className="badge">
              {status}: {counts[status]}
            </span>
          ))}
        </div>
      </div>
    </Register>
  );
}
