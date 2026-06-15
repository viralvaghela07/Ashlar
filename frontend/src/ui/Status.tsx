import { CheckCircle, Clock, HourglassLow, Prohibit, SealCheck, Star, WarningOctagon, XCircle } from '@phosphor-icons/react';
import type { Urgency } from '../lib/types.ts';
import type { VisitState } from '../lib/visits.ts';

// Each state has its own word and its own shape; colour only repeats what they say.
const STATES = {
  requested: { Icon: Clock, text: 'Waiting for the doctor', tone: 'wait' },
  confirmed: { Icon: CheckCircle, text: 'Confirmed', tone: 'good' },
  completed: { Icon: CheckCircle, text: 'Completed', tone: 'calm' },
  declined: { Icon: XCircle, text: 'Declined', tone: 'bad' },
  cancelled: { Icon: Prohibit, text: 'Cancelled', tone: 'calm' },
  unanswered: { Icon: HourglassLow, text: 'Not answered in time', tone: 'bad' },
} as const;
export function VisitStatus({ state, forDoctor = false }: { state: VisitState; forDoctor?: boolean }) {
  const { Icon, text, tone } = STATES[state];
  return (
    <span className={`status status-${tone}`}>
      <Icon size={18} weight="fill" aria-hidden="true" />
      {state === 'requested' && forDoctor ? 'Needs your answer' : text}
    </span>
  );
}
const URGENCY = { HIGH: 'Today', MEDIUM: 'Within two days', LOW: 'This week' } as const;
export const urgencyText = (u: Urgency) => URGENCY[u];
export const UrgencyMark = ({ level }: { level: Urgency }) => (
  <span className={`status status-${level === 'HIGH' ? 'bad' : 'wait'}`}>
    <WarningOctagon size={18} weight="fill" aria-hidden="true" />
    Urgent: {URGENCY[level].toLowerCase()}
  </span>
);
export const Verified = () => (
  <span className="verified">
    <SealCheck size={18} weight="fill" aria-hidden="true" /> Credentials checked
  </span>
);
export function Rating({ value, count }: { value: number | null; count: number }) {
  if (!count || value === null) return <span className="rating muted">No reviews yet</span>;
  return (
    <span className="rating">
      <Star size={15} weight="fill" aria-hidden="true" />
      <span className="sr-only">Rated </span>
      {value.toFixed(1)}
      <span className="muted">
        {' '}
        ({count} {count === 1 ? 'review' : 'reviews'})
      </span>
    </span>
  );
}
export const rupees = (n: number | null) =>
  n === null
    ? 'Ask the clinic'
    : new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(n);
