import { useNow } from '../lib/session.tsx';
import { BlockMark } from './BlockMark.tsx';
import { Board, useDoctors } from './Board.tsx';

/** The board when there is something to show on it, the mark when there is not. */
export function LivePanel({ rows, caption }: { rows?: number; caption?: string }) {
  const doctors = useDoctors();
  const { now } = useNow();
  const any = doctors.data?.some((d) => d.nextOpenings.some((at) => at > now));
  if (any) return <Board rows={rows} />;
  return (
    <>
      <BlockMark />
      {caption && <p className="display">{caption}</p>}
    </>
  );
}
