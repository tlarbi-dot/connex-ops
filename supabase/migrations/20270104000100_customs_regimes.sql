-- The customs regimes to choose from. Files keep what they have; the app reads "Transit" and "Transshipment" as the last one.
update public.settings
   set value = jsonb_set(value, '{regimes}', '["Import", "Export", "Warehousing", "Re-export", "Transit / transshipment"]')
 where key = 'form_defaults';
