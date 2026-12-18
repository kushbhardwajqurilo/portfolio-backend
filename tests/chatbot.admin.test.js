const test=require("node:test"),assert=require("node:assert/strict");
const {randomBytes,scryptSync}=require("node:crypto");
const express=require("express");
const {AdminSession,Quota,Lead}=require("../src/chatbot/model");
const {verifyPassword,hashToken}=require("../src/chatbot/admin-auth");
const {notifyLead}=require("../src/chatbot/notify");
const router=require("../src/chatbot/admin");
const password="test-only-long-passphrase";
const salt=randomBytes(16),stored=salt.toString("hex")+":"+scryptSync(password,salt,64).toString("hex");
test("password validation and timing-safe hash compare",async()=>{
 assert.equal(await verifyPassword(password,stored),true);
 assert.equal(await verifyPassword("incorrect-long-password",stored),false);
 assert.equal(await verifyPassword(password,"invalid"),false);
});
test("admin login, bearer authorization, filter rejection and logout",async(t)=>{
 process.env.CHATBOT_ADMIN_PASSWORD_HASH=stored;
 t.after(()=>delete process.env.CHATBOT_ADMIN_PASSWORD_HASH);
 let saved=null;
 t.mock.method(Quota,"findOneAndUpdate",async()=>({count:1}));
 t.mock.method(AdminSession,"create",async data=>{saved={_id:"admin-test",...data};return saved;});
 t.mock.method(AdminSession,"findOne",async filter=>saved&&filter.tokenHash===saved.tokenHash&&filter.credentialVersion===saved.credentialVersion?saved:null);
 t.mock.method(AdminSession,"deleteOne",async()=>{saved=null;});
 const app=express();app.use(express.json());app.use(router);
 const server=app.listen(0,"127.0.0.1");await new Promise(r=>server.once("listening",r));t.after(()=>new Promise(r=>server.close(r)));
 const url="http://127.0.0.1:"+server.address().port;
 const login=p=>fetch(url+"/login",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({password:p})});
 assert.equal((await fetch(url+"/leads")).status,401);
 assert.equal((await login("wrong-long-password")).status,401);
 const res=await login(password);assert.equal(res.status,200);
 const {data:{token}}=await res.json(); assert.equal(saved.tokenHash,hashToken(token));assert.notEqual(saved.tokenHash,token);
 const headers={Authorization:"Bearer "+token};
 assert.equal((await fetch(url+"/leads?status=invalid",{headers})).status,400);
 assert.equal((await fetch(url+"/logout",{method:"POST",headers})).status,200);
 assert.equal((await fetch(url+"/leads",{headers})).status,401);
});
test("notification is opt-in, contains no visitor details and claims once",async(t)=>{
 for(const [k,v] of Object.entries({BREVO_API_KEY:"test",BREVO_MAIL:"sender@example.com",CHATBOT_LEAD_NOTIFY_EMAIL:"owner@example.com"})){const old=process.env[k];process.env[k]=v;t.after(()=>old===undefined?delete process.env[k]:process.env[k]=old);}
 let claimed=false,sends=0;
 t.mock.method(Lead,"updateOne",async(filter,update)=>{if(filter.notificationAttemptedAt===null){if(claimed)return {modifiedCount:0};claimed=true;}return {modifiedCount:1};});
 const fake=async(url,options)=>{sends++;const payload=JSON.parse(options.body);assert.deepEqual(payload.to,[{email:"owner@example.com"}]);assert.doesNotMatch(payload.textContent,/lead-test/);return {ok:true};};
 await notifyLead("lead-test",fake);await notifyLead("lead-test",fake);assert.equal(sends,1);
});
