const URL_BASE=()=>String(process.env.SUPABASE_URL||"").replace(/\/$/,"");
function send(res,status,body){return res.status(status).setHeader("Cache-Control","no-store").json(body)}
module.exports=async function(req,res){
 if(req.method!=="GET"){res.setHeader("Allow","GET");return send(res,405,{error:"Method not allowed."})}
 const url=URL_BASE(),key=process.env.SUPABASE_SERVICE_ROLE_KEY;
 if(!url||!key)return send(res,503,{error:"Catalogue is temporarily unavailable."});
 try{
  const r=await fetch(url+"/rest/v1/sales_catalogue?select=id,item_kind,item_key,offer_tier,name,description,includes,note,billing,list_price,currency,gst_rate,booking_enabled,booking_mode,booking_amount&active=eq.true&order=sort_order.asc,name.asc",{headers:{apikey:key,Authorization:"Bearer "+key},signal:AbortSignal.timeout(9000)});
  if(!r.ok)return send(res,502,{error:"Catalogue could not be loaded."});
  return send(res,200,{offers:await r.json()});
 }catch(e){return send(res,503,{error:"Catalogue is temporarily unavailable."})}
};