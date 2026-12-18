# SafeWallet Cards & Partner Gateway Firestore Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. A `cardProfiles/{userId}` document may only be read or written by the verified authenticated owner (`request.auth.uid == userId && request.auth.token.email_verified == true`) or a verified Admin (`dranchief@gmail.com` with `email_verified == true` or `/admins/{uid}`).
2. Subcollections `/cardProfiles/{userId}/cards/{cardId}` and `/cardProfiles/{userId}/withdrawals/{withdrawalId}` require the parent `/cardProfiles/{userId}` document to exist (Master Gate) and must match `ownerUid == userId == request.auth.uid`.
3. Non-admin users cannot self-assign `founder` billingCycle or forge arbitrary `isAdmin` / `role` shadow fields.
4. `createdAt`, `uid`, `ownerUid`, `cardId`, `cardNumberId`, `transferId`, `partnerId`, `txId`, and `withdrawalId` are immutable once created.
5. `createdAt` on create and `updatedAt` on create/update must equal `request.time`.
6. Once a withdrawal reaches terminal status `completed`, non-admins cannot alter it.
7. `/cardDirectory/{cardNumberId}` stores strictly non-PII SafeWallet routing metadata (`SW88[0-9]{12}`) so verified users across any app version or deployment can resolve a recipient card by exact card number via `get`, while `list` is restricted strictly to the owner or admin (no directory scraping).
8. `/cardTransfers/{transferId}` is an immutable cross-version transfer ledger: only verified senders (`fromUid == request.auth.uid`) targeting an existing `/cardDirectory/{toCardNumber}` with matching `toUid` may create a receipt; only sender, recipient, or admin can read it; only admin can update or delete.
9. `/partnerApplications/{partnerId}` stores external platform/website partnership applications. Applicants MUST create with `status == "pending_review"`, `antiScamChecklistAccepted == true`, valid HTTPS website URL, valid EVM `treasuryWallet`, and valid `SW88` `treasuryCardNumber`. Only a verified Admin can approve, reject, suspend, or adjust limits / `apiKeyPrefix`. Raw API keys are NEVER stored in Firestore.
10. `/merchantTransactions/{txId}` is an immutable ledger of real merchant charge & payout settlements readable only by the owning partner (`partnerOwnerUid == request.auth.uid`) or a verified Admin.
11. `/userVaults/{userId}` stores each verified user's AES-256-GCM client-encrypted wallet vault so their first permanent wallet, private key, and recovery phrase never regenerate across deployments or devices. It is strictly owner-only (`isOwner(userId)` — not even Admins can read or modify it, and `list` is forbidden). `uid`, `primaryWalletAddress`, and `createdAt` are immutable once created and can only be removed if the owner explicitly deletes `/userVaults/{userId}`.
12. `/systemConfig/{configId}` (restricted strictly to `configId == "live_ui_config"`) stores non-PII live UI branding, theme hex colors, SEO metadata, feature flags, and announcements managed by the Founder Admin and 7-AI Executive Council. Public `get` is permitted for `live_ui_config` only (`list` and `delete` are forbidden), while `create` and `update` are strictly restricted to verified Admins (`isAdmin()`) with full schema, hex-color, bounded-array, and `request.time` validation.

## 2. The "Dirty Dozen" Adversarial Payloads (All Must Return PERMISSION_DENIED)
1. Unauthenticated read of `/cardProfiles/userA`, `/userVaults/userA`, `/cardDirectory/SW88123456789012`, `/cardTransfers/tr_1`, or `/partnerApplications/p_1`
2. Cross-user & admin-overreach read: `userB` or even an Admin attempting `get` or `list` on `/userVaults/userA`, or `userB` attempting `get`/`list` on `/cardProfiles/userA/cards` or `/partnerApplications/p_userA`
3. Unverified email spoof: user with `email == 'dranchief@gmail.com'` and `email_verified == false` attempting admin approval on `/partnerApplications/p_1` or writing `/systemConfig/live_ui_config`
4. Identity spoofing: `userA` writing `/userVaults/userB`, `/partnerApplications/p_1` with `ownerUid: "userB"`, or `/cardTransfers/tr_1` with `fromUid: "userB"`
5. Shadow field injection: `userA` or admin adding `"isAdmin": true`, `"rawMnemonic": "..."`, `"rawApiKey": "sw_live_..."`, or `"cvv": "123"` to any document including `/systemConfig/live_ui_config`
6. Path ID poisoning: `partnerId`, `userId`, or `cardId` with invalid characters (`../evil`), `configId != "live_ui_config"`, or `cardNumberId` not matching `^SW88[0-9]{12}$`
7. Orphaned write: creating `/cardProfiles/userA/cards/c1` or `/partnerApplications/p_1` before `/cardProfiles/userA` exists
8. Self-approval & non-admin config escalation: non-admin applicant creating `/partnerApplications/p_1` with `status: "approved"`, or non-admin attempting to write or delete `/systemConfig/live_ui_config`
9. Client timestamp forgery: creating or updating any document with client timestamp != `request.time`
10. Anti-scam bypass: submitting `/partnerApplications/p_1` with `antiScamChecklistAccepted: false` or non-HTTPS `websiteUrl: "http://evil.com"`
11. Immutable primary wallet & terminal lock tampering: attempting to overwrite `primaryWalletAddress` on `/userVaults/userA` during update, suspended partner trying to update `/partnerApplications/p_1`, or non-admin trying to modify `/merchantTransactions/tx_1`
12. Value poisoning & recipient spoofing: setting `balanceUsd` to a string, `encryptedPayload` exceeding max size, `accentColorHex` to invalid CSS (`javascript:alert(1)`), `hiddenTabs.size() > 6`, `grossUsd <= 0`, or writing a transfer where `toUid` does not match `/cardDirectory/{toCardNumber}.ownerUid`
