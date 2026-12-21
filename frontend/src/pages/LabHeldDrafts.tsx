import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import * as api from '../api/client';
import type { MedicalRecord } from '../types';
import { Card, ConfirmDialog, Empty } from '../components/ui';

type Brief = Pick<MedicalRecord, 'id'|'title'|'patientId'>;
const copy = {
  en: { withdraw:'Withdraw draft', restore:'Return to review', withdrawn:'My withdrawn drafts', hide:'Hide withdrawn drafts',
    explain:'Only unpublished drafts you uploaded can be withdrawn. The original is retained and patients cannot see these drafts.',
    withdrawCheck:'Remove this unpublished draft from the review queue? The original is retained. You can return it to review while you still have access.',
    restoreCheck:'Return this draft to the review queue? It will still need verification before anyone can see it in the patient’s chart.',
    none:'No withdrawn drafts.', saved:'Draft withdrawn.', restored:'Draft returned to review.', failed:'The draft queue could not be updated. Reload it and check that access is still active.',
    retry:'Reload draft queue', loading:'Loading withdrawn drafts…' },
  ar: { withdraw:'سحب المسودة', restore:'إعادة إلى المراجعة', withdrawn:'مسوداتي المسحوبة', hide:'إخفاء المسودات المسحوبة',
    explain:'يمكنك سحب المسودات غير المنشورة التي رفعتها فقط. يُحتفظ بالملف الأصلي ولا تظهر المسودة للمريض.',
    withdrawCheck:'هل تسحب هذه المسودة غير المنشورة من قائمة المراجعة؟ سيُحتفظ بالملف الأصلي، ويمكنك إعادتها للمراجعة ما دمت تملك صلاحية الوصول.',
    restoreCheck:'هل تعيد هذه المسودة إلى قائمة المراجعة؟ يجب التحقق منها قبل أن تظهر في سجل المريض.',
    none:'لا توجد مسودات مسحوبة.', saved:'تم سحب المسودة.', restored:'أُعيدت المسودة إلى المراجعة.', failed:'تعذّر تحديث قائمة المسودات. أعد تحميلها وتأكد من أن صلاحية الوصول ما زالت سارية.',
    retry:'إعادة تحميل قائمة المسودات', loading:'جارٍ تحميل المسودات المسحوبة…' },
};
export function LabHeldDrafts({pending, busy, setBusy, patientName, onReview, reload}: {
  pending:MedicalRecord[]; busy:boolean; setBusy:(value:boolean)=>void; patientName:(id:string)=>string;
  onReview:(row:MedicalRecord)=>void; reload:()=>Promise<unknown>;
}) {
  const { t, i18n }=useTranslation(), c=copy[i18n.dir()==='rtl'?'ar':'en'];
  const [open,setOpen]=useState(false), [loading,setLoading]=useState(false), [failed,setFailed]=useState(false);
  const [withdrawn,setWithdrawn]=useState<Brief[]>([]), [notice,setNotice]=useState('');
  const [target,setTarget]=useState<{row:Brief;restore:boolean}|null>(null);
  const version=useRef(0), writing=useRef(false);
  useEffect(()=>()=>{version.current++;},[]);
  async function list(){
    const id=++version.current; setFailed(false); setLoading(true); setWithdrawn([]);
    try { const rows=await api.withdrawnLabDrafts(); if(version.current===id) setWithdrawn(rows); }
    catch { if(version.current===id) setFailed(true); }
    finally { if(version.current===id) setLoading(false); }
  }
  function toggle(){
    setNotice(''); if(open){version.current++;setOpen(false);setWithdrawn([]);setFailed(false);setLoading(false);}
    else {setOpen(true);void list();}
  }
  async function change(){
    if(!target||writing.current) return;
    writing.current=true;setBusy(true);setFailed(false);setNotice('');
    try {
      await api.setLabDraftWithdrawal(target.row.id,target.restore); setNotice(target.restore?c.restored:c.saved);
      setTarget(null); await reload(); if(open) await list();
    } catch { setTarget(null);setWithdrawn([]);setFailed(true);await reload().catch(()=>{}); }
    finally { writing.current=false;setBusy(false); }
  }
  return <Card title={t('pendingReview')}>
    {pending.length ? <ul className="lab-pending-list">{pending.map(row=><li key={row.id}>
      <span><strong dir="auto">{row.title||row.type}</strong><small><bdi>{patientName(row.patientId)}</bdi></small></span>
      <button type="button" className="btn outline" disabled={busy} onClick={()=>onReview(row)}>{t('reviewVerify')}</button>
      {row.mayWithdrawDraft && <button type="button" className="btn outline" disabled={busy} onClick={()=>setTarget({row,restore:false})}>{c.withdraw}</button>}
    </li>)}</ul> : <Empty message={t('nothingPending')}/>}
    <p className="hint">{c.explain}</p>
    <button type="button" className="btn outline" aria-expanded={open} disabled={busy} onClick={toggle}>{open?c.hide:c.withdrawn}</button>
    {notice && <p role="status">{notice}</p>}
    {open && !failed && (loading ? <p role="status">{c.loading}</p> : withdrawn.length
      ? <ul className="lab-pending-list">{withdrawn.map(row=><li key={row.id}>
        <span><strong dir="auto">{row.title}</strong><small><bdi>{patientName(row.patientId)}</bdi></small></span>
        <button type="button" className="btn outline" disabled={busy} onClick={()=>setTarget({row,restore:true})}>{c.restore}</button>
      </li>)}</ul> : <p>{c.none}</p>)}
    {failed && <div role="alert">{c.failed} <button type="button" className="btn outline" disabled={busy}
      onClick={()=>{setOpen(true);void Promise.all([list(),reload()]).catch(()=>setFailed(true));}}>{c.retry}</button></div>}
    {target && <ConfirmDialog variant={target.restore?'primary':'danger'} title={target.restore?c.restore:c.withdraw}
      confirmLabel={target.restore?c.restore:c.withdraw} message={target.row.title+' · '+(target.restore?c.restoreCheck:c.withdrawCheck)}
      onConfirm={()=>void change()} onClose={()=>{if(!writing.current)setTarget(null);}} busy={busy}/>}
  </Card>;
}
