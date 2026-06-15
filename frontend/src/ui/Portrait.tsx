import { useState } from 'react';

// Ink-dark grounds that hold white lettering at any size. Picked by name, so a person always looks the same.
const GROUNDS = ['#1f4a3a', '#6b3418', '#33403c', '#7a5200', '#4c2730', '#24465a'];
const pick = (name: string) => GROUNDS[[...name].reduce((sum, c) => sum + c.charCodeAt(0), 0) % GROUNDS.length];

/** A photo the doctor uploaded, or their initials. Never a stock picture of somebody else. */
export function Portrait({ name, photo, size }: { name: string; photo?: string | null; size: 's' | 'm' | 'l' }) {
  const [failed, setFailed] = useState<string | null>(null);
  const clean = name.replace(/^Dr\.?\s+/, '');
  if (photo && photo !== failed)
    return <img className={`portrait portrait-${size}`} src={photo} alt="" loading="lazy" onError={() => setFailed(photo)} />;
  const initials = clean
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => [...w][0])
    .join('')
    .toUpperCase();
  return (
    <span className={`portrait portrait-${size}`} style={{ backgroundColor: pick(clean) }} aria-hidden="true">
      {initials}
    </span>
  );
}
