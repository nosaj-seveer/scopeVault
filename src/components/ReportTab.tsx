import React, { useState } from 'react';
import {
  FileOutput,
  Plus,
  Trash2,
  Download,
  Copy,
  Check,
  ShieldAlert,
} from 'lucide-react';
import { formatBytes, formatTimestamp } from '../lib/playbooks';
import type {
  CommandLogEntry,
  Engagement,
  FindingEntry,
  FindingSeverity,
  FindingStatus,
  ReportArtifact,
  SavedCommand,
  ScreenshotEntry,
} from '../types';

interface ReportTabProps {
  engagement: Engagement;
  logs: CommandLogEntry[];
  savedCommands: SavedCommand[];
  screenshots: ScreenshotEntry[];
  findings: FindingEntry[];
  reports: ReportArtifact[];
  onCreateFinding: (payload: {
    title: string;
    severity: FindingSeverity;
    status: FindingStatus;
    description: string;
    remediation: string;
    linkedLogIds: string[];
    linkedScreenshotIds: string[];
  }) => Promise<void>;
  onDeleteFinding: (findingId: string) => Promise<void>;
  onReportGenerated: (artifactList: ReportArtifact[]) => void;
}

const SEVERITIES: FindingSeverity[] = ['Critical', 'High', 'Medium', 'Low', 'Info'];
const STATUSES: FindingStatus[] = ['Open', 'Verified', 'Mitigated'];

