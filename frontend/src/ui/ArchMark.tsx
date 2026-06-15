/**
 * The mark of Ashlar: an arch of five fitted stones. The last one, the keystone, holds the others, and it is the
 * patient's. `build` lays the stones in the order a mason would; it is used only where something has just been completed.
 */
const STONES = [
  'M7 36.3h14.5v23.7h-14.5z',
  'M42.5 36.3h14.5v23.7h-14.5z',
  'M7.03 33.7A25 25 0 0 1 21.84 12.16L27.05 25.74A10.5 10.5 0 0 0 21.58 33.7Z',
  'M56.97 33.7A25 25 0 0 0 42.16 12.16L36.95 25.74A10.5 10.5 0 0 1 42.42 33.7Z',
];
const KEYSTONE = 'M22.29 6.09H41.71L33.72 26.88H30.28Z';

export const ArchMark = ({ size = 34, build = false }: { size?: number; build?: boolean }) => (
  <svg className={`arch${build ? ' arch-build' : ''}`} width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
    {STONES.map((d) => (
      <path key={d} d={d} className="arch-stone" />
    ))}
    <path d={KEYSTONE} className="arch-key" />
  </svg>
);
