import React, { useMemo, useState } from 'react';
import {
  BookmarkPlus,
  Play,
  Trash2,
  Copy,
  Check,
  Search,
  FileCode2,
  Sparkles,
} from 'lucide-react';
import { WORKFLOW_PRESETS, formatTimestamp, hydrateCommandTemplate } from '../lib/playbooks';
import type { CommandPhase, Engagement, SavedCommand } from '../types';

interface SavedCommandsTabProps {
  engagement: Engagement;
  savedCommands: SavedCommand[];
  onSaveCommand: (payload: {
    title: string;
    command: string;
    phase: CommandPhase;
    notes: string;
    includeInReport: boolean;
  }) => Promise<void>;
  onUpdateCommand: (
    commandId: string,
    patch: Partial<Pick<SavedCommand, 'title' | 'command' | 'phase' | 'notes' | 'includeInReport'>>
  ) => Promise<void>;
  onDeleteCommand: (commandId: string) => Promise<void>;
  onRunInConsole: (command: string) => void;
}

const PHASES: Array<'All' | CommandPhase> = [
  'All',
  'Recon',
  'Enumeration',
  'Vulnerability',
  'Exploitation',
  'Post-Exploitation',
  'Reporting',
];

export function SavedCommandsTab({
  engagement,
  savedCommands,
  onSaveCommand,
  onUpdateCommand,
  onDeleteCommand,
  onRunInConsole,
}: SavedCommandsTabProps) {
  const [phaseFilter, setPhaseFilter] = useState<'All' | CommandPhase>('All');
  const [search, setSearch] = useState('');
  const [showAddForm, setShowAddForm] = useState(false);

  const [title, setTitle] = useState('');
  const [command, setCommand] = useState('');
  const [phase, setPhase] = useState<CommandPhase>('Recon');
  const [notes, setNotes] = useState('');
  const [includeInReport, setIncludeInReport] = useState(true);
  const [saving, setSaving] = useState(false);

  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [editingNotesId, setEditingNotesId] = useState<string | null>(null);
  const [draftNotes, setDraftNotes] = useState('');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return savedCommands.filter((item) => {
      if (phaseFilter !== 'All' && item.phase !== phaseFilter) return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.command.toLowerCase().includes(q) ||
        item.notes.toLowerCase().includes(q)
      );
    });
  }, [savedCommands, phaseFilter, search]);

  const handleAddSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !command.trim()) return;
    setSaving(true);
    try {
      await onSaveCommand({
        title: title.trim(),
        command: command.trim(),
        phase,
        notes: notes.trim(),
        includeInReport,
      });
      setTitle('');
      setCommand('');
      setNotes('');
      setShowAddForm(false);
    } finally {
      setSaving(false);
    }
  };

  const handleImportPreset = async () => {
    const preset =
      WORKFLOW_PRESETS.find((p) => p.id === engagement.workflowPreset) || WORKFLOW_PRESETS[0];
    setSaving(true);
    try {
      for (const item of preset.commands) {
        const hydrated = hydrateCommandTemplate(item.template, engagement.host);
        if (!savedCommands.some((s) => s.command === hydrated)) {
          await onSaveCommand({
            title: item.title,
            command: hydrated,
            phase: item.phase,
            notes: item.notes,
            includeInReport: true,
          });
        }
      }
    } finally {
      setSaving(false);
    }
  };

  const handleCopy = async (id: string, cmd: string) => {
    await navigator.clipboard.writeText(cmd);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1500);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-[#E6EDF3]">Saved Commands &amp; Scripts</h2>
          <p className="text-xs text-[#8B98A9] mt-0.5">
            Bookmarked commands are persisted in <span className="font-mono text-[#CBD5E1]">{engagement.directoryPath}/commands/</span> as standalone <span className="font-mono">.sh</span> files for reporting and repeatability.
          </p>
        </div>
        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={handleImportPreset}
            disabled={saving}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#111722] hover:bg-[#192233] border border-[#253042] text-xs font-medium text-[#CBD5E1] rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Sparkles className="w-3.5 h-3.5 text-blue-400" />
            Load Host Playbook
          </button>
          <button
            type="button"
            onClick={() => setShowAddForm((v) => !v)}
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <BookmarkPlus className="w-3.5 h-3.5" />
            Save New Command
          </button>
        </div>
      </div>

      {showAddForm && (
        <form
          onSubmit={handleAddSubmit}
          className="bg-[#111722] border border-[#232E41] rounded-xl p-5 space-y-4"
        >
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="md:col-span-2">
              <label className="block text-xs font-medium text-[#CBD5E1] mb-1.5">Title</label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Subdomain DNS Enumeration"
                required
                className="w-full px-3.5 py-2 bg-[#0B0F17] border border-[#253042] rounded-lg text-sm text-[#E6EDF3] focus:outline-none focus:border-blue-500"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#CBD5E1] mb-1.5">Phase</label>
              <select
                value={phase}
                onChange={(e) => setPhase(e.target.value as CommandPhase)}
                className="w-full px-3.5 py-2 bg-[#0B0F17] border border-[#253042] rounded-lg text-sm text-[#E6EDF3] focus:outline-none focus:border-blue-500"
              >
                {PHASES.filter((p): p is CommandPhase => p !== 'All').map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#CBD5E1] mb-1.5">Command</label>
            <input
              type="text"
              value={command}
              onChange={(e) => setCommand(e.target.value)}
              placeholder={`e.g. curl -I https://${engagement.host}`}
              required
              className="w-full px-3.5 py-2 bg-[#0B0F17] border border-[#253042] rounded-lg font-mono text-sm text-[#E6EDF3] focus:outline-none focus:border-blue-500"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[#CBD5E1] mb-1.5">
              Analyst Notes (Included in Report)
            </label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Document what this command tests, observed behavior, or evidence relevance..."
              className="w-full px-3.5 py-2 bg-[#0B0F17] border border-[#253042] rounded-lg text-sm text-[#E6EDF3] focus:outline-none focus:border-blue-500"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <label className="inline-flex items-center gap-2 text-xs text-[#CBD5E1] cursor-pointer">
              <input
                type="checkbox"
                checked={includeInReport}
                onChange={(e) => setIncludeInReport(e.target.checked)}
                className="rounded border-[#334155] bg-[#0B0F17] text-blue-600"
              />
              Include in generated assessment report
            </label>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowAddForm(false)}
                className="px-3.5 py-2 text-xs text-[#8B98A9] hover:text-[#E6EDF3]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2 bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-xs font-medium rounded-lg"
              >
                {saving ? 'Saving...' : 'Save Command'}
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Filter & Search Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 p-1 bg-[#111722] border border-[#232E41] rounded-lg">
          {PHASES.map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => setPhaseFilter(p)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                phaseFilter === p
                  ? 'bg-[#1F293B] text-white'
                  : 'text-[#8B98A9] hover:text-[#E6EDF3]'
              }`}
            >
              {p}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="w-3.5 h-3.5 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search saved commands..."
            className="w-full pl-8 pr-3 py-2 bg-[#111722] border border-[#232E41] rounded-lg text-xs text-[#E6EDF3] placeholder-[#586577] focus:outline-none focus:border-blue-500"
          />
        </div>
      </div>

      {/* Saved Commands List */}
      {filtered.length === 0 ? (
        <div className="bg-[#111722] border border-[#232E41] rounded-xl p-12 text-center space-y-3">
          <FileCode2 className="w-8 h-8 text-[#334155] mx-auto" />
          <div className="text-sm font-medium text-[#E6EDF3]">
            {savedCommands.length === 0 ? 'No saved commands yet' : 'No commands match your filter'}
          </div>
          <p className="text-xs text-[#64748B] max-w-md mx-auto">
            Save key commands from the Console or click &ldquo;Load Host Playbook&rdquo; to populate standard commands pre-configured for {engagement.host}.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((item) => (
            <div
              key={item.id}
              className="bg-[#111722] border border-[#232E41] rounded-xl p-5 space-y-3"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-[#E6EDF3]">{item.title}</div>
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[#8B98A9]">
                    <span>{item.phase}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono">{item.scriptFile}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">{formatTimestamp(item.createdAt)}</span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() =>
                      void onUpdateCommand(item.id, { includeInReport: !item.includeInReport })
                    }
                    className={`px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      item.includeInReport
                        ? 'bg-blue-600/15 border-blue-500/40 text-blue-300'
                        : 'bg-[#0B0F17] border-[#253042] text-[#8B98A9]'
                    }`}
                  >
                    {item.includeInReport ? 'In Report' : 'Excluded'}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleCopy(item.id, item.command)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 bg-[#0B0F17] hover:bg-[#192233] border border-[#253042] rounded-lg text-xs text-[#CBD5E1] whitespace-nowrap shrink-0"
                  >
                    {copiedId === item.id ? (
                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    {copiedId === item.id ? 'Copied' : 'Copy'}
                  </button>
                  <button
                    type="button"
                    onClick={() => onRunInConsole(item.command)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-blue-600 hover:bg-blue-500 text-white rounded-lg text-xs font-medium whitespace-nowrap shrink-0"
                  >
                    <Play className="w-3.5 h-3.5" />
                    Run
                  </button>
                  <button
                    type="button"
                    onClick={() => void onDeleteCommand(item.id)}
                    className="p-1.5 text-[#64748B] hover:text-red-400 transition-colors"
                    aria-label="Delete saved command"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <pre className="px-3.5 py-2.5 bg-[#090D14] border border-[#1E293B] rounded-lg font-mono text-xs text-[#E6EDF3] overflow-x-auto">
                $ {item.command}
              </pre>

              {editingNotesId === item.id ? (
                <div className="space-y-2">
                  <textarea
                    rows={2}
                    value={draftNotes}
                    onChange={(e) => setDraftNotes(e.target.value)}
                    className="w-full px-3 py-2 bg-[#0B0F17] border border-[#253042] rounded-lg text-xs text-[#E6EDF3] focus:outline-none focus:border-blue-500"
                  />
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setEditingNotesId(null)}
                      className="px-2.5 py-1 text-xs text-[#8B98A9]"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await onUpdateCommand(item.id, { notes: draftNotes });
                        setEditingNotesId(null);
                      }}
                      className="px-3 py-1 bg-blue-600 text-white text-xs rounded-md"
                    >
                      Save Notes
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex items-start justify-between gap-3 text-xs text-[#94A3B8]">
                  <p className="leading-relaxed">
                    {item.notes || <span className="text-[#586577]">No analyst notes added.</span>}
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingNotesId(item.id);
                      setDraftNotes(item.notes);
                    }}
                    className="text-blue-400 hover:text-blue-300 whitespace-nowrap shrink-0"
                  >
                    Edit Notes
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
