# SokoLedger POS — Firestore Security Spec

## 1. Data Invariants
1. **Closed Registration**: Only the verified bootstrapped Admin (`directorpenny.tz@gmail.com` with `email_verified == true`) or users explicitly pre-registered by an Admin in `/staff_invites/{emailKey}` with `is_active == true` may access `/staff_users/{uid}` and operational store data.
2. **No Self-Assigned Roles**: Non-admin users cannot set or escalate `role`, `permissions`, `is_active`, or `is_protected` on their own `/staff_users/{uid}` document. Creation must match their active `/staff_invites/{emailKey}` document verbatim.
3. **PII Isolation**: `/staff_users/{uid}` (`email`, `phone`) is readable only by the owner (`request.auth.uid == uid`), Admins, or staff with `users.manage`. `/suppliers` and `/customers` are restricted to authorized operational roles.
4. **Financial Ledger Immutability**: `/sales`, `/sale_items`, `/sale_returns`, `/debt_payments`, and `/audit_logs` cannot be deleted. Once a sale is `refunded`, a shift is `closed`, or a purchase order is `received`/`cancelled`, non-admin updates are rejected.
5. **Atomic Sale Integrity**: `/sale_items/{itemId}` creation requires `existsAfter(/databases/$(database)/documents/sales/$(incoming().sale_id))`.
6. **Temporal Integrity**: All `createdAt` and `updatedAt` timestamps must equal `request.time`.
7. **Bounds & Path Hardening**: Every single-doc ID matches `^[a-zA-Z0-9_\-]+$` (≤128 chars), every string enforces `.size()`, and every array enforces `.size() <= MAX`.

## 2. Adversarial "Dirty Dozen" Payloads (All Must Return PERMISSION_DENIED)
1. **Unverified Admin Spoof**: `email: "directorpenny.tz@gmail.com"`, `email_verified: false` creating `/staff_users/{uid}` with `role: "admin"`.
2. **Self-Role Escalation**: Cashier updating own `/staff_users/{uid}` with `role: "admin"`, `permissions: ["users.manage"]`.
3. **Ghost / Shadow Field Injection**: Creating `/products/{id}` with extra undeclared field `isVerified: true`.
4. **ID Poisoning**: Creating `/products/bad$id..with..1500chars` failing `isValidId()`.
5. **Forged Sale Owner**: Cashier creating `/sales/{id}` with `staff_id: "other-user-uid"`.
6. **Orphaned Sale Item**: Creating `/sale_items/{id}` referencing non-existent `sale_id: "missing-sale"`.
7. **Backdated Timestamp**: Creating `/expenses/{id}` with client-supplied `createdAt: 2020-01-01T00:00:00Z` instead of `request.time`.
8. **Ledger Deletion**: Cashier or Accountant attempting `delete` on `/sales/{id}` or `/audit_logs/{id}`.
9. **Terminal State Bypass**: Cashier attempting to re-open a `closed` `/cash_shifts/{id}` or mutate totals after closing.
10. **PII Blanket Read**: Expense Recorder executing `list` on `/staff_users` or `/customers`.
11. **Unbounded Array Poisoning**: Creating `/sale_returns/{id}` with `items` array of 200 items (`> 50`).
12. **Value Poisoning on Update**: Cashier updating `/products/{id}` `stock_quantity` with string `"99999"` instead of a number, or also mutating `selling_price`.
