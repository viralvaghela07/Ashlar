// The arch, laid in half hours: the same blocks doctors open and patients book.
const MARK = [
  '....***....',
  '..11***11..',
  '.111.*.111.',
  '111.....111',
  '111.....111',
  '111.....111',
  '111.....111',
  '111.....111',
  '111.....111',
];
const PAD = 2;
const COLS = 11 + PAD * 2;
const ROWS = MARK.length + PAD * 2;

export const BlockMark = () => (
  <svg className="block-mark" viewBox={`0 0 ${COLS * 40} ${ROWS * 40}`} aria-hidden="true">
    {Array.from({ length: COLS * ROWS }, (_, i) => {
      const [x, y] = [i % COLS, Math.floor(i / COLS)];
      const cell = MARK[y - PAD]?.[x - PAD];
      const kind = cell === '1' ? 'bm-on' : cell === '*' ? 'bm-key' : 'bm-off';
      return (
        <rect
          key={i}
          x={x * 40 + 3}
          y={y * 40 + 3}
          width="34"
          height="34"
          rx="7"
          className={kind}
          style={{
            animationDelay:
              kind === 'bm-off' ? '0ms' : kind === 'bm-key' ? '980ms' : `${(ROWS - PAD - 1 - y) * 95 + (x % 3) * 25}ms`,
          }}
        />
      );
    })}
  </svg>
);
