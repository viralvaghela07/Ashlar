import { fmtMonth, type Wall } from '../lib/time.ts';

export const DateBox = ({ at, off = false }: { at: Wall; off?: boolean }) => (
  <span className={`datebox${off ? ' datebox-off' : ''}`} aria-hidden="true">
    <span>{fmtMonth(at.slice(0, 10)).slice(0, 3)}</span>
    <b>{Number(at.slice(8, 10))}</b>
  </span>
);
