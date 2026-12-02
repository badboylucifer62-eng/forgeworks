# Firestore Security Specification & Red-Team Audit Matrix

## Data Invariants
1. **User Profile Ownership**: A user profile document `/users/{userId}` can only be read, created, updated, or deleted by `request.auth.uid == userId` with a verified email (`email_verified == true`), and `uid` is immutable. No `list` queries are allowed on `/users`.
2. **Project Ownership**: Every `/projects/{projectId}` document requires an immutable `ownerId == request.auth.uid`, valid path ID `^[a-zA-Z0-9_\-]+$`, strict schema fields, and server timestamps (`request.time`). List queries explicitly evaluate `resource.data.ownerId == request.auth.uid`.
3. **Subcollection Master Gate**: Every `/projects/{projectId}/files/{fileId}`, `/versions/{versionId}`, `/products/{productId}`, `/orders/{orderId}`, `/customers/{customerId}`, `/coupons/{couponId}`, and `/reviews/{reviewId}` document enforces both matching `ownerId == request.auth.uid`, matching `projectId`, and parent project ownership via `get()` on `/projects/{projectId}` (or `getAfter()` for atomic batch creation). List queries check `resource.data.ownerId == request.auth.uid` without `get()`.
4. **Strict Key & Type Enforcement**: All writes use standalone `isValid*` validators with `keys().hasAll(...)` + `keys().hasOnly(...)`, `.size()` and numeric bounds on every field, and `affectedKeys().hasOnly(...)` on every update action. Customer PII (`orders` and `customers`) is strictly owner-gated for both `get` and `list`.

## Dirty Dozen Adversarial Payloads (Must Return PERMISSION_DENIED)
1. **Unauthenticated Project Create**: `request.auth == null` -> Denied by `isSignedIn()`.
2. **Unverified Email Write**: `request.auth.token.email_verified == false` -> Denied by `isVerifiedUser()`.
3. **Identity Spoofing on Project Create**: `ownerId: "victim-uid"` when `request.auth.uid == "attacker-uid"` -> Denied by `data.ownerId == request.auth.uid`.
4. **Shadow Field Injection ("Ghost Field")**: Adding `isAdmin: true` or `quotaBypass: true` to `/projects/{id}` or `/orders/{id}` -> Denied by `keys().hasOnly(...)`.
5. **Path ID Poisoning**: Creating `/projects/invalid$id/with/../../1500chars` -> Denied by `isValidId(projectId)`.
6. **Immutable Owner Reassignment**: Updating `ownerId` on `/projects/{id}` or `/products/{id}` -> Denied by `affectedKeys().hasOnly(...)` and `incoming().ownerId == existing().ownerId`.
7. **Timestamp Forgery**: Setting `createdAt` or `updatedAt` to a past/future client timestamp instead of `request.time` -> Denied by `== request.time`.
8. **Cross-Tenant List Scraping**: Querying `/projects` or `/orders` without `where('ownerId', '==', uid)` -> Denied by `allow list: if isSignedIn() && resource.data.ownerId == request.auth.uid`.
9. **Orphaned Subcollection Write**: Creating `/projects/nonexistent/products/p1` -> Denied by `get()` / `getAfter()` parent gate.
10. **Cross-Tenant Order/Product Injection**: Creating an order or product under another user's `/projects/{otherId}/orders/o1` -> Denied by parent `ownerId == request.auth.uid`.
11. **Unbounded Array / Resource Exhaustion**: Writing >30 files in a version snapshot, negative prices, or >400KB strings -> Denied by `.size()` and numeric range checks.
12. **Type Poisoning on Update**: Updating `paymentStatus` to `"fake_paid"` or `price` to `-100` -> Denied by `isValidStoreOrder` / `isValidStoreProduct`.

