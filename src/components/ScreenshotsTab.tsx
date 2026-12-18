import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  Upload,
  Terminal,
  Trash2,
  Download,
  Maximize2,
  X,
  Clipboard,
  AlertTriangle,
} from 'lucide-react';
import { formatBytes, formatTimestamp, renderConsoleSnapshotPng } from '../lib/playbooks';
import type {
  CommandLogEntry,
  Engagement,
  FindingSeverity,
  ScreenshotEntry,
  SystemCapabilities,
} from '../types';

interface ScreenshotsTabProps {
  engagement: Engagement;
  screenshots: ScreenshotEntry[];
  logs: CommandLogEntry[];
  capabilities: SystemCapabilities | null;
  onScreenshotCreated: (shot: ScreenshotEntry) => void;
  onSaveScreenshot: (payload: {
    dataUrl: string;
    title: string;
    caption: string;
    source: 'screen-capture' | 'console-snapshot' | 'upload';
    linkedLogId?: string;
    linkedCommand?: string;
    severity?: FindingSeverity;
    includeInReport: boolean;
  }) => Promise<void>;
  onUpdateScreenshot: (
    shotId: string,
    patch: Partial<Pick<ScreenshotEntry, 'title' | 'caption' | 'severity' | 'includeInReport'>>
  ) => Promise<void>;
  onDeleteScreenshot: (shotId: string) => Promise<void>;
}

const SEVERITIES: Array<'' | FindingSeverity> = ['', 'Critical', 'High', 'Medium', 'Low', 'Info'];

