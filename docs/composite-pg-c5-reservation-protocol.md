# C5 protected reservation protocol (design only)

The C5 reservation plan is not an acquired lock or an authorization receipt.
The existing transactional fixture ledger is a separate purpose and must not
be used to authorize initialization or startup.

Future privileged execution must independently verify the administrator-owned
ledger directory, effective NTFS permissions, signer pin, binary provenance,
and current physical resource state. The runner must not have write access to
the trust store or ledger.

Required sequence:

1. Verify the signed operation-specific approval against the independently
   pinned signer and current time.
2. Acquire the fixed cluster resource lock using exclusive creation, never
   overwrite an existing lock. Initialization and startup share this lock.
3. Recheck the target directory, process state, port, executable identity,
   and approval validity under the lock.
4. Exclusively create and durably persist the authorization consumption
   record before any process launch. Existing records deny reuse.
5. Launch only the separately authorized operation under the dedicated
   account. Record outcome and independent evidence.
6. Release the resource lock only after verified process outcome and durable
   audit evidence. A crash or ambiguous outcome requires administrator
   reconciliation; never automatically remove stale locks or consumption records.

The protocol does not reserve a TCP port against unrelated operating system
processes. Actual launch and post-launch identity checks remain mandatory.
No filesystem mutation, process launch, ACL change, or service registration
is implemented by this design.
