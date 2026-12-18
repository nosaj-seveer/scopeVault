import { spawn } from 'node:child_process';
import dns from 'node:dns/promises';
import net from 'node:net';
import tls from 'node:tls';
import {
  KALI_TOOL_CATALOG,
  getSearchPaths,
  isInternalTargetsAllowed,
  resolveBinary,
} from './kali.ts';

export interface CommandExecutionResult {
  exitCode: number | null;
  status: 'success' | 'error' | 'timeout';
  runnerMode: string;
  output: string;
  durationMs: number;
}

const MAX_OUTPUT_BYTES = 1024 * 1024;
const DEFAULT_TIMEOUT_MS = 30_000;
const LONG_SCAN_TIMEOUT_MS = 120_000;

const LONG_RUNNING_TOOLS = new Set([
  'nmap',
  'masscan',
  'rustscan',
  'nikto',
  'gobuster',
  'ffuf',
  'feroxbuster',
  'dirb',
  'wfuzz',
  'wpscan',
  'nuclei',
  'subfinder',
  'amass',
  'sqlmap',
  'enum4linux',
  'enum4linux-ng',
  'hydra',
  'testssl.sh',
  'sslyze',
]);

const COMMON_PORTS: Record<number, string> = {
  21: 'ftp',
  22: 'ssh',
  23: 'telnet',
  25: 'smtp',
  53: 'dns',
  80: 'http',
  110: 'pop3',
  111: 'rpcbind',
  135: 'msrpc',
  139: 'netbios-ssn',
  143: 'imap',
  443: 'https',
  445: 'microsoft-ds',
  465: 'smtps',
  587: 'submission',
  993: 'imaps',
  995: 'pop3s',
  1433: 'ms-sql-s',
  1521: 'oracle',
  3306: 'mysql',
  3389: 'ms-wbt-server',
  5432: 'postgresql',
  5900: 'vnc',
  6379: 'redis',
  8000: 'http-alt',
  8080: 'http-proxy',
  8443: 'https-alt',
  9000: 'cslistener',
  27017: 'mongod',
};

const BUILTIN_COMMANDS = new Set([
  'port-scan',
  'dns-enum',
  'http-probe',
  'tls-inspect',
  'help',
]);

const ALLOWED_COMMANDS = new Set<string>([
  ...KALI_TOOL_CATALOG,
  ...BUILTIN_COMMANDS,
]);

export function parseCommandLine(input: string): string[] {
  const trimmed = input.trim();
  if (!trimmed) {
    throw new Error('Command cannot be empty.');
  }
  if (trimmed.length > 4000) {
    throw new Error('Command exceeds maximum length of 4000 characters.');
  }

  if (/[;&|`$<>]|\r|\n/.test(trimmed)) {
    throw new Error(
      'Shell operators (;, &&, ||, |, `, $, >, <) are blocked for direct execution. Run one command at a time or use "Log External Output" to record multi-stage shell pipelines.'
    );
  }

  const tokens: string[] = [];
  let current = '';
  let quote: '"' | "'" | null = null;
  let escaping = false;

  for (let i = 0; i < trimmed.length; i++) {
    const ch = trimmed[i];

    if (escaping) {
      current += ch;
      escaping = false;
      continue;
    }

    if (ch === '\\' && quote !== "'") {
      escaping = true;
      continue;
    }

    if (quote) {
      if (ch === quote) {
        quote = null;
      } else {
        current += ch;
      }
      continue;
    }

    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }

    if (/\s/.test(ch)) {
      if (current.length > 0) {
        tokens.push(current);
        current = '';
      }
      continue;
    }

    current += ch;
  }

  if (escaping || quote !== null) {
    throw new Error('Unterminated quote or escape sequence in command.');
  }
  if (current.length > 0) {
    tokens.push(current);
  }
  return tokens;
}

