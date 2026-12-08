/**
 * Phase 0 Dirty Dozen security assertion specification for firestore.rules.
 * Verified statically against security_spec.md and compiled by TypeScript.
 */
export interface DirtyPayloadCase {
  id: string;
  collection: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  payload: Record<string, unknown>;
  expectedOutcome: 'PERMISSION_DENIED';
  mitigatingPillar: string;
}

export const DIRTY_DOZEN_PAYLOADS: DirtyPayloadCase[] = [
  {
    id: 'DD-01-unauthenticated-student-create',
    collection: 'students/999',
    operation: 'create',
    payload: {id: 999, studentCode: 'FAKE-01', fullName: 'Anon', className: '8Б'},
    expectedOutcome: 'PERMISSION_DENIED',
    mitigatingPillar: 'Auth Gate (isVerifiedUser)',
  },
  {
    id: 'DD-02-unverified-admin-email-spoof',
    collection: 'app_config/main',
    operation: 'update',
    payload: {classTitle: 'Hacked', emailVerified: false},
    expectedOutcome: 'PERMISSION_DENIED',
    mitigatingPillar: 'Email Spoofing Guard (email_verified == true)',
  },
  {
    id: 'DD-03-self-assigned-teacher-role',
    collection: 'users/studentUid123',
    operation: 'create',
    payload: {uid: 'studentUid123', role: 'teacher', email: 'student@example.com'},
    expectedOutcome: 'PERMISSION_DENIED',
    mitigatingPillar: 'Tiered Identity Integrity',
  },
  {
    id: 'DD-04-shadow-ghost-field-topic',
    collection: 'topics/10',
    operation: 'create',
    payload: {id: 10, title: 'Topic', isVerified: true, extraGhost: 'hack'},
    expectedOutcome: 'PERMISSION_DENIED',
    mitigatingPillar: 'Validation Blueprint (hasOnly)',
  },
  {
    id: 'DD-05-path-id-poisoning',
    collection: `topics/${'x'.repeat(200)}`,
    operation: 'create',
    payload: {id: 10, title: 'Overflow ID'},
    expectedOutcome: 'PERMISSION_DENIED',
    mitigatingPillar: 'Path Variable Hardening (isValidId)',
  },
  {
    id: 'DD-06-student-list-all-students',
    collection: 'students',
    operation: 'list',
    payload: {query: 'unfiltered'},
    expectedOutcome: 'PERMISSION_DENIED',
    mitigatingPillar: 'Secure List Queries (linkedUid == request.auth.uid)',
  },
  {
    id: 'DD-07-student-scrape-invites',
    collection: 'student_invites',
    operation: 'list',
    payload: {query: 'all invites'},
    expectedOutcome: 'PERMISSION_DENIED',
    mitigatingPillar: 'PII / Credential Isolation (allow list: if isTeacher())',
  },
  {
    id: 'DD-08-reclaim-locked-invite',
    collection: 'student_invites/8b-01',
    operation: 'update',
    payload: {linkedUid: 'attackerUid', passwordHash: 'tampered'},
    expectedOutcome: 'PERMISSION_DENIED',
    mitigatingPillar: 'Action-Based Update & Terminal Link Lock',
  },
  {
    id: 'DD-09-cross-student-ledger-read',
    collection: 'students/2/private/ledger',
    operation: 'get',
    payload: {requesterUid: 'student1Uid'},
    expectedOutcome: 'PERMISSION_DENIED',
    mitigatingPillar: 'Master Gate (parent students doc get())',
  },
  {
    id: 'DD-10-cross-student-worksheet-submit',
    collection: 'worksheet_submissions/1_2',
    operation: 'create',
    payload: {worksheetId: 1, studentId: 2, studentUid: 'otherUid'},
    expectedOutcome: 'PERMISSION_DENIED',
    mitigatingPillar: 'Identity Integrity (studentUid == request.auth.uid)',
  },
  {
    id: 'DD-11-client-timestamp-forgery',
    collection: 'topics/11',
    operation: 'create',
    payload: {id: 11, title: 'Backdated', createdAt: '2020-01-01T00:00:00Z'},
    expectedOutcome: 'PERMISSION_DENIED',
    mitigatingPillar: 'Temporal Integrity (request.time)',
  },
  {
    id: 'DD-12-unbounded-answers-array',
    collection: 'worksheet_submissions/1_1',
    operation: 'create',
    payload: {answersCount: 100},
    expectedOutcome: 'PERMISSION_DENIED',
    mitigatingPillar: 'Total Array Guarding (size() <= 40)',
  },
];
