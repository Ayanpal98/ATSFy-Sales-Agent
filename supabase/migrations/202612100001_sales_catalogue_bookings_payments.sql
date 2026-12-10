create table if not exists public.sales_catalogue (
 id uuid primary key default gen_random_uuid(), item_kind text not null check(item_kind in ('service','product')),
 item_key text not null, offer_tier text not null, name text not null, description text not null default '',
 includes jsonb not null default '[]'::jsonb check(jsonb_typeof(includes)='array'), note text not null default '',
 billing text not null default 'One-time', list_price numeric(12,2) check(list_price is null or list_price>0),
 currency text not null default 'INR' check(currency='INR'), gst_rate numeric(5,2) not null default 18 check(gst_rate between 0 and 100),
 booking_enabled boolean not null default false, booking_mode text not null default 'full' check(booking_mode in ('full','fixed','percentage')),
 booking_amount numeric(12,2), active boolean not null default true, sort_order integer not null default 0,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 unique(item_kind,item_key,offer_tier),
 check((booking_mode='full' and booking_amount is null) or (booking_mode='fixed' and booking_amount>0) or (booking_mode='percentage' and booking_amount>0 and booking_amount<=100)),
 check(not booking_enabled or list_price is not null)
);
create table if not exists public.sales_bookings (
 id uuid primary key default gen_random_uuid(), booking_code text not null unique, share_token text not null unique,
 lead_id uuid references public.leads(id) on delete set null, catalogue_id uuid references public.sales_catalogue(id) on delete restrict,
 salesperson_id uuid references auth.users(id) on delete set null, offer_snapshot jsonb not null,
 customer_name text, customer_email text, customer_phone text,
 total_amount numeric(12,2) not null check(total_amount>0), booking_amount numeric(12,2) not null check(booking_amount>0 and booking_amount<=total_amount),
 amount_paid numeric(12,2) not null default 0 check(amount_paid>=0 and amount_paid<=total_amount),
 currency text not null default 'INR' check(currency='INR'), gst_rate numeric(5,2) not null default 18 check(gst_rate between 0 and 100),
 payment_mode text check(payment_mode in ('full','advance')),
 status text not null default 'link_created' check(status in ('link_created','pending','partially_paid','paid','failed','cancelled','expired','refunded')),
 razorpay_order_id text, expires_at timestamptz not null default(now()+interval '14 days'),
 created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table if not exists public.sales_payments (
 id uuid primary key default gen_random_uuid(), booking_id uuid not null references public.sales_bookings(id) on delete restrict,
 provider text not null default 'razorpay' check(provider='razorpay'), provider_order_id text not null,
 provider_payment_id text not null unique, amount numeric(12,2) not null check(amount>0),
 currency text not null default 'INR' check(currency='INR'),
 status text not null check(status in ('created','authorized','captured','failed','refunded')),
 payment_method text, captured_at timestamptz, created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table if not exists public.sales_payment_events (
 id uuid primary key default gen_random_uuid(), provider_event_id text not null unique, event_type text not null,
 booking_id uuid references public.sales_bookings(id) on delete set null, provider_order_id text,
 provider_payment_id text, processed_at timestamptz not null default now()
);
create index if not exists sales_catalogue_active_sort_idx on public.sales_catalogue(active,sort_order);
create index if not exists sales_bookings_lead_created_idx on public.sales_bookings(lead_id,created_at desc);
create index if not exists sales_bookings_status_created_idx on public.sales_bookings(status,created_at desc);
create index if not exists sales_payments_booking_idx on public.sales_payments(booking_id,created_at desc);
alter table public.sales_catalogue enable row level security;
alter table public.sales_bookings enable row level security;
alter table public.sales_payments enable row level security;
alter table public.sales_payment_events enable row level security;
revoke all on public.sales_catalogue,public.sales_bookings,public.sales_payments,public.sales_payment_events from anon,authenticated;
grant select,insert,update on public.sales_catalogue to authenticated;
grant select on public.sales_bookings,public.sales_payments to authenticated;
create policy "ATSFY admins manage sales catalogue" on public.sales_catalogue for all to authenticated
 using((select auth.jwt()->'app_metadata'->>'role') in('admin','founder'))
 with check((select auth.jwt()->'app_metadata'->>'role') in('admin','founder'));
create policy "ATSFY admins read sales bookings" on public.sales_bookings for select to authenticated
 using((select auth.jwt()->'app_metadata'->>'role') in('admin','founder'));
create policy "ATSFY admins read sales payments" on public.sales_payments for select to authenticated
 using((select auth.jwt()->'app_metadata'->>'role') in('admin','founder'));
create or replace function public.set_sales_updated_at() returns trigger language plpgsql set search_path='' as $$
begin new.updated_at=pg_catalog.now(); return new; end; $$;
revoke all on function public.set_sales_updated_at() from public,anon,authenticated;
create trigger sales_catalogue_updated_at before update on public.sales_catalogue for each row execute function public.set_sales_updated_at();
create trigger sales_bookings_updated_at before update on public.sales_bookings for each row execute function public.set_sales_updated_at();
create trigger sales_payments_updated_at before update on public.sales_payments for each row execute function public.set_sales_updated_at();
insert into public.sales_catalogue(item_kind,item_key,offer_tier,name,description,includes,note,billing,list_price,currency,gst_rate,booking_enabled,booking_mode,booking_amount,active,sort_order)
values
('service','whatsapp-automation','Starter','WhatsApp Automation System','','["Business flow mapping","Click-to-chat and enquiry capture","Lead routing and handover","Testing and staff walkthrough"]'::jsonb,'Meta/BSP, template and per-message charges are separate.','One-time',25000,'INR',18,false,'full',NULL,true,1),
('service','whatsapp-automation','AI assistant','WhatsApp Automation System','','["Conversation design","FAQ knowledge setup","WhatsApp API integration","Human handoff and QA"]'::jsonb,'Meta/BSP, model usage, hosting and messaging charges are separate.','One-time',75000,'INR',18,false,'full',NULL,true,2),
('service','whatsapp-automation','CRM-connected','WhatsApp Automation System','','["Discovery and architecture","AI workflow build","CRM/API integration","Approval controls, QA and handover"]'::jsonb,'No unsolicited outbound messaging; approved templates and consent rules apply.','One-time',150000,'INR',18,false,'full',NULL,true,3),
('service','website-development','Landing page','Website Development','','["UX and visual design","Responsive page build","Enquiry forms and integrations","SEO basics, performance and QA"]'::jsonb,'Domain, hosting, premium plugins, copywriting and photography are extra unless written into scope.','One-time',25000,'INR',18,false,'full',NULL,true,4),
('service','website-development','Business website','Website Development','','["UX/UI and design system","Up to 8 responsive pages","CMS and enquiry forms","On-page SEO, analytics and QA"]'::jsonb,'Page count, content migration, languages and integrations affect final quote.','One-time',55000,'INR',18,false,'full',NULL,true,5),
('service','website-development','E-commerce','Website Development','','["Storefront UX/UI","Product catalogue and cart","Checkout and payment integration","Order workflows, QA and handover"]'::jsonb,'Gateway, shipping, platform and SKU/content-entry fees are separate.','One-time',125000,'INR',18,false,'full',NULL,true,6),
('service','branding-logo-design','Logo starter','Branding & Logo Design','','["Discovery and brief","Two concept directions","Refinement and final logo","Export files and handover"]'::jsonb,'Trademark search/filing, naming and extensive illustration are excluded.','One-time',15000,'INR',18,false,'full',NULL,true,7),
('service','branding-logo-design','Brand identity','Branding & Logo Design','','["Brand discovery","Logo suite and visual system","Colour, type and voice guide","Social and stationery assets"]'::jsonb,'Print production and paid stock assets are extra.','One-time',35000,'INR',18,false,'full',NULL,true,8),
('service','branding-logo-design','Complete brand system','Branding & Logo Design','','["Brand strategy","Full identity system","Detailed brand guidelines","Collateral templates and handover"]'::jsonb,'Ongoing content and campaign production are separate.','One-time',65000,'INR',18,false,'full',NULL,true,9),
('service','social-media-management','Essential','Social Media Management','','["Monthly strategy and calendar","8–12 static posts","Captions and scheduling","Monthly performance summary"]'::jsonb,'Ad spend, shoots, creator fees and full-time inbox management excluded.','Monthly',18000,'INR',18,false,'full',NULL,true,10),
('service','social-media-management','Growth','Social Media Management','','["Multi-platform content plan","12–16 posts","Up to 4 short edits from supplied footage","Publishing and reporting"]'::jsonb,'Ad spend, shoots and creator fees excluded.','Monthly',40000,'INR',18,false,'full',NULL,true,11),
('service','social-media-management','Premium','Social Media Management','','["Campaign strategy","20+ content assets","Up to 8 short edits from supplied footage","Publishing, community scope and reporting"]'::jsonb,'On-location production and ad spend separately quoted.','Monthly',75000,'INR',18,false,'full',NULL,true,12),
('service','ai-chatbots','Website FAQ assistant','AI Chatbots','','["Conversation design","FAQ and knowledge setup","Website widget integration","Testing and human handoff"]'::jsonb,'Model usage, hosting and ongoing maintenance are recurring extras.','One-time',60000,'INR',18,false,'full',NULL,true,13),
('service','ai-chatbots','RAG knowledge assistant','AI Chatbots','','["Source data review","Document preparation","Retrieval and answer pipeline","Citations, evaluation and admin handover"]'::jsonb,'Large-scale data cleaning, hosting and model usage are extra.','One-time',150000,'INR',18,false,'full',NULL,true,14),
('service','ai-chatbots','Integrated action assistant','AI Chatbots','','["Solution architecture","Agent and workflow engineering","Approved API integrations","Audit controls, evaluation and QA"]'::jsonb,'Actions with external impact require scoped approvals; third-party costs extra.','One-time',350000,'INR',18,false,'full',NULL,true,15),
('service','marketing-automation','Single funnel','Marketing Automation','','["Customer journey mapping","One lead funnel","Up to 3 automation steps","Integration, QA and handover"]'::jsonb,'Email/SMS/WhatsApp provider subscriptions and message credits excluded.','One-time',45000,'INR',18,false,'full',NULL,true,16),
('service','marketing-automation','CRM and nurture','Marketing Automation','','["CRM pipeline setup","Lead scoring rules","Up to 2 nurture journeys","Integrations, reporting and training"]'::jsonb,'No outbound communication without appropriate consent and approval.','One-time',90000,'INR',18,false,'full',NULL,true,17),
('service','marketing-automation','Lifecycle automation','Marketing Automation','','["Lifecycle architecture","Segmentation and event triggers","Multi-journey automation","Integrations, QA and reporting"]'::jsonb,'Third-party licences and message charges are separate.','One-time',180000,'INR',18,false,'full',NULL,true,18),
('service','local-seo','Local foundation','Local SEO','','["Local search audit","Google Business Profile optimisation","Local keyword and on-page fixes","Citation and review plan"]'::jsonb,'No ranking or lead guarantees; multi-location work separately quoted.','Monthly',15000,'INR',18,false,'full',NULL,true,19),
('service','local-seo','Local growth','Local SEO','','["Technical and local SEO","Location-focused content updates","Local landing page improvements","Citation and monthly reporting"]'::jsonb,'Content volume and outreach limits defined in proposal.','Monthly',30000,'INR',18,false,'full',NULL,true,20),
('service','local-seo','Multi-location','Local SEO','','["Multi-location strategy","Technical and on-page SEO","Location page programme","Reputation and performance reporting"]'::jsonb,'Competition, location count and content production determine scope.','Monthly',60000,'INR',18,false,'full',NULL,true,21),
('service','digital-marketing','Single-channel management','Digital Marketing','','["Campaign strategy","One paid channel setup","Creative coordination","Optimisation and reporting"]'::jsonb,'Advertising budget is paid by client directly and is not included.','Monthly',25000,'INR',18,false,'full',NULL,true,22),
('service','digital-marketing','Growth campaigns','Digital Marketing','','["Two-channel campaign plan","Campaign and conversion tracking","Creative testing","Optimisation and reporting"]'::jsonb,'Ad spend, creator fees and landing page development excluded.','Monthly',50000,'INR',18,false,'full',NULL,true,23),
('service','digital-marketing','Performance programme','Digital Marketing','','["Multi-campaign strategy","Campaign operations","Creative and funnel testing","Optimisation and analytics"]'::jsonb,'No guaranteed ROAS, sales or lead volume; media budget excluded.','Monthly',90000,'INR',18,false,'full',NULL,true,24),
('service','custom-saas-development','MVP build','Custom SaaS Development','','["Discovery and architecture","UX/UI and core workflows","Backend, authentication and admin","Integrations, QA and deployment"]'::jsonb,'Final scope depends on roles, security, integrations and data migration.','One-time',300000,'INR',18,false,'full',NULL,true,25),
('service','custom-saas-development','Growth platform','Custom SaaS Development','','["Product architecture","Multi-role UX and workflows","Core engineering and dashboards","Integrations, QA and security review"]'::jsonb,'Cloud, licences, support and compliance audits excluded unless contracted.','One-time',600000,'INR',18,false,'full',NULL,true,26),
('service','custom-saas-development','Enterprise platform','Custom SaaS Development','','["Enterprise architecture","Role-based platform engineering","Integrations and auditability","Security testing and deployment"]'::jsonb,'Complex scale, compliance, legacy integration and data migration require discovery.','One-time',1200000,'INR',18,false,'full',NULL,true,27),
('service','ai-integration','Single AI capability','AI Integration','','["Use-case discovery","Data preparation","Model and workflow integration","Evaluation and handover"]'::jsonb,'API usage, hosting and model charges are separate.','One-time',75000,'INR',18,false,'full',NULL,true,28),
('service','ai-integration','Business AI workflow','AI Integration','','["AI workflow design","Knowledge grounding","One system integration","Evaluation and monitoring setup"]'::jsonb,'Data cleanup, model usage and cloud costs are extra.','One-time',150000,'INR',18,false,'full',NULL,true,29),
('service','ai-integration','Advanced AI system','AI Integration','','["AI architecture","Data pipeline","Multiple model capabilities","Integrations, evaluation and monitoring"]'::jsonb,'Production agent actions need approvals and audit controls.','One-time',350000,'INR',18,false,'full',NULL,true,30),
('service','business-automation','Single workflow','Business Automation','','["Process mapping","One automated workflow","Up to 2 integrations","Testing and SOP handover"]'::jsonb,'Third-party software and API fees excluded.','One-time',50000,'INR',18,false,'full',NULL,true,31),
('service','business-automation','Multi-workflow','Business Automation','','["Process discovery","Up to 4 connected workflows","Integration and exception handling","QA and documentation"]'::jsonb,'Workflow and integration limits are fixed in the statement of work.','One-time',125000,'INR',18,false,'full',NULL,true,32),
('service','business-automation','Operations suite','Business Automation','','["Operations architecture","Department-level workflows","Multi-system integration","Controls, QA and training"]'::jsonb,'Legacy access, licences and data remediation are additional.','One-time',300000,'INR',18,false,'full',NULL,true,33),
('service','custom-dashboards','Operational dashboard','Custom Dashboards','','["KPI discovery","Up to 2 data sources","Dashboard and filters","QA, export and handover"]'::jsonb,'Data warehouse, licences and source-system fees excluded.','One-time',60000,'INR',18,false,'full',NULL,true,34),
('service','custom-dashboards','BI suite','Custom Dashboards','','["KPI and role discovery","Up to 4 data sources","Multiple dashboards","Permissions, QA and training"]'::jsonb,'Data cleansing and warehouse engineering separately scoped.','One-time',125000,'INR',18,false,'full',NULL,true,35),
('service','custom-dashboards','Enterprise analytics','Custom Dashboards','','["Analytics architecture","Data engineering","Enterprise dashboard suite","Security, QA and handover"]'::jsonb,'Complex data pipelines and licences are extra.','One-time',300000,'INR',18,false,'full',NULL,true,36),
('service','pitch-deck-development','Pitch deck','Pitch Deck Development','','["Story structure","Up to 12 designed slides","One revision round","Editable and PDF handover"]'::jsonb,'No invented traction, financials, partnerships or investor commitments.','One-time',25000,'INR',18,false,'full',NULL,true,37),
('service','pitch-deck-development','Investor deck','Pitch Deck Development','','["Narrative and research","Up to 18 designed slides","Two revision rounds","Pitch flow and handover"]'::jsonb,'Financial modelling and due diligence are separate.','One-time',45000,'INR',18,false,'full',NULL,true,38),
('service','pitch-deck-development','Deck plus model review','Pitch Deck Development','','["Narrative and research","Up to 20 designed slides","Assumption review","Q&A preparation"]'::jsonb,'Client must verify all financial and market data; no funding guarantee.','One-time',75000,'INR',18,false,'full',NULL,true,39),
('service','startup-collateral','Founder starter kit','Startup Collateral','','["One-page company profile","Executive summary layout","Digital business card","Social profile assets"]'::jsonb,'Printing and legal/trademark filings excluded.','One-time',15000,'INR',18,false,'full',NULL,true,40),
('service','startup-collateral','Launch kit','Startup Collateral','','["Company one-pager","Executive summary","Business stationery","Social and launch assets"]'::jsonb,'Print production and premium photography excluded.','One-time',30000,'INR',18,false,'full',NULL,true,41),
('service','startup-collateral','Venture identity pack','Startup Collateral','','["Collateral strategy","Pitch one-pager and templates","Digital asset suite","Brand consistency review"]'::jsonb,'Full brand identity is a separate service.','One-time',55000,'INR',18,false,'full',NULL,true,42),
('service','mvp-development','Clickable prototype','MVP Development','','["Product discovery","User flows and wireframes","Clickable UI prototype","Validation notes and handover"]'::jsonb,'Prototype is not a production application; backend excluded.','One-time',75000,'INR',18,false,'full',NULL,true,43),
('service','mvp-development','Functional MVP','MVP Development','','["Discovery and UX/UI","Core app and backend","Basic admin and integrations","QA and launch support"]'::jsonb,'Feature list and security/data requirements determine final quote.','One-time',250000,'INR',18,false,'full',NULL,true,44),
('service','mvp-development','Integrated MVP','MVP Development','','["Product architecture","Multi-workflow application","Role access and integrations","Analytics, QA and hardening"]'::jsonb,'Cloud, licences and post-launch support excluded.','One-time',500000,'INR',18,false,'full',NULL,true,45),
('service','startup-guidance','Strategy session','Startup Guidance','','["Preparation and review","60–90 minute session","Written action summary","Next-step priorities"]'::jsonb,'Not legal, tax, investment or funding advice.','Per session',5000,'INR',18,false,'full',NULL,true,46),
('service','startup-guidance','Validation sprint','Startup Guidance','','["Problem and customer framing","Validation experiment plan","Positioning and strategy","Roadmap review"]'::jsonb,'Primary research execution and paid surveys excluded.','One-time',25000,'INR',18,false,'full',NULL,true,47),
('service','startup-guidance','Founder advisory','Startup Guidance','','["Up to 4 advisory sessions","Async review within agreed scope","Monthly priorities","Action tracking"]'::jsonb,'No guaranteed fundraising or commercial outcome.','Monthly',50000,'INR',18,false,'full',NULL,true,48),
('service','institution-website-development','Institution website','Institution Website Development','','["Discovery and UX/UI","Responsive institutional website","Admission/contact workflows","CMS, QA and training"]'::jsonb,'Content migration and ERP/payment integrations extra.','One-time',150000,'INR',18,false,'full',NULL,true,49),
('service','institution-website-development','Student/faculty portal','Institution Website Development','','["Portal architecture","Role-based dashboards","Admissions and records workflows","Integrations, QA and training"]'::jsonb,'ERP, biometric and payment integrations separately scoped.','One-time',300000,'INR',18,false,'full',NULL,true,50),
('service','institution-website-development','Integrated institution platform','Institution Website Development','','["Platform architecture","Website and multi-role portal","Institution workflows and integrations","Migration, QA and rollout"]'::jsonb,'Large deployments require discovery and data migration estimate.','One-time',600000,'INR',18,false,'full',NULL,true,51),
('service','education-digitalization','LMS setup','Education Digitalization','','["Needs assessment","LMS configuration","Basic course migration","Admin training and QA"]'::jsonb,'LMS subscriptions, hosting and content licences extra.','One-time',75000,'INR',18,false,'full',NULL,true,52),
('service','education-digitalization','Digital learning suite','Education Digitalization','','["LMS and learner setup","Assessment workflows","Migration and integrations","Faculty training and reporting"]'::jsonb,'Custom development and large-scale content creation extra.','One-time',150000,'INR',18,false,'full',NULL,true,53),
('service','education-digitalization','Institution transformation','Education Digitalization','','["Digital learning discovery","Multi-module platform setup","Workflow and integration","Migration, training and QA"]'::jsonb,'Multi-campus deployment and third-party licences separately scoped.','One-time',350000,'INR',18,false,'full',NULL,true,54),
('product','atsfy-core-career-intelligence','Candidate report','ATSFY Core Career Intelligence','Candidate ATS/resume intelligence report.','[]'::jsonb,'','Per report',999,'INR',18,false,'full',NULL,true,55),
('product','atsfy-core-career-intelligence','Professional report','ATSFY Core Career Intelligence','Enhanced candidate report.','[]'::jsonb,'','Per report',1499,'INR',18,false,'full',NULL,true,56),
('product','atsfy-core-career-intelligence','Premium report','ATSFY Core Career Intelligence','Premium candidate report.','[]'::jsonb,'','Per report',2599,'INR',18,false,'full',NULL,true,57),
('product','atsfy-core-career-intelligence','Recruiter Starter','ATSFY Core Career Intelligence','Recruiter subscription; limits confirmed in proposal.','[]'::jsonb,'','Monthly',4499,'INR',18,false,'full',NULL,true,58),
('product','atsfy-core-career-intelligence','Recruiter Growth','ATSFY Core Career Intelligence','Recruiter subscription; limits confirmed in proposal.','[]'::jsonb,'','Monthly',6999,'INR',18,false,'full',NULL,true,59),
('product','atsfy-core-career-intelligence','Recruiter Pro','ATSFY Core Career Intelligence','Recruiter subscription; limits confirmed in proposal.','[]'::jsonb,'','Monthly',11999,'INR',18,false,'full',NULL,true,60),
('product','gymos','Starter','GYMOS','Core gym member and membership workflows.','[]'::jsonb,'','Monthly',2999,'INR',18,false,'full',NULL,true,61),
('product','gymos','Growth','GYMOS','Expanded attendance, billing and reporting workflows.','[]'::jsonb,'','Monthly',5999,'INR',18,false,'full',NULL,true,62),
('product','gymos','Pro','GYMOS','Advanced gym operations; exact limits confirmed in quote.','[]'::jsonb,'','Monthly',9999,'INR',18,false,'full',NULL,true,63),
('product','savoros','Starter','SavorOS','Digital menu and QR menu workflows.','[]'::jsonb,'','Monthly',2999,'INR',18,false,'full',NULL,true,64),
('product','savoros','Growth','SavorOS','Reservations and kitchen/floor workflows.','[]'::jsonb,'','Monthly',5999,'INR',18,false,'full',NULL,true,65),
('product','savoros','Pro','SavorOS','Advanced restaurant operations; scope confirmed in quote.','[]'::jsonb,'','Monthly',9999,'INR',18,false,'full',NULL,true,66),
('product','atsfy-hotel-management-pms','Starter','ATSFY Hotel Management PMS','Core property reservation and room workflows.','[]'::jsonb,'','Monthly',4999,'INR',18,false,'full',NULL,true,67),
('product','atsfy-hotel-management-pms','Growth','ATSFY Hotel Management PMS','Expanded guest, billing and reporting workflows.','[]'::jsonb,'','Monthly',9999,'INR',18,false,'full',NULL,true,68),
('product','atsfy-hotel-management-pms','Pro','ATSFY Hotel Management PMS','Advanced property workflows; integrations scoped separately.','[]'::jsonb,'','Monthly',19999,'INR',18,false,'full',NULL,true,69),
('product','orderhub','Starter','ORDERHUB','Digital catalogue and enquiry/order capture.','[]'::jsonb,'','Monthly',1999,'INR',18,false,'full',NULL,true,70),
('product','orderhub','Growth','ORDERHUB','Order management and customer updates.','[]'::jsonb,'','Monthly',3999,'INR',18,false,'full',NULL,true,71),
('product','orderhub','Pro','ORDERHUB','Advanced retail operations and reporting.','[]'::jsonb,'','Monthly',6999,'INR',18,false,'full',NULL,true,72),
('product','clinicos','Starter','ClinicoOS','Single-clinic appointment and patient workflow.','[]'::jsonb,'','Monthly',3999,'INR',18,false,'full',NULL,true,73),
('product','clinicos','Growth','ClinicoOS','Expanded records and prescription workflows.','[]'::jsonb,'','Monthly',7999,'INR',18,false,'full',NULL,true,74),
('product','clinicos','Pro','ClinicoOS','Advanced clinic operations; integration scope confirmed.','[]'::jsonb,'','Monthly',14999,'INR',18,false,'full',NULL,true,75),
('product','student-erp','Starter','ATSFY Student ERP','Small institution student, attendance and fee workflows.','[]'::jsonb,'','Monthly',4999,'INR',18,false,'full',NULL,true,76),
('product','student-erp','Growth','ATSFY Student ERP','Expanded academic and examination workflows.','[]'::jsonb,'','Monthly',9999,'INR',18,false,'full',NULL,true,77),
('product','student-erp','Pro','ATSFY Student ERP','Advanced institution workflows; student limits confirmed.','[]'::jsonb,'','Monthly',19999,'INR',18,false,'full',NULL,true,78),
('product','lexora-legal-tech','Discovery','Lexora Legal-Tech','Paid discovery and requirements definition only; not legal advice.','[]'::jsonb,'','One-time',15000,'INR',18,false,'full',NULL,true,79),
('product','lexora-legal-tech','Prototype','Lexora Legal-Tech','Prototype only after readiness and professional review.','[]'::jsonb,'','One-time',75000,'INR',18,false,'full',NULL,true,80),
('product','lexora-legal-tech','Custom deployment','Lexora Legal-Tech','Indicative starting point; availability and compliance review required.','[]'::jsonb,'','From',250000,'INR',18,false,'full',NULL,true,81),
('product','atsfy-learn','Short course','ATSFY Learn','Course availability and curriculum confirmed before payment.','[]'::jsonb,'','Per learner',499,'INR',18,false,'full',NULL,true,82),
('product','atsfy-learn','Applied course','ATSFY Learn','Applied course; cohort dates and support confirmed.','[]'::jsonb,'','Per learner',1499,'INR',18,false,'full',NULL,true,83),
('product','atsfy-learn','Cohort programme','ATSFY Learn','Structured cohort programme; schedule confirmed.','[]'::jsonb,'','Per learner',4999,'INR',18,false,'full',NULL,true,84),
('product','easyreport','Starter','EasyReport','Basic reporting and exports; usage limits confirmed.','[]'::jsonb,'','Monthly',4999,'INR',18,false,'full',NULL,true,85),
('product','easyreport','Growth','EasyReport','More reports and data sources; limits confirmed.','[]'::jsonb,'','Monthly',9999,'INR',18,false,'full',NULL,true,86),
('product','easyreport','Business','EasyReport','Expanded reporting, API and permissions.','[]'::jsonb,'','Monthly',19999,'INR',18,false,'full',NULL,true,87),
('product','atsfy-incubate','Founder session','ATSFY Incubate','One scoped founder advisory session.','[]'::jsonb,'','Per session',5000,'INR',18,false,'full',NULL,true,88),
('product','atsfy-incubate','Validation sprint','ATSFY Incubate','Defined validation sprint and roadmap.','[]'::jsonb,'','One-time',25000,'INR',18,false,'full',NULL,true,89),
('product','atsfy-incubate','Readiness programme','ATSFY Incubate','Structured startup readiness support; no funding guarantee.','[]'::jsonb,'','One-time',60000,'INR',18,false,'full',NULL,true,90),
('product','green-to-gold','Feasibility study','Green-to-Gold','Requires feedstock, BOM, process and testing assessment.','[]'::jsonb,'','Custom quote',NULL,'INR',18,false,'full',NULL,true,91),
('product','green-to-gold','Prototype / pilot','Green-to-Gold','Requires material, tooling, testing, compliance and logistics costing.','[]'::jsonb,'','Custom quote',NULL,'INR',18,false,'full',NULL,true,92),
('product','green-to-gold','Commercial production','Green-to-Gold','Quote only after production feasibility and unit economics validation.','[]'::jsonb,'','Custom quote',NULL,'INR',18,false,'full',NULL,true,93),
('product','rubberos','Starter','RubberOS','Core rubber-sector workflow workspace.','[]'::jsonb,'','Monthly',7999,'INR',18,false,'full',NULL,true,94),
('product','rubberos','Growth','RubberOS','Expanded operational workflows and reporting.','[]'::jsonb,'','Monthly',14999,'INR',18,false,'full',NULL,true,95),
('product','rubberos','Enterprise','RubberOS','Multi-team workflows; integrations scoped separately.','[]'::jsonb,'','Monthly',29999,'INR',18,false,'full',NULL,true,96),
('product','construction-platform','Starter','ATSFY Construction','Core project and operations workflows.','[]'::jsonb,'','Monthly',9999,'INR',18,false,'full',NULL,true,97),
('product','construction-platform','Growth','ATSFY Construction','Expanded project and team workflows.','[]'::jsonb,'','Monthly',19999,'INR',18,false,'full',NULL,true,98),
('product','construction-platform','Enterprise','ATSFY Construction','Advanced multi-project workflows; integrations scoped separately.','[]'::jsonb,'','Monthly',39999,'INR',18,false,'full',NULL,true,99)
on conflict(item_kind,item_key,offer_tier) do nothing;
