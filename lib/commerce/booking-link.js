const crypto=require("crypto");
const {allow}=require("../../api/_rate-limit");
function send(res,status,body){return res.status(status).setHeader("Cache-Control","no-store").json(body)}
const base=()=>String(process.env.SUPABASE_URL||"").replace(/\/$/,"");
async function db(path,options={}){
 const url=base(),key=process.env.SUPABASE_SERVICE_ROLE_KEY;if(!url||!key)throw new Error("Booking service unavailable");
 const r=await fetch(url+"/rest/v1/"+path,{...options,headers:{apikey:key,Authorization:"Bearer "+key,"Content-Type":"application/json",...(options.headers||{})},signal:AbortSignal.timeout(10000)});
 const raw=await r.text();let d=null;try{d=raw?JSON.parse(raw):null}catch{}if(!r.ok)throw new Error("Database request failed");return d;
}
module.exports=async function(req,res){
 if(req.method!=="POST"){res.setHeader("Allow","POST");return send(res,405,{error:"Method not allowed."})}
 try{
  const requestOrigin=req.headers.origin;let allowedOrigin=false;try{const host=new URL(requestOrigin).hostname;allowedOrigin=new URL(requestOrigin).protocol==="https:"&&(host==="atsfysalesagent.vercel.app"||/^atsfysalesagent-[a-z0-9-]+-ayanpal98s-projects\.vercel\.app$/.test(host))}catch{}
  if(!allowedOrigin)return send(res,403,{error:"Request origin not allowed."});
  if(!(await allow(req,"booking_link",8,3600)))return send(res,429,{error:"Please wait before creating another booking link."});
  const body=typeof req.body==="string"?JSON.parse(req.body):req.body||{},token=String(body.lead_token||""),catalogueId=String(body.catalogue_id||"");
  const parts=token.split(".");if(parts.length!==2||!/^[A-Za-z0-9_-]+$/.test(parts[0])||!/^[A-Za-z0-9_-]+$/.test(parts[1]))return send(res,401,{error:"Submit the enquiry form before booking."});
  const key=process.env.SUPABASE_SERVICE_ROLE_KEY;if(!key)return send(res,503,{error:"Booking service is unavailable."});
  const expected=crypto.createHmac("sha256",key).update(parts[0]).digest("base64url");
  const a=Buffer.from(expected),b=Buffer.from(parts[1]);if(a.length!==b.length||!crypto.timingSafeEqual(a,b))return send(res,401,{error:"Your enquiry session could not be verified. Please submit the enquiry form again."});
  const payload=JSON.parse(Buffer.from(parts[0],"base64url").toString("utf8"));
  if(!payload?.lead_id||!Number.isFinite(payload.exp)||payload.exp<Date.now()||!/^[0-9a-f-]{36}$/i.test(payload.lead_id))return send(res,401,{error:"Your enquiry session has expired. Please submit the enquiry form again."});
  const [leads,offers]=await Promise.all([
   db("leads?id=eq."+encodeURIComponent(payload.lead_id)+"&select=id,name,email,phone,consent_to_contact&limit=1"),
   db("sales_catalogue?id=eq."+encodeURIComponent(catalogueId)+"&active=eq.true&select=*")
  ]);
  const lead=Array.isArray(leads)?leads[0]:null,offer=Array.isArray(offers)?offers[0]:null;
  if(!lead||!lead.consent_to_contact)return send(res,403,{error:"A consented ATSFY enquiry is required before booking."});
  if(!offer||!offer.booking_enabled||offer.list_price==null)return send(res,409,{error:"This offer is not currently available for online booking."});
  const baseAmount=Number(offer.list_price),gstRate=Number(offer.gst_rate||0),gross=Math.round(baseAmount*(1+gstRate/100)*100)/100;
  const advance=offer.booking_mode==="fixed"?Number(offer.booking_amount):offer.booking_mode==="percentage"?Math.round(gross*Number(offer.booking_amount)/100*100)/100:gross;
  if(!(gross>0&&advance>0&&advance<=gross))return send(res,409,{error:"The booking amount is not configured correctly. Please contact ATSFY."});
  const shareToken=crypto.randomBytes(24).toString("hex"),bookingCode="ATS-"+new Date().toISOString().slice(2,10).replace(/-/g,"")+"-"+crypto.randomBytes(3).toString("hex").toUpperCase();
  const snapshot={id:offer.id,item_kind:offer.item_kind,item_key:offer.item_key,offer_tier:offer.offer_tier,name:offer.name,description:offer.description,includes:offer.includes,note:offer.note,billing:offer.billing,list_price:baseAmount,gst_rate:gstRate,currency:"INR"};
  const rows=await db("sales_bookings",{method:"POST",headers:{Prefer:"return=representation"},body:JSON.stringify({booking_code:bookingCode,share_token:shareToken,lead_id:lead.id,catalogue_id:offer.id,offer_snapshot:snapshot,customer_name:lead.name,customer_email:lead.email,customer_phone:lead.phone,total_amount:gross,booking_amount:advance,gst_rate:gstRate,currency:"INR",status:"link_created"})});
  const booking=Array.isArray(rows)?rows[0]:rows;if(!booking?.id)return send(res,502,{error:"Booking link could not be created."});
  await db("lead_activities",{method:"POST",headers:{Prefer:"return=minimal"},body:JSON.stringify({lead_id:lead.id,activity_type:"system",content:"A customer booking link was generated from the ATSFY Sales Agent for "+offer.name+" — "+offer.offer_tier+". Reference "+bookingCode+". No payment has been received yet."})});
  const origin=String(req.headers.origin||"https://atsfysalesagent.vercel.app"),safe=/^https:\/\/(atsfysalesagent\.vercel\.app|atsfysalesagent-[a-z0-9-]+-ayanpal98s-projects\.vercel\.app)$/.test(origin)?origin:"https://atsfysalesagent.vercel.app";
  return send(res,201,{ok:true,booking_code:bookingCode,link:safe+"/book.html?token="+shareToken});
 }catch(e){console.error("Public booking link error:",e.name||"Error");return send(res,500,{error:"We couldn't create the booking link. Please contact ATSFY for assistance."})}
};