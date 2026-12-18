# =============================================================================
# CertFlow substation installer for Windows (Go binary, Windows service)
#
#   Run in an elevated PowerShell:
#   & ([scriptblock]::Create((irm <api>/ingress/gateway/install.ps1))) `
#       -Hub https://hub.example.com:8443 -Token clm_enroll_... `
#       [-CaUrl <api>/ingress/gateway/hub-ca.pem -HubCaSha256 <hex>] `
#       [-DownloadBase https://releases.example.com/substation/2.0.0 | -Binary .\clm-substation.exe] `
#       [-AllowedPaths 'C:\ProgramData\CertFlow\certs,C:\inetpub']
#
# The substation only makes outbound HTTPS (mTLS) calls to the hub; it opens no
# listening ports. Its keys are kept in %ProgramData%\CertFlow\Substation\state,
# readable only by SYSTEM and Administrators, sealed with a DPAPI machine key.
# =============================================================================
param(
  [Parameter(Mandatory = $true)][string]$Hub,
  [Parameter(Mandatory = $true)][string]$Token,
  [string]$CaUrl = '',
  [string]$HubCaSha256 = '',
  [string]$DownloadBase = '',
  [string]$Binary = '',
  [string]$AllowedPaths = ''
)
$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

# throw, not exit: the script usually runs inside the user's own PowerShell session.
function Die($m) { throw "[ERROR] $m" }
function Info($m) { Write-Host "[certflow] $m" }

$principal = New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())
if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) { Die 'run this in an elevated (Administrator) PowerShell' }
if (-not $Hub.StartsWith('https://')) { Die '-Hub https://... is required' }
if (-not $Token.StartsWith('clm_enroll_')) { Die '-Token clm_enroll_... is required' }

$ServiceName = 'CertFlowSubstation'
$BinDir = Join-Path $env:ProgramFiles 'CertFlow\Substation'
$Exe = Join-Path $BinDir 'clm-substation.exe'
$Base = Join-Path $env:ProgramData 'CertFlow\Substation'
$StateDir = Join-Path $Base 'state'
$ConfFile = Join-Path $Base 'config.json'
$Tmp = Join-Path ([IO.Path]::GetTempPath()) ('certflow-' + [guid]::NewGuid())
New-Item -ItemType Directory -Force -Path $Tmp | Out-Null

try {
  # 1. binary (checksum verified)
  $arch = if ($env:PROCESSOR_ARCHITECTURE -eq 'ARM64') { 'arm64' } else { 'amd64' }
  $newExe = Join-Path $Tmp 'clm-substation.exe'
  if ($Binary) {
    Copy-Item $Binary $newExe
  } elseif ($DownloadBase) {
    if (-not $DownloadBase.StartsWith('https://')) { Die '-DownloadBase must be https' }
    $name = "clm-substation-windows-$arch.exe"
    Info "downloading $name"
    Invoke-WebRequest -UseBasicParsing "$DownloadBase/$name" -OutFile $newExe
    $want = ((Invoke-WebRequest -UseBasicParsing "$DownloadBase/$name.sha256").Content -split '\s+')[0].ToLower()
    $got = (Get-FileHash -Algorithm SHA256 $newExe).Hash.ToLower()
    if (-not $want -or $want -ne $got) { Die 'binary checksum mismatch' }
  } else {
    Die 'give -DownloadBase <https url> or -Binary <file>'
  }
  & $newExe version | Out-Null
  if ($LASTEXITCODE -ne 0) { Die 'binary does not run on this host' }

  # 2. hub CA (pinned by sha256 when given)
  $caFile = ''
  if ($CaUrl) {
    $caTmp = Join-Path $Tmp 'hub-ca.pem'
    Invoke-WebRequest -UseBasicParsing $CaUrl -OutFile $caTmp
    if ($HubCaSha256) {
      if ((Get-FileHash -Algorithm SHA256 $caTmp).Hash.ToLower() -ne $HubCaSha256.ToLower()) { Die 'hub CA does not match the pinned sha256' }
    } else {
      Write-Host '[WARN] hub CA not pinned (no -HubCaSha256)' -ForegroundColor Yellow
    }
    $caFile = Join-Path $Base 'hub-ca.pem'
  }

  # 3. install
  $svc = Get-Service -Name $ServiceName -ErrorAction SilentlyContinue
  if ($svc -and $svc.Status -ne 'Stopped') { Stop-Service $ServiceName -Force; $svc.WaitForStatus('Stopped', [TimeSpan]::FromSeconds(60)) }
  New-Item -ItemType Directory -Force -Path $BinDir, $Base, $StateDir, (Join-Path $Base 'logs') | Out-Null
  Copy-Item $newExe $Exe -Force
  if ($caFile) { Copy-Item (Join-Path $Tmp 'hub-ca.pem') $caFile -Force }
  # Only SYSTEM and Administrators may read the substation's files (SIDs: any language).
  & icacls.exe $Base /inheritance:r /grant:r '*S-1-5-18:(OI)(CI)F' '*S-1-5-32-544:(OI)(CI)F' | Out-Null

  if (-not (Test-Path $ConfFile)) {
    $conf = [ordered]@{ hubUrl = $Hub; stateDir = $StateDir }
    if ($caFile) { $conf.hubCaFile = $caFile }
    if ($AllowedPaths) { $conf.allowedPaths = @($AllowedPaths -split ',' | ForEach-Object { $_.Trim() } | Where-Object { $_ }) }
    # UTF-8 without BOM (Windows PowerShell's Set-Content would add one).
    [IO.File]::WriteAllText($ConfFile, ($conf | ConvertTo-Json))
  }

  if (-not $svc) {
    New-Service -Name $ServiceName -BinaryPathName ('"' + $Exe + '"') -DisplayName 'CertFlow substation' `
      -Description 'CertFlow certificate lifecycle agent (outbound only).' -StartupType Automatic | Out-Null
  }
  # Restart on failure and after self-upgrade (the service exits with an error code then).
  & sc.exe failure $ServiceName reset= 86400 actions= restart/10000/restart/10000/restart/60000 | Out-Null
  & sc.exe failureflag $ServiceName 1 | Out-Null

  # One-time enrollment token: service environment, removed once enrolled.
  $svcKey = "HKLM:\SYSTEM\CurrentControlSet\Services\$ServiceName"
  New-ItemProperty -Path $svcKey -Name Environment -PropertyType MultiString -Force `
    -Value @("CLM_CONFIG_FILE=$ConfFile", "CLM_ENROLL_TOKEN=$Token") | Out-Null
  Start-Service $ServiceName

  # 4. wait for enrollment, then drop the token
  Info 'waiting for enrollment...'
  for ($i = 0; $i -lt 60; $i++) {
    $crt = Join-Path $StateDir 'identity\client.crt'
    if ((Test-Path $crt) -and (Get-Item $crt).Length -gt 0) {
      New-ItemProperty -Path $svcKey -Name Environment -PropertyType MultiString -Force -Value @("CLM_CONFIG_FILE=$ConfFile") | Out-Null
      Info "enrolled. Status: Get-Service $ServiceName   Logs: $Base\logs\substation.log"
      return
    }
    Start-Sleep -Seconds 2
  }
  Die "not enrolled after 120s; check $Base\logs\substation.log"
} finally {
  Remove-Item -Recurse -Force $Tmp -ErrorAction SilentlyContinue
}
