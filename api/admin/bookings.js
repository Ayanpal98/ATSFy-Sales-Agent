const crypto=require("crypto");
function send(res,status,body){return res.status(status).setHeader("Cache-Control","no-store").json(body)}
function bodyOf(req){return typeof req.body==="string"?JSON.parse(req.body):req.body||{}}
function clean(v,n=180){return typeof v==="string"?v.trim().slice(0,n):""}
const base=()=>String(process.env.SUPABASE_URL||"").replace(/\/$/,"");
async function auth(req){
 const url=base(),key=process.env.SUPABASE_ANON_KEY,h=String(req.headers.authorization||""),token=h.startsWith("Bearer ")?h.slice(7):"";
 if(!url||!key||!token)return null;
 const r=await fetch(url+"/auth/v1/user",{headers:{apikey:key,Authorization:"Bearer "+token},signal:AbortSignal.timeout(8000)});
 if(!r.ok)return null;const user=await r.json().catch(()=>null);
 return ["admin","founder"].includes(user?.app_metadata?.role)?{url,key,token,user}:null;
}
async function rest(url,key,path,options={}){
 const r=await fetch(url+"/rest/v1/"+path,{...options,headers:{apikey:key,Authorization:"Bearer "+key,"Content-Type":"application/json",...(options.headers||{})},signal:AbortSignal.timeout(10000)});
 const raw=await r.text();let d=null;try{d=raw?JSON.parse(raw):null}catch{}
 if(!r.ok){const e=new Error("Database request failed");e.status=r.status;throw e}return d;
}
module.exports=async function(req,res){
 if(!["GET","POST"].includes(req.method)){res.setHeader("Allow","GET, POST");return send(res,405,{error:"Method not allowed."})}
 try{
  const s=await auth(req);if(!s)return send(res,401,{error:"Administrator authentication required."});
  const service=process.env.SUPABASE_SERVICE_ROLE_KEY;if(!service)return send(res,503,{error:"Booking service is not configured."});
  if(req.method==="GET"){
   const [bookings,payments]=await Promise.all([
    rest(s.url,s.key,"sales_bookings?select=*&order=created_at.desc&limit=300"),
    rest(s.url,s.key,"sales_payments?select=*&order=created_at.desc&limit=500")
   ]);
   return send(res,200,{bookings,payments});
  }
  const b=bodyOf(req),leadId=clean(b.lead_id,36),catalogueId=clean(b.catalogue_id,36);
  if(!/^[0-9a-f-]{36}$/i.test(leadId)||!/^[0-9a-f-]{36}$/i.test(catalogueId))return send(res,400,{error:"Select a CRM lead and a catalogue offer."});
  const [leads,offers]=await Promise.all([
   rest(s.url,s.key,"leads?id=eq."+encodeURIComponent(leadId)+"&select=id,name,email,phone"),
   rest(s.url,s.key,"sales_catalogue?id=eq."+encodeURIComponent(catalogueId)+"&active=eq.true&select=*")
  ]);
  if(!Array.isArray(leads)||!leads.length)return send(res,404,{error:"Lead not found."});
  if(!Array.isArray(offers)||!offers.length)return send(res,404,{error:"Active catalogue offer not found."});
  const lead=leads[0],offer=offers[0];
  if(!offer.booking_enabled||offer.list_price==null)return send(res,409,{error:"This offer is not enabled for direct booking. Enable booking in the admin catalogue first."});
  const baseAmount=Number(offer.list_price),gstRate=Number(offer.gst_rate||0),gross=Math.round(baseAmount*(1+gstRate/100)*100)/100;
  const advance=offer.booking_mode==="fixed"?Number(offer.booking_amount):offer.booking_mode==="percentage"?Math.round(gross*Number(offer.booking_amount)/100*100)/100:gross;
  if(!(gross>0&&advance>0&&advance<=gross))return send(res,409,{error:"Booking amount configuration is invalid. Review this offer in the catalogue."});
  const token=crypto.randomBytes(24).toString("hex"),code="ATS-"+new Date().toISOString().slice(2,10).replace(/-/g,"")+"-"+crypto.randomBytes(3).toString("hex").toUpperCase();
  const snapshot={id:offer.id,item_kind:offer.item_kind,item_key:offer.item_key,offer_tier:offer.offer_tier,name:offer.name,description:offer.description,includes:offer.includes,note:offer.note,billing:offer.billing,list_price:baseAmount,gst_rate:gstRate,currency:"INR"};
  const payload={booking_code:code,share_token:token,lead_id:lead.id,catalogue_id:offer.id,salesperson_id:s.user.id,offer_snapshot:snapshot,customer_name:lead.name,customer_email:lead.email,customer_phone:lead.phone,total_amount:gross,booking_amount:advance,gst_rate:gstRate,currency:"INR",status:"link_created"};
  const created=await rest(s.url,service,"sales_bookings",{method:"POST",headers:{Prefer:"return=representation"},body:JSON.stringify(payload)});
  const booking=Array.isArray(created)?created[0]:created;if(!booking?.id)return send(res,502,{error:"Booking link could not be saved."});
  await rest(s.url,service,"lead_activities",{method:"POST",headers:{Prefer:"return=minimal"},body:JSON.stringify({lead_id:lead.id,activity_type:"system",content:"A booking link was generated for "+offer.name+" — "+offer.offer_tier+". Booking reference "+code+". No payment has been received yet.",actor_id:s.user.id})});
  const origin=String(req.headers.origin||"https://atsfysalesagent.vercel.app");
  const safeOrigin=/^https:\/\/(atsfysalesagent\.vercel\.app|atsfysalesagent-[a-z0-9-]+-ayanpal98s-projects\.vercel\.app)$/.test(origin)?origin:"https://atsfysalesagent.vercel.app";
  const link=safeOrigin+"/book.html?token="+token;
  return send(res,201,{booking,link,message:"Secure booking link created. Share it with the customer."});
 }catch(e){console.error("Admin bookings API:",e.status||e.name||"Error");return send(res,e.status===400?400:500,{error:"Booking link could not be created. Refresh the CRM and try again."})}
};