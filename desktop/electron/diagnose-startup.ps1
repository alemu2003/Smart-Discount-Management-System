$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
$electronExe = Join-Path $projectRoot 'node_modules\electron\dist\electron.exe'
$electronPackage = Join-Path $projectRoot 'node_modules\electron\package.json'

if (-not (Test-Path -LiteralPath $electronExe)) {
  throw "Electron executable not found: $electronExe"
}

$probeRoot = Join-Path $env:TEMP ('sdms-electron-probe-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $probeRoot | Out-Null
$probeMain = @'
const fs = require('node:fs')
const { app, BrowserWindow } = require('electron')
const log = (message) => fs.appendFileSync(process.env.SDMS_ELECTRON_PROBE_LOG, `${message}\r\n`)
log(`main-entered node=${process.versions.node} electron=${process.versions.electron ?? 'missing'} runAsNode=${process.env.ELECTRON_RUN_AS_NODE ?? 'unset'} app=${Boolean(app)} isReady=${app.isReady()}`)
app.on('ready', () => log('ready-event'))
setTimeout(() => log(`ready-timeout isReady=${app.isReady()}`), 4000)
app.whenReady().then(async () => {
  log(`whenReady-resolved isReady=${app.isReady()}`)
  const win = new BrowserWindow({ width: 640, height: 400, show: true, webPreferences: { contextIsolation: true, nodeIntegration: false } })
  win.webContents.once('did-finish-load', () => log('window-loaded'))
  win.webContents.on('render-process-gone', (_event, details) => log(`renderer-gone=${JSON.stringify(details)}`))
  await win.loadURL('data:text/html,<title>Electron probe</title><h1>Electron probe window loaded</h1>')
  setTimeout(() => app.quit(), 2500)
}).catch((error) => { log(`app-error=${error.stack}`); app.exit(2) })
'@
Set-Content -LiteralPath (Join-Path $probeRoot 'main.cjs') -Value $probeMain -Encoding utf8
Set-Content -LiteralPath (Join-Path $probeRoot 'package.json') -Value '{"name":"electron-probe","version":"1.0.0","main":"main.cjs"}' -Encoding utf8

$version = (Get-Content -Raw $electronPackage | ConvertFrom-Json).version
$fileVersion = (Get-Item -LiteralPath $electronExe).VersionInfo.ProductVersion
Write-Output "Electron package=$version executable-product-version=$fileVersion"
$parentRunAsNode = $env:ELECTRON_RUN_AS_NODE
if (-not $parentRunAsNode) { $parentRunAsNode = '<unset>' }
Write-Output "Parent ELECTRON_RUN_AS_NODE=$parentRunAsNode"
Write-Output "Probe directory=$probeRoot"

$scenarios = @(
  @{ Name = 'default'; Args = @() },
  @{ Name = 'disable-gpu'; Args = @('--disable-gpu') },
  @{ Name = 'no-sandbox'; Args = @('--no-sandbox') },
  @{ Name = 'no-sandbox-disable-gpu'; Args = @('--no-sandbox', '--disable-gpu') }
)

foreach ($scenario in $scenarios) {
  $logPath = Join-Path $probeRoot ($scenario.Name + '.log')
  $info = [System.Diagnostics.ProcessStartInfo]::new()
  $info.FileName = $electronExe
  $info.WorkingDirectory = $probeRoot
  $info.UseShellExecute = $false
  $info.RedirectStandardOutput = $true
  $info.RedirectStandardError = $true
  $arguments = @('"' + $probeRoot + '"') + $scenario.Args
  $info.Arguments = $arguments -join ' '
  $info.Environment.Remove('ELECTRON_RUN_AS_NODE') | Out-Null
  $info.Environment['SDMS_ELECTRON_PROBE_LOG'] = $logPath
  $process = [System.Diagnostics.Process]::new()
  $process.StartInfo = $info
  Write-Output "--- scenario=$($scenario.Name) args=$($scenario.Args -join ' ') child-run-as-node=$($info.Environment.ContainsKey('ELECTRON_RUN_AS_NODE')) ---"
  try {
    [void]$process.Start()
    if (-not $process.WaitForExit(10000)) {
      Write-Output 'result=still-running-after-10s (terminated for bounded diagnostic)'
      $process.Kill()
      $process.WaitForExit()
    }
    $stdout = $process.StandardOutput.ReadToEnd()
    $stderr = $process.StandardError.ReadToEnd()
    Write-Output "exit-code=$($process.ExitCode)"
    if ($stdout) { Write-Output "stdout=$stdout" }
    if ($stderr) { Write-Output "stderr=$stderr" }
    if (Test-Path -LiteralPath $logPath) { Write-Output (Get-Content -Raw -LiteralPath $logPath) } else { Write-Output 'probe-log=<not created; app main never entered>' }
  } catch {
    Write-Output "launch-error=$($_.Exception.Message)"
  } finally {
    $process.Dispose()
  }
}

Write-Output '--- recent Application crash events for electron.exe ---'
try {
  $since = (Get-Date).AddDays(-2)
  $events = Get-WinEvent -FilterHashtable @{ LogName = 'Application'; Id = @(1000, 1001, 1002); StartTime = $since } -ErrorAction Stop |
    Where-Object { $_.Message -match 'electron\.exe|Electron' } |
    Select-Object -First 6 TimeCreated, Id, ProviderName, Message
  if ($events) { $events | Format-List | Out-String | Write-Output } else { Write-Output 'No matching Application events found.' }
} catch {
  Write-Output "Event log query unavailable: $($_.Exception.Message)"
}

Write-Output "Probe artifacts retained at $probeRoot"
