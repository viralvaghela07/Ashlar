import { Star } from '@phosphor-icons/react';

export const Stars = ({ value }: { value: number }) => (
  <span className="stars" role="img" aria-label={`${value} out of 5`}>
    {[1, 2, 3, 4, 5].map((n) => (
      <Star key={n} size={16} weight={n <= value ? 'fill' : 'regular'} aria-hidden="true" />
    ))}
  </span>
);
