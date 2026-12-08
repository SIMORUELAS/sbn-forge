# C5 physical preparation software validation record

User-reported Windows console evidence, 2026-12-07. Not independently reproduced or signed.

- Tested commit: `af3e94b6c07c9005ecd0759bcf7e5dba0f980f07`.
- Branch: `feature/studio-core-02`; fast-forward from `6fe031a`; final HEAD and origin matched, working tree clean.
- Node v22.23.1; npm 10.8.1; ESLint passed.
- PowerShell parser checks passed for `forge-pg-c5-physical-inventory.ps1` and `forge-pg-c5-native-access.ps1`.
- Jest: five suites, 43 passed, zero snapshots, 2.911 seconds.
- Startup 11, physical review 6, NTFS policy 14, provenance 7, reservation rehearsal 5 (four recertified).
- Cumulative distinct tests: 118 (53 C4-B, 26 initial C5, 39 additional C5).

Software validation only. Native inspectors were parsed, not executed. No real PostgreSQL operation authorized. Independent package provenance, effective NTFS access, protected physical ledger, operation-specific approval and physical identity remain pending.
