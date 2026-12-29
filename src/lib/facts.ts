import type { Database } from './database.types';
import { STAGES, type Stage } from './constants';

type Row = Database['public']['Views']['shipment_facts']['Row'];
type Always = 'id' | 'file_ref' | 'service_type' | 'status' | 'stage' | 'customer_id' | 'customer_name' | 'teu' | 'containers' | 'containers_in_port'
  | 'open_payments' | 'payments_to_approve' | 'missing_documents' | 'currency' | 'fx_rate' | 'created_at' | 'last_activity_at';
/** One file with everything the lists and reports need. Views lose "not null", so it is put back here. */
export type Facts = Omit<Row, Always> & { [K in Always]: NonNullable<Row[K]> };

/** Files the team still works on. Invoiced files only wait to be closed. */
export const WORKING: Stage[] = STAGES.slice(0, STAGES.indexOf('Invoiced'));
export const isWorking = (s: { status: Stage }) => WORKING.includes(s.status);
