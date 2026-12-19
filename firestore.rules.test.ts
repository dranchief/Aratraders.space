/**
 * ARATRADERS Firestore Security Rules Verification Matrix (Phase 0 TDD)
 * Maps each of the 12 Dirty Dozen adversarial payloads to its enforcing rule invariant.
 */
export interface SecurityTestCase {
  id: number;
  name: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  path: string;
  expected: 'PERMISSION_DENIED';
  enforcingGate: string;
}

export const DIRTY_DOZEN_SECURITY_TESTS: SecurityTestCase[] = [
  {
    id: 1,
    name: 'Self-Assigned Admin Role on Profile Create',
    operation: 'create',
    path: '/userProfiles/u1',
    expected: 'PERMISSION_DENIED',
    enforcingGate: "incoming().role == 'user' && incoming().verified == false",
  },
  {
    id: 2,
    name: 'Shadow Field Injection on Profile Update',
    operation: 'update',
    path: '/userProfiles/u1',
    expected: 'PERMISSION_DENIED',
    enforcingGate: "affectedKeys().hasOnly(['displayName', 'bio', 'avatarUrl', 'coverUrl', 'updatedAt'])",
  },
  {
    id: 3,
    name: 'Host UID Identity Spoofing on Live Room Create',
    operation: 'create',
    path: '/liveRooms/r1',
    expected: 'PERMISSION_DENIED',
    enforcingGate: 'incoming().hostUid == request.auth.uid',
  },
  {
    id: 4,
    name: 'Cross-User PII Read on userPrivate',
    operation: 'get',
    path: '/userPrivate/u2',
    expected: 'PERMISSION_DENIED',
    enforcingGate: 'isOwner(userId) || isAdmin()',
  },
  {
    id: 5,
    name: 'Unverified Email Admin Spoof on auditLogs',
    operation: 'list',
    path: '/auditLogs',
    expected: 'PERMISSION_DENIED',
    enforcingGate: 'request.auth.token.email_verified == true',
  },
  {
    id: 6,
    name: 'Orphaned Live Message Creation',
    operation: 'create',
    path: '/liveRooms/missingRoom/messages/m1',
    expected: 'PERMISSION_DENIED',
    enforcingGate: 'exists(/databases/$(database)/documents/liveRooms/$(roomId))',
  },
  {
    id: 7,
    name: 'Message Sent to Ended Live Room',
    operation: 'create',
    path: '/liveRooms/endedRoom/messages/m2',
    expected: 'PERMISSION_DENIED',
    enforcingGate: "get(.../liveRooms/$(roomId)).data.status == 'live'",
  },
  {
    id: 8,
    name: 'Terminal State Re-Open on Ended Live Room',
    operation: 'update',
    path: '/liveRooms/endedRoom',
    expected: 'PERMISSION_DENIED',
    enforcingGate: "existing().status == 'live'",
  },
  {
    id: 9,
    name: 'Oversized Document ID Poisoning',
    operation: 'create',
    path: '/liveRooms/' + 'x'.repeat(200),
    expected: 'PERMISSION_DENIED',
    enforcingGate: 'isValidId(roomId)',
  },
  {
    id: 10,
    name: 'Bio Field Size Overflow Value Poisoning',
    operation: 'update',
    path: '/userProfiles/u1',
    expected: 'PERMISSION_DENIED',
    enforcingGate: 'data.bio is string && data.bio.size() <= 180',
  },
  {
    id: 11,
    name: 'Client-Forged Timestamp Injection',
    operation: 'create',
    path: '/liveRooms/r2',
    expected: 'PERMISSION_DENIED',
    enforcingGate: 'incoming().createdAt == request.time',
  },
  {
    id: 12,
    name: 'Audit Log Immutability Violation',
    operation: 'delete',
    path: '/auditLogs/log1',
    expected: 'PERMISSION_DENIED',
    enforcingGate: 'allow update, delete: if false;',
  },
];
