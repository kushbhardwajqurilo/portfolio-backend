const {Lead}=require("./model");
// Optional, best-effort notification. No visitor details in email or logs.
// Atomic claim prevents duplicate emails on repeated confirmation.
async function notifyLead(id,request=globalThis.fetch){
 const {BREVO_API_KEY:key,BREVO_MAIL:sender,CHATBOT_LEAD_NOTIFY_EMAIL:recipient}=process.env;
 if(!key||!sender||!recipient)return;
 try{
  const claim=await Lead.updateOne({_id:id,notificationAttemptedAt:null},{$set:{notificationAttemptedAt:new Date(),notificationStatus:"pending"}});
  if(!claim.modifiedCount)return;
  let status="failed";
  try{
   const res=await request("https://api.brevo.com/v3/smtp/email",{
    method:"POST",headers:{"api-key":key,"Content-Type":"application/json"},signal:AbortSignal.timeout(5000),
    body:JSON.stringify({sender:{email:sender,name:"Portfolio assistant"},to:[{email:recipient}],subject:"New confirmed portfolio enquiry",textContent:"A visitor has confirmed a new enquiry. Sign in to your portfolio chatbot admin dashboard to review it."})
   });
   if(res.ok)status="sent";
  }catch{/* no sensitive upstream response in logs */}
  await Lead.updateOne({_id:id},{$set:{notificationStatus:status}});
  if(status==="failed")console.error("[chatbot] lead email notification failed");
 }catch{console.error("[chatbot] lead notification state update failed");}
}
module.exports={notifyLead};
