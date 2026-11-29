const service = require("@/services/contactDueService");

const getAll = async (req, res) => {
    try {
        const data = await service.getAll(req.user.id, req.query.month);
        res.json(data);
    } catch (error) {
        res.status(error.status || 500).json({ error: error.message });
    }
};

const getOne = async (req, res) => {
    try {
        const data = await service.getOne(
            req.user.id,
            req.params.id,
            req.query.month,
        );
        res.json(data);
    } catch (error) {
        res.status(error.status || 500).json({ error: error.message });
    }
};

module.exports = { getAll, getOne };
