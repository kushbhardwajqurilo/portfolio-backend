# Gemini portfolio chatbot — Phase 2
Node.js 22+, existing Express 5/Mongoose app, no new dependencies. Run npm ci, npm test and npm start.
Copy the settings from .env.example into your existing .env (never commit your actual key). The default model is gemini-3.5-flash-lite, verified by the owner's earlier local test. Set MONGODB_DNS_SERVERS=8.8.8.8,8.8.4.4 only when your network's SRV DNS fails. The existing DB_URI is required. Review data processing disclosures and Google API terms before public deployment.
## API
All routes use /api/chatbot. Session creation returns data.sessionToken; use Authorization: Bearer TOKEN on every session-specific endpoint. Store it in memory or sessionStorage; do not log or place in URL. Use Content-Type: application/json for POST.
- GET /health: configuration check, not a provider probe.
- POST /session: empty body, returns sessionId, sessionToken and expiresAt.
- POST /message: {"message":"What are Kush's projects?"}. Returns data.reply, intent and optional leadDraft/confirmationRequired.
- POST /message/stream: same body/bearer token. Fetch POST and parse SSE, not EventSource. Events: start {sessionId}, chunk {text}, done (same data as /message), error {message,status}. Replace provisional chunks with done.reply (especially for tool-generated review summaries). Only completed turns are persisted. Disconnect cancels upstream; a partial response is not persisted. Nginx: proxy_buffering off; proxy_read_timeout 60s. Vercel function timeout/streaming must be validated for the selected plan.
- GET /history: returns messages and current leadDraft.
- DELETE /session: deletes temporary history/session/draft; does not delete a previously consented lead.
- POST /lead/confirm: {"draftId":"<current leadDraft.draftId>","consent":true}. Use only after displaying the exact returned summary and receiving explicit opt-in. Returns leadId and status. Repeating the same current draft is idempotent; a new message replaces or clears the draft.
- DELETE /lead/draft: discards unsaved draft.
## Enquiries
Gemini asks for recruiter name, company, role, location and contact (email or phone); client name, project type, details and contact, plus optional budget/timeline. The allowlisted prepare_lead tool validates fields and creates a temporary draft. The service sends a structured function response back to Gemini and uses a deterministic review summary. It cannot save a lead or confirm on behalf of the visitor. The confirm endpoint validates the current draft and explicit boolean consent and atomically upserts one MongoDB PortfolioChatLead per draft ID. Lead statuses: new, contacted, closed; manage through authorized database access (no public admin endpoints). Contact details are supplied voluntarily; never collect credentials, IDs or payment data.
## Data and limits
Portfolio facts are curated from my-portfolio/src/pages/About.jsx and src/data/projects.js. Update src/chatbot/knowledge.js as the public site changes. Facts are website claims, not independently verified employment records. MongoDB TTL indexes: 30-minute sessions, 90-day confirmed leads, short-lived rate buckets. Confirm TTL indexes exist. Session authorization uses SHA-256 hashed random tokens; a lease prevents concurrent turn writes. Shared limits: 100 session creations/hour, 15 messages/session/hour and CHATBOT_DAILY_LIMIT provider requests/day (including tool followups). Global limits can be exhausted by abuse; add trusted edge IP throttling/CAPTCHA and provider budget controls before launch. Request and upstream errors are logged without keys, raw errors or visitor content. Prompt injection is mitigated, not guaranteed eliminated.
## Test procedure
1. npm test (mock provider tests, no live key required).
2. POST /session, then /message with a basic question, then ask follow-up with same token.
3. Tell chatbot you are a recruiter; provide name/company/role/location/contact, verify the review draft. Check no PortfolioChatLead exists yet; POST /lead/confirm with consent false (400), then true (200); repeat and verify one document.
4. Repeat with a client enquiry; cancel using DELETE /lead/draft and verify no saved lead.
5. POST /message/stream using Postman or curl -N and verify start/chunk/done and history. Delete session; verify old token returns 401.
6. Verify actual Gemini function calling, MongoDB TTL/unique indexing, concurrent requests and Vercel streaming in a test environment before merging. Mock tests do not prove deployed behavior. Redis, admin UI and production deployment are not included.
