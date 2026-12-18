import React, { useCallback, useEffect, useState } from 'react';
import {
  Folder,
  Plus,
  Pencil,
  Trash2,
  Menu,
  X,
} from 'lucide-react';
import { EngagementIntake } from './components/EngagementIntake';
import { ConsoleTab } from './components/ConsoleTab';
import { SavedCommandsTab } from './components/SavedCommandsTab';
import { ScreenshotsTab } from './components/ScreenshotsTab';
import { FilesTab } from './components/FilesTab';
import { ReportTab } from './components/ReportTab';
import type {
  CommandLogEntry,
  CommandPhase,
  Engagement,
  EngagementSummary,
  FindingEntry,
  FindingSeverity,
  FindingStatus,
  ReportArtifact,
  SavedCommand,
  ScreenshotEntry,
  SystemCapabilities,
} from './types';

type WorkspaceTab = 'console' | 'commands' | 'screenshots' | 'files' | 'report';

export default function App() {
  const [engagements, setEngagements] = useState<EngagementSummary[]>([]);
  const [loadingList, setLoadingList] = useState(true);

  const [activeId, setActiveId] = useState<string | null>(null);
  const [activeEngagement, setActiveEngagement] = useState<Engagement | null>(null);
  const [logs, setLogs] = useState<CommandLogEntry[]>([]);
  const [savedCommands, setSavedCommands] = useState<SavedCommand[]>([]);
  const [screenshots, setScreenshots] = useState<ScreenshotEntry[]>([]);
  const [findings, setFindings] = useState<FindingEntry[]>([]);
  const [reports, setReports] = useState<ReportArtifact[]>([]);
  const [loadingWorkspace, setLoadingWorkspace] = useState(false);

  const [activeTab, setActiveTab] = useState<WorkspaceTab>('console');
  const [intakeMode, setIntakeMode] = useState<'none' | 'create' | 'edit'>('none');
  const [pendingConsoleCommand, setPendingConsoleCommand] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [capabilities, setCapabilities] = useState<SystemCapabilities | null>(null);

  const fetchEngagementList = useCallback(async (selectId?: string) => {
    try {
      const res = await fetch('/api/engagements');
      const data = await res.json();
      const list: EngagementSummary[] = data.engagements || [];
      setEngagements(list);

      if (selectId) {
        setActiveId(selectId);
      } else if (list.length > 0) {
        setActiveId((prev) => (prev && list.some((e) => e.id === prev) ? prev : list[0].id));
      } else {
        setActiveId(null);
        setIntakeMode('create');
      }
    } finally {
      setLoadingList(false);
    }
  }, []);

  const loadEngagementWorkspace = useCallback(async (id: string) => {
    setLoadingWorkspace(true);
    try {
      const res = await fetch(`/api/engagements/${encodeURIComponent(id)}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Unable to load engagement.');
      setActiveEngagement(data.engagement);
      setLogs(data.logs || []);
      setSavedCommands(data.savedCommands || []);
      setScreenshots(data.screenshots || []);
      setFindings(data.findings || []);
      setReports(data.reports || []);
    } finally {
      setLoadingWorkspace(false);
    }
  }, []);

  useEffect(() => {
    void fetchEngagementList();
    fetch('/api/system/capabilities')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data) setCapabilities(data as SystemCapabilities);
      })
      .catch(() => {});
  }, [fetchEngagementList]);

  useEffect(() => {
    if (activeId) {
      void loadEngagementWorkspace(activeId);
    } else {
      setActiveEngagement(null);
      setLogs([]);
      setSavedCommands([]);
      setScreenshots([]);
      setFindings([]);
      setReports([]);
    }
  }, [activeId, loadEngagementWorkspace]);

  const handleCreateEngagement = async (payload: {
    name: string;
    scope: string;
    outOfScope: string;
    host: string;
    objective: string;
    workflowPreset: string;
  }) => {
    const res = await fetch('/api/engagements', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to create engagement.');
    setIntakeMode('none');
    setActiveTab('console');
    await fetchEngagementList(data.engagement.id);
  };

  const handleEditEngagement = async (payload: {
    name: string;
    scope: string;
    outOfScope: string;
    host: string;
    objective: string;
    workflowPreset: string;
  }) => {
    if (!activeEngagement) return;
    const res = await fetch(`/api/engagements/${encodeURIComponent(activeEngagement.id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to update engagement.');
    setActiveEngagement(data.engagement);
    setIntakeMode('none');
    await fetchEngagementList(activeEngagement.id);
  };

  const handleDeleteEngagement = async (id: string) => {
    const res = await fetch(`/api/engagements/${encodeURIComponent(id)}`, { method: 'DELETE' });
    if (res.ok) {
      setConfirmDeleteId(null);
      const next = engagements.filter((e) => e.id !== id);
      setEngagements(next);
      if (activeId === id) {
        setActiveId(next[0]?.id || null);
        if (next.length === 0) setIntakeMode('create');
      }
    }
  };

  const handleCommandLogged = (entry: CommandLogEntry) => {
    setLogs((prev) => [entry, ...prev]);
    setEngagements((prev) =>
      prev.map((e) =>
        e.id === activeId ? { ...e, logCount: e.logCount + 1 } : e
      )
    );
  };

  const handleSaveCommand = async (payload: {
    title: string;
    command: string;
    phase: CommandPhase;
    notes: string;
    includeInReport: boolean;
    lastRunLogId?: string;
  }) => {
    if (!activeEngagement) return;
    const res = await fetch(
      `/api/engagements/${encodeURIComponent(activeEngagement.id)}/saved-commands`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      }
    );
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to save command.');
    setSavedCommands((prev) => [data.savedCommand, ...prev]);
    setEngagements((prev) =>
      prev.map((e) =>
        e.id === activeEngagement.id
          ? { ...e, savedCommandCount: e.savedCommandCount + 1 }
          : e
      )
    );
  };

  const handleUpdateSavedCommand = async (
    commandId: string,
    patch: Partial<Pick<SavedCommand, 'title' | 'command' | 'phase' | 'notes' | 'includeInReport'>>
  ) => {
    if (!activeEngagement) return;
    const res = await fetch(
      `/api/engagements/${encodeURIComponent(activeEngagement.id)}/saved-commands/${encodeURIComponent(
        commandId
      )}`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      }
    );
    const data = await res.json();
    if (res.ok) {
      setSavedCommands((prev) =>
        prev.map((c) => (c.id === commandId ? data.savedCommand : c))
      );
    }
  };

  const handleDeleteSavedCommand = async (commandId: string) => {
    if (!activeEngagement) return;
    const res = await fetch(
      `/api/engagements/${encodeURIComponent(activeEngagement.id)}/saved-commands/${encodeURIComponent(
        commandId
      )}`,
      { method: 'DELETE' }
    );
    if (res.ok) {
      setSavedCommands((prev) => prev.filter((c) => c.id !== commandId));
      setEngagements((prev) =>
        prev.map((e) =>
          e.id === activeEngagement.id
            ? { ...e, savedCommandCount: Math.max(0, e.savedCommandCount - 1) }
            : e
        )
      );
    }
  };

  const handleSaveScreenshot = async (payload: {
    dataUrl: string;
    title: string;
    caption: string;
    source: 'screen-capture' | 'console-snapshot' | 'upload';
    linkedLogId?: string;
    linkedCommand?: string;
    severity?: FindingSeverity;
    includeInReport: boolean;
  }) => {
    if (!activeEngagement) return;
    const res = await fetch(
      `/api/engagements/${encodeURIComponent(activeEngagement.id)}/screenshots`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      }
    );
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to save screenshot.');
    setScreenshots((prev) => [data.screenshot, ...prev]);
    setEngagements((prev) =>
      prev.map((e) =>
        e.id === activeEngagement.id
          ? { ...e, screenshotCount: e.screenshotCount + 1 }
          : e
      )
    );
  };

  const handleUpdateScreenshot = async (
    shotId: string,
    patch: Partial<Pick<ScreenshotEntry, 'title' | 'caption' | 'severity' | 'includeInReport'>>
  ) => {
    if (!activeEngagement) return;
    const res = await fetch(
      `/api/engagements/${encodeURIComponent(activeEngagement.id)}/screenshots/${encodeURIComponent(
        shotId
      )}`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      }
    );
    const data = await res.json();
    if (res.ok) {
      setScreenshots((prev) => prev.map((s) => (s.id === shotId ? data.screenshot : s)));
    }
  };

  const handleDeleteScreenshot = async (shotId: string) => {
    if (!activeEngagement) return;
    const res = await fetch(
      `/api/engagements/${encodeURIComponent(activeEngagement.id)}/screenshots/${encodeURIComponent(
        shotId
      )}`,
      { method: 'DELETE' }
    );
    if (res.ok) {
      setScreenshots((prev) => prev.filter((s) => s.id !== shotId));
      setEngagements((prev) =>
        prev.map((e) =>
          e.id === activeEngagement.id
            ? { ...e, screenshotCount: Math.max(0, e.screenshotCount - 1) }
            : e
        )
      );
    }
  };

  const handleCreateFinding = async (payload: {
    title: string;
    severity: FindingSeverity;
    status: FindingStatus;
    description: string;
    remediation: string;
    linkedLogIds: string[];
    linkedScreenshotIds: string[];
  }) => {
    if (!activeEngagement) return;
    const res = await fetch(
      `/api/engagements/${encodeURIComponent(activeEngagement.id)}/findings`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      }
    );
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Failed to save finding.');
    setFindings((prev) => [data.finding, ...prev]);
  };

  const handleDeleteFinding = async (findingId: string) => {
    if (!activeEngagement) return;
    const res = await fetch(
      `/api/engagements/${encodeURIComponent(activeEngagement.id)}/findings/${encodeURIComponent(
        findingId
      )}`,
      { method: 'DELETE' }
    );
    if (res.ok) {
      setFindings((prev) => prev.filter((f) => f.id !== findingId));
    }
  };

  const navTabs: Array<{ id: WorkspaceTab; label: string }> = [
    { id: 'console', label: 'Console' },
    { id: 'commands', label: 'Saved Commands' },
    { id: 'screenshots', label: 'Screenshots' },
    { id: 'files', label: 'Files' },
    { id: 'report', label: 'Report' },
  ];

  const renderSidebarContent = () => (
    <div className="flex flex-col h-full justify-between">
      <div className="p-4 space-y-3 overflow-y-auto">
        <div className="flex items-center justify-between px-1">
          <span className="text-xs font-medium text-[#8B98A9]">Engagement Directories</span>
          <span className="text-xs font-mono tabular-nums text-[#64748B]">
            {engagements.length}
          </span>
        </div>

        {loadingList ? (
          <div className="space-y-2">
            <div className="h-14 rounded-lg bg-[#151D2B] animate-pulse" />
            <div className="h-14 rounded-lg bg-[#151D2B] animate-pulse" />
          </div>
        ) : engagements.length === 0 ? (
          <div className="px-2 py-6 text-xs text-[#64748B]">
            No engagements yet. Create one to initialize its directory.
          </div>
        ) : (
          <div className="space-y-1.5">
            {engagements.map((item) => {
              const selected = item.id === activeId && intakeMode !== 'create';
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setActiveId(item.id);
                    setIntakeMode('none');
                    setMobileSidebarOpen(false);
                  }}
                  className={`w-full text-left px-3 py-2.5 rounded-lg border transition-colors ${
                    selected
                      ? 'bg-[#172133] border-blue-500/50 text-[#E6EDF3]'
                      : 'bg-transparent border-transparent hover:bg-[#141B27] text-[#94A3B8] hover:text-[#E6EDF3]'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <Folder
                      className={`w-3.5 h-3.5 shrink-0 ${
                        selected ? 'text-blue-400' : 'text-[#64748B]'
                      }`}
                    />
                    <span className="text-sm font-medium truncate">{item.name}</span>
                  </div>
                  <div className="mt-1 pl-5.5 text-xs font-mono text-[#64748B] truncate">
                    {item.host}
                  </div>
                  <div className="mt-0.5 pl-5.5 text-[11px] font-mono tabular-nums text-[#64748B]">
                    {item.logCount} logs · {item.screenshotCount} shots
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {activeEngagement && (
        <div className="p-4 border-t border-[#1E293B] space-y-3 bg-[#0E131D]">
          {capabilities && (
            <div className="text-[11px] text-[#64748B] space-y-0.5">
              <div className="truncate text-[#8B98A9]">{capabilities.distroName}</div>
              <div className="font-mono">
                {capabilities.installedTools.length} CLI tools ready
                {capabilities.allowInternalTargets ? ' · Lab targets enabled' : ''}
              </div>
            </div>
          )}
          <div>
            <div className="text-[11px] text-[#64748B]">Active Folder</div>
            <div className="mt-0.5 font-mono text-xs text-[#CBD5E1] truncate">
              {activeEngagement.directoryPath}/
            </div>
          </div>

          {confirmDeleteId === activeEngagement.id ? (
            <div className="p-2.5 rounded-lg bg-red-500/10 border border-red-500/30 space-y-2">
              <div className="text-xs text-red-200">
                Delete this directory and all saved logs/screenshots?
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleDeleteEngagement(activeEngagement.id)}
                  className="px-2.5 py-1 bg-red-600 hover:bg-red-500 text-white text-xs rounded"
                >
                  Confirm Delete
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDeleteId(null)}
                  className="px-2 py-1 text-xs text-[#94A3B8]"
                >
                  Cancel
                </button>
              </div>
            </div>
          ) : (
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  setIntakeMode('edit');
                  setMobileSidebarOpen(false);
                }}
                className="inline-flex items-center gap-1.5 text-xs text-[#94A3B8] hover:text-[#E6EDF3]"
              >
                <Pencil className="w-3.5 h-3.5" />
                Edit Scope
              </button>
              <button
                type="button"
                onClick={() => setConfirmDeleteId(activeEngagement.id)}
                className="inline-flex items-center gap-1.5 text-xs text-[#64748B] hover:text-red-400"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Delete
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );

  return (
    <div className="min-h-screen flex flex-col bg-[#0B0F17] text-[#E6EDF3]">
      {/* Top Bar Contract: 3 zones separated by gap-8 */}
      <header className="h-14 px-4 sm:px-6 border-b border-[#1E293B] bg-[#0D121B] flex items-center justify-between gap-8 sticky top-0 z-30">
        {/* Zone 1: Single text element wordmark */}
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => setMobileSidebarOpen((v) => !v)}
            className="lg:hidden p-1.5 text-[#94A3B8] hover:text-white rounded-md"
            aria-label="Toggle engagements menu"
          >
            {mobileSidebarOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
          <button
            type="button"
            onClick={() => {
              setIntakeMode('none');
              setActiveTab('console');
            }}
            className="text-base font-bold tracking-tight text-[#E6EDF3] whitespace-nowrap shrink-0"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            ScopeVault
          </button>
        </div>

        {/* Zone 2: Clean single-line text navigation links */}
        <nav className="hidden md:flex items-center gap-6 overflow-x-auto">
          {activeEngagement &&
            intakeMode === 'none' &&
            navTabs.map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`py-4 text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'border-blue-500 text-[#E6EDF3]'
                      : 'border-transparent text-[#8B98A9] hover:text-[#E6EDF3]'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
        </nav>

        {/* Zone 3: 1 Primary Action */}
        <div className="flex items-center shrink-0">
          <button
            type="button"
            onClick={() => {
              setIntakeMode('create');
              setMobileSidebarOpen(false);
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            New Engagement
          </button>
        </div>
      </header>

      {/* Main Body: Left Sidebar + Content Viewport */}
      <div className="flex-1 flex relative">
        {/* Desktop Sidebar */}
        <aside className="hidden lg:block w-[260px] shrink-0 border-r border-[#1E293B] bg-[#0D121B]">
          <div className="sticky top-14 h-[calc(100vh-3.5rem)]">
            {renderSidebarContent()}
          </div>
        </aside>

        {/* Mobile Drawer Sidebar */}
        {mobileSidebarOpen && (
          <div className="fixed inset-0 top-14 z-40 lg:hidden flex">
            <div className="w-[270px] bg-[#0D121B] border-r border-[#1E293B] h-full">
              {renderSidebarContent()}
            </div>
            <div
              className="flex-1 bg-black/60"
              onClick={() => setMobileSidebarOpen(false)}
            />
          </div>
        )}

        {/* Main Workspace Viewport */}
        <main className="flex-1 min-w-0">
          {intakeMode === 'create' ? (
            <EngagementIntake
              mode="create"
              canCancel={engagements.length > 0}
              onCancel={() => setIntakeMode('none')}
              onSubmit={handleCreateEngagement}
            />
          ) : intakeMode === 'edit' && activeEngagement ? (
            <EngagementIntake
              mode="edit"
              initialEngagement={activeEngagement}
              canCancel
              onCancel={() => setIntakeMode('none')}
              onSubmit={handleEditEngagement}
            />
          ) : loadingWorkspace && !activeEngagement ? (
            <div className="p-8 text-sm text-[#8B98A9]">Loading engagement workspace...</div>
          ) : !activeEngagement ? (
            <EngagementIntake mode="create" onSubmit={handleCreateEngagement} />
          ) : (
            <div className="max-w-[1200px] mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
              {/* Mobile Tab Switcher */}
              <div className="flex md:hidden items-center gap-1 overflow-x-auto pb-2 border-b border-[#1E293B]">
                {navTabs.map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id)}
                    className={`px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 ${
                      activeTab === tab.id
                        ? 'bg-[#172133] text-white'
                        : 'text-[#8B98A9]'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              {/* Contextual Breadcrumb */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-xs text-[#8B98A9]">
                  <span>Engagements</span>
                  <span aria-hidden="true">/</span>
                  <span className="text-[#E6EDF3] font-medium">{activeEngagement.name}</span>
                  <span aria-hidden="true">/</span>
                  <span className="font-mono text-[#64748B]">{activeEngagement.directoryPath}</span>
                </div>
                <div className="text-xs font-mono tabular-nums text-[#8B98A9]">
                  {logs.length} logs · {savedCommands.length} saved commands · {screenshots.length} screenshots
                </div>
              </div>

              {activeTab === 'console' && (
                <ConsoleTab
                  engagement={activeEngagement}
                  logs={logs}
                  pendingCommand={pendingConsoleCommand}
                  onConsumePendingCommand={() => setPendingConsoleCommand(null)}
                  onCommandLogged={handleCommandLogged}
                  onSaveCommand={handleSaveCommand}
                  onSaveScreenshot={handleSaveScreenshot}
                />
              )}

              {activeTab === 'commands' && (
                <SavedCommandsTab
                  engagement={activeEngagement}
                  savedCommands={savedCommands}
                  onSaveCommand={handleSaveCommand}
                  onUpdateCommand={handleUpdateSavedCommand}
                  onDeleteCommand={handleDeleteSavedCommand}
                  onRunInConsole={(cmd) => {
                    setPendingConsoleCommand(cmd);
                    setActiveTab('console');
                  }}
                />
              )}

              {activeTab === 'screenshots' && (
                <ScreenshotsTab
                  engagement={activeEngagement}
                  screenshots={screenshots}
                  logs={logs}
                  capabilities={capabilities}
                  onScreenshotCreated={(shot) => {
                    setScreenshots((prev) => [shot, ...prev]);
                    setEngagements((prev) =>
                      prev.map((e) =>
                        e.id === activeEngagement.id
                          ? { ...e, screenshotCount: e.screenshotCount + 1 }
                          : e
                      )
                    );
                  }}
                  onSaveScreenshot={handleSaveScreenshot}
                  onUpdateScreenshot={handleUpdateScreenshot}
                  onDeleteScreenshot={handleDeleteScreenshot}
                />
              )}

              {activeTab === 'files' && <FilesTab engagement={activeEngagement} />}

              {activeTab === 'report' && (
                <ReportTab
                  engagement={activeEngagement}
                  logs={logs}
                  savedCommands={savedCommands}
                  screenshots={screenshots}
                  findings={findings}
                  reports={reports}
                  onCreateFinding={handleCreateFinding}
                  onDeleteFinding={handleDeleteFinding}
                  onReportGenerated={(nextList) => setReports(nextList)}
                />
              )}
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
