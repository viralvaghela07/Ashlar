import { X } from '@phosphor-icons/react';
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router';
import { Brand } from '../ui/Brand.tsx';
import { Button } from '../ui/Button.tsx';

interface Props {
  /** Names the browser tab. */
  title: string;
  question: string;
  intro?: ReactNode;
  step: number;
  steps: number;
  exit: string;
  onBack?: () => void;
  next: string;
  nextDisabled?: boolean;
  busy?: boolean;
  onNext: (form: HTMLFormElement) => void;
  aside?: ReactNode;
  children?: ReactNode;
}

/** One question at a time, with the way back and the progress always in the same place. */
export function Flow({
  title,
  question,
  intro,
  step,
  steps,
  exit,
  onBack,
  next,
  nextDisabled,
  busy,
  onNext,
  aside,
  children,
}: Props) {
  const heading = useRef<HTMLHeadingElement>(null);
  const [shown, setShown] = useState({ step, way: 'forward' });
  if (shown.step !== step) setShown({ step, way: step > shown.step ? 'forward' : 'back' });
  useEffect(() => {
    document.title = `${title} | Ashlar`;
  }, [title]);
  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }, [question]);
  return (
    <div className="flow">
      <header className="flow-top">
        <Brand />
        <Link to={exit} className="btn btn-plain flow-exit">
          <X size={18} weight="bold" aria-hidden="true" /> Leave
        </Link>
      </header>
      <main id="main" className={`flow-main${aside ? ' flow-with-aside' : ''}`}>
        <form
          id="flow-form"
          className="flow-step"
          data-way={shown.way}
          key={question}
          onSubmit={(e: FormEvent<HTMLFormElement>) => {
            e.preventDefault();
            if (!busy && !nextDisabled) onNext(e.currentTarget);
          }}
        >
          <div>
            <p className="flow-count">
              Step {step} of {steps}
            </p>
            <h1 ref={heading} tabIndex={-1}>
              {question}
            </h1>
            {intro && <p className="flow-intro">{intro}</p>}
          </div>
          {children}
        </form>
        {aside && <aside className="flow-aside">{aside}</aside>}
      </main>
      <footer className="flow-foot">
        <div className="flow-progress" aria-hidden="true">
          {Array.from({ length: steps }, (_, i) => (
            <i key={i} className={i < step ? 'on' : undefined} />
          ))}
        </div>
        <div className="flow-actions">
          {onBack ? (
            <Button look="quiet" onClick={onBack}>
              Back
            </Button>
          ) : (
            <span />
          )}
          <Button type="submit" form="flow-form" look="primary" busy={busy} disabled={nextDisabled}>
            {next}
          </Button>
        </div>
      </footer>
    </div>
  );
}
