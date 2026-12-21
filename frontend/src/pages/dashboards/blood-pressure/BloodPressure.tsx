import { useMemo, useState, type MouseEvent } from 'react';
import { useTranslation } from 'react-i18next';
import type { DashboardRecord } from '../../../api/care-dashboard';
import type { MedicalRecord } from '../../../types';
import { ADULT_BP_REFERENCE, adultBpCategory, bloodPressureReadings, bpBands, type BpCategory, type BpReading } from './bloodPressureData';
import './blood-pressure.css';

const bandColor: Record<BpCategory, string> = {
  normal: '#d8f0e3', elevated: '#ffefb8', stage1: '#ffdbb4', stage2: '#f7cfce', veryHigh: '#edbada',
};
const labels = {
  en: {
    title: 'Blood pressure tracker', unit: 'mm Hg', sys: 'Systolic', dia: 'Diastolic',
    summary: 'Two measurements recorded together describe one reading. A chart is not a diagnosis.',
    no: 'No recorded blood pressure measurements in this period.',
    table: 'View as table', chart: 'View as chart', date: 'Reading date (UTC)', category: 'Adult reference category',
    source: '2025 AHA/ACC adult categories', unknown: 'Not recorded or not classifiable',
    lens: 'Shade ranges for', adultMissing: 'Adult reference bands are not applied when an adult age is not confirmed.',
    context: 'Adult reference bands are not individualized targets and do not apply to pregnancy-specific care.',
    high: 'At least one recorded value is above the guideline’s very high threshold. This chart cannot assess symptoms. Contact a healthcare professional; seek local emergency help if you have emergency symptoms.',
    normal: 'Normal', elevated: 'Elevated', stage1: 'Stage 1 range', stage2: 'Stage 2 range', veryHigh: 'Very high range',
    open: 'View source record', reading: 'Choose a recorded reading', unitShort: 'mm Hg',
    chartHint: 'Scroll the chart to see more dates, or choose a reading below.',
  },
  ar: {
    title: 'متابعة ضغط الدم', unit: 'ملم زئبق', sys: 'انقباضي', dia: 'انبساطي',
    summary: 'القياسان المسجلان معًا يمثلان قراءة واحدة. الرسم البياني لا يقدم تشخيصًا.',
    no: 'لا توجد قياسات ضغط دم مسجلة في هذه الفترة.',
    table: 'عرض كجدول', chart: 'عرض كرسم بياني', date: 'تاريخ القراءة (UTC)', category: 'الفئة المرجعية للبالغين',
    source: 'فئات البالغين وفق إرشادات AHA/ACC لعام 2025', unknown: 'غير مسجل أو غير قابل للتصنيف',
    lens: 'تظليل نطاقات', adultMissing: 'لا تُطبّق النطاقات المرجعية للبالغين عندما يتعذر تأكيد العمر.',
    context: 'هذه النطاقات ليست أهدافًا فردية ولا تُستخدم لتقييم ضغط الدم الخاص بالحمل.',
    high: 'تتجاوز قيمة مسجلة واحدة على الأقل الحد المرتفع جدًا في الإرشادات. لا يمكن للرسم البياني تقييم الأعراض. تواصل مع أحد مختصي الرعاية الصحية، واطلب مساعدة الطوارئ المحلية إذا ظهرت أعراض طارئة.',
    normal: 'طبيعي', elevated: 'مرتفع', stage1: 'نطاق المرحلة الأولى', stage2: 'نطاق المرحلة الثانية', veryHigh: 'نطاق مرتفع جدًا',
    open: 'عرض السجل المصدر', reading: 'اختر قياساً مسجلاً', unitShort: 'ملم زئبق',
    chartHint: 'مرّر المخطط لرؤية تواريخ أخرى، أو اختر قياساً أدناه.',
  },
} as const;

type BpRecord = Pick<DashboardRecord, 'id' | 'date' | 'values'> | Pick<MedicalRecord, 'id' | 'date' | 'values'>;

