#requires -Version 5.1
[CmdletBinding(DefaultParameterSetName='Software')]
param(
    [Parameter(Mandatory=$true)][ValidatePattern('^[0-9a-fA-F]{40}$')][string]$ExpectedCommit,
    [Parameter(Mandatory=$true,ParameterSetName='Package')][string]$PackagePath,
    [Parameter(Mandatory=$true,ParameterSetName='Package')][ValidatePattern('^[0-9a-fA-F]{64}$')][string]$ProviderSha256,
    [Parameter(Mandatory=$true,ParameterSetName='Package')][ValidatePattern('^15\.[0-9]+$')][string]$ExpectedRelease,
    [Parameter(Mandatory=$true,ParameterSetName='Package')][ValidatePattern('^(|[A-Za-z0-9_-]+)$')][AllowEmptyString()][string]$PackageRoot,
    [switch]$ObserveHost
)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
if ($PSVersionTable.PSEdition -ne 'Desktop' -or -not [Environment]::Is64BitProcess) {
    throw 'Windows PowerShell 5.1 x64 required.'
}

function Invoke-Checked {
    param([string]$Command, [string[]]$Arguments)
    & $Command @Arguments
    if ($LASTEXITCODE -ne 0) { throw "$Command failed: $LASTEXITCODE" }
}

function Assert-LocalPath {
    param([string]$Path)
    if ($Path -notmatch '^[A-Za-z]:\\[^:]*$' -or [IO.Path]::GetFullPath($Path) -cne $Path) {
        throw 'Expected a canonical local path.'
    }
    $drive = New-Object IO.DriveInfo([IO.Path]::GetPathRoot($Path))
    if ($drive.DriveType -ne 'Fixed' -or $drive.DriveFormat -ne 'NTFS') {
        throw 'Expected fixed NTFS storage.'
    }
    $current = $Path
    while ($current) {
        $item = Get-Item -LiteralPath $current -Force
        if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Reparse point refused.' }
        $current = Split-Path -Parent $current
    }
}

