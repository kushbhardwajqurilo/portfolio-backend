const { sendEmailFromBravo } = require("./brevo.config");
const { notifyVisitorMessage } = require("./chatbot/notify");
const { quota, ipKey } = require("./chatbot/quota");
const { visitorRecorModel, vistorModel } = require("./visitorMessageModel");
exports.trackVisitor = async (req, res) => {
  try {
    // Trust only Express's configured proxy topology. Do not persist raw IPs
    // or send them to a third-party geolocation service.
    const ip = ipKey(req);
    if (!ip) return res.status(200).json({ success: true, message: "Visitor tracking disabled" });
    if (!await quota("tracking:global", 500, 3600000)) {
      return res.status(429).json({ success: false, message: "Try again later" });
    }
    await visitorRecorModel.updateOne({ ip }, { $setOnInsert: { ip } }, { upsert: true });
    return res.status(200).json({ success: true, message: "Visitor tracked successfully" });
  } catch (error) {
    if (error?.code === 11000) return res.status(200).json({ success: true, message: "Visitor tracked successfully" });
    console.error("[portfolio] visitor tracking failed");
    return res.status(500).json({ success: false, message: "Visitor tracking unavailable" });
  }
};
exports.vistorMessage = async (req, res) => {
  try {
    const limits = { name: 120, email: 254, subject: 200, message: 5000 };
    const details = {};
    for (const [field, max] of Object.entries(limits)) {
      const value = req.body?.[field];
      if (typeof value !== "string" || !value.trim() || value.trim().length > max) {
        return res.status(400).json({ success: false, message: `Invalid ${field}` });
      }
      details[field] = value.trim();
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(details.email)) {
      return res.status(400).json({ success: false, message: "Invalid email" });
    }
    // This public endpoint can trigger two emails. Limit abuse before saving.
    const ip = ipKey(req);
    if ((ip && !await quota("contact:ip:" + ip, 5, 900000)) ||
        !await quota("contact:global", 50, 3600000)) {
      return res.status(429).json({ success: false, message: "Too many messages. Try again later." });
    }
    const visitMessage = await vistorModel.create(details);
    // Only after successful persistence; independent best-effort email attempts.
    await Promise.all([
      notifyVisitorMessage(visitMessage._id),
      sendEmailFromBravo(details.name, details.email),
    ]);
    return res.status(200).json({
      success: true,
      message: "Message sent successfully! I'll get back to you soon.",
    });
  } catch {
    console.error("[portfolio] contact message request failed");
    return res.status(500).json({ success: false, message: "Unable to save message. Please try again." });
  }
};
