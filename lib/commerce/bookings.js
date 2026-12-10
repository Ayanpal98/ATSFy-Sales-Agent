const crypto=require("crypto");
function send(res,status,body){return res.status(status).setHeader("Cache-Control","no-store").json(body)}
const base=()=>String(process.env.SUPABASE_URL||"").replace(/\/$/,"");
async function db(path,options={}){
 const url=base(),key=process.env.SUPABASE_SERVICE_ROLE_KEY;
 if(!url||!key)throw new Error("Booking service unavailable");
 const r=await fetch(url+"/rest/v1/"+path,{...options,headers:{apikey:key,Authorization:"Bearer "+key,"Content-Type":"application/json",...(options.headers||{})},signal:AbortSignal.timeout(10000)});
 const raw=await r.text();let d=null;try{d=raw?JSON.parse(raw):null}catch{}
 if(!r.ok){const e=new Error("Database request failed");e.status=r.status;throw e}return d;
}
async function getBooking(token){
 if(!/^[a-f0-9]{48}$/i.test(token))return null;
 const rows=await db("sales_bookings?share_token=eq."+encodeURIComponent(token)+"&select=id,booking_code,offer_snapshot,customer_name,customer_email,customer_phone,total_amount,booking_amount,amount_paid,currency,gst_rate,status,payment_mode,razorpay_order_id,expires_at&limit=1");
 return Array.isArray(rows)?rows[0]||null:null;
}
module.exports=async function(req,res){
 try{
  if(req.method==="GET"){
   const token=String(req.query?.token||"");const b=await getBooking(token);
   if(!b)return send(res,404,{error:"This booking link is invalid or no longer available."});
   if(new Date(b.expires_at).getTime()<Date.now()&&b.status!=="paid"){await db("sales_bookings?id=eq."+encodeURIComponent(b.id),{method:"PATCH",headers:{Prefer:"return=minimal"},body:JSON.stringify({status:"expired"})});return send(res,410,{error:"This booking link has expired. Please contact the ATSFY sales team."});}
   return send(res,200,{booking:b});
  }
  if(req.method!=="POST"){res.setHeader("Allow","GET, POST");return send(res,405,{error:"Method not allowed."})}
  const body=typeof req.body==="string"?JSON.parse(req.body):req.body||{},token=String(body.token||""),mode=body.payment_type==="advance"?"advance":"full";
  const b=await getBooking(token);if(!b)return send(res,404,{error:"This booking link is invalid or no longer available."});
  if(["paid","cancelled","refunded","expired"].includes(b.status))return send(res,409,{error:"This booking is not accepting payments."});
  const customerName=typeof body.customer_name==="string"?body.customer_name.trim().slice(0,160):b.customer_name;
  const customerEmail=typeof body.customer_email==="string"?body.customer_email.trim().slice(0,254):b.customer_email;
  const customerPhone=typeof body.customer_phone==="string"?body.customer_phone.trim().slice(0,30):b.customer_phone;
  if(!customerName)return send(res,400,{error:"Please enter your name."});
  await db("sales_bookings?id=eq."+encodeURIComponent(b.id),{method:"PATCH",headers:{Prefer:"return=minimal"},body:JSON.stringify({customer_name:customerName,customer_email:customerEmail,customer_phone:customerPhone})});
  const due=Math.round((Number(b.total_amount)-Number(b.amount_paid))*100)/100;
  const advanceDue=Math.round((Number(b.booking_amount)-Number(b.amount_paid))*100)/100;
  const amount=mode==="advance"?advanceDue:due;
  if(!(amount>0)||amount>due)return send(res,409,{error:"No amount is currently due for this payment option."});
  const keyId=process.env.RAZORPAY_KEY_ID,secret=process.env.RAZORPAY_KEY_SECRET;
  if(!keyId||!secret)return send(res,503,{error:"Online payments are not configured yet. Please contact ATSFY."});
  if(b.status==="pending"&&b.razorpay_order_id){
   const existingResponse=await fetch("https://api.razorpay.com/v1/orders/"+encodeURIComponent(b.razorpay_order_id),{headers:{Authorization:"Basic "+Buffer.from(keyId+":"+secret).toString("base64")},signal:AbortSignal.timeout(12000)});
   const existing=await existingResponse.json().catch(()=>({}));
   if(existingResponse.ok&&existing.status==="created"){
    const bookingRows=await db("sales_bookings?id=eq."+encodeURIComponent(b.id)+"&select=payment_mode&limit=1");
    const currentMode=Array.isArray(bookingRows)?bookingRows[0]?.payment_mode:null;
    if(currentMode&&currentMode!==mode)return send(res,409,{error:"A payment session is already open for the other payment option. Complete it or refresh after it expires."});
    if(Number(existing.amount_due||0)>0)return send(res,200,{key_id:keyId,order_id:existing.id,amount:existing.amount,currency:existing.currency,booking_code:b.booking_code,customer_name:customerName,offer:b.offer_snapshot});
   }
   if(existingResponse.ok&&existing.status==="paid")return send(res,409,{error:"Your payment is being confirmed. Refresh this page in a moment."});
  }
  const receipt=("atsfy"+b.booking_code.replace(/[^a-z0-9]/gi,"")).slice(0,40);
  const response=await fetch("https://api.razorpay.com/v1/orders",{method:"POST",headers:{Authorization:"Basic "+Buffer.from(keyId+":"+secret).toString("base64"),"Content-Type":"application/json"},body:JSON.stringify({amount:Math.round(amount*100),currency:"INR",receipt,notes:{booking_id:b.id,booking_code:b.booking_code,payment_type:mode}}),signal:AbortSignal.timeout(15000)});
  const order=await response.json().catch(()=>({}));
  if(!response.ok||!order.id){console.error("Razorpay order creation failed:",response.status,order?.error?.code||"unknown");return send(res,502,{error:"Payment could not be initiated. Please try again."})}
  await db("sales_bookings?id=eq."+encodeURIComponent(b.id),{method:"PATCH",headers:{Prefer:"return=minimal"},body:JSON.stringify({razorpay_order_id:order.id,payment_mode:mode,status:"pending"})});
  return send(res,200,{key_id:keyId,order_id:order.id,amount:order.amount,currency:order.currency,booking_code:b.booking_code,customer_name:b.customer_name,offer:b.offer_snapshot});
 }catch(e){console.error("Booking checkout error:",e.status||e.name||"Error");return send(res,500,{error:"Checkout could not be started. Please refresh and try again."})}
};