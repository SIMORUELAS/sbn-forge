# C5 package observation

Read-only observation of a local installer: size, SHA-256 and Windows Authenticode status. No download, extraction or execution. Review binds the observed package to the existing signed provenance manifest and a declared publisher thumbprint. A caller-supplied thumbprint is not an independent trust anchor. Official acquisition, protected publisher reference, certificate policy, security advisories and independent extraction evidence remain required. The Windows collector is not yet runtime tested; no authenticity or operation authorization is granted.
