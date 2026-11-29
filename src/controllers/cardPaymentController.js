const service = require("@/services/cardPaymentService");

const handleError = (error, res, next) => {
    if (error.status) {
        return res.status(error.status).json({ error: error.message });
    }
    return next(error);
};

const create = async (req, res, next) => {
    try {
        const payment = await service.create(req.user.id, req.params.id, req.body);
        return res.status(201).json(payment);
    } catch (error) {
        return handleError(error, res, next);
    }
};

const getByCard = async (req, res, next) => {
    try {
        const payments = await service.getByCard(req.user.id, req.params.id);
        return res.json(payments);
    } catch (error) {
        return handleError(error, res, next);
    }
};

const getPendingInstallments = async (req, res, next) => {
    try {
        const installments = await service.getPendingInstallments(
            req.user.id,
            req.params.id,
        );
        return res.json(installments);
    } catch (error) {
        return handleError(error, res, next);
    }
};

module.exports = { create, getByCard, getPendingInstallments };
