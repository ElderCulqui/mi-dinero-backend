const { Router } = require("express");
const { query } = require("express-validator");
const controller = require("@/controllers/reportController");
const authenticateToken = require("@/middlewares/auth");
const validateRequest = require("@/middlewares/validateRequest");

const router = Router();

const monthRule = query("month")
    .optional()
    .matches(/^\d{4}-(0[1-9]|1[0-2])$/)
    .withMessage("month debe tener el formato YYYY-MM");

const dateRule = (field) =>
    query(field)
        .optional()
        .isISO8601()
        .withMessage(`${field} debe ser una fecha ISO 8601`);

const currencyRule = query("currency")
    .optional()
    .isIn(["PEN", "USD"])
    .withMessage("currency debe ser PEN o USD");

router.get(
    "/monthly-summary",
    authenticateToken,
    monthRule,
    validateRequest,
    controller.getMonthlySummary,
);

router.get(
    "/contacts-due",
    authenticateToken,
    monthRule,
    validateRequest,
    controller.getContactsDue,
);

router.get(
    "/liquidity",
    authenticateToken,
    monthRule,
    validateRequest,
    controller.getLiquidity,
);

router.get(
    "/expenses-by-category",
    authenticateToken,
    dateRule("from"),
    dateRule("to"),
    currencyRule,
    validateRequest,
    controller.getExpensesByCategory,
);

router.get(
    "/card-status",
    authenticateToken,
    validateRequest,
    controller.getCardStatus,
);

module.exports = router;
