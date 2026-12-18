const router=require("express").Router();
const {AdminSession,Lead,Session,Quota}=require("./model");
const {vistorModel}=require("../visitorMessageModel");
const {quota,ipKey}=require("./quota");
const {verifyPassword,validHash,hashToken,createAdminToken}=require("./admin-auth");
const fail=(res,status,message)=>res.status(status).json({success:false,message});
const ok=(res,data)=>res.json({success:true,data});
const statuses=["new","contacted","closed"],types=["recruiter","client"];
router.use((req,res,next)=>{res.set("Cache-Control","no-store");if(!validHash(process.env.CHATBOT_ADMIN_PASSWORD_HASH))return fail(res,503,"Admin access is not configured");next();});
router.post("/login",async(req,res)=>{
  // Limit before doing expensive password verification. An optional trusted IP bucket
  // helps isolate clients; global cap protects all serverless instances.
  const ip=ipKey(req);
  if(ip&&!await quota("admin:ip:"+ip,5,900000))return fail(res,429,"Try again later");
  if(!await quota("admin:login",20,900000))return fail(res,429,"Try again later");
  if(!await verifyPassword(req.body?.password,process.env.CHATBOT_ADMIN_PASSWORD_HASH))return fail(res,401,"Invalid admin credentials");
  const token=createAdminToken(),expiresAt=new Date(Date.now()+8*3600000);
  await AdminSession.create({tokenHash:hashToken(token),credentialVersion:hashToken(process.env.CHATBOT_ADMIN_PASSWORD_HASH),expiresAt});
  ok(res,{token,expiresAt});
});
async function auth(req,res,next){
  const match=/^Bearer ([a-f0-9]{64})$/.exec(req.get("Authorization")||"");
  if(!match)return fail(res,401,"Admin authentication required");
  const session=await AdminSession.findOne({tokenHash:hashToken(match[1]),credentialVersion:hashToken(process.env.CHATBOT_ADMIN_PASSWORD_HASH),expiresAt:{$gt:new Date()}});
  if(!session)return fail(res,401,"Admin session expired or invalid");
  req.adminSession=session;next();
}
router.use(auth);
router.post("/logout",async(req,res)=>{await AdminSession.deleteOne({_id:req.adminSession._id});ok(res,{});});
router.get("/stats",async(req,res)=>{
  const now=new Date(),since=new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),now.getUTCDate()-6));
  const [total,newLeads,contacted,closed,recruiter,client,activeSessions,series,usage]=await Promise.all([
    Lead.countDocuments({}),...statuses.map(status=>Lead.countDocuments({status})),
    ...types.map(type=>Lead.countDocuments({"details.type":type})),
    Session.countDocuments({expiresAt:{$gt:now}}),
    Lead.aggregate([{$match:{createdAt:{$gte:since}}},{$group:{_id:{$dateToString:{format:"%Y-%m-%d",date:"$createdAt",timezone:"UTC"}},count:{$sum:1}}},{$sort:{_id:1}}]),
    Quota.findById("global:"+Math.floor(Date.now()/86400000)).lean()
  ]);
  const daily=Array.from({length:7},(_,i)=>{const date=new Date(since.getTime()+i*86400000).toISOString().slice(0,10);return {date,count:series.find(x=>x._id===date)?.count||0};});
  ok(res,{total,newLeads,contacted,closed,recruiter,client,activeSessions,daily,providerCallsToday:usage?.count||0});
});
router.get("/leads",async(req,res)=>{
  const {status,type}=req.query;
  if(status&&!statuses.includes(status)||type&&!types.includes(type))return fail(res,400,"Invalid filter");
  const page=Math.min(10000,Math.max(1,parseInt(req.query.page,10)||1)),limit=Math.min(50,Math.max(1,parseInt(req.query.limit,10)||20));
  const filter={...(status?{status}:{}),...(type?{"details.type":type}:{})};
  const [items,total]=await Promise.all([Lead.find(filter).select("_id details status consentAt createdAt updatedAt notificationStatus").sort({createdAt:-1,_id:1}).skip((page-1)*limit).limit(limit).lean(),Lead.countDocuments(filter)]);
  ok(res,{items,total,page,limit});
});
// Use the existing contact form collection; legacy records have no timestamps.
function visitorMessageDate(item){
  return item.createdAt||item._id?.getTimestamp?.()||null;
}
router.get("/visitor-messages",async(req,res)=>{
  const page=Math.min(10000,Math.max(1,parseInt(req.query.page,10)||1));
  const limit=Math.min(50,Math.max(1,parseInt(req.query.limit,10)||10));
  const [items,total]=await Promise.all([
    vistorModel.find({}).select("_id name email subject createdAt").sort({_id:-1}).skip((page-1)*limit).limit(limit).lean(),
    vistorModel.countDocuments({})
  ]);
  ok(res,{items:items.map(item=>({...item,createdAt:visitorMessageDate(item)})),total,page,limit});
});
router.get("/visitor-messages/:id",async(req,res)=>{
  if(!/^[a-f0-9]{24}$/i.test(req.params.id))return fail(res,400,"Invalid message ID");
  const item=await vistorModel.findById(req.params.id).select("_id name email subject message createdAt").lean();
  if(!item)return fail(res,404,"Visitor message not found");
  ok(res,{...item,createdAt:visitorMessageDate(item)});
});
router.put("/leads/:id/status",async(req,res)=>{
  if(!/^[a-f0-9-]{36}$/i.test(req.params.id)||!statuses.includes(req.body?.status))return fail(res,400,"Invalid lead or status");
  const lead=await Lead.findByIdAndUpdate(req.params.id,{$set:{status:req.body.status}},{new:true,runValidators:true}).select("_id status").lean();
  if(!lead)return fail(res,404,"Lead not found");
  ok(res,lead);
});
router.use((err,req,res,next)=>{if(res.headersSent)return next(err);console.error("[chatbot admin] request failed");fail(res,500,"Admin request failed");});
module.exports=router;
