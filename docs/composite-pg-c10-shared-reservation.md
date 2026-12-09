# Shared reservation contract

One lock name and global authorization namespace for C5/C7/C8/C9/C10. Synthetic sequential contention uses exclusive create and synced records in private temporary storage. No physical reservation. Existing stage-specific ledgers remain unchanged and must not coexist with an enabled shared physical executor; migration and independent ACL review are required. No automatic unlock. Thirteen new tests pending; actual concurrent processes and cross-stage migration remain unverified.
