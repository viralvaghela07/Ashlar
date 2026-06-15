import { useEffect, useRef, type ReactNode } from 'react';
import { Brand } from '../ui/Brand.tsx';

/** Signing in and up: the form on one side, and beside it something true about the product. */
export function Split({
  title,
  intro,
  panel,
  children,
}: {
  title: string;
  intro?: ReactNode;
  panel: ReactNode;
  children: ReactNode;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    document.title = `${title} | Ashlar`;
    heading.current?.focus({ preventScroll: true });
  }, [title]);
  return (
    <div className="split">
      <div className="split-form">
        <header>
          <Brand />
        </header>
        <main id="main">
          <h1 ref={heading} tabIndex={-1}>
            {title}
          </h1>
          {intro && <p className="split-intro">{intro}</p>}
          {children}
        </main>
      </div>
      <aside className="split-panel dark">
        <div className="split-content">{panel}</div>
      </aside>
    </div>
  );
}
