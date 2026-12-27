import type { Metadata } from 'next';
import { Signals } from './Signals.tsx';
import '../dashboard.css';
import './signals.css';

export const metadata: Metadata = { title: 'Green Signal: live signals' };

export default function Page() {
  return <Signals />;
}