function isBlockedHostOrIp(rawHost: string): string | null {
  const host = rawHost.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return 'Empty target host.';

  // Cloud instance metadata endpoints are always blocked
  if (
    host === 'metadata.google.internal' ||
    host === 'metadata.azure.com' ||
    host.endsWith('.internal')
  ) {
    return `Target "${rawHost}" is blocked (cloud metadata endpoint).`;
  }

  if (net.isIPv4(host)) {
    const parts = host.split('.').map(Number);
    if (parts[0] === 169 && parts[1] === 254) {
      return `Target IP "${rawHost}" is blocked (link-local / cloud metadata range).`;
    }
    if (parts[0] === 0) {
      return `Target IP "${rawHost}" is blocked (unspecified range).`;
    }
  }

  if (net.isIPv6(host)) {
    if (host.startsWith('fe80:') || host.startsWith('::ffff:169.254.')) {
      return `Target IPv6 "${rawHost}" is blocked (link-local address).`;
    }
  }

  if (isInternalTargetsAllowed()) {
    return null;
  }

  if (host === 'localhost' || host.endsWith('.localhost')) {
    return `Target "${rawHost}" is blocked in hosted mode (enable ALLOW_INTERNAL_TARGETS=true on Kali Linux for local targets).`;
  }

  if (net.isIPv4(host)) {
    const parts = host.split('.').map(Number);
    if (parts[0] === 127) {
      return `Target IP "${rawHost}" is blocked in hosted mode.`;
    }
    if (parts[0] === 10 || (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) || (parts[0] === 192 && parts[1] === 168)) {
      return `Private lab IP "${rawHost}" is blocked in hosted mode (runs automatically on Kali Linux or with ALLOW_INTERNAL_TARGETS=true).`;
    }
  }

  if (net.isIPv6(host)) {
    if (
      host === '::1' ||
      host === '::' ||
      host.startsWith('fc') ||
      host.startsWith('fd') ||
      host.startsWith('::ffff:127.') ||
      host.startsWith('::ffff:10.') ||
      host.startsWith('::ffff:192.168.')
    ) {
      return `Private/loopback IPv6 "${rawHost}" is blocked in hosted mode.`;
    }
  }

  return null;
}

async function assertSafeTarget(target: string): Promise<string> {
  const cleaned = target.trim();
  let hostname = cleaned;
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(cleaned)) {
    const parsed = new URL(cleaned);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new Error(`Protocol "${parsed.protocol}" is not permitted. Only http: and https: are allowed.`);
    }
    hostname = parsed.hostname;
  } else {
    hostname = cleaned.split('/')[0].split(':')[0];
  }

  const directViolation = isBlockedHostOrIp(hostname);
  if (directViolation) {
    throw new Error(directViolation);
  }

  if (!net.isIP(hostname)) {
    try {
      const resolved = await dns.lookup(hostname, { all: true });
      for (const entry of resolved) {
        const ipViolation = isBlockedHostOrIp(entry.address);
        if (ipViolation) {
          throw new Error(`Resolved address for "${hostname}" is restricted: ${ipViolation}`);
        }
      }
    } catch (err) {
      if (err instanceof Error && (err.message.includes('restricted') || err.message.includes('blocked'))) {
        throw err;
      }
    }
  }

  return hostname;
}

function spawnSafeProcess(
  binaryPath: string,
  args: string[],
  cwd: string,
  runnerMode: string,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  stdinText?: string
): Promise<CommandExecutionResult> {
  const start = Date.now();
  return new Promise((resolve) => {
    const child = spawn(binaryPath, args, {
      cwd,
      shell: false,
      stdio: ['pipe', 'pipe', 'pipe'],
      env: {
        ...process.env,
        PATH: getSearchPaths().join(':'),
        LANG: 'C.UTF-8',
        TERM: 'xterm-256color',
      },
    });

    const chunks: Buffer[] = [];
    let totalBytes = 0;
    let truncated = false;
    let timedOut = false;

    const timer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGKILL');
    }, timeoutMs);

    const appendChunk = (chunk: Buffer) => {
      if (totalBytes >= MAX_OUTPUT_BYTES) {
        truncated = true;
        return;
      }
      const remaining = MAX_OUTPUT_BYTES - totalBytes;
      const slice = chunk.length > remaining ? chunk.subarray(0, remaining) : chunk;
      chunks.push(slice);
      totalBytes += slice.length;
      if (chunk.length > remaining) {
        truncated = true;
      }
    };

    child.stdout.on('data', appendChunk);
    child.stderr.on('data', appendChunk);

    if (stdinText !== undefined) {
      child.stdin.write(stdinText);
    }
    child.stdin.end();

    child.on('error', (err) => {
      clearTimeout(timer);
      resolve({
        exitCode: 1,
        status: 'error',
        runnerMode,
        output: `Execution error: ${err.message}`,
        durationMs: Date.now() - start,
      });
    });

    child.on('close', (code) => {
      clearTimeout(timer);
      let output = Buffer.concat(chunks).toString('utf8');
      if (truncated) {
        output += '\n\n[Output truncated at 1 MB limit]';
      }
      if (timedOut) {
        output += `\n\n[Command timed out after ${timeoutMs / 1000}s]`;
      }
      resolve({
        exitCode: code,
        status: timedOut ? 'timeout' : code === 0 ? 'success' : 'error',
        runnerMode,
        output: output || '(No output produced)',
        durationMs: Date.now() - start,
      });
    });
  });
}

