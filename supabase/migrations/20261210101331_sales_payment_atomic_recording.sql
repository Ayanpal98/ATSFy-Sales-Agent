create or replace function public.record_sales_payment(p_booking_id uuid,p_provider_order_id text,p_provider_payment_id text,p_amount numeric,p_payment_method text default null,p_event_id text default null,p_event_type text default 'payment.captured')
returns jsonb language plpgsql set search_path='' as $$
declare v_booking public.sales_bookings%rowtype; v_payment_id uuid; v_event_id uuid;
begin
 if p_amount<=0 then raise exception 'Payment amount must be positive'; end if;
 if p_event_id is not null then
  insert into public.sales_payment_events(provider_event_id,event_type,booking_id,provider_order_id,provider_payment_id)
  values(p_event_id,p_event_type,p_booking_id,p_provider_order_id,p_provider_payment_id)
  on conflict(provider_event_id) do nothing returning id into v_event_id;
  if v_event_id is null then return jsonb_build_object('ok',true,'duplicate',true); end if;
 end if;
 select * into v_booking from public.sales_bookings where id=p_booking_id for update;
 if not found then raise exception 'Booking not found'; end if;
 insert into public.sales_payments(booking_id,provider_order_id,provider_payment_id,amount,currency,status,payment_method,captured_at)
 values(p_booking_id,p_provider_order_id,p_provider_payment_id,p_amount,'INR','captured',p_payment_method,now())
 on conflict(provider_payment_id) do nothing returning id into v_payment_id;
 if v_payment_id is null then return jsonb_build_object('ok',true,'duplicate',true); end if;
 if v_booking.amount_paid+p_amount>v_booking.total_amount then raise exception 'Captured payment exceeds booking balance'; end if;
 update public.sales_bookings set amount_paid=amount_paid+p_amount,
 status=case when amount_paid+p_amount>=total_amount then 'paid' else 'partially_paid' end,
 razorpay_order_id=p_provider_order_id where id=p_booking_id;
 return jsonb_build_object('ok',true,'duplicate',false,'payment_id',v_payment_id);
end; $$;
revoke all on function public.record_sales_payment(uuid,text,text,numeric,text,text,text) from public,anon,authenticated;
grant execute on function public.record_sales_payment(uuid,text,text,numeric,text,text,text) to service_role;
