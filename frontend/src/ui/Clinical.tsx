import { FilePdf, Image } from '@phosphor-icons/react';
import type { UseQueryResult } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useNow } from '../lib/session.tsx';
import { fmtDate } from '../lib/time.ts';
import type { Condition, MedicalRecord, Prescription } from '../lib/types.ts';
import { Async } from './Async.tsx';

/** Shown the same way to the patient and to the doctor they allowed, so both talk about the same thing. */
type Props<T> = { query: UseQueryResult<T[]>; empty: ReactNode; actions?: (item: T) => ReactNode };

export const DocumentLink = ({ href, what }: { href: string; what: string }) => {
  const DocIcon = href.endsWith('.pdf') ? FilePdf : Image;
  return (
    <a className="btn btn-plain" href={href} target="_blank" rel="noopener noreferrer">
      <DocIcon size={20} aria-hidden="true" /> Open<span className="sr-only"> {what} in a new tab</span>
    </a>
  );
};
const vitals = (r: MedicalRecord) =>
  [
    r.weightKg && `${r.weightKg} kg`,
    r.heightCm && `${r.heightCm} cm`,
    r.bmi && `BMI ${r.bmi}`,
    r.pulseRate && `pulse ${r.pulseRate}/min`,
    r.bodyTemperature && `temperature ${r.bodyTemperature}°`,
    r.aadhaarNumber && `Aadhaar ${r.aadhaarNumber}`,
  ]
    .filter(Boolean)
    .join(', ');

export const Records = ({ query, empty, actions }: Props<MedicalRecord>) => (
  <Async query={query}>
    {(list) =>
      list.length ? (
        <ul className="list">
          {list.map((r) => (
            <li key={r.recordId} className="line">
              <div className="line-main">
                <h3>{r.title}</h3>
                <p className="muted">{[r.recordType, r.recordDate && fmtDate(r.recordDate)].filter(Boolean).join(', ')}</p>
                {r.description && <p>{r.description}</p>}
                {vitals(r) && <p className="small">{vitals(r)}</p>}
              </div>
              <div className="line-end">
                {r.fileUrl && <DocumentLink href={r.fileUrl} what={r.title} />}
                {actions?.(r)}
              </div>
            </li>
          ))}
        </ul>
      ) : (
        empty
      )
    }
  </Async>
);

export const Conditions = ({ query, empty, actions }: Props<Condition>) => (
  <Async query={query}>
    {(list) =>
      list.length ? (
        <ul className="list">
          {list.map((c) => (
            <li key={c.conditionId} className="line">
              <div className="line-main">
                <h3>{c.conditionName}</h3>
                <p className="muted">
                  {[c.status && c.status !== 'Unknown' ? c.status : null, c.diagnosedDate && `since ${fmtDate(c.diagnosedDate)}`]
                    .filter(Boolean)
                    .join(', ')}
                </p>
                {c.notes && <p>{c.notes}</p>}
              </div>
              <div className="line-end">{actions?.(c)}</div>
            </li>
          ))}
        </ul>
      ) : (
        empty
      )
    }
  </Async>
);

export function Prescriptions({ query, empty }: Props<Prescription>) {
  const { today } = useNow();
  return (
    <Async query={query}>
      {(list) =>
        list.length ? (
          <ul className="list">
            {list
              .toSorted((a, b) => b.endDate.localeCompare(a.endDate))
              .map((p) => (
                <li key={p.medicationId} className="line">
                  <div className="line-main">
                    <h3>{p.medicationName}</h3>
                    <p>
                      {p.dosage}, {p.frequency}
                    </p>
                    <p className="muted">
                      {p.endDate < today ? 'Ended' : 'Until'} {fmtDate(p.endDate)}. {p.prescribedBy}
                    </p>
                    {p.notes && <p className="small">{p.notes}</p>}
                  </div>
                  <div className="line-end">
                    {p.documentPath && <DocumentLink href={p.documentPath} what={`prescription for ${p.medicationName}`} />}
                  </div>
                </li>
              ))}
          </ul>
        ) : (
          empty
        )
      }
    </Async>
  );
}
