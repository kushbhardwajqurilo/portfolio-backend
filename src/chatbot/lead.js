const { randomUUID } = require("node:crypto");
const fields = {
  name: 100, email: 254, phone: 32, company: 150, jobRole: 150,
  location: 150, projectType: 100, projectDetails: 2000,
  budget: 100, timeline: 100, details: 1000,
};
const declaration = {
  name: "prepare_lead",
  description: "Prepare a review-only recruitment or client enquiry from explicitly supplied visitor details. Does not save a lead.",
  parameters: {
    type: "OBJECT",
    properties: {
      type: { type: "STRING", enum: ["recruiter", "client"] },
      ...Object.fromEntries(Object.keys(fields).map(k => [k, {type: "STRING"}])),
    },
    required: ["type", "name"],
  },
};
function validateLead(input) {
  if (!input || typeof input !== "object" || Array.isArray(input) ||
      !["recruiter", "client"].includes(input.type)) throw new Error("Invalid enquiry type");
  const allowed = input.type === "recruiter"
    ? ["name","email","phone","company","jobRole","location","details"]
    : ["name","email","phone","projectType","projectDetails","budget","timeline"];
  const result = { type: input.type };
  for (const key of allowed) {
    if (input[key] === undefined || input[key] === "") continue;
    if (typeof input[key] !== "string" || input[key].trim().length > fields[key]) throw new Error("Invalid enquiry field");
    if (input[key].trim()) result[key] = input[key].trim();
  }
  const required = input.type === "recruiter" ? ["name","company","jobRole","location"] : ["name","projectType","projectDetails"];
  if (required.some(k=>!result[k]) || (!result.email && !result.phone)) throw new Error("Missing required enquiry details");
  if (result.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(result.email)) throw new Error("Invalid email");
  if (result.phone && (!/^\+?[\d ()-]+$/.test(result.phone) || result.phone.replace(/\D/g,"").length < 7 || result.phone.replace(/\D/g,"").length > 15)) throw new Error("Invalid phone");
  return result;
}
function prepareLead(call) {
  if (call?.name !== declaration.name) throw new Error("Unknown tool");
  return { draftId: randomUUID(), details: validateLead(call.args) };
}
function consentMatches(draft, body) {
  return Boolean(draft && body?.consent === true && typeof body.draftId === "string" && draft.draftId === body.draftId);
}
function summary(draft) {
  return "Please review your enquiry before submitting:\n" +
    Object.entries(draft.details).map(([k,v])=>k+": "+v).join("\n") +
    "\nConfirm only if you agree to save these details so Kush can contact you.";
}
module.exports = { declaration, validateLead, prepareLead, consentMatches, summary };
