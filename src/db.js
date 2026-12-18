require("dotenv").config();
const mongoose = require("mongoose");
const dns = require("node:dns");
let pending;
async function connectDB(){
  if(mongoose.connection.readyState===1)return;
  if(!pending)pending=(async()=>{
    if(process.env.MONGODB_DNS_SERVERS?.trim()){
      dns.setServers(process.env.MONGODB_DNS_SERVERS.split(",").map(s=>s.trim()).filter(Boolean));
    }
    await mongoose.connect(process.env.DB_URI,{serverSelectionTimeoutMS:10000});
    console.log("Database connected");
  })();
  try{await pending;}catch(err){console.error("Database connection failed:",err.name);throw new Error("Database connection failed");}finally{pending=undefined;}
}
module.exports=connectDB;
