export type CommandPhase =
  | 'Recon'
  | 'Enumeration'
  | 'Vulnerability'
  | 'Exploitation'
  | 'Post-Exploitation'
  | 'Reporting';

export type FindingSeverity = 'Critical' | 'High' | 'Medium' | 'Low' | 'Info';
export type FindingStatus = 'Open' | 'Verified' | 'Mitigated';

export interface Engagement {
  id: string;
  name: string;
  scope: string;
  outOfScope?: string;
  host: string;
  objective: string;
  workflowPreset: string;
  directoryPath: string;
  createdAt: string;
  updatedAt: string;
}

export interface EngagementSummary extends Engagement {
  logCount: number;
  savedCommandCount: number;
  screenshotCount: number;
  findingCount: number;
  reportCount: number;
}

export interface CommandLogEntry {
  id: string;
  command: string;
  source: 'executed' | 'external';
  runnerMode: string;
  exitCode: number | null;
  status: 'success' | 'error' | 'timeout';
  durationMs: number;
  startedAt: string;
  finishedAt: string;
  logFile: string;
  outputPreview: string;
  bytes: number;
}

export interface SavedCommand {
  id: string;
  title: string;
  command: string;
  phase: CommandPhase;
  notes: string;
  tags: string[];
  includeInReport: boolean;
  scriptFile: string;
  createdAt: string;
  updatedAt: string;
  lastRunLogId?: string;
}

export interface ScreenshotEntry {
  id: string;
  filename: string;
  relativePath: string;
  title: string;
  caption: string;
  source: 'screen-capture' | 'console-snapshot' | 'upload';
  linkedLogId?: string;
  linkedCommand?: string;
  severity?: FindingSeverity;
  includeInReport: boolean;
  capturedAt: string;
  sizeBytes: number;
}

export interface FindingEntry {
  id: string;
  title: string;
  severity: FindingSeverity;
  status: FindingStatus;
  description: string;
  remediation: string;
  linkedLogIds: string[];
  linkedScreenshotIds: string[];
  createdAt: string;
  updatedAt: string;
}

export interface FileTreeNode {
  name: string;
  relativePath: string;
  type: 'directory' | 'file';
  sizeBytes: number;
  modifiedAt: string;
  children?: FileTreeNode[];
}

export interface ReportArtifact {
  filename: string;
  relativePath: string;
  format: 'markdown' | 'html';
  createdAt: string;
  sizeBytes: number;
}

export interface SystemCapabilities {
  platform: string;
  distroName: string;
  isKali: boolean;
  allowInternalTargets: boolean;
  engagementsRoot: string;
  desktopScreenshotTool: string | null;
  installedTools: string[];
  missingSuggestedTools: string[];
}
