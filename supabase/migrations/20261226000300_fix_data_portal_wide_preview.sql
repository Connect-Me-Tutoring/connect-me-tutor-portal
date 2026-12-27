-- Previewing an uploaded dataset with more than 100 columns failed with "cannot pass more than
-- 100 arguments to a function". A separate migration because 20261226000200 is already applied
-- to dev. Grants on the function are kept.

create or replace function public.data_portal_dataset_preview(p_name text, p_limit integer default 25)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, analysis, pg_temp
as $$
declare
  v_dataset analysis.uploaded_datasets;
  v_rows jsonb;
begin
  perform analysis.require_active_admin();

  select * into v_dataset from analysis.uploaded_datasets where name = p_name;
  if not found then
    raise exception 'Unknown dataset';
  end if;

  -- Built from each row as jsonb, not with jsonb_build_array(col, ...): a function call takes
  -- at most 100 arguments, and a dataset can have 200 columns.
  execute format(
    'select coalesce(jsonb_agg((
       select jsonb_agg(to_jsonb(t) -> x.c order by x.ord)
       from unnest($1) with ordinality as x(c, ord)
     )), ''[]''::jsonb)
     from (select * from uploads.%I limit %s) as t',
    v_dataset.name,
    least(greatest(coalesce(p_limit, 25), 1), 100)
  ) into v_rows using v_dataset.columns;

  return jsonb_build_object(
    'name', v_dataset.name,
    'columns', to_jsonb(v_dataset.columns),
    'rowCount', v_dataset.row_count,
    'rows', v_rows
  );
end;
$$;
