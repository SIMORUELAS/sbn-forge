#requires -Version 5.1
[CmdletBinding()]
param(
    [Parameter(Mandatory=$true)][string]$BinDirectory,
    [Parameter(Mandatory=$true)][ValidatePattern('^S-1-5-21-\d+-\d+-\d+-\d+$')][string]$CustodianSid,
    [Parameter(Mandatory=$true)][ValidatePattern('^S-1-5-21-\d+-\d+-\d+-\d+$')][string]$RunnerSid
)
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
if ($PSVersionTable.PSEdition -ne 'Desktop' -or -not [Environment]::Is64BitProcess) {
    throw 'Windows PowerShell 5.1 x64 required.'
}
$identity = [Security.Principal.WindowsIdentity]::GetCurrent()
$principal = New-Object Security.Principal.WindowsPrincipal($identity)
$reviewerSid = $identity.User.Value
if ($reviewerSid -in @($CustodianSid, $RunnerSid) -or $CustodianSid -eq $RunnerSid -or
    $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    throw 'Use a separate non-elevated reviewer identity.'
}
if ($BinDirectory -notmatch '^[A-Za-z]:\\[^:]+$' -or [IO.Path]::GetFullPath($BinDirectory) -cne $BinDirectory) {
    throw 'Canonical bin directory required.'
}
$drive = New-Object IO.DriveInfo([IO.Path]::GetPathRoot($BinDirectory))
if ($drive.DriveType -ne 'Fixed' -or $drive.DriveFormat -ne 'NTFS') { throw 'Fixed NTFS required.' }
if ('ForgeD5PathGuard' -as [type]) { throw 'Start a fresh Windows PowerShell process.' }
Add-Type -Path (Join-Path $PSScriptRoot 'forge-pg-d5-path-guard.cs')

function Assert-SealedAcl {
    param([string]$Path)
    $acl = Get-Acl -LiteralPath $Path
    if (-not $acl.AreAccessRulesProtected -or
        $acl.GetOwner([Security.Principal.SecurityIdentifier]).Value -ne $CustodianSid) {
        throw "Expected protected custodian-owned ACL: $Path"
    }
    $rules = @($acl.GetAccessRules($true, $true, [Security.Principal.SecurityIdentifier]))
    $allow = @{
        $CustodianSid = 0x1f01ff
        $RunnerSid = 0x1200a9
        $reviewerSid = 0x1200a9
        'S-1-5-18' = 0x1f01ff
    }
    if ($rules.Count -ne $allow.Count) { throw "Unexpected ACE count: $Path" }
    foreach ($rule in $rules) {
        $sid = $rule.IdentityReference.Value
        if (-not $allow.ContainsKey($sid) -or [int]$rule.FileSystemRights -ne $allow[$sid] -or
            $rule.AccessControlType -ne 'Allow' -or $rule.IsInherited -or $rule.InheritanceFlags -ne 'None' -or
            $rule.PropagationFlags -ne 'None') {
            throw "Unexpected ACE: $Path"
        }
        $allow.Remove($sid)
    }
    $acl.Sddl
}

function Assert-SamePath {
    param($Observation)
    $current = [ForgeD5PathGuard]::ObservePath($Observation.RequestedPath)
    if (-not [ForgeD5PathGuard]::SameObject($Observation, $current) -or
        $Observation.FinalPathWin32 -ne 0 -or $current.FinalPathWin32 -ne 0 -or
        $Observation.FinalVolumePath -cne $current.FinalVolumePath) {
        throw "Path identity changed or unavailable: $($Observation.RequestedPath)"
    }
}

$guards = New-Object 'System.Collections.Generic.List[ForgeD5PathGuard]'
try {
    $bin = [ForgeD5PathGuard]::new($BinDirectory, $true)
    $guards.Add($bin)
    $chain = $bin.ObserveChain()
    $binAcl = Assert-SealedAcl $BinDirectory
    $inventory = & (Join-Path $PSScriptRoot 'forge-pg-d2-library-inventory.ps1') -BinDirectory $BinDirectory | ConvertFrom-Json
    $children = @(Get-ChildItem -LiteralPath $BinDirectory -Force)
    if ($children.Count -ne @($inventory.files).Count) { throw 'Uninventoried staging entries.' }
    $files = @(foreach ($file in $inventory.files) {
        $filename = Join-Path $BinDirectory $file.name
        $guard = [ForgeD5PathGuard]::new($filename, $false)
        $guards.Add($guard)
        $snapshot = $guard.ObserveChain()[-1]
        $acl = Assert-SealedAcl $filename
        $digest = (Get-FileHash -LiteralPath $filename -Algorithm SHA256).Hash.ToLowerInvariant()
        if ($digest -cne $file.sha256) { throw "Staged binary changed: $filename" }
        Assert-SamePath $snapshot
        [ordered]@{ name=$file.name; sha256=$digest; identity=$snapshot; acl=$acl }
    })
    foreach ($snapshot in $chain) { Assert-SamePath $snapshot }
    if ((Assert-SealedAcl $BinDirectory) -cne $binAcl) { throw 'Staging ACL changed.' }
    $analyzer = Join-Path $PSScriptRoot 'forge-pg-d5-imports.js'
    $dependencyJson = $inventory | ConvertTo-Json -Depth 8 -Compress | & node -e '
const fs = require("node:fs");
const { inventoryPeDependencies } = require(process.argv[1]);
const inventory = JSON.parse(fs.readFileSync(0, "utf8"));
process.stdout.write(JSON.stringify(inventoryPeDependencies(process.argv[2], inventory)));
' $analyzer $BinDirectory
    if ($LASTEXITCODE -ne 0) { throw 'Static PE dependency review failed.' }
    $dependencies = $dependencyJson | ConvertFrom-Json
    [ordered]@{
        kind='studio.composite.pg.d5.sealed-staging-observation'
        observedAt=[DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
        observedBySid=$reviewerSid; custodianSid=$CustodianSid; runnerSid=$RunnerSid
        dependencies=$dependencies
        binDirectory=$BinDirectory; fileSystem='NTFS'; binAcl=$binAcl; chain=$chain; files=$files
        effectiveTokenVerified=$false; physicalOperationAuthorized=$false
    } | ConvertTo-Json -Depth 10
} finally {
    for ($i = $guards.Count - 1; $i -ge 0; $i--) { $guards[$i].Dispose() }
}
