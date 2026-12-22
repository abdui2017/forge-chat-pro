# Forge Chat Pro — product requirements

## Product direction

Forge Chat Pro is a friendly, light-mode community app with app-owned email/password accounts. It does not use Manus sign-in. Email verification is not required. The app has no phone-number or PSTN-dialing feature.

## Implemented account and community behavior

- Sign up, sign in, and session state are handled by Better Auth and stored in the app database. No seeded people or chosen-name admin badges are used.
- The first account created while the app is privately deployed claims the one-time app-admin role. Subsequent accounts are regular members. Keep registration private until the intended first administrator has registered; the app does not currently provide an admin-transfer workflow.
- App administrators can create servers and choose whether all accounts join or only selected invitees join. Server membership and roles are persisted.
- Members can discover real users, send and accept friend requests, and exchange direct messages only after becoming accepted friends.
- Server messages and direct messages are stored with sender identity and creation timestamps. Server owners, moderators, and the app administrator can review server message history and timestamps.
- Server owners and authorized administrators/moderators can manage moderation and member bans; protected server actions are authorized on the backend.
- Emoji chat, per-device call alerts, real friend-only 1:1 voice/video calls, transmitted screen sharing, and a small solo memory game are available in the client experience.

## Current boundaries and remaining work

- Calls use authenticated database signaling and browser WebRTC between accepted friends; they are 1:1, not group or telephone-network calls. Camera/microphone access requires a secure context, browser support, permission, and a working device. STUN-only connectivity cannot reach every restrictive network; those cases need TURN relay infrastructure.
- Screen sharing replaces the outgoing video track while a call is connected. Browser support, user gesture, screen-capture permission, and an active call are required.
- Remote incoming-call push requires an HTTPS service worker, a supported push browser/device, and user permission on that device. Clicking an alert opens Forge so the person can answer there; browsers do not reliably permit answering a camera/microphone call directly from a background notification. Background audio ringing and delivery are not universal guarantees.
- The game is a solo memory game, not a multiplayer activity.
- Account signup is intentionally unverified. The email field accepts arbitrary sign-in IDs; ordinary email addresses are kept, while non-email text is mapped to a reserved, non-deliverable address so it can be used consistently at sign-in. No email is sent, and the identifier is not proven to belong to the registrant.
- The first-admin claim is suitable only for a private initial deployment until a controlled registration policy and admin transfer/recovery path are provided.
