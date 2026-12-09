# C9 inspection descriptors

Ten fixed parameterized SELECT descriptors for PostgreSQL 15, intended for an independent administrator in a read-only repeatable-read transaction. Password absence only, never return verifier. Envelope review checks declared query order and minimal cardinality, not row semantics or completeness. No connection or SQL execution. Catalog normalization, effective privilege derivation (including grant options, sequences, column ACLs and cross-database access), marker validation, independent evidence and authorization remain pending. Fifteen targeted tests pending.
