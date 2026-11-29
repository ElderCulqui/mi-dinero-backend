const service = require("@/services/monthlyIncomeService");

const wrap = (fn) => async (req, res, next) => {
    try {
        res.json(await fn(req, res, next));
    } catch (error) {
        if (error.status) {
            return res.status(error.status).json({ error: error.message });
        }
        next(error);
    }
};

module.exports = {
    getAll: wrap((req) => service.getAll(req.user.id, req.query.month)),
    create: wrap((req) => service.create(req.user.id, req.body)),
    update: wrap((req) =>
        service.update(req.user.id, req.params.id, req.body),
    ),
    remove: wrap(async (req) => {
        await service.remove(req.user.id, req.params.id);
        return { ok: true };
    }),
};
