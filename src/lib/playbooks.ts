import type { CommandPhase } from '../types';

export interface WorkflowPreset {
  id: string;
  label: string;
  objectiveTemplate: string;
  commands: Array<{
    title: string;
    phase: CommandPhase;
    template: string;
    notes: string;
  }>;
}

export const WORKFLOW_PRESETS: WorkflowPreset[] = [
  {
    id: 'recon',
    label: 'External Reconnaissance',
    objectiveTemplate:
      'Enumerate external attack surface, DNS records, WHOIS registration, open TCP ports, and exposed HTTP/TLS services for the target host within authorized scope.',
    commands: [
      {
        title: 'TCP Connect Port Scan',
        phase: 'Recon',
        template: 'nmap {{HOST}}',
        notes: 'Probe common service ports and grab exposed banners.',
      },
      {
        title: 'DNS Record Enumeration',
        phase: 'Recon',
        template: 'dig {{HOSTNAME}} ANY',
        notes: 'Retrieve A, AAAA, NS, MX, TXT, and CNAME records.',
      },
      {
        title: 'WHOIS Registration Lookup',
        phase: 'Recon',
        template: 'whois {{HOSTNAME}}',
        notes: 'Identify registrar, ASN/netblock ownership, and administrative contacts.',
      },
      {
        title: 'HTTP Security Headers Audit',
        phase: 'Enumeration',
        template: 'http-probe {{URL}}',
        notes: 'Inspect status code, redirects, server headers, and missing security headers.',
      },
    ],
  },
  {
    id: 'web',
    label: 'Web Application & API Testing',
    objectiveTemplate:
      'Assess web application HTTP endpoints, response headers, TLS configuration, cookies, and authentication behavior for misconfigurations.',
    commands: [
      {
        title: 'HTTP Response & Security Headers',
        phase: 'Enumeration',
        template: 'http-probe {{URL}}',
        notes: 'Check HSTS, CSP, X-Frame-Options, and Server disclosure.',
      },
      {
        title: 'Fetch HTTP Headers via curl',
        phase: 'Enumeration',
        template: 'curl -I -L {{URL}}',
        notes: 'Follow redirects and capture full HTTP response headers.',
      },
      {
        title: 'TLS Certificate & Cipher Check',
        phase: 'Vulnerability',
        template: 'tls-inspect {{HOSTNAME}}',
        notes: 'Verify TLS protocol version, cipher suite, SANs, and certificate validity.',
      },
      {
        title: 'Check robots.txt Exposure',
        phase: 'Recon',
        template: 'curl -s {{ORIGIN}}/robots.txt',
        notes: 'Inspect disallowed paths or admin endpoints listed in robots.txt.',
      },
    ],
  },
  {
    id: 'tls-dns',
    label: 'TLS, Certificate & DNS Audit',
    objectiveTemplate:
      'Audit DNS record hygiene (SPF/DMARC/NS), TLS certificate trust chain, cipher negotiation, and reachability.',
    commands: [
      {
        title: 'TLS Handshake & Cert Inspection',
        phase: 'Vulnerability',
        template: 'tls-inspect {{HOSTNAME}}',
        notes: 'Verify certificate expiration, issuer trust, and supported TLS version.',
      },
      {
        title: 'TXT / SPF / DMARC Records',
        phase: 'Recon',
        template: 'dig {{HOSTNAME}} TXT',
        notes: 'Check SPF and verification TXT records.',
      },
      {
        title: 'OpenSSL Client Handshake',
        phase: 'Enumeration',
        template: 'openssl s_client -connect {{HOSTNAME}}:443 -servername {{HOSTNAME}}',
        notes: 'Full OpenSSL certificate chain and session output.',
      },
      {
        title: 'ICMP Reachability Check',
        phase: 'Recon',
        template: 'ping -c 3 {{HOSTNAME}}',
        notes: 'Confirm basic ICMP reachability and round-trip latency.',
      },
    ],
  },
  {
    id: 'custom',
    label: 'Custom Assessment',
    objectiveTemplate: '',
    commands: [
      {
        title: 'TCP Port Scan',
        phase: 'Recon',
        template: 'nmap {{HOST}}',
        notes: 'Initial TCP port discovery.',
      },
      {
        title: 'HTTP Header Probe',
        phase: 'Enumeration',
        template: 'http-probe {{URL}}',
        notes: 'Inspect HTTP headers.',
      },
      {
        title: 'TLS Inspection',
        phase: 'Vulnerability',
        template: 'tls-inspect {{HOSTNAME}}',
        notes: 'Inspect TLS certificate and cipher.',
      },
    ],
  },
];

