const prompt = require("./prompt");
const { declaration, prepareLead, summary } = require("./lead");
const failure = (message,statusCode) => Object.assign(new Error(message),{statusCode});
function safeLog(event, status) {
  // No upstream body, query, prompt, token, key or visitor information in logs.
  console.error("[chatbot]", event, Number.isInteger(status) ? status : "");
}
async function* parseSSE(body) {
  const decoder = new TextDecoder();
  let buffer = "";
  for await (const chunk of body) {
    buffer += decoder.decode(chunk,{stream:true});
    if (buffer.length > 1000000) throw failure("Invalid AI stream",502);
    let match;
    while ((match = /\r?\n\r?\n/.exec(buffer))) {
      const frame = buffer.slice(0,match.index);
      buffer = buffer.slice(match.index+match[0].length);
      const data = frame.split(/\r?\n/).filter(l=>l.startsWith("data:")).map(l=>l.slice(5).trimStart()).join("\n");
      if (data && data !== "[DONE]") yield JSON.parse(data);
    }
  }
  buffer += decoder.decode();
  if (buffer.trim()) throw failure("Incomplete AI stream",502);
}
async function generateTurn(history, {request=globalThis.fetch, onChunk, signal, reserve=async()=>true}={}) {
  const key=process.env.GEMINI_API_KEY;
  const model=process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
  if (!key || !/^[a-zA-Z0-9._-]+$/.test(model)) throw failure("AI unavailable",503);
  const contents=history.map(m=>({role:m.role,parts:[{text:m.text}]}));
  const timeout=AbortSignal.timeout(25000);
  const abort=signal ? AbortSignal.any([signal,timeout]) : timeout;
  async function call(stream, toolsEnabled) {
    if (!await reserve()) throw failure("AI quota reached",429);
    const response=await request("https://generativelanguage.googleapis.com/v1beta/models/"+model+(stream?":streamGenerateContent?alt=sse":":generateContent"),{
      method:"POST",headers:{"Content-Type":"application/json","x-goog-api-key":key},
      signal:abort,body:JSON.stringify({systemInstruction:{parts:[{text:prompt}]},contents,
        ...(toolsEnabled?{tools:[{functionDeclarations:[declaration]}]}:{}),
        generationConfig:{maxOutputTokens:1024,temperature:0.5}})
    });
    if(!response.ok){
      safeLog("provider_http_error",response.status);
      throw failure("AI temporarily unavailable",response.status===429?429:503);
    }
    return response;
  }
  try {
    // Stream ordinary text and tool calls directly from Gemini. A tool may only prepare
    // a draft; no model output can authorize persistence.
    const response=await call(Boolean(onChunk),true);
    const packets=onChunk ? parseSSE(response.body) : [await response.json()];
    let reply="", parts=[], finish;
    for await (const packet of packets) {
      const candidate=packet.candidates?.[0];
      if(candidate?.finishReason) finish=candidate.finishReason;
      for(const part of candidate?.content?.parts || []) {
        parts.push(part);
        if(!part.thought && typeof part.text==="string"){
          const delta=part.text.slice(0,8000-reply.length);
          reply+=delta;
          // Client replaces any provisional text with authoritative done.reply.
          if(delta && onChunk) await onChunk(delta);
        }
      }
    }
    if(onChunk && !finish) throw failure("Incomplete AI stream",502);
    if(finish && !["STOP","MAX_TOKENS"].includes(finish)) throw failure("AI response blocked",502);
    const calls=parts.filter(p=>p.functionCall);
    if(calls.length){
      let draft;
      try { if(calls.length!==1) throw new Error("Multiple tools"); draft=prepareLead(calls[0].functionCall); }
      catch { return {reply:"Please check your enquiry details and provide the missing or invalid information. Include a valid email or phone number."}; }
      // Replay the original model parts (including opaque thought signatures) and tool result.
      contents.push({role:"model",parts},{role:"user",parts:[{functionResponse:{
        name:"prepare_lead", ...(calls[0].functionCall.id?{id:calls[0].functionCall.id}:{}),
        response:{prepared:true,saved:false,confirmationRequired:true}
      }}]});
      // Complete the function-calling protocol; the server owns the final consent summary.
      // If the follow-up is unavailable the valid draft is still reviewable.
      try { const followup=await call(false,true); await followup.json(); } catch { safeLog("tool_followup_unavailable"); }
      return {reply:summary(draft),draft};
    }
    if(!reply.trim()) throw failure("No AI response",502);
    return {reply:reply.trim()};
  } catch(err) {
    if(err.statusCode) throw err;
    safeLog("provider_transport_error");
    throw failure("AI temporarily unavailable",503);
  }
}
async function generateReply(history,request=globalThis.fetch) {
  return (await generateTurn(history,{request})).reply;
}
module.exports={generateReply,generateTurn,parseSSE};
