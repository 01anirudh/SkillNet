# SkillNet

The React client uses Clerk session tokens to reach the Express API. MongoDB stores chat history. Server-sent events provide live updates to authenticated tabs on the current Node process.

```mermaid
sequenceDiagram
    participant Tab
    participant API as Express and Clerk
    participant DB as MongoDB
    participant Peer as Recipient tabs
    participant Jobs as Inngest
    Peer->>API: GET stream with Authorization bearer
    Tab->>API: POST send with Authorization bearer
    API->>DB: Check recipient connection and save
    DB-->>API: Saved message
    API-->>Tab: 200 with message
    API-->>Peer: Best effort SSE
    API->>Jobs: Best effort notification with message ID
```

## Local verification

Use Node 22. From a clean checkout run the following commands. Tests open a loopback HTTP listener and use a mock Clerk session boundary, database and notification methods. They need no provider keys.

```sh
cd server
npm ci --ignore-scripts
npm test
cd ../client
npm ci --ignore-scripts
npm run build
```

To exercise the UI, configure development resources in untracked environment files. The client needs VITE_CLERK_PUBLISHABLE_KEY and VITE_BASEURL=http://localhost:4000. The server needs CLERK_PUBLISHABLE_KEY, CLERK_SECRET_KEY, FRONTEND_URL=http://localhost:5173, a MONGODB_URL prefix ending in a slash (SkillNet is appended), IMAGEKIT_PRIVATE_KEY, IMAGEKIT_PUBLIC_KEY and IMAGEKIT_URL_ENDPOINT. Use development-only Inngest credentials and a local mail sink for notification development. The existing SMTP transport targets Brevo. Never connect it to real recipients during testing. Run npm start in server and npm run dev in client in separate terminals.

Configure authenticated ingestion of the three Clerk user events in Inngest. Enable production mode with INNGEST_SIGNING_KEY, INNGEST_EVENT_KEY and NODE_ENV=production, leaving INNGEST_DEV unset. The Express adapter handles Inngest signatures. This does not authenticate an upstream Clerk-to-Inngest integration by itself. Verify the source separately. Creation and update use the latest Clerk timestamp, and deletion leaves a minimal marker so stale retries cannot resurrect profiles. Raw collection writes bypass schema defaults. Review data retention and legacy username collisions before migration.

## Contracts

- GET /api/message/{userId} requires the same session subject and a non-expired session. Expect 401 without a session, 403 for another subject, 429 over five tabs per user or 1,000 streams per process. A private stream sends comment heartbeats every 15 seconds and closes by session expiry or five minutes. The browser reconnects with a renewed bearer header and bounded backoff. No JWT appears in the URL.
- POST /api/message/send accepts to_user_id and text or one multipart image. The recipient must list the authenticated sender as a connection. Text limit is 4,000 characters. JPEG, PNG and WebP require matching signatures and a 5 MiB limit. Signature checks do not perform full image decoding. Per-process limit is 30 attempts per user per minute. A successful database insert determines the response. Enrichment and notification failures are logged by request ID. There is no durable outbox. Retrying a send can create another message.
- POST /api/message/get accepts to_user_id and optional before, an exclusive ObjectId cursor. Newest 100 first. Use next to load older messages. Only returned incoming IDs are marked seen. Reopen chat after disconnection to recover missed events.
- POST /api/post/like uses an atomic MongoDB update. Only author and actor tabs receive like_update. Other viewers refresh their feed. GET /health checks the Mongo connection.

## Review and recovery

Use two connected development accounts. Open two recipient tabs, close one, and send a test message. Check the surviving tab and persisted history. Verify a different account cannot subscribe. Remove the network briefly to check reconnect. The tests under server/test exercise these boundaries without sending real mail.

Connections and rate limits are process-local. Vercel timeouts and routing may interrupt or miss live events. Use a long-lived single instance for the demo. Multi-instance delivery needs a shared publisher and replay strategy. Inspect Inngest before replaying jobs. Event IDs can reduce duplicates but SMTP delivery is not exactly once. Roll back client and server together, keep the old public stream blocked and preserve deletion markers and message indexes.
