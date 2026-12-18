const {Lead}=require("./model");
const {vistorModel}=require("../visitorMessageModel");
const {sendBrevoEmail}=require("../brevo.config");

// Only notify the configured owner, never an address selected by the visitor or AI.
// Atomic claim prevents duplicate attempts for an already saved record.
async function notifyOwner(Model,id,subject,textContent,request){
  const recipient=(process.env.PORTFOLIO_NOTIFY_EMAIL||process.env.CHATBOT_LEAD_NOTIFY_EMAIL||"").trim();
  if(!process.env.BREVO_API_KEY||!process.env.BREVO_MAIL||!recipient)return;
  try{
    const claim=await Model.updateOne({_id:id,notificationAttemptedAt:null},{$set:{notificationAttemptedAt:new Date(),notificationStatus:"pending"}});
    if(!claim.modifiedCount)return;
    const sent=await sendBrevoEmail({to:[{email:recipient}],subject,textContent},request);
    await Model.updateOne({_id:id},{$set:{notificationStatus:sent?"sent":"failed"}});
    if(!sent)console.error("[portfolio] owner email notification failed");
  }catch{console.error("[portfolio] notification state update failed");}
}
async function notifyLead(id,request=globalThis.fetch){
  return notifyOwner(Lead,id,"New confirmed portfolio enquiry","A visitor has confirmed a new enquiry. Sign in to your portfolio chatbot admin dashboard to review it.",request);
}
async function notifyVisitorMessage(id,request=globalThis.fetch){
  return notifyOwner(vistorModel,id,"New portfolio visitor message","A visitor has sent a new contact form message. Sign in to your portfolio admin dashboard and open Visitor Messages to review it.",request);
}
module.exports={notifyLead,notifyVisitorMessage};
