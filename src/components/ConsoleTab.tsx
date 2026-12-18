import React, { useEffect, useMemo, useState } from 'react';
import {
  Play,
  BookmarkPlus,
  Camera,
  Copy,
  Check,
  FileText,
  Terminal,
  Search,
  AlertTriangle,
  CheckCircle2,
  Clock,
  ClipboardPaste,
} from 'lucide-react';
import {
  WORKFLOW_PRESETS,
  formatBytes,
  formatTimestamp,
  hydrateCommandTemplate,
  renderConsoleSnapshotPng,
} from '../lib/playbooks';
import type { CommandLogEntry, CommandPhase, Engagement } from '../types';

interface ConsoleTabProps {
  engagement: Engagement;
  logs: CommandLogEntry[];
  pendingCommand?: string | null;
  onConsumePendingCommand: () => void;
  onCommandLogged: (entry: CommandLogEntry) => void;
  onSaveCommand: (payload: {
    title: string;
    command: string;
    phase: CommandPhase;
    notes: string;
    includeInReport: boolean;
    lastRunLogId?: string;
  }) => Promise<void>;
  onSaveScreenshot: (payload: {
    dataUrl: string;
    title: string;
    caption: string;
    source: 'console-snapshot';
    linkedLogId?: string;
    linkedCommand?: string;
    includeInReport: boolean;
  }) => Promise<void>;
}

const PHASES: CommandPhase[] = [
  'Recon',
  'Enumeration',
  'Vulnerability',
  'Exploitation',
  'Post-Exploitation',
  'Reporting',
];

