// Shared transactional email transport. No provider response or visitor data in logs.
async function sendBrevoEmail(payload,request=globalThis.fetch){
  const key=process.env.BREVO_API_KEY, sender=process.env.BREVO_MAIL;
  if(!key||!sender)return false;
  try{
    const response=await request("https://api.brevo.com/v3/smtp/email",{
      method:"POST",
      headers:{"api-key":key,"Content-Type":"application/json"},
      signal:AbortSignal.timeout(5000),
      body:JSON.stringify({...payload,sender:{email:sender,name:"Kush Bhardwaj"}})
    });
    return response.ok;
  }catch{return false;}
}

// Preserve the existing contact-form acknowledgement template.
async function sendEmailFromBravo(name,email,request=globalThis.fetch){
  return sendBrevoEmail({to:[{email}],templateId:1,params:{FIRSTNAME:name,year:new Date().getFullYear()}},request);
}
module.exports={sendBrevoEmail,sendEmailFromBravo};
