function send(res,status,body){return res.status(status).setHeader("Cache-Control","no-store").json(body)}
function bodyOf(req){return typeof req.body==="string"?JSON.parse(req.body):req.body||{}}
function clean(v,n=180){return typeof v==="string"?v.trim().slice(0,n):""}
async function auth(req){
 const url=process.env.SUPABASE_URL,key=process.env.SUPABASE_ANON_KEY,h=String(req.headers.authorization||""),token=h.startsWith("Bearer ")?h.slice(7):"";
 if(!url||!key||!token)return null;
 const r=await fetch(url.replace(/\/$/,"")+"/auth/v1/user",{headers:{apikey:key,Authorization:"Bearer "+token},signal:AbortSignal.timeout(8000)});
 if(!r.ok)return null;const user=await r.json().catch(()=>null);
 return ["admin","founder"].includes(user?.app_metadata?.role)?{url:url.replace(/\/$/,""),key,token,user}:null;
}
async function rest(s,path,options={}){
 const r=await fetch(s.url+"/rest/v1/"+path,{...options,headers:{apikey:s.key,Authorization:"Bearer "+s.token,"Content-Type":"application/json",...(options.headers||{})},signal:AbortSignal.timeout(10000)});
 const raw=await r.text();let d=null;try{d=raw?JSON.parse(raw):null}catch{}
 if(!r.ok){const e=new Error("Catalogue request failed.");e.status=r.status;throw e}return d;
}
function validate(b){
 const kind=b.item_kind==="product"?"product":b.item_kind==="service"?"service":null;
 const key=clean(b.item_key,100).toLowerCase().replace(/[^a-z0-9-]/g,"-").replace(/-+/g,"-").replace(/^-|-$/g,"");
 const tier=clean(b.offer_tier,100),name=clean(b.name,160),billing=clean(b.billing,40)||"One-time";
 const price=b.list_price===""||b.list_price==null?null:Number(b.list_price),gst=Number(b.gst_rate??18);
 const requestedMode=["full","fixed","percentage"].includes(b.booking_mode)?b.booking_mode:"full";\n const enabled=b.booking_enabled===true;\n const mode=enabled?requestedMode:"full";
 const amount=b.booking_amount===""||b.booking_amount==null?null:Number(b.booking_amount);
 if(!kind||!key||!tier||!name)return {error:"Choose a category and enter a product key, tier and name."};
 if(price!==null&&(!Number.isFinite(price)||price<=0))return {error:"Enter a positive price or leave it blank for a custom quote."};
 if(!Number.isFinite(gst)||gst<0||gst>100)return {error:"GST rate must be between 0 and 100."};
 const enabled=b.booking_enabled===true;
 if(enabled&&price===null)return {error:"Custom-quote offers cannot accept direct payment. Add a fixed price first."};
 if(enabled&&mode==="fixed"&&(!Number.isFinite(amount)||amount<=0||amount>price*(1+gst/100)))return {error:"Fixed booking amount must be positive and no greater than the tax-inclusive total."};
 if(enabled&&mode==="percentage"&&(!Number.isFinite(amount)||amount<=0||amount>100))return {error:"Advance percentage must be between 0 and 100."};
 return {value:{item_kind:kind,item_key:key,offer_tier:tier,name,description:clean(b.description,1500),includes:Array.isArray(b.includes)?b.includes.map(x=>clean(x,180)).filter(Boolean).slice(0,20):[],note:clean(b.note,1000),billing,list_price:price,currency:"INR",gst_rate:gst,booking_enabled:enabled,booking_mode:mode,booking_amount:enabled&&mode!=="full"?amount:null,active:b.active!==false,sort_order:Number.isInteger(Number(b.sort_order))?Number(b.sort_order):0}};
}
module.exports=async function(req,res){
 if(!["GET","POST","PATCH"].includes(req.method)){res.setHeader("Allow","GET, POST, PATCH");return send(res,405,{error:"Method not allowed."})}
 try{
  const s=await auth(req);if(!s)return send(res,401,{error:"Administrator authentication required."});
  if(req.method==="GET"){const offers=await rest(s,"sales_catalogue?select=*&order=sort_order.asc,name.asc,offer_tier.asc");return send(res,200,{offers})}
  const b=bodyOf(req),checked=validate(b);if(checked.error)return send(res,400,{error:checked.error});
  if(req.method==="POST"){
   const rows=await rest(s,"sales_catalogue",{method:"POST",headers:{Prefer:"return=representation"},body:JSON.stringify(checked.value)});
   return send(res,201,{offer:Array.isArray(rows)?rows[0]:rows});
  }
  const id=clean(b.id,36);if(!/^[0-9a-f-]{36}$/i.test(id))return send(res,400,{error:"A valid catalogue record is required."});
  const rows=await rest(s,"sales_catalogue?id=eq."+encodeURIComponent(id),{method:"PATCH",headers:{Prefer:"return=representation"},body:JSON.stringify(checked.value)});
  if(!Array.isArray(rows)||rows.length!==1)return send(res,404,{error:"Catalogue offer not found."});
  return send(res,200,{offer:rows[0]});
 }catch(e){console.error("Admin catalogue API:",e.status||e.name||"Error");return send(res,e.status===400?400:500,{error:"Catalogue could not be saved. Refresh and try again."})}
};