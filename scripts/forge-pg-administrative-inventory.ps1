param()

$ErrorActionPreference = "Stop"
$root = "C:\SBN_FORGE_TEST"
$names = @("", "logs", "security", "security\trust", "security\ledger",
    "evidence", "evidence\environment", "evidence\identity",
    "evidence\provisioning", "evidence\certification")

if ($PSVersionTable.PSEdition -ne "Desktop" -or -not [Environment]::Is64BitProcess) {
    throw "Windows PowerShell 64-bit required."
}

function Read-ForgeItem {
    param([string]$Path)
    try {
        Get-Item -LiteralPath $Path -Force -ErrorAction Stop
    }
    catch [System.Management.Automation.ItemNotFoundException] {
        $null
    }
}

$account = @(Get-LocalUser -ErrorAction Stop | Where-Object Name -eq "SBNForgePgTest")
$directories = @()
$blocked = @()
foreach ($name in $names) {
    $path = if ($name -eq "") { $root } else { Join-Path $root $name }
    if (@($blocked | Where-Object { $path.StartsWith($_ + "\", [StringComparison]::OrdinalIgnoreCase) }).Count -gt 0) {
        throw "Unsafe ancestor: $path"
    }
    $item = Read-ForgeItem $path
    $reparse = $null -ne $item -and [bool]($item.Attributes -band [IO.FileAttributes]::ReparsePoint)
    $isDirectory = $null -ne $item -and $item.PSIsContainer
    if ($reparse -or ($null -ne $item -and -not $isDirectory)) {
        $blocked += $path
    }
    $directories += [ordered]@{
        name = $name
        exists = $null -ne $item
        reparsePoint = [bool]$reparse
        isDirectory = [bool]$isDirectory
    }
}
if ($blocked.Count -gt 0) {
    throw "Unsafe administrative resource detected."
}
[ordered]@{
    rootDirectory = $root
    accountExists = $account.Count -eq 1
    accountEnabled = if ($account.Count -eq 1) { [bool]$account[0].Enabled } else { $null }
    directories = $directories
    dataExists = $null -ne (Read-ForgeItem "$root\data")
    evidenceExists = $null -ne (Read-ForgeItem "$root\evidence\environment\windows-administrative-preparation.json")
} | ConvertTo-Json -Depth 5 -Compress
