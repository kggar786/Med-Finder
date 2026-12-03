require("dotenv").config();

const express = require("express");
const path = require("path");
const { Pool } = require("pg");

const app = express();
const PORT = Number(process.env.PORT) || 3000;

if (!process.env.DATABASE_URL) {
  console.error("DATABASE_URL is missing. Copy .env.example to .env and configure it.");
  process.exit(1);
}

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  // Keep SSL disabled for a local PostgreSQL installation.
  // Configure SSL explicitly if deploying to a hosted database.
});

app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));

app.get("/api/health", async (_req, res) => {
  try {
    await pool.query("SELECT 1");
    res.json({ ok: true, service: "MedFinder API", database: "connected" });
  } catch (error) {
    console.error("Health check failed:", error.message);
    res.status(503).json({ ok: false, service: "MedFinder API", database: "disconnected" });
  }
});

app.get("/api/categories", async (_req, res) => {
  try {
    const result = await pool.query(`
      SELECT category, COUNT(*)::int AS medicine_count
      FROM medicines
      WHERE category IS NOT NULL AND BTRIM(category) <> ''
      GROUP BY category
      ORDER BY category
    `);
    res.json(result.rows);
  } catch (error) {
    console.error("Categories error:", error.message);
    res.status(500).json({ error: "Could not load categories." });
  }
});

app.get("/api/medicines", async (req, res) => {
  const q = String(req.query.q || "").trim().slice(0, 100);
  const category = String(req.query.category || "").trim().slice(0, 80);
  const limit = Math.min(Math.max(Number.parseInt(req.query.limit, 10) || 30, 1), 100);

  try {
    const params = [];
    const conditions = [];

    if (q) {
      params.push(`%${q}%`);
      conditions.push(`(
        medicine_name ILIKE $${params.length}
        OR COALESCE(brand_name, '') ILIKE $${params.length}
        OR COALESCE(composition, '') ILIKE $${params.length}
      )`);
    }

    if (category) {
      params.push(category);
      conditions.push(`category = $${params.length}`);
    }

    params.push(limit);
    const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";

    const countParams = params.slice(0, -1);
    const countResult = await pool.query(`
      SELECT COUNT(*)::int AS total
      FROM medicines
      ${where}
    `, countParams);

    const result = await pool.query(`
      SELECT medicine_id, medicine_name, brand_name, composition, strength,
             dosage_form, category, uses, description, mrp
      FROM medicines
      ${where}
      ORDER BY medicine_name ASC
      LIMIT $${params.length}
    `, params);

    res.json({ count: countResult.rows[0].total, medicines: result.rows });
  } catch (error) {
    console.error("Medicine search error:", error.message);
    res.status(500).json({ error: "Could not search medicines." });
  }
});

app.get("/api/medicines/:id", async (req, res) => {
  const id = Number.parseInt(req.params.id, 10);
  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ error: "Invalid medicine ID." });
  }

  try {
    const result = await pool.query(`
      SELECT medicine_id, medicine_name, brand_name, composition, strength,
             dosage_form, category, uses, description, mrp
      FROM medicines
      WHERE medicine_id = $1
    `, [id]);

    if (!result.rowCount) return res.status(404).json({ error: "Medicine not found." });
    res.json(result.rows[0]);
  } catch (error) {
    console.error("Medicine detail error:", error.message);
    res.status(500).json({ error: "Could not load medicine details." });
  }
});

app.get("/api/medicines/:id/prices", async (req, res) => {
  const id = Number.parseInt(req.params.id, 10);
  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ error: "Invalid medicine ID." });
  }

  try {
    const result = await pool.query(`
      SELECT
        p.pharmacy_id,
        p.pharmacy_name,
        p.branch_name,
        p.address,
        p.phone,
        p.city,
        mp.mrp,
        mp.discount_percent,
        mp.selling_price,
        mp.updated_at
      FROM medicine_prices mp
      JOIN pharmacies p ON p.pharmacy_id = mp.pharmacy_id
      WHERE mp.medicine_id = $1
      ORDER BY mp.selling_price ASC, p.pharmacy_name ASC
    `, [id]);

    res.json({ count: result.rowCount, prices: result.rows, priceDataType: "demo" });
  } catch (error) {
    console.error("Price comparison error:", error.message);
    res.status(500).json({ error: "Could not load pharmacy prices." });
  }
});

app.get("/api/pharmacies", async (_req, res) => {
  try {
    const result = await pool.query(`
      SELECT pharmacy_id, pharmacy_name, branch_name, address, phone, city
      FROM pharmacies
      ORDER BY pharmacy_name ASC
    `);
    res.json(result.rows);
  } catch (error) {
    console.error("Pharmacies error:", error.message);
    res.status(500).json({ error: "Could not load pharmacies." });
  }
});

// Send the single-page frontend for the root route.
app.get("/", (_req, res) => {
  res.sendFile(path.join(__dirname, "public", "index.html"));
});

app.use((err, _req, res, _next) => {
  console.error("Unhandled server error:", err);
  res.status(500).json({ error: "Unexpected server error." });
});

const server = app.listen(PORT, () => {
  console.log(`MedFinder running at http://localhost:${PORT}`);
});

async function shutdown() {
  console.log("Shutting down MedFinder...");
  server.close(async () => {
    await pool.end();
    process.exit(0);
  });
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
