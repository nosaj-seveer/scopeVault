import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';

export const KALI_TOOL_CATALOG = [
  'nmap',
  'masscan',
  'rustscan',
  'curl',
  'wget',
  'openssl',
  'ping',
  'traceroute',
  'dig',
  'nslookup',
  'host',
  'whois',
  'dnsenum',
  'dnsrecon',
  'fierce',
  'nikto',
  'whatweb',
  'wpscan',
  'gobuster',
  'ffuf',
  'feroxbuster',
  'dirb',
  'wfuzz',
  'nuclei',
  'httpx',
  'subfinder',
  'amass',
  'sqlmap',
  'enum4linux',
  'enum4linux-ng',
  'smbclient',
  'smbmap',
  'nxc',
  'netexec',
  'crackmapexec',
  'rpcclient',
  'ldapsearch',
  'hydra',
  'snmpwalk',
  'onesixtyone',
  'searchsploit',
  'nc',
  'ncat',
  'arp-scan',
  'testssl.sh',
  'sslyze',
] as const;

const SCREENSHOT_TOOL_CANDIDATES = [
  'xfce4-screenshooter',
  'scrot',
  'gnome-screenshot',
  'import',
  'grim',
  'flameshot',
] as const;

export function getSearchPaths(): string[] {
  const home = os.homedir();
  const envPath = (process.env.PATH || '').split(path.delimiter).filter(Boolean);
  const extra = [
    '/usr/local/sbin',
    '/usr/local/bin',
    '/usr/sbin',
    '/usr/bin',
    '/sbin',
    '/bin',
    path.join(home, 'go', 'bin'),
    path.join(home, '.local', 'bin'),
    '/snap/bin',
  ];
  return Array.from(new Set([...envPath, ...extra]));
}

export function resolveBinary(name: string): string | null {
  if (!/^[a-zA-Z0-9._-]+$/.test(name)) {
    return null;
  }
  for (const dir of getSearchPaths()) {
    const candidate = path.join(dir, name);
    try {
      fs.accessSync(candidate, fs.constants.X_OK);
      const stat = fs.statSync(candidate);
      if (stat.isFile()) {
        return candidate;
      }
    } catch {
      // Not executable here
    }
  }
  return null;
}

export function detectLinuxDistro(): { distroName: string; isKali: boolean } {
  try {
    const raw = fs.readFileSync('/etc/os-release', 'utf8');
    const prettyMatch = raw.match(/^PRETTY_NAME="?([^"\n]+)"?/m);
    const idMatch = raw.match(/^ID="?([^"\n]+)"?/m);
    const distroName = prettyMatch?.[1]?.trim() || os.platform();
    const isKali =
      (idMatch?.[1]?.toLowerCase() === 'kali') ||
      distroName.toLowerCase().includes('kali');
    return { distroName, isKali };
  } catch {
    return { distroName: `${os.type()} ${os.release()}`, isKali: false };
  }
}

export function isInternalTargetsAllowed(): boolean {
  const explicit = (process.env.ALLOW_INTERNAL_TARGETS || '').trim().toLowerCase();
  if (explicit === 'true' || explicit === '1' || explicit === 'yes') {
    return true;
  }
  if (explicit === 'false' || explicit === '0' || explicit === 'no') {
    return false;
  }
  // Automatically allow private lab/engagement ranges when running natively on Kali Linux
  return detectLinuxDistro().isKali;
}

export function detectDesktopScreenshotTool(): string | null {
  const hasDisplay = Boolean(process.env.DISPLAY || process.env.WAYLAND_DISPLAY);
  if (!hasDisplay) return null;

  for (const tool of SCREENSHOT_TOOL_CANDIDATES) {
    if (resolveBinary(tool)) {
      return tool;
    }
  }
  return null;
}

export function getInstalledKaliTools(): {
  installedTools: string[];
  missingSuggestedTools: string[];
} {
  const installedTools: string[] = [];
  const missingSuggestedTools: string[] = [];
  const keyRecommendations = new Set([
    'nmap',
    'curl',
    'dig',
    'whois',
    'nikto',
    'gobuster',
    'ffuf',
    'whatweb',
    'sqlmap',
    'enum4linux',
    'nuclei',
  ]);

  for (const tool of KALI_TOOL_CATALOG) {
    if (resolveBinary(tool)) {
      installedTools.push(tool);
    } else if (keyRecommendations.has(tool)) {
      missingSuggestedTools.push(tool);
    }
  }
  return { installedTools, missingSuggestedTools };
}

export async function captureKaliDesktopPng(delaySeconds = 0): Promise<string> {
  const tool = detectDesktopScreenshotTool();
  if (!tool) {
    throw new Error(
      'No active X11/Wayland desktop screenshot tool found (checked xfce4-screenshooter, scrot, gnome-screenshot, import, grim, flameshot).'
    );
  }
  const binPath = resolveBinary(tool);
  if (!binPath) {
    throw new Error(`Screenshot tool "${tool}" is not executable.`);
  }

  const tmpFile = path.join(
    os.tmpdir(),
    `scopevault-shot-${Date.now()}-${crypto.randomBytes(3).toString('hex')}.png`
  );

  const clampedDelay = Math.max(0, Math.min(10, Math.floor(delaySeconds)));
  let args: string[] = [];
  if (tool === 'xfce4-screenshooter') {
    args = ['-f', '-s', tmpFile];
    if (clampedDelay > 0) args.push('-d', String(clampedDelay));
  } else if (tool === 'scrot') {
    args = clampedDelay > 0 ? ['-d', String(clampedDelay), tmpFile] : [tmpFile];
  } else if (tool === 'gnome-screenshot') {
    args = ['-f', tmpFile];
    if (clampedDelay > 0) args.push('-d', String(clampedDelay));
  } else if (tool === 'import') {
    args = ['-window', 'root', tmpFile];
  } else if (tool === 'grim') {
    args = [tmpFile];
  } else if (tool === 'flameshot') {
    args = ['full', '-p', tmpFile];
    if (clampedDelay > 0) args.push('-d', String(clampedDelay * 1000));
  }

  try {
    await new Promise<void>((resolve, reject) => {
      const child = spawn(binPath, args, {
        shell: false,
        env: process.env,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      let stderr = '';
      child.stderr.on('data', (d) => {
        stderr += d.toString('utf8');
      });
      const timer = setTimeout(() => {
        child.kill('SIGKILL');
        reject(new Error('Desktop screenshot capture timed out.'));
      }, 15_000);

      child.on('error', (err) => {
        clearTimeout(timer);
        reject(err);
      });
      child.on('close', (code) => {
        clearTimeout(timer);
        if (code !== 0) {
          reject(new Error(`${tool} exited with code ${code}: ${stderr.trim() || 'failed'}`));
        } else {
          resolve();
        }
      });
    });

    const buf = await fsp.readFile(tmpFile);
    return `data:image/png;base64,${buf.toString('base64')}`;
  } finally {
    await fsp.rm(tmpFile, { force: true }).catch(() => {});
  }
}
