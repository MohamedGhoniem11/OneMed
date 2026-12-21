# Registration, facility review and invitation activation

An account belongs to a specific person, never to a building or a shared inbox. Give the account holder’s own name in English and Arabic. A job title describes their work; it cannot grant permissions.

| Role | What is collected and used |
| --- | --- |
| Patient | Bilingual name and contact, demographics and emergency contact for their personal record. Blood group, allergies and conditions are not inferred when missing. |
| Doctor | Bilingual identity, professional contact, specialty, license, city and optional practice/clinic name. Family emergency-contact information is not required. A new doctor is not automatically professionally verified. |
| Hospital administrator | Named accountable person, workplace and optional responsibility, such as admissions or hospital operations. |
| Laboratory staff | Named person, laboratory branch and optional responsibility, such as sample reception or laboratory supervision. |
| Pharmacy staff | Named person, pharmacy branch and optional responsibility, such as duty pharmacist or fulfillment coordinator. |
| System administrator | Deployment-controlled provisioning. Not available in public registration or ordinary invitations. |

## Join an institution or submit an unlisted facility

On **Register**, choose the staff role, then either choose a matching active branch or supply unlisted facility details. An unlisted facility requires its registered English and Arabic names, city, branch address and license. A pharmacy may also supply opening hours (24/7 or a daily range). Commercial names can contain numbers and acronyms. The public workplace directory exposes active branch names and cities, not private applications, facility licenses, branch addresses or applicants’ contact data.

No password is collected on a public staff request. The request does not create a user, authorize a role or prove email ownership. A private 30-day receipt shows only the status and any decline reason. Keep it private; it cannot activate an account.

## Review and separate activation

Only an active system administrator can review applications, at **Users → Review staff requests**. Verify the applicant's email, identity, facility license and authority independently. For an unlisted facility, explicitly match an appropriate existing organization or register a new facility as pending. A direct **Create staff invitation** supports the same two workplace paths. Do not use a job title or claimed license on its own as proof of entitlement.

Approving a request records the decision and issues a single-use invitation together. The system does not send email: copy the invitation once and give it privately to the verified recipient. The application receipt never contains it. A normal invitation lasts 72 hours; the recipient sets their permanent password.

Optionally, the administrator may set a **temporary activation password** (12–100 characters). That invitation expires after 24 hours. Give the password and invitation privately through separate verified channels. The temporary password cannot sign the recipient in: activation requires the invitation, the temporary password and a different permanent password chosen by the recipient. Five failed attempts exhaust the invitation. Issue a replacement invitation to the same verified email and branch if the old one is lost, exhausted or expired; an old link cannot activate the account.

For a newly registered facility, its first contact must accept the invitation before the platform administrator can approve it under **Organizations**. Contact activation alone does not activate the facility or permit portal access. Inviting staff for an already active facility does not change that facility's status. Use a neutral reason on decline; never include verification evidence, private contact details or medical information.

Receipt lookup stops immediately at expiration, and expired applications are no longer returned by the review API. Firestore TTL settings for request/receipt documents require operator deployment and do not erase immediately. Local JSON has no TTL; apply an appropriate retention policy. Do not put application details, sign-in information, invite links or receipts into issues, analytics or logs.
