const crypto=require("crypto");
function send(res,status,body){return res.status(status).setHeader("Cache-Control","no-store").json(body)}
const base=()=>String(process.env.SUPABASE_URL||"").replace(/\/$/,"");
async function db(path,options={}){
 const url=base(),key=process.env.SUPABASE_SERVICE_ROLE_KEY;
 const r=await fetch(url+"/rest/v1/"+path,{...options,headers:{apikey:key,Authorization:"Bearer "+key,"Content-Type":"application/json",...(options.headers||{})},signal:AbortSignal.timeout(10000)});
 const raw=await r.text();let d=null;try{d=raw?JSON.parse(raw):null}catch{}if(!r.ok)throw new Error("Database operation failed");return d;
}
module.exports=async function(req,res){
 if(req.method!=="POST"){res.setHeader("Allow","POST");return send(res,405,{error:"Method not allowed."})}
 try{
  const b=typeof req.body==="string"?JSON.parse(req.body):req.body||{};
  const orderId=String(b.razorpay_order_id||""),paymentId=String(b.razorpay_payment_id||""),signature=String(b.razorpay_signature||"");
  if(!/^order_[A-Za-z0-9]+$/.test(orderId)||!/^pay_[A-Za-z0-9]+$/.test(paymentId)||!/^[a-f0-9]{64}$/i.test(signature))return send(res,400,{error:"Payment verification details are incomplete."});
  const secret=process.env.RAZORPAY_KEY_SECRET,keyId=process.env.RAZORPAY_KEY_ID;if(!secret||!keyId)return send(res,503,{error:"Payment verification is not configured."});
  const expected=crypto.createHmac("sha256",secret).update(orderId+"|"+paymentId).digest("hex");
  const a=Buffer.from(expected,"hex"),c=Buffer.from(signature,"hex");if(a.length!==c.length||!crypto.timingSafeEqual(a,c))return send(res,400,{error:"Payment signature could not be verified."});
  const orders=await db("sales_bookings?razorpay_order_id=eq."+encodeURIComponent(orderId)+"&select=id,booking_code,total_amount,amount_paid,status&limit=1");
  const booking=Array.isArray(orders)?orders[0]:null;if(!booking)return send(res,404,{error:"Booking not found for this payment."});
  const auth="Basic "+Buffer.from(keyId+":"+secret).toString("base64");
  const [paymentResponse,orderResponse]=await Promise.all([fetch("https://api.razorpay.com/v1/payments/"+encodeURIComponent(paymentId),{headers:{Authorization:auth},signal:AbortSignal.timeout(12000)}),fetch("https://api.razorpay.com/v1/orders/"+encodeURIComponent(orderId),{headers:{Authorization:auth},signal:AbortSignal.timeout(12000)})]);
  const [payment,order]=await Promise.all([paymentResponse.json().catch(()=>({})),orderResponse.json().catch(()=>({}))]);
  if(!paymentResponse.ok||!orderResponse.ok||payment.order_id!==orderId||payment.currency!=="INR"||order.currency!=="INR"||Number(payment.amount)!==Number(order.amount))return send(res,400,{error:"Payment details do not match this booking."});
  if(payment.status!=="captured"||order.status!=="paid")return send(res,202,{ok:false,status:payment.status||order.status||"processing",message:"Payment is not yet captured. We will update the booking after confirmation."});
  const rpc=await db("rpc/record_sales_payment",{method:"POST",body:JSON.stringify({p_booking_id:booking.id,p_provider_order_id:orderId,p_provider_payment_id:paymentId,p_amount:Number(payment.amount)/100,p_payment_method:payment.method||null,p_event_id:null,p_event_type:"checkout.verified"})});
  const refreshed=await db("sales_bookings?id=eq."+encodeURIComponent(booking.id)+"&select=booking_code,total_amount,amount_paid,status&limit=1");
  return send(res,200,{ok:true,booking:Array.isArray(refreshed)?refreshed[0]:null,duplicate:rpc?.duplicate===true});
 }catch(e){console.error("Razorpay verification error:",e.name||"Error");return send(res,500,{error:"Payment was received but confirmation is still processing. Please contact ATSFY with your booking reference."})}
};