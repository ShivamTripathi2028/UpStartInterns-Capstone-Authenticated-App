require("dotenv").config();

const express = require("express");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const cookieParser = require("cookie-parser");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const { Pool } = require("pg");
const path = require("path");

const app = express();
const PORT = process.env.PORT || 3000;

if (!process.env.DATABASE_URL || !process.env.JWT_SECRET) {
  throw new Error("DATABASE_URL and JWT_SECRET are required in .env");
}

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false }
});

app.use(helmet());
app.use(express.json({ limit: "10kb" }));
app.use(cookieParser());
app.use(express.static(path.join(__dirname, "public")));

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: "draft-7",
  legacyHeaders: false
});

function asyncHandler(fn) {
  return (req, res, next) =>
    Promise.resolve(fn(req, res, next)).catch(next);
}

function createToken(user) {
  return jwt.sign(
    { id: user.id, email: user.email },
    process.env.JWT_SECRET,
    { expiresIn: "1d" }
  );
}

function setAuthCookie(res, token) {
  res.cookie("token", token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    maxAge: 24 * 60 * 60 * 1000
  });
}

function authenticate(req, res, next) {
  const token = req.cookies.token;

  if (!token) {
    return res.status(401).json({ message: "Please login first." });
  }

  try {
    req.user = jwt.verify(token, process.env.JWT_SECRET);
    next();
  } catch {
    return res.status(401).json({ message: "Invalid or expired session." });
  }
}

app.get("/api/health", (req, res) => {
  res.json({ status: "OK" });
});

app.post("/api/auth/register", authLimiter, asyncHandler(async (req, res) => {
  const { name, email, password } = req.body;

  if (!name || !email || !password || typeof name !== "string" ||
      typeof email !== "string" || typeof password !== "string") {
    return res.status(400).json({ message: "All fields are required." });
  }

  if (name.trim().length > 100 || password.length < 8 ||
      Buffer.byteLength(password, "utf8") > 72) {
    return res.status(400).json({ message: "Check name or password length. Password must be 8–72 bytes." });
  }

  const normalizedEmail = email.trim().toLowerCase();

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
    return res.status(400).json({ message: "Enter a valid email." });
  }

  const passwordHash = await bcrypt.hash(password, 12);

  try {
    const result = await pool.query(
      "INSERT INTO users (name, email, password_hash) VALUES ($1, $2, $3) RETURNING id, name, email",
      [name.trim(), normalizedEmail, passwordHash]
    );

    const user = result.rows[0];
    setAuthCookie(res, createToken(user));

    res.status(201).json({ user });
  } catch (error) {
    if (error.code === "23505") {
      return res.status(409).json({ message: "Email is already registered." });
    }
    throw error;
  }
}));

app.post("/api/auth/login", authLimiter, asyncHandler(async (req, res) => {
  const { email, password } = req.body;

  if (typeof email !== "string" || typeof password !== "string") {
    return res.status(400).json({ message: "Email and password are required." });
  }

  const result = await pool.query(
    "SELECT id, name, email, password_hash FROM users WHERE email = $1",
    [email.trim().toLowerCase()]
  );

  const user = result.rows[0];

  if (!user || !(await bcrypt.compare(password, user.password_hash))) {
    return res.status(401).json({ message: "Invalid email or password." });
  }

  setAuthCookie(res, createToken(user));
  res.json({ user: { id: user.id, name: user.name, email: user.email } });
}));

app.get("/api/auth/me", authenticate, asyncHandler(async (req, res) => {
  const result = await pool.query(
    "SELECT id, name, email FROM users WHERE id = $1",
    [req.user.id]
  );

  if (!result.rows[0]) {
    return res.status(401).json({ message: "User not found." });
  }

  res.json({ user: result.rows[0] });
}));

app.post("/api/auth/logout", (req, res) => {
  res.clearCookie("token", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax"
  });
  res.json({ message: "Logged out successfully." });
});

app.get("/api/tasks", authenticate, asyncHandler(async (req, res) => {
  const result = await pool.query(
    "SELECT id, title, description, completed, created_at FROM tasks WHERE user_id = $1 ORDER BY created_at DESC",
    [req.user.id]
  );
  res.json({ tasks: result.rows });
}));

app.post("/api/tasks", authenticate, asyncHandler(async (req, res) => {
  const { title, description = "" } = req.body;

  if (typeof title !== "string" || !title.trim() ||
      title.trim().length > 150 || typeof description !== "string" ||
      description.length > 2000) {
    return res.status(400).json({ message: "Enter a valid task title and description." });
  }

  const result = await pool.query(
    "INSERT INTO tasks (user_id, title, description) VALUES ($1, $2, $3) RETURNING id, title, description, completed, created_at",
    [req.user.id, title.trim(), description]
  );

  res.status(201).json({ task: result.rows[0] });
}));

app.put("/api/tasks/:id", authenticate, asyncHandler(async (req, res) => {
  const { title, description, completed } = req.body;

  if (!/^\d+$/.test(req.params.id) ||
      typeof title !== "string" || !title.trim() ||
      title.trim().length > 150 ||
      typeof description !== "string" ||
      description.length > 2000 ||
      typeof completed !== "boolean") {
    return res.status(400).json({ message: "Invalid task details." });
  }

  const result = await pool.query(
    "UPDATE tasks SET title = $1, description = $2, completed = $3, updated_at = NOW() WHERE id = $4 AND user_id = $5 RETURNING id, title, description, completed, created_at",
    [title.trim(), description, completed, req.params.id, req.user.id]
  );

  if (!result.rows[0]) {
    return res.status(404).json({ message: "Task not found." });
  }

  res.json({ task: result.rows[0] });
}));

app.delete("/api/tasks/:id", authenticate, asyncHandler(async (req, res) => {
  if (!/^\d+$/.test(req.params.id)) {
    return res.status(400).json({ message: "Invalid task ID." });
  }

  const result = await pool.query(
    "DELETE FROM tasks WHERE id = $1 AND user_id = $2 RETURNING id",
    [req.params.id, req.user.id]
  );

  if (!result.rows[0]) {
    return res.status(404).json({ message: "Task not found." });
  }

  res.json({ message: "Task deleted." });
}));

app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ message: "Internal server error." });
});

async function startServer() {
  await pool.query("SELECT 1");
  app.listen(PORT, () => {
   console.log(`Server running at http://localhost:${PORT}`);
  });
}

startServer().catch(error => {
  console.error("Startup failed:", error.message);
  process.exit(1);
});