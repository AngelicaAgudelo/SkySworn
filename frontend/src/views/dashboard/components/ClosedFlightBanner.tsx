import { Link } from 'react-router-dom';
import { FlightStatus } from '@skysworn/shared';
import { buttonClassName } from '../../../components/ui/buttonStyles';

const NOTICES: Partial<Record<FlightStatus, string>> = {
  [FlightStatus.SOLD_OUT]: 'Este vuelo está agotado',
  [FlightStatus.CANCELLED]: 'Este vuelo fue cancelado',
};

/** Only SOLD_OUT and CANCELLED flights get a banner (A11). */
export function ClosedFlightBanner({ status }: { status: FlightStatus }) {
  const notice = NOTICES[status];
  if (!notice) return null;
  return (
    <div
      role="status"
      className="flex flex-wrap items-center justify-between gap-3 rounded-sw-md border border-sw-red bg-sw-white p-4 text-sw-red"
    >
      <p className="font-semibold">{notice}</p>
      <Link to="/" className={buttonClassName('secondary')}>
        Volver a la búsqueda
      </Link>
    </div>
  );
}
