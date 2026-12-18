require("dotenv").config();
const app = require("../app");
const connectDB = require("../src/db");

// Delegate DB readiness to Express so CORS and safe errors apply to failed
// connections as well. connectDB deduplicates concurrent cold starts.
app.locals.ensureDatabase=connectDB;
module.exports=app;
