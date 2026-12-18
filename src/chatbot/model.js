const mongoose = require("mongoose");
const message = new mongoose.Schema({role:{type:String,enum:["user","model"],required:true},text:{type:String,required:true,maxlength:8000}}, {_id:false});
const session = new mongoose.Schema({
  tokenHash:{type:String,required:true,unique:true},history:{type:[message],default:[]},
  expiresAt:{type:Date,required:true},lock:{type:String,default:null},lockUntil:Date,
  draft:{type:mongoose.Schema.Types.Mixed,default:null}
},{timestamps:true});
session.index({expiresAt:1},{expireAfterSeconds:0});
const quota = new mongoose.Schema({_id:String,count:{type:Number,default:0},expiresAt:Date});
quota.index({expiresAt:1},{expireAfterSeconds:0});
const lead = new mongoose.Schema({
  _id:String,sessionId:{type:mongoose.Schema.Types.ObjectId,required:true,index:true},
  details:{type:mongoose.Schema.Types.Mixed,required:true},
  notificationStatus:{type:String,enum:["pending","sent","failed"]},notificationAttemptedAt:Date,
  consentAt:{type:Date,required:true},status:{type:String,enum:["new","contacted","closed"],default:"new"},
  expiresAt:{type:Date,required:true}
},{timestamps:true});
lead.index({expiresAt:1},{expireAfterSeconds:0});
const adminSession = new mongoose.Schema({tokenHash:{type:String,required:true,unique:true},expiresAt:{type:Date,required:true},credentialVersion:{type:String,required:true}},{timestamps:true});
adminSession.index({expiresAt:1},{expireAfterSeconds:0});
lead.index({status:1,createdAt:-1});
lead.index({"details.type":1,createdAt:-1});
module.exports={
  AdminSession:mongoose.models.PortfolioChatAdminSession||mongoose.model("PortfolioChatAdminSession",adminSession),
  Session:mongoose.models.PortfolioChatSession||mongoose.model("PortfolioChatSession",session),
  Quota:mongoose.models.PortfolioChatQuota||mongoose.model("PortfolioChatQuota",quota),
  Lead:mongoose.models.PortfolioChatLead||mongoose.model("PortfolioChatLead",lead)
};
