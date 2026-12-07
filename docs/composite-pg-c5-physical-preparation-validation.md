# C5 physical preparation software validation

Run scripts/validate-forge-c5-physical-preparation.ps1 from Windows PowerShell 5.1 x64 after fast-forwarding the canonical checkout. Expected: ESLint, two PowerShell syntax checks, five targeted Jest suites (43 tests), clean Git status. No PostgreSQL execution, account changes or physical inspection. Passing this gate does not certify physical readiness. Independent provenance, effective access, protected ledger and operation-specific approvals remain pending.
