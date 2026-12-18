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
