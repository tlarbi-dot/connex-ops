// The 3D pictures of the app, one family: made and rendered for CONNEX (see DESIGN.md, section 6). They decorate, so screen readers skip them.
import hero from '@/art/hero.webp';
import ship from '@/art/ship.webp';
import vessel from '@/art/vessel.webp';
import truck from '@/art/truck.webp';
import warehouse from '@/art/warehouse.webp';
import folder from '@/art/folder.webp';
import files from '@/art/files.webp';
import coins from '@/art/coins.webp';
import pay from '@/art/pay.webp';
import invoice from '@/art/invoice.webp';
import alert from '@/art/alert.webp';
import clock from '@/art/clock.webp';
import hourglass from '@/art/hourglass.webp';
import shield from '@/art/shield.webp';
import chart from '@/art/chart.webp';
import dash from '@/art/dash.webp';
import board from '@/art/board.webp';
import customers from '@/art/customers.webp';
import users from '@/art/users.webp';
import settings from '@/art/settings.webp';
import importer from '@/art/importer.webp';
import report from '@/art/report.webp';
import lock from '@/art/lock.webp';
import search from '@/art/search.webp';
import profile from '@/art/profile.webp';

const ART = { ship, vessel, truck, warehouse, folder, files, coins, pay, invoice, alert, clock, hourglass, shield, chart, dash, board, customers, users, settings, importer, report, lock, search, profile };
export type ArtName = keyof typeof ART;

export function Art({ name, size = 56, className = '' }: { name: ArtName; size?: number; className?: string }) {
  return <img className={`art3d ${className}`} src={ART[name].src} width={size} height={size} alt="" decoding="async" />;
}

/** The port of the sign-in page. */
export function PortScene() {
  return <img className="art" src={hero.src} width={hero.width} height={hero.height} alt="" decoding="async" fetchPriority="high" />;
}
