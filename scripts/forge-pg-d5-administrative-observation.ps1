#requires -Version 5.1
#requires -RunAsAdministrator
[CmdletBinding()]
param()
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
if ($PSVersionTable.PSEdition -ne 'Desktop' -or -not [Environment]::Is64BitProcess) {
    throw 'Windows PowerShell 5.1 x64 required.'
}
$root = 'C:\SBN_FORGE_TEST'
$drive = Get-Item -LiteralPath 'C:\' -Force
if ($drive.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Unsafe drive root.' }
$inventory = & (Join-Path $PSScriptRoot 'forge-pg-administrative-inventory.ps1') | ConvertFrom-Json
$identity = $null
if ($inventory.accountExists) {
    $account = Get-LocalUser -Name 'SBNForgePgTest'
    $groups = @(foreach ($group in Get-LocalGroup) {
        $members = @(Get-LocalGroupMember -SID $group.SID -ErrorAction Stop)
        if (@($members | Where-Object { $_.SID.Value -eq $account.SID.Value }).Count -gt 0) {
            $group.SID.Value
        }
    })
    $identity = [ordered]@{name=$account.Name;sid=$account.SID.Value;enabled=[bool]$account.Enabled;groupSids=$groups}
}
$entries = @(foreach ($entry in $inventory.directories) {
    if (-not $entry.exists) { continue }
    $target = if ($entry.name -eq '') { $root } else { Join-Path $root $entry.name }
    $current = $target
    while ($current) {
        $item = Get-Item -LiteralPath $current -Force
        if (-not $item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
            throw "Unsafe path: $current"
        }
        $next = Split-Path -Parent $current
        if (-not $next -or $next -eq $current) { break }
        $current = $next
    }
    $acl = Get-Acl -LiteralPath $target
    $rules = @(foreach ($rule in $acl.GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier])) {
        [ordered]@{sid=$rule.IdentityReference.Value;type=[string]$rule.AccessControlType;mask=[int64]$rule.FileSystemRights;inherited=[bool]$rule.IsInherited;inheritanceFlags=[string]$rule.InheritanceFlags;propagationFlags=[string]$rule.PropagationFlags}
    })
    [ordered]@{name=$entry.name;ownerSid=$acl.GetOwner([Security.Principal.SecurityIdentifier]).Value;protected=[bool]$acl.AreAccessRulesProtected;rules=$rules}
})
$after = & (Join-Path $PSScriptRoot 'forge-pg-administrative-inventory.ps1') | ConvertFrom-Json
if (($inventory | ConvertTo-Json -Depth 8 -Compress) -cne ($after | ConvertTo-Json -Depth 8 -Compress)) {
    throw 'Administrative inventory changed during inspection.'
}
[ordered]@{kind='studio.composite.pg.d5.administrative-observation';version=1;observedAtUtc=[DateTime]::UtcNow.ToString('o');inventory=$inventory;identity=$identity;aclEntries=$entries;effectiveAccessVerified=$false;physicalOperationAuthorized=$false;certified=$false} | ConvertTo-Json -Depth 12