export function ConsoleTab({
  engagement,
  logs,
  pendingCommand,
  onConsumePendingCommand,
  onCommandLogged,
  onSaveCommand,
  onSaveScreenshot,
}: ConsoleTabProps) {
  const [commandInput, setCommandInput] = useState('');
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [activeLog, setActiveLog] = useState<CommandLogEntry | null>(logs[0] || null);
  const [activeLogContent, setActiveLogContent] = useState<string>('');
  const [loadingLogContent, setLoadingLogContent] = useState(false);

  const [historyFilter, setHistoryFilter] = useState('');
  const [copied, setCopied] = useState(false);

  // External log mode
  const [showExternalForm, setShowExternalForm] = useState(false);
  const [extCommand, setExtCommand] = useState('');
  const [extOutput, setExtOutput] = useState('');
  const [extExitCode, setExtExitCode] = useState('0');
  const [savingExternal, setSavingExternal] = useState(false);

  // Save command inline drawer
  const [showSaveDrawer, setShowSaveDrawer] = useState(false);
  const [saveTitle, setSaveTitle] = useState('');
  const [savePhase, setSavePhase] = useState<CommandPhase>('Recon');
  const [saveNotes, setSaveNotes] = useState('');
  const [savingCmd, setSavingCmd] = useState(false);

  const [snapshotting, setSnapshotting] = useState(false);

  const preset = useMemo(() => {
    return WORKFLOW_PRESETS.find((p) => p.id === engagement.workflowPreset) || WORKFLOW_PRESETS[0];
  }, [engagement.workflowPreset]);

  const quickCommands = useMemo(() => {
    return preset.commands.map((c) => ({
      ...c,
      command: hydrateCommandTemplate(c.template, engagement.host),
    }));
  }, [preset, engagement.host]);

  useEffect(() => {
    if (pendingCommand) {
      setCommandInput(pendingCommand);
      onConsumePendingCommand();
    }
  }, [pendingCommand, onConsumePendingCommand]);

  // Load newest log content when switching engagements or logs update
  useEffect(() => {
    if (logs.length === 0) {
      setActiveLog(null);
      setActiveLogContent('');
      return;
    }
    const target = activeLog && logs.some((l) => l.id === activeLog.id) ? activeLog : logs[0];
    if (target.id !== activeLog?.id || !activeLogContent) {
      void loadLogFile(target);
    }
  }, [engagement.id, logs.length]);

  const loadLogFile = async (entry: CommandLogEntry) => {
    setActiveLog(entry);
    setLoadingLogContent(true);
    try {
      const res = await fetch(`/api/engagements/${encodeURIComponent(engagement.id)}/logs/${encodeURIComponent(entry.id)}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Unable to load log file.');
      setActiveLogContent(data.content);
    } catch (err) {
      setActiveLogContent(err instanceof Error ? err.message : 'Unable to read log file.');
    } finally {
      setLoadingLogContent(false);
    }
  };

  const executeCommand = async (cmdOverride?: string) => {
    const cmd = (cmdOverride ?? commandInput).trim();
    if (!cmd) return;

    setError(null);
    setNotice(null);
    setRunning(true);
    try {
      const res = await fetch(`/api/engagements/${encodeURIComponent(engagement.id)}/commands/run`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ command: cmd }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Command failed.');
      }
      setActiveLog(data.logEntry);
      setActiveLogContent(data.content);
      onCommandLogged(data.logEntry);
      setNotice(`Output automatically saved to ${engagement.directoryPath}/${data.logEntry.logFile}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Command execution failed.');
    } finally {
      setRunning(false);
    }
  };

  const handleRunSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void executeCommand();
  };

  const handleExternalLogSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!extCommand.trim() || !extOutput.trim()) return;
    setError(null);
    setNotice(null);
    setSavingExternal(true);
    try {
      const res = await fetch(`/api/engagements/${encodeURIComponent(engagement.id)}/commands/log-external`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          command: extCommand.trim(),
          output: extOutput,
          exitCode: Number.parseInt(extExitCode, 10) || 0,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to save external log.');
      setActiveLog(data.logEntry);
      setActiveLogContent(data.content);
      onCommandLogged(data.logEntry);
      setExtCommand('');
      setExtOutput('');
      setShowExternalForm(false);
      setNotice(`External output saved to ${engagement.directoryPath}/${data.logEntry.logFile}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save external log.');
    } finally {
      setSavingExternal(false);
    }
  };

  const handleOpenSaveCommand = () => {
    const cmd = activeLog?.command || commandInput.trim();
    if (!cmd) return;
    setSaveTitle(cmd.split(/\s+/).slice(0, 2).join(' '));
    setSaveNotes('');
    setShowSaveDrawer(true);
  };

  const handleSaveCommandSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cmd = activeLog?.command || commandInput.trim();
    if (!cmd || !saveTitle.trim()) return;
    setSavingCmd(true);
    try {
      await onSaveCommand({
        title: saveTitle.trim(),
        command: cmd,
        phase: savePhase,
        notes: saveNotes.trim(),
        includeInReport: true,
        lastRunLogId: activeLog?.id,
      });
      setShowSaveDrawer(false);
      setNotice(`Saved "${saveTitle.trim()}" to ${engagement.directoryPath}/commands/`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save command.');
    } finally {
      setSavingCmd(false);
    }
  };

  const handleSnapshotConsole = async () => {
    if (!activeLog || !activeLogContent) return;
    setSnapshotting(true);
    setError(null);
    try {
      const dataUrl = renderConsoleSnapshotPng({
        engagementName: engagement.name,
        host: engagement.host,
        command: activeLog.command,
        timestamp: activeLog.startedAt,
        output: activeLogContent,
        statusLabel: `${activeLog.status.toUpperCase()} (${activeLog.exitCode ?? '-'})`,
      });
      await onSaveScreenshot({
        dataUrl,
        title: `${activeLog.command.split(/\s+/)[0]} output snapshot`,
        caption: `Captured output for "${activeLog.command}" (${activeLog.logFile})`,
        source: 'console-snapshot',
        linkedLogId: activeLog.id,
        linkedCommand: activeLog.command,
        includeInReport: true,
      });
      setNotice(`Console screenshot saved to ${engagement.directoryPath}/screenshots/`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to capture console snapshot.');
    } finally {
      setSnapshotting(false);
    }
  };

  const handleCopyOutput = async () => {
    if (!activeLogContent) return;
    await navigator.clipboard.writeText(activeLogContent);
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };

  const filteredLogs = useMemo(() => {
    const q = historyFilter.trim().toLowerCase();
    if (!q) return logs;
    return logs.filter(
      (l) => l.command.toLowerCase().includes(q) || l.logFile.toLowerCase().includes(q)
    );
  }, [logs, historyFilter]);

  return (
    <div className="space-y-6">
      {/* Engagement Scope & Playbook Quick Bar */}
      <div className="bg-[#111722] border border-[#232E41] rounded-xl p-5">
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 pb-4 border-b border-[#1E293B]">
          <div>
            <div className="text-xs text-[#64748B]">Target Host</div>
            <div className="mt-1 font-mono text-sm text-[#E6EDF3] truncate">{engagement.host}</div>
          </div>
          <div>
            <div className="text-xs text-[#64748B]">Authorized Scope</div>
            <div className="mt-1 text-sm text-[#CBD5E1] line-clamp-2">{engagement.scope}</div>
          </div>
          <div>
            <div className="text-xs text-[#64748B]">Objective</div>
            <div className="mt-1 text-sm text-[#CBD5E1] line-clamp-2">{engagement.objective}</div>
          </div>
        </div>

        <div className="pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
            <span className="text-xs font-medium text-[#8B98A9]">
              Suggested Playbook Commands ({preset.label})
            </span>
            <span className="text-xs text-[#64748B] font-mono">
              Auto-logging to {engagement.directoryPath}/logs/
            </span>
          </div>
          <div className="flex flex-wrap gap-2">
            {quickCommands.map((qc) => (
              <button
                key={qc.title}
                type="button"
                onClick={() => {
                  setCommandInput(qc.command);
                  void executeCommand(qc.command);
                }}
                disabled={running}
                className="inline-flex items-center gap-2 px-3 py-1.5 bg-[#0B0F17] hover:bg-[#161F2E] border border-[#253042] hover:border-blue-500/50 rounded-lg text-xs text-[#CBD5E1] hover:text-white transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
                title={qc.notes}
              >
                <Play className="w-3 h-3 text-blue-400" />
                <span>{qc.title}</span>
              </button>
            ))}
            <button
              type="button"
              onClick={() => setCommandInput('help')}
              className="px-3 py-1.5 bg-[#0B0F17] hover:bg-[#161F2E] border border-[#253042] rounded-lg text-xs text-[#8B98A9] hover:text-[#E6EDF3] transition-colors whitespace-nowrap shrink-0"
            >
              Supported Commands
            </button>
          </div>
        </div>
      </div>

      {/* Command Execution Form */}
      <div className="bg-[#111722] border border-[#232E41] rounded-xl p-5 space-y-4">
        <form onSubmit={handleRunSubmit} className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <span className="absolute left-3.5 top-1/2 -translate-y-1/2 font-mono text-sm text-blue-400 select-none">
              $
            </span>
            <input
              type="text"
              value={commandInput}
              onChange={(e) => setCommandInput(e.target.value)}
              placeholder={`Enter command, e.g. nmap ${engagement.host} or http-probe ${engagement.host}`}
              aria-label="Pentest command"
              className="w-full pl-8 pr-4 py-2.5 bg-[#0B0F17] border border-[#253042] rounded-lg font-mono text-sm text-[#E6EDF3] placeholder-[#586577] focus:outline-none focus:border-blue-500 transition-colors"
            />
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="submit"
              disabled={running || !commandInput.trim()}
              className="inline-flex items-center gap-2 px-4 py-2.5 bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Play className="w-4 h-4" />
              {running ? 'Running...' : 'Run & Log'}
            </button>
            <button
              type="button"
              onClick={() => setShowExternalForm((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2.5 border rounded-lg text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                showExternalForm
                  ? 'bg-[#1D283A] border-blue-500/50 text-[#E6EDF3]'
                  : 'bg-[#0B0F17] border-[#253042] text-[#94A3B8] hover:text-[#E6EDF3]'
              }`}
            >
              <ClipboardPaste className="w-4 h-4" />
              Log External Output
            </button>
          </div>
        </form>

        {error && (
          <div className="flex items-start gap-2.5 p-3.5 rounded-lg bg-red-500/10 border border-red-500/30 text-sm text-red-200">
            <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {notice && (
          <div className="flex items-center gap-2.5 p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/25 text-xs text-emerald-200 font-mono">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>{notice}</span>
          </div>
        )}

        {showExternalForm && (
          <form onSubmit={handleExternalLogSubmit} className="pt-4 border-t border-[#1E293B] space-y-3">
            <div className="text-xs text-[#8B98A9]">
              Record output from commands run on an external workstation (e.g. Kali Linux, ffuf, sqlmap, Burp) directly into this engagement&apos;s <span className="font-mono text-[#CBD5E1]">logs/</span> directory.
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <div className="sm:col-span-3">
                <input
                  type="text"
                  value={extCommand}
                  onChange={(e) => setExtCommand(e.target.value)}
                  placeholder="Command executed (e.g. ffuf -u https://target/FUZZ -w common.txt)"
                  required
                  className="w-full px-3.5 py-2 bg-[#0B0F17] border border-[#253042] rounded-lg font-mono text-xs text-[#E6EDF3] placeholder-[#586577] focus:outline-none focus:border-blue-500"
                />
              </div>
              <div>
                <input
                  type="number"
                  value={extExitCode}
                  onChange={(e) => setExtExitCode(e.target.value)}
                  placeholder="Exit code (0)"
                  className="w-full px-3.5 py-2 bg-[#0B0F17] border border-[#253042] rounded-lg font-mono text-xs text-[#E6EDF3] focus:outline-none focus:border-blue-500"
                />
              </div>
            </div>
            <textarea
              rows={5}
              value={extOutput}
              onChange={(e) => setExtOutput(e.target.value)}
              placeholder="Paste raw stdout/stderr output here..."
              required
              className="w-full px-3.5 py-2.5 bg-[#0B0F17] border border-[#253042] rounded-lg font-mono text-xs text-[#E6EDF3] placeholder-[#586577] focus:outline-none focus:border-blue-500"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowExternalForm(false)}
                className="px-3.5 py-2 text-xs text-[#8B98A9] hover:text-[#E6EDF3]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingExternal}
                className="px-4 py-2 bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-xs font-medium rounded-lg"
              >
                {savingExternal ? 'Saving Log...' : 'Save to Log File'}
              </button>
            </div>
          </form>
        )}
      </div>

      {/* Active Log Output Viewer */}
      <div className="bg-[#111722] border border-[#232E41] rounded-xl overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 bg-[#151C2A] border-b border-[#232E41]">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-sm font-medium text-[#E6EDF3]">
              <Terminal className="w-4 h-4 text-blue-400 shrink-0" />
              <span className="font-mono truncate">
                {activeLog ? activeLog.command : 'No command output selected'}
              </span>
            </div>
            {activeLog && (
              <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-[#8B98A9] font-mono">
                <span
                  className={
                    activeLog.status === 'success'
                      ? 'text-emerald-400'
                      : activeLog.status === 'timeout'
                      ? 'text-amber-400'
                      : 'text-red-400'
                  }
                >
                  {activeLog.status === 'success' ? 'Exit 0 (OK)' : `Exit ${activeLog.exitCode ?? 'ERR'} (${activeLog.status})`}
                </span>
                <span aria-hidden="true">·</span>
                <span>{activeLog.durationMs} ms</span>
                <span aria-hidden="true">·</span>
                <span>{activeLog.logFile}</span>
                <span aria-hidden="true">·</span>
                <span>{formatBytes(activeLog.bytes)}</span>
              </div>
            )}
          </div>

          {activeLog && (
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleOpenSaveCommand}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#0B0F17] hover:bg-[#1A2435] border border-[#253042] rounded-lg text-xs font-medium text-[#CBD5E1] transition-colors whitespace-nowrap shrink-0"
              >
                <BookmarkPlus className="w-3.5 h-3.5 text-blue-400" />
                Save Command
              </button>
              <button
                type="button"
                onClick={handleSnapshotConsole}
                disabled={snapshotting || loadingLogContent}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#0B0F17] hover:bg-[#1A2435] border border-[#253042] rounded-lg text-xs font-medium text-[#CBD5E1] transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
              >
                <Camera className="w-3.5 h-3.5 text-blue-400" />
                {snapshotting ? 'Saving PNG...' : 'Snapshot PNG'}
              </button>
              <button
                type="button"
                onClick={handleCopyOutput}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#0B0F17] hover:bg-[#1A2435] border border-[#253042] rounded-lg text-xs font-medium text-[#CBD5E1] transition-colors whitespace-nowrap shrink-0"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                {copied ? 'Copied' : 'Copy'}
              </button>
            </div>
          )}
        </div>

        {showSaveDrawer && (
          <form onSubmit={handleSaveCommandSubmit} className="p-4 bg-[#0F1520] border-b border-[#232E41] space-y-3">
            <div className="text-xs font-medium text-[#E6EDF3]">
              Save Command to Engagement Playbook ({engagement.directoryPath}/commands/)
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <input
                type="text"
                value={saveTitle}
                onChange={(e) => setSaveTitle(e.target.value)}
                placeholder="Descriptive title"
                required
                className="sm:col-span-2 px-3 py-2 bg-[#0B0F17] border border-[#253042] rounded-lg text-xs text-[#E6EDF3] focus:outline-none focus:border-blue-500"
              />
              <select
                value={savePhase}
                onChange={(e) => setSavePhase(e.target.value as CommandPhase)}
                className="px-3 py-2 bg-[#0B0F17] border border-[#253042] rounded-lg text-xs text-[#E6EDF3] focus:outline-none focus:border-blue-500"
              >
                {PHASES.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
            </div>
            <input
              type="text"
              value={saveNotes}
              onChange={(e) => setSaveNotes(e.target.value)}
              placeholder="Analyst notes for reporting (what this command verifies or proves)"
              className="w-full px-3 py-2 bg-[#0B0F17] border border-[#253042] rounded-lg text-xs text-[#E6EDF3] focus:outline-none focus:border-blue-500"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowSaveDrawer(false)}
                className="px-3 py-1.5 text-xs text-[#8B98A9] hover:text-[#E6EDF3]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingCmd}
                className="px-3.5 py-1.5 bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium rounded-lg"
              >
                {savingCmd ? 'Saving...' : 'Save Command'}
              </button>
            </div>
          </form>
        )}

        <div className="p-5 bg-[#090D14] min-h-[260px] max-h-[440px] overflow-auto">
          {loadingLogContent ? (
            <div className="text-xs font-mono text-[#64748B]">Loading saved log file...</div>
          ) : activeLogContent ? (
            <pre className="font-mono text-xs leading-relaxed text-[#CBD5E1] whitespace-pre-wrap break-words">
              {activeLogContent}
            </pre>
          ) : (
            <div className="py-12 text-center space-y-2">
              <Terminal className="w-7 h-7 text-[#334155] mx-auto" />
              <div className="text-sm text-[#94A3B8]">Run a command above to start automatic logging</div>
              <div className="text-xs text-[#64748B]">
                Every command executed or logged is written verbatim to a timestamped file inside{' '}
                <span className="font-mono text-[#94A3B8]">{engagement.directoryPath}/logs/</span>.
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Command Execution History Table */}
      <div className="bg-[#111722] border border-[#232E41] rounded-xl overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 border-b border-[#232E41]">
          <div className="text-sm font-medium text-[#E6EDF3]">
            Automatic Command Log History <span className="text-[#64748B] font-mono tabular-nums">({logs.length})</span>
          </div>
          <div className="relative w-full sm:w-64">
            <Search className="w-3.5 h-3.5 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={historyFilter}
              onChange={(e) => setHistoryFilter(e.target.value)}
              placeholder="Filter commands or files..."
              className="w-full pl-8 pr-3 py-1.5 bg-[#0B0F17] border border-[#253042] rounded-lg text-xs text-[#E6EDF3] placeholder-[#586577] focus:outline-none focus:border-blue-500"
            />
          </div>
        </div>

        {filteredLogs.length === 0 ? (
          <div className="px-5 py-10 text-center text-sm text-[#64748B]">
            {logs.length === 0
              ? 'No commands logged yet for this engagement.'
              : 'No logged commands match your filter.'}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#1E293B] text-xs text-[#64748B]">
                  <th className="py-2.5 px-4 font-medium">Timestamp</th>
                  <th className="py-2.5 px-4 font-medium">Command</th>
                  <th className="py-2.5 px-4 font-medium">Status</th>
                  <th className="py-2.5 px-4 font-medium text-right">Duration</th>
                  <th className="py-2.5 px-4 font-medium">Saved Log File</th>
                  <th className="py-2.5 px-4 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1A2232] text-xs">
                {filteredLogs.map((entry) => {
                  const selected = activeLog?.id === entry.id;
                  return (
                    <tr
                      key={entry.id}
                      onClick={() => void loadLogFile(entry)}
                      className={`cursor-pointer transition-colors ${
                        selected ? 'bg-blue-600/10' : 'hover:bg-[#151D2B]'
                      }`}
                    >
                      <td className="py-2.5 px-4 font-mono tabular-nums text-[#8B98A9] whitespace-nowrap">
                        {formatTimestamp(entry.startedAt)}
                      </td>
                      <td className="py-2.5 px-4 font-mono text-[#E6EDF3] max-w-xs truncate">
                        {entry.command}
                      </td>
                      <td className="py-2.5 px-4 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1.5 font-mono ${
                            entry.status === 'success'
                              ? 'text-emerald-400'
                              : entry.status === 'timeout'
                              ? 'text-amber-400'
                              : 'text-red-400'
                          }`}
                        >
                          {entry.status === 'success' ? (
                            <CheckCircle2 className="w-3.5 h-3.5" />
                          ) : entry.status === 'timeout' ? (
                            <Clock className="w-3.5 h-3.5" />
                          ) : (
                            <AlertTriangle className="w-3.5 h-3.5" />
                          )}
                          {entry.status} ({entry.exitCode ?? '-'})
                        </span>
                      </td>
                      <td className="py-2.5 px-4 font-mono tabular-nums text-[#8B98A9] text-right whitespace-nowrap">
                        {entry.durationMs} ms
                      </td>
                      <td className="py-2.5 px-4 font-mono text-[#8B98A9] max-w-[220px] truncate">
                        <span className="inline-flex items-center gap-1.5">
                          <FileText className="w-3.5 h-3.5 text-[#64748B] shrink-0" />
                          {entry.logFile}
                        </span>
                      </td>
                      <td className="py-2.5 px-4 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setCommandInput(entry.command);
                            void executeCommand(entry.command);
                          }}
                          className="text-blue-400 hover:text-blue-300 font-medium"
                        >
                          Re-run
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
