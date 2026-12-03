# Firebase/mobile release gate

Firebase Hosting serves client/dist; Socket.IO uses a single ephemeral HTTPS Node host (Render Free). No persistent volume, SQLite or Firebase Database. Restart or sleep clears server RAM. Set CLIENT_ORIGINS to the exact Firebase Hosting domains and VITE_BACKEND_URL to the backend origin before building. 

## Deploy
Set client/.env.production.local using client/.env.example before build. From repository root, after backend is reachable:
```sh
npm ci --prefix server
npm ci --prefix client
npm --prefix server test
npm --prefix client run build
firebase login
firebase deploy --only hosting --project blockblast-mutiple-online
```
Start backend from server directory with npm start (or configure the Render service working directory). Never commit a service-account key. Validate /api/leaderboard and direct HTTPS Socket.IO connection.

## Acceptance (not yet executed)
- Android Chrome 360x800 and 412x915; iPhone Safari 375x667, 390x844, 430x932. Portrait/landscape, safe areas, keyboard, fast drag, final pointer position, second finger, interruption and rotation.
- Two independent sessions in Co-op; concurrent moves from same revision, only one accepted, both boards/score/trays converge; repeat line clear and restart.
- Reconnect within 60 seconds and verify state; expired session returns to lobby then rejoin. Test 150/300 ms RTT and intermittent offline.
- Versus, Solo, PvE, Training, leaderboard, invite link, back/leave and refresh. Record screenshots, video, test logs, RTT and frame times.
- Physical Android/iPhone acceptance remains separate from browser emulation.

## GitHub Actions release
The non-secret defaults are project `blockblast-mutiple-online` and backend `https://blockblast-backend-hj5k.onrender.com`; repository variables can override them. Configure a least-privilege Hosting deployment service account in the `FIREBASE_SERVICE_ACCOUNT` secret (never in source). Configure the firebase-production environment and run Firebase Hosting release manually on main. The workflow blocks deployment unless build, Co-op unit tests, and the backend leaderboard health check pass. It collects third-party notices into the deployed build. Review missing upstream notice files before release. Browser emulation and physical-device acceptance are still separate gates.

## Verification follow-up
The previous PR head `1c6f1c2` passed GitHub Actions run 47043194381 (dependency install, Co-op unit tests, Vite build, license collection, artifact upload). Deploy was skipped by design. The subsequent patch adjusts mobile viewport sizing, tray dimensions, recovery listeners, Versus input validation and limits profile API fields. Removed Vercel analytics initialization and new IP collection. This does not remove historical IP data from existing SQLite files. Full browser/physical-device and deployed acceptance remain pending.

## RAM-only release
All application state is ephemeral. Legacy tracked database files and generated bundles are removed from the current tree, not retroactively from Git history. Do not restore or publish those database files. Hosting providers can retain operational logs independently. Public source is for personal learning, not unauthorized public rehosting.
