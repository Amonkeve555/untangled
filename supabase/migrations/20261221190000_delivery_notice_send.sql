-- Delivery notices: the planner can send a reviewed notice to a customer as a new e-mail
-- over the company's own SMTP. It reuses the send ledger (one send per key, daily limit,
-- uncertain outcomes resolved by the owner); a notice key is 'notice-' + 40 hex characters
-- and needs no received message. Everything else in begin_mail_send stays the same.
create or replace function business_hub_private.begin_mail_send(expected_tenant uuid,expected_selection integer,mail text,mailbox text,payload_hash text,recipient text,subject text) returns jsonb language plpgsql security definer set search_path='' as $$
declare tenant uuid; actor uuid:=business_hub_private.team_actor(); existing business_hub_private.mail_sends; new_id bigint; begin
 tenant:=business_hub_private.mail_scope(expected_tenant,expected_selection,array['owner','operator']);
 perform pg_advisory_xact_lock(hashtextextended('bh_mail_send:'||tenant::text,0));
 if not exists(select 1 from business_hub_private.mail_credentials c join public.bh_mailboxes b on b.tenant_id=c.tenant_id and b.id=c.mailbox_id where c.tenant_id=tenant and c.mailbox_id=mailbox and b.connection='connected' and c.smtp_host is not null) then raise check_violation using message='Mailbox cannot send'; end if;
 -- Delivery notices (new messages, not replies) use a key derived from route, stop and time window.
 if mail !~ '^notice-[0-9a-f]{40}$' and not exists(select 1 from public.bh_mail_messages where tenant_id=tenant and id=mail and mailbox_id=mailbox) then raise check_violation using message='Message not in mailbox'; end if;
 select * into existing from business_hub_private.mail_sends s where s.tenant_id=tenant and s.mail_id=mail and s.status in ('sending','sent','uncertain') for update;
 if found then
  -- A claim nobody completed within two minutes may or may not have been delivered.
  if existing.status='sending' and existing.created_at<clock_timestamp()-interval '2 minutes' then
   update business_hub_private.mail_sends set status='uncertain',completed_at=clock_timestamp() where tenant_id=tenant and id=existing.id;
   existing.status:='uncertain';
  end if;
  return jsonb_build_object('status',existing.status,'id',existing.id,'sameContent',existing.payload_hash=$5);
 end if;
 if (select count(*) from business_hub_private.mail_sends s where s.tenant_id=tenant and s.created_at>clock_timestamp()-interval '1 day')>=100 then
  return jsonb_build_object('status','limit');
 end if;
 insert into business_hub_private.mail_sends(tenant_id,mail_id,mailbox_id,payload_hash,recipient,subject,status,actor_id)
 values(tenant,mail,mailbox,$5,$6,$7,'sending',actor) returning id into new_id;
 return jsonb_build_object('status','new','id',new_id);
end $$;
