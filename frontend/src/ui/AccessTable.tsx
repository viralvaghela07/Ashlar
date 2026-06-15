import { Check, HandPalm, X } from '@phosphor-icons/react';

type Answer = 'yes' | 'ask' | 'no';
const WHO = ['You', 'A doctor you booked', 'Other doctors', 'Administrators'];
const ROWS: [string, Answer, Answer, Answer, Answer][] = [
  ['Your name and the time of a visit', 'yes', 'yes', 'no', 'yes'],
  ['Why you are coming', 'yes', 'yes', 'no', 'no'],
  ['Documents, conditions, prescriptions', 'yes', 'ask', 'no', 'no'],
  ['Email and phone', 'yes', 'ask', 'no', 'yes'],
];
const SAYS = { yes: [Check, 'Yes'], ask: [HandPalm, 'If you agree'], no: [X, 'No'] } as const;

/** What the server enforces, put as a table. Keep it in step with backend/src/lib/guards.js. */
export const AccessTable = () => (
  // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- a scrollable region must be reachable by keyboard
  <div className="access" role="region" aria-label="Who can see what" tabIndex={0}>
    <table>
      <thead>
        <tr>
          <td />
          {WHO.map((h) => (
            <th key={h} scope="col">
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {ROWS.map(([what, ...answers]) => (
          <tr key={what}>
            <th scope="row">{what}</th>
            {answers.map((a, i) => {
              const [AnswerIcon, text] = SAYS[a];
              return (
                <td key={i} className={`access-${a}`} data-who={WHO[i]}>
                  <AnswerIcon size={18} weight="bold" aria-hidden="true" /> {text}
                </td>
              );
            })}
          </tr>
        ))}
      </tbody>
    </table>
  </div>
);
