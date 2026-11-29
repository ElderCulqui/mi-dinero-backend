const db = require("../config/db");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const { normalizeTimeZone } = require("@/helpers/timezone");
const prisma = db.getClient();

const BCRYPT_ROUNDS = 12;

const register = async (email, password, name, timezone) => {
  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) throw new Error("Email ya registrado");

  const hashedPassword = await bcrypt.hash(password, BCRYPT_ROUNDS);
  const normalizedTimezone = normalizeTimeZone(timezone);
  const newUser = await prisma.user.create({
    data: { email, password: hashedPassword, name, timezone: normalizedTimezone },
  });

  return {
    id: newUser.id,
    email: newUser.email,
    name: newUser.name,
    timezone: newUser.timezone,
  };
};

const login = async (email, password, timezone) => {
  const user = await prisma.user.findUnique({ where: { email } });
  if (!user) throw new Error("Invalid email or password");

  const isPasswordValid = await bcrypt.compare(password, user.password);
  if (!isPasswordValid) throw new Error("Invalid email or password");

  const normalizedTimezone = normalizeTimeZone(timezone);
  const timezoneChanged =
    timezone !== undefined && normalizedTimezone !== user.timezone;

  if (timezoneChanged) {
    await prisma.user.update({
      where: { id: user.id },
      data: { timezone: normalizedTimezone },
    });
    user.timezone = normalizedTimezone;
  }

  const token = jwt.sign(
    { id: user.id, email: user.email, name: user.name },
    process.env.JWT_SECRET,
    { expiresIn: "2h" },
  );

  return {
    token: token,
    user: {
      id: user.id,
      email: user.email,
      name: user.name,
      timezone: user.timezone,
    },
  };
};

const changePassword = async (userId, currentPassword, newPassword) => {
  const user = await prisma.user.findUnique({ where: { id: Number(userId) } });
  if (!user) {
    throw Object.assign(new Error("Usuario no encontrado"), {
      statusCode: 404,
    });
  }

  const isCurrentValid = await bcrypt.compare(currentPassword, user.password);
  if (!isCurrentValid) {
    throw Object.assign(new Error("La contraseña actual no es correcta"), {
      statusCode: 400,
    });
  }

  if (currentPassword === newPassword) {
    throw Object.assign(
      new Error("La nueva contraseña debe ser distinta de la actual"),
      { statusCode: 400 },
    );
  }

  const password = await bcrypt.hash(newPassword, BCRYPT_ROUNDS);
  const passwordChangedAt = new Date();

  await prisma.user.update({
    where: { id: user.id },
    data: { password, passwordChangedAt },
  });

  return { passwordChangedAt };
};

module.exports = { register, login, changePassword };
