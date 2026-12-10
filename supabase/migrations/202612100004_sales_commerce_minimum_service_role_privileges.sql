revoke all on public.sales_catalogue,public.sales_bookings,public.sales_payments,public.sales_payment_events from service_role;
grant select on public.sales_catalogue to service_role;
grant select,insert,update on public.sales_bookings to service_role;
grant select,insert on public.sales_payments to service_role;
grant select,insert on public.sales_payment_events to service_role;
grant execute on function public.record_sales_payment(uuid,text,text,numeric,text,text,text) to service_role;
