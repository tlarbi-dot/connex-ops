import { updateRateCard } from '@/app/actions';
import { CURRENCIES } from '@/lib/constants';
import { Check, Field, Select } from '@/components/form';
import type { Json } from '@/lib/database.types';
import { SubmitButton } from '@/components/SubmitButton';

type N = Record<string, number | undefined>;
interface Card { currency?: string; revenue?: N & { tiers?: { upTo: number | null; per20: number; per40: number }[] }; expense?: N }

/** Price list of one customer. New files are priced from it as soon as their containers are known. */
export function RateCard({ id, card, currency }: { id: string; card: Json; currency: string }) {
  const c = (card ?? {}) as unknown as Card, r = (c.revenue ?? {}) as N, e = c.expense ?? {}, t = c.revenue?.tiers ?? [];
  const box = (label: string, name: string, v?: number | null) => <Field label={label} name={name} type="number" min="0" defaultValue={v} />;
  return (
    <form action={updateRateCard} className="card pad stack lg">
      <input type="hidden" name="id" value={id} />
      <div className="row between"><div><h2>Price list</h2><p className="small muted">Prices new files by itself. A price typed on a file always wins.</p></div><Select label="Currency" name="card_currency" options={CURRENCIES} defaultValue={c.currency ?? currency} /></div>
      <fieldset><legend>What the customer pays</legend><div className="form-grid">{box('Per 20ft container', 'rev20', r.per20)}{box('Per 40ft container', 'rev40', r.per40)}{box('Per vehicle, LCL or other', 'revOther', r.perOther)}{box('Per BL (admin / agency fee)', 'perBL', r.perBL)}{box('Per shipment', 'revShipment', r.perShipment)}</div></fieldset>
      <fieldset><Check label="Price depends on the number of containers on the BL" name="tiered" defaultChecked={t.length > 0} />
        <div className="form-grid">
          {[0, 1, 2].map((i) => <div key={i} className="stack">{i < 2 ? box(`Step ${i + 1}: up to (containers)`, `t${i + 1}upTo`, t[i]?.upTo ?? [4, 10][i]) : <p className="small muted step3">Step 3: anything above</p>}{box('Per 20ft', `t${i + 1}r20`, t[i]?.per20)}{box('Per 40ft', `t${i + 1}r40`, t[i]?.per40)}</div>)}
        </div></fieldset>
      <fieldset><legend>What it costs us</legend><div className="form-grid">{box('Per 20ft container', 'exp20', e.per20)}{box('Per 40ft container', 'exp40', e.per40)}{box('Per vehicle or other', 'expOther', e.perOther)}{box('Operations: minimum', 'opsMin', e.opsMin)}{box('Operations: each extra container', 'opsPerExtra', e.opsPerExtra)}{box('Per shipment (e.g. Cubag)', 'expShipment', e.perShipment)}</div></fieldset>
      <div className="row between"><Check label="Also price this customer’s open files again" name="reprice" /><SubmitButton className="btn pri">Save price list</SubmitButton></div>
    </form>
  );
}
