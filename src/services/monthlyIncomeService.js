const db = require("@/config/db");
const { normalizeTimeZone } = require("@/helpers/timezone");
const { parseMinor } = require("@/helpers/money");
const prisma = db.getClient();

const { resolveMonth, monthBounds } = require("@/helpers/month");

const fail = (message, status = 400) =>
    Object.assign(new Error(message), { status });


const getUserTimeZone = async (userId) => {
    const user = await prisma.user.findUnique({
        where: { id: Number(userId) },
        select: { timezone: true },
    });
    return normalizeTimeZone(user?.timezone);
};

exports.getAll = async (userId, month) => {
    const timeZone = await getUserTimeZone(userId);
    const where = { userId: Number(userId) };

    if (month) {
        const key = resolveMonth(month, timeZone);
        const { from, to } = monthBounds(key);
        where.month = { gte: from, lt: to };
    }

    return prisma.monthlyIncome.findMany({
        where,
        orderBy: [{ month: "desc" }, { id: "asc" }],
    });
};

exports.create = async (userId, data) => {
    const timeZone = await getUserTimeZone(userId);
    const key = resolveMonth(data.month, timeZone);
    const amountMinor = parseMinor(data.amountMinor);

    if (amountMinor <= 0n) {
        throw fail("El importe debe ser mayor a 0");
    }

    return prisma.monthlyIncome.create({
        data: {
            userId: Number(userId),
            month: new Date(`${key}-01T00:00:00.000Z`),
            currency: data.currency || "PEN",
            amountMinor,
            description: data.description || null,
        },
    });
};

exports.update = async (userId, id, data) => {
    const income = await prisma.monthlyIncome.findFirst({
        where: { id: Number(id), userId: Number(userId) },
    });
    if (!income) {
        throw fail("Ingreso no encontrado", 404);
    }

    const next = {};

    if (data.description !== undefined) {
        next.description = data.description || null;
    }
    if (data.currency !== undefined) {
        next.currency = data.currency;
    }
    if (data.amountMinor !== undefined) {
        const amountMinor = parseMinor(data.amountMinor);
        if (amountMinor <= 0n) {
            throw fail("El importe debe ser mayor a 0");
        }
        next.amountMinor = amountMinor;
    }
    if (data.month !== undefined) {
        const key = resolveMonth(data.month, await getUserTimeZone(userId));
        next.month = new Date(`${key}-01T00:00:00.000Z`);
    }

    return prisma.monthlyIncome.update({
        where: { id: income.id },
        data: next,
    });
};

exports.remove = async (userId, id) => {
    const income = await prisma.monthlyIncome.findFirst({
        where: { id: Number(id), userId: Number(userId) },
    });
    if (!income) {
        throw fail("Ingreso no encontrado", 404);
    }

    return prisma.monthlyIncome.delete({ where: { id: income.id } });
};
