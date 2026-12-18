import fs from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import type {
  CommandLogEntry,
  CommandPhase,
  Engagement,
  EngagementSummary,
  FileTreeNode,
  FindingEntry,
  FindingSeverity,
  FindingStatus,
  ReportArtifact,
  SavedCommand,
  ScreenshotEntry,
} from '../src/types.ts';

export const ENGAGEMENTS_ROOT = process.env.ENGAGEMENTS_DIR
  ? path.resolve(process.env.ENGAGEMENTS_DIR)
  : path.resolve(process.cwd(), 'engagements');

const SLUG_REGEX = /^[a-z0-9][a-z0-9-_]{1,63}$/;

export function toSafeSlug(input: string): string {
  const base = input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9-_]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 56);
  return base.length >= 2 ? base : `engagement-${Date.now().toString(36)}`;
}

export function resolveEngagementDir(id: string): string {
  if (!SLUG_REGEX.test(id)) {
    throw new Error('Invalid engagement identifier.');
  }
  const resolved = path.resolve(ENGAGEMENTS_ROOT, id);
  if (!resolved.startsWith(ENGAGEMENTS_ROOT + path.sep)) {
    throw new Error('Path traversal blocked.');
  }
  return resolved;
}

export function resolveSafeSubpath(engagementDir: string, relativePath: string): string {
  const cleaned = relativePath.replace(/^\/+/, '');
  const resolved = path.resolve(engagementDir, cleaned);
  if (resolved !== engagementDir && !resolved.startsWith(engagementDir + path.sep)) {
    throw new Error('Path traversal blocked.');
  }
  return resolved;
}

