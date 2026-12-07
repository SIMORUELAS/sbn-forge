# C5 physical inventory

The read-only Windows PowerShell 5.1 x64 collector extends the existing administrative inventory.
It requires an explicit canonical PostgreSQL binary directory. It reports ACL owner and SDDL,
SHA-256 and Authenticode status of six binaries, and TCP observations for port 55439.
It does not run PostgreSQL executables or create resources. JSON is emitted to stdout only.
ACL descriptors are not effective-access calculations. Authenticode status is not an independent
package provenance or patch-level review. TCP observations do not reserve the port.
Inspection is point-in-time and cannot prevent subsequent filesystem changes.
The collector requires Windows validation before its output is accepted as operational evidence.
