# Madds | Socials

Requires Node.js 24. Run npm.cmd ci once, then run npm.cmd start or double-click Start-PR-Desk.cmd, then open http://127.0.0.1:5190/.

## Set up Google sign-in

1. In Firebase, register a web app and enable the Google provider under Authentication.
2. Add 127.0.0.1 under Authentication Settings > Authorized domains for this local URL.
3. Copy .env.example to .env. Fill in the four FIREBASE values from the web app configuration. Use the browser API key. No service account key or OAuth client secret is required.
4. Set PR_ADMIN_EMAILS to the verified Google email addresses for admins, separated by commas. Restart the server.
5. Choose Admin login from the homepage. Under Team, grant access to a team member's Google email. For an existing member, use Link existing team member to preserve assignments. Members choose Team login and use the exact email granted access.

Firebase authenticates Google accounts. The local database controls roles and retains campaign, task, and submission data. The app listens on loopback. On Render, the app uses Render's HTTPS URL automatically. Add the deployed hostname to Firebase authorized domains before using it with a remote team.

## Post tasks and comment limits

In **Team > Profile**, save the usernames you use on each platform. For each post task, choose the account you used and attach a screenshot showing the username and comment. Instagram post tasks require only the username and screenshot. For other platforms, include a published link if requested. Ordinary link submissions are unchanged.

Admins can set **Comments per username** on each regular or urgent post task. It defaults to one and works alongside **Submissions per member**. The same handle shares its allowance across all members on that task, ignoring case and a leading @. Pending and rejected comments count. Editing a proof keeps the original username and uses no additional slot. Earlier proofs without a recorded username remain in history and cannot count towards a specific account.

Before uploading a new or replacement screenshot to Cloudinary, the server reads it with Tesseract using English and Hindi models installed with npm. A readable comment and a matching author are required. The check ignores capitalization and a leading @, and keeps periods, underscores and digits significant. If the check fails, choose the correct account or crop the image to one complete comment with the author visible. A failed check uses no submission slot.

Members can see the extracted text in submission history. Admins should compare it with the screenshot in **Assignments** before approving work. OCR can misread text and cannot establish account ownership or screenshot authenticity. Existing proofs keep their history. To edit a proof that predates OCR, attach a new screenshot.

## Client reports and project finances

Download the client report from **Admin > Projects**. The summary counts approved work. Each platform with approved work has a worksheet combining published links and task proofs. Both client and member reports include the comment text extracted from task screenshots when available.

In **Admin > Finance**, select a project and record each client payment and any expenses outside team pay. Voiding an incorrect entry removes it from totals and keeps it in the history. Permanently deleting a project also deletes its finance entries.

Approved work is included in team costs at the rate earned. When a salary claim is marked paid, each project counts only its share of that claim. **Spent** includes paid team earnings and other expenses. Cash balance subtracts spent from receipts. **After all costs** also deducts unpaid team earnings. Avoid entering team pay again as an expense.

## Admin email

Set RESEND_API_KEY to a sending key for the verified domain in the server environment. RESEND_FROM_NAME and RESEND_FROM_EMAIL default to Madds Socials and team@maddsofficial.com. Replies go to madds.support@gmail.com by default. Admins can also direct replies to their signed-in email or to the sender address if it has an inbox or forwarding.

In Admin > Email, choose individual members, a project, a group or all active members. Review the recipients and message before sending. Each recipient gets a private copy. Email history contains message text, recipient addresses and Resend acceptance results, visible to admins only. Check the Resend dashboard for delivery and bounce details, particularly before retrying an unconfirmed send.

## Project layout
The browser application lives in frontend/public. The Node API and database access live in backend. One server hosts both on the same origin so Google sign-in and session cookies work without cross-origin configuration.

## PostgreSQL setup

SQLite remains the local default. To use PostgreSQL, run npm ci and set DATABASE_URL in your local .env or the host's environment settings. Keep the URL out of Git and client-side code.

For Neon, create a PostgreSQL project, open Connect, and copy the pooled connection string. Keep the provider's TLS parameters. Paste the entire string as DATABASE_URL. For a local PostgreSQL installation, create an empty database and a login role that owns it, and use that database's connection URL instead.

Start the app with npm start. The app creates its tables on startup. GET /health checks database connectivity. Switching DATABASE_URL to a new database starts a fresh workspace with the sample project. The existing SQLite file is preserved. Move existing project data separately before switching a workspace with real records.

## Deploy from GitHub to Render

For an existing Render service, add DATABASE_URL under Environment and set the build command to npm ci && npm run check. Keep the Firebase environment variables and PR_ADMIN_EMAILS. For a new service, the included render.yaml defines a free Node web service and prompts for DATABASE_URL and the Firebase settings. Add the deployed hostname to Firebase Authentication's authorized domains.

## Account access

Admins sign in with a verified Google account listed in PR_ADMIN_EMAILS. Team members are invited by exact Google email in Admin > Team. The first successful sign-in binds the verified Firebase UID to the account. Admins can revoke or restore team access. Revoking access ends that member's sessions and preserves assignments and submissions. Sessions expire after eight hours, and users can sign out from either workspace.
