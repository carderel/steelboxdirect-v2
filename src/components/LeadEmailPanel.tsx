import React, { useState, useEffect } from 'react';
import { supabase, type Lead } from '../lib/supabase';
import {
  LEAD_EMAIL_BODY_MAX,
  LEAD_EMAIL_DEFAULT_SUBJECT,
  LEAD_EMAIL_SUBJECT_MAX,
  defaultLeadEmailBody,
  type LeadEmailRow,
} from '../lib/lead-email';

// Rendered with key={lead.id}, so switching leads resets the draft and the history.
// canSend=false (viewer) shows the history only; the endpoint refuses a viewer with 403 anyway.
export default function LeadEmailPanel({ lead, canSend = true }: { lead: Lead; canSend?: boolean }) {
  const [subject, setSubject] = useState(LEAD_EMAIL_DEFAULT_SUBJECT);
  const [body, setBody] = useState(() => defaultLeadEmailBody(lead));
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState<{ kind: 'ok' | 'dry' | 'err'; text: string } | null>(null);
  const [history, setHistory] = useState<LeadEmailRow[]>([]);
  const [historyError, setHistoryError] = useState<string | null>(null);

  useEffect(() => {
    loadHistory();
  }, []);

  async function loadHistory() {
    const { data, error } = await supabase
      .from('lead_emails')
      .select('*')
      .eq('lead_id', lead.id)
      .order('created_at', { ascending: false });
    if (error) setHistoryError(error.message);
    else {
      setHistoryError(null);
      setHistory((data as LeadEmailRow[]) || []);
    }
  }

  async function send(e: React.FormEvent) {
    e.preventDefault();
    setResult(null);
    if (!subject.trim() || !body.trim()) {
      setResult({ kind: 'err', text: 'Subject and message are both required.' });
      return;
    }
    setSending(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) {
        setResult({ kind: 'err', text: 'Your session has expired. Sign in again.' });
        return;
      }
      const res = await fetch('/api/admin/send-lead-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
        body: JSON.stringify({ leadId: lead.id, subject, body }),
      });
      const out = await res.json().catch(() => ({}));
      if (res.ok && out.status === 'dry_run') {
        setResult({ kind: 'dry', text: 'Dry run: recorded in history, but NOT delivered (EMAIL_DRY_RUN is on in this dev server).' });
      } else if (res.ok) {
        setResult({ kind: 'ok', text: `Sent to ${lead.email}. Replies go to the seller inbox.${out.logged === false ? ' (History row failed to save.)' : ''}` });
      } else {
        setResult({ kind: 'err', text: out.error || `Send failed (HTTP ${res.status}).` });
      }
      await loadHistory();
    } catch (err: any) {
      setResult({ kind: 'err', text: 'Send failed: ' + (err?.message || 'network error') });
    } finally {
      setSending(false);
    }
  }

  const statusLabel: Record<string, string> = { sent: 'Sent', failed: 'Failed', dry_run: 'Dry run (not delivered)' };

  return (
    <section className="detail-block wide lead-email">
      <h3>{canSend ? 'Email lead' : 'Email history'}</h3>
      {canSend && (
      <form className="lead-email-form" onSubmit={send}>
        <div className="form-group">
          <label htmlFor="lead-email-to">To</label>
          <input id="lead-email-to" type="email" value={lead.email} readOnly disabled />
        </div>
        <div className="form-group">
          <label htmlFor="lead-email-subject">Subject</label>
          <input
            id="lead-email-subject"
            type="text"
            value={subject}
            maxLength={LEAD_EMAIL_SUBJECT_MAX}
            onChange={(e) => setSubject(e.target.value)}
            disabled={sending}
            required
          />
        </div>
        <div className="form-group">
          <label htmlFor="lead-email-body">Message</label>
          <textarea
            id="lead-email-body"
            value={body}
            maxLength={LEAD_EMAIL_BODY_MAX}
            onChange={(e) => setBody(e.target.value)}
            disabled={sending}
            rows={9}
            required
          />
        </div>
        <div className="lead-email-actions">
          <button type="submit" className="btn-small" disabled={sending}>
            {sending ? 'Sending...' : 'Send email'}
          </button>
          {result && (
            <p className={`lead-email-result ${result.kind}`} role="status">{result.text}</p>
          )}
        </div>
      </form>
      )}

      <h3 className={canSend ? 'lead-email-history-hd' : undefined}>Sent emails</h3>
      {historyError ? (
        <p className="lead-email-result err">Could not load history: {historyError}</p>
      ) : history.length === 0 ? (
        <p className="lead-email-empty">No emails sent to this lead yet.</p>
      ) : (
        <table className="lead-email-history">
          <thead>
            <tr><th>Date</th><th>Subject</th><th>Sender</th><th>Status</th></tr>
          </thead>
          <tbody>
            {history.map((h) => (
              <tr key={h.id}>
                <td>{new Date(h.created_at).toLocaleString()}</td>
                <td>{h.subject}</td>
                <td>{h.sent_by_email || 'unknown'}</td>
                <td>
                  <span className={`email-status ${h.status}`} title={h.error || h.resend_id || ''}>
                    {statusLabel[h.status] || h.status}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
