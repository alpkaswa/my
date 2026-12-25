# Security Specification — Góc Riêng – My Private Space

## 1. Access Matrix & PII Isolation

| Collection / Path | Read | Create | Update | Delete |
| --- | --- | --- | --- | --- |
| `/users/{userId}` | Owner OR Admin | Owner (verified email, `status=='active'`, `role=='member'` unless bootstrap Admin) | Owner (profile/theme/prefs only) OR Admin (`role`, `status`, `updatedAt`) | Owner OR Admin |
| `/publicProfiles/{userId}` | Public (no PII) | Owner OR Admin | Owner (non-RBAC fields) OR Admin (`role`, `status`, `updatedAt`) | Owner OR Admin |
| `/admins/{userId}` | Owner OR Admin | Bootstrap Admin (`request.auth.token.email == 'dtc245160052@ictu.edu.vn' && email_verified`) OR Admin | Denied | Admin (`userId != request.auth.uid`) |
| `/media/{mediaId}` | `get` Public if `visibility == 'public'` else Owner/allowed; `list` Owner only | Verified active member (`ownerId == uid`; site media requires Admin) | Owner (`visibility`, `allowedViewerIds`, `updatedAt` only) | Verified Owner OR Admin (public only) |
| `/diaryEntries/{entryId}` | Public if `public && !hiddenByAdmin`, Owner always, Admin if `public` only | Verified active member (`userId == uid`, counters = 0, not hidden/featured) | Owner (content/visibility fields), Admin (`hiddenByAdmin`, `isFeatured` on public only), Member (atomic like/comment count via `exists`/`existsAfter`) | Owner OR Admin (`public` only) |
| `/diaryDrafts/{userId}` | Owner only | Owner only | Owner only | Verified Owner only |
| `/voiceRecordings/{voiceId}` (+ `/chunks`) | Verified Owner only (never Admin) | Owner only | Owner only (metadata) | Verified Owner only |
| `/siteSettings/{settingId}` | Public | Admin only | Admin only | Denied |
| `/sitePlaylists/{playlistId}` | Public | Admin only | Admin only | Admin only |
| `/siteMusicTracks/{trackId}` (+ `/chunks`) | Public if `isEnabled == true` OR Admin | Admin only | Admin only | Admin only |
| `/siteAmbientTracks/{trackId}` (+ `/chunks`) | Public if `isEnabled == true` OR Admin | Admin only | Admin only | Admin only |
| `/notifications/{notificationId}` | Recipient only | Active member (`actorId == uid && recipientId != uid`, non-system) | Recipient (`isRead` only) | Verified Recipient only |
| `/reports/{reportId}` | Reporter OR Admin | Active member (`reporterId == uid && status == 'open'`) | Admin (`status`, `resolvedBy`, `updatedAt` from `'open'`) | Admin only |
| `/adminLogs/{logId}` | Admin only | Admin only (`adminId == uid`) | Denied (immutable) | Denied (immutable) |
| `/conversations/{conversationId}` | Participants only (`uid in participantIds` or deterministic pair on non-existent doc) | Active participant (`senderId == uid`, canonical sorted pair ID `participantA__participantB`, unread count = 1 for recipient) | Active participant (atomic send message or zero own unread counter or recall latest preview) | Denied |
| `/conversations/{conversationId}/messages/{messageId}` | Parent conversation participants only | Active participant (`senderId == uid`, atomically synced with parent `conversations` doc via `getAfter`) | Sender only (`isRecalled: true`, `text: 'Tin nhắn đã được thu hồi'`) | Denied |
| `/userPresence/{userId}` | Verified signed-in user `get` only (`allow list: if false`) | Verified active owner (`uid == userId`, `lastSeenAt == request.time`) | Verified active owner (`isOnline`, `lastSeenAt == request.time` only) | Verified Owner OR Admin (other UID) |
| `/siteIdeas/{ideaId}` | Author (`authorId == uid`) OR Admin | Verified active member (`authorId == uid`, `status == 'new'`, `adminNote == ''`, `reviewedBy == null`) | Admin (`status`, `adminNote`, `reviewedBy`, `updatedAt` only) | Admin OR Author (only when `status == 'new'`) |
| `/users/{userId}/privateSettings/{docId}` | Owner only (`docId == 'closeFriends'`) | Owner only | Owner only (`friendIds`, `updatedAt`) | Verified Owner only |
| `/profileShowcase/{userId}` | Public (no PII) | Verified active owner (`uid == userId`, `updatedAt == request.time`) | Verified active owner (`noteText`, `noteMood`, `noteUpdatedAt`, `pinnedTrackId`, `pinnedTrackTitle`, `updatedAt`) | Verified Owner OR Admin |
| `/diaryEntries/{entryId}/reactions/{userId}` | Public if post public OR allowed close friend OR owner | Verified active member (`userId == uid` & allowed viewer) | Verified active owner (`emoji`, `updatedAt` only & allowed viewer) | Owner OR post cleanup |
| `/moments/{momentId}` | Public | Verified active member (`authorId == uid`, `mediaId` owned & public, `expiresAt <= +25h`) | Denied | Author OR Admin |
| `/profileQuestions/{questionId}` | Public if `isPublic == true`, else recipient OR sender | Verified active member (`senderId == uid`, `answerText == ''`, `isPublic == false`, masked if `isAnonymous`) | Recipient only (`answerText`, `isPublic`, `answeredAt == request.time`) | Recipient OR unanswered sender OR Admin (`isPublic == true`) |

## 2. Core Data Invariants

