import { test } from 'node:test';
import assert from 'node:assert/strict';
import { groupOf, regimeOf } from '../src/lib/regime';

test('every file in its group', () => {
  const g = (service_type: string, regime: string | null = null) => groupOf({ service_type, regime });
  assert.deepEqual([g('Import'), g('Import', 'Import'), g('Import', 'Warehousing'), g('Import', 'Ex-warehouse'), g('Import', 'Temporary import'), g('Import', 'Free zone')], Array(6).fill('import'));
  assert.deepEqual([g('Export'), g('Export', 'Export'), g('Export', 'Re-export'), g('Import', 'Re-export')], Array(4).fill('export'));
  assert.deepEqual([g('Import', 'Transit'), g('Export', 'Transshipment'), g('Import', 'Transhipment'), g('Import', 'Transit / transshipment')], Array(4).fill('transit'));
  assert.deepEqual([g('Transport'), g('Warehouse'), g('Transport', 'Transit')], [null, null, 'transit']);
});
test('the name of the regime', () => {
  assert.deepEqual(['Transit', 'Transshipment', 'Warehousing', null].map((regime) => regimeOf({ service_type: 'Import', regime })), ['Transit / transshipment', 'Transit / transshipment', 'Warehousing', 'Import']);
  assert.equal(regimeOf({ service_type: 'Transport', regime: null }), null);
});