export function BloodPressure({ records, showRanges = false, adult = false, onOpenRecord }: {
  records: readonly BpRecord[]; showRanges?: boolean; adult?: boolean | null; onOpenRecord?: (recordId: string) => void;
}) {
  const { i18n } = useTranslation();
  const language = i18n.language?.startsWith('ar') ? 'ar' : 'en';
  const copy = labels[language];
  const rows = useMemo(() => bloodPressureReadings(records), [records]);
  const [asTable, setAsTable] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [lens, setLens] = useState<'systolic' | 'diastolic'>('systolic');
  const formatter = new Intl.DateTimeFormat(language, { dateStyle: 'medium', timeZone: 'UTC' });
  const dateText = (value: number) => formatter.format(new Date(value));
  const number = new Intl.NumberFormat(language, { maximumFractionDigits: 1 });
  const values = rows.flatMap(({systolic, diastolic}) => [systolic,diastolic].filter((value): value is number => value !== null));
  const axisLow = values.length ? Math.min(50, Math.floor(Math.min(...values) / 10) * 10) : 50;
  const axisHigh = values.length ? Math.max(160, Math.ceil(Math.max(...values) / 10) * 10) : 160;
  const bands = adult && showRanges ? bpBands(lens, axisLow, axisHigh) : [];
  const index = rows.findIndex(row => row.recordId === selectedId);
  const current = index < 0 ? rows.length - 1 : index;
  const selected = rows[current];
  const high = adult && rows.some(row => adultBpCategory(row.systolic, row.diastolic) === 'veryHigh');

  return <div className="care-bp">
    <p className="muted">{copy.summary}</p>
    {!rows.length ? <p className="empty">{copy.no}</p> : <>
      {high && <p className="care-bp-warning" role="note">{copy.high}</p>}
      <div className="care-bp-tools">
        <button className="btn outline sm" type="button" onClick={() => setAsTable(value => !value)}>
          {asTable ? copy.chart : copy.table}
        </button>
        {adult && showRanges && !asTable && <label className="care-bp-lens">
          {copy.lens}
          <select className="input" value={lens} onChange={event => setLens(event.target.value === 'diastolic' ? 'diastolic' : 'systolic')}>
            <option value="systolic">{copy.sys}</option>
            <option value="diastolic">{copy.dia}</option>
          </select>
        </label>}
      </div>
      {asTable ? <div className="care-bp-table">
        <table role="table" aria-label={copy.title}>
          <thead role="rowgroup"><tr role="row"><th scope="col" role="columnheader">{copy.date}</th><th scope="col" role="columnheader">{copy.sys} ({copy.unit})</th>
            <th scope="col" role="columnheader">{copy.dia} ({copy.unit})</th>
            {adult && <th scope="col" role="columnheader">{copy.category}</th>}
            {onOpenRecord && <th scope="col" role="columnheader">{copy.open}</th>}</tr></thead>
          <tbody role="rowgroup">{rows.map(row => {
            const category = adult ? adultBpCategory(row.systolic, row.diastolic) : null;
            return <tr role="row" key={row.recordId}>
              <th scope="row" role="rowheader">{dateText(row.at)}</th>
              <td role="cell" data-label={copy.sys}>{row.systolic == null ? '—' : number.format(row.systolic)}</td>
              <td role="cell" data-label={copy.dia}>{row.diastolic == null ? '—' : number.format(row.diastolic)}</td>
              {adult && <td role="cell" data-label={copy.category}>{category ? copy[category] : copy.unknown}</td>}
              {onOpenRecord && <td role="cell" data-label={copy.open}><button className="btn outline sm" type="button" onClick={() => onOpenRecord(row.recordId)}>{copy.open}</button></td>}
            </tr>;
          })}</tbody>
        </table>
      </div> : <>
        <p className="care-bp-chart-hint muted">{copy.chartHint}</p>
        <PressurePlot rows={rows} selected={current} {...{bands, axisLow, axisHigh, copy, dateText}}
          format={value=>number.format(value)} onSelect={row=>setSelectedId(row.recordId)}/>
        <div className="care-bp-reading">
          <label className="care-bp-read-select">{copy.reading}
            <select className="input" value={current} onChange={event=>setSelectedId(rows[Number(event.target.value)]?.recordId ?? null)}>
              {rows.map((row, position)=><option key={row.recordId} value={position}>
                {number.format(position + 1)}. {dateText(row.at)}
              </option>)}
            </select>
          </label>
          {selected && <dl aria-live="polite">
            <div><dt>{copy.sys}</dt><dd><bdi>{selected.systolic == null ? copy.unknown : number.format(selected.systolic) + ' ' + copy.unit}</bdi></dd></div>
            <div><dt>{copy.dia}</dt><dd><bdi>{selected.diastolic == null ? copy.unknown : number.format(selected.diastolic) + ' ' + copy.unit}</bdi></dd></div>
          </dl>}
          {selected && onOpenRecord && <button className="btn outline" type="button" onClick={()=>onOpenRecord(selected.recordId)}>{copy.open}</button>}
        </div>
      </>}
      {bands.length > 0 && <ul className="care-bp-legend">{bands.map(item =>
        <li key={item.key}><span className={`care-bp-swatch care-bp-${item.key}`} aria-hidden="true" />{copy[item.key]}</li>)}</ul>}
      {showRanges && !adult && <p className="muted">{copy.adultMissing}</p>}
    </>}
    <p className="care-bp-source"><a href={ADULT_BP_REFERENCE.url} target="_blank" rel="noreferrer noopener">{copy.source}</a> · {copy.context}</p>
  </div>;
}


