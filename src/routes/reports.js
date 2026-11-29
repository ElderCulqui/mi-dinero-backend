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

module.exports = router;
