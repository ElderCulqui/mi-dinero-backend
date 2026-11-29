const { Router } = require("express");
const authRoutes = require("./auth");
const accountRoutes = require("./accounts");
const categoryRoutes = require("./categories");
const exchangeRateRoutes = require("./exchangeRate");
const transactionRoutes = require("./transactions");
const billingCyclesRoutes = require("./billingCycles");
const creditCardsRoutes = require("./creditCards");
const contactsRoutes = require("./contacts");
const transactionSharesRoutes = require("./transactionShares");
const transfersRoutes = require("./transfers");
const loansRouter = require("./loans");
const installmentPlansRouter = require("./installmentPlans");
const recurringExpensesRouter = require("./recurringExpenses");
const contactDebtsRouter = require("./contactDebts");
const monthlyIncomesRouter = require("./monthlyIncomes");
const reportsRouter = require("./reports");

const router = Router();

router.use("/auth", authRoutes);
router.use("/accounts", accountRoutes);
router.use("/categories", categoryRoutes);
router.use("/exchange-rates", exchangeRateRoutes);
router.use("/transactions", transactionRoutes);
router.use("/billing-cycles", billingCyclesRoutes);
router.use("/credit-cards", creditCardsRoutes);
router.use("/contacts", contactsRoutes);
router.use("/transaction-shares", transactionSharesRoutes);
router.use("/transfers", transfersRoutes);
router.use("/loans", loansRouter);
router.use("/installment-plans", installmentPlansRouter);
router.use("/recurring-expenses", recurringExpensesRouter);
router.use("/contact-debts", contactDebtsRouter);
router.use("/monthly-incomes", monthlyIncomesRouter);
router.use("/reports", reportsRouter);

module.exports = router;
