# Plan 05 pharmacy and prescription API

This is the backend contract for the next UI pass. Requests below assume the signed-in role and a current OneMed session. All examples are invented test data, not medical instructions. Response errors use `{ message, requestId }`. For a state conflict or an uncertain mutation response, refresh the order before retrying.

## Pharmacy directory

`GET /api/fulfillment/pharmacies?city=Cairo` is patient-only. The city query is optional and matched case-insensitively to the stored city. The result contains **active approved** pharmacies only. No locations are required to browse or choose one. Without a location the menu is sorted by name and stable ID; with a valid location, pharmacies with calculable distances appear nearest first. No pharmacy is silently selected or preferred.

For a distance, the patient can grant optional browser location access and send a complete decimal pair in **request headers**, not in the query string:

```http
GET /api/fulfillment/pharmacies?city=Cairo
X-OneMed-Latitude: 0
X-OneMed-Longitude: 0
```

Partial, out-of-range or invalid pairs and query-based coordinates return 400. A location is used in memory only, with **no account-location fallback**. Do not retain the device coordinates in browser persistent storage or send them in URLs or analytics; deployment logging must also omit these headers. The response is no-store and excludes patient or pharmacy coordinates, ratings, internal business metadata, and WhatsApp.

```json
{
  "pharmacies": [{
    "id": "pharm-example",
    "name": "Synthetic Pharmacy",
    "address": "Synthetic business address",
    "city": "Cairo",
    "hours": "09:00 - 22:00",
    "open": true,
    "distanceKm": 3.2
  }]
}
```

`distanceKm` is absent if there is no valid calculation. `open` is calculated at request time from the business schedule in `Africa/Cairo`. A daily range can cross midnight and ends at the stated closing minute. Unparseable or missing legacy hours produce `open: null`, not a presumed open or closed status. Don't display a rating placeholder.

## Prescribing and assignment

| Request | Request body / result | Authority |
| --- | --- | --- |
| `POST /api/prescriptions/extract` | Multipart `image`; returns editable extraction suggestions, not a published order. | Verified clinician. |
| `POST /api/prescriptions` | Draft fields and `items`; 201 draft with `status: "pending"`. | Verified clinician, current prescription-specific consent. |
| `POST /api/prescriptions/:id/confirm` | `{ "confirmed": true, "items": [...] }`; 200 reviewed, confirmed, unassigned prescription. | Authoring verified clinician, current consent. |
| `POST /api/prescriptions/manual` | Patient reference and complete clinician-entered item fields; 201 confirmed, unassigned synthetic example below. | Verified clinician, current prescription-specific consent. |
| `GET /api/prescriptions` | Role-scoped list; patient sees their own confirmed prescriptions, never a draft. | Patient or authorized clinician. |
| `GET /api/fulfillment/order/:prescriptionId` | 200 `{ "order": ... }`; confirmed, unassigned is a valid result. | Owning patient only. |
| `POST /api/fulfillment/order/:prescriptionId/pharmacy` | `{ "pharmacyId": "pharm-example" }`; 201 `{ "order": ... }`. | Owning patient only, confirmed and currently unassigned. |
| `PATCH /api/fulfillment/order/:prescriptionId/pharmacy` | `{ "pharmacyId": "pharm-other-example", "expectedAssignmentId": "assignment-example" }`; 200 `{ "order": ... }`. | Owning patient only, current pre-handover assignment. |

Example manual request (fictional form values, no clinical recommendation):

```json
{
  "patientId": "synthetic-patient",
  "reason": "Synthetic verification",
  "items": [
    {
      "name": "Fixture item",
      "dosage": "Fixture amount",
      "frequency": "Fixture schedule",
      "duration": "Fixture course"
    }
  ]
}
```

Name, nonempty consistent dose, frequency and duration are required for manual entry. Optional `reason`, `diagnosis` and `notes` belong to the clinical document; they are not shared in an order. The 201 response is the prescription object with `source: "manual"`, `status: "confirmed"`, `extractionStatus: "confirmed"` and null `pharmacyId`, `orderStatus` and `conversationId`. No doctor request can select a pharmacy. No new prescription mints a fulfillment token or WhatsApp URL.

Example assigned patient order response:

```json
{
  "order": {
    "id": "prescription-example",
    "status": "confirmed",
    "orderStatus": "received",
    "assignmentId": "assignment-example",
    "conversationId": "conversation-example",
    "pharmacy": { "id": "pharm-example", "name": "Synthetic Pharmacy" },
    "date": "2026-12-20T10:00:00.000Z",
    "updatedAt": "2026-12-20T10:10:00.000Z",
    "items": [{
      "name": "Fixture item", "dose": "Fixture amount", "dosage": "Fixture amount",
      "frequency": "Fixture schedule", "duration": "Fixture course", "instructions": ""
    }],
    "canChangePharmacy": true,
    "canAdvance": false,
    "canCancel": false,
    "cancellationReason": null
  }
}
```

