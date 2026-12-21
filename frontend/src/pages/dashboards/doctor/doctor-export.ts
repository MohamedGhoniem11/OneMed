import type { MeasurementPoint } from '../measurements';

function escapeText(value:string) {
  const text=value.replace(/[\r\n]/g,' ');
  const safe=/^[\s]*[=+@-]|^\s*(?:\t|\uFEFF)/.test(text)?"'"+text:text;
  return '"'+safe.replace(/"/g,'""')+'"';
}

export function comparisonCsv(points:MeasurementPoint[]) {
  const headers='observedAt,biomarker,unit,value,referenceLow,referenceHigh,sourceInstitution,rangeStatus';
  const rows=points.map(point=>[
    escapeText(point.observedAt),escapeText(point.biomarker),escapeText(point.unit),point.value,
    point.referenceLow ?? '',point.referenceHigh ?? '',escapeText(point.institution ?? ''),escapeText(point.rangeStatus),
  ].join(','));
  return '\ufeff'+headers+'\r\n'+rows.join('\r\n');
}

export function downloadComparison(points:MeasurementPoint[]) {
  const blob=new Blob([comparisonCsv(points)],{type:'text/csv;charset=utf-8'});
  const url=URL.createObjectURL(blob);
  const link=document.createElement('a');
  link.href=url;
  link.download='onemed-comparison.csv';
  try {
    document.body.append(link);
    link.click();
  } finally {
    link.remove();
    window.setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
}
