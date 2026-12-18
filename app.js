const express = require("express");
const router = require("./src/router");

const app = express();
app.disable("x-powered-by");
// Only configure this behind a verified reverse-proxy topology.
const proxyHops=process.env.CHATBOT_TRUST_PROXY_HOPS;
if (/^[1-9][0-9]?$/.test(proxyHops||"")) app.set("trust proxy",Number(proxyHops));

const allowedOrigins = new Set([
  "https://my-portfolio-two-gamma-22.vercel.app",
  "https://iamkush.in",
  "https://www.iamkush.in",
  ...(process.env.NODE_ENV === "production" ? [] : ["http://localhost:5173", "http://127.0.0.1:5173"]),
  ...(process.env.PORTFOLIO_ALLOWED_ORIGINS || "").split(",").map(s=>s.trim()).filter(Boolean),
]);

app.use((req, res, next) => {
  const origin = req.headers.origin;
  res.vary("Origin");
  res.set({"X-Content-Type-Options":"nosniff","X-Frame-Options":"DENY","Referrer-Policy":"no-referrer","Cache-Control":"no-store"});
  if (origin && !allowedOrigins.has(origin)) return res.status(403).json({success:false,message:"Origin not allowed"});
  if (origin) res.setHeader("Access-Control-Allow-Origin", origin);
  res.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS,PUT,DELETE");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
  if (req.method === "OPTIONS") return res.status(204).end();
  next();
});

app.use(async (req,res,next)=>{
  if(!req.app.locals.ensureDatabase)return next();
  try{await req.app.locals.ensureDatabase();next();}
  catch{return res.status(503).json({success:false,message:"Database temporarily unavailable"});}
});

app.use(express.json({limit:"32kb"}));
app.use(express.urlencoded({extended:false,limit:"32kb",parameterLimit:20}));
app.use("/visitor", router);
app.use("/api/chatbot/admin", require("./src/chatbot/admin"));
app.use("/api/chatbot", (req,res,next)=>{res.set("Cache-Control","no-store");next();}, require("./src/chatbot/routes"));

// simple browser UI
app.get("/", (req, res) => {
  res.send(`<html><body style="display:flex;justify-content:center;align-items:center;height:100vh;background:linear-gradient(135deg,#667eea,#764ba2);color:#fff;font-family:sans-serif">
              <div><h1>🚀 Portfolio Server Running</h1>
              <p>Your backend is live on Vercel.</p></div>
            </body></html>`);
});

app.use((err, req, res, next)=>{
  if(res.headersSent)return next(err);
  const status=err.status===413?413:err.status===400?400:500;
  res.status(status).json({success:false,message:status===413?"Request too large":status===400?"Invalid request":"Request failed"});
});
module.exports = app;

