import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Plus, RotateCcw } from 'lucide-react';
import { useNavigate, useOutletContext, useParams, useSearchParams } from 'react-router-dom';
import { priorities, statuses } from '../../shared/domain.js';
import { fields } from '../../shared/forms.js';
import { request, useResource } from '../services.jsx';
import { Badge, Button, Heading, Load, Pagination, Panel, RecordForm, SearchBox, Table } from '../ui.jsx';
import { tenderColumns } from './Dashboard.jsx';

export function TenderList() {
  const [params, setParams] = useSearchParams();
  const [searchInput, setSearchInput] = useState(params.get('q') ?? '');

  useEffect(() => {
    const timer = setTimeout(() => {
      const currentQ = params.get('q') ?? '';
      if (searchInput !== currentQ) {
        const next = new URLSearchParams(params);
        if (searchInput.trim()) next.set('q', searchInput.trim());
        else next.delete('q');
        next.set('page', '1');
        setParams(next, { replace: true });
      }
    }, 220);
    return () => clearTimeout(timer);
  }, [searchInput, params, setParams]);

  const set = (key, value) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    if (key !== 'page') next.set('page', '1');
    setParams(next);
  };

  const clear = () => {
    setSearchInput('');
    setParams({});
  };

  const apiPath = useMemo(() => {
    const query = new URLSearchParams(params);
    if (!query.has('status')) query.set('excludeArchived', 'true');
    if (!query.has('limit')) query.set('limit', '10');
    if (!query.has('page')) query.set('page', '1');
    return '/tenders?' + query.toString();
  }, [params]);

  const resource = useResource(apiPath, { withMeta: true });

  const select = (key, label, options) => (
    <label className="filter" htmlFor={'filter-' + key}>
      <span>{label}</span>
      <select id={'filter-' + key} value={params.get(key) ?? ''} onChange={e => set(key, e.target.value)}>
        <option value="">All</option>
        {options.map(([value, text]) => (
          <option value={value} key={value}>
            {text}
          </option>
        ))}
      </select>
    </label>
  );

  const locations = resource.meta?.locations ?? [];

  return (
    <>
      <Heading
        title="Tenders"
        description="Search, filter, sort, and manage opportunities with server-side pagination."
      >
        <Button to="/tenders/new">
          <Plus size={16} aria-hidden="true" />
          New tender
        </Button>
      </Heading>

      <Panel>
        <div className="filters">
          <SearchBox value={searchInput} onChange={setSearchInput} placeholder="Search title, reference, authority or city" />
          {select('status', 'Status', statuses.map(s => [s, s]))}
          {select('location', 'Location', locations.map(s => [s, s]))}
          {select('window', 'Deadline', [
            ['week', 'Due within 7 days'],
            ['expired', 'Expired']
          ])}
          {select('value', 'Value', [
            ['under', 'Below ₹50 lakh'],
            ['over', '₹50 lakh and above']
          ])}
          {select('risk', 'Risk', [...priorities.map(s => [s, s]), ['attention', 'High or critical']])}
          <label className="filter" htmlFor="filter-sort">
            <span>Sort by</span>
            <select id="filter-sort" value={params.get('sort') ?? ''} onChange={e => set('sort', e.target.value)}>
              <option value="">Deadline (soonest)</option>
              <option value="value">Tender value (highest)</option>
              <option value="created">Newest created</option>
              <option value="updated">Recently updated</option>
              <option value="title">Title (A–Z)</option>
            </select>
          </label>
          <Button variant="secondary" onClick={clear}>
            <RotateCcw size={14} aria-hidden="true" />
            Clear
          </Button>
        </div>

        {(params.has('quotes') || params.has('compliance')) && (
          <div className="panel-caption">
            Filtered by: {params.has('quotes') ? 'Pending quotations' : ''}{' '}
            {params.has('compliance') ? 'Open compliance items' : ''}
          </div>
        )}

        <Load resource={resource}>
          {(rows, meta) => (
            <>
              <Table
                rows={rows}
                columns={[
                  ...tenderColumns.slice(0, 4),
                  ['risk', 'Risk', t => <Badge>{t.risk}</Badge>],
                  tenderColumns[4]
                ]}
                empty="No tenders match your filters"
                label="Tenders register"
              />
              <Pagination
                meta={meta}
                onPage={nextPage => set('page', String(nextPage))}
                singular="tender"
              />
            </>
          )}
        </Load>
      </Panel>
    </>
  );
}

export function TenderForm() {
  const { id } = useParams();
  const navigate = useNavigate();
  const workspace = useOutletContext();
  const resource = useResource(id ? '/tenders/' + id : null);

  const render = initial => (
    <>
      <Button to={id ? '/tenders/' + id : '/tenders'} variant="link">
        <ArrowLeft size={16} aria-hidden="true" />
        Back to {id ? 'tender' : 'tenders'}
      </Button>
      <Heading
        title={id ? 'Edit tender' : 'Create tender'}
        description="Record opportunity details, estimated value, and key submission dates."
      />
      <Panel title="Tender details" className="compact-panel">
        <RecordForm
          key={id ?? 'new'}
          fields={fields.tenders}
          initial={initial}
          onSave={data => request(id ? 'put' : 'post', '/tenders' + (id ? '/' + id : ''), data)}
          onCancel={saved => {
            if (saved) workspace.reload();
            navigate(saved ? '/tenders/' + saved.id : id ? '/tenders/' + id : '/tenders');
          }}
          label={id ? 'Save changes' : 'Create tender'}
        />
      </Panel>
    </>
  );

  return id ? <Load resource={resource}>{data => render(data.tender)}</Load> : render({ location: '', type: 'Government', status: 'Draft' });
}
