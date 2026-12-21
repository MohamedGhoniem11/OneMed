export type Role = 'patient' | 'doctor' | 'lab_staff' | 'pharmacy' | 'hospital_admin' | 'admin';
export type Lang = 'en' | 'ar';

export interface EmergencyContact { name: string; relationship: string; phone: string }
export interface User {
  uid: string; name: string; nameEn?: string; nameAr?: string; email: string; role: Role; phone: string;
  workTitle?: string; institutionId?: string; emergencyContact?: EmergencyContact;
  mfaEnabled?: boolean; status?: string; createdAt?: string;
}
export interface Patient {
  id: string; userId: string; nationalId: string; name: string; dateOfBirth: string;
  gender: 'male' | 'female'; bloodGroup?: string; phone: string; address: string;
  city: string; allergies: Array<string | { name: string; severity?: string }>; chronicDiseases: string[];
  activeMedications?: string[];
  emergencyContact: EmergencyContact | null; primaryPhysician: string;
  primaryPhysicianPhone: string; location?: { lat: number; lng: number };
}
export interface LabValue { name: string; value: number; unit: string; referenceLow: number; referenceHigh: number; flag?: 'normal' | 'high' | 'low' }
export type ExtractionFieldStatus = Partial<Record<'patientName'|'date', 'detected'|'missing'|'uncertain'>>;
export interface MedicalRecord {
  data?: { fields?: {patientName?:string|null; date?:string|null}; fieldStatus?: ExtractionFieldStatus; dicom?:{patientName?:string;studyDate?:string} };
  sourceFormat?: string; originalFilename?: string; mayWithdrawDraft?: boolean; observedAt?: string | null;
  id: string; patientId: string; type: 'lab' | 'imaging' | 'prescription' | 'note' | 'visit' | 'vitals';
  title: string; institution: string; institutionId?: string; date: string;
  summary?: string; details?: string; values?: LabValue[]; confidence?: number;
  status?: 'accessible' | 'needs_review' | 'archived'; modality?: string; lifecycle?: string;
}
export interface Medicine { name: string; dosage: string; frequency: string; duration: string; instructions?: string; notes?: string; confidence?: number; needsReview?: boolean }
export type OrderStatus = 'received' | 'verifying' | 'preparing' | 'ready' | 'handed_over' | 'completed' | 'cancelled';
export interface Prescription {
  id: string; doctorId: string; doctorName: string; patientId: string; patientName: string;
  date: string; status: 'pending' | 'confirmed' | 'cancelled'; extractionStatus: 'pending' | 'extracted' | 'confirmed' | 'cancelled';
  medicines: Medicine[]; confidence?: number; notes?: string; diagnosis?: string; reason?: string;
  source?: 'manual' | 'extracted'; createdAt?: string; updatedAt?: string; confirmedAt?: string;
  pharmacyId?: string | null; pharmacyName?: string | null; orderStatus?: OrderStatus | null;
  conversationId?: string | null;

}
export type PrescriptionPage = { prescriptions: Prescription[]; nextCursor: string | null };
export type PrescribingRecipient = { id: string; name: string; dateOfBirth?: string };
export type ManualPrescriptionInput = {
  patientId: string; reason?: string; diagnosis?: string; notes?: string;
  items: Array<Pick<Medicine, 'name' | 'dosage' | 'frequency' | 'duration' | 'instructions'>>;
};

export type Coordinates = { lat: number; lng: number };
export type PharmacyDirectoryEntry = {
  id: string; name: string; address: string; city: string; hours: string;
  open: boolean | null; distanceKm?: number;
};
export type PharmacyProfile = Omit<PharmacyDirectoryEntry, 'distanceKm'> & {
  phone: string; location: Coordinates | null;
};
export type PharmacyProfilePatch = Partial<Pick<PharmacyProfile, 'address' | 'city' | 'phone' | 'hours'>> & {
  location?: Coordinates | null;
};

export type FulfillmentOrder = {
  id: string; status: 'confirmed'; orderStatus: OrderStatus | null;
  assignmentId: string | null; conversationId: string | null;
  pharmacy: { id: string; name: string } | null;
  date: string | null; updatedAt: string | null;
  items: Array<Required<Pick<Medicine, 'name' | 'dosage' | 'frequency' | 'duration' | 'instructions'>> & { dose: string }>;
  canChangePharmacy: boolean; canAdvance: boolean; canCancel: boolean;
  cancellationReason: string | null;
};
export type PharmacyOrdersPage = { orders: FulfillmentOrder[]; nextCursor: string | null };
export type OrderCheckpoint = { assignmentId: string; expectedStatus: OrderStatus };
export interface Pharmacy {
  id: string; name: string; address: string; city: string; phone: string; whatsapp: string;
  lat: number; lng: number; hours: string; active: boolean; status: 'pending' | 'approved' | 'suspended';
  monthlyFee: number;
}
export interface Institution { id: string; name: string; type: 'hospital' | 'laboratory' | 'clinic'; licenseNumber: string; city: string; address: string; verified: boolean; active: boolean; contactEmail?: string; contactPhone?: string }
export interface Consent { id: string; patientId: string; granteeType: 'doctor' | 'institution'; granteeId: string; granteeName: string; scope: string; purpose: string; active: boolean; grantedAt: string; expiresAt?: string }
export interface Message { id: string; conversationId: string; senderId: string; text: string; sentAt: string; type?: 'text'; createdAt?: string }
export interface Conversation { id: string; patientId: string; otherUserId: string; otherName: string; role: Role; updatedAt: string }

type CareContact = { role: 'doctor'; otherName: string; patientId: string; otherUserId: string };
type OrderPeer = {
  role: 'pharmacy'; otherName: string; orderId: string; pharmacyId: string;
  assignmentId: string; orderStatus: OrderStatus; medicines: string[];
};
export type Contact = CareContact | (OrderPeer & { conversationId: string });
export type Thread = (CareContact | OrderPeer) & {
  id: string; updatedAt: string; unread: number; writable: boolean; lastMessage?: string;
};
export type ConversationTarget = { orderId: string } | { patientId: string; otherUserId: string };
export type InboxPage = { conversations: Thread[]; contacts: Contact[]; nextCursor: string | null };
export type MessagePage = {
  messages: Message[]; nextCursor: string | null; lastId?: string;
  seenThrough?: string | null; writable: boolean;
};
export interface Notification { id: string; userId: string; title: string; body: string; type: 'lab' | 'message' | 'prescription' | 'system'; read: boolean; createdAt: string }
export interface AuditEntry { id: string; patientId?: string; actor: string; actorName: string; action: string; resource: string; timestamp: string; ip: string; hash: string; previousHash: string }
export interface GuidelineChunk { id: string; text: string; source: string; section: string; tags: string[]; language: Lang; version: string }
export interface AssistantReply {
  text: string; sources?: string[]; confidence?: 'High' | 'Moderate' | 'Low' | 'Knowledge Gap';
  disclaimer?: string; scope?: string; mode?: string; error?: string; retryable?: boolean; followUp?: boolean; isKnowledgeGap?: boolean;
  dateRange?: { from: string | null; to: string | null };
  evidence?: { type?: string; date?: string | null; source?: string }[];
  reviewStatus?: string;
}
export interface ChatTurn extends AssistantReply { role: 'user' | 'assistant' }
export interface Session { token: string; refreshToken?: string; user: User; expiresAt: string }
