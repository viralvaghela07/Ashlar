import { MagnifyingGlass } from '@phosphor-icons/react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useCallback, useState } from 'react';
import { useSearchParams } from 'react-router';
import { Page } from '../../layout/Page.tsx';
import { api } from '../../lib/api.ts';
import { useNow } from '../../lib/session.tsx';
import { fmtRelativeDay, readDay } from '../../lib/time.ts';
import type { DoctorListing, Facet } from '../../lib/types.ts';
import { iconFor } from './specialties.ts';
import { Async, Empty } from '../../ui/Async.tsx';
import { Button } from '../../ui/Button.tsx';
import { Calendar } from '../../ui/Calendar.tsx';
import { DoctorRow } from '../../ui/DoctorRow.tsx';
import { Popover } from '../../ui/Popover.tsx';

export function Search() {
  const [params, setParams] = useSearchParams();
  const { today } = useNow();
  const [picking, setPicking] = useState(false);
  const closePicker = useCallback(() => setPicking(false), []);
  const filter = {
    q: params.get('q') ?? '',
    specialty: params.get('specialty') ?? '',
    city: params.get('city') ?? '',
    date: readDay(params.get('date')) ?? '',
  };
  const active = Object.entries(filter).filter(([, v]) => v);
  const set = (patch: Partial<typeof filter>) => {
    const next = Object.entries({ ...filter, ...patch }).filter(([, v]) => v);
    setParams(Object.fromEntries(next), { preventScrollReset: true });
  };
  const facets = useQuery({
    queryKey: ['doctors', 'facets'],
    queryFn: () => api.get<{ specialties: Facet[]; cities: Facet[] }>('/doctors/facets'),
    staleTime: 60_000,
  });
  const doctors = useQuery({
    queryKey: ['doctors', 'search', filter],
    queryFn: () => api.get<DoctorListing[]>(`/doctors?${new URLSearchParams(active)}`),
    placeholderData: keepPreviousData,
  });

  return (
    <Page title="Find a doctor">
      <form
        className="search"
        role="search"
        key={filter.q}
        onSubmit={(e) => {
          e.preventDefault();
          set({ q: String(new FormData(e.currentTarget).get('q')).trim() });
        }}
      >
        <div>
          <label htmlFor="q">Doctor or clinic</label>
          <input
            id="q"
            name="q"
            type="search"
            placeholder="Name, specialty or clinic"
            defaultValue={filter.q}
            maxLength={100}
            autoComplete="off"
          />
        </div>
        <div>
          <label htmlFor="city">City</label>
          <select id="city" value={filter.city} onChange={(e) => set({ city: e.target.value })}>
            <option value="">Anywhere</option>
            {facets.data?.cities.map((c) => (
              <option key={c.name}>{c.name}</option>
            ))}
          </select>
        </div>
        <div>
          <span className="seg-label" id="when-label">
            Day
          </span>
          <button
            type="button"
            id="when"
            className="seg-btn"
            aria-labelledby="when-label when"
            aria-expanded={picking}
            aria-haspopup="dialog"
            onClick={() => setPicking(!picking)}
          >
            {filter.date ? fmtRelativeDay(filter.date, today) : 'Any day'}
          </button>
          {picking && (
            <Popover label="Choose a day" onClose={closePicker}>
              <Calendar
                today={today}
                value={filter.date || null}
                offer={() => 'any'}
                onPick={(date) => {
                  set({ date });
                  closePicker();
                }}
              />
              {filter.date && (
                <Button
                  look="quiet"
                  onClick={() => {
                    set({ date: '' });
                    closePicker();
                  }}
                >
                  Any day
                </Button>
              )}
            </Popover>
          )}
        </div>
        <button type="submit" className="go" aria-label="Search">
          <MagnifyingGlass size={22} weight="bold" />
          <span className="go-text">Search</span>
        </button>
      </form>

      {facets.data && facets.data.specialties.length > 1 && (
        <div className="kinds" role="group" aria-label="Specialty">
          {facets.data.specialties.map(({ name }) => {
            const KindIcon = iconFor(name);
            return (
              <button
                key={name}
                type="button"
                aria-pressed={filter.specialty === name}
                onClick={() => set({ specialty: filter.specialty === name ? '' : name })}
              >
                <KindIcon size={28} weight={filter.specialty === name ? 'fill' : 'light'} aria-hidden="true" />
                {name}
              </button>
            );
          })}
        </div>
      )}

      <Async query={doctors} rows={4}>
        {(list) =>
          list.length ? (
            <>
              <div className="results-head">
                <p role="status">
                  {list.length} {list.length === 1 ? 'doctor' : 'doctors'}, soonest first
                </p>
                {active.length > 0 && (
                  <button type="button" className="link-btn" onClick={() => setParams({}, { preventScrollReset: true })}>
                    Clear search
                  </button>
                )}
              </div>
              <ul className="list results" inert={doctors.isPlaceholderData} aria-busy={doctors.isPlaceholderData}>
                {list.map((d) => (
                  <li key={d.id}>
                    <DoctorRow doctor={d} today={today} />
                  </li>
                ))}
              </ul>
            </>
          ) : active.length ? (
            <Empty title="Nobody matches that search" action={<Button onClick={() => setParams({})}>Clear search</Button>}>
              Try another day or city, or search by specialty instead of a name.
            </Empty>
          ) : (
            <Empty title="No doctors are listed yet">Doctors appear here once their credentials have been checked.</Empty>
          )
        }
      </Async>
    </Page>
  );
}
