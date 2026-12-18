const mongoose = require("mongoose");
const message = new mongoose.Schema({role:{type:String,enum:["user","model"],required:true},text:{type:String,required:true,maxlength:8000}}, {_id:false});
const session = new mongoose.Schema({tokenHash:{type:String,required:true,unique:true},history:{type:[message],default:[]},expiresAt:{type:Date,required:true},lock:{type:String,default:null},lockUntil:Date},{timestamps:true});
session.index({expiresAt:1},{expireAfterSeconds:0});
const quota = new mongoose.Schema({_id:String,count:{type:Number,default:0},expiresAt:Date});
quota.index({expiresAt:1},{expireAfterSeconds:0});
module.exports={Session:mongoose.model("PortfolioChatSession",session),Quota:mongoose.model("PortfolioChatQuota",quota)};
