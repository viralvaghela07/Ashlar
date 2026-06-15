import { ArrowLeft } from '@phosphor-icons/react';
import { useEffect, useRef, type ReactNode } from 'react';
import { Link } from 'react-router';

/** Names the page for the browser tab, and moves screen readers to its heading after navigation. */
export function Page({
  title,
  heading,
  back,
  actions,
  narrow,
  children,
}: {
  title: string;
  heading?: ReactNode;
  back?: { to: string; label: string };
  actions?: ReactNode;
  narrow?: boolean;
  children: ReactNode;
}) {
  const ref = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    document.title = `${title} | Ashlar`;
  }, [title]);
  useEffect(() => ref.current?.focus({ preventScroll: true }), []);
  return (
    <div className={`page${narrow ? ' page-narrow' : ''}`}>
      {back && (
        <Link className="back" to={back.to}>
          <ArrowLeft size={18} weight="bold" aria-hidden="true" /> {back.label}
        </Link>
      )}
      <div className="page-head">
        <h1 ref={ref} tabIndex={-1}>
          {heading ?? title}
        </h1>
        {actions && <div className="page-actions">{actions}</div>}
      </div>
      {children}
    </div>
  );
}
export const Section = ({ title, aside, children }: { title: string; aside?: ReactNode; children: ReactNode }) => (
  <section className="section">
    <div className="section-head">
      <h2>{title}</h2>
      {aside}
    </div>
    {children}
  </section>
);