type PlotProps = {
  rows: readonly BpReading[];
  selected: number;
  axisLow: number;
  axisHigh: number;
  bands: ReturnType<typeof bpBands>;
  copy: (typeof labels)[keyof typeof labels];
  dateText: (value: number) => string;
  format: (value: number) => string;
  onSelect: (row: BpReading) => void;
};

/** Plot only observed points and leave an actual gap for a missing recorded value. */
function PressurePlot({rows, selected, axisLow, axisHigh, bands, copy, dateText, format, onSelect}: PlotProps) {
  const width = Math.min(720, Math.max(400, rows.length * 50 + 72));
  const height = 230;
  const left = 46;
  const top = 15;
  const plotWidth = width - left - 25;
  const plotHeight = height - top - 34;
  const first = rows[0].at;
  const last = rows[rows.length - 1].at;
  const x = (at: number) => left + (first === last ? 0.5 : (at - first) / (last - first)) * plotWidth;
  const y = (value: number) => top + (axisHigh - value) / (axisHigh - axisLow) * plotHeight;
  const ticks = Array.from({length:5}, (_,i)=>axisLow + (axisHigh - axisLow) * i / 4);
  const dates = first === last ? [first] : [...new Set([first, rows[Math.floor(rows.length / 2)].at, last])];
  const series = [{key:'systolic', label:copy.sys}, {key:'diastolic',label:copy.dia}] as const;
  const choose = (event: MouseEvent<SVGSVGElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    if (!rect.width) return;
    const px = ((event.clientX - rect.left) / rect.width) * width;
    if (px < left || px > left + plotWidth) return;
    let best = rows[0];
    for (const row of rows) if (Math.abs(x(row.at) - px) < Math.abs(x(best.at) - px)) best = row;
    onSelect(best);
  };
  return <>
    <div className="care-bp-plot" dir="ltr" role="region" aria-label={copy.title} tabIndex={0}>
      <svg className="care-bp-svg" width={width} height={height} viewBox={'0 0 ' + width + ' ' + height}
        style={{minInlineSize:width}} role="img" aria-label={copy.sys + ', ' + copy.dia + ' (' + copy.unit + ')'} onClick={choose}>
        {bands.map(band=><rect key={band.key} x={left} y={y(band.stop)} width={plotWidth}
          height={y(band.start)-y(band.stop)} fill={bandColor[band.key]} fillOpacity=".65"/>)}
        {ticks.map(value=><g key={value}>
          <line x1={left} x2={left + plotWidth} y1={y(value)} y2={y(value)} className="care-bp-grid"/>
          <text x={left-8} y={y(value)+4} textAnchor="end">{format(value)}</text>
        </g>)}
        <text x={left-8} y={10} textAnchor="end" className="care-bp-unit">{copy.unitShort}</text>
        {dates.map((at,i)=><text x={x(at)} y={height-11} key={at}
          textAnchor={dates.length===1?'middle':i===0?'start':i===dates.length-1?'end':'middle'}>{dateText(at)}</text>)}
        {rows[selected] && <line className="care-bp-crosshair" x1={x(rows[selected].at)} x2={x(rows[selected].at)} y1={top} y2={top+plotHeight}/>}
        {series.map(({key,label})=>{
          let connected=false;
          const line=rows.map(row=>{
            const value=row[key];
            if(value==null){connected=false;return '';}
            const command=connected?'L':'M';
            connected=true;
            return command+x(row.at)+' '+y(value);
          }).join(' ');
          return <g key={key} className={'care-bp-' + key}>
            <path d={line}/>
            {rows.map((row,i)=>row[key] == null ? null : <circle key={row.recordId} cx={x(row.at)} cy={y(row[key]!)} r={i===selected?5:3}>
              <title>{dateText(row.at) + ' · ' + label + ' ' + format(row[key]!) + ' ' + copy.unit}</title>
            </circle>)}
          </g>;
        })}
      </svg>
    </div>
    <ul className="care-bp-series"><li><span aria-hidden="true" className="care-bp-sys-key"/>{copy.sys}</li>
      <li><span aria-hidden="true" className="care-bp-dia-key"/>{copy.dia}</li></ul>
  </>;
}
