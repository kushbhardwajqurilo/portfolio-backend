const { sendEmailFromBravo } = require("./brevo.config");
const { notifyVisitorMessage } = require("./chatbot/notify");
const { quota, ipKey } = require("./chatbot/quota");
const { visitorRecorModel, vistorModel } = require("./visitorMessageModel");
exports.trackVisitor = async (req, res) => {
  try {
    console.log("📡 Tracking visitor...");

    // Get visitor IP safely
    const ip =
      (req.headers["x-forwarded-for"] || "").split(",")[0].trim() ||
      req.socket.remoteAddress;

    if (!ip) {
      return res.status(400).json({ success: false, message: "IP not found" });
    }

    // Check if visitor already exists
    const existingVisitor = await visitorRecorModel.findOne({ ip });
    if (existingVisitor) {
      console.log("⚠️ Visitor already tracked:", ip);
      return res.status(200).json({
        success: true,
        message: "Visitor already tracked",
        data: existingVisitor,
      });
    }

    // Get location from IP
    let location = {};
    try {
      const response = await axios.get(`http://ip-api.com/json/${ip}`);

      location = {
        country: response.data.country || "Unknown",
        region: response.data.regionName || "Unknown",
        city: response.data.city || "Unknown",
      };
    } catch (err) {
      console.log("🌍 Could not get location", err.message);
      location = { country: "Unknown", region: "Unknown", city: "Unknown" };
    }

    // Save new visitor
    const visitor = await visitorRecorModel.create({
      ip,
      ...location,
    });

    console.log("✅ New visitor added:", ip, location);

    return res.status(200).json({
      success: true,
      message: "Visitor tracked successfully",
      data: visitor,
    });
  } catch (error) {
    console.error("❌ Visitor tracking error:", error);
    return res.status(500).json({ success: false, message: error.message });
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