function extractHostTargetFromArgs(args: string[]): string | null {
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg.startsWith('-')) {
      if (
        ['-H', '-X', '-d', '-A', '-u', '-p', '-c', '-W', '-m', '--max-time', '-connect', '-servername', '-t', '--top-ports', '-w', '-o'].includes(
          arg
        )
      ) {
        i++;
      }
      continue;
    }
    return arg;
  }
  return null;
}

async function runBuiltinDns(args: string[]): Promise<CommandExecutionResult> {
  const start = Date.now();
  const lines: string[] = [];
  let target = '';
  const requestedTypes: string[] = [];

  for (const arg of args) {
    const upper = arg.toUpperCase();
    if (['A', 'AAAA', 'MX', 'TXT', 'NS', 'CNAME', 'SOA', 'ANY'].includes(upper)) {
      requestedTypes.push(upper);
    } else if (!arg.startsWith('-') && !arg.startsWith('@') && !arg.startsWith('+')) {
      target = arg;
    }
  }

  if (!target) {
    return {
      exitCode: 1,
      status: 'error',
      runnerMode: 'built-in DNS probe',
      output: 'Usage: dig <domain> [A|AAAA|MX|TXT|NS|CNAME|SOA|ANY]',
      durationMs: Date.now() - start,
    };
  }

  const hostname = await assertSafeTarget(target);
  const typesToQuery =
    requestedTypes.length === 0 || requestedTypes.includes('ANY')
      ? ['A', 'AAAA', 'NS', 'MX', 'TXT', 'CNAME']
      : requestedTypes;

  lines.push(`; ScopeVault DNS Enumeration for ${hostname}`);
  lines.push(`; Query types: ${typesToQuery.join(', ')}`);
  lines.push('');

  for (const qType of typesToQuery) {
    try {
      if (qType === 'A') {
        const res = await dns.resolve4(hostname, { ttl: true });
        for (const r of res) lines.push(`${hostname}\tIN\tA\t${r.address}\t(TTL ${r.ttl}s)`);
      } else if (qType === 'AAAA') {
        const res = await dns.resolve6(hostname, { ttl: true });
        for (const r of res) lines.push(`${hostname}\tIN\tAAAA\t${r.address}\t(TTL ${r.ttl}s)`);
      } else if (qType === 'MX') {
        const res = await dns.resolveMx(hostname);
        for (const r of res) lines.push(`${hostname}\tIN\tMX\t${r.priority} ${r.exchange}`);
      } else if (qType === 'TXT') {
        const res = await dns.resolveTxt(hostname);
        for (const r of res) lines.push(`${hostname}\tIN\tTXT\t"${r.join('')}"`);
      } else if (qType === 'NS') {
        const res = await dns.resolveNs(hostname);
        for (const r of res) lines.push(`${hostname}\tIN\tNS\t${r}`);
      } else if (qType === 'CNAME') {
        const res = await dns.resolveCname(hostname);
        for (const r of res) lines.push(`${hostname}\tIN\tCNAME\t${r}`);
      } else if (qType === 'SOA') {
        const r = await dns.resolveSoa(hostname);
        lines.push(`${hostname}\tIN\tSOA\t${r.nsname} ${r.hostmaster} (serial ${r.serial})`);
      }
    } catch {
      // No record for this RR type
    }
  }

  return {
    exitCode: 0,
    status: 'success',
    runnerMode: 'built-in DNS probe',
    output: lines.length > 3 ? lines.join('\n') : `${lines.join('\n')}No DNS records returned for ${hostname}.`,
    durationMs: Date.now() - start,
  };
}

