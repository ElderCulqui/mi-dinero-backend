const jwt = require("jsonwebtoken");
const db = require("@/config/db");

async function isTokenStillValid(payload) {
  const user = await db.getClient().user.findUnique({
    where: { id: payload.id },
    select: { passwordChangedAt: true },
  });

  if (!user) return false;
  if (!user.passwordChangedAt || !payload.iat) return true;

  // `iat` se trunca a segundos: un token emitido en el mismo segundo del
  // cambio debe seguir siendo válido (el usuario acaba de iniciar sesión).
  const changedAtSeconds = Math.floor(
    user.passwordChangedAt.getTime() / 1000,
  );

  return payload.iat >= changedAtSeconds;
}

function authenticateToken(req, res, next) {
  const token = req.header("Authorization")?.split(" ")[1];

  if (!token) return res.status(401).json({ error: "Access token is missing" });

  jwt.verify(token, process.env.JWT_SECRET, (err, user) => {
    if (err) return res.status(403).json({ error: "Invalid access token" });

    isTokenStillValid(user)
      .then((valid) => {
        if (!valid) {
          return res
            .status(401)
            .json({ error: "La sesión expiró, inicia sesión de nuevo" });
        }

        req.user = user;
        next();
      })
      .catch(next);
  });
}

module.exports = authenticateToken;
