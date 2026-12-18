const router=require("express").Router();
const {randomBytes,createHash}=require("node:crypto");
const {Session,Quota}=require("./model");
const {generateReply}=require("./service");
const hash=s=>createHash("sha256").update(s).digest("hex");
const fail=(res,status,message)=>res.status(status).json({success:false,message});
const expiry=()=>new Date(Date.now()+1800000);
async function quota(key,max,windowMs){
  const bucket=Math.floor(Date.now()/windowMs);
  const id=key+":"+bucket;
  try{
    const row=await Quota.findOneAndUpdate({_id:id,count:{$lt:max}},{$inc:{count:1},$setOnInsert:{expiresAt:new Date((bucket+2)*windowMs)}},{upsert:true,new:true});
    return Boolean(row);
  }catch(e){if(e.code===11000)return false;throw e;}
}
async function auth(req,res,next){
  const match=/^Bearer ([a-f0-9]{64})$/.exec(req.get("authorization")||"");
  if(!match)return fail(res,401,"Session token required");
  const session=await Session.findOne({tokenHash:hash(match[1]),expiresAt:{$gt:new Date()}});
  if(!session)return fail(res,401,"Session expired or invalid");
  req.chatSession=session;next();
}
router.get("/health",(req,res)=>res.json({success:true,aiConfigured:Boolean(process.env.GEMINI_API_KEY)}));
router.post("/session",async(req,res)=>{
  if(!await quota("sessions",100,3600000))return fail(res,429,"Try again later");
  const token=randomBytes(32).toString("hex");
  const session=await Session.create({tokenHash:hash(token),expiresAt:expiry()});
  res.status(201).json({success:true,data:{sessionId:session.id,sessionToken:token,expiresAt:session.expiresAt}});
});
router.post("/message",auth,async(req,res)=>{
  const message=req.body?.message;
  if(typeof message!=="string"||!message.trim()||message.length>2000)return fail(res,400,"Message must be 1–2000 characters");
  const id=req.chatSession._id, lock=randomBytes(16).toString("hex");
  const session=await Session.findOneAndUpdate({_id:id,expiresAt:{$gt:new Date()},$or:[{lock:null},{lockUntil:{$lt:new Date()}}]},{$set:{lock,lockUntil:new Date(Date.now()+60000)}},{new:true});
  if(!session)return fail(res,409,"Session busy or expired");
  try{
    if(!await quota("session:"+id,15,3600000)||!await quota("global",Math.max(1,Number(process.env.CHATBOT_DAILY_LIMIT)||100),86400000))return fail(res,429,"Chat usage limit reached");
    const history=[...session.history.slice(-12).map(m=>({role:m.role,text:m.text})),{role:"user",text:message.trim()}];
    const reply=await generateReply(history);
    const result=await Session.updateOne({_id:id,lock},{$set:{history:[...history,{role:"model",text:reply}].slice(-12),expiresAt:expiry()}});
    if(!result.matchedCount)return fail(res,409,"Session changed");
    res.json({success:true,data:{sessionId:session.id,reply,timestamp:new Date().toISOString()}});
  }finally{await Session.updateOne({_id:id,lock},{$set:{lock:null},$unset:{lockUntil:1}});}
});
router.get("/history",auth,(req,res)=>res.json({success:true,data:{messages:req.chatSession.history}}));
router.delete("/session",auth,async(req,res)=>{await Session.deleteOne({_id:req.chatSession._id});res.json({success:true});});
router.use((err,req,res,next)=>{if(res.headersSent)return next(err);const status=[429,502,503].includes(err.statusCode)?err.statusCode:500;fail(res,status,"Chatbot temporarily unavailable");});
module.exports=router;
