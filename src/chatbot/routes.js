const router=require("express").Router();
const {randomBytes,createHash}=require("node:crypto");
const {Session,Quota,Lead}=require("./model");
const {generateTurn}=require("./service");
const {consentMatches,validateLead}=require("./lead");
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
async function acquire(id,lock){
  return Session.findOneAndUpdate({_id:id,expiresAt:{$gt:new Date()},$or:[{lock:null},{lockUntil:{$lt:new Date()}}]},{$set:{lock,lockUntil:new Date(Date.now()+60000)}},{new:true});
}
async function unlock(id,lock){
  await Session.updateOne({_id:id,lock},{$set:{lock:null},$unset:{lockUntil:1}});
}
function sendEvent(res,event,data){
  if(!res.destroyed && !res.writableEnded) res.write("event: "+event+"\ndata: "+JSON.stringify(data)+"\n\n");
}
async function messageHandler(req,res,stream){
  const message=req.body?.message;
  if(typeof message!=="string"||!message.trim()||message.length>2000)return fail(res,400,"Message must be 1–2000 characters");
  const id=req.chatSession._id, lock=randomBytes(16).toString("hex");
  const session=await acquire(id,lock);
  if(!session)return fail(res,409,"Session busy or expired");
  const abort=new AbortController();
  const closed=()=>{if(!res.writableEnded)abort.abort();};
  res.on("close",closed);
  try{
    if(!await quota("session:"+id,15,3600000))return fail(res,429,"Chat usage limit reached");
    const history=[...session.history.slice(-12).map(m=>({role:m.role,text:m.text})),{role:"user",text:message.trim()}];
    if(stream){
      res.set({"Content-Type":"text/event-stream; charset=utf-8","Cache-Control":"no-store, no-transform","X-Accel-Buffering":"no"});
      res.flushHeaders();
      sendEvent(res,"start",{sessionId:session.id});
    }
    const {reply,draft}=await generateTurn(history,{
      signal:abort.signal,
      reserve:()=>quota("global",Math.max(1,Number(process.env.CHATBOT_DAILY_LIMIT)||100),86400000),
      ...(stream?{onChunk:chunk=>sendEvent(res,"chunk",{text:chunk})}:{})
    });
    if(abort.signal.aborted)return;
    const result=await Session.updateOne({_id:id,lock,expiresAt:{$gt:new Date()}},{$set:{
      history:[...history,{role:"model",text:reply}].slice(-12),expiresAt:expiry(),draft:draft||null
    }});
    if(!result.matchedCount)throw Object.assign(new Error("Session changed"),{statusCode:409});
    const data={sessionId:session.id,reply,timestamp:new Date().toISOString(),intent:draft?.details.type||"general",
      ...(draft?{leadDraft:draft,confirmationRequired:true}:{})};
    if(stream){sendEvent(res,"done",data);res.end();}
    else res.json({success:true,data});
  }catch(err){
    if(abort.signal.aborted)return;
    if(stream&&res.headersSent){sendEvent(res,"error",{message:"Chatbot temporarily unavailable",status:err.statusCode||500});res.end();}
    else throw err;
  }finally{
    res.off("close",closed);
    await unlock(id,lock);
  }
}
router.post("/message",auth,(req,res)=>messageHandler(req,res,false));
router.post("/message/stream",auth,(req,res)=>messageHandler(req,res,true));
router.post("/lead/confirm",auth,async(req,res)=>{
  const id=req.chatSession._id, lock=randomBytes(16).toString("hex");
  const session=await acquire(id,lock);
  if(!session)return fail(res,409,"Session busy or expired");
  try{
    if(!consentMatches(session.draft,req.body))return fail(res,400,"Explicit consent and current draftId required");
    const details=validateLead(session.draft.details);
    const draftId=session.draft.draftId;
    // Unique draft ID makes retries idempotent. Never persist an AI-provided confirmation.
    const lead=await Lead.findOneAndUpdate({_id:draftId,sessionId:id},{$setOnInsert:{
      details,sessionId:id,consentAt:new Date(),status:"new",expiresAt:new Date(Date.now()+90*86400000)
    }},{upsert:true,new:true});
    res.status(200).json({success:true,data:{leadId:lead.id,status:lead.status}});
  }finally{await unlock(id,lock);}
});
router.delete("/lead/draft",auth,async(req,res)=>{
  const id=req.chatSession._id,lock=randomBytes(16).toString("hex");
  const session=await acquire(id,lock);
  if(!session)return fail(res,409,"Session busy or expired");
  try{await Session.updateOne({_id:id,lock},{$set:{draft:null}});res.json({success:true});}
  finally{await unlock(id,lock);}
});
router.get("/history",auth,(req,res)=>res.json({success:true,data:{messages:req.chatSession.history,leadDraft:req.chatSession.draft||null}}));
router.delete("/session",auth,async(req,res)=>{const id=req.chatSession._id,lock=randomBytes(16).toString("hex");const session=await acquire(id,lock);if(!session)return fail(res,409,"Session busy or expired");try{await Session.deleteOne({_id:id,lock});res.json({success:true});}finally{await unlock(id,lock);}});
router.use((err,req,res,next)=>{if(res.headersSent)return next(err);const status=[409,429,502,503].includes(err.statusCode)?err.statusCode:500;fail(res,status,"Chatbot temporarily unavailable");});
module.exports=router;

