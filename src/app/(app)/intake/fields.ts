/** The boxes of a file that the papers can fill. */
export const FIELDS: [string, string, ('date' | 'number' | 'wide')?][] = [
  ['register_no', 'Shipment ID'], ['bl_or_awb_no', 'BL / AWB number'], ['shipping_line_or_airline', 'Shipping line / airline'], ['vessel_or_flight', 'Vessel / flight'], ['voyage', 'Voyage'],
  ['port_of_loading', 'Port of loading'], ['port_of_discharge', 'Port of discharge'], ['etd', 'ETD', 'date'], ['eta', 'ETA', 'date'], ['ata', 'Arrived (ATA)', 'date'],
  ['shipper', 'Shipper'], ['cargo_description', 'Cargo', 'wide'], ['packages', 'Packages', 'number'], ['weight_kg', 'Weight (kg)', 'number'], ['hs_codes', 'HS codes'], ['declaration_no', 'Declaration no.'],
  ['pre_alert_on', 'Pre-alert received', 'date'], ['permits_approved_on', 'Permits approved', 'date'], ['boe_submitted_on', 'BOE submitted', 'date'], ['boe_assessed_on', 'BOE assessed', 'date'], ['duty_paid_on', 'Duty paid', 'date'], ['cleared_on', 'Customs cleared', 'date'], ['delivered_at', 'Delivered', 'date'],
];
/** Boxes that may be closed for a role once they are filled on an existing file. */
export const LOCKABLE = [...FIELDS.map(([k]) => k), 'assigned_officer_id'];