export function ReportTab({
  engagement,
  logs,
  savedCommands,
  screenshots,
  findings,
  reports,
  onCreateFinding,
  onDeleteFinding,
  onReportGenerated,
}: ReportTabProps) {
  const [showFindingForm, setShowFindingForm] = useState(false);
  const [title, setTitle] = useState('');
  const [severity, setSeverity] = useState<FindingSeverity>('Medium');
  const [status, setStatus] = useState<FindingStatus>('Verified');
  const [description, setDescription] = useState('');
  const [remediation, setRemediation] = useState('');
  const [linkedLogIds, setLinkedLogIds] = useState<string[]>([]);
  const [linkedScreenshotIds, setLinkedScreenshotIds] = useState<string[]>([]);
  const [savingFinding, setSavingFinding] = useState(false);

  const [execSummary, setExecSummary] = useState('');
  const [generating, setGenerating] = useState(false);
  const [generatedMarkdown, setGeneratedMarkdown] = useState<string>('');
  const [copied, setCopied] = useState(false);

  const toggleSelection = (list: string[], id: string, setter: (next: string[]) => void) => {
    setter(list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  };

  const handleFindingSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !description.trim()) return;
    setSavingFinding(true);
    try {
      await onCreateFinding({
        title: title.trim(),
        severity,
        status,
        description: description.trim(),
        remediation: remediation.trim(),
        linkedLogIds,
        linkedScreenshotIds,
      });
      setTitle('');
      setDescription('');
      setRemediation('');
      setLinkedLogIds([]);
      setLinkedScreenshotIds([]);
      setShowFindingForm(false);
    } finally {
      setSavingFinding(false);
    }
  };

  const handleGenerateReport = async () => {
    setGenerating(true);
    try {
      const res = await fetch(`/api/engagements/${encodeURIComponent(engagement.id)}/reports/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ executiveSummary: execSummary }),
      });
      const data = await res.json();
      if (res.ok) {
        setGeneratedMarkdown(data.markdown);
        onReportGenerated([data.htmlArtifact, data.mdArtifact, ...reports]);
      }
    } finally {
      setGenerating(false);
    }
  };

  const handleCopyMarkdown = async () => {
    if (!generatedMarkdown) return;
    await navigator.clipboard.writeText(generatedMarkdown);
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };

  const includedCmdCount = savedCommands.filter((c) => c.includeInReport).length;
  const includedShotCount = screenshots.filter((s) => s.includeInReport).length;

  return (
    <div className="space-y-6">
      {/* Findings & Analysis Section */}
      <div className="bg-[#111722] border border-[#232E41] rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-[#E6EDF3]">Findings &amp; Technical Analysis</h2>
            <p className="text-xs text-[#8B98A9] mt-0.5">
              Document observations and link supporting command logs and screenshots as proof-of-concept evidence.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowFindingForm((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium rounded-lg whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Finding
          </button>
        </div>

        {showFindingForm && (
          <form onSubmit={handleFindingSubmit} className="pt-4 border-t border-[#1E293B] space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
              <div className="md:col-span-2">
                <label className="block text-xs font-medium text-[#CBD5E1] mb-1">Finding Title</label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. Missing Strict-Transport-Security Header"
                  required
                  className="w-full px-3.5 py-2 bg-[#0B0F17] border border-[#253042] rounded-lg text-sm text-[#E6EDF3] focus:outline-none focus:border-blue-500"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#CBD5E1] mb-1">Severity</label>
                <select
                  value={severity}
                  onChange={(e) => setSeverity(e.target.value as FindingSeverity)}
                  className="w-full px-3 py-2 bg-[#0B0F17] border border-[#253042] rounded-lg text-sm text-[#E6EDF3]"
                >
                  {SEVERITIES.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#CBD5E1] mb-1">Status</label>
                <select
                  value={status}
                  onChange={(e) => setStatus(e.target.value as FindingStatus)}
                  className="w-full px-3 py-2 bg-[#0B0F17] border border-[#253042] rounded-lg text-sm text-[#E6EDF3]"
                >
                  {STATUSES.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-[#CBD5E1] mb-1">
                  Description &amp; Impact
                </label>
                <textarea
                  rows={3}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  required
                  placeholder="Describe the issue, affected endpoint, and security impact..."
                  className="w-full px-3.5 py-2 bg-[#0B0F17] border border-[#253042] rounded-lg text-sm text-[#E6EDF3] focus:outline-none focus:border-blue-500"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#CBD5E1] mb-1">
                  Recommended Remediation
                </label>
                <textarea
                  rows={3}
                  value={remediation}
                  onChange={(e) => setRemediation(e.target.value)}
                  placeholder="Concrete remediation guidance..."
                  className="w-full px-3.5 py-2 bg-[#0B0F17] border border-[#253042] rounded-lg text-sm text-[#E6EDF3] focus:outline-none focus:border-blue-500"
                />
              </div>
            </div>

            {(logs.length > 0 || screenshots.length > 0) && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {logs.length > 0 && (
                  <div>
                    <div className="text-xs font-medium text-[#CBD5E1] mb-1.5">
                      Link Command Logs
                    </div>
                    <div className="max-h-32 overflow-auto bg-[#0B0F17] border border-[#253042] rounded-lg p-2 space-y-1">
                      {logs.slice(0, 15).map((l) => (
                        <label
                          key={l.id}
                          className="flex items-center gap-2 text-xs text-[#94A3B8] hover:text-[#E6EDF3] cursor-pointer"
                        >
                          <input
                            type="checkbox"
                            checked={linkedLogIds.includes(l.id)}
                            onChange={() => toggleSelection(linkedLogIds, l.id, setLinkedLogIds)}
                          />
                          <span className="font-mono truncate">{l.command}</span>
                        </label>
                      ))}
                    </div>
                  </div>
                )}

                {screenshots.length > 0 && (
                  <div>
                    <div className="text-xs font-medium text-[#CBD5E1] mb-1.5">
                      Link Screenshots
                    </div>
                    <div className="max-h-32 overflow-auto bg-[#0B0F17] border border-[#253042] rounded-lg p-2 space-y-1">
                      {screenshots.map((s) => (
                        <label
                          key={s.id}
                          className="flex items-center gap-2 text-xs text-[#94A3B8] hover:text-[#E6EDF3] cursor-pointer"
                        >
                          <input
                            type="checkbox"
                            checked={linkedScreenshotIds.includes(s.id)}
                            onChange={() =>
                              toggleSelection(linkedScreenshotIds, s.id, setLinkedScreenshotIds)
                            }
                          />
                          <span className="truncate">{s.title}</span>
                        </label>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowFindingForm(false)}
                className="px-3.5 py-2 text-xs text-[#8B98A9]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingFinding}
                className="px-4 py-2 bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium rounded-lg"
              >
                {savingFinding ? 'Saving...' : 'Save Finding'}
              </button>
            </div>
          </form>
        )}

        {findings.length === 0 ? (
          <div className="py-8 text-center text-xs text-[#64748B]">
            <ShieldAlert className="w-6 h-6 text-[#334155] mx-auto mb-2" />
            No findings recorded yet. Add observations above to include them in the exported report.
          </div>
        ) : (
          <div className="divide-y divide-[#1E293B]">
            {findings.map((f) => (
              <div key={f.id} className="py-4 first:pt-2 last:pb-0 flex items-start justify-between gap-4">
                <div className="space-y-1.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-2 text-sm font-semibold text-[#E6EDF3]">
                    <span
                      className={
                        f.severity === 'Critical' || f.severity === 'High'
                          ? 'text-red-400'
                          : f.severity === 'Medium'
                          ? 'text-amber-400'
                          : 'text-blue-400'
                      }
                    >
                      [{f.severity}]
                    </span>
                    <span>{f.title}</span>
                  </div>
                  <div className="text-xs text-[#8B98A9]">
                    Status: {f.status} · {f.linkedLogIds.length} linked logs · {f.linkedScreenshotIds.length} linked screenshots
                  </div>
                  <p className="text-xs text-[#CBD5E1] leading-relaxed">{f.description}</p>
                  {f.remediation && (
                    <p className="text-xs text-[#94A3B8]">
                      <span className="font-medium text-[#CBD5E1]">Remediation:</span> {f.remediation}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => void onDeleteFinding(f.id)}
                  className="p-1.5 text-[#64748B] hover:text-red-400 shrink-0"
                  aria-label="Delete finding"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Report Export Builder */}
      <div className="bg-[#111722] border border-[#232E41] rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-[#E6EDF3]">Generate Assessment Report</h2>
            <p className="text-xs text-[#8B98A9] mt-0.5">
              Compiles scope, host, {findings.length} findings, {includedCmdCount} saved commands, {includedShotCount} screenshots, and {logs.length} execution logs into Markdown &amp; HTML inside <span className="font-mono text-[#CBD5E1]">{engagement.directoryPath}/reports/</span>.
            </p>
          </div>
          <button
            type="button"
            onClick={handleGenerateReport}
            disabled={generating}
            className="inline-flex items-center gap-2 px-4 py-2.5 bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-xs font-medium rounded-lg whitespace-nowrap shrink-0"
          >
            <FileOutput className="w-4 h-4" />
            {generating ? 'Generating...' : 'Generate & Save Report'}
          </button>
        </div>

        <textarea
          rows={3}
          value={execSummary}
          onChange={(e) => setExecSummary(e.target.value)}
          placeholder="Optional executive summary or key takeaways to include at the top of the report..."
          className="w-full px-3.5 py-2.5 bg-[#0B0F17] border border-[#253042] rounded-lg text-sm text-[#E6EDF3] placeholder-[#586577] focus:outline-none focus:border-blue-500"
        />

        {reports.length > 0 && (
          <div className="pt-2 border-t border-[#1E293B]">
            <div className="text-xs font-medium text-[#8B98A9] mb-2">
              Saved Reports on Disk ({reports.length})
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {reports.slice(0, 6).map((rep) => (
                <div
                  key={rep.filename}
                  className="flex items-center justify-between gap-3 px-3.5 py-2.5 bg-[#0B0F17] border border-[#232E41] rounded-lg text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-mono text-[#E6EDF3] truncate">{rep.filename}</div>
                    <div className="text-[#64748B] font-mono">
                      {rep.format} · {formatBytes(rep.sizeBytes)} · {formatTimestamp(rep.createdAt)}
                    </div>
                  </div>
                  <a
                    href={`/api/engagements/${encodeURIComponent(
                      engagement.id
                    )}/file-content?path=${encodeURIComponent(rep.relativePath)}&download=1`}
                    download={rep.filename}
                    className="inline-flex items-center gap-1 px-2.5 py-1 bg-[#151D2B] hover:bg-[#1E293B] rounded text-[#CBD5E1] shrink-0"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Download
                  </a>
                </div>
              ))}
            </div>
          </div>
        )}

        {generatedMarkdown && (
          <div className="bg-[#090D14] border border-[#232E41] rounded-xl overflow-hidden">
            <div className="flex items-center justify-between px-4 py-2.5 bg-[#151C2A] border-b border-[#232E41]">
              <span className="text-xs font-medium text-[#E6EDF3]">Generated Markdown Preview</span>
              <button
                type="button"
                onClick={handleCopyMarkdown}
                className="inline-flex items-center gap-1.5 text-xs text-[#CBD5E1] hover:text-white"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                {copied ? 'Copied' : 'Copy Markdown'}
              </button>
            </div>
            <pre className="p-4 font-mono text-xs text-[#CBD5E1] max-h-96 overflow-auto whitespace-pre-wrap">
              {generatedMarkdown}
            </pre>
          </div>
        )}
      </div>
    </div>
  );
}
