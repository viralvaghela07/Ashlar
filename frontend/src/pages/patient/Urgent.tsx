import { Phone } from '@phosphor-icons/react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
import { Page } from '../../layout/Page.tsx';
import { api, fieldError } from '../../lib/api.ts';
import { useNow } from '../../lib/session.tsx';
import { addDays, fmtRelativeDay, fmtTime, halfHours } from '../../lib/time.ts';
import type { DoctorListing, UrgentRequest, Urgency } from '../../lib/types.ts';
import { Async, Empty, ErrorNote } from '../../ui/Async.tsx';
import { Button } from '../../ui/Button.tsx';
import { SelectField, TextArea, TextField, formValues } from '../../ui/Field.tsx';
import { useToast } from '../../ui/Toast.tsx';

const LEVELS: [Urgency, string, string][] = [
  ['HIGH', 'Today', 'Severe, or getting worse quickly'],
  ['MEDIUM', 'In the next day or two', 'Painful or worrying, but steady'],
  ['LOW', 'This week', 'Uncomfortable, can wait a few days'],
];

export function Urgent() {
  const { now, today } = useNow();
  const client = useQueryClient();
  const navigate = useNavigate();
  const toast = useToast();
  const doctors = useQuery({ queryKey: ['doctors', 'search', {}], queryFn: () => api.get<DoctorListing[]>('/doctors') });
  const ask = useMutation({
    mutationFn: ({ day, time, ...form }: Record<string, string>) =>
      api.post<UrgentRequest>('/emergency-requests/create', { ...form, requestDateTime: `${day}T${time}` }),
    onSuccess: async (r) => {
      await client.invalidateQueries({ queryKey: ['visits'] });
      toast('Sent. The doctor sees it at the top of their list.');
      void navigate(`/visits/urgent-${r.requestId}`);
    },
  });
  const bad = fieldError(ask.error);
  return (
    <Page title="Ask for an urgent visit" narrow back={{ to: '/visits', label: 'Your visits' }}>
      <div className="stack">
        <p className="note note-urgent">
          <Phone size={22} weight="fill" aria-hidden="true" />
          <span>
            Chest pain, trouble breathing, heavy bleeding, a stroke or thoughts of harming yourself: do not use this form. Call{' '}
            <a href="tel:112">112</a> now.
          </span>
        </p>
        <Async query={doctors} rows={2}>
          {(list) =>
            list.length ? (
              <form
                className="stack"
                onSubmit={(e) => {
                  e.preventDefault();
                  ask.mutate(formValues(e.currentTarget));
                }}
              >
                <fieldset>
                  <legend>How soon do you need to be seen?</legend>
                  <div className="choices">
                    {LEVELS.map(([value, title, text]) => (
                      <label key={value} className="choice" aria-label={`${title}: ${text}`}>
                        <input type="radio" name="urgencyLevel" value={value} required />
                        <span>
                          <strong>{title}</strong>
                          <span className="muted">{text}</span>
                        </span>
                      </label>
                    ))}
                  </div>
                </fieldset>
                <TextArea
                  label="What is wrong?"
                  name="conditionDescription"
                  required
                  maxLength={2000}
                  hint="When it started, how it feels, and anything you already took. Only this doctor sees it."
                />
                <SelectField label="Doctor" name="doctorId" required defaultValue="" hint="Sorted by who has the next free time.">
                  <option value="" disabled>
                    Choose a doctor
                  </option>
                  {list.map((d) => (
                    <option key={d.id} value={d.id}>
                      Dr. {d.firstName} {d.lastName}, {d.specialization}
                      {d.city ? `, ${d.city}` : ''}
                      {d.nextOpenings[0]
                        ? ` (free ${fmtRelativeDay(d.nextOpenings[0], today).toLowerCase()} ${fmtTime(d.nextOpenings[0])})`
                        : ''}
                    </option>
                  ))}
                </SelectField>
                <div className="pair">
                  <TextField
                    label="Best day"
                    name="day"
                    type="date"
                    required
                    defaultValue={today}
                    min={today}
                    max={addDays(today, 7)}
                    error={bad?.field === 'requestDateTime' ? bad.message : null}
                  />
                  <SelectField
                    label="Best time"
                    name="time"
                    required
                    defaultValue={halfHours(0, 24).find((t) => t > now.slice(11, 16)) ?? '09:00'}
                  >
                    {halfHours(0, 24).map((t) => (
                      <option key={t} value={t}>
                        {fmtTime(`${today}T${t}`)}
                      </option>
                    ))}
                  </SelectField>
                </div>
                <TextField
                  label="Where are you?"
                  name="currentLocation"
                  maxLength={255}
                  hint="Only if it helps the doctor, for example when you cannot travel."
                />
                {!bad && <ErrorNote error={ask.error} />}
                <Button type="submit" look="primary" wide busy={ask.isPending}>
                  Send to the doctor
                </Button>
                <p className="small muted">
                  This is a request, not a promise. If nobody answers and you feel worse, go to a hospital or call 112.
                </p>
              </form>
            ) : (
              <Empty title="No doctor is available here">Please contact a clinic or hospital near you directly.</Empty>
            )
          }
        </Async>
      </div>
    </Page>
  );
}
