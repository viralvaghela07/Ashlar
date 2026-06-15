import { ArrowRight, Check, LockKey, LockKeyOpen, MagnifyingGlass } from '@phosphor-icons/react';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useState, type ReactNode } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { api } from '../../lib/api.ts';
import { useSeen } from '../../lib/seen.ts';
import { useNow } from '../../lib/session.tsx';
import type { Facet } from '../../lib/types.ts';
import { AccessTable } from '../../ui/AccessTable.tsx';
import { useDoctors } from '../../ui/Board.tsx';
import { BlockMark } from '../../ui/BlockMark.tsx';
import { ButtonLink } from '../../ui/Button.tsx';
import { Calendar } from '../../ui/Calendar.tsx';
import { LivePanel } from '../../ui/LivePanel.tsx';
import { PaintWeek } from '../../ui/PaintWeek.tsx';
import { QUESTIONS } from './questions.ts';
import { iconFor } from './specialties.ts';

type Facets = { specialties: Facet[]; cities: Facet[] };

/**
 * Everything on this page is either true in general or comes from the database at this moment. While nobody is listed,
 * the parts that need doctors are left out, and the page still stands on its own.
 */
export function Landing() {
  const { hash } = useLocation();
  const facets = useQuery({
    queryKey: ['doctors', 'facets'],
    queryFn: () => api.get<Facets>('/doctors/facets'),
    staleTime: 60_000,
  });
  const doctors = useDoctors();
  const listed = Boolean(doctors.data?.length);
  const specialties = facets.data?.specialties ?? [];
  useEffect(() => {
    document.title = 'Ashlar: book a doctor, keep your records';
  }, []);
  useEffect(() => {
    if (hash === '#how') document.getElementById('how')?.scrollIntoView();
  }, [hash]);

  return (
    <div className="landing">
      <section className="hero dark">
        <div className="hero-in">
          <div className="hero-text">
            <h1>
              Book a doctor. <br />
              Keep your records. <br />
              <em>You hold the key.</em>
            </h1>
            <p>
              Visits with doctors whose credentials were checked. A medical history that stays closed to everyone until you open
              it.
            </p>
            {listed ? (
              <HeroSearch facets={facets.data} />
            ) : (
              <div className="row">
                <ButtonLink to="/join" look="light">
                  Create your account
                </ButtonLink>
                <ButtonLink to="/join/doctor" look="outline">
                  I am a doctor
                </ButtonLink>
              </div>
            )}
            <p className="hero-note">Free for patients. A doctor’s fee is paid at the clinic.</p>
          </div>
          <LivePanel />
        </div>
      </section>

      {specialties.length > 1 && (
        <section className="band kinds-band">
          <div className="band-head">
            <h2>What is it about?</h2>
            <Link to="/doctors">All doctors</Link>
          </div>
          <ul className="kinds-wall">
            {specialties.slice(0, 8).map((s) => {
              const KindIcon = iconFor(s.name);
              return (
                <li key={s.name}>
                  <Link to={`/doctors?${new URLSearchParams({ specialty: s.name })}`}>
                    <KindIcon size={40} weight="light" aria-hidden="true" />
                    <b>{s.name}</b>
                    <span>
                      {s.doctors} {s.doctors === 1 ? 'doctor' : 'doctors'}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <section className="chapters" id="how">
        <Chapter
          number="1"
          title="Choose a time that is free"
          text="Doctors open their own half hours, and you book one of them. No phone queue and no “we will call you back”. The doctor confirms, and you can move or cancel at no cost."
          stage={<FreeDays />}
          tone="bone"
        />
        <Chapter
          number="2"
          title="Keep the whole story"
          text="Lab reports, scans, conditions, allergies, prescriptions. Photograph a paper or add a PDF. It is encrypted, sorted by date and there when the next doctor asks."
          stage={<Papers />}
          tone="sun"
          flip
        />
        <Chapter
          number="3"
          title="Open it, and close it again"
          text="A doctor you booked can ask to see your records. They see nothing before you say yes, and you can take it back on the same day or years later. Every look is written down."
          stage={<KeySwitch />}
          tone="deep"
        />
      </section>

      <section className="band rules">
        <div>
          <h2 className="display">Who can see what</h2>
          <p className="lead">These are the rules the server applies to every request, not a promise in a policy.</p>
          <Link to="/privacy" className="arrow-link">
            How your data is handled <ArrowRight size={18} weight="bold" aria-hidden="true" />
          </Link>
        </div>
        <AccessTable />
      </section>

      <section className="for-doctors dark">
        <div className="for-doctors-in">
          <div>
            <h2 className="display">Doctors: paint your week</h2>
            <p className="lead">This is how you open times for booking. Go on, try it.</p>
            <ul className="ticks">
              {[
                'Urgent requests come first',
                'Patients’ records, once they agree',
                'Prescriptions that arrive at once',
                'Your fee, paid to you and not to us',
              ].map((t) => (
                <li key={t}>
                  <Check size={20} weight="bold" aria-hidden="true" /> {t}
                </li>
              ))}
            </ul>
            <ButtonLink to="/join/doctor" look="light">
              Join as a doctor
            </ButtonLink>
          </div>
          <PaintWeek />
        </div>
      </section>

      <section className="band faq">
        <h2 className="display">Good to know</h2>
        <div>
          <div className="answers">
            {QUESTIONS.slice(0, 5).map(([q, a]) => (
              <details key={q}>
                <summary>{q}</summary>
                <p>{a}</p>
              </details>
            ))}
          </div>
          <Link to="/help" className="arrow-link">
            All answers, and how to reach us <ArrowRight size={18} weight="bold" aria-hidden="true" />
          </Link>
        </div>
      </section>

      <section className="closing">
        <div>
          <h2 className="display">Start with one document. Or one visit.</h2>
          <div className="row">
            <ButtonLink to="/join" look="dark">
              Create your account
            </ButtonLink>
            {listed && <ButtonLink to="/doctors">Find a doctor</ButtonLink>}
          </div>
        </div>
        <BlockMark />
      </section>
    </div>
  );
}

function HeroSearch({ facets }: { facets?: Facets }) {
  const navigate = useNavigate();
  return (
    <form
      className="hero-search"
      role="search"
      onSubmit={(e) => {
        e.preventDefault();
        const query = [...new FormData(e.currentTarget)].filter(
          (x): x is [string, string] => typeof x[1] === 'string' && x[1].trim() !== '',
        );
        void navigate(`/doctors?${new URLSearchParams(query)}`);
      }}
    >
      <div>
        <label htmlFor="hero-q">Who do you need?</label>
        <input
          id="hero-q"
          name="q"
          type="search"
          list="hero-kinds"
          placeholder="Specialty, doctor or clinic"
          maxLength={100}
          autoComplete="off"
        />
        <datalist id="hero-kinds">
          {facets?.specialties.map((s) => (
            <option key={s.name} value={s.name} />
          ))}
        </datalist>
      </div>
      <div>
        <label htmlFor="hero-city">Where?</label>
        <select id="hero-city" name="city" defaultValue="">
          <option value="">Anywhere</option>
          {facets?.cities.map((c) => (
            <option key={c.name}>{c.name}</option>
          ))}
        </select>
      </div>
      <button type="submit" className="btn btn-primary">
        <MagnifyingGlass size={20} weight="bold" aria-hidden="true" /> Search
      </button>
    </form>
  );
}

const Chapter = ({
  number,
  title,
  text,
  stage,
  tone,
  flip,
}: {
  number: string;
  title: string;
  text: string;
  stage: ReactNode;
  tone: 'bone' | 'sun' | 'deep';
  flip?: boolean;
}) => (
  <article className={`chapter${flip ? ' chapter-flip' : ''}`}>
    <div className="chapter-text">
      <span className="chapter-no" aria-hidden="true">
        {number}
      </span>
      <h2 className="display">{title}</h2>
      <p className="lead">{text}</p>
    </div>
    <div className={`stage stage-${tone}${tone === 'deep' ? ' dark' : ''}`}>{stage}</div>
  </article>
);

/** The real number of free times per day, over all doctors. Without any, only the picture of it. */
function FreeDays() {
  const navigate = useNavigate();
  const { today } = useNow();
  const free = useQuery({
    queryKey: ['doctors', 'availability'],
    queryFn: () => api.get<{ day: string; free: number }[]>('/doctors/availability'),
    staleTime: 60_000,
  });
  const art = useSeen<SVGSVGElement>();
  const byDay = new Map(free.data?.map((d) => [d.day, d.free]));
  if (!byDay.size)
    return (
      <svg ref={art.ref} viewBox="0 0 420 300" className={`stage-art art${art.seen ? ' art-seen' : ''}`} aria-hidden="true">
        {Array.from({ length: 35 }, (_, i) => (
          <rect
            key={i}
            x={(i % 7) * 60 + 4}
            y={Math.floor(i / 7) * 60 + 4}
            width="52"
            height="52"
            rx="12"
            className={i === 17 ? 'art-pick' : 'art-day'}
          />
        ))}
        <path d="M194 150l11 11 21-23" className="art-tick" />
      </svg>
    );
  return (
    <div className="stage-card">
      <Calendar
        today={today}
        value={null}
        offer={(d) => byDay.get(d)}
        onPick={(date) => void navigate(`/doctors?date=${date}`)}
      />
      <p className="hint">Free times with all doctors right now. Choose a day.</p>
    </div>
  );
}

/** Papers going into the vault, once, when the reader gets there. */
function Papers() {
  const art = useSeen<SVGSVGElement>();
  return (
    <svg ref={art.ref} viewBox="0 0 420 340" className={`stage-art art${art.seen ? ' art-seen' : ''}`} aria-hidden="true">
      {(
        [
          [110, 12, 200],
          [82, 64, 256],
          [54, 116, 312],
        ] as const
      ).map(([x, y, w]) => (
        <g key={x} className="art-sheet-group">
          <rect x={x} y={y} width={w} height="200" rx="16" className="art-sheet" />
          <rect x={x + 26} y={y + 22} width={w * 0.42} height="10" rx="5" className="art-line" />
        </g>
      ))}
      <rect x="20" y="170" width="380" height="160" rx="24" className="art-vault" />
      <rect x="186" y="226" width="48" height="48" rx="12" className="art-key" />
    </svg>
  );
}

/** Not connected to anything: it only shows how the decision feels. */
function KeySwitch() {
  const [open, setOpen] = useState(false);
  return (
    <div className="key-switch">
      <button type="button" role="switch" aria-checked={open} aria-labelledby="key-label" onClick={() => setOpen(!open)}>
        <i>
          {open ? (
            <LockKeyOpen size={56} weight="fill" aria-hidden="true" />
          ) : (
            <LockKey size={56} weight="fill" aria-hidden="true" />
          )}
        </i>
      </button>
      <p id="key-label">
        <b>{open ? 'Open to the doctor you chose' : 'Closed'}</b>
        {open ? 'Only to them, until you close it.' : 'Nobody but you.'}
      </p>
    </div>
  );
}
