# Firestore Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. A `UserProfile` at `/users/{userId}` can only be read, created, or updated by the verified authenticated user whose `request.auth.uid == userId` and `request.auth.token.email_verified == true`.
2. A `PdfDocument` at `/users/{userId}/pdfs/{pdfId}` cannot exist without its parent `/users/{userId}` document existing (`exists()` Master Gate), and `ownerId` must equal both `userId` and `request.auth.uid`.
3. Every `id` and `userId` path variable must match `^[a-zA-Z0-9_\-]+$` with length `1..128`.
4. `uid`, `ownerId`, `id`, and `createdAt` are immutable after document creation.
5. `createdAt` (on create) and `updatedAt` (on create & update) must strictly equal `request.time`.
6. No client-supplied extra ("ghost") keys are permitted on create or update (`keys().hasOnly(...)` and `affectedKeys().hasOnly(...)`).
7. `list` queries on `/users/{userId}/pdfs` require `request.auth.uid == userId && resource.data.ownerId == request.auth.uid` without `get()`/`exists()` inside `allow list`.

## 2. The "Dirty Dozen" Payloads (Expected: PERMISSION_DENIED)
1. **Unauthenticated read/write**: `auth = null` attempting `get` or `create` on `/users/u1/pdfs/p1`.
2. **Unverified email write**: `auth = { uid: 'u1', token: { email_verified: false } }` creating `/users/u1`.
3. **Cross-user PII read**: `auth = { uid: 'u2', token: { email_verified: true } }` reading `/users/u1`.
4. **Cross-user PDF list**: `auth = { uid: 'u2', token: { email_verified: true } }` listing `/users/u1/pdfs`.
5. **Identity spoofing on create**: `auth = { uid: 'u1', token: { email_verified: true } }` creating `/users/u1/pdfs/p1` with `ownerId: 'u2'`.
6. **Ghost field injection (Shadow Update)**: Updating `/users/u1` with `{ displayName: 'X', isAdmin: true, updatedAt: SERVER_TIME }`.
7. **Orphan PDF without parent user doc**: Creating `/users/u1/pdfs/p1` when `/users/u1` does not exist.
8. **Invalid ID poisoning**: Creating `/users/u1/pdfs/bad$id..` with characters outside `^[a-zA-Z0-9_\-]+$`.
9. **Oversized string DoS**: Creating `/users/u1/pdfs/p1` with `name` of length 5000 (`> 160`).
10. **Client-forged timestamp**: Creating `/users/u1/pdfs/p1` with `createdAt: new Date(0)` instead of `request.time`.
11. **Immutable ownerId mutation**: Updating `/users/u1/pdfs/p1` changing `ownerId` or `createdAt`.
12. **Unbounded or malformed pages array**: Creating `/users/u1/pdfs/p1` with `pages: []` or `pages: [{ type: 'evil' }]`.
