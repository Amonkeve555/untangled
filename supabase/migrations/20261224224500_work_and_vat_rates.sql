-- Work, transport and other services in a company's own price list, the reduced VAT rate and
-- companies outside VAT. The checks only accept more than before: no row is changed, moved or
-- removed, and application 0.22.0 already reads everything the next version writes.

-- Approved revisions seal the rate they were approved with; 0 is a company outside VAT.
alter table public.bh_quote_revisions drop constraint bh_quote_revisions_tax_rate_check;
alter table public.bh_quote_revisions add constraint bh_quote_revisions_tax_rate_check check (tax_rate in (0,0.12,0.21));

-- Hours and days of work.
alter table public.bh_quote_lines drop constraint bh_quote_lines_unit_check;
alter table public.bh_quote_lines add constraint bh_quote_lines_unit_check check (unit in ('ks','m','m²','m³','bal','kg','km','hod','den'));
alter table public.bh_quote_revision_lines drop constraint bh_quote_revision_lines_unit_check;
alter table public.bh_quote_revision_lines add constraint bh_quote_revision_lines_unit_check check (unit in ('ks','m','m²','m³','bal','kg','km','hod','den'));

-- Own items were stocked goods only. A service has no stock (the table check says so already)
-- and an item never changes from one to the other, because stock and purchases depend on it.
do $$ declare definition text; original text;
 goods text:='x.unit not in (''ks'',''m'',''m²'',''m³'',''bal'',''kg'') or x.service or x.stock_slot is null or x.stock_name is distinct from x.name)';
 marker text:=' then raise check_violation using message=''Invalid catalog change''; end if;';
begin
 select pg_get_functiondef('business_hub_private.write_supply_records(integer,jsonb,text)'::regprocedure) into definition;
 original:=definition;
 -- The rule stands in two checks: for added items and for the whole catalog.
 if length(definition)-length(replace(definition,goods,''))<>2*length(goods)
  or length(definition)-length(replace(definition,marker,''))<>length(marker)
 then raise check_violation using message='Unexpected supply writer'; end if;
 definition:=replace(definition,goods,
  'case when x.service then x.unit not in (''hod'',''den'',''km'',''ks'',''m'',''m²'',''m³'') or x.stock_slot is not null
   else x.unit not in (''ks'',''m'',''m²'',''m³'',''bal'',''kg'') or x.stock_slot is null or x.stock_name is distinct from x.name end)');
 definition:=replace(definition,marker,
 '
 or exists(select 1 from public.bh_products p join jsonb_populate_recordset(null::public.bh_products,payload->''products'') x on x.id=p.id
  where p.tenant_id=tenant and x.service is distinct from p.service)
'||marker);
 execute definition;
end $$;
notify pgrst,'reload schema';
