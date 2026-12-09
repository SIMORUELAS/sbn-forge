# D1 closed database creation contract

Preserve historical C7 hashes. D1 supersedes C7 for future physical provisioning only; no executor is enabled. Create with ALLOW_CONNECTIONS false, revoke PUBLIC from postgres, commit, independently verify closed state and committed ACL, then open under exclusive reservation. Verify again immediately before opening; independent evidence and enforcement remain pending. Superuser and explicit grants require separate review. No automatic retry/drop. Fourteen unit tests pending. No SQL executed.