async function readJsonFile<T>(filePath: string, fallback: T): Promise<T> {
  try {
    const raw = await fs.readFile(filePath, 'utf8');
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

async function writeJsonFile(filePath: string, data: unknown): Promise<void> {
  await fs.writeFile(filePath, JSON.stringify(data, null, 2), 'utf8');
}

export async function ensureEngagementsRoot(): Promise<void> {
  await fs.mkdir(ENGAGEMENTS_ROOT, { recursive: true });
}

export async function listEngagements(): Promise<EngagementSummary[]> {
  await ensureEngagementsRoot();
  const entries = await fs.readdir(ENGAGEMENTS_ROOT, { withFileTypes: true });
  const results: EngagementSummary[] = [];

  for (const entry of entries) {
    if (!entry.isDirectory() || !SLUG_REGEX.test(entry.name)) continue;
    const dir = path.resolve(ENGAGEMENTS_ROOT, entry.name);
    const metaPath = path.join(dir, 'engagement.json');
    if (!existsSync(metaPath)) continue;

    const meta = await readJsonFile<Engagement | null>(metaPath, null);
    if (!meta) continue;

    const logs = await readJsonFile<CommandLogEntry[]>(path.join(dir, 'logs', 'index.json'), []);
    const commands = await readJsonFile<SavedCommand[]>(path.join(dir, 'commands', 'saved.json'), []);
    const screenshots = await readJsonFile<ScreenshotEntry[]>(path.join(dir, 'screenshots', 'index.json'), []);
    const findings = await readJsonFile<FindingEntry[]>(path.join(dir, 'findings.json'), []);
    let reportCount = 0;
    try {
      const repFiles = await fs.readdir(path.join(dir, 'reports'));
      reportCount = repFiles.filter((f) => f.endsWith('.md') || f.endsWith('.html')).length;
    } catch {
      reportCount = 0;
    }

    results.push({
      ...meta,
      logCount: logs.length,
      savedCommandCount: commands.length,
      screenshotCount: screenshots.length,
      findingCount: findings.length,
      reportCount,
    });
  }

  results.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
  return results;
}

export async function createEngagement(input: {
  name: string;
  scope: string;
  outOfScope?: string;
  host: string;
  objective: string;
  workflowPreset?: string;
}): Promise<EngagementSummary> {
  await ensureEngagementsRoot();
  let slug = toSafeSlug(input.name);
  let targetDir = path.resolve(ENGAGEMENTS_ROOT, slug);
  if (existsSync(targetDir)) {
    slug = `${slug.slice(0, 48)}-${crypto.randomBytes(2).toString('hex')}`;
    targetDir = path.resolve(ENGAGEMENTS_ROOT, slug);
  }

  await fs.mkdir(path.join(targetDir, 'logs'), { recursive: true });
  await fs.mkdir(path.join(targetDir, 'commands'), { recursive: true });
  await fs.mkdir(path.join(targetDir, 'screenshots'), { recursive: true });
  await fs.mkdir(path.join(targetDir, 'reports'), { recursive: true });

  const now = new Date().toISOString();
  const engagement: Engagement = {
    id: slug,
    name: input.name.trim(),
    scope: input.scope.trim(),
    outOfScope: input.outOfScope?.trim() || '',
    host: input.host.trim(),
    objective: input.objective.trim(),
    workflowPreset: input.workflowPreset || 'recon',
    directoryPath: `engagements/${slug}`,
    createdAt: now,
    updatedAt: now,
  };

  await writeJsonFile(path.join(targetDir, 'engagement.json'), engagement);
  await writeJsonFile(path.join(targetDir, 'logs', 'index.json'), []);
  await writeJsonFile(path.join(targetDir, 'commands', 'saved.json'), []);
  await writeJsonFile(path.join(targetDir, 'screenshots', 'index.json'), []);
  await writeJsonFile(path.join(targetDir, 'findings.json'), []);

  // Write a README.md inside the engagement folder so the directory is self-documenting on disk
  const readme = [
    `# ${engagement.name}`,
    '',
    `- **Directory:** \`${engagement.directoryPath}\``,
    `- **Target Host:** \`${engagement.host}\``,
    `- **In-Scope:** ${engagement.scope}`,
    engagement.outOfScope ? `- **Out-of-Scope:** ${engagement.outOfScope}` : null,
    `- **Objective:** ${engagement.objective}`,
    `- **Created:** ${engagement.createdAt}`,
    '',
    '## Directory Layout',
    '- `logs/` — Automatically saved command execution outputs',
    '- `commands/` — Saved command snippets and `.sh` scripts',
    '- `screenshots/` — Captured evidence screenshots',
    '- `reports/` — Generated Markdown and HTML engagement reports',
  ]
    .filter(Boolean)
    .join('\n');
  await fs.writeFile(path.join(targetDir, 'README.md'), readme, 'utf8');

  return {
    ...engagement,
    logCount: 0,
    savedCommandCount: 0,
    screenshotCount: 0,
    findingCount: 0,
    reportCount: 0,
  };
}

export async function getEngagement(id: string): Promise<Engagement> {
  const dir = resolveEngagementDir(id);
  const meta = await readJsonFile<Engagement | null>(path.join(dir, 'engagement.json'), null);
  if (!meta) {
    throw new Error('Engagement not found.');
  }
  return meta;
}

export async function updateEngagement(
  id: string,
  patch: Partial<Pick<Engagement, 'name' | 'scope' | 'outOfScope' | 'host' | 'objective' | 'workflowPreset'>>
): Promise<Engagement> {
  const dir = resolveEngagementDir(id);
  const current = await getEngagement(id);
  const updated: Engagement = {
    ...current,
    name: patch.name !== undefined ? patch.name.trim() : current.name,
    scope: patch.scope !== undefined ? patch.scope.trim() : current.scope,
    outOfScope: patch.outOfScope !== undefined ? patch.outOfScope.trim() : current.outOfScope,
    host: patch.host !== undefined ? patch.host.trim() : current.host,
    objective: patch.objective !== undefined ? patch.objective.trim() : current.objective,
    workflowPreset: patch.workflowPreset !== undefined ? patch.workflowPreset : current.workflowPreset,
    updatedAt: new Date().toISOString(),
  };
  await writeJsonFile(path.join(dir, 'engagement.json'), updated);
  return updated;
}

export async function deleteEngagement(id: string): Promise<void> {
  const dir = resolveEngagementDir(id);
  await fs.rm(dir, { recursive: true, force: true });
}

export async function touchEngagement(id: string): Promise<void> {
  const dir = resolveEngagementDir(id);
  const meta = await getEngagement(id);
  meta.updatedAt = new Date().toISOString();
  await writeJsonFile(path.join(dir, 'engagement.json'), meta);
}

export async function appendCommandLog(
  engagementId: string,
  entry: {
    command: string;
    source: 'executed' | 'external';
    runnerMode: string;
    exitCode: number | null;
    status: 'success' | 'error' | 'timeout';
    durationMs: number;
    startedAt: string;
    finishedAt: string;
    output: string;
  }
): Promise<{ logEntry: CommandLogEntry; fullOutput: string }> {
  const dir = resolveEngagementDir(engagementId);
  const engagement = await getEngagement(engagementId);

  const id = `log-${Date.now().toString(36)}-${crypto.randomBytes(2).toString('hex')}`;
  const safeTs = entry.startedAt.replace(/[:.]/g, '-').replace('T', '_').slice(0, 19);
  const cmdSlug = toSafeSlug(entry.command.split(/\s+/)[0] || 'cmd').slice(0, 24);
  const logFilename = `${safeTs}_${cmdSlug}_${id.slice(-4)}.log`;
  const relativeLogFile = `logs/${logFilename}`;

  const headerLines = [
    '================================================================================',
    `ENGAGEMENT : ${engagement.name} (${engagement.id})`,
    `TARGET HOST: ${engagement.host}`,
    `SCOPE      : ${engagement.scope}`,
    `COMMAND    : ${entry.command}`,
    `RUNNER     : ${entry.runnerMode} (${entry.source})`,
    `STARTED AT : ${entry.startedAt}`,
    `FINISHED AT: ${entry.finishedAt}`,
    `DURATION   : ${entry.durationMs} ms`,
    `EXIT CODE  : ${entry.exitCode === null ? 'N/A' : entry.exitCode} (${entry.status})`,
    '================================================================================',
    '',
  ];

  const fileContents = `${headerLines.join('\n')}${entry.output}\n`;
  const fullPath = resolveSafeSubpath(dir, relativeLogFile);
  await fs.writeFile(fullPath, fileContents, 'utf8');

  const logEntry: CommandLogEntry = {
    id,
    command: entry.command,
    source: entry.source,
    runnerMode: entry.runnerMode,
    exitCode: entry.exitCode,
    status: entry.status,
    durationMs: entry.durationMs,
    startedAt: entry.startedAt,
    finishedAt: entry.finishedAt,
    logFile: relativeLogFile,
    outputPreview: entry.output.slice(0, 240),
    bytes: Buffer.byteLength(fileContents, 'utf8'),
  };

  const indexPath = path.join(dir, 'logs', 'index.json');
  const existing = await readJsonFile<CommandLogEntry[]>(indexPath, []);
  existing.unshift(logEntry);
  await writeJsonFile(indexPath, existing);
  await touchEngagement(engagementId);

  return { logEntry, fullOutput: fileContents };
}

export async function listCommandLogs(engagementId: string): Promise<CommandLogEntry[]> {
  const dir = resolveEngagementDir(engagementId);
  return readJsonFile<CommandLogEntry[]>(path.join(dir, 'logs', 'index.json'), []);
}

export async function readCommandLogContent(engagementId: string, logId: string): Promise<{ entry: CommandLogEntry; content: string }> {
  const dir = resolveEngagementDir(engagementId);
  const logs = await listCommandLogs(engagementId);
  const entry = logs.find((l) => l.id === logId);
  if (!entry) {
    throw new Error('Command log not found.');
  }
  const fullPath = resolveSafeSubpath(dir, entry.logFile);
  const content = await fs.readFile(fullPath, 'utf8');
  return { entry, content };
}

export async function listSavedCommands(engagementId: string): Promise<SavedCommand[]> {
  const dir = resolveEngagementDir(engagementId);
  return readJsonFile<SavedCommand[]>(path.join(dir, 'commands', 'saved.json'), []);
}

export async function saveCommandSnippet(
  engagementId: string,
  input: {
    title: string;
    command: string;
    phase: CommandPhase;
    notes?: string;
    tags?: string[];
    includeInReport?: boolean;
    lastRunLogId?: string;
  }
): Promise<SavedCommand> {
  const dir = resolveEngagementDir(engagementId);
  const engagement = await getEngagement(engagementId);
  const commandsPath = path.join(dir, 'commands', 'saved.json');
  const existing = await readJsonFile<SavedCommand[]>(commandsPath, []);

  const id = `cmd-${Date.now().toString(36)}-${crypto.randomBytes(2).toString('hex')}`;
  const scriptFilename = `${toSafeSlug(input.title).slice(0, 32)}_${id.slice(-4)}.sh`;
  const scriptRelPath = `commands/${scriptFilename}`;
  const now = new Date().toISOString();

  const item: SavedCommand = {
    id,
    title: input.title.trim(),
    command: input.command.trim(),
    phase: input.phase,
    notes: input.notes?.trim() || '',
    tags: (input.tags || []).map((t) => t.trim()).filter(Boolean),
    includeInReport: input.includeInReport ?? true,
    scriptFile: scriptRelPath,
    createdAt: now,
    updatedAt: now,
    lastRunLogId: input.lastRunLogId,
  };

  const scriptBody = [
    '#!/usr/bin/env bash',
    `# Title: ${item.title}`,
    `# Phase: ${item.phase}`,
    `# Engagement: ${engagement.name} (${engagement.host})`,
    item.notes ? `# Notes: ${item.notes.replace(/\r?\n/g, ' ')}` : null,
    `# Saved: ${now}`,
    '',
    item.command,
    '',
  ]
    .filter((l) => l !== null)
    .join('\n');

  await fs.writeFile(resolveSafeSubpath(dir, scriptRelPath), scriptBody, 'utf8');
  existing.unshift(item);
  await writeJsonFile(commandsPath, existing);
  await touchEngagement(engagementId);
  return item;
}

export async function updateSavedCommand(
  engagementId: string,
  commandId: string,
  patch: Partial<Pick<SavedCommand, 'title' | 'command' | 'phase' | 'notes' | 'tags' | 'includeInReport'>>
): Promise<SavedCommand> {
  const dir = resolveEngagementDir(engagementId);
  const commandsPath = path.join(dir, 'commands', 'saved.json');
  const existing = await readJsonFile<SavedCommand[]>(commandsPath, []);
  const idx = existing.findIndex((c) => c.id === commandId);
  if (idx === -1) throw new Error('Saved command not found.');

  const updated: SavedCommand = {
    ...existing[idx],
    title: patch.title !== undefined ? patch.title.trim() : existing[idx].title,
    command: patch.command !== undefined ? patch.command.trim() : existing[idx].command,
    phase: patch.phase !== undefined ? patch.phase : existing[idx].phase,
    notes: patch.notes !== undefined ? patch.notes.trim() : existing[idx].notes,
    tags: patch.tags !== undefined ? patch.tags.map((t) => t.trim()).filter(Boolean) : existing[idx].tags,
    includeInReport: patch.includeInReport !== undefined ? patch.includeInReport : existing[idx].includeInReport,
    updatedAt: new Date().toISOString(),
  };

  existing[idx] = updated;
  await writeJsonFile(commandsPath, existing);
  await touchEngagement(engagementId);
  return updated;
}

export async function deleteSavedCommand(engagementId: string, commandId: string): Promise<void> {
  const dir = resolveEngagementDir(engagementId);
  const commandsPath = path.join(dir, 'commands', 'saved.json');
  const existing = await readJsonFile<SavedCommand[]>(commandsPath, []);
  const target = existing.find((c) => c.id === commandId);
  if (target?.scriptFile) {
    await fs.rm(resolveSafeSubpath(dir, target.scriptFile), { force: true });
  }
  await writeJsonFile(
    commandsPath,
    existing.filter((c) => c.id !== commandId)
  );
  await touchEngagement(engagementId);
}

function detectImageType(buffer: Buffer): 'png' | 'jpg' | 'webp' | null {
  if (buffer.length >= 8 && buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) {
    return 'png';
  }
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'jpg';
  }
  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'webp';
  }
  return null;
}

