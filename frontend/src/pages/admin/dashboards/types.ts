export type Count = number | null;
type CountRow<K extends string> = { [name in K]: string } & { count: Count };
export type Coverage = { patients:Count; total:Count; percent:Count };

export type HospitalKpis = {
  generatedAt:string; minimumPatients:number;
  windows:{ periodStart:string; activeSince:string; monthStart:string; weekStart:string; timezone:'UTC' };
  doctors:{
    total:number; active:number; pendingInvitations:number;
    workload:Array<{ doctorId:string; name:string; active:boolean; lastActiveAt:string|null; patients:Count; prescriptions:Count }>;
  };
  patients:{ registeredTotal:Count; new:Count; active:Count };
  records:{
    byMonth:Array<{ month:string; patients:Count; records:Count; visits:Count }>;
    byType:Array<CountRow<'type'>>;
  };
  prescriptions:{ byWeek:Array<CountRow<'week'>>; byStatus:Array<CountRow<'status'>> };
  messaging:{ meanFirstResponseMinutes:Count; unanswered:Count; sourceStatus:'observed'|'unavailable' };
  coverage:{ consent:Coverage; emergency:Coverage };
  mix:{ ageBands:Array<CountRow<'band'>>; sex:Array<CountRow<'sex'>>; conditions:Array<CountRow<'condition'>> };
  attention:{
    pendingInvitations:Array<{ createdAt:string; expiresAt:string }>;
    doctorsWithoutRecentActivity:Array<{doctorId:string; name:string}>;
    unansweredMessages:Count;
  };
};

export type OrgType = 'hospital'|'lab'|'pharmacy';
export type OrgStatus = 'pending'|'active'|'suspended'|'removed_soft'|'unknown';
type AiOutcome = { auditedResponses:Count; unansweredRate:Count; errorRate:Count; refusalRate:Count; latencyMs:Count };

export type PlatformKpis = {
  generatedAt:string; minimumPatients:number; window:{ from:string; to:string }; unavailableSources:string[];
  organizations:{
    byTypeAndStatus:Record<OrgType,Record<OrgStatus,number>>;
    pendingApprovals:Array<{id:string; type:OrgType; name:string; createdAt:string|null; ageDays:Count}>;
    pendingApprovalCount:number; newByMonth:Array<CountRow<'month'>>;
  }|null;
  users:{
    byRole:Record<string,Count>; active:{ daily:Count; weekly:Count; monthly:Count };
    registrationsByMonth:Array<CountRow<'month'>>;
  }|null;
  records:{ uploadsByDay:Array<CountRow<'day'>>|null; ocrSuccessRate:Count; fieldCorrectionRate:Count };
  prescriptions:{
    issued:Count; assigned:Count; fulfilled:Count; assignmentRate:Count; fulfillmentRate:Count;
    averagePharmacyFirstResponseMs:Count; topPharmacies:Array<{ id:string; name:string; assignments:Count }>|null;
  };
  ai:{ doctor:AiOutcome; publicEmergency:AiOutcome };
  emergency:{ issuedQr:Count; issuedNfc:Count; qrViews:Count; nfcViews:Count };
  security:{ failedLogins:Count; lockouts:Count; forbidden:Count; revokedSessions:Count; auditEvents:Count };
  api:{ auditedRequests:Count; serverErrorRate:Count; p95LatencyMs:Count };
};

export type IntegrationEvidence = {
  generatedAt:string; mode:'configuration-only'; verified:false;
  services:Array<{ name:string; state:'Missing'|'Disabled'|'Unknown'|'Declared'; verified:false }>;
};
