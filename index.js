
require("dotenv").config();

const express = require("express");
const { Pool } = require("pg");
const cors = require("cors");
const Groq = require("groq-sdk");
const app = express();

app.use(cors());
app.use(express.json());


// DB connection
const pool = new Pool({
  user: "postgres",
  host: "localhost",
  database: "edgejournal",
  password: "postgres123",
  port: 5432,
});

// Groq setup
const groq = new Groq({
  apiKey: process.env.GROQ_API_KEY,
});

// Test route
app.get("/", (req, res) => {
  res.send("EdgeJournal API running");
});


// ✅ ADD TRADE (FIXED)
app.post("/trade", async (req, res) => {
  try {
    console.log("Incoming trade:", req.body);

    const { stock, entry, exit, quantity, reason } = req.body;

    if (!stock || !entry || !exit || !quantity) {
      return res.status(400).json({ error: "Missing required fields" });
    }

    const pnl = (parseFloat(exit) - parseFloat(entry)) * parseInt(quantity);

    const result = await pool.query(
      "INSERT INTO trades (stock, entry, exit, quantity, reason, pnl) VALUES ($1, $2, $3, $4, $5, $6) RETURNING *",
      [stock, entry, exit, quantity, reason, pnl]
    );

    res.json({
      message: "Trade saved",
      trade: result.rows[0],
    });

  } catch (err) {
    console.error("TRADE ERROR:", err);
    res.status(500).json({ error: err.message });
  }
});


// GET TRADES
app.get("/trades", async (req, res) => {
  try {
    const result = await pool.query("SELECT * FROM trades ORDER BY created_at DESC");
    res.json(result.rows);
  } catch (err) {
    console.error("TRADES ERROR:", err);
    res.status(500).json({ error: err.message });
  }
});


// ANALYTICS
app.get("/analytics", async (req, res) => {
  try {
    const result = await pool.query("SELECT * FROM trades");
    const trades = result.rows;

    if (trades.length === 0) {
      return res.json({ message: "No trades yet" });
    }

    const totalPnl = trades.reduce((sum, t) => sum + parseFloat(t.pnl), 0);
    const winningTrades = trades.filter(t => parseFloat(t.pnl) > 0);
    const losingTrades = trades.filter(t => parseFloat(t.pnl) < 0);
    const winRate = (winningTrades.length / trades.length) * 100;
    const biggestWin = Math.max(...trades.map(t => parseFloat(t.pnl)));
    const biggestLoss = Math.min(...trades.map(t => parseFloat(t.pnl)));

    res.json({
      totalTrades: trades.length,
      totalPnl: totalPnl.toFixed(2),
      winRate: winRate.toFixed(2) + "%",
      winningTrades: winningTrades.length,
      losingTrades: losingTrades.length,
      biggestWin,
      biggestLoss,
    });

  } catch (err) {
    console.error("ANALYTICS ERROR:", err);
    res.status(500).json({ error: err.message });
  }
});


// AI ANALYSIS
app.get("/ai-analysis", async (req, res) => {
  try {
    const result = await pool.query("SELECT * FROM trades ORDER BY created_at ASC");
    const trades = result.rows;

    if (trades.length === 0) {
      return res.json({ analysis: "No trades yet. Add some trades first." });
    }
    const enrichedTrades = trades.map(t => {
      const pnl = parseFloat(t.pnl);
    
      return {
        stock: t.stock,
        entry: parseFloat(t.entry),
        exit: parseFloat(t.exit),
        quantity: parseInt(t.quantity),
        pnl,
        result: pnl >= 0 ? "win" : "loss",
        reason: t.reason || "unknown",
        day: new Date(t.created_at).toLocaleString("en-US", { weekday: "long" })
      };
    });

    const prompt = `
You are a professional trading performance analyst.

Analyze the following structured trading data.

Focus on:
1. Behavioral mistakes (overtrading, revenge trading, inconsistency)
2. Time-based patterns (days of the week)
3. Profitability patterns (what setups work vs fail)
4. Risk management issues

Return STRICTLY in this format:

Key Mistakes:
- ...

Strengths:
- ...

Actionable Improvements:
- ...

Risk Score: X/10
Discipline Score: X/10

Data:
${JSON.stringify(enrichedTrades, null, 2)}
`;
    const completion = await groq.chat.completions.create({
      messages: [{ role: "user", content: prompt }],
      model: "llama-3.3-70b-versatile",
    });

    const analysis = completion.choices?.[0]?.message?.content || "No response";

    res.json({ analysis });

  } catch (err) {
    console.error("AI ERROR:", err);
    res.status(500).json({ error: err.message });
  }
});


// START SERVER
const PORT = process.env.PORT || 5000;

app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});