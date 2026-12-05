const vscode = require("vscode");
const { execFile } = require("child_process");

// Latest of: logon/reconnect (TerminalServices, readable without admin) and unlock 4801 (Security, needs admin).
const SCRIPT = `
$t = @()
$t += Get-WinEvent -FilterHashtable @{LogName='Microsoft-Windows-TerminalServices-LocalSessionManager/Operational'; Id=21,25} -MaxEvents 1 -ErrorAction SilentlyContinue
$t += Get-WinEvent -FilterHashtable @{LogName='Security'; Id=4801} -MaxEvents 1 -ErrorAction SilentlyContinue
$latest = $t | Sort-Object TimeCreated -Descending | Select-Object -First 1
if ($latest) { $latest.TimeCreated.ToUniversalTime().ToString('o') }
`;

function getLastUnlock() {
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

const LIMIT_MS = 30 * 60000;

function format(ms) {
  const mins = Math.floor(ms / 60000);
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

function activate(context) {
  const item = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 0);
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

  const tick = setInterval(render, 30000);
  context.subscriptions.push({ dispose: () => clearInterval(tick) });
  refresh();
}

function deactivate() {}

module.exports = { activate, deactivate };
