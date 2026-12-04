# Security Specification — WinataERP (PT Winata Jaya Packindo)

## 1. Data Invariants
1. **Identity Integrity**: Every master and operational record (`masterItems`, `masterPartners`, `masterMachines`, `masterBoms`, `inventoryMovements`, `productionOrders`, `financeTransactions`) MUST carry `ownerId == request.auth.uid` on creation, and `ownerId` + `createdAt` are strictly immutable on update.
2. **Email Verification Gate**: All authenticated reads/writes require `request.auth != null && request.auth.token.email_verified == true`.
3. **Referential Integrity**:
   - `masterBoms.productId` must reference an existing (or same-batch created) `masterItems` document.
   - `inventoryMovements.itemId` must reference an existing (or same-batch created) `masterItems` document.
   - `productionOrders.productId` and `productionOrders.machineId` must reference existing (or same-batch created) `masterItems` and `masterMachines` documents.
4. **Terminal State Locking**: Once a `productionOrders` document reaches `status == 'completed'`, non-admin users cannot revert or mutate its status or quantities.
5. **PII Isolation & User Management RBAC**: User profile documents in `/users/{userId}` containing `email` are strictly readable and self-syncable only by the owning user (`request.auth.uid == userId`), while verified Superadmin (`deniareef@gmail.com`) can list members and manage RBAC rules (`role`, `status`, `allowedModules`, `canApprove`, `canDelete`, `departmentNote`) without altering their own Superadmin privilege floor. No blanket `list` access is granted to non-Superadmin members.
6. **Action-Based Updates & Field Boundaries**: Every update checks `isValid[Entity](incoming())` and uses `affectedKeys().hasOnly(...)` per action, preventing shadow fields and value poisoning.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Unauthenticated Read/Write**: `request.auth == null` on `/masterItems/item_1` -> `PERMISSION_DENIED`.
2. **Unverified Email Spoof**: `request.auth.token.email == 'deniareef@gmail.com'` with `email_verified: false` -> `PERMISSION_DENIED`.
3. **Identity Spoofing on Create**: Creating `/masterItems/item_2` with `ownerId: 'victim_uid'` -> `PERMISSION_DENIED`.
4. **Shadow Field Injection (Create)**: Creating `/masterItems/item_3` with extra `isApproved: true` -> `PERMISSION_DENIED` (`hasOnly` check).
5. **Shadow Field Injection (Update)**: Updating `/masterItems/item_1` with `affectedKeys` containing `ownerId` or `hacked: true` -> `PERMISSION_DENIED`.
6. **Path ID Poisoning**: Creating `/masterItems/invalid$id#1500chars...` -> `PERMISSION_DENIED` (`isValidId`).
7. **Resource Exhaustion (1MB String)**: Creating `/masterItems/item_4` with `specs` of 5,000 chars -> `PERMISSION_DENIED` (`size() <= 240`).
8. **Type Poisoning**: Updating `currentStock` with a string `"999"` instead of number -> `PERMISSION_DENIED`.
9. **Orphaned BOM Creation**: Creating `/masterBoms/bom_bad` with non-existent `productId` -> `PERMISSION_DENIED`.
10. **Terminal State Bypass**: Non-admin attempting to change `productionOrders` from `status: 'completed'` back to `'in_progress'` -> `PERMISSION_DENIED`.
11. **Privilege Escalation on User Profile**: Creating `/users/{uid}` with `role: 'admin'` when email is not bootstrapped admin -> `PERMISSION_DENIED`.
12. **Blanket List Query Scraping**: Executing `list` on `/masterItems` without owner match or querying another user's documents -> `PERMISSION_DENIED`.
