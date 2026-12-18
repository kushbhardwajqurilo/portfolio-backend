const {scrypt,timingSafeEqual,randomBytes,createHash}=require("node:crypto");
const {promisify}=require("node:util");
const derive=promisify(scrypt);
const hashToken=t=>createHash("sha256").update(t).digest("hex");
const validHash=value=>typeof value==="string"&&/^[a-f0-9]{32}:[a-f0-9]{128}$/i.test(value);
async function verifyPassword(password,stored){
  if(!validHash(stored)||typeof password!=="string"||password.length>256||password.length<16)return false;
  const [salt,hash]=stored.split(":");
  const candidate=await derive(password,Buffer.from(salt,"hex"),64);
  return timingSafeEqual(candidate,Buffer.from(hash,"hex"));
}
function createAdminToken(){return randomBytes(32).toString("hex");}
module.exports={verifyPassword,validHash,hashToken,createAdminToken};
