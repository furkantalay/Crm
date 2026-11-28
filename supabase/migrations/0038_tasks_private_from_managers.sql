-- Admin'in verdiği görevleri ve notları yalnız admin ile görevi alan kişi görür.
-- Yönetici yalnız kendi verdiği / kendine verilen görevleri ve admin olmayanların verdiği görevleri görür.
drop policy if exists tasks_read on tasks;
create policy tasks_read on tasks for select to authenticated using (
  company_id = (select current_company_id())
  and (created_by = (select auth.uid()) or assignee = (select auth.uid())
       or (select current_user_role()) = 'admin'
       or ((select current_user_role()) = 'yonetici'
           and not exists (select 1 from profiles p where p.id = tasks.created_by and p.role = 'admin'))));
