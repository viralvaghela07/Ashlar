import { FirstAidKit } from '@phosphor-icons/react';
import { Link } from 'react-router';
import { Page, Section } from '../../layout/Page.tsx';
import { useVisits } from '../../lib/queries.ts';
import { useNow } from '../../lib/session.tsx';
import { fmtRelativeDay, fmtTime } from '../../lib/time.ts';
import { isOpen, latestFirst, soonestFirst, type Visit } from '../../lib/visits.ts';
import { Async, Empty } from '../../ui/Async.tsx';
import { ButtonLink } from '../../ui/Button.tsx';
import { DateBox } from '../../ui/DateBox.tsx';
import { UrgencyMark, VisitStatus } from '../../ui/Status.tsx';
import { BrowseButton } from '../public/DoctorPage.tsx';

export function Visits() {
  const visits = useVisits();
  return (
    <Page
      title="Your visits"
      actions={
        <ButtonLink to="/urgent" icon={<FirstAidKit size={20} aria-hidden="true" />}>
          Ask for an urgent visit
        </ButtonLink>
      }
    >
      <Async query={visits}>
        {(all) => {
          const open = all.filter(isOpen).sort(soonestFirst);
          const past = all.filter((v) => !isOpen(v)).sort(latestFirst);
          return (
            <>
              <Section title="Coming up">
                {open.length ? (
                  <VisitList visits={open} />
                ) : (
                  <Empty title="Nothing planned" action={<BrowseButton />}>
                    Visits you book appear here. You can move or cancel them at any time.
                  </Empty>
                )}
              </Section>
              {past.length > 0 && (
                <Section title="Earlier">
                  <VisitList visits={past} />
                </Section>
              )}
            </>
          );
        }}
      </Async>
    </Page>
  );
}
function VisitList({ visits }: { visits: Visit[] }) {
  const { today } = useNow();
  return (
    <ul className="list">
      {visits.map((v) => (
        <li key={v.key}>
          <Link to={`/visits/${v.key}`} className="line">
            <DateBox at={v.at} off={!isOpen(v)} />
            <div className="line-main">
              <h3>{v.doctorName}</h3>
              <p className="muted">
                {fmtRelativeDay(v.at, today)}, {fmtTime(v.at)}
                {v.specialty && `. ${v.specialty}`}
              </p>
              {v.urgency && <UrgencyMark level={v.urgency} />}
            </div>
            <VisitStatus state={v.state} />
          </Link>
        </li>
      ))}
    </ul>
  );
}
