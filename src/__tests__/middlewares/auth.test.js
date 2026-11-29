const mockPrisma = {
  user: { findUnique: jest.fn() },
};

jest.mock("../../config/db", () => ({
  getClient: () => mockPrisma,
}));

process.env.JWT_SECRET = "test-secret";

const express = require("express");
const request = require("supertest");
const jwt = require("jsonwebtoken");
const authenticateToken = require("../../middlewares/auth");

const app = express();
app.get("/protected", authenticateToken, (req, res) =>
  res.json({ ok: true }),
);

const tokenFor = (id = 1) =>
  jwt.sign({ id, email: "user@test.local", name: "Test" }, process.env.JWT_SECRET);

describe("middleware authenticateToken", () => {
  beforeEach(() => jest.clearAllMocks());

  it("rechaza una petición sin token", async () => {
    const res = await request(app).get("/protected");
    expect(res.status).toBe(401);
  });

  it("acepta un token emitido después del último cambio de contraseña", async () => {
    mockPrisma.user.findUnique.mockResolvedValue({
      passwordChangedAt: new Date(Date.now() - 60_000),
    });

    const res = await request(app)
      .get("/protected")
      .set("Authorization", `Bearer ${tokenFor()}`);

    expect(res.status).toBe(200);
  });

  it("acepta el token si la contraseña nunca se cambió", async () => {
    mockPrisma.user.findUnique.mockResolvedValue({ passwordChangedAt: null });

    const res = await request(app)
      .get("/protected")
      .set("Authorization", `Bearer ${tokenFor()}`);

    expect(res.status).toBe(200);
  });

  it("invalida los tokens emitidos antes del cambio de contraseña", async () => {
    mockPrisma.user.findUnique.mockResolvedValue({
      passwordChangedAt: new Date(Date.now() + 60_000),
    });

    const res = await request(app)
      .get("/protected")
      .set("Authorization", `Bearer ${tokenFor()}`);

    expect(res.status).toBe(401);
  });

  it("acepta el token emitido en el mismo segundo del cambio", async () => {
    mockPrisma.user.findUnique.mockResolvedValue({
      passwordChangedAt: new Date(),
    });

    const res = await request(app)
      .get("/protected")
      .set("Authorization", `Bearer ${tokenFor()}`);

    expect(res.status).toBe(200);
  });

  it("rechaza el token si el usuario ya no existe", async () => {
    mockPrisma.user.findUnique.mockResolvedValue(null);

    const res = await request(app)
      .get("/protected")
      .set("Authorization", `Bearer ${tokenFor()}`);

    expect(res.status).toBe(401);
  });
});
