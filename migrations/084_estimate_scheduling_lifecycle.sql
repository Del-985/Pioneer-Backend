-- The estimate lifecycle ends at acceptance + a real, non-cancelled linked booking.
-- Preserve historical stored statuses and invoices. Derive the effective state from
-- current job/calendar records so cancellation or unlinking reopens scheduling.
CREATE INDEX IF NOT EXISTS work_orders_estimate_schedule_idx
 ON work_orders(estimate_id, business_unit_id, customer_id) WHERE estimate_id IS NOT NULL;
CREATE VIEW estimate_lifecycle AS
 SELECT e.id, e.business_unit_id, e.customer_id,
 CASE WHEN e.status IN ('accepted','completed') THEN
   CASE WHEN booking.schedule_entry_id IS NOT NULL THEN 'completed' ELSE 'accepted' END
 ELSE e.status END AS effective_status,
 booking.work_order_id, booking.work_order_number, booking.work_order_status,
 booking.schedule_entry_id, booking.starts_at, booking.ends_at
 FROM estimates e
 LEFT JOIN LATERAL (
   SELECT w.id AS work_order_id,w.work_order_number,w.status AS work_order_status,
          s.id AS schedule_entry_id,s.starts_at,s.ends_at
   FROM work_orders w
   JOIN schedule_entries s ON s.id=w.schedule_entry_id
     AND s.business_unit_id=e.business_unit_id AND s.customer_id=e.customer_id
   WHERE w.estimate_id=e.id AND w.business_unit_id=e.business_unit_id
     AND w.customer_id=e.customer_id AND w.status IN ('scheduled','in_progress','completed')
     AND s.status IN ('scheduled','in_progress','completed')
     AND (s.ends_at IS NULL OR s.ends_at>s.starts_at)
   ORDER BY s.starts_at,w.id LIMIT 1
 ) booking ON true;
