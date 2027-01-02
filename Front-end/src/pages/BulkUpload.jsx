import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Upload,
  Download,
  FileSpreadsheet,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Copy,
  History,
  Eye,
  RefreshCw,
} from 'lucide-react';
import toast from 'react-hot-toast';
import api, { downloadFile, errMsg } from '../api';
import { useSettings } from '../context/SettingsContext';
import Modal from '../components/Modal';
import { Empty, PageHeader, TableSkeleton } from '../components/ui';
import { fmtDateTime } from '../utils/format';

function StatusPill({ status }) {
  const map = {
    IMPORTED: { bg: '#dcfce7', color: '#166534', label: 'Imported' },
    PARTIAL_IMPORT: { bg: '#fef3c7', color: '#92400e', label: 'Partial Import' },
    VALIDATED: { bg: '#ede9fe', color: '#5b21b6', label: 'Validated' },
    FAILED: { bg: '#fee2e2', color: '#991b1b', label: 'Failed' },
  };
  const s = map[status] || { bg: '#f1f5f9', color: '#475569', label: status };
  return (
    <span style={{ background: s.bg, color: s.color, padding: '3px 10px', borderRadius: 999, fontSize: 12, fontWeight: 700 }}>
      {s.label}
    </span>
  );
}

function BatchErrorsModal({ batch, onClose }) {
  const issues = [...(batch.errors || []), ...(batch.duplicates || [])].sort((a, b) => a.row - b.row);
  return (
    <Modal title={`Batch Issues — ${batch.batchCode}`} onClose={onClose}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, flexWrap: 'wrap', gap: 8 }}>
        <div className="muted" style={{ fontSize: 13 }}>
          File: <strong>{batch.fileName}</strong> • {issues.length} issue(s)
        </div>
        {issues.length > 0 && (
          <button
            className="btn btn-sm"
            onClick={() => downloadFile(`/imports/${batch._id}/errors/excel`, undefined, `Validation_Errors_${batch.batchCode}.xlsx`)}
          >
            <Download size={14} /> Download Error Excel
          </button>
        )}
      </div>
      {issues.length === 0 ? (
        <Empty title="No errors or duplicates in this batch" />
      ) : (
        <div className="table-wrap" style={{ maxHeight: 380, overflowY: 'auto' }}>
          <table className="table">
            <thead>
              <tr>
                <th>Row</th>
                <th>Field</th>
                <th>Uploaded Value</th>
                <th>Issue</th>
                <th>Type</th>
              </tr>
            </thead>
            <tbody>
              {issues.map((it, idx) => (
                <tr key={idx}>
                  <td>{it.row}</td>
                  <td>{it.field}</td>
                  <td><code>{it.value || '—'}</code></td>
                  <td>{it.issue}</td>
                  <td>
                    <span
                      style={{
                        fontSize: 11,
                        fontWeight: 700,
                        padding: '2px 8px',
                        borderRadius: 999,
                        background: it.type === 'DUPLICATE' ? '#fef3c7' : '#fee2e2',
                        color: it.type === 'DUPLICATE' ? '#92400e' : '#991b1b',
                      }}
                    >
                      {it.type}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="modal-actions">
        <button className="btn btn-primary" onClick={onClose}>Close</button>
      </div>
    </Modal>
  );
}

export default function BulkUpload() {
  const { settings } = useSettings();
  const tz = settings?.timezone;
  const fileRef = useRef();

  const [file, setFile] = useState(null);
  const [validating, setValidating] = useState(false);
  const [importing, setImporting] = useState(false);
  const [result, setResult] = useState(null);
  const [allowPartial, setAllowPartial] = useState(false);
  const [showErrors, setShowErrors] = useState(true);

  const [history, setHistory] = useState(null);
  const [viewBatch, setViewBatch] = useState(null);

  const loadHistory = useCallback(async () => {
    try {
      const r = await api.get('/imports/history');
      setHistory(r.data.items);
    } catch (e) {
      toast.error(errMsg(e));
    }
  }, []);

  useEffect(() => {
    loadHistory();
  }, [loadHistory]);

  const downloadTemplate = async () => {
    try {
      await downloadFile('/imports/template', undefined, 'Transport_Bulk_Upload_Template.xlsx');
      toast.success('Excel template downloaded');
    } catch (e) {
      toast.error(errMsg(e));
    }
  };

  const handleValidate = async () => {
    if (!file) return toast.error('Please select an Excel (.xlsx) file first');
    setValidating(true);
    setResult(null);
    setAllowPartial(false);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const r = await api.post('/imports/validate', fd);
      setResult(r.data);
      setShowErrors(r.data.invalidRecords > 0 || r.data.duplicateRecords > 0);
      if (r.data.invalidRecords === 0 && r.data.duplicateRecords === 0) {
        toast.success(`All ${r.data.validRecords} records are valid and ready to import`);
      } else {
        toast.error(`Found ${r.data.invalidRecords} invalid and ${r.data.duplicateRecords} duplicate record(s)`);
      }
      loadHistory();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setValidating(false);
    }
  };

  const handleConfirmImport = async () => {
    if (!result?.batchId) return;
    if (result.invalidRecords > 0 && !allowPartial) {
      return toast.error('Tick "Import valid records only" to skip invalid rows, or fix and re-upload');
    }
    setImporting(true);
    try {
      const r = await api.post(`/imports/${result.batchId}/confirm`, { importValidOnly: allowPartial });
      toast.success(r.data.message);
      setResult(null);
      setFile(null);
      setAllowPartial(false);
      if (fileRef.current) fileRef.current.value = '';
      loadHistory();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setImporting(false);
    }
  };

  const openHistoryBatch = async (id) => {
    try {
      const r = await api.get(`/imports/history/${id}`);
      setViewBatch(r.data.batch);
    } catch (e) {
      toast.error(errMsg(e));
    }
  };

  const allIssues = result ? [...(result.errors || []), ...(result.duplicates || [])].sort((a, b) => a.row - b.row) : [];

  return (
    <>
      <PageHeader
        title="Bulk Data Upload"
        subtitle="Upload daily, monthly, or missed historical vehicle movement records via Excel"
      >
        <button className="btn" onClick={downloadTemplate}>
          <Download size={16} /> Download Excel Template
        </button>
      </PageHeader>

      {/* UPLOAD STEP CARD */}
      <div className="card" style={{ marginBottom: 18 }}>
        <h3 style={{ margin: '0 0 12px', fontSize: 15.5, display: 'flex', alignItems: 'center', gap: 8 }}>
          <FileSpreadsheet size={18} style={{ color: 'var(--primary)' }} />
          Upload & Validate Transport Excel
        </h3>
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
          <input
            ref={fileRef}
            type="file"
            accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            onChange={(e) => {
              setFile(e.target.files?.[0] || null);
              setResult(null);
            }}
            style={{ maxWidth: 360 }}
          />
          <button className="btn btn-primary" disabled={!file || validating} onClick={handleValidate}>
            <Upload size={16} /> {validating ? 'Validating…' : 'Validate Data'}
          </button>
          {result && (
            <button
              className="btn"
              onClick={() => {
                setResult(null);
                setFile(null);
                if (fileRef.current) fileRef.current.value = '';
              }}
            >
              <RefreshCw size={15} /> Re-upload File
            </button>
          )}
        </div>
        <div className="hint" style={{ marginTop: 10 }}>
          Required columns: <code>Date</code>, <code>Vehicle No</code>, <code>Assigned Route</code>, <code>Shift</code>, <code>IN Time</code>, <code>IN Count</code>, <code>OUT Time</code>, <code>OUT Count</code> (optional: <code>Trip Ref</code> for multiple trips in the same shift).
        </div>
      </div>

      {/* VALIDATION SUMMARY & PREVIEW */}
      {result && (
        <div className="card" style={{ marginBottom: 18 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12, marginBottom: 14 }}>
            <h3 style={{ margin: 0, fontSize: 16 }}>
              Validation Summary — <code>{result.batchCode}</code>
            </h3>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {allIssues.length > 0 && (
                <>
                  <button className="btn btn-sm" onClick={() => setShowErrors((v) => !v)}>
                    <Eye size={14} /> {showErrors ? 'Hide Errors' : 'View Errors'}
                  </button>
                  <button
                    className="btn btn-sm"
                    onClick={() => downloadFile(`/imports/${result.batchId}/errors/excel`, undefined, `Validation_Errors_${result.batchCode}.xlsx`)}
                  >
                    <Download size={14} /> Download Error Excel
                  </button>
                </>
              )}
            </div>
          </div>

          {result.duplicateFileWarning && (
            <div
              style={{
                background: '#fffbeb',
                border: '1px solid #fcd34d',
                color: '#92400e',
                padding: '10px 14px',
                borderRadius: 10,
                marginBottom: 14,
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                fontSize: 13,
              }}
            >
              <AlertTriangle size={16} />
              <span>This exact file was imported before. Existing rows are automatically flagged as duplicates to prevent double counting.</span>
            </div>
          )}

          {/* 4 Summary Tiles */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 12, marginBottom: 16 }}>
            <div className="card" style={{ padding: 14, background: '#f8fafc', boxShadow: 'none' }}>
              <div className="muted" style={{ fontSize: 12 }}>Total Records</div>
              <div style={{ fontSize: 22, fontWeight: 800 }}>{result.totalRecords}</div>
            </div>
            <div className="card" style={{ padding: 14, background: '#f0fdf4', border: '1px solid #bbf7d0', boxShadow: 'none' }}>
              <div style={{ fontSize: 12, color: '#166534', display: 'flex', alignItems: 'center', gap: 5 }}>
                <CheckCircle2 size={14} /> Valid Records
              </div>
              <div style={{ fontSize: 22, fontWeight: 800, color: '#166534' }}>{result.validRecords}</div>
            </div>
            <div className="card" style={{ padding: 14, background: '#fef2f2', border: '1px solid #fecaca', boxShadow: 'none' }}>
              <div style={{ fontSize: 12, color: '#991b1b', display: 'flex', alignItems: 'center', gap: 5 }}>
                <XCircle size={14} /> Invalid Records
              </div>
              <div style={{ fontSize: 22, fontWeight: 800, color: '#991b1b' }}>{result.invalidRecords}</div>
            </div>
            <div className="card" style={{ padding: 14, background: '#fffbeb', border: '1px solid #fde68a', boxShadow: 'none' }}>
              <div style={{ fontSize: 12, color: '#92400e', display: 'flex', alignItems: 'center', gap: 5 }}>
                <Copy size={14} /> Duplicate Records
              </div>
              <div style={{ fontSize: 22, fontWeight: 800, color: '#92400e' }}>{result.duplicateRecords}</div>
            </div>
          </div>

          {/* ERRORS & DUPLICATES TABLE */}
          {showErrors && allIssues.length > 0 && (
            <div style={{ marginBottom: 18 }}>
              <h4 style={{ margin: '0 0 8px', fontSize: 14 }}>Validation Errors & Duplicates</h4>
              <div className="table-wrap" style={{ maxHeight: 300, overflowY: 'auto' }}>
                <table className="table">
                  <thead>
                    <tr>
                      <th>Row</th>
                      <th>Field</th>
                      <th>Uploaded Value</th>
                      <th>Issue</th>
                      <th>Type</th>
                    </tr>
                  </thead>
                  <tbody>
                    {allIssues.map((it, i) => (
                      <tr key={i}>
                        <td>{it.row}</td>
                        <td>{it.field}</td>
                        <td><code>{it.value || '—'}</code></td>
                        <td>{it.issue}</td>
                        <td>
                          <span
                            style={{
                              fontSize: 11,
                              fontWeight: 700,
                              padding: '2px 8px',
                              borderRadius: 999,
                              background: it.type === 'DUPLICATE' ? '#fef3c7' : '#fee2e2',
                              color: it.type === 'DUPLICATE' ? '#92400e' : '#991b1b',
                            }}
                          >
                            {it.type}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* VALID PREVIEW TABLE */}
          {result.preview.length > 0 && (
            <div style={{ marginBottom: 16 }}>
              <h4 style={{ margin: '0 0 8px', fontSize: 14 }}>
                Preview Valid Records ({result.validRecords} ready{result.validRecords > 200 ? ', showing first 200' : ''})
              </h4>
              <div className="table-wrap" style={{ maxHeight: 320, overflowY: 'auto' }}>
                <table className="table">
                  <thead>
                    <tr>
                      <th>Row</th>
                      <th>Date</th>
                      <th>Vehicle No</th>
                      <th>Type</th>
                      <th>Route</th>
                      <th style={{ textAlign: 'right' }}>Trip KM</th>
                      <th>Shift</th>
                      <th>IN Time</th>
                      <th style={{ textAlign: 'right' }}>IN</th>
                      <th>OUT Time</th>
                      <th style={{ textAlign: 'right' }}>OUT</th>
                      <th>Ref</th>
                    </tr>
                  </thead>
                  <tbody>
                    {result.preview.map((p, i) => (
                      <tr key={i}>
                        <td>{p.row}</td>
                        <td>{p.date}</td>
                        <td><strong>{p.vehicleNo}</strong></td>
                        <td>{p.vehicleType}</td>
                        <td>{p.route}</td>
                        <td style={{ textAlign: 'right' }}>{p.tripKm}</td>
                        <td>{p.shift}</td>
                        <td>{p.inTime}</td>
                        <td style={{ textAlign: 'right' }}>{p.inCount}</td>
                        <td>{p.outTime || '—'}</td>
                        <td style={{ textAlign: 'right' }}>{p.outCount}</td>
                        <td>{p.tripRef || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* CONFIRM IMPORT BAR */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12, paddingTop: 12, borderTop: '1px solid var(--border)' }}>
            <div>
              {result.invalidRecords > 0 && result.validRecords > 0 && (
                <label className="check" style={{ margin: 0 }}>
                  <input type="checkbox" checked={allowPartial} onChange={(e) => setAllowPartial(e.target.checked)} />
                  <span>Import valid records only ({result.validRecords} records) and skip invalid rows</span>
                </label>
              )}
              {result.validRecords === 0 && (
                <span style={{ color: '#991b1b', fontWeight: 600, fontSize: 13 }}>
                  No valid new records to import. Fix the errors above and re-upload.
                </span>
              )}
            </div>
            <button
              className="btn btn-primary"
              disabled={importing || result.validRecords === 0 || (result.invalidRecords > 0 && !allowPartial)}
              onClick={handleConfirmImport}
            >
              <CheckCircle2 size={16} />
              {importing ? 'Importing…' : `Confirm Import (${result.validRecords})`}
            </button>
          </div>
        </div>
      )}

      {/* IMPORT HISTORY */}
      <div className="card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
          <h3 style={{ margin: 0, fontSize: 15.5, display: 'flex', alignItems: 'center', gap: 8 }}>
            <History size={18} style={{ color: 'var(--primary)' }} />
            Import History
          </h3>
          <button className="btn btn-sm" onClick={loadHistory}>
            <RefreshCw size={14} /> Refresh
          </button>
        </div>
        <div className="table-wrap">
          {!history ? (
            <TableSkeleton cols={8} rows={4} />
          ) : history.length === 0 ? (
            <Empty title="No Excel imports recorded yet" />
          ) : (
            <table className="table">
              <thead>
                <tr>
                  <th>File Name</th>
                  <th>Upload Date</th>
                  <th>Uploaded By</th>
                  <th style={{ textAlign: 'right' }}>Total</th>
                  <th style={{ textAlign: 'right' }}>Valid</th>
                  <th style={{ textAlign: 'right' }}>Invalid</th>
                  <th style={{ textAlign: 'right' }}>Duplicates</th>
                  <th>Status</th>
                  <th style={{ textAlign: 'right' }}>Action</th>
                </tr>
              </thead>
              <tbody>
                {history.map((h) => (
                  <tr key={h._id}>
                    <td>
                      <strong>{h.fileName}</strong>
                      <div className="muted" style={{ fontSize: 11.5 }}>{h.batchCode}</div>
                    </td>
                    <td>{fmtDateTime(h.importedAt || h.createdAt, tz)}</td>
                    <td>{h.uploadedByName || '—'}</td>
                    <td style={{ textAlign: 'right' }}>{h.totalRows}</td>
                    <td style={{ textAlign: 'right', color: '#166534', fontWeight: 600 }}>{h.validCount}</td>
                    <td style={{ textAlign: 'right', color: h.invalidCount > 0 ? '#991b1b' : undefined, fontWeight: 600 }}>{h.invalidCount}</td>
                    <td style={{ textAlign: 'right', color: h.duplicateCount > 0 ? '#92400e' : undefined }}>{h.duplicateCount}</td>
                    <td><StatusPill status={h.status} /></td>
                    <td style={{ textAlign: 'right' }}>
                      <button className="btn btn-sm" onClick={() => openHistoryBatch(h._id)}>
                        <Eye size={14} /> View
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {viewBatch && <BatchErrorsModal batch={viewBatch} onClose={() => setViewBatch(null)} />}
    </>
  );
}
