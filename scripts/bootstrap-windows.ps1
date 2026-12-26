[CmdletBinding()]
param([switch]$NoLaunch, [switch]$StudyOnly, [switch]$EnableCapture, [switch]$Repair)

# Windows PowerShell 5.1. All runtime and package-cache changes are local to the
# extracted project; PATH and other environment changes affect only this process.
$ErrorActionPreference = 'Stop'
$NodeName = 'node-v24.24.0-win-x64'
$ArchiveSha = '97cde0e6f2bfc44422cdb37ea507ca06f257b8bd70852ee532d44684e46561fc'
$ExeSha = '48d1892809ac34d21aed7b21b3fbf6d6a4273b34a6637215e02f2d8fcefcb38e'
$SourceUrl = "https://nodejs.org/dist/v24.24.0/$NodeName.zip"

function Assert-PlainPath([string]$Path) {
    if (Test-Path -LiteralPath $Path) {
        if ((Get-Item -LiteralPath $Path -Force).Attributes -band [IO.FileAttributes]::ReparsePoint) {
            throw "Not using a redirected file or folder: $Path"
        }
    }
}
function Get-Sha256([string]$Path) {
    $stream = [IO.File]::OpenRead($Path)
    $sha = [Security.Cryptography.SHA256]::Create()
    try { return ([BitConverter]::ToString($sha.ComputeHash($stream))).Replace('-','').ToLowerInvariant() }
    finally { $sha.Dispose(); $stream.Dispose() }
}
function Test-Hash([string]$Path,[string]$Expected) {
    if (-not (Test-Path -LiteralPath $Path -PathType Leaf)) { return $false }
    return ((Get-Sha256 $Path) -ieq $Expected)
}
function Test-PrivateRuntime([string]$Dir) {
    Assert-PlainPath $Dir
    $exe = Join-Path $Dir 'node.exe'
    $cli = Join-Path $Dir 'node_modules\npm\bin\npm-cli.js'
    $mark = Join-Path $Dir '.chesslens-verified'
    if (-not ((Test-Path -LiteralPath $cli -PathType Leaf) -and (Test-Path -LiteralPath $mark -PathType Leaf))) { return $false }
    if (([IO.File]::ReadAllText($mark) -ne $ArchiveSha) -or -not (Test-Hash $exe $ExeSha)) { return $false }
    & $exe $cli --version 1>$null
    return ($LASTEXITCODE -eq 0)
}
function Get-PrivateRuntime([string]$Cache) {
    Assert-PlainPath $Cache
    $dest = Join-Path $Cache $NodeName
    if (Test-PrivateRuntime $dest) { return $dest }
    $stage = Join-Path $Cache ('stage-' + [guid]::NewGuid().ToString('N'))
    [IO.Directory]::CreateDirectory($stage) | Out-Null
    try {
        $zip = Join-Path $stage 'runtime.zip'
        Write-Host "Downloading the private Node.js runtime from nodejs.org (first setup or repair)..."
        [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
        $ProgressPreference = 'SilentlyContinue'
        Invoke-WebRequest -UseBasicParsing -TimeoutSec 120 -Uri $SourceUrl -OutFile $zip
        if (-not (Test-Hash $zip $ArchiveSha)) { throw 'Official Node.js archive checksum did not match; nothing was installed.' }
        Add-Type -AssemblyName System.IO.Compression.FileSystem
        [IO.Compression.ZipFile]::ExtractToDirectory($zip, $stage)
        $fresh = Join-Path $stage $NodeName
        if (-not (Test-Hash (Join-Path $fresh 'node.exe') $ExeSha)) { throw 'Extracted Node.js executable failed its checksum.' }
        [IO.File]::WriteAllText((Join-Path $fresh '.chesslens-verified'), $ArchiveSha)
        if (-not (Test-Path -LiteralPath (Join-Path $fresh 'node_modules\npm\bin\npm-cli.js') -PathType Leaf)) { throw 'The verified runtime archive did not include npm.' }
        if (Test-Path -LiteralPath $dest) {
            Assert-PlainPath $dest
            $retained = Join-Path $Cache ('previous-' + [guid]::NewGuid().ToString('N'))
            [IO.Directory]::Move($dest, $retained)
            Write-Host "An incomplete prior runtime was preserved in $retained"
        }
        [IO.Directory]::Move($fresh, $dest)
        if (-not (Test-PrivateRuntime $dest)) { throw 'The private runtime could not start npm. Rerun setup to repair it.' }
        return $dest
    } finally {
        $prefix = [IO.Path]::GetFullPath($Cache).TrimEnd('\') + '\stage-'
        if (([IO.Path]::GetFullPath($stage)).StartsWith($prefix, [StringComparison]::OrdinalIgnoreCase) -and
            ((Split-Path -Leaf $stage) -match '^stage-[0-9a-f]{32}$') -and (Test-Path -LiteralPath $stage)) {
            Assert-PlainPath $stage
            Remove-Item -LiteralPath $stage -Recurse -Force
        }
    }
}
function Invoke-Bootstrap {
    if ($StudyOnly -and $EnableCapture) { throw 'Choose either study-only or -EnableCapture, not both.' }
    $arch = if ($env:PROCESSOR_ARCHITEW6432) { $env:PROCESSOR_ARCHITEW6432 } else { $env:PROCESSOR_ARCHITECTURE }
    if ($env:OS -ne 'Windows_NT' -or $arch -ne 'AMD64') { throw 'ChessLens currently requires x64 Windows.' }
    $root = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
    $lockfile = Join-Path $root 'package-lock.json'
    if (-not (Test-Path -LiteralPath $lockfile -PathType Leaf)) { throw 'Extract the whole ChessLens ZIP into a writable folder, then double-click Start ChessLens.cmd.' }
    $cache = Join-Path $root '.chesslens-runtime'
    Assert-PlainPath $cache
    [IO.Directory]::CreateDirectory($cache) | Out-Null
    $lockpath = Join-Path $cache 'setup.lock'
    Assert-PlainPath $lockpath
    try { $mutex = [IO.File]::Open($lockpath,[IO.FileMode]::OpenOrCreate,[IO.FileAccess]::Write,[IO.FileShare]::None) }
    catch { throw 'Another setup is running, or this folder is not writable. Wait or extract your ZIP into a writable folder.' }
    Push-Location -LiteralPath $root
    try {
        $env:npm_config_update_notifier = 'false'
        $env:npm_config_cache = Join-Path $cache 'npm-cache'
        $runtime = Get-PrivateRuntime $cache
        $node = Join-Path $runtime 'node.exe'
        $npm = Join-Path $runtime 'node_modules\npm\bin\npm-cli.js'
        $env:Path = $runtime + ';' + $env:Path
        $env:npm_config_cache = Join-Path $cache 'npm-cache'
        $env:ELECTRON_CACHE = Join-Path $cache 'electron-cache'
        $receipt = Join-Path $cache 'lock-sha256.txt'
        Assert-PlainPath $receipt
        $hash = Get-Sha256 $lockfile
        $changed = (Test-Path -LiteralPath $receipt) -and ([IO.File]::ReadAllText($receipt) -ne $hash)
        $check = "try{const p=require('./package.json');for(const [k,v] of Object.entries({...p.dependencies,...p.devDependencies})){if(require('./node_modules/'+k+'/package.json').version!==v)process.exit(1)}}catch{process.exit(1)}"
        & $node -e $check 2>$null
        if (($LASTEXITCODE -ne 0) -or $changed -or $Repair) {
            Write-Host 'Installing dependencies from the ChessLens lockfile...'
            & $node $npm ci --include=dev --no-audit --no-fund
            if ($LASTEXITCODE -ne 0) { throw 'Dependency installation failed. Check your internet connection and rerun the launcher.' }
        }
        $first = -not (Test-Path -LiteralPath $receipt)
        if ($EnableCapture) { & $node 'scripts/doctor.js' '--require-capture' >$null } else { & $node 'scripts/doctor.js' >$null }
        if (($LASTEXITCODE -ne 0) -or $first -or $changed -or $Repair) {
            if ($EnableCapture) { & $node 'scripts/setup.js' } else { & $node 'scripts/setup.js' '--study-only' }
            if ($LASTEXITCODE -ne 0) { throw 'Setup did not finish. Close ChessLens, check the message above, then retry with -Repair.' }
        }
        & $node 'scripts/doctor.js'
        if ($LASTEXITCODE -ne 0) { throw 'ChessLens is not ready. Retry with -Repair.' }
        [IO.File]::WriteAllText($receipt,$hash)
        if (-not $NoLaunch) {
            Start-Process -FilePath (Join-Path $root 'node_modules\electron\dist\electron.exe') -ArgumentList ('"' + $root + '"') -WorkingDirectory $root
        }
    } finally { Pop-Location; $mutex.Dispose() }
}
if ($MyInvocation.InvocationName -ne '.') {
    try { Invoke-Bootstrap; exit 0 }
    catch { [Console]::Error.WriteLine('ChessLens setup: ' + $_.Exception.Message); exit 1 }
}
