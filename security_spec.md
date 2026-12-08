# Security Specification & Red-Team TDD

## 1. Core Data Invariants
1. **Active Member & Spoof-Proof Bootstrap Identity**: Unauthenticated users and arbitrary signups without a provisioned `/users/{uid}` or `/admins/{uid}` profile have zero read/write access across all collections (`isActiveMember()`). The bootstrapped Google admin email (`osorjamaa9ipe@moes.edu.mn`) strictly requires `email_verified == true` to prevent Email/Password spoofing.
2. **No Self-Assigned Teacher Role**: Only the bootstrapped verified Google teacher (`osorjamaa9ipe@moes.edu.mn`), an explicit UID in `/admins/{uid}`, or the very first teacher initializing an empty database (`!exists(app_config/main)`) holds teacher privileges. Standard users cannot write `/admins`, `/app_config`, `/classes`, `/topics`, `/homeworks`, `/exams`, `/worksheets`, `/worksheet_problems`, `/attendance`, `/activity_scores`, `/exam_results`, or `/homework_submissions`.
3. **PII & Cross-Student Isolation**: `/users/{uid}` (email), `/students/{studentId}`, `/students/{studentId}/private/ledger`, `/homework_submissions`, `/exam_results`, `/attendance`, `/activity_scores`, and `/worksheet_submissions` are strictly isolated to the owning student (`linkedUid == request.auth.uid` / `studentUid == request.auth.uid`) or a verified teacher.
4. **One-Time Invite Claiming**: `/student_invites/{codeLower}` denies `list` to non-teachers, allows exact `get` only to verified users, and restricts student-side `update` strictly to setting `linkedUid = request.auth.uid` once when `existing().linkedUid == ''`.
5. **Atomicity & Master Gate**: `/students/{studentId}/private/ledger` uses `get()` on parent `/students/{studentId}` (`Master Gate`). Student claiming enforces atomic `existsAfter()` / `getAfter()` linkage across `student_invites`, `students`, and `users`.
6. **Strict Schema & Server Timestamps**: Every document write passes `hasAll` + `hasOnly`, string `.size()` bounds, regex ID checks (`^[a-zA-Z0-9_\-]+$`), bounded arrays (`<= 400`), and `request.time` timestamp equality.

## 2. "Dirty Dozen" Adversarial Payloads (Must Return `PERMISSION_DENIED`)
1. **Unauthenticated Write to `students`**: `request.auth == null` attempting to create `/students/999`.
2. **Unverified Email Admin Spoof**: `auth.token.email == 'osorjamaa9ipe@moes.edu.mn'` with `email_verified: false` attempting to read/write `/app_config/main`.
3. **Self-Assigned Teacher Privilege Escalation**: Student creates `/users/{uid}` with `{ role: 'teacher', ... }`.
4. **Ghost Field ("Shadow Update") on `topics`**: Teacher sends `{ ..., isOfficialSecret: true }` beyond `hasOnly`.
5. **Path ID Poisoning (1.5KB ID)**: Request targeting `/topics/${'a'.repeat(500)}`.
6. **Student Listing All Students**: Student queries `list` on `/students` without `where('linkedUid', '==', uid)`.
7. **Student Listing `student_invites`**: Student attempts `list` on `/student_invites` to scrape codes/password hashes.
8. **Re-claiming Already Claimed Invite**: Second user attempts `update` on `/student_invites/8b-01` where `linkedUid != ''` or modifies `passwordHash`.
9. **Cross-Student Private Ledger Read**: Student A calls `get` on `/students/{studentB}/private/ledger`.
10. **Cross-Student Worksheet Submission Tampering**: Student A writes `/worksheet_submissions/1_999` with `studentUid = studentB_uid`.
11. **Client Timestamp Forgery**: Creating `/topics/10` with a client string/past Date instead of `request.time`.
12. **Blanket Unbounded Array Exhaustion**: Writing `answers` array with `> 40` entries in `/worksheet_submissions`.
