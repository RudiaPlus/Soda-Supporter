$ErrorActionPreference = 'Stop'

$repositoryRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
Set-Location $repositoryRoot

$tailscale = Get-Command tailscale.exe -ErrorAction SilentlyContinue
if ($tailscale) {
    $connected = $false
    for ($attempt = 0; $attempt -lt 60; $attempt++) {
        & $tailscale.Source status *> $null
        if ($LASTEXITCODE -eq 0) {
            $connected = $true
            break
        }
        Start-Sleep -Seconds 5
    }

    if ($connected) {
        & $tailscale.Source serve --bg 3000
        if ($LASTEXITCODE -ne 0) {
            Write-Warning 'Tailscale での公開に失敗しました。Bot はこのまま起動します。'
        }
    } else {
        Write-Warning 'Tailscale に接続できないため、スマホへの公開をとばします。'
    }
} else {
    Write-Warning 'Tailscale が見つからないため、スマホへの公開をとばします。'
}

$npm = Get-Command npm.cmd -ErrorAction SilentlyContinue
if (-not $npm) {
    throw 'npm.cmd が見つかりません。Node.js をインストールし、PATH を確認してください。'
}

& $npm.Source run web:build
if ($LASTEXITCODE -ne 0) {
    throw "Web のビルドに失敗しました (exit code: $LASTEXITCODE)。"
}

& $npm.Source run dev
if ($LASTEXITCODE -ne 0) {
    throw "Bot/Web の起動に失敗しました (exit code: $LASTEXITCODE)。"
}
