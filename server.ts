import 'dotenv/config';
import express from 'express';
import fs from 'node:fs/promises';
import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { executePentestCommand } from './server/probes.ts';
import {
  captureKaliDesktopPng,
  detectDesktopScreenshotTool,
  detectLinuxDistro,
  getInstalledKaliTools,
  isInternalTargetsAllowed,
} from './server/kali.ts';
import {
  ENGAGEMENTS_ROOT,
  appendCommandLog,
  createEngagement,
  deleteEngagement,
  deleteFinding,
  deleteSavedCommand,
  deleteScreenshot,
  ensureEngagementsRoot,
  generateEngagementReport,
  getEngagement,
  getEngagementFileTree,
  listCommandLogs,
  listEngagements,
  listFindings,
  listReports,
  listSavedCommands,
  listScreenshots,
  readCommandLogContent,
  resolveEngagementDir,
  resolveSafeSubpath,
  saveCommandSnippet,
  saveFinding,
  saveScreenshot,
  updateEngagement,
  updateSavedCommand,
  updateScreenshot,
} from './server/storage.ts';
import type { CommandPhase, FindingSeverity, FindingStatus } from './src/types.ts';

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

async function startServer() {
  await ensureEngagementsRoot();

  const app = express();
  app.use(express.json({ limit: '25mb' }));

  app.get('/api/system/capabilities', (_req, res) => {
    const { distroName, isKali } = detectLinuxDistro();
    const { installedTools, missingSuggestedTools } = getInstalledKaliTools();
    res.json({
      platform: os.platform(),
      distroName,
      isKali,
      allowInternalTargets: isInternalTargetsAllowed(),
      engagementsRoot: ENGAGEMENTS_ROOT,
      desktopScreenshotTool: detectDesktopScreenshotTool(),
      installedTools,
      missingSuggestedTools,
    });
  });

  // Engagements CRUD
  app.get('/api/engagements', async (_req, res) => {
    try {
      const engagements = await listEngagements();
      res.json({ engagements });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to list engagements.' });
    }
  });

  app.post('/api/engagements', async (req, res) => {
    try {
      const { name, scope, outOfScope, host, objective, workflowPreset } = req.body ?? {};
      if (typeof name !== 'string' || !name.trim()) {
        res.status(400).json({ error: 'Engagement name is required.' });
        return;
      }
      if (typeof scope !== 'string' || !scope.trim()) {
        res.status(400).json({ error: 'Target scope is required.' });
        return;
      }
      if (typeof host !== 'string' || !host.trim()) {
        res.status(400).json({ error: 'Target host is required.' });
        return;
      }
      if (typeof objective !== 'string' || !objective.trim()) {
        res.status(400).json({ error: 'Objective ("What you would like to do") is required.' });
        return;
      }

      const created = await createEngagement({
        name,
        scope,
        outOfScope: typeof outOfScope === 'string' ? outOfScope : '',
        host,
        objective,
        workflowPreset: typeof workflowPreset === 'string' ? workflowPreset : 'recon',
      });
      res.status(201).json({ engagement: created });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to create engagement.' });
    }
  });

  app.get('/api/engagements/:id', async (req, res) => {
    try {
      const engagement = await getEngagement(req.params.id);
      const [logs, savedCommands, screenshots, findings, reports] = await Promise.all([
        listCommandLogs(req.params.id),
        listSavedCommands(req.params.id),
        listScreenshots(req.params.id),
        listFindings(req.params.id),
        listReports(req.params.id),
      ]);
      res.json({ engagement, logs, savedCommands, screenshots, findings, reports });
    } catch (err) {
      res.status(404).json({ error: err instanceof Error ? err.message : 'Engagement not found.' });
    }
  });

  app.patch('/api/engagements/:id', async (req, res) => {
    try {
      const { name, scope, outOfScope, host, objective, workflowPreset } = req.body ?? {};
      const updated = await updateEngagement(req.params.id, {
        name,
        scope,
        outOfScope,
        host,
        objective,
        workflowPreset,
      });
      res.json({ engagement: updated });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to update engagement.' });
    }
  });

  app.delete('/api/engagements/:id', async (req, res) => {
    try {
      await deleteEngagement(req.params.id);
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to delete engagement.' });
    }
  });

  // Execute live command & auto-log output to disk
  app.post('/api/engagements/:id/commands/run', async (req, res) => {
    try {
      const dir = resolveEngagementDir(req.params.id);
      await getEngagement(req.params.id);

      const { command } = req.body ?? {};
      if (typeof command !== 'string' || !command.trim()) {
        res.status(400).json({ error: 'Command is required.' });
        return;
      }

      const startedAt = new Date().toISOString();
      const result = await executePentestCommand(command, dir);
      const finishedAt = new Date().toISOString();

      const { logEntry, fullOutput } = await appendCommandLog(req.params.id, {
        command: command.trim(),
        source: 'executed',
        runnerMode: result.runnerMode,
        exitCode: result.exitCode,
        status: result.status,
        durationMs: result.durationMs,
        startedAt,
        finishedAt,
        output: result.output,
      });

      res.json({ logEntry, content: fullOutput, rawOutput: result.output });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Command execution failed.' });
    }
  });

  // Log external command output (e.g. run locally on Kali/workstation) to disk
  app.post('/api/engagements/:id/commands/log-external', async (req, res) => {
    try {
      await getEngagement(req.params.id);
      const { command, output, exitCode } = req.body ?? {};
      if (typeof command !== 'string' || !command.trim()) {
        res.status(400).json({ error: 'Command is required.' });
        return;
      }
      if (typeof output !== 'string' || !output.trim()) {
        res.status(400).json({ error: 'Command output is required.' });
        return;
      }
      const parsedCode = typeof exitCode === 'number' && Number.isInteger(exitCode) ? exitCode : 0;
      const now = new Date().toISOString();
      const { logEntry, fullOutput } = await appendCommandLog(req.params.id, {
        command: command.trim(),
        source: 'external',
        runnerMode: 'external workstation log',
        exitCode: parsedCode,
        status: parsedCode === 0 ? 'success' : 'error',
        durationMs: 0,
        startedAt: now,
        finishedAt: now,
        output: output.trimEnd(),
      });

      res.status(201).json({ logEntry, content: fullOutput, rawOutput: output.trimEnd() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to log external command.' });
    }
  });

  app.get('/api/engagements/:id/logs/:logId', async (req, res) => {
    try {
      const data = await readCommandLogContent(req.params.id, req.params.logId);
      res.json(data);
    } catch (err) {
      res.status(404).json({ error: err instanceof Error ? err.message : 'Log not found.' });
    }
  });

  // Saved commands for reporting & analysis
  app.post('/api/engagements/:id/saved-commands', async (req, res) => {
    try {
      const { title, command, phase, notes, tags, includeInReport, lastRunLogId } = req.body ?? {};
      if (typeof title !== 'string' || !title.trim() || typeof command !== 'string' || !command.trim()) {
        res.status(400).json({ error: 'Title and command are required.' });
        return;
      }
      const validPhases: CommandPhase[] = [
        'Recon',
        'Enumeration',
        'Vulnerability',
        'Exploitation',
        'Post-Exploitation',
        'Reporting',
      ];
      const safePhase: CommandPhase = validPhases.includes(phase) ? phase : 'Recon';
      const saved = await saveCommandSnippet(req.params.id, {
        title,
        command,
        phase: safePhase,
        notes: typeof notes === 'string' ? notes : '',
        tags: Array.isArray(tags) ? tags.filter((t): t is string => typeof t === 'string') : [],
        includeInReport: typeof includeInReport === 'boolean' ? includeInReport : true,
        lastRunLogId: typeof lastRunLogId === 'string' ? lastRunLogId : undefined,
      });
      res.status(201).json({ savedCommand: saved });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to save command.' });
    }
  });

  app.patch('/api/engagements/:id/saved-commands/:commandId', async (req, res) => {
    try {
      const updated = await updateSavedCommand(req.params.id, req.params.commandId, req.body ?? {});
      res.json({ savedCommand: updated });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to update saved command.' });
    }
  });

  app.delete('/api/engagements/:id/saved-commands/:commandId', async (req, res) => {
    try {
      await deleteSavedCommand(req.params.id, req.params.commandId);
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to delete saved command.' });
    }
  });

  // Screenshots
  app.post('/api/engagements/:id/screenshots', async (req, res) => {
    try {
      const { dataUrl, title, caption, source, linkedLogId, linkedCommand, severity, includeInReport } = req.body ?? {};
      if (typeof dataUrl !== 'string' || typeof title !== 'string' || !title.trim()) {
        res.status(400).json({ error: 'Screenshot image data and title are required.' });
        return;
      }
      const validSources = ['screen-capture', 'console-snapshot', 'upload'] as const;
      const safeSource = validSources.includes(source) ? source : 'upload';
      const validSeverities: FindingSeverity[] = ['Critical', 'High', 'Medium', 'Low', 'Info'];
      const safeSeverity = validSeverities.includes(severity) ? severity : undefined;

      const entry = await saveScreenshot(req.params.id, {
        dataUrl,
        title,
        caption: typeof caption === 'string' ? caption : '',
        source: safeSource,
        linkedLogId: typeof linkedLogId === 'string' ? linkedLogId : undefined,
        linkedCommand: typeof linkedCommand === 'string' ? linkedCommand : undefined,
        severity: safeSeverity,
        includeInReport: typeof includeInReport === 'boolean' ? includeInReport : true,
      });
      res.status(201).json({ screenshot: entry });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to save screenshot.' });
    }
  });

  app.post('/api/engagements/:id/screenshots/capture-desktop', async (req, res) => {
    try {
      await getEngagement(req.params.id);
      const { title, caption, delaySeconds, severity, includeInReport } = req.body ?? {};
      const dataUrl = await captureKaliDesktopPng(typeof delaySeconds === 'number' ? delaySeconds : 2);
      const validSeverities: FindingSeverity[] = ['Critical', 'High', 'Medium', 'Low', 'Info'];
      const safeSeverity = validSeverities.includes(severity) ? severity : undefined;

      const entry = await saveScreenshot(req.params.id, {
        dataUrl,
        title: typeof title === 'string' && title.trim() ? title.trim() : `Kali desktop ${new Date().toISOString().slice(11, 19)}`,
        caption: typeof caption === 'string' ? caption : '',
        source: 'screen-capture',
        severity: safeSeverity,
        includeInReport: typeof includeInReport === 'boolean' ? includeInReport : true,
      });
      res.status(201).json({ screenshot: entry });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Desktop screenshot failed.' });
    }
  });

  app.patch('/api/engagements/:id/screenshots/:shotId', async (req, res) => {
    try {
      const updated = await updateScreenshot(req.params.id, req.params.shotId, req.body ?? {});
      res.json({ screenshot: updated });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to update screenshot.' });
    }
  });

  app.delete('/api/engagements/:id/screenshots/:shotId', async (req, res) => {
    try {
      await deleteScreenshot(req.params.id, req.params.shotId);
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to delete screenshot.' });
    }
  });

  // Findings
  app.post('/api/engagements/:id/findings', async (req, res) => {
    try {
      const { title, severity, status, description, remediation, linkedLogIds, linkedScreenshotIds } = req.body ?? {};
      if (typeof title !== 'string' || !title.trim() || typeof description !== 'string' || !description.trim()) {
        res.status(400).json({ error: 'Finding title and description are required.' });
        return;
      }
      const validSeverities: FindingSeverity[] = ['Critical', 'High', 'Medium', 'Low', 'Info'];
      const validStatuses: FindingStatus[] = ['Open', 'Verified', 'Mitigated'];

      const finding = await saveFinding(req.params.id, {
        title,
        severity: validSeverities.includes(severity) ? severity : 'Medium',
        status: validStatuses.includes(status) ? status : 'Open',
        description,
        remediation: typeof remediation === 'string' ? remediation : '',
        linkedLogIds: Array.isArray(linkedLogIds) ? linkedLogIds : [],
        linkedScreenshotIds: Array.isArray(linkedScreenshotIds) ? linkedScreenshotIds : [],
      });
      res.status(201).json({ finding });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to save finding.' });
    }
  });

  app.delete('/api/engagements/:id/findings/:findingId', async (req, res) => {
    try {
      await deleteFinding(req.params.id, req.params.findingId);
      res.json({ ok: true });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to delete finding.' });
    }
  });

  // Filesystem explorer & safe file content serving
  app.get('/api/engagements/:id/files', async (req, res) => {
    try {
      const tree = await getEngagementFileTree(req.params.id);
      res.json({ tree });
    } catch (err) {
      res.status(404).json({ error: err instanceof Error ? err.message : 'Files not found.' });
    }
  });

  app.get('/api/engagements/:id/file-content', async (req, res) => {
    try {
      const relPath = typeof req.query.path === 'string' ? req.query.path : '';
      if (!relPath) {
        res.status(400).json({ error: 'File path is required.' });
        return;
      }
      const dir = resolveEngagementDir(req.params.id);
      const fullPath = resolveSafeSubpath(dir, relPath);
      const stat = await fs.stat(fullPath);
      if (!stat.isFile()) {
        res.status(400).json({ error: 'Requested path is not a file.' });
        return;
      }
      const ext = path.extname(fullPath).toLowerCase();
      if (['.png', '.jpg', '.jpeg', '.webp'].includes(ext)) {
        res.sendFile(fullPath);
        return;
      }
      if (req.query.download === '1') {
        res.download(fullPath);
        return;
      }
      const content = await fs.readFile(fullPath, 'utf8');
      res.json({ relativePath: relPath, sizeBytes: stat.size, content });
    } catch (err) {
      res.status(404).json({ error: err instanceof Error ? err.message : 'File not found.' });
    }
  });

  // Reports
  app.post('/api/engagements/:id/reports/generate', async (req, res) => {
    try {
      const executiveSummary = typeof req.body?.executiveSummary === 'string' ? req.body.executiveSummary : '';
      const result = await generateEngagementReport(req.params.id, executiveSummary);
      res.status(201).json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to generate report.' });
    }
  });

  // Vite dev middleware or production static assets
  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    if (existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`ScopeVault server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
