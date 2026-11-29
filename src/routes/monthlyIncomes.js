const { Router } = require("express");
const { body, query } = require("express-validator");
const controller = require("@/controllers/monthlyIncomeController");
const authenticateToken = require("@/middlewares/auth");
const validateRequest = require("@/middlewares/validateRequest");
const { requireOwnership, paramIntId } = require("@/middlewares/validators");

const router = Router();

const monthRule = (field) =>
    body(field)
        .optional({ nullable: true })
        .matches(/^\d{4}-(0[1-9]|1[0-2])$/)
        .withMessage(`${field} debe tener el formato YYYY-MM`);

const rules = [
    monthRule("month"),
    body("currency").optional().isIn(["PEN", "USD"]),
    body("amountMinor")
        .isString()
        .matches(/^[1-9]\d*$/)
        .withMessage("amountMinor debe ser una cadena entera positiva"),
    body("description").optional({ nullable: true }).isString().isLength({ max: 255 }),
];

router.get(
    "/",
    authenticateToken,
    query("month")
        .optional()
        .matches(/^\d{4}-(0[1-9]|1[0-2])$/)
        .withMessage("month debe tener el formato YYYY-MM"),
    validateRequest,
    controller.getAll,
);

router.post("/", authenticateToken, rules, validateRequest, controller.create);

router.put(
    "/:id",
    authenticateToken,
    paramIntId(),
    body("month")
        .optional({ nullable: true })
        .matches(/^\d{4}-(0[1-9]|1[0-2])$/)
        .withMessage("month debe tener el formato YYYY-MM"),
    body("currency").optional().isIn(["PEN", "USD"]),
    body("amountMinor")
        .optional()
        .isString()
        .matches(/^[1-9]\d*$/)
        .withMessage("amountMinor debe ser una cadena entera positiva"),
    body("description").optional({ nullable: true }).isString().isLength({ max: 255 }),
    validateRequest,
    requireOwnership("monthlyIncome", { notFoundMsg: "Ingreso no encontrado" }),
    controller.update,
);

router.delete(
    "/:id",
    authenticateToken,
    paramIntId(),
    validateRequest,
    requireOwnership("monthlyIncome", { notFoundMsg: "Ingreso no encontrado" }),
    controller.remove,
);

module.exports = router;