export async function listScreenshots(engagementId: string): Promise<ScreenshotEntry[]> {
  const dir = resolveEngagementDir(engagementId);
  return readJsonFile<ScreenshotEntry[]>(path.join(dir, 'screenshots', 'index.json'), []);
}

export async function saveScreenshot(
  engagementId: string,
  input: {
    dataUrl: string;
    title: string;
    caption?: string;
    source: 'screen-capture' | 'console-snapshot' | 'upload';
    linkedLogId?: string;
    linkedCommand?: string;
    severity?: FindingSeverity;
    includeInReport?: boolean;
  }
): Promise<ScreenshotEntry> {
  const dir = resolveEngagementDir(engagementId);
  const match = input.dataUrl.match(/^data:image\/(png|jpeg|jpg|webp);base64,([A-Za-z0-9+/=]+)$/);
  if (!match) {
    throw new Error('Invalid image payload. Expected PNG, JPEG, or WEBP base64 data URL.');
  }

  const buffer = Buffer.from(match[2], 'base64');
  if (buffer.length === 0 || buffer.length > 15 * 1024 * 1024) {
    throw new Error('Image size must be between 1 byte and 15 MB.');
  }

  const ext = detectImageType(buffer);
  if (!ext) {
    throw new Error('File signature does not match a valid PNG, JPEG, or WEBP image.');
  }

  const id = `shot-${Date.now().toString(36)}-${crypto.randomBytes(2).toString('hex')}`;
  const now = new Date().toISOString();
  const safeTs = now.replace(/[:.]/g, '-').replace('T', '_').slice(0, 19);
  const filename = `${safeTs}_${toSafeSlug(input.title).slice(0, 28)}.${ext}`;
  const relativePath = `screenshots/${filename}`;

  await fs.writeFile(resolveSafeSubpath(dir, relativePath), buffer);

  const entry: ScreenshotEntry = {
    id,
    filename,
    relativePath,
    title: input.title.trim(),
    caption: input.caption?.trim() || '',
    source: input.source,
    linkedLogId: input.linkedLogId,
    linkedCommand: input.linkedCommand,
    severity: input.severity,
    includeInReport: input.includeInReport ?? true,
    capturedAt: now,
    sizeBytes: buffer.length,
  };

  const indexPath = path.join(dir, 'screenshots', 'index.json');
  const existing = await readJsonFile<ScreenshotEntry[]>(indexPath, []);
  existing.unshift(entry);
  await writeJsonFile(indexPath, existing);
  await touchEngagement(engagementId);
  return entry;
}

