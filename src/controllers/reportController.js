const service = require("@/services/reportService");
const liquidityService = require("@/services/liquidityService");
const contactDueService = require("@/services/contactDueService");

const getMonthlySummary = async (req, res) => {
    try {
        const summary = await service.getMonthlySummary(
            req.user.id,
            req.query.month,
        );
        res.json(summary);
    } catch (error) {
        res.status(error.status || 500).json({ error: error.message });
    }
};

const getContactsDue = async (req, res) => {
    try {
        const data = await contactDueService.getAll(req.user.id, req.query.month);
        res.json(data);
    } catch (error) {
        res.status(error.status || 500).json({ error: error.message });
    }
};

const getLiquidity = async (req, res) => {
    try {
        const data = await liquidityService.getLiquidity(
            req.user.id,
            req.query.month,
        );
        res.json(data);
    } catch (error) {
        res.status(error.status || 500).json({ error: error.message });
    }
};

const getExpensesByCategory = async (req, res) => {
    try {
        const data = await service.getExpensesByCategory(
            req.user.id,
            req.query,
        );
        res.json(data);
    } catch (error) {
        res.status(error.status || 500).json({ error: error.message });
    }
};

const getCardStatus = async (req, res) => {
    try {
        const data = await service.getCardStatus(req.user.id);
        res.json(data);
    } catch (error) {
        res.status(error.status || 500).json({ error: error.message });
    }
};

module.exports = {
    getMonthlySummary,
    getContactsDue,
    getLiquidity,
    getExpensesByCategory,
    getCardStatus,
};
