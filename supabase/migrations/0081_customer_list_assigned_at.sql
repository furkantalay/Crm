-- Datalar listesi: en son atanan/başvuran en üstte (sort_at = en geç atanma/başvuru/oluşturma zamanı)
create or replace view public.v_customer_list with (security_invoker = true) as
 SELECT c.id, c.company_id, c.full_name, c.phone, c.sector, c.city, c.assigned_to, sp.full_name AS seller_name,
    c.assigned_by, ap.full_name AS assigner_name, c.data_type_id, dt.label AS data_type, c.status_id, st.label AS status,
    st.is_won AS status_is_won, c.last_note, c.applied_at, c.last_action_at, c.created_at, c.is_active,
    ((c.applied_at > (now() - '30 days'::interval)) AND (NOT (EXISTS ( SELECT 1 FROM interactions i
          WHERE ((i.customer_id = c.id) AND (i.user_id IS NOT NULL) AND (COALESCE(i.channel, ''::text) <> ALL (ARRAY['Excel'::text, 'Mükerrer Data'::text]))))))) AS is_priority,
    ai.score AS ai_score, ai.label AS ai_label,
    c.assigned_at,
    greatest(c.assigned_at, c.applied_at, c.created_at) AS sort_at
   FROM customers c
     LEFT JOIN profiles sp ON sp.id = c.assigned_to
     LEFT JOIN profiles ap ON ap.id = c.assigned_by
     LEFT JOIN lookups dt ON dt.id = c.data_type_id
     LEFT JOIN lookups st ON st.id = c.status_id
     LEFT JOIN customer_ai ai ON ai.customer_id = c.id;
