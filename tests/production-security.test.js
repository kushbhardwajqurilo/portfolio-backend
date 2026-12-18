const test=require("node:test"),assert=require("node:assert/strict");
const {createHmac}=require("node:crypto");
const {Quota}=require("../src/chatbot/model");
const {visitorRecorModel}=require("../src/visitorMessageModel");
const app=require("../app");

test("API rejects unapproved origins and safely handles oversized and malformed bodies",async t=>{
 const server=app.listen(0,"127.0.0.1");
 await new Promise(r=>server.once("listening",r));t.after(()=>new Promise(r=>server.close(r)));
 const base="http://127.0.0.1:"+server.address().port;
 const denied=await fetch(base+"/visitor/visitor-message",{method:"POST",headers:{Origin:"https://unapproved.example","Content-Type":"application/json"},body:"{}"});
 assert.equal(denied.status,403);assert.equal(denied.headers.get("access-control-allow-origin"),null);
 const preflight=await fetch(base+"/api/chatbot/health",{method:"OPTIONS",headers:{Origin:"https://iamkush.in"}});
 assert.equal(preflight.status,204);assert.equal(preflight.headers.get("access-control-allow-origin"),"https://iamkush.in");
 assert.equal(preflight.headers.get("x-content-type-options"),"nosniff");assert.equal(preflight.headers.get("x-powered-by"),null);
 for(const [body,code] of [["{password:",400],[JSON.stringify({message:"x".repeat(35000)}),413]]){
  const r=await fetch(base+"/visitor/visitor-message",{method:"POST",headers:{"Content-Type":"application/json"},body});
  assert.equal(r.status,code);assert.equal((await r.json()).success,false);
 }
});
test("visitor tracking uses Express trusted IP, never returned or stored raw",async t=>{
 const old=process.env.CHATBOT_RATE_LIMIT_SECRET,secret="test-secret-with-over-32-characters";
 process.env.CHATBOT_RATE_LIMIT_SECRET=secret;t.after(()=>old===undefined?delete process.env.CHATBOT_RATE_LIMIT_SECRET:process.env.CHATBOT_RATE_LIMIT_SECRET=old);
 t.mock.method(Quota,"findOneAndUpdate",async()=>({count:1}));
 const hash=createHmac("sha256",secret).update("127.0.0.1").digest("hex");
 t.mock.method(visitorRecorModel,"updateOne",async(filter,update)=>{assert.deepEqual(filter,{ip:hash});assert.deepEqual(update,{$setOnInsert:{ip:hash}});return {upsertedCount:1};});
 const server=app.listen(0,"127.0.0.1");await new Promise(r=>server.once("listening",r));t.after(()=>new Promise(r=>server.close(r)));
 const r=await fetch("http://127.0.0.1:"+server.address().port+"/visitor/track-visitor",{method:"POST",headers:{"X-Forwarded-For":"203.0.113.12"}});
 assert.equal(r.status,200);const body=await r.json();assert.equal(body.data,undefined);
});
