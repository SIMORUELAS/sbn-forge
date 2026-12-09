# D4 coordinator

Admission recomputes authorization and checks fresh declared shared ledger names. Existing lock, consumed UUID, legacy or unknown entries block admission. Historical reconciliation recomputes approval and binds recovery to the same UUID, operation and review hash. No physical executor, protected policy loader, durable ledger or recovery writer is enabled. Inventory names are not independently inspected and record contents are not verified. Ten new tests, 49 expected D4 tests. Validation runs lint and the affected suite only.
