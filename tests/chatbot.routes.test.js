const test=require("node:test");
const assert=require("node:assert/strict");
const express=require("express");
const {Session,Quota,Lead}=require("../src/chatbot/model");
const router=require("../src/chatbot/routes");

test("HTTP routes: authorization, streaming, review and consent, idempotence",async(t)=>{
 const realFetch=globalThis.fetch;
 const token="a".repeat(64), records=new Map();
 const session={_id:"session-test",id:"session-test",history:[],draft:null,expiresAt:new Date(Date.now()+60000)};
 const hash=require("node:crypto").createHash("sha256").update(token).digest("hex");
 t.mock.method(Session,"findOne",async filter=>filter.tokenHash===hash?session:null);
 t.mock.method(Session,"findOneAndUpdate",async()=>session);
 t.mock.method(Session,"updateOne",async(filter,update)=>{Object.assign(session,update.$set);return {matchedCount:1};});
 t.mock.method(Quota,"findOneAndUpdate",async()=>({count:1}));
 t.mock.method(Lead,"findOneAndUpdate",async(filter,update)=>{
  if(!records.has(filter._id))records.set(filter._id,{id:filter._id,...update.$setOnInsert});
  return records.get(filter._id);
 });
 process.env.GEMINI_API_KEY="test-only";
 t.mock.method(globalThis,"fetch",async(url,options)=>{
  if(url.includes("streamGenerateContent")){
   const body=Buffer.from('data: {"candidates":[{"finishReason":"STOP","content":{"parts":[{"text":"hello"}]}}]}\n\n');
   return {ok:true,body:(async function*(){yield body;})()};
  }
  const contents=JSON.parse(options.body).contents;
  if(contents.at(-1).parts[0].functionResponse)return {ok:true,json:async()=>({})};
  return {ok:true,json:async()=>({candidates:[{finishReason:"STOP",content:{parts:[{functionCall:{name:"prepare_lead",args:{type:"recruiter",name:"Rahul",company:"TCS",jobRole:"Backend",location:"Delhi",email:"rahul@example.com"}}}]}}]})};
 });
 const app=express();app.use(express.json());app.use("/api/chatbot",router);
 const server=app.listen(0,"127.0.0.1");
 await new Promise(resolve=>server.once("listening",resolve));
 t.after(()=>new Promise(resolve=>server.close(resolve)));
 const base="http://127.0.0.1:"+server.address().port+"/api/chatbot";
 const headers={"Content-Type":"application/json",Authorization:"Bearer "+token};
 const post=(path,body,auth=headers)=>realFetch(base+path,{method:"POST",headers:auth,body:JSON.stringify(body)});
 assert.equal((await post("/message",{message:"hi"}, {"Content-Type":"application/json"})).status,401);
 const stream=await post("/message/stream",{message:"hi"});
 assert.equal(stream.status,200);
 const events=await stream.text();assert.match(events,/event: chunk/);assert.match(events,/event: done/);
 const response=await post("/message",{message:"recruiter enquiry"});
 assert.equal(response.status,200);
 const {data}=await response.json();
 assert.ok(data.confirmationRequired);
 assert.equal(records.size,0);
 const draftId=data.leadDraft.draftId;
 assert.equal((await post("/lead/confirm",{draftId,consent:false})).status,400);
 assert.equal((await post("/lead/confirm",{draftId:"wrong",consent:true})).status,400);
 assert.equal(records.size,0);
 assert.equal((await post("/lead/confirm",{draftId,consent:true})).status,200);
 assert.equal((await post("/lead/confirm",{draftId,consent:true})).status,200);
 assert.equal(records.size,1);
 const history=await realFetch(base+"/history",{headers});
 assert.equal(history.status,200);
 assert.equal((await history.json()).data.leadDraft.draftId,draftId);
});
