const db = require("@/config/db");
const { normalizeTimeZone } = require("@/helpers/timezone");
const prisma = db.getClient();

const { resolveMonth, monthBounds } = require("@/helpers/month");

const fail = (message, status = 400) =>
    Object.assign(new Error(message), { status });


const addAmount = (bucket, currency, amount, count = 1) => {
    const current = bucket.get(currency) ?? {
        currency,
        amountMinor: 0n,
        count: 0,
    };
    current.amountMinor += amount;
    current.count += count;
    bucket.set(currency, current);
};

const toList = (bucket) =>
    [...bucket.values()]
        .filter((item) => item.amountMinor > 0n)
        .sort((a, b) => a.currency.localeCompare(b.currency));

const buildData = async (userId, month, contactId = null) => {
    const uid = Number(userId);
    const user = await prisma.user.findUnique({
        where: { id: uid },
        select: { timezone: true },
    });
    const timeZone = normalizeTimeZone(user?.timezone);
    const key = resolveMonth(month, timeZone);
    const { from, to } = monthBounds(key);

    const contacts = await prisma.contact.findMany({
        where: { userId: uid, ...(contactId ? { id: Number(contactId) } : {}) },
        select: { id: true, name: true },
    });
    if (contactId && contacts.length === 0) {
        throw fail("Contacto no encontrado", 404);
    }

    const [plans, shares, debts] = await Promise.all([
        prisma.installmentPlan.findMany({
            where: {
                userId: uid,
                contactId: contactId ? Number(contactId) : { not: null },
            },
            include: {
                contact: { select: { id: true, name: true } },
                installments_: {
                    where: { deletedAt: null, dueDate: { gte: from, lt: to } },
                },
            },
        }),
        prisma.transactionShare.findMany({
            where: {
                status: "pendiente",
                ...(contactId ? { contactId: Number(contactId) } : {}),
                transaction: { userId: uid, deletedAt: null },
            },
            include: {
                contact: { select: { id: true, name: true } },
                transaction: {
                    select: { account: { select: { currency: true } } },
                },
            },
        }),
        prisma.contactDebt.findMany({
            where: {
                userId: uid,
                direction: "por_cobrar",
                status: "pendiente",
                ...(contactId ? { contactId: Number(contactId) } : {}),
            },
            include: { contact: { select: { id: true, name: true } } },
        }),
    ]);

    const entries = new Map();

    const ensure = (contact) => {
        if (!entries.has(contact.id)) {
            entries.set(contact.id, {
                contactId: contact.id,
                name: contact.name,
                breakdown: {
                    plans: new Map(),
                    shares: new Map(),
                    debts: new Map(),
                },
            });
        }
        return entries.get(contact.id);
    };

    for (const plan of plans) {
        if (!plan.contact) continue;
        const entry = ensure(plan.contact);
        for (const installment of plan.installments_) {
            const pending = installment.amount - installment.contactPaidAmount;
            if (pending > 0n) {
                addAmount(entry.breakdown.plans, plan.currency, pending);
            }
        }
    }

    for (const share of shares) {
        if (!share.contact) continue;
        const entry = ensure(share.contact);
        addAmount(
            entry.breakdown.shares,
            share.transaction.account.currency,
            share.amount,
        );
    }

    for (const debt of debts) {
        if (!debt.contact) continue;
        const entry = ensure(debt.contact);
        addAmount(entry.breakdown.debts, debt.currency, debt.amountMinor);
    }

    const list = [...entries.values()]
        .map((entry) => {
            const totals = new Map();
            for (const bucket of [
                entry.breakdown.plans,
                entry.breakdown.shares,
                entry.breakdown.debts,
            ]) {
                for (const item of bucket.values()) {
                    addAmount(totals, item.currency, item.amountMinor);
                }
            }

            return {
                contactId: entry.contactId,
                name: entry.name,
                totals: toList(totals),
                breakdown: {
                    plans: toList(entry.breakdown.plans),
                    shares: toList(entry.breakdown.shares),
                    debts: toList(entry.breakdown.debts),
                },
            };
        })
        .filter((entry) => entry.totals.length > 0)
        .sort((a, b) => a.name.localeCompare(b.name));

    const totals = new Map();
    for (const entry of list) {
        for (const item of entry.totals) {
            addAmount(totals, item.currency, item.amountMinor, item.count);
        }
    }

    return { month: key, contacts: list, totals: toList(totals) };
};

exports.getAll = (userId, month) => buildData(userId, month);

exports.getOne = async (userId, contactId, month) => {
    const data = await buildData(userId, month, contactId);
    const contact = data.contacts.find(
        (entry) => entry.contactId === Number(contactId),
    );

    return {
        month: data.month,
        contact:
            contact ?? {
                contactId: Number(contactId),
                name: null,
                totals: [],
                breakdown: { plans: [], shares: [], debts: [] },
            },
        totals: data.totals,
    };
};
