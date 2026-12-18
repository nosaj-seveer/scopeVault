# ScopeVault — Kali Linux Penetration Testing Workbench

ScopeVault organizes every penetration test into an isolated directory on disk (`engagements/<engagement-name>/`) with automatic command output logging, saved `.sh` playbooks, screenshot evidence capture, and Markdown/HTML report generation.

## Running on Kali Linux

### 1. Prerequisites
- **Node.js 22+** (`node -v` should report `v22.x` or newer)
- Standard Kali tools already on your system (`nmap`, `curl`, `dig`, `whois`, `nikto`, `gobuster`, `ffuf`, `whatweb`, `sqlmap`, `enum4linux`, `nxc`, `nuclei`, `hydra`, `searchsploit`, `xfce4-screenshooter` / `scrot`)

### 2. Quick Install & Launch

```bash
chmod +x scripts/install-kali.sh
./scripts/install-kali.sh
NODE_ENV=production npm start
```

Open `http://127.0.0.1:3000` in your browser.

For development mode with Vite middleware:

```bash
npm run dev
```

### 3. Configuration (`.env`)

Copy `.env.example` to `.env` if you want to customize defaults:

```env
PORT=3000
ENGAGEMENTS_DIR=./engagements
ALLOW_INTERNAL_TARGETS=true
```

- When running natively on Kali Linux (`/etc/os-release` identifies `kali`), private RFC1918 lab/engagement ranges (`10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`) and local test targets are enabled automatically.
- If `xfce4-screenshooter`, `scrot`, `gnome-screenshot`, `import`, `grim`, or `flameshot` is available in your Kali X11/Wayland session, **Capture Kali Desktop** appears in the **Screenshots** tab.

### 4. Engagement Directory Structure

Each engagement creates its own folder under `ENGAGEMENTS_DIR`:

```text
engagements/
  <engagement-slug>/
    engagement.json
    README.md
    findings.json
    logs/          # Auto-saved .log files for every command executed or logged
    commands/      # Saved command metadata and standalone .sh scripts
    screenshots/   # Captured PNG/JPG/WEBP evidence screenshots
    reports/       # Exported Markdown and HTML assessment reports
```
