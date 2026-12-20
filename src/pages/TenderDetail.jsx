import React, { useState } from 'react';
import { Archive, ArchiveRestore, ArrowLeft, CalendarDays, Edit3, FolderPlus, MapPin } from 'lucide-react';
import { NavLink, useNavigate, useOutletContext, useParams } from 'react-router-dom';
import { date, money } from '../../shared/domain.js';
import { fields } from '../../shared/forms.js';
import { request, useResource } from '../services.jsx';
import { Badge, Button, ConfirmDialog, Empty, Heading, Load, Modal, Panel, RecordForm } from '../ui.jsx';
import Documents from './Documents.jsx';
import { Compliance, itemColumns, Register } from './Registers.jsx';
import { Decision, Estimate, Quotation, Risks, Totals } from './Commercial.jsx';

const tabs = [
  ['', 'Overview'],
  ['documents', 'Documents'],
  ['boq', 'BOQ'],
  ['estimate', 'Cost estimate'],
  ['compliance', 'Compliance'],
  ['risk', 'Risk'],
  ['decision', 'Bid / no-bid'],
  ['quotation', 'Quotation'],
  ['activity', 'Activity']
];

function Overview({ data, url, reload }) {
  const { tender, project, estimate } = data;
  const [create, setCreate] = useState(false);
  const navigate = useNavigate();

  return (
    <div className="dashboard-grid equal">
      <Panel title="Tender information">
        <div className="section-body">
          <div className="summary-grid">
            {Object.entries({
              Reference: tender.reference,
              Authority: tender.authority,
              Department: tender.department,
              'Tender type': tender.type,
              Location: tender.location,
              'Estimated value': money(tender.value),
              'Submission deadline': date(tender.deadline),
              'Opening date': date(tender.openingDate),
              'Assigned to': tender.assignee
            }).map(([key, value]) => (
              <div key={key}>
                <small>{key}</small>
                <strong>{value || '—'}</strong>
              </div>
            ))}
          </div>
          <h3>Scope of work</h3>
          <p className="preserve">{tender.scope || 'Scope has yet to be recorded.'}</p>
          <h3>Notes</h3>
          <p className="preserve">{tender.notes || 'No notes added.'}</p>
          {project ? (
            <Button to={'/projects/' + project.id}>View awarded project</Button>
          ) : (
            tender.status === 'Won' && (
              <Button onClick={() => setCreate(true)}>
                <FolderPlus size={16} aria-hidden="true" />
                Create awarded project
              </Button>
            )
          )}
        </div>
      </Panel>
      <Panel title="Cost snapshot">
        <div className="section-body">
          <Totals estimate={estimate} />
          <div className="actions" style={{ justifyContent: 'flex-start' }}>
            <Button to={url + '/estimate'} variant="secondary">
              Open cost estimate
            </Button>
            <Button to={url + '/quotation'} variant="secondary">
              Open quotation
            </Button>
          </div>
        </div>
      </Panel>
      {create && (
        <Modal title="Create awarded project" onClose={() => setCreate(false)}>
          <RecordForm
            fields={fields.projects}
            initial={{ name: tender.title, client: tender.authority, manager: tender.assignee, budget: tender.value, estimated: estimate.total }}
            onSave={values => request('post', url + '/project', values)}
            onCancel={saved => {
              setCreate(false);
              if (saved) {
                reload();
                navigate('/projects/' + saved.id);
              }
            }}
          />
        </Modal>
      )}
    </div>
  );
}

function Detail({ data, tab, url, reload }) {
  const { tender } = data;
  const [archive, setArchive] = useState(false);
  const [restore, setRestore] = useState(false);
  const navigate = useNavigate();

  const modules = {
    '': () => <Overview data={data} url={url} reload={reload} />,
    documents: () => <Documents data={data} url={url} reload={reload} />,
    requirements: () => <Compliance data={data} url={url} reload={reload} />,
    compliance: () => <Compliance data={data} url={url} reload={reload} />,
    boq: () => (
      <Register
        title="Bill of quantities"
        singular="Item"
        type="boq_items"
        columns={itemColumns}
        rows={data.boq}
        tools
        duplicate
        exportUrl={url + '/boq/export'}
        url={url + '/boq'}
        reload={reload}
      />
    ),
    estimate: () => <Estimate data={data} url={url} reload={reload} />,
    risk: () => <Risks data={data} url={url} reload={reload} />,
    decision: () => <Decision data={data} url={url} reload={reload} />,
    quotation: () => <Quotation data={data} url={url} reload={reload} />,
    activity: () => (
      <Panel title="Tender activity">
        <div className="activity section-body">
          {data.activity.map(a => (
            <article key={a.id}>
              <span aria-hidden="true" />
              <div>
                <strong>{a.message}</strong>
                <small>{new Date(a.createdAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}</small>
              </div>
            </article>
          ))}
          {!data.activity.length && <Empty title="No activity recorded" />}
        </div>
      </Panel>
    )
  };

  return (
    <>
      <Button to="/tenders" variant="link">
        <ArrowLeft size={16} aria-hidden="true" />
        Back to tenders
      </Button>
      <Heading title={tender.title} description={tender.reference + ' · ' + tender.authority}>
        <Button to={url + '/edit'} variant="secondary">
          <Edit3 size={16} aria-hidden="true" />
          Edit tender
        </Button>
        {tender.status === 'Archived' ? (
          <Button variant="secondary" onClick={() => setRestore(true)}>
            <ArchiveRestore size={16} aria-hidden="true" />
            Restore
          </Button>
        ) : (
          <Button variant="secondary" onClick={() => setArchive(true)}>
            <Archive size={16} aria-hidden="true" />
            Archive
          </Button>
        )}
      </Heading>
      <div className="detail-meta">
        <Badge>{tender.status}</Badge>
        {tender.demo && (
          <span className="demo-label">
            <span />
            Illustrative tender
          </span>
        )}
        <span>
          <MapPin size={15} aria-hidden="true" />
          {tender.location}
        </span>
        <span>
          <CalendarDays size={15} aria-hidden="true" />
          Due {date(tender.deadline)}
        </span>
        <strong>{money(tender.value)}</strong>
      </div>
      <nav className="tabs" aria-label="Tender sections">
        {tabs.map(([slug, label]) => (
          <NavLink end key={slug} to={url + (slug ? '/' + slug : '')}>
            {label}
          </NavLink>
        ))}
      </nav>
      <div key={tab}>{Object.hasOwn(modules, tab) ? modules[tab]() : <Empty title="Tender section not found" />}</div>

      {archive && (
        <ConfirmDialog
          title="Archive tender"
          message={`Archive "${tender.title}"? Linked documents, BOQ items, quotations, and project records will be preserved.`}
          confirmLabel="Archive tender"
          danger
          onClose={() => setArchive(false)}
          onConfirm={async () => {
            await request('delete', url);
            reload();
            navigate('/tenders');
          }}
        />
      )}

      {restore && (
        <ConfirmDialog
          title="Restore tender"
          message={`Restore "${tender.title}" back to Draft status?`}
          confirmLabel="Restore to Draft"
          onClose={() => setRestore(false)}
          onConfirm={async () => {
            await request('post', url + '/restore');
            reload();
          }}
        />
      )}
    </>
  );
}

export default function TenderDetail() {
  const { id, tab = '' } = useParams();
  const workspace = useOutletContext();
  const url = '/tenders/' + id;
  const resource = useResource(url);
  const reload = () => {
    resource.reload();
    workspace.reload();
  };
  return <Load resource={resource}>{data => <Detail key={id} data={data} tab={tab} url={url} reload={reload} />}</Load>;
}
