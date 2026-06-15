import { useId, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';

type Common = { label: string; hint?: ReactNode; error?: string | null };

function Frame({ id, label, hint, error, optional, children }: Common & { id: string; optional: boolean; children: ReactNode }) {
  return (
    <div className={`field${error ? ' field-bad' : ''}`}>
      <label htmlFor={id}>
        {label}
        {optional && <span className="optional"> (optional)</span>}
      </label>
      {children}
      {hint && !error && (
        <p className="hint" id={`${id}-note`}>
          {hint}
        </p>
      )}
      {error && (
        <p className="field-error" id={`${id}-note`} role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
const describe = (id: string, { hint, error }: Common) => ({
  'aria-describedby': hint || error ? `${id}-note` : undefined,
  'aria-invalid': error ? true : undefined,
});

export function TextField({ label, hint, error, ...rest }: Common & InputHTMLAttributes<HTMLInputElement>) {
  const id = useId();
  return (
    <Frame id={id} label={label} hint={hint} error={error} optional={!rest.required && !rest.readOnly && rest.type !== 'search'}>
      <input id={id} {...describe(id, { label, hint, error })} {...rest} />
    </Frame>
  );
}
export function TextArea({ label, hint, error, ...rest }: Common & TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const id = useId();
  return (
    <Frame id={id} label={label} hint={hint} error={error} optional={!rest.required}>
      <textarea id={id} rows={4} {...describe(id, { label, hint, error })} {...rest} />
    </Frame>
  );
}
export function SelectField({ label, hint, error, children, ...rest }: Common & SelectHTMLAttributes<HTMLSelectElement>) {
  const id = useId();
  return (
    <Frame id={id} label={label} hint={hint} error={error} optional={!rest.required}>
      <select id={id} {...describe(id, { label, hint, error })} {...rest}>
        {children}
      </select>
    </Frame>
  );
}

/** Reads a form into plain trimmed strings; empty fields are left out. */
export function formValues(form: HTMLFormElement): Record<string, string> {
  const entries = [...new FormData(form)].filter((e): e is [string, string] => typeof e[1] === 'string' && e[1].trim() !== '');
  return Object.fromEntries(entries.map(([k, v]) => [k, k.toLowerCase().includes('password') ? v : v.trim()]));
}