function queryWhoisServer(server: string, query: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const socket = net.createConnection({ host: server, port: 43 });
    let data = '';
    socket.setTimeout(6000);
    socket.on('connect', () => {
      socket.write(`${query}\r\n`);
    });
    socket.on('data', (chunk) => {
      if (data.length < 128 * 1024) {
        data += chunk.toString('utf8');
      }
    });
    socket.on('timeout', () => {
      socket.destroy();
      reject(new Error(`WHOIS query to ${server} timed out`));
    });
    socket.on('error', (err) => {
      reject(err);
    });
    socket.on('end', () => {
      resolve(data);
    });
  });
}

async function runBuiltinWhois(args: string[]): Promise<CommandExecutionResult> {
  const start = Date.now();
  const target = args.find((a) => !a.startsWith('-'));
  if (!target) {
    return {
      exitCode: 1,
      status: 'error',
      runnerMode: 'built-in WHOIS probe',
      output: 'Usage: whois <domain-or-ip>',
      durationMs: Date.now() - start,
    };
  }

  const host = await assertSafeTarget(target);
  try {
    const ianaResp = await queryWhoisServer('whois.iana.org', host);
    const referMatch = ianaResp.match(/^refer:\s*(\S+)/im);
    let output = `=== whois.iana.org ===\n${ianaResp.trim()}`;
    if (referMatch && referMatch[1]) {
      const referralServer = referMatch[1].trim();
      try {
        const refResp = await queryWhoisServer(referralServer, host);
        output = `=== ${referralServer} (via whois.iana.org) ===\n${refResp.trim()}`;
      } catch (refErr) {
        output += `\n\n[Referral query to ${referralServer} failed: ${refErr instanceof Error ? refErr.message : 'unknown error'}]`;
      }
    }
    return {
      exitCode: 0,
      status: 'success',
      runnerMode: 'built-in WHOIS probe',
      output,
      durationMs: Date.now() - start,
    };
  } catch (err) {
    return {
      exitCode: 1,
      status: 'error',
      runnerMode: 'built-in WHOIS probe',
      output: `WHOIS lookup failed: ${err instanceof Error ? err.message : 'Unknown error'}`,
      durationMs: Date.now() - start,
    };
  }
}

function parsePortsArgument(portSpec: string): number[] {
  const ports = new Set<number>();
  for (const part of portSpec.split(',')) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    if (trimmed.includes('-')) {
      const [s, e] = trimmed.split('-').map(Number);
      if (!Number.isInteger(s) || !Number.isInteger(e) || s < 1 || e > 65535 || s > e) {
        throw new Error(`Invalid port range: ${trimmed}`);
      }
      if (e - s > 200) {
        throw new Error('Built-in port scanner range is limited to 200 ports (use native nmap on Kali for full ranges).');
      }
      for (let p = s; p <= e; p++) ports.add(p);
    } else {
      const p = Number(trimmed);
      if (!Number.isInteger(p) || p < 1 || p > 65535) {
        throw new Error(`Invalid port number: ${trimmed}`);
      }
      ports.add(p);
    }
    if (ports.size > 200) {
      throw new Error('Maximum 200 ports per built-in scan.');
    }
  }
  return Array.from(ports).sort((a, b) => a - b);
}

function probeTcpPort(host: string, port: number): Promise<{ port: number; state: 'open' | 'closed' | 'filtered'; banner?: string }> {
  return new Promise((resolve) => {
    const socket = new net.Socket();
    let settled = false;
    let banner = '';

    const finish = (state: 'open' | 'closed' | 'filtered') => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve({
        port,
        state,
        banner: banner ? banner.replace(/[\r\n]+/g, ' ').slice(0, 80).trim() : undefined,
      });
    };

    socket.setTimeout(1400);
    socket.on('connect', () => {
      setTimeout(() => finish('open'), 180);
    });
    socket.on('data', (chunk) => {
      banner += chunk.toString('utf8');
      if (banner.length >= 80) finish('open');
    });
    socket.on('timeout', () => finish('filtered'));
    socket.on('error', (err: NodeJS.ErrnoException) => {
      if (err.code === 'ECONNREFUSED') finish('closed');
      else finish('filtered');
    });

    socket.connect(port, host);
  });
}