export async function updateScreenshot(
  engagementId: string,
  screenshotId: string,
  patch: Partial<Pick<ScreenshotEntry, 'title' | 'caption' | 'severity' | 'includeInReport'>>
): Promise<ScreenshotEntry> {
  const dir = resolveEngagementDir(engagementId);
  const indexPath = path.join(dir, 'screenshots', 'index.json');
  const existing = await readJsonFile<ScreenshotEntry[]>(indexPath, []);
  const idx = existing.findIndex((s) => s.id === screenshotId);
  if (idx === -1) throw new Error('Screenshot not found.');

  const updated: ScreenshotEntry = {
    ...existing[idx],
    title: patch.title !== undefined ? patch.title.trim() : existing[idx].title,
    caption: patch.caption !== undefined ? patch.caption.trim() : existing[idx].caption,
    severity: patch.severity !== undefined ? patch.severity : existing[idx].severity,
    includeInReport: patch.includeInReport !== undefined ? patch.includeInReport : existing[idx].includeInReport,
  };
  existing[idx] = updated;
  await writeJsonFile(indexPath, existing);
  await touchEngagement(engagementId);
  return updated;
}

export async function deleteScreenshot(engagementId: string, screenshotId: string): Promise<void> {
  const dir = resolveEngagementDir(engagementId);
  const indexPath = path.join(dir, 'screenshots', 'index.json');
  const existing = await readJsonFile<ScreenshotEntry[]>(indexPath, []);
  const target = existing.find((s) => s.id === screenshotId);
  if (target) {
    await fs.rm(resolveSafeSubpath(dir, target.relativePath), { force: true });
  }
  await writeJsonFile(
    indexPath,
    existing.filter((s) => s.id !== screenshotId)
  );
  await touchEngagement(engagementId);
}