For an unassigned order, assignment, conversation, pharmacy and order-status values are null. On change, replace the previous assignment and conversation references with the returned values; the new thread starts empty and previous pharmacy access ends. Same or unavailable pharmacy returns 400. A stale assignment, invalid transition, or legacy order without verifiable assignment linkage returns 409; don't construct a replacement thread client-side. A saved preference at `GET/PATCH /api/fulfillment/preferred/current` (body `{ pharmacyId }` or `{ pharmacyId: null }`) is not routing authority.

The public read/select API under `/api/fulfillment/:token` returns 410 without checking whether a link was ever valid. Replace legacy fulfillment-link UI with a sign-in and authorized prescription navigation; do not attempt to hydrate a past token.

## Pharmacy inbox and profile

| Request | Contract |
| --- | --- |
| `GET /api/pharmacy/orders?status=received&limit=20` | Assigned own-pharmacy orders only. Optional status from the shared state list. Optional `startAfter` uses the returned opaque `nextCursor` **assignment** reference, not a prescription ID. Returns `{orders,nextCursor}`. |
| `PATCH /api/pharmacy/orders/:id/status` | `{ "assignmentId": "assignment-example", "expectedStatus": "received" }`; 200 `{order}` at next state. An out-of-date assignment or status returns 409. |
| `POST /api/pharmacy/orders/:id/cancel` | The same assignment/checkpoint fields and `"reason": "Stock unavailable"`; 200 `{order}` in terminal `cancelled`. Cancel only before handover. |
| `GET /api/pharmacy/profile` | The signed-in staff member's own unique approved active pharmacy; no organization selector. |
| `PATCH /api/pharmacy/profile` | Own public address, city, business phone, coordinates or hours. A different approved pharmacy name requires verification review (409). Exact own ID and equivalent `openingHours` legacy alias are still accepted; don't send them in new clients. |

The profile returns `{id,name,address,city,hours,open,phone,location}`, with the business location `{lat,lng}` or null. A valid profile example:

```json
{
  "address": "Updated synthetic business address",
  "city": "Cairo",
  "phone": "01012345678",
  "location": { "lat": 30.05, "lng": 31.25 },
  "hours": "09:00 - 22:00"
}
```

Use `24/7`, a daily window or an empty value for unknown hours; equal start and end are not a schedule. Non-whitelisted fields are rejected. No pending/suspended/unaffiliated pharmacy account can use these endpoints. The order status sequence is `received → verifying → preparing → ready → handed_over → completed`, with `cancelled` as a terminal alternate path before handover. Use server eligibility fields to drive UI, not a duplicate writable state machine.

## Messaging

All conversation endpoints use `/api/messages/conversations` and an authenticated session.

| Method and suffix | Request / response |
| --- | --- |
| `GET /` | Optional `before` and `limit` (up to 50); `{conversations,contacts,nextCursor}`. Summaries include own unread count, timestamp and `writable`. |
| `POST /` | `{ "orderId": "prescription-example" }` opens the current order thread; `{ "patientId": "synthetic-patient", "otherUserId": "synthetic-doctor" }` opens a current consented clinician thread. Returns the authorized conversation summary. |
| `GET /:id/messages` | Optional message `before` cursor, independent of inbox cursor; `{messages,nextCursor,lastId,seenThrough,writable}`. Up to 30 messages, oldest-to-newest within each returned page. |
| `POST /:id/messages` | `{ "text": "Is the listed item available?", "clientId": "ui-message-example" }`; 201 message. Use the same client ID only when retrying the same send in the same thread. |
| `PATCH /:id/read` | `{ "lastId": "last-message-from-response" }`; `{ok:true}`. Use the last ID returned by the message list to avoid marking newer content by mistake. |
| `PATCH /:id/hide` | `{ok:true,id}`; affects only the viewer. A new message or explicit reopening can make it visible again. |

Peers' `senderId` is the literal marker `peer:`; the viewer's own sent messages retain their own session UID for styling. Do not use peer IDs to route order chats. The currently assigned pharmacy can read the current completed/cancelled order history if otherwise authorized, but cannot send new messages. Former assignment paths return 403. No medication-level availability checklist is introduced; the patient can ask in the authorized thread. Notifications are generic, in-app only, and audit excludes text contents.

## Plan 06 and operator notes

- Frontend code was not changed by Plan 05. The old bearer-link UI, order response shapes, WhatsApp actions and rating widgets do not implement this contract; replace them in the next UI pass. Ordinary portal smoke checks do not verify the new full browser flows. The owner-supplied mobile design is for Plan 06; do not copy a rating from it.
- The fresh seed models 5 approved plus 1 pending pharmacy across Cairo/Alexandria, 4 unassigned prescriptions, 2 active assigned orders and 1 completed order. No public tokens, fabricated rating values or fake order chat history are minted. Existing legacy data is not migrated or given fabricated assignment provenance.
- Test locally first. Firestore indexes for the new assignment queries are defined but not deployed or verified with live data. Managed provider, real records, cloud migration and physical frontend acceptance are **Not tested**.

## Verification

The final local backend suite passed **277/277** tests across **46 files** in **107.23 s**. Final lint and Git diff checks passed. The isolated synthetic demo passed **12/12** on its final repeat. Existing-portal browser smoke passed **27/27** in **53.2 s** (including production preview build and TypeScript checks, with the inherited chart chunk warning); it did not exercise the not-yet-implemented Plan 06 browser workflows.
