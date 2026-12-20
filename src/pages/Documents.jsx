import React, { useState } from 'react';
import { Download, FileText, RefreshCw, Trash2, Upload } from 'lucide-react';
import { date } from '../../shared/domain.js';
import { request, uploadWithProgress } from '../services.jsx';
import { Badge, Button, ConfirmDialog, Empty, Feedback, Panel, Progress, Table, useAction } from '../ui.jsx';

const MAX_BYTES = 8 * 1024 * 1024;
const ALLOWED_EXT = /\.(pdf|doc|docx|txt)$/i;

export default function Documents({ data, url, reload }) {
  const [selected, setSelected] = useState(null);
  const [file, setFile] = useState(null);
  const [key, setKey] = useState(0);
  const [uploadPct, setUploadPct] = useState(null);
  const [removing, setRemoving] = useState(null);
  const uploadAction = useAction();
  const analyzeAction = useAction();
  const qaAction = useAction();
  const compareAction = useAction();
  const [question, setQuestion] = useState('');
  const [qaResult, setQaResult] = useState(null);
  const [baseDocId, setBaseDocId] = useState('');
  const [targetDocId, setTargetDocId] = useState('');
  const [compareResult, setCompareResult] = useState(null);

  const doc = data.documents.find(row => row.id === selected) ?? data.documents[0];
  const fileInvalid =
    file && (file.size > MAX_BYTES ? 'File exceeds the 8 MB upload limit.' : !ALLOWED_EXT.test(file.name) ? 'Allowed formats: PDF, DOC, DOCX, or TXT.' : '');

  async function handleUpload(e) {
    e.preventDefault();
    if (!file || fileInvalid) return;
    const body = new FormData();
    body.append('file', file);
    setUploadPct(0);
    const result = await uploadAction.run(
      () => uploadWithProgress(url + '/documents', body, pct => setUploadPct(pct)),
      'Document uploaded'
    );
    setUploadPct(null);
    if (result.ok) {
      setSelected(result.result.id);
      setFile(null);
      setKey(k => k + 1);
      reload();
    }
  }

  async function handleAnalyze(targetDoc) {
    await analyzeAction.run(async () => {
      const result = await request('post', url + '/documents/' + targetDoc.id + '/analyze');
      reload();
      if (result.status === 'Failed') {
        throw { response: { data: { message: result.error || 'Document parsing failed.' } } };
      }
      return result;
    }, 'Analysis completed');
  }

  return (
    <div className="stack">
      <Panel title="Tender documents">
        <form className="upload" onSubmit={handleUpload}>
          <Upload size={20} aria-hidden="true" />
          <div>
            <label htmlFor="tender-file">
              <strong>Upload a tender document</strong>
            </label>
            <small>PDF, DOC, DOCX, or UTF-8 TXT · Maximum 8 MB · Up to 20 files per tender</small>
            <input
              key={key}
              id="tender-file"
              type="file"
              required
              accept=".pdf,.doc,.docx,.txt"
              onChange={e => setFile(e.target.files?.[0] ?? null)}
            />
          </div>
          <Button type="submit" disabled={!file || Boolean(fileInvalid) || uploadAction.busy}>
            {uploadAction.busy ? 'Uploading…' : 'Upload'}
          </Button>
        </form>

        {uploadPct !== null && (
          <div style={{ padding: '0 17px 12px' }} role="status" aria-live="polite">
            <Progress value={uploadPct} label="Upload progress" />
          </div>
        )}

        {fileInvalid && (
          <div className="message danger" role="alert">
            {fileInvalid}
          </div>
        )}
        <Feedback action={uploadAction} />

        <Table
          rows={data.documents}
          label="Uploaded tender documents"
          columns={[
            [
              'name',
              'Document',
              row => (
                <button type="button" className="text-link" onClick={() => setSelected(row.id)}>
                  <FileText size={16} aria-hidden="true" />
                  <span>{row.name}</span>
                </button>
              )
            ],
            ['size', 'Size', row => Math.ceil(row.size / 1024) + ' KB', 'num'],
            ['createdAt', 'Uploaded', row => date(row.createdAt)],
            [
              'checksum',
              'Integrity',
              row => (
                <span className="field-hint" title={row.contentSha256 || 'No checksum recorded for legacy upload'}>
                  {row.contentSha256 ? row.contentSha256.slice(0, 10) + '…' : '—'}
                </span>
              )
            ],
            ['status', 'Status', row => <Badge>{row.status}</Badge>],
            [
              'actions',
              'Actions',
              row => (
                <div className="row-actions">
                  <a
                    className="button icon"
                    aria-label={'Download ' + row.name}
                    href={'/api' + url + '/documents/' + row.id + '/file'}
                  >
                    <Download size={16} aria-hidden="true" />
                  </a>
                  <Button
                    variant="icon"
                    aria-label={'Remove ' + row.name}
                    disabled={row.status === 'Processing'}
                    onClick={() => setRemoving(row)}
                  >
                    <Trash2 size={16} aria-hidden="true" />
                  </Button>
                </div>
              )
            ]
          ]}
          empty="No tender documents uploaded"
        />
      </Panel>

      {doc && (
        <Panel
          title="Document analysis"
          aside={
            <Button disabled={analyzeAction.busy} onClick={() => handleAnalyze(doc)}>
              {doc.status === 'Failed' || doc.analysis ? (
                <RefreshCw size={14} aria-hidden="true" />
              ) : null}
              {analyzeAction.busy
                ? 'Analyzing…'
                : doc.status === 'Failed'
                  ? 'Retry analysis'
                  : doc.analysis
                    ? 'Run again'
                    : 'Analyze document'}
            </Button>
          }
        >
          <div className="section-body">
            <p className="muted">
              {doc.name} · Bounded worker extraction ({doc.extension}) · Verify all extracted fields against the source file.
            </p>
            <Feedback action={analyzeAction} />
            {doc.error && (
              <p role="alert" className="message danger">
                {doc.error}
              </p>
            )}
            {doc.analysis ? (
              <>
                <p className="message info">{doc.analysis.note}</p>
                <h3>Tender summary</h3>
                <div className="summary-grid">
                  {Object.entries(doc.analysis.summary).map(([label, value]) => (
                    <div key={label}>
                      <small>{label}</small>
                      <strong>{value || 'Not found'}</strong>
                    </div>
                  ))}
                </div>
                <h3>Extracted requirements</h3>
                <div className="extraction">
                  {Object.entries(doc.analysis.requirements).map(([label, lines]) => (
                    <details key={label} open={lines.length > 0}>
                      <summary>
                        {label} · {lines.length}
                      </summary>
                      {lines.length ? (
                        <ul>
                          {lines.map((line, index) => (
                            <li key={index}>{line}</li>
                          ))}
                        </ul>
                      ) : (
                        <p>No matching clauses found.</p>
                      )}
                    </details>
                  ))}
                </div>
                <details>
                  <summary>Extracted document text excerpt</summary>
                  <pre className="excerpt">{doc.analysis.excerpt}</pre>
                </details>
              </>
            ) : (
              <Empty
                title="Analysis is ready to run"
                detail="Extract tender summary fields, requirements, and contractual clauses from searchable text."
              />
            )}
          </div>
        </Panel>
      )}

      {data.documents.some(d => d.status === 'Analyzed') && (
        <Panel
          title="Document intelligence"
          detail="Ask grounded questions across analyzed documents or compare two document revisions."
        >
          <div className="panel-body stack">
            <form
              className="stack"
              onSubmit={async e => {
                e.preventDefault();
                const trimmed = question.trim();
                if (trimmed.length < 2) return;
                const res = await qaAction.run(() =>
                  request('post', url + '/documents/ask', { question: trimmed })
                );
                if (res?.data) setQaResult(res.data);
              }}
            >
              <label>
                Ask a question about analyzed documents
                <input
                  type="text"
                  value={question}
                  onChange={e => setQuestion(e.target.value)}
                  placeholder="e.g., What is the EMD or submission deadline?"
                  minLength={2}
                  maxLength={500}
                />
              </label>
              <div>
                <Button type="submit" disabled={qaAction.loading || question.trim().length < 2}>
                  {qaAction.loading ? 'Searching...' : 'Ask'}
                </Button>
              </div>
              <Feedback error={qaAction.error} />
              {qaResult && (
                <div className="callout">
                  <strong>{qaResult.answer || 'No direct answer found in analyzed documents.'}</strong>
                  {Array.isArray(qaResult.citations) && qaResult.citations.length > 0 && (
                    <ul>
                      {qaResult.citations.map((c, idx) => (
                        <li key={idx}>
                          <small>
                            {c.documentName || c.name || 'Document'}: {c.excerpt || c.quote || JSON.stringify(c)}
                          </small>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </form>

            {data.documents.length >= 2 && (
              <form
                className="stack"
                onSubmit={async e => {
                  e.preventDefault();
                  if (!baseDocId || !targetDocId || baseDocId === targetDocId) return;
                  const res = await compareAction.run(() =>
                    request('post', url + '/documents/compare', { baseDocId, targetDocId })
                  );
                  if (res?.data) setCompareResult(res.data);
                }}
              >
                <h3>Compare revisions</h3>
                <div className="summary-grid">
                  <label>
                    Base document
                    <select value={baseDocId} onChange={e => setBaseDocId(e.target.value)}>
                      <option value="">Select base document</option>
                      {data.documents.map(d => (
                        <option key={d.id} value={d.id}>
                          {d.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Target document
                    <select value={targetDocId} onChange={e => setTargetDocId(e.target.value)}>
                      <option value="">Select target document</option>
                      {data.documents.map(d => (
                        <option key={d.id} value={d.id}>
                          {d.name}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                <div>
                  <Button
                    type="submit"
                    disabled={compareAction.loading || !baseDocId || !targetDocId || baseDocId === targetDocId}
                  >
                    {compareAction.loading ? 'Comparing...' : 'Compare'}
                  </Button>
                </div>
                <Feedback error={compareAction.error} />
                {compareResult && (
                  <pre className="excerpt">{JSON.stringify(compareResult, null, 2)}</pre>
                )}
              </form>
            )}
          </div>
        </Panel>
      )}

      {removing && (
        <ConfirmDialog
          title="Remove document"
          message={`Permanently remove "${removing.name}" and its stored analysis from this tender?`}
          confirmLabel="Remove document"
          danger
          onClose={() => setRemoving(null)}
          onConfirm={async () => {
            await request('delete', url + '/documents/' + removing.id);
            if (selected === removing.id) setSelected(null);
            reload();
          }}
        />
      )}
    </div>
  );
}
