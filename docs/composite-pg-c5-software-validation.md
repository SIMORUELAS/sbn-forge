# C5 software review validation

Run scripts/validate-forge-c5.ps1 in the canonical checkout after a fast-forward update.
The script checks branch, remote, clean working tree, lint and five targeted unit suites.
No PostgreSQL instance, Windows account, service, ACL or production ledger is created.

This is a software review milestone, not C5 physical certification.
Outstanding gates: independent package provenance and patch review, effective NTFS
permissions, independently pinned signer, protected persistent ledger, physical
initialization and startup approval, fresh cluster provenance and live identity.
The reservation rehearsal uses synthetic temporary files only.

The startup descriptor is not an executable workflow: it is derived from the
pre-initialization review, which requires absent data. A separate post-init
state contract must be certified before startup can be authorized.