function Expand-VerifiedZip {
    param([string]$Path, [string]$Destination, [string]$ExpectedHash)
    Assert-LocalPath $Path
    Add-Type -AssemblyName System.IO.Compression
    $archiveStream = [IO.File]::Open($Path, 'Open', 'Read', 'Read')
    try {
        if ($archiveStream.Length -gt 1GB) { throw 'Package exceeds the review size limit.' }
        $actual = (Get-FileHash -InputStream $archiveStream -Algorithm SHA256).Hash
        if ($actual -ine $ExpectedHash) { throw 'Provider SHA-256 mismatch.' }
        $archiveStream.Position = 0
        $archive = New-Object IO.Compression.ZipArchive($archiveStream, [IO.Compression.ZipArchiveMode]::Read, $true)
        try {
            if ($archive.Entries.Count -lt 1 -or $archive.Entries.Count -gt 20000) { throw 'Unsafe entry count.' }
            $entries = New-Object 'System.Collections.Generic.HashSet[string]' ([StringComparer]::OrdinalIgnoreCase)
            $paths = New-Object 'System.Collections.Generic.Dictionary[string,string]' ([StringComparer]::OrdinalIgnoreCase)
            $prefix = $Destination + [IO.Path]::DirectorySeparatorChar
            $total = 0L
            $buffer = New-Object byte[] 65536
            foreach ($entry in $archive.Entries) {
                $name = $entry.FullName.Replace('\','/')
                $directory = $name.EndsWith('/')
                $relative = $name.TrimEnd('/')
                if (-not $entries.Add($relative)) { throw 'Duplicate ZIP entry.' }
                $parts = $relative.Split('/')
                $target = $Destination
                foreach ($part in $parts) {
                    if ($part -notmatch '^[a-zA-Z0-9_.+ -]+$' -or $part.EndsWith('.') -or $part.EndsWith(' ') -or
                        $part -match '^(CON|PRN|AUX|NUL|COM[0-9]|LPT[0-9]) *(\.|$)') {
                        throw 'Unsafe ZIP path segment.'
                    }
                    $target = Join-Path $target $part
                    if ($paths.ContainsKey($target) -and $paths[$target] -cne $target) { throw 'ZIP path case collision.' }
                    $paths[$target] = $target
                }
                $target = [IO.Path]::GetFullPath($target)
                if (-not $target.StartsWith($prefix, [StringComparison]::Ordinal) -or $target.Length -gt 240) {
                    throw 'ZIP destination outside review bounds.'
                }
                $total += $entry.Length
                if ($entry.Length -gt 512MB -or $total -gt 2GB) { throw 'ZIP exceeds extraction limits.' }
                if ($directory) {
                    if ($entry.Length -ne 0) { throw 'Invalid ZIP directory.' }
                    [void][IO.Directory]::CreateDirectory($target)
                    continue
                }
                [void][IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($target))
                $source = $entry.Open()
                try {
                    $output = [IO.File]::Open($target, 'CreateNew', 'Write', 'None')
                    try {
                        $written = 0L
                        while (($count = $source.Read($buffer, 0, $buffer.Length)) -gt 0) {
                            $written += $count
                            if ($written -gt $entry.Length) { throw 'ZIP entry exceeds declared length.' }
                            $output.Write($buffer, 0, $count)
                        }
                        if ($written -ne $entry.Length) { throw 'Truncated ZIP entry.' }
                    } finally { $output.Dispose() }
                } finally { $source.Dispose() }
            }
        } finally { $archive.Dispose() }
        $actual.ToLowerInvariant()
    } finally { $archiveStream.Dispose() }
}

$identity = [Security.Principal.WindowsIdentity]::GetCurrent()
$principal = New-Object Security.Principal.WindowsPrincipal($identity)
$elevated = $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if ($ObserveHost -and (-not $elevated -or $PSCmdlet.ParameterSetName -eq 'Package')) {
    throw 'Host observation requires a separate elevated session without package parameters.'
}
if ($elevated -and -not $ObserveHost) {
    throw 'Software and package validation require a non-elevated session.'
}

$temp = [IO.Path]::GetFullPath([IO.Path]::GetTempPath()).TrimEnd('\')
Assert-LocalPath $temp
$evidence = Join-Path $temp ('forge-d5-' + [Guid]::NewGuid().ToString('N'))
$acl = New-Object Security.AccessControl.DirectorySecurity
$acl.SetAccessRuleProtection($true, $false)
$rule = New-Object Security.AccessControl.FileSystemAccessRule($identity.User, 'FullControl', 'ContainerInherit,ObjectInherit', 'None', 'Allow')
$acl.AddAccessRule($rule)
[void][IO.Directory]::CreateDirectory($evidence, $acl)
$resultsPath = Join-Path $evidence 'jest.json'
$report = [ordered]@{ reviewedCommit=$ExpectedCommit; software=$null; package=$null; hostObservation=$null; physicalOperationAuthorized=$false; certified=$false }
Push-Location -LiteralPath (Split-Path -Parent $PSScriptRoot)
try {
    $head = Invoke-Checked git @('rev-parse','HEAD')
    if ($head -ine $ExpectedCommit) { throw 'Unexpected Git commit.' }
    if (@(Invoke-Checked git @('status','--porcelain')).Count -ne 0) { throw 'Working tree must be clean.' }
    if (-not $ObserveHost) {
        Invoke-Checked npm.cmd @('run','lint')
        Invoke-Checked npm.cmd @('test','--','--runTestsByPath','tests/studio-composite-pg-d5-persistence.test.js','--json',"--outputFile=$resultsPath")
        $result = Get-Content -LiteralPath $resultsPath -Raw | ConvertFrom-Json
        if (-not $result.success -or $result.numPassedTestSuites -ne 1 -or $result.numPassedTests -lt 6 -or
            $result.numPassedTests -ne $result.numTotalTests) { throw 'Incomplete D5 test evidence.' }
        $report.software = [ordered]@{ lintPassed=$true; testsPassed=$result.numPassedTests }
    }
    if ($PSCmdlet.ParameterSetName -eq 'Package') {
        $stage = Join-Path $evidence 'zip'
        [void][IO.Directory]::CreateDirectory($stage)
        $hash = Expand-VerifiedZip $PackagePath $stage $ProviderSha256
        $bin = if ($PackageRoot) { Join-Path (Join-Path $stage $PackageRoot) 'bin' } else { Join-Path $stage 'bin' }
        $inventory = & (Join-Path $PSScriptRoot 'forge-pg-d2-library-inventory.ps1') -BinDirectory $bin | ConvertFrom-Json
        $version = (Get-Item -LiteralPath (Join-Path $bin 'postgres.exe')).VersionInfo
        if (('{0}.{1}' -f $version.ProductMajorPart,$version.ProductMinorPart) -ne $ExpectedRelease) {
            throw 'Embedded postgres.exe product version did not match the independently selected release.'
        }
        $report.package = [ordered]@{
            sha256=$hash; matchedSuppliedChecksum=$true; embeddedRelease=$ExpectedRelease; inventory=$inventory
            independentProviderProvenanceVerified=$false; dependencyClosureVerified=$false
        }
        # Files were created as ordinary files and directories by this script in private staging.
        Remove-Item -LiteralPath $stage -Recurse -Force
    }
    if ($ObserveHost) {
        $report.hostObservation = [ordered]@{
            physical = (& (Join-Path $PSScriptRoot 'forge-pg-d5-physical-inventory.ps1') | ConvertFrom-Json)
            administrative = (& (Join-Path $PSScriptRoot 'forge-pg-d5-administrative-observation.ps1') | ConvertFrom-Json)
        }
    }
    if (@(Invoke-Checked git @('status','--porcelain')).Count -ne 0) { throw 'Working tree changed.' }
    $report.completedAtUtc = [DateTime]::UtcNow.ToString('o')
    $report | ConvertTo-Json -Depth 18 | Set-Content -LiteralPath (Join-Path $evidence 'review.json') -Encoding UTF8
    if (-not $ObserveHost) { Get-FileHash -LiteralPath $resultsPath -Algorithm SHA256 }
    Get-FileHash -LiteralPath (Join-Path $evidence 'review.json') -Algorithm SHA256
} finally {
    Pop-Location
    Write-Host "D5 evidence directory: $evidence"
}
