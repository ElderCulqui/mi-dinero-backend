const { Router } = require("express");
const { body } = require("express-validator");
const controller = require("../controllers/authController");
const authenticateToken = require("../middlewares/auth");
const validateRequest = require("../middlewares/validateRequest");

const router = Router();

const registerRules = [
  body("email").isEmail().withMessage("email inválido").normalizeEmail(),
  body("password").isLength({ min: 8 }).withMessage("password ≥ 8 caracteres"),
  body("name").optional().isString().isLength({ min: 1, max: 100 }),
  body("timezone").optional().isString(),
];

const loginRules = [
  body("email").isEmail().withMessage("email inválido").normalizeEmail(),
  body("password").notEmpty().withMessage("password requerido"),
  body("timezone").optional().isString(),
];

const changePasswordRules = [
  body("currentPassword")
    .isString()
    .notEmpty()
    .withMessage("currentPassword es requerido"),
  body("newPassword")
    .isString()
    .isLength({ min: 12, max: 72 })
    .withMessage("newPassword debe tener entre 12 y 72 caracteres"),
];

router.post("/register", registerRules, validateRequest, controller.register);
router.post("/login", loginRules, validateRequest, controller.login);
router.patch(
  "/password",
  authenticateToken,
  changePasswordRules,
  validateRequest,
  controller.changePassword,
);
router.get("/protected", authenticateToken, (req, res) => {
  res.json({ message: "proctected ok", user: req.user });
});

module.exports = router;
