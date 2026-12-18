const {createHmac}=require("node:crypto");
const {Quota}=require("./model");
async function quota(key,max,windowMs){
  const bucket=Math.floor(Date.now()/windowMs),id=key+":"+bucket;
  try{return Boolean(await Quota.findOneAndUpdate({_id:id,count:{$lt:max}},{$inc:{count:1},$setOnInsert:{expiresAt:new Date((bucket+2)*windowMs)}},{upsert:true,new:true}));}
  catch(err){if(err.code===11000)return false;throw err;}
}
function ipKey(req){
  const secret=process.env.CHATBOT_RATE_LIMIT_SECRET;
  return secret&&secret.length>=32?createHmac("sha256",secret).update(req.ip||"unknown").digest("hex"):null;
}
module.exports={quota,ipKey};
