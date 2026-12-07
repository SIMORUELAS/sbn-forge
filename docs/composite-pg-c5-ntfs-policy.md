# C5 NTFS policy review

This module checks declared access masks and ownership for the root, security,
trust and ledger directories. It is not a Windows AccessCheck implementation.
The physical collector's SDDL is not a granted access mask and must not be
converted by simply adding allow ACEs. Independent token-based access evaluation,
group membership, privileges, ancestor delete-child rights, existing descendant
ACLs and reparse points remain required. No permissions are changed.