export async function listFindings(engagementId: string): Promise<FindingEntry[]> {
  const dir = resolveEngagementDir(engagementId);
  return readJsonFile<FindingEntry[]>(path.join(dir, 'findings.json'), []);
}

export async function saveFinding(
  engagementId: string,
  input: {
    title: string;
    severity: FindingSeverity;
    status: FindingStatus;
    description: string;
    remediation: string;
    linkedLogIds: string[];
    linkedScreenshotIds: string[];
  }
): Promise<FindingEntry> {
  const dir = resolveEngagementDir(engagementId);
  const findingsPath = path.join(dir, 'findings.json');
  const existing = await readJsonFile<FindingEntry[]>(findingsPath, []);
  const now = new Date().toISOString();

  const item: FindingEntry = {
    id: `fnd-${Date.now().toString(36)}-${crypto.randomBytes(2).toString('hex')}`,
    title: input.title.trim(),
    severity: input.severity,
    status: input.status,
    description: input.description.trim(),
    remediation: input.remediation.trim(),
    linkedLogIds: input.linkedLogIds || [],
    linkedScreenshotIds: input.linkedScreenshotIds || [],
    createdAt: now,
    updatedAt: now,
  };

  existing.unshift(item);
  await writeJsonFile(findingsPath, existing);
  await touchEngagement(engagementId);
  return item;
}

export async function deleteFinding(engagementId: string, findingId: string): Promise<void> {
  const dir = resolveEngagementDir(engagementId);
  const findingsPath = path.join(dir, 'findings.json');
  const existing = await readJsonFile<FindingEntry[]>(findingsPath, []);
  await writeJsonFile(
    findingsPath,
    existing.filter((f) => f.id !== findingId)
  );
  await touchEngagement(engagementId);
}

