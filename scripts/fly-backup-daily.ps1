# Fly.io のデータベースの写しを毎日持ってくるときに、タスクスケジューラから動かす（docs/deploy.md の「バックアップ」）
param([Parameter(Mandatory = $true)][string]$App)

$ErrorActionPreference = 'Continue'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Set-Location (Resolve-Path (Join-Path $PSScriptRoot '..')).Path

$folder = Join-Path 'data' (Join-Path 'fly-backups' $App)
New-Item -ItemType Directory -Force -Path $folder | Out-Null
$log = Join-Path $folder 'last-run.log'

# PC がスリープから戻った直後は、まだネットにつながっていないことがある
foreach ($attempt in 1..3) {
    & npm.cmd run --silent fly-backup -- $App 2>&1 | ForEach-Object { "$_" } | Set-Content -Path $log -Encoding UTF8
    if ($LASTEXITCODE -eq 0) { exit 0 }
    if ($attempt -lt 3) { Start-Sleep -Seconds 300 }
}

# 窓を出さずに動くので、知らせないと、取れていないことにずっと気づけない
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
$icon = New-Object System.Windows.Forms.NotifyIcon
$icon.Icon = [System.Drawing.SystemIcons]::Warning
$icon.Visible = $true
$icon.ShowBalloonTip(10000, 'ソーダのバックアップを取れませんでした', "理由は $log にあります", 'Warning')
Start-Sleep -Seconds 10
$icon.Dispose()
exit 1
