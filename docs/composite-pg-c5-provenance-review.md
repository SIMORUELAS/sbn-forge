# C5 signed provenance declaration

The manifest binds the declared package digest and size, binary reference review, release, extraction evidence digest and security review digest to an Ed25519 signature. Maximum validity is 24 hours. The caller-supplied fingerprint is not an independent trust anchor. Actual package acquisition, hashing, extraction, vendor verification, current security advisories and protected pin storage remain external prerequisites. No PostgreSQL execution is authorized.
