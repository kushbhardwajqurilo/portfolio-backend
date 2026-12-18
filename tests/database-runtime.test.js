const test=require("node:test"),assert=require("node:assert/strict");
const {databaseErrorInfo}=require("../src/db");
const app=require("../app");
test("database diagnostics expose only fixed category/code, never connection details",()=>{
 const err=Object.assign(new Error("bad auth : authentication failed mongodb+srv://user:secret@cluster.example"),{name:"MongoServerError",code:8000});
 const info=databaseErrorInfo(err);
 assert.deepEqual(info,{kind:"MongoServerError",code:8000,category:"authentication"});
 assert.doesNotMatch(JSON.stringify(info),/secret|cluster|mongodb\+srv/);
 assert.equal(databaseErrorInfo({code:"DB_URI_MISSING"}).category,"missing_uri");
 assert.equal(databaseErrorInfo({name:"MongoServerSelectionError",message:"querySrv ECONNREFUSED"}).category,"dns");
});
test("database unavailability returns CORS-enabled 503 and preflight still works",async t=>{
 app.locals.ensureDatabase=async()=>{throw new Error("database down");};
 t.after(()=>delete app.locals.ensureDatabase);
 const server=app.listen(0,"127.0.0.1");await new Promise(r=>server.once("listening",r));t.after(()=>new Promise(r=>server.close(r)));
 const base="http://127.0.0.1:"+server.address().port;
 const r=await fetch(base+"/api/chatbot/health",{headers:{Origin:"https://iamkush.in"}});
 assert.equal(r.status,503);assert.equal(r.headers.get("access-control-allow-origin"),"https://iamkush.in");
 assert.deepEqual(await r.json(),{success:false,message:"Database temporarily unavailable"});
 const pre=await fetch(base+"/visitor/visitor-message",{method:"OPTIONS",headers:{Origin:"https://iamkush.in"}});
 assert.equal(pre.status,204);
});
