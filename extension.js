const vscode = require("vscode");
const { execFile } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");

// Latest of: logon/reconnect (TerminalServices, readable without admin) and unlock 4801 (Security, needs admin).
const SCRIPT = `
$t = @()
$t += Get-WinEvent -FilterHashtable @{LogName='Microsoft-Windows-TerminalServices-LocalSessionManager/Operational'; Id=21,25} -MaxEvents 1 -ErrorAction SilentlyContinue
$t += Get-WinEvent -FilterHashtable @{LogName='Security'; Id=4801} -MaxEvents 1 -ErrorAction SilentlyContinue
$latest = $t | Sort-Object TimeCreated -Descending | Select-Object -First 1
if ($latest) { $latest.TimeCreated.ToUniversalTime().ToString('o') }
`;

// Written by install-unlock-task.ps1 on every unlock.
const UNLOCK_FILE = path.join(
  process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local"),
  "unlock-timer",
  "last-unlock.txt"
);

function readUnlockFile() {
  try {
    const ms = Date.parse(fs.readFileSync(UNLOCK_FILE, "utf8").trim());
    return isNaN(ms) ? null : ms;
  } catch {
    return null;
  }
}

function readEventLog() {
  return new Promise((resolve) => {
    execFile(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-Command", SCRIPT],
      { windowsHide: true },
      (err, stdout) => {
        const ms = Date.parse(String(stdout).trim());
        resolve(err || isNaN(ms) ? null : ms);
      }
    );
  });
}

async function getLastUnlock() {
  const fromFile = readUnlockFile();
  const fromLog = await readEventLog();
  const times = [fromFile, fromLog].filter((t) => t !== null);
  return times.length ? Math.max(...times) : null;
}

const LIMIT_MS = 30 * 60000;

function format(ms) {
  const mins = Math.floor(ms / 60000);
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

function activate(context) {
  const item = vscode.window.createStatusBarItem(
    "unlockTimer.status",
    vscode.StatusBarAlignment.Left,
    1000
  );
  item.name = "Unlock Timer";
  item.command = "unlockTimer.refresh";
  let since = null;

  const render = () => {
    if (since === null) {
      item.text = "$(clock) --";
      item.tooltip = "Unlock Timer: could not read last unlock time";
    } else {
      item.text = `$(clock) ${format(Date.now() - since)}`;
      item.tooltip = `Since ${new Date(since).toLocaleString()} (click to refresh)`;
    }
    item.backgroundColor =
      since !== null && Date.now() - since > LIMIT_MS
        ? new vscode.ThemeColor("statusBarItem.errorBackground")
        : undefined;
    item.show();
  };

  const refresh = async () => {
    since = (await getLastUnlock()) ?? since ?? Date.now();
    render();
  };

  context.subscriptions.push(
    item,
    vscode.commands.registerCommand("unlockTimer.refresh", refresh),
    vscode.window.onDidChangeWindowState((s) => s.focused && refresh())
  );

  // Pick up new unlocks written by the scheduled task without waiting for focus.
  const onFileChange = () => {
    const ms = readUnlockFile();
    if (ms !== null && ms !== since) {
      since = ms;
      render();
    }
  };
  fs.watchFile(UNLOCK_FILE, { interval: 2000 }, onFileChange);
  context.subscriptions.push({ dispose: () => fs.unwatchFile(UNLOCK_FILE, onFileChange) });

  const tick = setInterval(render, 30000);
  context.subscriptions.push({ dispose: () => clearInterval(tick) });
  render();
  refresh();
}

function deactivate() {}

module.exports = { activate, deactivate };
