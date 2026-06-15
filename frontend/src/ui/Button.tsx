import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { Link, type LinkProps } from 'react-router';

type Look = 'primary' | 'dark' | 'light' | 'outline' | 'plain' | 'quiet' | 'danger';
type Props = ButtonHTMLAttributes<HTMLButtonElement> & { look?: Look; busy?: boolean; icon?: ReactNode; wide?: boolean };

const classes = (look: Look, wide?: boolean, extra = '') => `btn btn-${look}${wide ? ' btn-wide' : ''} ${extra}`.trim();

export function Button({
  look = 'plain',
  busy = false,
  icon,
  wide,
  className,
  children,
  disabled,
  type = 'button',
  ...rest
}: Props) {
  return (
    <button
      type={type}
      className={classes(look, wide, className)}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      {...rest}
    >
      {busy ? <span className="spinner" aria-hidden="true" /> : icon}
      {children}
    </button>
  );
}
export function ButtonLink({
  look = 'plain',
  icon,
  wide,
  className,
  children,
  ...rest
}: LinkProps & { look?: Look; icon?: ReactNode; wide?: boolean; children: ReactNode }) {
  return (
    <Link className={classes(look, wide, className)} {...rest}>
      {icon}
      {children}
    </Link>
  );
}
