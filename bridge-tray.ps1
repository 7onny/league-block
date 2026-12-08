$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
$mutex = New-Object System.Threading.Mutex($false, 'Local\LeagueBlockBridgeTray')
if (-not $mutex.WaitOne(0)) { $mutex.Dispose(); exit }
$bridgeProcess = $null
$tray = $null
$timer = $null
try {
    $node = Get-Command node -ErrorAction SilentlyContinue
    if (-not $node) { throw 'Install Node.js 22 or newer, then reopen the launcher.' }
    $port = if ($env:PORT) { [int]$env:PORT } else { 8787 }
    if ($port -lt 1 -or $port -gt 65535) { throw 'Invalid PORT.' }
    $baseUrl = "http://127.0.0.1:$port"
    $existing = $null
    try { $existing = Invoke-RestMethod "$baseUrl/health" -TimeoutSec 2 } catch {}
    if ($existing) { throw 'A bridge is already running. Stop its terminal with Ctrl+C, then open this launcher again.' }
    $serverPath = Join-Path $PSScriptRoot 'server\server.mjs'
    $bridgeProcess = Start-Process -FilePath $node.Source -ArgumentList @('"' + $serverPath + '"') -WorkingDirectory $PSScriptRoot -WindowStyle Hidden -PassThru
    $ready = $false
    for ($attempt = 0; $attempt -lt 20; $attempt++) {
        if ($bridgeProcess.HasExited) { throw 'The bridge could not start. Check whether its port is already in use.' }
        try {
            $health = Invoke-RestMethod "$baseUrl/health" -TimeoutSec 1
            if ($health.service -eq 'league-block-bridge') { $ready = $true; break }
        } catch {}
        Start-Sleep -Milliseconds 250
    }
    if (-not $ready) { throw 'The bridge did not become ready. Try launching node server/server.mjs to see the error.' }
    [System.Windows.Forms.Application]::EnableVisualStyles()
    $tray = New-Object System.Windows.Forms.NotifyIcon
    $tray.Icon = [System.Drawing.SystemIcons]::Application
    $tray.Text = 'League Widget Bridge'
    $menu = New-Object System.Windows.Forms.ContextMenuStrip
    $refresh = $menu.Items.Add('Refresh data')
    $preview = $menu.Items.Add('Open preview')
    [void]$menu.Items.Add((New-Object System.Windows.Forms.ToolStripSeparator))
    $quit = $menu.Items.Add('Quit')
    $refresh.add_Click({
        try {
            Invoke-RestMethod "$baseUrl/api/refresh" -Method Post -TimeoutSec 3 | Out-Null
            $tray.ShowBalloonTip(3000, 'League Widget Bridge', 'Refresh requested for connected widgets. Riot rate limits still apply.', [System.Windows.Forms.ToolTipIcon]::Info)
        } catch {
            $tray.ShowBalloonTip(3000, 'League Widget Bridge', 'Could not request a refresh. Restart the bridge.', [System.Windows.Forms.ToolTipIcon]::Error)
        }
    })
    $preview.add_Click({ [System.Diagnostics.Process]::Start($baseUrl) | Out-Null })
    $tray.add_DoubleClick({ [System.Diagnostics.Process]::Start($baseUrl) | Out-Null })
    $quit.add_Click({ [System.Windows.Forms.Application]::ExitThread() })
    $tray.ContextMenuStrip = $menu
    $tray.Visible = $true
    $tray.ShowBalloonTip(3000, 'League Widget Bridge', 'Bridge running. Right-click this icon for controls.', [System.Windows.Forms.ToolTipIcon]::Info)
    $timer = New-Object System.Windows.Forms.Timer
    $timer.Interval = 2000
    $timer.add_Tick({
        if ($bridgeProcess.HasExited) {
            $timer.Stop()
            [System.Windows.Forms.MessageBox]::Show('The bridge stopped. Open the launcher again to restart it.', 'League Widget Bridge') | Out-Null
            [System.Windows.Forms.Application]::ExitThread()
        }
    })
    $timer.Start()
    [System.Windows.Forms.Application]::Run()
} catch {
    [System.Windows.Forms.MessageBox]::Show($_.Exception.Message, 'League Widget Bridge') | Out-Null
} finally {
    if ($timer) { $timer.Stop(); $timer.Dispose() }
    if ($tray) { $tray.Visible = $false; $tray.ContextMenuStrip.Dispose(); $tray.Dispose() }
    if ($bridgeProcess -and -not $bridgeProcess.HasExited) { $bridgeProcess.Kill(); $bridgeProcess.WaitForExit() }
    $mutex.ReleaseMutex()
    $mutex.Dispose()
}