async function runBuiltinPortScan(args: string[]): Promise<CommandExecutionResult> {
  const start = Date.now();
  let target = '';
  let ports: number[] = Object.keys(COMMON_PORTS).map(Number);

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '-p' && args[i + 1]) {
      ports = parsePortsArgument(args[i + 1]);
      i++;
    } else if (arg.startsWith('-p') && arg.length > 2) {
      ports = parsePortsArgument(arg.slice(2));
    } else if (!arg.startsWith('-')) {
      target = arg;
    }
  }

  if (!target) {
    return {
      exitCode: 1,
      status: 'error',
      runnerMode: 'built-in TCP port scanner',
      output: 'Usage: nmap [-p 22,80,443,8080] <host>',
      durationMs: Date.now() - start,
    };
  }

  const host = await assertSafeTarget(target);
  const results: Array<{ port: number; state: 'open' | 'closed' | 'filtered'; banner?: string }> = [];

  for (let i = 0; i < ports.length; i += 15) {
    const batch = ports.slice(i, i + 15);
    const batchRes = await Promise.all(batch.map((p) => probeTcpPort(host, p)));
    results.push(...batchRes);
  }

  const openPorts = results.filter((r) => r.state === 'open');
  const closedCount = results.filter((r) => r.state === 'closed').length;
  const filteredCount = results.filter((r) => r.state === 'filtered').length;

  const lines = [
    `Starting ScopeVault TCP Connect Scan at ${new Date().toISOString()}`,
    `Target: ${host} (${ports.length} ports probed)`,
    `Summary: ${openPorts.length} open, ${closedCount} closed, ${filteredCount} filtered`,
    '',
    'PORT       STATE   SERVICE          BANNER',
  ];

  for (const r of results) {
    if (r.state === 'open' || ports.length <= 15) {
      const portCol = `${r.port}/tcp`.padEnd(11);
      const stateCol = r.state.padEnd(8);
      const serviceCol = (COMMON_PORTS[r.port] || 'unknown').padEnd(17);
      lines.push(`${portCol}${stateCol}${serviceCol}${r.banner || ''}`);
    }
  }

  if (openPorts.length === 0 && ports.length > 15) {
    lines.push('(No open TCP ports detected among scanned ports)');
  }

  return {
    exitCode: 0,
    status: 'success',
    runnerMode: 'built-in TCP port scanner',
    output: lines.join('\n'),
    durationMs: Date.now() - start,
  };
}

async function runBuiltinHttpProbe(args: string[]): Promise<CommandExecutionResult> {
  const start = Date.now();
  const rawTarget = args.find((a) => !a.startsWith('-'));
  if (!rawTarget) {
    return {
      exitCode: 1,
      status: 'error',
      runnerMode: 'built-in HTTP security probe',
      output: 'Usage: http-probe <https://example.com>',
      durationMs: Date.now() - start,
    };
  }

  const targetUrl = /^https?:\/\//i.test(rawTarget) ? rawTarget : `https://${rawTarget}`;
  await assertSafeTarget(targetUrl);

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 12_000);
    const response = await fetch(targetUrl, {
      method: 'GET',
      redirect: 'manual',
      signal: controller.signal,
      headers: { 'User-Agent': 'ScopeVault-HTTP-Probe/1.0' },
    });
    clearTimeout(timeout);

    const lines = [
      `HTTP Probe Target: ${targetUrl}`,
      `Status: ${response.status} ${response.statusText}`,
      '',
      '--- Response Headers ---',
    ];

    response.headers.forEach((value, key) => {
      lines.push(`${key}: ${value}`);
    });

    const securityHeaders = [
      'strict-transport-security',
      'content-security-policy',
      'x-frame-options',
      'x-content-type-options',
      'referrer-policy',
      'permissions-policy',
    ];
    lines.push('', '--- Security Header Audit ---');
    for (const h of securityHeaders) {
      const val = response.headers.get(h);
      lines.push(`${val ? '[PRESENT]' : '[MISSING]'} ${h}${val ? `: ${val}` : ''}`);
    }

    return {
      exitCode: 0,
      status: 'success',
      runnerMode: 'built-in HTTP security probe',
      output: lines.join('\n'),
      durationMs: Date.now() - start,
    };
  } catch (err) {
    return {
      exitCode: 1,
      status: 'error',
      runnerMode: 'built-in HTTP security probe',
      output: `HTTP probe failed: ${err instanceof Error ? err.message : 'Unknown error'}`,
      durationMs: Date.now() - start,
    };
  }
}

