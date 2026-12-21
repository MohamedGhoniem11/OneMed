# Saved prescription drafts

On the clinician dashboard and the Prescriptions list, **Review** reopens that exact unpublished draft. The author must still be verified, hold the patient's active prescription consent, and have the same affiliation as when the draft was created. The patient and source are fixed. The original upload is not retained with a pending prescription, so compare the current saved entries against the original before confirming. Confirming publishes the same draft; it does not create a second prescription.

**Discard draft** asks for explicit confirmation. It hides a pending, unassigned draft from the work list, records who discarded it and when, and retains the original stored entries for authorized retention. No patient alert, pharmacy link, conversation, or assignment is created. A published or assigned prescription cannot be discarded using this action. If publication and discard race, only one transition succeeds.

The private endpoints are GET and DELETE on `/api/prescriptions/:id/draft` (doctor only, no request payload, no shared caches). Publication continues to use the existing confirmation endpoint and independent patient-assignment workflow. Audit records track one status action without the draft's medical text.
