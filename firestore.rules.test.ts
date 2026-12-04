// Phase 0 Security Test Specification for firestore.rules
// Verifies the 12 Dirty Dozen adversarial payloads against the Eight Pillars.

export interface DirtyDozenCase {
  id: number;
  name: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  path: string;
  auth: { uid: string; email_verified: boolean } | null;
  payload?: Record<string, unknown>;
  expected: 'PERMISSION_DENIED';
}

export const DIRTY_DOZEN_CASES: DirtyDozenCase[] = [
  {
    id: 1,
    name: 'Unauthenticated PDF read',
    operation: 'get',
    path: '/users/u1/pdfs/p1',
    auth: null,
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 2,
    name: 'Unverified email profile create',
    operation: 'create',
    path: '/users/u1',
    auth: { uid: 'u1', email_verified: false },
    payload: { uid: 'u1', displayName: 'Test' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 3,
    name: 'Cross-user PII read',
    operation: 'get',
    path: '/users/u1',
    auth: { uid: 'u2', email_verified: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'Cross-user PDF collection list',
    operation: 'list',
    path: '/users/u1/pdfs',
    auth: { uid: 'u2', email_verified: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 5,
    name: 'Identity spoofing ownerId on create',
    operation: 'create',
    path: '/users/u1/pdfs/p1',
    auth: { uid: 'u1', email_verified: true },
    payload: { id: 'p1', ownerId: 'u2', name: 'Spoof.pdf' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'Shadow update with ghost field isAdmin',
    operation: 'update',
    path: '/users/u1',
    auth: { uid: 'u1', email_verified: true },
    payload: { displayName: 'Rupesh', isAdmin: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 7,
    name: 'Orphan PDF without parent user doc',
    operation: 'create',
    path: '/users/u1/pdfs/p1',
    auth: { uid: 'u1', email_verified: true },
    payload: { id: 'p1', ownerId: 'u1', name: 'Orphan.pdf' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 8,
    name: 'Invalid PDF ID poisoning',
    operation: 'create',
    path: '/users/u1/pdfs/bad$id',
    auth: { uid: 'u1', email_verified: true },
    payload: { id: 'bad$id', ownerId: 'u1', name: 'Bad.pdf' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 9,
    name: 'Oversized filename resource poisoning',
    operation: 'create',
    path: '/users/u1/pdfs/p1',
    auth: { uid: 'u1', email_verified: true },
    payload: { id: 'p1', ownerId: 'u1', name: 'A'.repeat(300) },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 10,
    name: 'Client-forged createdAt timestamp',
    operation: 'create',
    path: '/users/u1/pdfs/p1',
    auth: { uid: 'u1', email_verified: true },
    payload: { id: 'p1', ownerId: 'u1', createdAt: '2020-01-01T00:00:00Z' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 11,
    name: 'Immutable ownerId mutation on update',
    operation: 'update',
    path: '/users/u1/pdfs/p1',
    auth: { uid: 'u1', email_verified: true },
    payload: { ownerId: 'u2', name: 'Hijacked.pdf' },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 12,
    name: 'Empty or invalid pages array',
    operation: 'create',
    path: '/users/u1/pdfs/p1',
    auth: { uid: 'u1', email_verified: true },
    payload: { id: 'p1', ownerId: 'u1', pages: [] },
    expected: 'PERMISSION_DENIED',
  },
];
