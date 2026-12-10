const crypto=require("crypto");
module.exports.config={api:{bodyParser:false}};
function send(res,status,body){return res.status(status).setHeader("Cache-Control","no-store").json(body)}
async function rawBody(req){if(req.rawBody)return Buffer.from(req.rawBody);const chunks=[];for await(const chunk of req)chunks.push(Buffer.isBuffer(chunk)?chunk:Buffer.from(chunk));return Buffer.concat(chunks)}
async function db(path,options={}){
 const url=String(process.env.SUPABASE_URL||"").replace(/\/$/,""),key=process.env.SUPABASE_SERVICE_ROLE_KEY;
 const r=await fetch(url+"/rest/v1/"+path,{...options,headers:{apikey:key,Authorization:"Bearer "+key,"Content-Type":"application/json",...(options.headers||{})},signal:AbortSignal.timeout(10000)});
 const raw=await r.text();let d=null;try{d=raw?JSON.parse(raw):null}catch{}if(!r.ok)throw new Error("Database operation failed");return d;
}
module.exports=async function(req,res){
 if(req.method!=="POST"){res.setHeader("Allow","POST");return send(res,405,{error:"Method not allowed."})}
 try{
  const secret=process.env.RAZORPAY_WEBHOOK_SECRET;if(!secret)return send(res,503,{error:"Webhook is not configured."});
  const raw=await rawBody(req),signature=String(req.headers["x-razorpay-signature"]||""),eventId=String(req.headers["x-razorpay-event-id"]||"");
  const expected=crypto.createHmac("sha256",secret).update(raw).digest("hex");
  const a=Buffer.from(expected,"hex"),b=Buffer.from(signature,"hex");
  if(!signature||a.length!==b.length||!crypto.timingSafeEqual(a,b))return send(res,400,{error:"Invalid webhook signature."});
  const payload=JSON.parse(raw.toString("utf8")),type=String(payload.event||"");
  if(!["payment.captured","order.paid"].includes(type))return send(res,200,{ok:true,ignored:true});
  const payment=payload.payload?.payment?.entity,order=payload.payload?.order?.entity;
  if(!payment?.id||!payment?.order_id||payment.status!=="captured"||payment.currency!=="INR")return send(res,200,{ok:true,ignored:true});
  const rows=await db("sales_bookings?razorpay_order_id=eq."+encodeURIComponent(payment.order_id)+"&select=id&limit=1");
  const booking=Array.isArray(rows)?rows[0]:null;if(!booking)return send(res,200,{ok:true,unmatched:true});
  await db("rpc/record_sales_payment",{method:"POST",body:JSON.stringify({p_booking_id:booking.id,p_provider_order_id:payment.order_id,p_provider_payment_id:payment.id,p_amount:Number(payment.amount)/100,p_payment_method:payment.method||null,p_event_id:eventId||null,p_event_type:type})});
  return send(res,200,{ok:true});
 }catch(e){console.error("Razorpay webhook error:",e.name||"Error");return send(res,500,{error:"Webhook processing failed."})}
};