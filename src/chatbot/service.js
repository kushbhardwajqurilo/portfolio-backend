const prompt = require("./prompt");
async function generateReply(history, request = globalThis.fetch) {
  const key=process.env.GEMINI_API_KEY;
  const model=process.env.GEMINI_MODEL || "gemini-2.5-flash";
  if (!key || !/^[a-zA-Z0-9._-]+$/.test(model)) throw Object.assign(new Error("AI unavailable"),{statusCode:503});
  const response=await request("https://generativelanguage.googleapis.com/v1beta/models/"+model+":generateContent",{
    method:"POST",headers:{"Content-Type":"application/json","x-goog-api-key":key},
    signal:AbortSignal.timeout(25000),
    body:JSON.stringify({systemInstruction:{parts:[{text:prompt}]},contents:history.map(m=>({role:m.role,parts:[{text:m.text}]})),generationConfig:{maxOutputTokens:1024,temperature:0.5}})
  });
  if(!response.ok) throw Object.assign(new Error("AI temporarily unavailable"),{statusCode:response.status===429?429:503});
  const data=await response.json();
  const reply=data.candidates?.[0]?.content?.parts?.filter(p=>!p.thought).map(p=>p.text||"").join("").trim();
  if(!reply) throw Object.assign(new Error("No AI response"),{statusCode:502});
  return reply.slice(0,8000);
}
module.exports={generateReply};