async function runBuiltinTlsInspect(args: string[]): Promise<CommandExecutionResult> {
  const start = Date.now();
  const rawTarget = args.find((a) => !a.startsWith('-'));
  if (!rawTarget) {
    return {
      exitCode: 1,
      status: 'error',
      runnerMode: 'built-in TLS inspector',
      output: 'Usage: tls-inspect <hostname[:port]>',
      durationMs: Date.now() - start,
    };
  }

  let host = rawTarget.replace(/^https?:\/\//i, '').split('/')[0];
  let port = 443;
  if (host.includes(':')) {
    const [h, p] = host.split(':');
    host = h;
    port = Number(p) || 443;
  }

  await assertSafeTarget(host);

  return new Promise((resolve) => {
    const socket = tls.connect(
      {
        host,
        port,
        servername: host,
        rejectUnauthorized: false,
      },
      () => {
        const cert = socket.getPeerCertificate(true);
        const cipher = socket.getCipher();
        const protocol = socket.getProtocol();
        const authorized = socket.authorized;
        const authError = socket.authorizationError;

        const lines = [
          `TLS Inspection: ${host}:${port}`,
          `Protocol: ${protocol || 'unknown'}`,
          `Cipher: ${cipher ? `${cipher.name} (${cipher.version})` : 'unknown'}`,
          `Certificate Trusted: ${authorized ? 'Yes' : `No (${authError || 'untrusted'})`}`,
          `Subject CN: ${cert.subject?.CN || 'n/a'}`,
          `Issuer: ${cert.issuer?.O || cert.issuer?.CN || 'n/a'}`,
          `Valid From: ${cert.valid_from || 'n/a'}`,
          `Valid To: ${cert.valid_to || 'n/a'}`,
          `SANs: ${cert.subjectaltname || 'none'}`,
          `SHA256 Fingerprint: ${cert.fingerprint256 || 'n/a'}`,
        ];

        socket.end();
        resolve({
          exitCode: 0,
          status: 'success',
          runnerMode: 'built-in TLS inspector',
          output: lines.join('\n'),
          durationMs: Date.now() - start,
        });
      }
    );

    socket.setTimeout(8000);
    socket.on('timeout', () => {
      socket.destroy();
      resolve({
        exitCode: 1,
        status: 'timeout',
        runnerMode: 'built-in TLS inspector',
        output: `TLS connection to ${host}:${port} timed out.`,
        durationMs: Date.now() - start,
      });
    });
    socket.on('error', (err) => {
      resolve({
        exitCode: 1,
        status: 'error',
        runnerMode: 'built-in TLS inspector',
        output: `TLS inspection failed: ${err.message}`,
        durationMs: Date.now() - start,
      });
    });
  });
}

export async function executePentestCommand(rawCommand: string, cwd: string): Promise<CommandExecutionResult> {
  const tokens = parseCommandLine(rawCommand);
  const cmd = tokens[0].toLowerCase();
  const args = tokens.slice(1);

  if (!ALLOWED_COMMANDS.has(cmd)) {
    throw new Error(
      `Command "${cmd}" is not in the supported Kali/ScopeVault toolkit. Supported tools include nmap, masscan, rustscan, nikto, gobuster, ffuf, feroxbuster, nuclei, subfinder, sqlmap, enum4linux, smbclient, nxc, hydra, searchsploit, curl, dig, whois, openssl, http-probe, tls-inspect — or use "Log External Output" for any shell pipeline.`
    );
  }

  if (cmd === 'help') {
    return {
      exitCode: 0,
      status: 'success',
      runnerMode: 'built-in help',
      durationMs: 1,
      output: [
        'ScopeVault Supported Commands (Native Kali Binaries + Built-In Probes):',
        '  Recon & Ports : nmap, masscan, rustscan, arp-scan, port-scan, ping, traceroute',
        '  DNS & Domain  : dig, nslookup, host, whois, dnsenum, dnsrecon, fierce, subfinder, amass, dns-enum',
        '  Web & API     : curl, wget, http-probe, nikto, whatweb, wpscan, gobuster, ffuf, feroxbuster, dirb, wfuzz, nuclei, httpx, sqlmap',
        '  TLS / SSL     : tls-inspect, openssl s_client, testssl.sh, sslyze',
        '  SMB / AD / Net: enum4linux, enum4linux-ng, smbclient, smbmap, nxc, netexec, crackmapexec, rpcclient, ldapsearch, snmpwalk, onesixtyone',
        '  Exploit / Aux : searchsploit, hydra, nc, ncat',
        '',
        'All commands run directly without shell interpolation and auto-save output to logs/.',
      ].join('\n'),
    };
  }

  if (cmd === 'http-probe') {
    return runBuiltinHttpProbe(args);
  }
  if (cmd === 'tls-inspect') {
    return runBuiltinTlsInspect(args);
  }
  if (cmd === 'port-scan') {
    return runBuiltinPortScan(args);
  }
  if (cmd === 'dns-enum') {
    return runBuiltinDns(args);
  }

  const nativeBin = resolveBinary(cmd);

  // Built-in fallbacks when running outside Kali or missing a standard recon binary
  if (!nativeBin) {
    if (cmd === 'dig' || cmd === 'nslookup' || cmd === 'host') {
      return runBuiltinDns(args);
    }
    if (cmd === 'whois') {
      return runBuiltinWhois(args);
    }
    if (cmd === 'nmap') {
      return runBuiltinPortScan(args);
    }
    if (cmd === 'curl') {
      return runBuiltinHttpProbe(args);
    }
    if (cmd === 'openssl') {
      return runBuiltinTlsInspect(args);
    }
    throw new Error(
      `Binary "${cmd}" was not found in PATH on this host. Install it on Kali Linux (e.g. sudo apt install ${cmd}) or use "Log External Output".`
    );
  }

  // Validate targets against cloud metadata / hosted-mode rules
  for (const arg of args) {
    if (/^https?:\/\//i.test(arg)) {
      await assertSafeTarget(arg);
    }
    if (cmd === 'curl' && (arg.startsWith('@') || /^file:/i.test(arg))) {
      throw new Error('Local file read flags (@file / file://) are not permitted in curl.');
    }
  }

  const target = extractHostTargetFromArgs(args);
  if (target) {
    await assertSafeTarget(target);
  }

  if (cmd === 'curl') {
    const hardenedArgs = ['--proto', '=http,https', '--max-time', '20', '-sS', ...args];
    return spawnSafeProcess(nativeBin, hardenedArgs, cwd, 'kali system curl', DEFAULT_TIMEOUT_MS);
  }

  if (cmd === 'ping') {
    if (!target) throw new Error('Usage: ping [-c 4] <host>');
    const hasCount = args.includes('-c');
    const safeArgs = hasCount ? args : ['-c', '4', ...args];
    return spawnSafeProcess(nativeBin, safeArgs, cwd, 'kali system ping', DEFAULT_TIMEOUT_MS);
  }

  if (cmd === 'openssl') {
    const subcommand = args[0]?.toLowerCase();
    if (!subcommand || !['s_client', 'ciphers', 'version'].includes(subcommand)) {
      throw new Error('Only openssl s_client, ciphers, and version subcommands are permitted.');
    }
    const connectIdx = args.indexOf('-connect');
    if (connectIdx !== -1 && args[connectIdx + 1]) {
      await assertSafeTarget(args[connectIdx + 1]);
    }
    return spawnSafeProcess(nativeBin, args, cwd, 'kali system openssl', DEFAULT_TIMEOUT_MS, 'Q\n');
  }

  const timeoutMs = LONG_RUNNING_TOOLS.has(cmd) ? LONG_SCAN_TIMEOUT_MS : DEFAULT_TIMEOUT_MS;
  return spawnSafeProcess(nativeBin, args, cwd, `kali system ${cmd}`, timeoutMs);
}
