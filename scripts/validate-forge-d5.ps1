#requires -Version 5.1
[CmdletBinding(DefaultParameterSetName='Software')]
param(
    [Parameter(Mandatory=$true)][ValidatePattern('^[0-9a-fA-F]{40}$')][string]$ExpectedCommit,
    [Parameter(Mandatory=$true,ParameterSetName='Package')][string]$PackagePath,
    [Parameter(Mandatory=$true,ParameterSetName='Package')][ValidatePattern('^[0-9a-fA-F]{64}$')][string]$ProviderSha256,
    [Parameter(Mandatory=$true,ParameterSetName='Package')][ValidatePattern('^15\.[0-9]+$')][string]$ExpectedRelease,
    [Parameter(Mandatory=$true,ParameterSetName='Package')][ValidatePattern('^(|[A-Za-z0-9_-]+)$')][AllowEmptyString()][string]$PackageRoot,
    [Parameter(Mandatory=$true,ParameterSetName='NativeGuard')][switch]$NativeGuardOnly,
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

$identity = [Security.Principal.WindowsIdentity]::GetCurrent()
$principal = New-Object Security.Principal.WindowsPrincipal($identity)
$elevated = $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if ($ObserveHost -and (-not $elevated -or $PSCmdlet.ParameterSetName -ne 'Software')) {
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
$reportPath = Join-Path $evidence 'review.json'
$report = [ordered]@{
    reviewedCommit=$ExpectedCommit; mode=$PSCmdlet.ParameterSetName; result='not-approved'; stage='worktree'
    failure=$null; software=$null; archiveChecks=$null; package=$null; hostObservation=$null
    physicalOperationAuthorized=$false; certified=$false
}
$locationPushed = $false
try {
    Push-Location -LiteralPath (Split-Path -Parent $PSScriptRoot)
    $locationPushed = $true
    $head = Invoke-Checked git @('rev-parse','HEAD')
    if ($head -ine $ExpectedCommit) { throw 'Unexpected Git commit.' }
    if (@(Invoke-Checked git @('status','--porcelain')).Count -ne 0) { throw 'Working tree must be clean.' }
    if ($PSCmdlet.ParameterSetName -eq 'Package') {
        $report.stage = 'package-staging-blocked'
        throw 'Package staging is blocked pending native diagnosis and verification of the staging security boundary. Run NativeGuardOnly.'
    }
    if (-not $ObserveHost -and -not $NativeGuardOnly) {
        $report.software = [ordered]@{ lintPassed=$false; testsPassed=$null }
        $report.stage = 'eslint'
        Invoke-Checked npm.cmd @('run','lint')
        $report.software.lintPassed = $true
        $report.stage = 'jest'
        Invoke-Checked npm.cmd @('test','--','--runTestsByPath','tests/studio-composite-pg-d5-persistence.test.js','tests/forge-pg-d5-imports.test.js','--json',"--outputFile=$resultsPath")
        $result = Get-Content -LiteralPath $resultsPath -Raw | ConvertFrom-Json
        if (-not $result.success -or $result.numPassedTestSuites -ne 2 -or $result.numPassedTests -lt 11 -or
            $result.numPassedTests -ne $result.numTotalTests) { throw 'Incomplete D5 test evidence.' }
        $report.software.testsPassed = $result.numPassedTests
    }
    if (-not $ObserveHost) {
        $report.stage = 'archive-and-native-guard'
        $report.archiveChecks = [ordered]@{}
        $null = & (Join-Path $PSScriptRoot 'test-forge-d5-archive.ps1') -EvidenceDirectory $evidence -Result $report.archiveChecks
        if (-not $report.archiveChecks.nativePathGuardPassed) { throw 'Native path guard validation is required.' }
    }
    if ($ObserveHost) {
        $report.stage = 'host-observation'
        $report.hostObservation = [ordered]@{
            physical = (& (Join-Path $PSScriptRoot 'forge-pg-d5-physical-inventory.ps1') | ConvertFrom-Json)
            administrative = (& (Join-Path $PSScriptRoot 'forge-pg-d5-administrative-observation.ps1') | ConvertFrom-Json)
        }
    }
    $report.stage = 'final-worktree'
    if (@(Invoke-Checked git @('status','--porcelain')).Count -ne 0) { throw 'Working tree changed.' }
    $report.stage = 'complete'
    $report.result = 'passed'
} catch {
    $exception = $_.Exception
    $nativeCode = $null
    for ($inner = $exception; $null -ne $inner; $inner = $inner.InnerException) {
        if ($inner -is [ComponentModel.Win32Exception]) { $nativeCode = $inner.NativeErrorCode; break }
    }
    $report.failure = [ordered]@{ message=$exception.Message; win32=$nativeCode }
    throw
} finally {
    if ($locationPushed) { Pop-Location }
    $report.completedAtUtc = [DateTime]::UtcNow.ToString('o')
    Write-Host "D5 evidence directory: $evidence"
    try {
        $report | ConvertTo-Json -Depth 18 | Set-Content -LiteralPath $reportPath -Encoding UTF8
        Get-FileHash -LiteralPath $reportPath -Algorithm SHA256
        if (Test-Path -LiteralPath $resultsPath -PathType Leaf) {
            Get-FileHash -LiteralPath $resultsPath -Algorithm SHA256
        }
    } catch {
        if ($report.result -eq 'passed') { throw }
        Write-Warning "Could not persist or hash all D5 evidence: $($_.Exception.Message)"
    }
}
