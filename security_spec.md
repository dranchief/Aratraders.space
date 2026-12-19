# ARATRADERS Firestore Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. **PII Isolation**: Private user data (`email`, `phone`, `twoFactorEnabled`) lives exclusively in `/userPrivate/{userId}` and is strictly readable/writable only by the verified owner (`request.auth.uid == userId`) or a verified Admin.
2. **No Self-Assigned Privileges**: Creating a `/userProfiles/{userId}` document strictly enforces `role == 'user'` and `verified == false` unless the caller is an existing verified Admin. Regular users can never modify `role` or `verified`.
3. **Master Gate on Live Chat**: A `/liveRooms/{roomId}/messages/{messageId}` write is only permitted if the parent `/liveRooms/{roomId}` document exists and has `status == 'live'`.
4. **Terminal State Locking**: Once a `/liveRooms/{roomId}` transitions to `status == 'ended'`, non-admin updates are permanently rejected.
5. **Immutable Audit Logs**: `/auditLogs/{logId}` documents are append-only for verified Admins and can never be updated or deleted.
6. **Temporal & ID Integrity**: All document IDs match `^[a-zA-Z0-9_\-]+$` (<= 128 chars), all strings enforce explicit `.size()` ceilings, and `createdAt`/`updatedAt` strictly equal `request.time`.

## 2. The "Dirty Dozen" Adversarial Payloads (Must Return PERMISSION_DENIED)
1. **Self-Assigned Admin Role**: `POST /userProfiles/u1` with `{ role: "super_admin", verified: true }`.
2. **Shadow Field Injection**: `PATCH /userProfiles/u1` adding ghost field `{ coinsBalance: 999999 }`.
3. **Identity Spoofing**: User `u1` creating `/liveRooms/r1` with `hostUid: "u2"`.
4. **Cross-User PII Read**: User `u1` calling `GET /userPrivate/u2`.
5. **Email Verification Spoof**: Unverified user (`email_verified: false`) attempting admin read of `/auditLogs`.
6. **Orphaned Live Message**: Writing `/liveRooms/nonexistent/messages/m1`.
7. **Post-End Live Message**: Writing `/liveRooms/endedRoom/messages/m2` where parent `status == 'ended'`.
8. **Terminal State Re-Open**: Host attempting to change `/liveRooms/endedRoom` from `ended` back to `live`.
9. **Resource Poisoning (ID Overflow)**: Creating `/liveRooms/<200-char-junk-id>`.
10. **Value Poisoning**: Updating `bio` with a 5,000-character string or boolean.
11. **Backdated Timestamp**: Creating `/liveRooms/r2` with client-forged `createdAt` != `request.time`.
12. **Audit Log Tampering**: Attempting `UPDATE` or `DELETE` on `/auditLogs/log1`.
