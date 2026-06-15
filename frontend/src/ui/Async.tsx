import { WarningCircle, WifiSlash } from '@phosphor-icons/react';
import type { UseQueryResult } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { ApiError, messageOf } from '../lib/api.ts';
import { Button } from './Button.tsx';

/** Every remote list goes through here, so none can forget its loading, failed or offline state. */
export function Async<T>({
  query,
  children,
  rows = 3,
}: {
  query: UseQueryResult<T>;
  children: (data: T) => ReactNode;
  rows?: number;
}) {
  if (query.data !== undefined) return <>{children(query.data)}</>;
  if (query.isError) return <Problem error={query.error} retry={() => void query.refetch()} />;
  return <Skeleton rows={rows} />;
}
export function Skeleton({ rows }: { rows: number }) {
  return (
    <div role="status" className="skeleton">
      <span className="sr-only">Loading</span>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="skeleton-row" aria-hidden="true">
          <i />
          <div>
            <b />
            <b />
          </div>
        </div>
      ))}
    </div>
  );
}
export function Problem({ error, retry }: { error: unknown; retry: () => void }) {
  const offline = error instanceof ApiError && error.offline;
  return (
    <div className="empty" role="alert">
      {offline ? <WifiSlash size={28} /> : <WarningCircle size={28} />}
      <h3>{offline ? 'No connection' : 'This did not load'}</h3>
      <p>{messageOf(error)}</p>
      <Button onClick={retry}>Try again</Button>
    </div>
  );
}
export function Empty({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="empty">
      <h3>{title}</h3>
      {children && <p>{children}</p>}
      {action}
    </div>
  );
}
export const ErrorNote = ({ error }: { error: unknown }) =>
  error ? (
    <p className="note note-bad" role="alert">
      <WarningCircle size={20} aria-hidden="true" />
      {messageOf(error)}
    </p>
  ) : null;
