import React, { useMemo, useState } from 'react';
import { FolderPlus, ArrowRight, ShieldCheck, Globe, FileText, X } from 'lucide-react';
import { WORKFLOW_PRESETS } from '../lib/playbooks';
import type { Engagement } from '../types';

interface EngagementIntakeProps {
  mode: 'create' | 'edit';
  initialEngagement?: Engagement;
  canCancel?: boolean;
  onCancel?: () => void;
  onSubmit: (payload: {
    name: string;
    scope: string;
    outOfScope: string;
    host: string;
    objective: string;
    workflowPreset: string;
  }) => Promise<void>;
}

function previewSlug(name: string): string {
  const cleaned = name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9-_]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 56);
  return cleaned.length >= 2 ? cleaned : 'new-engagement';
}

export function EngagementIntake({
  mode,
  initialEngagement,
  canCancel,
  onCancel,
  onSubmit,
}: EngagementIntakeProps) {
  const [name, setName] = useState(initialEngagement?.name || '');
  const [scope, setScope] = useState(initialEngagement?.scope || '');
  const [outOfScope, setOutOfScope] = useState(initialEngagement?.outOfScope || '');
  const [host, setHost] = useState(initialEngagement?.host || '');
  const [workflowPreset, setWorkflowPreset] = useState(initialEngagement?.workflowPreset || 'recon');
  const [objective, setObjective] = useState(
    initialEngagement?.objective || WORKFLOW_PRESETS[0].objectiveTemplate
  );
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const dirPreview = useMemo(() => {
    if (mode === 'edit' && initialEngagement) {
      return initialEngagement.directoryPath;
    }
    return `engagements/${previewSlug(name)}`;
  }, [mode, initialEngagement, name]);

  const handlePresetChange = (presetId: string) => {
    setWorkflowPreset(presetId);
    const found = WORKFLOW_PRESETS.find((p) => p.id === presetId);
    if (found && found.objectiveTemplate) {
      setObjective(found.objectiveTemplate);
    }
  };

  const handleFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!name.trim() || !scope.trim() || !host.trim() || !objective.trim()) {
      setError('Please complete the engagement name, scope, target host, and objective.');
      return;
    }

    setSubmitting(true);
    try {
      await onSubmit({
        name: name.trim(),
        scope: scope.trim(),
        outOfScope: outOfScope.trim(),
        host: host.trim(),
        objective: objective.trim(),
        workflowPreset,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save engagement.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-3xl mx-auto py-8 px-4 sm:px-6">
      <div className="flex items-start justify-between gap-4 mb-8">
        <div>
          <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-[#E6EDF3] text-balance">
            {mode === 'create' ? 'New Penetration Testing Engagement' : 'Edit Engagement Scope & Target'}
          </h1>
          <p className="mt-2 text-sm text-[#8B98A9] max-w-2xl leading-relaxed">
            {mode === 'create'
              ? 'Define your authorized scope, primary target host, and assessment objective. ScopeVault creates a dedicated directory on disk to automatically store command logs, saved scripts, screenshots, and reports.'
              : 'Update the authorized scope boundaries, primary host, or objective for this engagement directory.'}
          </p>
        </div>
        {canCancel && onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="p-2 text-[#8B98A9] hover:text-[#E6EDF3] hover:bg-[#18202E] rounded-lg transition-colors"
            aria-label="Close form"
          >
            <X className="w-5 h-5" />
          </button>
        )}
      </div>

      <form onSubmit={handleFormSubmit} className="space-y-6 bg-[#111722] border border-[#232E41] rounded-xl p-6 sm:p-8">
        {error && (
          <div className="p-3.5 rounded-lg bg-red-500/10 border border-red-500/30 text-sm text-red-200">
            {error}
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div>
            <label htmlFor="eng-name" className="block text-sm font-medium text-[#E6EDF3] mb-2">
              Engagement Name
            </label>
            <input
              id="eng-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Acme External Audit"
              required
              className="w-full px-3.5 py-2.5 bg-[#0B0F17] border border-[#253042] rounded-lg text-sm text-[#E6EDF3] placeholder-[#586577] focus:outline-none focus:border-blue-500 transition-colors"
            />
            <p className="mt-2 text-xs text-[#8B98A9] font-mono truncate">
              Directory: {dirPreview}/
            </p>
          </div>

          <div>
            <label htmlFor="eng-host" className="block text-sm font-medium text-[#E6EDF3] mb-2">
              Primary Target Host
            </label>
            <div className="relative">
              <Globe className="w-4 h-4 text-[#64748B] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="eng-host"
                type="text"
                value={host}
                onChange={(e) => setHost(e.target.value)}
                placeholder="e.g. example.com or https://app.example.com"
                required
                className="w-full pl-10 pr-3.5 py-2.5 bg-[#0B0F17] border border-[#253042] rounded-lg text-sm font-mono text-[#E6EDF3] placeholder-[#586577] focus:outline-none focus:border-blue-500 transition-colors"
              />
            </div>
            <p className="mt-2 text-xs text-[#8B98A9]">
              IP address, domain, or base URL used to pre-fill command playbooks.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div>
            <label htmlFor="eng-scope" className="block text-sm font-medium text-[#E6EDF3] mb-2">
              Authorized Scope
            </label>
            <textarea
              id="eng-scope"
              rows={3}
              value={scope}
              onChange={(e) => setScope(e.target.value)}
              placeholder="e.g. *.example.com, 203.0.113.0/24, API gateway endpoints"
              required
              className="w-full px-3.5 py-2.5 bg-[#0B0F17] border border-[#253042] rounded-lg text-sm text-[#E6EDF3] placeholder-[#586577] focus:outline-none focus:border-blue-500 transition-colors resize-y"
            />
          </div>

          <div>
            <label htmlFor="eng-out-scope" className="block text-sm font-medium text-[#E6EDF3] mb-2">
              Out-of-Scope Exclusions <span className="text-[#64748B] font-normal">(Optional)</span>
            </label>
            <textarea
              id="eng-out-scope"
              rows={3}
              value={outOfScope}
              onChange={(e) => setOutOfScope(e.target.value)}
              placeholder="e.g. DoS/load testing, production billing portal, third-party SaaS"
              className="w-full px-3.5 py-2.5 bg-[#0B0F17] border border-[#253042] rounded-lg text-sm text-[#E6EDF3] placeholder-[#586577] focus:outline-none focus:border-blue-500 transition-colors resize-y"
            />
          </div>
        </div>

        <div>
          <span className="block text-sm font-medium text-[#E6EDF3] mb-2.5">
            Assessment Focus
          </span>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {WORKFLOW_PRESETS.map((preset) => {
              const active = workflowPreset === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => handlePresetChange(preset.id)}
                  className={`text-left px-4 py-3 rounded-lg border text-sm transition-colors ${
                    active
                      ? 'bg-blue-600/15 border-blue-500/60 text-[#E6EDF3]'
                      : 'bg-[#0B0F17] border-[#232E41] text-[#94A3B8] hover:border-[#34435B] hover:text-[#E6EDF3]'
                  }`}
                >
                  <div className="font-medium">{preset.label}</div>
                  <div className="text-xs text-[#64748B] mt-0.5">
                    {preset.commands.length} starter playbook commands
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        <div>
          <label htmlFor="eng-objective" className="block text-sm font-medium text-[#E6EDF3] mb-2">
            What would you like to do?
          </label>
          <textarea
            id="eng-objective"
            rows={3}
            value={objective}
            onChange={(e) => setObjective(e.target.value)}
            placeholder="Describe the goals, test cases, or specific vulnerabilities you plan to investigate..."
            required
            className="w-full px-3.5 py-2.5 bg-[#0B0F17] border border-[#253042] rounded-lg text-sm text-[#E6EDF3] placeholder-[#586577] focus:outline-none focus:border-blue-500 transition-colors resize-y"
          />
        </div>

        {mode === 'create' && (
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2 pt-2 border-t border-[#1E293B] text-xs text-[#8B98A9]">
            <span className="inline-flex items-center gap-1.5">
              <FolderPlus className="w-3.5 h-3.5 text-blue-400" />
              Auto-creates logs/, commands/, screenshots/, reports/
            </span>
            <span className="inline-flex items-center gap-1.5">
              <FileText className="w-3.5 h-3.5 text-blue-400" />
              Every executed command saved to .log file
            </span>
            <span className="inline-flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-blue-400" />
              Loopback &amp; metadata targets blocked on live probes
            </span>
          </div>
        )}

        <div className="flex items-center justify-end gap-3 pt-2">
          {canCancel && onCancel && (
            <button
              type="button"
              onClick={onCancel}
              className="px-4 py-2.5 text-sm font-medium text-[#94A3B8] hover:text-[#E6EDF3] transition-colors whitespace-nowrap shrink-0"
            >
              Cancel
            </button>
          )}
          <button
            type="submit"
            disabled={submitting}
            className="inline-flex items-center gap-2 px-5 py-2.5 bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            {submitting
              ? mode === 'create'
                ? 'Creating Directory...'
                : 'Saving...'
              : mode === 'create'
              ? 'Create Engagement Workspace'
              : 'Save Changes'}
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </form>
    </div>
  );
}