export function ScreenshotsTab({
  engagement,
  screenshots,
  logs,
  capabilities,
  onScreenshotCreated,
  onSaveScreenshot,
  onUpdateScreenshot,
  onDeleteScreenshot,
}: ScreenshotsTabProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [pendingImage, setPendingImage] = useState<{
    dataUrl: string;
    source: 'screen-capture' | 'console-snapshot' | 'upload';
    linkedLogId?: string;
    linkedCommand?: string;
  } | null>(null);

  const [title, setTitle] = useState('');
  const [caption, setCaption] = useState('');
  const [severity, setSeverity] = useState<'' | FindingSeverity>('');
  const [includeInReport, setIncludeInReport] = useState(true);
  const [saving, setSaving] = useState(false);
  const [capturingDesktop, setCapturingDesktop] = useState(false);
  const [captureError, setCaptureError] = useState<string | null>(null);

  const [selectedLogId, setSelectedLogId] = useState<string>(logs[0]?.id || '');
  const [lightboxShot, setLightboxShot] = useState<ScreenshotEntry | null>(null);

  useEffect(() => {
    if (!selectedLogId && logs[0]) {
      setSelectedLogId(logs[0].id);
    }
  }, [logs, selectedLogId]);

  // Listen for Ctrl+V clipboard image paste while Screenshots tab is open
  useEffect(() => {
    const handlePaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of items) {
        if (item.type.startsWith('image/')) {
          const blob = item.getAsFile();
          if (!blob) continue;
          const reader = new FileReader();
          reader.onload = () => {
            if (typeof reader.result === 'string') {
              setCaptureError(null);
              setPendingImage({ dataUrl: reader.result, source: 'upload' });
              setTitle(`Clipboard evidence ${new Date().toISOString().slice(11, 19)}`);
              setCaption('');
            }
          };
          reader.readAsDataURL(blob);
          break;
        }
      }
    };
    window.addEventListener('paste', handlePaste);
    return () => window.removeEventListener('paste', handlePaste);
  }, []);

  const handleScreenCapture = async () => {
    setCaptureError(null);
    if (!navigator.mediaDevices || !navigator.mediaDevices.getDisplayMedia) {
      setCaptureError(
        'Screen capture API is unavailable in this browser context. Use "Snapshot Log Output" or paste/upload a screenshot below.'
      );
      return;
    }

    let stream: MediaStream | null = null;
    try {
      stream = await navigator.mediaDevices.getDisplayMedia({
        video: { displaySurface: 'window' } as MediaTrackConstraints,
        audio: false,
      });

      const video = document.createElement('video');
      video.srcObject = stream;
      video.muted = true;
      await video.play();

      await new Promise((r) => setTimeout(r, 200));
      const canvas = document.createElement('canvas');
      canvas.width = video.videoWidth || 1280;
      canvas.height = video.videoHeight || 720;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Unable to read frame buffer.');
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

      const dataUrl = canvas.toDataURL('image/png');
      setPendingImage({ dataUrl, source: 'screen-capture' });
      setTitle(`Screen capture ${new Date().toISOString().slice(11, 19)}`);
      setCaption('');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Screen capture was cancelled or blocked.';
      setCaptureError(
        `${msg} If browser iframe permissions restrict display capture, paste an OS screenshot (Ctrl+V / Cmd+V), upload an image, or snapshot any command log.`
      );
    } finally {
      if (stream) {
        for (const track of stream.getTracks()) track.stop();
      }
    }
  };

  const handleSnapshotLog = async () => {
    setCaptureError(null);
    const log = logs.find((l) => l.id === selectedLogId) || logs[0];
    if (!log) {
      setCaptureError('Run or log a command in the Console first before taking a log snapshot.');
      return;
    }
    try {
      const res = await fetch(
        `/api/engagements/${encodeURIComponent(engagement.id)}/logs/${encodeURIComponent(log.id)}`
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not load log content.');

      const dataUrl = renderConsoleSnapshotPng({
        engagementName: engagement.name,
        host: engagement.host,
        command: log.command,
        timestamp: log.startedAt,
        output: data.content,
        statusLabel: `${log.status.toUpperCase()} (${log.exitCode ?? '-'})`,
      });
      setPendingImage({
        dataUrl,
        source: 'console-snapshot',
        linkedLogId: log.id,
        linkedCommand: log.command,
      });
      setTitle(`${log.command.split(/\s+/)[0]} output evidence`);
      setCaption(`Command output from "${log.command}"`);
    } catch (err) {
      setCaptureError(err instanceof Error ? err.message : 'Failed to render console snapshot.');
    }
  };

  const handleKaliDesktopCapture = async () => {
    setCaptureError(null);
    setCapturingDesktop(true);
    try {
      const res = await fetch(
        `/api/engagements/${encodeURIComponent(engagement.id)}/screenshots/capture-desktop`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            title: `Kali desktop ${new Date().toISOString().slice(11, 19)}`,
            caption: `Captured via ${capabilities?.desktopScreenshotTool || 'Linux desktop tool'}`,
            delaySeconds: 1,
            includeInReport: true,
          }),
        }
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Desktop screenshot failed.');
      onScreenshotCreated(data.screenshot);
    } catch (err) {
      setCaptureError(err instanceof Error ? err.message : 'Desktop screenshot failed.');
    } finally {
      setCapturingDesktop(false);
    }
  };

  const handleFileSelect = (file: File | undefined) => {
    if (!file) return;
    setCaptureError(null);
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      setCaptureError('Only PNG, JPEG, and WEBP image files are supported.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setPendingImage({ dataUrl: reader.result, source: 'upload' });
        setTitle(file.name.replace(/\.[^.]+$/, ''));
        setCaption('');
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSavePending = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pendingImage || !title.trim()) return;
    setSaving(true);
    try {
      await onSaveScreenshot({
        dataUrl: pendingImage.dataUrl,
        title: title.trim(),
        caption: caption.trim(),
        source: pendingImage.source,
        linkedLogId: pendingImage.linkedLogId,
        linkedCommand: pendingImage.linkedCommand,
        severity: severity || undefined,
        includeInReport,
      });
      setPendingImage(null);
      setTitle('');
      setCaption('');
      setSeverity('');
    } catch (err) {
      setCaptureError(err instanceof Error ? err.message : 'Failed to save screenshot.');
    } finally {
      setSaving(false);
    }
  };

  const imageUrl = (shot: ScreenshotEntry) =>
    `/api/engagements/${encodeURIComponent(engagement.id)}/file-content?path=${encodeURIComponent(
      shot.relativePath
    )}`;

  return (
    <div className="space-y-6">
      {/* Capture Controls */}
      <div className="bg-[#111722] border border-[#232E41] rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-[#E6EDF3]">Screenshot Evidence Capture</h2>
            <p className="text-xs text-[#8B98A9] mt-0.5">
              Captured PNGs are stored inside{' '}
              <span className="font-mono text-[#CBD5E1]">{engagement.directoryPath}/screenshots/</span>{' '}
              for reporting and analysis. Press <kbd className="px-1.5 py-0.5 bg-[#0B0F17] border border-[#253042] rounded text-[11px] font-mono">Ctrl+V</kbd> anywhere here to paste from clipboard.
            </p>
          </div>
        </div>

        <div className={`grid grid-cols-1 ${capabilities?.desktopScreenshotTool ? 'md:grid-cols-2 xl:grid-cols-4' : 'md:grid-cols-3'} gap-3`}>
          {capabilities?.desktopScreenshotTool && (
            <button
              type="button"
              onClick={handleKaliDesktopCapture}
              disabled={capturingDesktop}
              className="flex items-center gap-3 p-4 bg-[#0B0F17] hover:bg-[#161F2E] border border-[#253042] hover:border-blue-500/50 rounded-xl text-left transition-colors disabled:opacity-50"
            >
              <div className="p-2.5 rounded-lg bg-blue-600/15 text-blue-400 shrink-0">
                <Camera className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-medium text-[#E6EDF3]">
                  {capturingDesktop ? 'Capturing...' : 'Capture Kali Desktop'}
                </div>
                <div className="text-xs text-[#64748B] mt-0.5 font-mono truncate">
                  Native {capabilities.desktopScreenshotTool}
                </div>
              </div>
            </button>
          )}

          <button
            type="button"
            onClick={handleScreenCapture}
            className="flex items-center gap-3 p-4 bg-[#0B0F17] hover:bg-[#161F2E] border border-[#253042] hover:border-blue-500/50 rounded-xl text-left transition-colors"
          >
            <div className="p-2.5 rounded-lg bg-blue-600/15 text-blue-400 shrink-0">
              <Camera className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="text-sm font-medium text-[#E6EDF3]">Capture Screen / Window</div>
              <div className="text-xs text-[#64748B] mt-0.5">Grab a browser tab, terminal, or tool window</div>
            </div>
          </button>

          <div className="flex flex-col justify-between gap-2 p-4 bg-[#0B0F17] border border-[#253042] rounded-xl">
            <div className="flex items-center gap-2.5">
              <Terminal className="w-4 h-4 text-blue-400 shrink-0" />
              <span className="text-sm font-medium text-[#E6EDF3]">Snapshot Logged Output</span>
            </div>
            <div className="flex items-center gap-2">
              <select
                value={selectedLogId}
                onChange={(e) => setSelectedLogId(e.target.value)}
                disabled={logs.length === 0}
                className="flex-1 min-w-0 px-2.5 py-1.5 bg-[#111722] border border-[#253042] rounded-lg font-mono text-xs text-[#CBD5E1] focus:outline-none"
              >
                {logs.length === 0 ? (
                  <option value="">No logs yet</option>
                ) : (
                  logs.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.command.slice(0, 36)}
                    </option>
                  ))
                )}
              </select>
              <button
                type="button"
                onClick={handleSnapshotLog}
                disabled={logs.length === 0}
                className="px-3 py-1.5 bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-white text-xs font-medium rounded-lg whitespace-nowrap shrink-0"
              >
                Render PNG
              </button>
            </div>
          </div>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="flex items-center gap-3 p-4 bg-[#0B0F17] hover:bg-[#161F2E] border border-[#253042] hover:border-blue-500/50 rounded-xl text-left transition-colors"
          >
            <div className="p-2.5 rounded-lg bg-[#1A2435] text-[#CBD5E1] shrink-0">
              <Upload className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="text-sm font-medium text-[#E6EDF3]">Upload or Paste Image</div>
              <div className="text-xs text-[#64748B] mt-0.5 inline-flex items-center gap-1">
                <Clipboard className="w-3 h-3" /> PNG, JPG, WEBP or Ctrl+V
              </div>
            </div>
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="hidden"
            onChange={(e) => handleFileSelect(e.target.files?.[0])}
          />
        </div>

        {captureError && (
          <div className="flex items-start gap-2.5 p-3.5 rounded-lg bg-amber-500/10 border border-amber-500/30 text-xs text-amber-200">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
            <span>{captureError}</span>
          </div>
        )}
      </div>

      {/* Pending Capture Staging Form */}
      {pendingImage && (
        <form
          onSubmit={handleSavePending}
          className="bg-[#111722] border border-blue-500/40 rounded-xl p-5 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-[#E6EDF3]">Review &amp; Save Evidence Screenshot</h3>
            <button
              type="button"
              onClick={() => setPendingImage(null)}
              className="text-xs text-[#8B98A9] hover:text-[#E6EDF3]"
            >
              Discard
            </button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
            <div className="bg-[#090D14] border border-[#232E41] rounded-lg overflow-hidden">
              <img
                src={pendingImage.dataUrl}
                alt="Captured screenshot preview"
                className="w-full max-h-80 object-contain"
              />
            </div>

            <div className="space-y-3.5">
              <div>
                <label className="block text-xs font-medium text-[#CBD5E1] mb-1">Title</label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  required
                  className="w-full px-3.5 py-2 bg-[#0B0F17] border border-[#253042] rounded-lg text-sm text-[#E6EDF3] focus:outline-none focus:border-blue-500"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#CBD5E1] mb-1">
                  Caption / Analysis Notes
                </label>
                <textarea
                  rows={3}
                  value={caption}
                  onChange={(e) => setCaption(e.target.value)}
                  placeholder="Explain what vulnerability, header, or service state this screenshot demonstrates..."
                  className="w-full px-3.5 py-2 bg-[#0B0F17] border border-[#253042] rounded-lg text-sm text-[#E6EDF3] focus:outline-none focus:border-blue-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#CBD5E1] mb-1">Severity Tag</label>
                  <select
                    value={severity}
                    onChange={(e) => setSeverity(e.target.value as '' | FindingSeverity)}
                    className="w-full px-3 py-2 bg-[#0B0F17] border border-[#253042] rounded-lg text-xs text-[#E6EDF3]"
                  >
                    {SEVERITIES.map((s) => (
                      <option key={s || 'none'} value={s}>
                        {s || 'None / Informational'}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex items-end pb-2">
                  <label className="inline-flex items-center gap-2 text-xs text-[#CBD5E1] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={includeInReport}
                      onChange={(e) => setIncludeInReport(e.target.checked)}
                      className="rounded border-[#334155] bg-[#0B0F17] text-blue-600"
                    />
                    Include in Report
                  </label>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-xs font-medium rounded-lg"
                >
                  {saving ? 'Saving PNG...' : `Save to ${engagement.directoryPath}/screenshots/`}
                </button>
              </div>
            </div>
          </div>
        </form>
      )}

      {/* Gallery */}
      {screenshots.length === 0 ? (
        <div className="bg-[#111722] border border-[#232E41] rounded-xl p-12 text-center space-y-2">
          <Camera className="w-8 h-8 text-[#334155] mx-auto" />
          <div className="text-sm font-medium text-[#E6EDF3]">No screenshots captured yet</div>
          <p className="text-xs text-[#64748B] max-w-md mx-auto">
            Capture a browser/tool window, render any logged command output to PNG, or paste from your clipboard.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
          {screenshots.map((shot) => (
            <div
              key={shot.id}
              className="bg-[#111722] border border-[#232E41] rounded-xl overflow-hidden flex flex-col"
            >
              <div
                onClick={() => setLightboxShot(shot)}
                className="relative bg-[#090D14] aspect-video cursor-pointer group overflow-hidden border-b border-[#1E293B]"
              >
                <img
                  src={imageUrl(shot)}
                  alt={shot.title}
                  className="w-full h-full object-cover object-top"
                  referrerPolicy="no-referrer"
                />
                <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                  <span className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#0B0F17]/90 rounded-lg text-xs text-white border border-[#253042]">
                    <Maximize2 className="w-3.5 h-3.5" />
                    Inspect
                  </span>
                </div>
              </div>

              <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                <div>
                  <div className="text-sm font-semibold text-[#E6EDF3] line-clamp-1">
                    {shot.title}
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-[#8B98A9] font-mono">
                    {shot.severity && (
                      <>
                        <span
                          className={
                            shot.severity === 'Critical' || shot.severity === 'High'
                              ? 'text-red-400'
                              : shot.severity === 'Medium'
                              ? 'text-amber-400'
                              : 'text-blue-400'
                          }
                        >
                          {shot.severity}
                        </span>
                        <span aria-hidden="true">·</span>
                      </>
                    )}
                    <span>{formatTimestamp(shot.capturedAt)}</span>
                    <span aria-hidden="true">·</span>
                    <span>{formatBytes(shot.sizeBytes)}</span>
                  </div>
                  {shot.caption && (
                    <p className="mt-2 text-xs text-[#94A3B8] line-clamp-2 leading-relaxed">
                      {shot.caption}
                    </p>
                  )}
                </div>

                <div className="flex items-center justify-between pt-2 border-t border-[#1E293B]">
                  <button
                    type="button"
                    onClick={() =>
                      void onUpdateScreenshot(shot.id, { includeInReport: !shot.includeInReport })
                    }
                    className={`text-xs font-medium ${
                      shot.includeInReport ? 'text-blue-400' : 'text-[#64748B]'
                    }`}
                  >
                    {shot.includeInReport ? 'Included in Report' : 'Excluded'}
                  </button>

                  <div className="flex items-center gap-2">
                    <a
                      href={`${imageUrl(shot)}&download=1`}
                      download={shot.filename}
                      className="p-1.5 text-[#8B98A9] hover:text-[#E6EDF3]"
                      aria-label="Download screenshot"
                    >
                      <Download className="w-4 h-4" />
                    </a>
                    <button
                      type="button"
                      onClick={() => void onDeleteScreenshot(shot.id)}
                      className="p-1.5 text-[#64748B] hover:text-red-400"
                      aria-label="Delete screenshot"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Lightbox Modal */}
      {lightboxShot && (
        <div
          className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4 sm:p-8"
          onClick={() => setLightboxShot(null)}
        >
          <div
            className="max-w-5xl w-full bg-[#111722] border border-[#253042] rounded-xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-[#232E41]">
              <div>
                <div className="text-sm font-semibold text-[#E6EDF3]">{lightboxShot.title}</div>
                <div className="text-xs font-mono text-[#8B98A9]">{lightboxShot.relativePath}</div>
              </div>
              <button
                type="button"
                onClick={() => setLightboxShot(null)}
                className="p-1.5 text-[#8B98A9] hover:text-[#E6EDF3]"
                aria-label="Close preview"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-4 bg-[#090D14] flex justify-center max-h-[75vh] overflow-auto">
              <img
                src={imageUrl(lightboxShot)}
                alt={lightboxShot.title}
                className="max-w-full h-auto object-contain"
                referrerPolicy="no-referrer"
              />
            </div>
            {lightboxShot.caption && (
              <div className="px-5 py-3 text-xs text-[#CBD5E1] border-t border-[#232E41]">
                {lightboxShot.caption}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
