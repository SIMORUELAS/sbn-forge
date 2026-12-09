#requires -Version 5.1
#requires -RunAsAdministrator
[CmdletBinding()]
param([string]$BinDirectory = 'C:\Program Files\PostgreSQL\15\bin')
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
if ($PSVersionTable.PSEdition -ne 'Desktop' -or -not [Environment]::Is64BitProcess) {
    throw 'Windows PowerShell 5.1 x64 required.'
}
$started = [DateTime]::UtcNow.ToString('o')
$drive = Get-Item -LiteralPath 'C:\' -Force
if ($drive.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Unsafe drive root.' }
$volume = Get-CimInstance Win32_LogicalDisk -Filter "DeviceID='C:'"
if ($null -eq $volume -or $volume.DriveType -ne 3 -or $volume.FileSystem -ne 'NTFS') {
    throw 'Dedicated root requires fixed NTFS volume.'
}
$substitutions = @(subst.exe)
if ($LASTEXITCODE -ne 0) { throw 'SUBST inspection failed.' }
if (@($substitutions | Where-Object { $_ -match '^C:\\:' }).Count -gt 0) { throw 'Substituted drive.' }
$inventory = & (Join-Path $PSScriptRoot 'forge-pg-administrative-inventory.ps1') | ConvertFrom-Json
$listeners = @(Get-NetTCPConnection -State Listen -ErrorAction Stop | Where-Object LocalPort -eq 55439 |
    Select-Object LocalAddress,LocalPort,OwningProcess)
$services = @(Get-CimInstance Win32_Service | Where-Object { $_.Name -match 'postgres' -or $_.PathName -match 'postgres|pg_ctl' } |
    Select-Object Name,State,StartMode,ProcessId)
$binary = $null
$binaryError = $null
try {
    $binary = & (Join-Path $PSScriptRoot 'forge-pg-d2-library-inventory.ps1') -BinDirectory $BinDirectory | ConvertFrom-Json
} catch {
    $binaryError = $_.Exception.Message
}
$report = [ordered]@{
    kind='studio.composite.pg.d5.physical-inventory';version=1
    startedAtUtc=$started;completedAtUtc=[DateTime]::UtcNow.ToString('o')
    volume=[ordered]@{fileSystem=$volume.FileSystem;driveType=$volume.DriveType;freeBytes=[uint64]$volume.FreeSpace}
    administrativeInventory=$inventory;listeners=$listeners;postgresServices=$services
    binaryInventory=$binary;binaryInspectionError=$binaryError
    physicalOperationAuthorized=$false;certified=$false
}
$report | ConvertTo-Json -Depth 12
