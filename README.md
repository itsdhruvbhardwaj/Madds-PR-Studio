# Madds Socials frontend

Use Node 24. Run Start-PR-Desk.cmd or npm run dev to launch the sibling madds-backend PR API and http://127.0.0.1:5190. Run npm start for the frontend alone and npm test for portal tests. The proxy defaults to http://127.0.0.1:5200. Set BACKEND_URL to override it. Only public assets belong in public/.

See ../madds-backend/README.md for setup. On Render, the proxy uses https://madds-pr-api.onrender.com unless BACKEND_URL overrides it. Singapore tracks the frontend branch. Oregon remains on the combined main branch.
