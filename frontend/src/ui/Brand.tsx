import { Link } from 'react-router';
import { ArchMark } from './ArchMark.tsx';

export const Brand = ({ to = '/' }: { to?: string }) => (
  <Link to={to} className="brand">
    <ArchMark /> Ashlar
  </Link>
);
