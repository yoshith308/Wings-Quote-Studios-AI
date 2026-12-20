# Security Specification & Payload-First TDD (`firestore.rules`)

## 1. Data Invariants
1. **Strict Account Privacy**: Every private collection (`/users/{userId}`, `/users/{userId}/items/{itemId}`, `/users/{userId}/customers/{customerId}`, `/users/{userId}/presets/{presetId}`, `/users/{userId}/assets/{assetId}`, `/users/{userId}/quotations/{quotationId}`) is strictly readable and writable ONLY by the authenticated owner (`request.auth.uid == userId`) whose email is verified (`request.auth.token.email_verified == true`).
2. **Public QR Read-Only Verification (`public_quotes/{shareId}`)**:
   - Anyone with an exact `shareId` (from a QR code URL) can `get` `/public_quotes/{shareId}` without signing in so customers can view and verify official quotations.
   - `list` is STRICTLY DENIED (`allow list: if false;`) on `/public_quotes` to prevent scraping or enumerating other businesses' quotations.
   - Only the authenticated, verified owner (`incoming().ownerId == request.auth.uid` on create; `existing().ownerId == request.auth.uid` on update/delete) may publish, update, or revoke a public QR quote snapshot.
3. **Immutability & Temporal Integrity**: `ownerId` and `createdAt` are immutable after creation. All writes require server timestamp (`request.time`) on `createdAt` (create) and `updatedAt` (create & update).
4. **Volumetric & Key Boundaries**: Every ID matches `^[a-zA-Z0-9_\-]+$` (<= 128 chars). Every string field has an explicit `.size()` bound. Strict `hasAll` / `hasOnly` key checks block shadow/ghost fields.

## 2. The "Dirty Dozen" Adversarial Payloads (Must Return PERMISSION_DENIED)
1. **Cross-Tenant Read**: User B attempts `get` on `/users/userA/quotations/q1`.
2. **Cross-Tenant List**: User B attempts `list` on `/users/userA/customers`.
3. **Unverified Email Write**: Authenticated user with `email_verified: false` attempts `create` on `/users/userA/items/i1`.
4. **Owner Spoofing**: User A attempts `create` on `/users/userA/items/i1` with `ownerId: "userB"`.
5. **Shadow Ghost Field**: User A sends `{ ..., isAdmin: true }` to `/users/userA`.
6. **ID Poisoning**: User A attempts `create` with a 500-char or `../bad` document ID.
7. **Public Quote Scraping**: Unauthenticated or authenticated user attempts `list` on `/public_quotes`.
8. **Public Quote Hijack**: User B attempts `update` or `delete` on `/public_quotes/share_1` owned by User A.
9. **Client Timestamp Forgery**: User A attempts `create` with a client-supplied past timestamp instead of `serverTimestamp()`.
10. **Immutable Field Tamper**: User A attempts `update` changing `createdAt` or `ownerId` on an existing quotation.
11. **Value Poisoning**: User A updates `unitPrice` on an item with a string `"free"` instead of a number, or a 10MB name string.
12. **Unbounded Tag Array**: User A attempts to store 50 tags (exceeding max 12) in a preset document.
13. **Public Telemetry Leak / Injection**: Unauthenticated visitor or client attempts to read `/users/userA/quote_telemetry/share_1`, write to `quote_telemetry`, or inject `viewTelemetry` into `/public_quotes/share_1`.