async function buildFileTreeRecursive(baseDir: string, currentDir: string): Promise<FileTreeNode[]> {
  const entries = await fs.readdir(currentDir, { withFileTypes: true });
  const nodes: FileTreeNode[] = [];

  for (const entry of entries) {
    const abs = path.join(currentDir, entry.name);
    const stat = await fs.stat(abs);
    const rel = path.relative(baseDir, abs).replace(/\\/g, '/');

    if (entry.isDirectory()) {
      const children = await buildFileTreeRecursive(baseDir, abs);
      nodes.push({
        name: entry.name,
        relativePath: rel,
        type: 'directory',
        sizeBytes: children.reduce((acc, c) => acc + c.sizeBytes, 0),
        modifiedAt: stat.mtime.toISOString(),
        children,
      });
    } else {
      nodes.push({
        name: entry.name,
        relativePath: rel,
        type: 'file',
        sizeBytes: stat.size,
        modifiedAt: stat.mtime.toISOString(),
      });
    }
  }

  nodes.sort((a, b) => {
    if (a.type !== b.type) return a.type === 'directory' ? -1 : 1;
    return a.name.localeCompare(b.name);
  });
  return nodes;
}

export async function getEngagementFileTree(engagementId: string): Promise<FileTreeNode[]> {
  const dir = resolveEngagementDir(engagementId);
  return buildFileTreeRecursive(dir, dir);
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export async function listReports(engagementId: string): Promise<ReportArtifact[]> {
  const dir = resolveEngagementDir(engagementId);
  const reportsDir = path.join(dir, 'reports');
  const entries = await fs.readdir(reportsDir, { withFileTypes: true });
  const artifacts: ReportArtifact[] = [];

  for (const entry of entries) {
    if (!entry.isFile()) continue;
    if (!entry.name.endsWith('.md') && !entry.name.endsWith('.html')) continue;
    const stat = await fs.stat(path.join(reportsDir, entry.name));
    artifacts.push({
      filename: entry.name,
      relativePath: `reports/${entry.name}`,
      format: entry.name.endsWith('.html') ? 'html' : 'markdown',
      createdAt: stat.mtime.toISOString(),
      sizeBytes: stat.size,
    });
  }

  artifacts.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  return artifacts;
}

export async function generateEngagementReport(
  engagementId: string,
  executiveSummary?: string
): Promise<{ markdown: string; html: string; mdArtifact: ReportArtifact; htmlArtifact: ReportArtifact }> {
  const dir = resolveEngagementDir(engagementId);
  const engagement = await getEngagement(engagementId);
  const logs = await listCommandLogs(engagementId);
  const savedCommands = (await listSavedCommands(engagementId)).filter((c) => c.includeInReport);
  const screenshots = (await listScreenshots(engagementId)).filter((s) => s.includeInReport);
  const findings = await listFindings(engagementId);

  const generatedAt = new Date().toISOString();
  const safeTs = generatedAt.replace(/[:.]/g, '-').replace('T', '_').slice(0, 19);

  const mdLines: string[] = [
    `# Penetration Testing Assessment Report: ${engagement.name}`,
    '',
    `Generated: ${generatedAt}`,
    `Workspace Directory: \`${engagement.directoryPath}\``,
    '',
    '## 1. Engagement Scope & Target',
    `- **Primary Host:** \`${engagement.host}\``,
    `- **In-Scope Assets:** ${engagement.scope}`,
    engagement.outOfScope ? `- **Out-of-Scope Exclusions:** ${engagement.outOfScope}` : null,
    `- **Engagement Objective:** ${engagement.objective}`,
    executiveSummary?.trim() ? `\n### Executive Summary\n${executiveSummary.trim()}` : null,
    '',
    `## 2. Findings & Analysis (${findings.length})`,
    '',
  ].filter((l): l is string => l !== null);

  if (findings.length === 0) {
    mdLines.push('_No formal findings recorded yet._', '');
  } else {
    for (const f of findings) {
      mdLines.push(`### [${f.severity}] ${f.title} (${f.status})`);
      mdLines.push(f.description);
      if (f.remediation) {
        mdLines.push('', `**Remediation:** ${f.remediation}`);
      }
      if (f.linkedLogIds.length > 0) {
        const linked = logs.filter((l) => f.linkedLogIds.includes(l.id));
        if (linked.length > 0) {
          mdLines.push('', '**Supporting Command Logs:**');
          for (const l of linked) {
            mdLines.push(`- \`${l.command}\` (saved at \`${l.logFile}\`)`);
          }
        }
      }
      if (f.linkedScreenshotIds.length > 0) {
        const linkedShots = screenshots.filter((s) => f.linkedScreenshotIds.includes(s.id));
        if (linkedShots.length > 0) {
          mdLines.push('', '**Supporting Screenshots:**');
          for (const s of linkedShots) {
            mdLines.push(`- ${s.title} (\`${s.relativePath}\`)`);
          }
        }
      }
      mdLines.push('');
    }
  }

  mdLines.push(`## 3. Saved Commands & Methodology (${savedCommands.length})`, '');
  if (savedCommands.length === 0) {
    mdLines.push('_No saved commands flagged for report inclusion._', '');
  } else {
    for (const cmd of savedCommands) {
      mdLines.push(`### ${cmd.title} (${cmd.phase})`);
      if (cmd.notes) mdLines.push(cmd.notes, '');
      mdLines.push('```bash', cmd.command, '```', '');
    }
  }

  mdLines.push(`## 4. Captured Screenshot Evidence (${screenshots.length})`, '');
  if (screenshots.length === 0) {
    mdLines.push('_No screenshots flagged for report inclusion._', '');
  } else {
    for (const shot of screenshots) {
      mdLines.push(`### ${shot.title}${shot.severity ? ` [${shot.severity}]` : ''}`);
      if (shot.caption) mdLines.push(shot.caption);
      if (shot.linkedCommand) mdLines.push(`- **Command:** \`${shot.linkedCommand}\``);
      mdLines.push(`- **File:** \`${shot.relativePath}\` (${shot.capturedAt})`);
      mdLines.push(`![${shot.title}](../${shot.relativePath})`, '');
    }
  }

  mdLines.push(`## 5. Command Execution Log Index (${logs.length} runs)`, '');
  if (logs.length > 0) {
    mdLines.push('| Timestamp | Command | Status | Duration | Log File |');
    mdLines.push('| --- | --- | --- | --- | --- |');
    for (const l of logs.slice(0, 50)) {
      mdLines.push(
        `| ${l.startedAt} | \`${l.command.replace(/\|/g, '\\|')}\` | ${l.status} (${l.exitCode ?? '-'}) | ${l.durationMs}ms | \`${l.logFile}\` |`
      );
    }
    mdLines.push('');
  }

  const markdown = mdLines.join('\n');

  // Build self-contained printable HTML report with embedded base64 screenshots
  const screenshotBlocks: string[] = [];
  for (const shot of screenshots) {
    let dataUri = '';
    try {
      const buf = await fs.readFile(resolveSafeSubpath(dir, shot.relativePath));
      const ext = path.extname(shot.filename).slice(1).toLowerCase() || 'png';
      const mime = ext === 'jpg' ? 'image/jpeg' : `image/${ext}`;
      dataUri = `data:${mime};base64,${buf.toString('base64')}`;
    } catch {
      dataUri = '';
    }
    screenshotBlocks.push(`
      <figure style="margin:20px 0;padding:16px;border:1px solid #cbd5e1;border-radius:8px;background:#f8fafc;">
        <div style="font-weight:600;color:#0f172a;margin-bottom:4px;">${escapeHtml(shot.title)} ${shot.severity ? `<span style="color:#475569;font-size:12px;">(${escapeHtml(shot.severity)})</span>` : ''}</div>
        ${shot.caption ? `<p style="margin:4px 0 10px;color:#334155;font-size:14px;">${escapeHtml(shot.caption)}</p>` : ''}
        ${shot.linkedCommand ? `<div style="font-family:monospace;font-size:12px;color:#475569;margin-bottom:10px;">Command: ${escapeHtml(shot.linkedCommand)}</div>` : ''}
        ${dataUri ? `<img src="${dataUri}" alt="${escapeHtml(shot.title)}" style="max-width:100%;border-radius:4px;border:1px solid #e2e8f0;" />` : ''}
        <figcaption style="margin-top:8px;font-size:12px;color:#64748b;">${escapeHtml(shot.relativePath)} · ${escapeHtml(shot.capturedAt)}</figcaption>
      </figure>
    `);
  }

  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(engagement.name)} — Penetration Testing Report</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; color: #0f172a; max-width: 920px; margin: 40px auto; padding: 0 24px; line-height: 1.6; }
    h1, h2, h3 { color: #0f172a; }
    h2 { border-bottom: 1px solid #e2e8f0; padding-bottom: 6px; margin-top: 32px; }
    code, pre { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; background: #f1f5f9; border-radius: 4px; }
    pre { padding: 12px 14px; overflow-x: auto; font-size: 13px; border: 1px solid #e2e8f0; }
    table { width: 100%; border-collapse: collapse; font-size: 13px; margin-top: 12px; }
    th, td { border: 1px solid #cbd5e1; padding: 8px 10px; text-align: left; }
    th { background: #f8fafc; }
    .meta { background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 8px; padding: 16px; margin: 16px 0; }
    .finding { border: 1px solid #cbd5e1; border-radius: 8px; padding: 16px; margin: 16px 0; }
  </style>
</head>
<body>
  <h1>Penetration Testing Assessment Report: ${escapeHtml(engagement.name)}</h1>
  <p style="color:#475569;font-size:14px;">Generated ${escapeHtml(generatedAt)} · Workspace <code>${escapeHtml(engagement.directoryPath)}</code></p>
  <div class="meta">
    <div><strong>Primary Host:</strong> <code>${escapeHtml(engagement.host)}</code></div>
    <div><strong>In-Scope:</strong> ${escapeHtml(engagement.scope)}</div>
    ${engagement.outOfScope ? `<div><strong>Out-of-Scope:</strong> ${escapeHtml(engagement.outOfScope)}</div>` : ''}
    <div><strong>Objective:</strong> ${escapeHtml(engagement.objective)}</div>
  </div>
  ${executiveSummary?.trim() ? `<h2>Executive Summary</h2><p>${escapeHtml(executiveSummary.trim())}</p>` : ''}
  <h2>Findings &amp; Analysis (${findings.length})</h2>
  ${
    findings.length === 0
      ? '<p>No formal findings recorded yet.</p>'
      : findings
          .map(
            (f) => `<div class="finding">
              <h3 style="margin-top:0;">[${escapeHtml(f.severity)}] ${escapeHtml(f.title)} — ${escapeHtml(f.status)}</h3>
              <p>${escapeHtml(f.description)}</p>
              ${f.remediation ? `<p><strong>Remediation:</strong> ${escapeHtml(f.remediation)}</p>` : ''}
            </div>`
          )
          .join('')
  }
  <h2>Saved Commands (${savedCommands.length})</h2>
  ${
    savedCommands.length === 0
      ? '<p>No saved commands flagged for inclusion.</p>'
      : savedCommands
          .map(
            (c) => `<h3>${escapeHtml(c.title)} (${escapeHtml(c.phase)})</h3>
              ${c.notes ? `<p>${escapeHtml(c.notes)}</p>` : ''}
              <pre>${escapeHtml(c.command)}</pre>`
          )
          .join('')
  }
  <h2>Screenshot Evidence (${screenshots.length})</h2>
  ${screenshotBlocks.length === 0 ? '<p>No screenshots flagged for inclusion.</p>' : screenshotBlocks.join('')}
  <h2>Command Execution Log Index (${logs.length})</h2>
  <table>
    <thead><tr><th>Timestamp</th><th>Command</th><th>Status</th><th>Duration</th><th>Log File</th></tr></thead>
    <tbody>
      ${logs
        .slice(0, 50)
        .map(
          (l) =>
            `<tr><td>${escapeHtml(l.startedAt)}</td><td><code>${escapeHtml(l.command)}</code></td><td>${escapeHtml(l.status)} (${l.exitCode ?? '-'})</td><td>${l.durationMs}ms</td><td><code>${escapeHtml(l.logFile)}</code></td></tr>`
        )
        .join('')}
    </tbody>
  </table>
</body>
</html>`;

  const mdFilename = `report_${safeTs}.md`;
  const htmlFilename = `report_${safeTs}.html`;
  const mdPath = resolveSafeSubpath(dir, `reports/${mdFilename}`);
  const htmlPath = resolveSafeSubpath(dir, `reports/${htmlFilename}`);

  await fs.writeFile(mdPath, markdown, 'utf8');
  await fs.writeFile(htmlPath, html, 'utf8');

  const mdStat = await fs.stat(mdPath);
  const htmlStat = await fs.stat(htmlPath);
  await touchEngagement(engagementId);

  return {
    markdown,
    html,
    mdArtifact: {
      filename: mdFilename,
      relativePath: `reports/${mdFilename}`,
      format: 'markdown',
      createdAt: mdStat.mtime.toISOString(),
      sizeBytes: mdStat.size,
    },
    htmlArtifact: {
      filename: htmlFilename,
      relativePath: `reports/${htmlFilename}`,
      format: 'html',
      createdAt: htmlStat.mtime.toISOString(),
      sizeBytes: htmlStat.size,
    },
  };
}
