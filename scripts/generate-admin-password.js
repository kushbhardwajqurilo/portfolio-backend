const {randomBytes,scryptSync}=require("node:crypto");
const password=randomBytes(24).toString("base64url");
const salt=randomBytes(16);
const hash=scryptSync(password,salt,64);
console.log("Save the password in your password manager. Do not commit or share it.");
console.log("Admin password:",password);
console.log("CHATBOT_ADMIN_PASSWORD_HASH="+salt.toString("hex")+":"+hash.toString("hex"));
console.log("CHATBOT_RATE_LIMIT_SECRET="+randomBytes(32).toString("hex"));
