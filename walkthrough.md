# Security Summary

This pass audited and hardened the application across client UI, Firebase Firestore security rules, and the Express server layer to prevent unauthorized access, privilege escalation, internal architecture disclosure, and malformed media injection.

## Summary of Fixes Applied
1. **Removed Exposed Internals from UI & Errors**
   - `src/components/SettingsModule.tsx`: Removed the SQL schema viewer/copy panel, Firebase Project ID and Firestore Database ID displays, and internal security telemetry cards (`scrypt`, session storage mode, environment secret source, RLS status, active session/lockout/failed-login counts). Retained Store Settings, Password Change (authorized users), and Audit Logs (`audit.view`).
   - `src/lib/firebase.ts` & `src/components/ErrorBoundary.tsx`: Replaced raw JSON serialization of auth metadata (UID, email, tenant, provider details) and database paths in client errors with clean generic messages.
2. **Strict Media Validation (Client + Database Rules)**
   - `src/utils/security.ts`: Added strict MIME, base64 payload, and size allowlist validators (`isSafeImageDataUrl`, `getSafeAvatarUrl`, `isSafeAudioDataUrl`).
   - Wired across `src/App.tsx`, `src/components/ProfileModule.tsx`, `src/components/MembersSmsModule.tsx`, and `src/services/firestoreRepository.ts`.
   - `firestore.rules`: Added `isOptAvatarDataUrl` (`image/jpeg|jpg|png|webp` base64, ≤200 KB) on staff profiles, staff directory, and member SMS avatars, and tightened `voice_data_url` (`audio/webm|mp4|ogg|mpeg|wav|aac` base64, ≤450 KB).
3. **Hardened Firestore Security Rules (`firestore.rules`)**
   - Blocked `users.manage` non-admin privilege escalation to `admin` or assignment of `users.manage` / `roles.manage` / `settings.manage` on `staff_users` and `staff_invites`.
   - Required `existing().is_active == true` for staff self-profile updates.
   - Enforced query limits on all list endpoints (`<= 500` on `staff_users`, `staff_invites`, `sales`, `sale_returns`, `cash_shifts`, `debt_payments`, `expenses`; `<= 1000` on `sale_items`).
   - Locked terminal `customer_orders` (`completed`/`rejected`), prevented resetting `inventory_sale_applied`, and prevented overwriting an existing `sale_id` unless `isAdmin()`.
   - Eliminated `member_sms_threads` existence probing by requiring the requester's UID in the `threadId` pattern when `resource == null`.
   - Verified `sender_role` against the sender's actual `staff_users` document and confirmed `recipient_uid` exists in `staff_directory` on member SMS creation.
4. **Hardened Express Server (`server.ts`)**
   - Added iframe-compatible `Content-Security-Policy`, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`, `Cross-Origin-Resource-Policy`, and `Strict-Transport-Security`.
   - Decoded request paths and blocked encoded traversal (`..`), null bytes, dotfiles, internal config/rules/source files, and `/src/` in production.
   - Added global per-IP API rate limiting (`180 req/min`) and capped/pruned in-memory rate-limit maps (`5000` entries max).
   - Capped password lengths (`<= 128`) before `scryptSync` and enforced strict email regex on setup/staff routes.
   - Minimized `GET /api/auth/status` to `{ needsSetup }` and restricted `GET /api/security/status` to `admin` without internal implementation flags.
   - Restricted `POST /api/audit` to a strict allowlist of safe client UI actions.
   - Validated `:id` route parameters (`^[a-zA-Z0-9_-]{1,128}$`) across mutation endpoints.
   - Removed the `password_hash` request-body fallback, prevented non-admin `users.manage` escalation/admin modification, and blocked self-deletion on `/api/staff*`.

## PoC Verification
- **Dependency Audit**: `bun audit` checked 515 packages with 0 vulnerabilities found.
- **Static Pattern Audit**: Verified zero occurrences of `dangerouslySetInnerHTML`, `innerHTML`, `outerHTML`, `document.write`, `eval(`, `new Function`, hardcoded secrets, `window.open`, `javascript:`, or `data:text/html` in `src/`, `index.html`, and `server.ts`.
- **Internal File Exposure Check**: Requests targeting `/.env`, `/.data/store.json`, `/firestore.rules`, `/server.ts`, `/firebase-applet-config.json`, or URL-encoded traversal (`/%2e%2e/`) are intercepted and return `404` / `400` before reaching static/Vite handlers.
- **Auth & Privilege Escalation Guards**: Non-admin calls to `GET /api/security/status`, `POST /api/staff` with `role: 'admin'` or privileged permissions, `POST /api/staff/:id/status` on an admin, and `DELETE /api/staff/:id` on an admin or self return `403`/`400`; `POST /api/audit` rejects non-allowlisted action names with `400`.
- **Rules & Build Verification**: Verified `npx eslint firestore.rules`, `npm run lint`, and `npm run build` cleanly prior to deploying `firestore.rules`.
