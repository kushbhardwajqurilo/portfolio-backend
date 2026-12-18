require("dotenv").config();
const mongoose = require("mongoose");
const dns = require("node:dns");
let pending;

// Never log a raw MongoDB error: it may contain connection details.
function databaseErrorInfo(error){
  const name=String(error?.name||"");
  const kind=["MongoServerError","MongoServerSelectionError","MongoParseError","MongoNetworkError","MongoCompatibilityError","MongooseServerSelectionError","MongoNetworkTimeoutError"].includes(name)?name:"DatabaseError";
  const code=Number.isSafeInteger(error?.code)?error.code:undefined;
  const message=String(error?.message||"");
  let category="unknown";
  if(error?.code==="DB_URI_MISSING")category="missing_uri";
  else if(code===18||/authentication failed|bad auth|auth failed|authentication failure|unable to authenticate/i.test(message))category="authentication";
  else if(code===13||/not authorized|unauthorized/i.test(message))category="authorization";
  else if(/wire version|server version.*not supported/i.test(message)||kind==="MongoCompatibilityError")category="compatibility";
  else if(/querySrv|ENOTFOUND|EAI_AGAIN|DNS/i.test(message))category="dns";
  else if(/certificate|TLS|SSL/i.test(message))category="tls";
  else if(/IP.*(allowlist|whitelist)|not whitelisted/i.test(message))category="ip_access";
  else if(kind==="MongoParseError")category="invalid_uri";
  else if(kind.includes("Selection")||kind.includes("Network"))category="network";
  return {kind,...(code!==undefined?{code}:{}),category};
}
async function connectDB(){
  if(mongoose.connection.readyState===1)return;
  if(!pending)pending=(async()=>{
    if(!process.env.DB_URI?.trim())throw Object.assign(new Error("Database configuration missing"),{code:"DB_URI_MISSING"});
    if(process.env.MONGODB_DNS_SERVERS?.trim()){
      dns.setServers(process.env.MONGODB_DNS_SERVERS.split(",").map(s=>s.trim()).filter(Boolean));
    }
    await mongoose.connect(process.env.DB_URI,{serverSelectionTimeoutMS:10000});
    console.log("Database connected");
  })();
  const attempt=pending;
  try{await attempt;}
  catch(err){
    if(pending===attempt)console.error("Database connection failed:",JSON.stringify(databaseErrorInfo(err)));
    throw new Error("Database connection failed");
  }finally{if(pending===attempt)pending=undefined;}
}
module.exports=connectDB;
module.exports.databaseErrorInfo=databaseErrorInfo;
