const service = require("../services/authService");

const register = async (req, res) => {
  try {
    const { email, password, name, timezone } = req.body;
    const user = await service.register(email, password, name, timezone);
    return res.status(201).json(user);
  } catch (error) {
    const status = error.message.includes("ya registrado") ? 409 : 400;
    res.status(status).json({ error: error.message });
  }
};

const login = async (req, res) => {
  try {
    const { email, password, timezone } = req.body;
    const result = await service.login(email, password, timezone);
    return res.json(result);
  } catch (error) {
    return res.status(400).json({ error: error.message });
  }
};

const changePassword = async (req, res, next) => {
  try {
    const { currentPassword, newPassword } = req.body;
    await service.changePassword(req.user.id, currentPassword, newPassword);
    return res.status(204).send();
  } catch (error) {
    if (error.statusCode) {
      return res.status(error.statusCode).json({ error: error.message });
    }
    return next(error);
  }
};

module.exports = { register, login, changePassword };
