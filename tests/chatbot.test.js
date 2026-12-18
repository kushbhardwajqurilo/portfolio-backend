const test=require("node:test");
const assert=require("node:assert/strict");
const {generateReply}=require("../src/chatbot/service");
test("Gemini reply and request shape",async()=>{
 process.env.GEMINI_API_KEY="test-only";
 const result=await generateReply([{role:"user",text:"hello"}],async(url,options)=>{
 assert.match(url,/generateContent$/);
 assert.equal(options.headers["x-goog-api-key"],"test-only");
 assert.equal(JSON.parse(options.body).contents[0].parts[0].text,"hello");
 return {ok:true,json:async()=>({candidates:[{content:{parts:[{text:"Hello"}]}}]})};
 });
 assert.equal(result,"Hello");
});
test("quota error",async()=>{
 process.env.GEMINI_API_KEY="test-only";
 await assert.rejects(generateReply([],async()=>({ok:false,status:429})),{statusCode:429});
});

const {generateTurn,parseSSE}=require("../src/chatbot/service");
const {prepareLead,consentMatches,validateLead}=require("../src/chatbot/lead");
const recruiter={type:"recruiter",name:"Rahul",company:"TCS",jobRole:"Backend Engineer",location:"Delhi",email:"rahul@example.com"};
test("lead validation rejects missing contact, bad type and invalid fields",()=>{
 assert.throws(()=>validateLead({...recruiter,email:""}));
 assert.throws(()=>validateLead({...recruiter,email:"bad"}));
 assert.throws(()=>validateLead({...recruiter,type:"admin"}));
 assert.throws(()=>validateLead({...recruiter,name:{}}));
 assert.throws(()=>prepareLead({name:"deleteUser",args:recruiter}));
 assert.equal(validateLead({...recruiter,untrusted:"ignored"}).untrusted,undefined);
});
test("consent requires current draft and exact boolean",()=>{
 const draft=prepareLead({name:"prepare_lead",args:recruiter});
 assert.equal(consentMatches(draft,{draftId:draft.draftId,consent:true}),true);
 assert.equal(consentMatches(draft,{draftId:draft.draftId,consent:"true"}),false);
 assert.equal(consentMatches(draft,{draftId:"wrong",consent:true}),false);
 assert.equal(consentMatches(null,{consent:true}),false);
});
test("client lead supports phone and optional fields",()=>{
 const result=validateLead({type:"client",name:"Client",projectType:"API",projectDetails:"Booking API",phone:"+91 1234567890",timeline:"1 month"});
 assert.equal(result.timeline,"1 month");
 assert.equal(result.type,"client");
});
test("Gemini function call stages draft and returns signed tool response",async()=>{
 process.env.GEMINI_API_KEY="test-only";
 let requests=0;
 const fake=async(url,opts)=>{
  const body=JSON.parse(opts.body);
  requests++;
  assert.ok(body.tools[0].functionDeclarations.some(t=>t.name==="prepare_lead"));
  if(requests===1)return {ok:true,json:async()=>({candidates:[{finishReason:"STOP",content:{parts:[{functionCall:{name:"prepare_lead",args:recruiter},thoughtSignature:"opaque"}]}}]})};
  assert.equal(body.contents[1].parts[0].thoughtSignature,"opaque");
  assert.equal(body.contents[2].parts[0].functionResponse.response.saved,false);
  return {ok:true,json:async()=>({candidates:[{content:{parts:[{text:"Ready"}]}}]})};
 };
 const out=await generateTurn([{role:"user",text:"Recruiter details"}],{request:fake});
 assert.equal(requests,2);
 assert.equal(out.draft.details.name,"Rahul");
 assert.match(out.reply,/review your enquiry/);
});
test("SSE parsing handles split UTF-8 and CRLF frames",async()=>{
 const data=Buffer.from('data: {"text":"नमस्ते"}\r\n\r\ndata: {"text":"two"}\n\n');
 async function* chunks(){for(let i=0;i<data.length;i+=3)yield data.subarray(i,i+3);}
 const results=[];for await(const x of parseSSE(chunks()))results.push(x.text);
 assert.deepEqual(results,["नमस्ते","two"]);
});
test("streaming emits chunks and returns complete reply without thought text",async()=>{
 process.env.GEMINI_API_KEY="test-only";
 const packets=[{candidates:[{content:{parts:[{text:"private",thought:true},{text:"Hi "}]}}]},{candidates:[{finishReason:"STOP",content:{parts:[{text:"there"}]}}]}];
 async function* data(){for(const p of packets)yield Buffer.from("data: "+JSON.stringify(p)+"\n\n");}
 const chunks=[];
 const out=await generateTurn([{role:"user",text:"hi"}],{onChunk:t=>chunks.push(t),request:async(url)=>{assert.match(url,/streamGenerateContent\?alt=sse$/);return {ok:true,body:data()};}});
 assert.deepEqual(chunks,["Hi ","there"]);assert.equal(out.reply,"Hi there");
});
test("quota denies provider call",async()=>{
 process.env.GEMINI_API_KEY="test-only";
 await assert.rejects(generateTurn([],{reserve:async()=>false,request:async()=>assert.fail("unexpected call")}),{statusCode:429});
});
test("unknown tool produces no draft",async()=>{
 process.env.GEMINI_API_KEY="test-only";
 const out=await generateTurn([],{request:async()=>({ok:true,json:async()=>({candidates:[{content:{parts:[{functionCall:{name:"unknown",args:{}}}]}}]})})});
 assert.equal(out.draft,undefined);
});
test("truncated stream is rejected",async()=>{
 async function* chunks(){yield Buffer.from('data: {"text":');}
 await assert.rejects(async()=>{for await(const x of parseSSE(chunks())){}},{statusCode:502});
});