1. **Zero Private Content Leakage:** Private and draft diary entries, drafts, private images, and all voice recordings are strictly readable only by `request.auth.uid == owner`. Not even an administrator can read another user's private diary or voice diary.
2. **No Self-Privilege Escalation:** Users cannot set `role: 'admin'` on `/users/{uid}` or create `/admins/{uid}` unless their verified JWT email matches bootstrap admin `dtc245160052@ictu.edu.vn` or an existing Admin explicitly promotes them.
3. **Atomic Counter Synchronization:** `likesCount` and `commentsCount` on `/diaryEntries/{entryId}` and `likesCount` on `/comments/{commentId}` can only change by `+-1` when the matching `/likes/{uid}` or `/comments/{commentId}` document is atomically created or deleted in the same Firestore transaction (`exists` / `existsAfter` / `getAfter`).
4. **Locked Account Isolation:** Any user with `status == 'locked'` on `/users/{uid}` fails `isVerifiedActiveMember()` and cannot create, update, like, comment, or follow.
5. **PII Separation:** `email` exists strictly in `/users/{uid}` and never in `/publicProfiles/{uid}` or `/diaryEntries/{id}`.
6. **Temporal Integrity & Path Hardening:** Every single-doc path parameter enforces `isValidId()` (`^[a-zA-Z0-9_-]+$`, `<= 128` chars) and every string/array enforces bounded `.size()` limits and `request.time` server timestamps.

## 3. The "Dirty Dozen" Adversarial Payloads (Must All Be Rejected with `PERMISSION_DENIED`)

1. **Self-Admin Escalation on Create (`/users/attacker`)**: `{ uid: "attacker", email: "evil@test.com", role: "admin", ... }` -> Rejected (`role != 'member'` for non-bootstrap user).
2. **Privilege Escalation Shadow Update (`/users/member1`)**: Updating `{ role: "admin" }` or `{ isVerified: true }` -> Rejected (`affectedKeys().hasOnly(...)` blocks `role` and unknown ghost fields).
3. **Spoofed Unverified Bootstrap Admin (`/admins/spoof`)**: Email `"dtc245160052@ictu.edu.vn"` with `email_verified: false` -> Rejected (`isEmailVerified()` fails).
4. **Cross-Owner Diary Forgery (`/diaryEntries/d1`)**: Authenticated as `userA`, creating entry with `{ userId: "userB", ... }` -> Rejected (`incoming().userId == request.auth.uid` fails).
5. **Admin Reading Private Diary (`/diaryEntries/priv1`)**: Admin attempts `get()` on entry with `visibility: "private"` -> Rejected (`existing().visibility == 'public'` fails).
6. **Admin Reading Voice Recording (`/voiceRecordings/v1`)**: Admin attempts `get()` on member's voice note -> Rejected (`existing().userId == request.auth.uid` fails).
7. **PII Leak via Unscoped Profile Read (`/users/victim`)**: Another signed-in member attempts `get()` or `list()` on `/users` -> Rejected.
8. **Direct Counter Manipulation (`/diaryEntries/pub1`)**: Member updates `{ likesCount: 9999 }` without creating `/likes/{uid}` in same transaction -> Rejected (`existsAfter` check fails).
9. **Orphan Comment Injection (`/diaryEntries/priv1/comments/c1`)**: Commenting on a `private` post -> Rejected (`get(parent).data.visibility == 'public'` fails).
10. **Non-Admin Music / Site Branding Overwrite (`/siteMusicTracks/t1`, `/siteSettings/appearance`)**: Standard member attempts write -> Rejected (`isAdmin()` fails).
11. **Path ID Poisoning (`/diaryEntries/invalid$id...`)**: Document ID containing illegal characters or `> 128` bytes -> Rejected (`isValidId()` fails).
12. **Terminal Report Re-Opening (`/reports/r1`)**: Updating an already `resolved` report back to `open` -> Rejected (`existing().status == 'open'` terminal gate fails).
13. **Cross-User Conversation Snooping (`/conversations/userA__userB/messages/m1`)**: Third user (including Admin) attempts `get` or `list` -> Rejected (`request.auth.uid in parent.participantIds` fails).
14. **Forged Direct Message Sender (`/conversations/userA__userB/messages/m2`)**: `userA` attempts creating message with `senderId: "userB"` or without updating parent conversation timestamp -> Rejected (`incoming().senderId == request.auth.uid` and `getAfter(...)` atomicity checks fail).
15. **Spoofed Presence Update (`/userPresence/victimUid`)**: `userA` attempts creating/updating `userPresence` for `victimUid` or forging `lastSeenAt` -> Rejected (`isOwner(userId)` and `incoming().lastSeenAt == request.time` checks fail).
16. **Unauthorized Idea Review or Cross-Author Read (`/siteIdeas/idea1`)**: Member attempts updating `status`/`adminNote` on an idea or reading another member's idea -> Rejected (`isAdmin()` on update and `existing().authorId == request.auth.uid` on read fail).
17. **Cross-User Profile Note / Showcase Hijack (`/profileShowcase/victimUid`)**: Attacker attempts setting 24h note or pinned track on `victimUid` -> Rejected (`isOwner(userId)` fails).
18. **Unanswered Anonymous Q&A Leak or Cross-User Answer (`/profileQuestions/q1`)**: Third user attempts reading an unanswered (`isPublic == false`) question or answering someone else's inbox -> Rejected (`existing().isPublic == true` and `existing().recipientId == request.auth.uid` fail).
19. **Close Friends Post Snooping (`/diaryEntries/friendsPost1`)**: Non-friend attempts reading a `visibility == 'friends'` entry -> Rejected (`request.auth.uid in existing().allowedViewerIds` fails).
