# Native access observation

The collector uses CreateFile with OPEN_EXISTING and individual mutation rights,
under the actual dedicated account token. It does not write to the target.
Only access denied is accepted as a negative probe; other errors stop inspection.
It requires existing directories and a separately enabled dedicated account.
It does not enable accounts or launch another identity. Add-Type compiles an
interop helper and may use temporary compiler files.

This is not a complete AccessCheck certification. Backup semantics, token
privileges, integrity policy, sharing, ancestor and descendant access and
point-in-time races require independent review. The account must be able to
read directory metadata and ownership; otherwise the collector stops.
Output is unsigned and compatible with the NTFS policy review observations.
No operational authority follows from the result. Windows testing is pending.