export function hydrateCommandTemplate(template: string, host: string): string {
  const cleanHost = host.trim() || 'example.com';
  let hostname = cleanHost;
  let origin = `https://${cleanHost}`;
  let url = /^https?:\/\//i.test(cleanHost) ? cleanHost : `https://${cleanHost}`;

  try {
    const parsed = new URL(url);
    hostname = parsed.hostname;
    origin = parsed.origin;
  } catch {
    hostname = cleanHost.split('/')[0].split(':')[0];
    origin = `https://${hostname}`;
  }

  return template
    .replace(/\{\{URL\}\}/g, url)
    .replace(/\{\{ORIGIN\}\}/g, origin)
    .replace(/\{\{HOSTNAME\}\}/g, hostname)
    .replace(/\{\{HOST\}\}/g, hostname);
}

export function renderConsoleSnapshotPng(opts: {
  engagementName: string;
  host: string;
  command: string;
  timestamp: string;
  output: string;
  statusLabel: string;
}): string {
  const width = 1280;
  const paddingX = 36;
  const headerHeight = 96;
  const lineHeight = 20;
  const maxLines = 42;

  const rawLines = opts.output.replace(/\r/g, '').split('\n');
  const wrappedLines: string[] = [];
  const maxCharsPerLine = 112;

  for (const raw of rawLines) {
    if (wrappedLines.length >= maxLines) break;
    if (raw.length <= maxCharsPerLine) {
      wrappedLines.push(raw);
    } else {
      for (let i = 0; i < raw.length; i += maxCharsPerLine) {
        if (wrappedLines.length >= maxLines) break;
        wrappedLines.push(raw.slice(i, i + maxCharsPerLine));
      }
    }
  }
  if (rawLines.length > maxLines) {
    wrappedLines.push(`... (${rawLines.length - maxLines} additional lines in log file)`);
  }

  const height = Math.max(360, headerHeight + 36 + wrappedLines.length * lineHeight + 40);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas 2D context unavailable.');
  }

  // Outer background
  ctx.fillStyle = '#0B0F17';
  ctx.fillRect(0, 0, width, height);

  // Header bar
  ctx.fillStyle = '#121824';
  ctx.fillRect(0, 0, width, headerHeight);
  ctx.strokeStyle = '#253040';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, headerHeight);
  ctx.lineTo(width, headerHeight);
  ctx.stroke();

  // Header metadata
  ctx.fillStyle = '#94A3B8';
  ctx.font = '500 13px "DM Sans", sans-serif';
  ctx.fillText(`ScopeVault Evidence  ·  ${opts.engagementName}  ·  Target: ${opts.host}`, paddingX, 32);

  ctx.fillStyle = '#E6EDF3';
  ctx.font = '600 16px "JetBrains Mono", monospace';
  const cmdDisplay = `$ ${opts.command}`;
  ctx.fillText(cmdDisplay.slice(0, 96), paddingX, 64);

  ctx.fillStyle = '#60A5FA';
  ctx.font = '500 12px "JetBrains Mono", monospace';
  const rightLabel = `${opts.statusLabel}  ·  ${opts.timestamp.slice(0, 19).replace('T', ' ')} UTC`;
  const textWidth = ctx.measureText(rightLabel).width;
  ctx.fillText(rightLabel, width - paddingX - textWidth, 32);

  // Output text
  ctx.font = '400 14px "JetBrains Mono", monospace';
  let y = headerHeight + 36;
  for (const line of wrappedLines) {
    if (line.includes('[MISSING]') || line.toLowerCase().includes('error') || line.toLowerCase().includes('failed')) {
      ctx.fillStyle = '#FCA5A5';
    } else if (line.includes('[PRESENT]') || line.includes(' open ')) {
      ctx.fillStyle = '#86EFAC';
    } else if (line.startsWith('===') || line.startsWith('---')) {
      ctx.fillStyle = '#93C5FD';
    } else {
      ctx.fillStyle = '#CBD5E1';
    }
    ctx.fillText(line, paddingX, y);
    y += lineHeight;
  }

  return canvas.toDataURL('image/png');
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatTimestamp(iso: string): string {
  try {
    const d = new Date(iso);
    return d.toLocaleString(undefined, {
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    });
  } catch {
    return iso;
  }
}
