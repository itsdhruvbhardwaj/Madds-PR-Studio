# Madds PR Studio

Requires Node.js 24. Run npm.cmd start or double-click Start-PR-Desk.cmd, then open http://127.0.0.1:5190/.

## Set up Google sign-in

1. In Firebase, register a web app and enable the Google provider under Authentication.
2. Add 127.0.0.1 under Authentication Settings > Authorized domains for this local URL.
3. Copy .env.example to .env. Fill in the four FIREBASE values from the web app configuration. Use the browser API key. No service account key or OAuth client secret is required.
4. Set PR_ADMIN_EMAILS to the verified Google email addresses for admins, separated by commas. Restart the server.
5. Choose Admin login from the homepage. Under Team, grant access to a team member's Google email. For an existing member, use Link existing team member to preserve assignments. Members choose Team login and use the exact email granted access.

Firebase authenticates Google accounts. The local database controls roles and retains campaign, task, and submission data. The app listens on loopback. Deploy behind HTTPS and update PR_ORIGIN and Firebase authorized domains before using it with a remote team.

## Project layout
The browser application lives in frontend/public. The Node API and SQLite access live in backend. One server hosts both on the same origin so Google sign-in and session cookies work without cross-origin configuration.

## Deploy from GitHub to Render
Connect this repository as a Render Blueprint. The included render.yaml defines a free Node web service for preview only. Render can discard its SQLite data when the service restarts, spins down, or redeploys. Use sample data on the hosted preview. For durable local storage, use the Windows launcher. Enter the four FIREBASE values and PR_ADMIN_EMAILS in Render when prompted. The project uses Render's assigned HTTPS origin automatically. Add the assigned hostname to Firebase Authentication's Authorized domains after the service is created. The local .env and SQLite data stay outside Git. The hosted preview starts with an empty database.
