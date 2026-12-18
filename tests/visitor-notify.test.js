const test=require("node:test"),assert=require("node:assert/strict");
const {Types}=require("mongoose");
const {Quota,Lead}=require("../src/chatbot/model");
const {vistorModel}=require("../src/visitorMessageModel");
const {notifyVisitorMessage,notifyLead}=require("../src/chatbot/notify");
const {vistorMessage}=require("../src/visitor");
function env(t,values){
 for(const [key,value] of Object.entries(values)){
  const old=process.env[key];
  if(value===undefined)delete process.env[key];else process.env[key]=value;
  t.after(()=>old===undefined?delete process.env[key]:process.env[key]=old);
 }
}
const config={BREVO_API_KEY:"test",BREVO_MAIL:"sender@example.com",PORTFOLIO_NOTIFY_EMAIL:"owner@example.com",CHATBOT_LEAD_NOTIFY_EMAIL:"legacy@example.com",CHATBOT_RATE_LIMIT_SECRET:undefined};
const id=new Types.ObjectId();
function mockResponse(){return {statusCode:0,body:null,status(n){this.statusCode=n;return this;},json(body){this.body=body;return this;}};}
function claims(t,model){
 let claimed=false;const states=[];
 t.mock.method(model,"updateOne",async(filter,update)=>{
  if(filter.notificationAttemptedAt===null){if(claimed)return {modifiedCount:0};claimed=true;}
  states.push(update.$set.notificationStatus);return {modifiedCount:1};
 });
 return states;
}
test("owner alerts use unified inbox, distinguish lead/contact, and claim once",async t=>{
 env(t,config);
 const visitorStates=claims(t,vistorModel),leadStates=claims(t,Lead),payloads=[];
 const request=async(url,options)=>{assert.equal(url,"https://api.brevo.com/v3/smtp/email");assert.equal(options.headers["api-key"],"test");payloads.push(JSON.parse(options.body));return {ok:true};};
 await notifyVisitorMessage(id,request);await notifyVisitorMessage(id,request);
 await notifyLead("draft",request);await notifyLead("draft",request);
 assert.deepEqual(visitorStates,["pending","sent"]);assert.deepEqual(leadStates,["pending","sent"]);
 assert.equal(payloads.length,2);assert.notEqual(payloads[0].subject,payloads[1].subject);
 for(const p of payloads){assert.deepEqual(p.to,[{email:"owner@example.com"}]);assert.doesNotMatch(p.textContent,/visitor@example.com|draft/);}
});
test("legacy recipient works and failed provider attempt is recorded without retry",async t=>{
 env(t,{...config,PORTFOLIO_NOTIFY_EMAIL:""});
 const states=claims(t,vistorModel);let calls=0;
 const request=async(_,options)=>{calls++;assert.deepEqual(JSON.parse(options.body).to,[{email:"legacy@example.com"}]);return {ok:false};};
 await notifyVisitorMessage(id,request);await notifyVisitorMessage(id,request);
 assert.equal(calls,1);assert.deepEqual(states,["pending","failed"]);
});
test("contact submission persists before sending owner alert and existing visitor acknowledgement",async t=>{
 env(t,config);let saved=false;const details={name:"Visitor",email:"visitor@example.com",subject:"Hello",message:"Private text"};
 t.mock.method(Quota,"findOneAndUpdate",async()=>({count:1}));
 t.mock.method(vistorModel,"create",async data=>{assert.deepEqual(data,details);saved=true;return {_id:id};});
 const states=claims(t,vistorModel),payloads=[];
 t.mock.method(globalThis,"fetch",async(_,options)=>{assert.equal(saved,true);payloads.push(JSON.parse(options.body));throw Error("provider unavailable");});
 const res=mockResponse();await vistorMessage({body:details},res);
 assert.equal(res.statusCode,200);assert.equal(res.body.success,true);
 assert.equal(payloads.length,2);
 const alert=payloads.find(p=>p.to[0].email==="owner@example.com"),ack=payloads.find(p=>p.to[0].email===details.email);
 assert.ok(alert);assert.doesNotMatch(JSON.stringify(alert),/Private text|visitor@example.com/);
 assert.equal(ack.templateId,1);assert.deepEqual(states,["pending","failed"]);
});
test("bad, rate-limited or unsaved contacts never trigger emails",async t=>{
 env(t,config);let allowed=false,saveCalls=0;
 t.mock.method(Quota,"findOneAndUpdate",async()=>allowed?{count:1}:null);
 t.mock.method(vistorModel,"create",async()=>{saveCalls++;throw Error("database down");});
 t.mock.method(globalThis,"fetch",async()=>{assert.fail("must not email");});
 const valid={name:"Visitor",email:"visitor@example.com",subject:"Hello",message:"Test"};
 for(const [body,expected] of [[{},400],[{...valid,email:"bad"},400],[valid,429]]){
  const res=mockResponse();await vistorMessage({body},res);assert.equal(res.statusCode,expected);
 }
 assert.equal(saveCalls,0);allowed=true;const res=mockResponse();await vistorMessage({body:valid},res);assert.equal(res.statusCode,500);assert.equal(saveCalls,1);
});
