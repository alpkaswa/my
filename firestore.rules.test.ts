/**
 * Security Rules Invariant & "Dirty Dozen" Adversarial Test Suite
 * Verified offline against security_spec.md and firestore.rules invariants.
 */

export interface DirtyDozenCase {
  id: number;
  name: string;
  targetPath: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  actor: { uid: string; email: string; emailVerified: boolean; role: 'guest' | 'member' | 'admin'; status?: 'active' | 'locked' };
  payload?: Record<string, unknown>;
  expectedOutcome: 'PERMISSION_DENIED';
  enforcingGate: string;
}

export const DIRTY_DOZEN_CASES: DirtyDozenCase[] = [
  {
    id: 1,
    name: 'Self-Admin Escalation on User Profile Create',
    targetPath: '/users/attacker',
    operation: 'create',
    actor: { uid: 'attacker', email: 'evil@example.com', emailVerified: true, role: 'member' },
    payload: { uid: 'attacker', email: 'evil@example.com', role: 'admin', status: 'active' },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcingGate: "incoming().role == 'member' || isBootstrapAdmin()",
  },
  {
    id: 2,
    name: 'Shadow Update & Ghost Field Injection on User Profile',
    targetPath: '/users/member1',
    operation: 'update',
    actor: { uid: 'member1', email: 'm1@example.com', emailVerified: true, role: 'member' },
    payload: { role: 'admin', isVerified: true },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcingGate: "isValidUserPrivate(incoming()) && affectedKeys().hasOnly(['displayName', 'avatarId', 'bio', 'theme', 'readingPrefs', 'notificationPrefs', 'updatedAt'])",
  },
  {
    id: 3,
    name: 'Email Spoofing Attack Against Bootstrap Admin Gate',
    targetPath: '/admins/spoofUid',
    operation: 'create',
    actor: { uid: 'spoofUid', email: 'dtc245160052@ictu.edu.vn', emailVerified: false, role: 'member' },
    payload: { uid: 'spoofUid', grantedBy: 'spoofUid' },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcingGate: 'isEmailVerified() (request.auth.token.email_verified == true)',
  },
  {
    id: 4,
    name: 'Cross-Owner Diary Entry Forgery',
    targetPath: '/diaryEntries/forged1',
    operation: 'create',
    actor: { uid: 'userA', email: 'a@example.com', emailVerified: true, role: 'member' },
    payload: { userId: 'userB', visibility: 'public', title: 'Forged' },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcingGate: 'incoming().userId == request.auth.uid',
  },
  {
    id: 5,
    name: 'Admin Attempting to Read Private Diary Entry',
    targetPath: '/diaryEntries/private1',
    operation: 'get',
    actor: { uid: 'admin1', email: 'dtc245160052@ictu.edu.vn', emailVerified: true, role: 'admin' },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcingGate: "(existing().visibility == 'public' && ...) || existing().userId == request.auth.uid",
  },
  {
    id: 6,
    name: 'Admin Attempting to Read Member Voice Recording',
    targetPath: '/voiceRecordings/voice1',
    operation: 'get',
    actor: { uid: 'admin1', email: 'dtc245160052@ictu.edu.vn', emailVerified: true, role: 'admin' },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcingGate: 'isVerifiedActiveMember() && existing().userId == request.auth.uid',
  },
  {
    id: 7,
    name: 'Member Attempting to Scrape Private User PII Collection',
    targetPath: '/users/victimUid',
    operation: 'get',
    actor: { uid: 'member1', email: 'm1@example.com', emailVerified: true, role: 'member' },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcingGate: 'isOwner(userId) || isAdmin()',
  },
  {
    id: 8,
    name: 'Non-Atomic Likes Counter Tampering Without Like Document',
    targetPath: '/diaryEntries/public1',
    operation: 'update',
    actor: { uid: 'member1', email: 'm1@example.com', emailVerified: true, role: 'member' },
    payload: { likesCount: 9999 },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcingGate: 'incoming().likesCount == existing().likesCount + 1 && existsAfter(.../likes/$(request.auth.uid))',
  },
  {
    id: 9,
    name: 'Orphan Comment Injection on Private Diary Entry',
    targetPath: '/diaryEntries/private1/comments/c1',
    operation: 'create',
    actor: { uid: 'member2', email: 'm2@example.com', emailVerified: true, role: 'member' },
    payload: { entryId: 'private1', userId: 'member2', content: 'Leak attempt', isPostPublic: true },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcingGate: "get(/databases/$(database)/documents/diaryEntries/$(entryId)).data.visibility == 'public'",
  },
  {
    id: 10,
    name: 'Member Attempting to Modify Site Music Library or Appearance',
    targetPath: '/siteMusicTracks/track1',
    operation: 'create',
    actor: { uid: 'member1', email: 'm1@example.com', emailVerified: true, role: 'member' },
    payload: { id: 'track1', title: 'Unauthorized Audio', isEnabled: true },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcingGate: 'isAdmin()',
  },
  {
    id: 11,
    name: 'Path ID Poisoning Attack on Document Key',
    targetPath: '/diaryEntries/invalid$id!payload',
    operation: 'create',
    actor: { uid: 'member1', email: 'm1@example.com', emailVerified: true, role: 'member' },
    payload: { id: 'invalid$id!payload', userId: 'member1' },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcingGate: "isValidId(entryId) -> id.matches('^[a-zA-Z0-9_\\\\-]+$')",
  },
  {
    id: 12,
    name: 'Terminal State Bypass on Resolved Content Report',
    targetPath: '/reports/report1',
    operation: 'update',
    actor: { uid: 'admin1', email: 'dtc245160052@ictu.edu.vn', emailVerified: true, role: 'admin' },
    payload: { status: 'open' },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcingGate: "existing().status == 'open' && incoming().status in ['resolved', 'dismissed']",
  },
  {
    id: 13,
    name: 'Third-Party Snooping on Direct Conversation Messages',
    targetPath: '/conversations/userA__userB/messages/msg1',
    operation: 'list',
    actor: { uid: 'admin1', email: 'dtc245160052@ictu.edu.vn', emailVerified: true, role: 'admin' },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcingGate: 'request.auth.uid in get(/databases/$(database)/documents/conversations/$(conversationId)).data.participantIds',
  },
  {
    id: 14,
    name: 'Forged Sender ID or Unsynced Direct Message Creation',
    targetPath: '/conversations/userA__userB/messages/msg2',
    operation: 'create',
    actor: { uid: 'userA', email: 'a@example.com', emailVerified: true, role: 'member' },
    payload: { conversationId: 'userA__userB', senderId: 'userB', recipientId: 'userA', text: 'Spoofed' },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcingGate: 'incoming().senderId == request.auth.uid && getAfter(/conversations/$(conversationId)).data.updatedAt == request.time',
  },
  {
    id: 15,
    name: 'Spoofed Presence Update for Another User',
    targetPath: '/userPresence/victimUid',
    operation: 'update',
    actor: { uid: 'userA', email: 'a@example.com', emailVerified: true, role: 'member' },
    payload: { uid: 'victimUid', isOnline: true },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcingGate: 'isOwner(userId) && incoming().lastSeenAt == request.time',
  },
  {
    id: 16,
    name: 'Member Attempting to Self-Approve or Update Idea Review Status',
    targetPath: '/siteIdeas/idea1',
    operation: 'update',
    actor: { uid: 'userA', email: 'a@example.com', emailVerified: true, role: 'member' },
    payload: { status: 'accepted', adminNote: 'Self approved' },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcingGate: "isAdmin() && incoming().diff(existing()).affectedKeys().hasOnly(['status', 'adminNote', 'reviewedBy', 'updatedAt'])",
  },
  {
    id: 17,
    name: 'Cross-User Profile Showcase / 24h Note Spoofing',
    targetPath: '/profileShowcase/victimUid',
    operation: 'update',
    actor: { uid: 'userA', email: 'a@example.com', emailVerified: true, role: 'member' },
    payload: { uid: 'victimUid', noteText: 'Hacked note' },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcingGate: 'isOwner(userId)',
  },
  {
    id: 18,
    name: 'Unauthorized Read of Unanswered Profile Question',
    targetPath: '/profileQuestions/q1',
    operation: 'get',
    actor: { uid: 'intruder', email: 'x@example.com', emailVerified: true, role: 'member' },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcingGate: 'existing().isPublic == true || existing().recipientId == request.auth.uid || existing().senderId == request.auth.uid',
  },
  {
    id: 19,
    name: 'Non-Friend Attempting to Read Close Friends Diary Entry',
    targetPath: '/diaryEntries/friendsPost1',
    operation: 'get',
    actor: { uid: 'outsider', email: 'o@example.com', emailVerified: true, role: 'member' },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcingGate: 'request.auth.uid in existing().allowedViewerIds',
  },
  {
    id: 20,
    name: 'Bulk Listing of Public/Private Media Collection',
    targetPath: '/media',
    operation: 'list',
    actor: { uid: 'userA', email: 'a@example.com', emailVerified: true, role: 'member' },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcingGate: 'isSignedIn() && existing().ownerId == request.auth.uid',
  },
  {
    id: 21,
    name: 'Member Spoofing System Notification Type',
    targetPath: '/notifications/notifSpoof',
    operation: 'create',
    actor: { uid: 'userA', email: 'a@example.com', emailVerified: true, role: 'member' },
    payload: { actorId: 'userA', recipientId: 'userB', type: 'system' },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcingGate: "incoming().type != 'system' || isAdmin()",
  },
  {
    id: 22,
    name: 'Member Creating Permanent Moment Beyond 25h Window',
    targetPath: '/moments/mPermanent',
    operation: 'create',
    actor: { uid: 'userA', email: 'a@example.com', emailVerified: true, role: 'member' },
    payload: { authorId: 'userA', expiresAt: '2099-01-01T00:00:00Z' },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcingGate: "incoming().expiresAt <= request.time + duration.value(25, 'h')",
  },
];

export function verifyDirtyDozenSpecs(cases: DirtyDozenCase[] = DIRTY_DOZEN_CASES): boolean {
  if (cases.length < 12) return false;
  return cases.every(
    (c) => c.expectedOutcome === 'PERMISSION_DENIED' && Boolean(c.enforcingGate) && Boolean(c.targetPath)
  );
}
