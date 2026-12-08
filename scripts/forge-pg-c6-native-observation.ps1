#requires -Version 5.1
#requires -RunAsAdministrator
param([Parameter(Mandatory=$true)][string]$ExpectedExecutable)
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
if ($PSVersionTable.PSEdition -ne 'Desktop' -or -not [Environment]::Is64BitProcess) {
    throw 'Windows PowerShell Desktop x64 required.'
}
if ($ExpectedExecutable -notmatch '^[A-Za-z]:\\' -or
    [IO.Path]::GetFullPath($ExpectedExecutable) -ne $ExpectedExecutable -or
    [IO.Path]::GetFileName($ExpectedExecutable) -ne 'postgres.exe') {
    throw 'Invalid executable path.'
}
$item = Get-Item -LiteralPath $ExpectedExecutable -Force
if ($item.PSIsContainer) { throw 'Expected executable file.' }
$cursor = $item
while ($null -ne $cursor) {
    if ($cursor.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Reparse point rejected.' }
    if ($cursor -is [IO.FileInfo]) { $cursor = $cursor.Directory } else { $cursor = $cursor.Parent }
}
function Get-Listener {
    $listeners = @(Get-NetTCPConnection -State Listen | Where-Object { $_.LocalPort -eq 55439 })
    if ($listeners.Count -ne 1 -or $listeners[0].LocalAddress -ne '127.0.0.1') {
        throw 'Dedicated listener mismatch.'
    }
    return $listeners[0]
}
$listener = Get-Listener
$processId = [int]$listener.OwningProcess
$process = Get-CimInstance Win32_Process -Filter "ProcessId=$processId"
if ($null -eq $process -or $process.ExecutablePath -ne $ExpectedExecutable) { throw 'Process executable mismatch.' }
$account = Get-LocalUser -Name 'SBNForgePgTest'
$owner = Invoke-CimMethod -InputObject $process -MethodName GetOwnerSid
if ($owner.ReturnValue -ne 0 -or $owner.Sid -ne $account.SID.Value) { throw 'Process owner mismatch.' }
$services = @(Get-CimInstance Win32_Service | Where-Object { $_.ProcessId -eq $processId })
if ($services.Count -ne 0) { throw 'Service-associated process rejected.' }
$hash = (Get-FileHash -LiteralPath $ExpectedExecutable -Algorithm SHA256).Hash.ToLowerInvariant()
$after = Get-CimInstance Win32_Process -Filter "ProcessId=$processId"
$listenerAfter = Get-Listener
if ($null -eq $after -or $after.CreationDate -ne $process.CreationDate -or
    $after.ExecutablePath -ne $process.ExecutablePath -or $listenerAfter.OwningProcess -ne $processId) {
    throw 'Process changed during inspection.'
}
[ordered]@{
    kind = 'studio.composite.pg.c6.native-observation'
    version = 1
    observedAt = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    processStartedAt = ([DateTimeOffset]$process.CreationDate).ToUnixTimeMilliseconds()
    postmasterPid = $processId
    windowsAccount = 'SBNForgePgTest'
    accountSid = $owner.Sid
    executablePath = $process.ExecutablePath
    executableSha256 = $hash
    executableBytes = $item.Length
    address = '127.0.0.1'
    port = 55439
    directServiceAssociationObserved = $false
    independentEvidenceVerified = $false
    provisioningAuthorized = $false
    certified = $false
} | ConvertTo-Json -Depth 4 -Compress
