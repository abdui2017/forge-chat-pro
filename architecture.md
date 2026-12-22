# Forge Chat Pro — architecture and design

Forge Chat Pro is a light-mode community app built on React 19, TypeScript, Vite, Express, tRPC, Better Auth, Drizzle ORM, and MySQL. The application owns account registration and sessions; it does not require a Manus account. Email/password sign-up does not require email verification. Ordinary email addresses are preserved; arbitrary non-email sign-in IDs are deterministically mapped to reserved `.invalid` aliases accepted by Better Auth, and no email is sent. Community data is persisted in the app database rather than browser local storage.

## Experience and visual design

The interface is a responsive, light-mode community workspace with server/channel context, chat-first content, and moderation areas that appear only to authorized roles. It removes seeded sample identities and mock admin labels; account names and roles come from authenticated app records.

For the requested less-template refresh, the selected direction is a **warm neighborhood noticeboard**. A small tail-sample considered utilitarian dispatch notes (0.08), warm neighborhood noticeboard (0.06), and restrained terminal monochrome (0.04); the noticeboard direction is selected. Its design movement is printed ephemera and familiar local clubs: warm paper surfaces, ink-like text, and an evergreen signature accent instead of lilac gradients and synthetic glow. Core principles are human-scale language, quiet hierarchy, tactile but restrained controls, and real status over decorative claims. Layout keeps the narrow server rail and chat canvas but uses calmer spacing, softer borders, and less shouty labels. Signature motifs are the single-color Forge mark, green call-state indicator, and occasional warm rust note. Interactions favor direct, reversible actions and clear permission prompts; motion is brief and reduced-motion aware. Typography stays with the system sans stack for readable app controls and uses the existing serif mark as a small editorial counterpoint. Brand essence: a relaxed place for a real crew; candid, steady, welcoming. Brand voice says “Call a friend” and “This device will show Forge call alerts,” not inflated marketing copy.

## Account and authorization model

- Better Auth handles email/password signup, sign-in, and session validation. The client normalizes a non-email login ID to a stable reserved `.invalid` address while preserving ordinary email addresses, so existing email accounts remain compatible. Auth users, sessions, accounts, and verification records use the app-owned `auth_users`, `auth_sessions`, `auth_accounts`, and `auth_verifications` tables.
- The first account atomically claims the single `app_setup` administrator slot. Later signups receive the `member` role. The claim is not based on a username. Registration should remain private until the intended first administrator registers; no transfer/recovery workflow is currently provided.
- tRPC context resolves Better Auth sessions. Protected procedures require an authenticated app account; admin-only, server-owner, moderator, friendship, membership, and ban checks are enforced on the server.

## Persisted community data

- `chat_spaces` and `space_members` represent servers, admission mode, membership, role, and ban state. Administrators may create an everyone-mode server or invite selected users.
- `chat_messages` stores server/channel messages with author and timestamp.
- `friend_links` stores pending, accepted, declined, and blocked relationships.
- `direct_threads` and `direct_messages` store friend-only private conversations.
- `call_sessions` and `call_signals` store authenticated 1:1 call state and WebRTC offers, answers, ICE candidates, and hangups. Participants must be accepted friends. The client polls signaling; media travels peer-to-peer, with STUN but no bundled TURN relay.
- `push_keyring` stores the VAPID public key and an AES-GCM-encrypted private key; encryption derives from the app session secret. `push_subscriptions` stores browser endpoints scoped to app users. Push delivery uses Web Push and expired subscriptions are removed.
- Moderation history reads real server messages and their sender/timestamp data; no fake audit entries are seeded.
- Additive SQL migrations `drizzle/0001_forgechat_accounts_community.sql` and `drizzle/0002_little_yellowjacket.sql` create account/community and call/push tables while retaining the starter `users` table for compatibility.

## Client structure and boundaries

- `client/src/pages/Home.tsx` contains the sign-in/sign-up gate and community experience backed by tRPC procedures; `client/src/lib/auth-identifier.ts` normalizes arbitrary sign-in IDs for Better Auth.
- `client/src/components/CallDialog.tsx` acquires browser media, exchanges WebRTC signaling, answers incoming calls, and supports mute, camera, and screen-share track replacement.
- `client/public/sw.js` displays incoming-call push alerts and opens Forge when the person taps one; it does not claim background call answering.
- `client/src/lib/auth-client.ts` provides the browser Better Auth client; `server/auth.ts` configures server-side auth and the one-time first-admin claim.
- `server/routers.ts` implements persistent community operations and server-side authorization.
- `drizzle/schema.ts` defines the account, community, call, and push tables.
- `client/src/index.css` provides responsive light-mode styling.
- `/manus-routes.json` continues to declare the root page for the managed preview.

Calls are browser-based 1:1 WebRTC sessions, not PSTN or group calls. Camera/microphone permission and a secure browser context are required; TURN is not provisioned, so some networks cannot connect. Push depends on supported browsers/devices and explicit permission. Tapping an incoming alert opens Forge to answer; direct background notification answering and guaranteed ringing are not promised. The game is solo. Account recovery/admin transfer remain future work.
