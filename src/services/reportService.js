const db = require("@/config/db");
const {
    normalizeTimeZone,
    monthRangeUtc,
    startOfDayUtc,
    endOfDayUtc,
    toDateOnly,
} = require("@/helpers/timezone");
const accountService = require("@/services/accountService");
const billingCycleService = require("@/services/billingCycleService");
const prisma = db.getClient();

const fail = (message, status = 400) =>
    Object.assign(new Error(message), { status });

exports.getMonthlySummary = async (userId, month) => {
    const user = await prisma.user.findUnique({
        where: { id: parseInt(userId) },
        select: { timezone: true },
    });
    const timeZone = normalizeTimeZone(user?.timezone);
    const { from, to, key } = monthRangeUtc(month, timeZone);

    const transactions = await prisma.transaction.findMany({
        where: {
            userId: parseInt(userId),
            status: "ejecutado",
            source: { not: "transfer" },
            date: { gte: from, lt: to },
        },
        select: {
            type: true,
            amount: true,
            amountBase: true,
            account: { select: { currency: true } },
        },
    });

    let incomeBase = 0n;
    let expenseBase = 0n;
    const byCurrency = new Map();

    for (const transaction of transactions) {
        const currency = transaction.account.currency;
        const bucket = byCurrency.get(currency) ?? {
            currency,
            incomeMinor: 0n,
            expenseMinor: 0n,
        };

        if (transaction.type === "ingreso") {
            incomeBase += transaction.amountBase;
            bucket.incomeMinor += transaction.amount;
        } else {
            expenseBase += transaction.amountBase;
            bucket.expenseMinor += transaction.amount;
        }

        byCurrency.set(currency, bucket);
    }

    return {
        month: key,
        incomeBaseMinor: incomeBase,
        expenseBaseMinor: expenseBase,
        netBaseMinor: incomeBase - expenseBase,
        byCurrency: [...byCurrency.values()].sort((a, b) =>
            a.currency.localeCompare(b.currency),
        ),
        transactionCount: transactions.length,
    };
};

const lastDayOfMonth = (key) => {
    const [year, month] = key.split("-").map(Number);
    const days = new Date(Date.UTC(year, month, 0)).getUTCDate();

    return `${key}-${String(days).padStart(2, "0")}`;
};

exports.getExpensesByCategory = async (userId, filters = {}) => {
    const uid = Number(userId);
    if (!["PEN", "USD"].includes(filters.currency ?? "PEN")) {
        throw fail("currency debe ser PEN o USD");
    }
    const currency = filters.currency ?? "PEN";

    const user = await prisma.user.findUnique({
        where: { id: uid },
        select: { timezone: true },
    });
    const timeZone = normalizeTimeZone(user?.timezone);

    let range;
    let fromDate;
    let toDate;

    if (filters.from || filters.to) {
        fromDate = toDateOnly(filters.from ?? filters.to);
        toDate = toDateOnly(filters.to ?? filters.from);

        if (fromDate > toDate) {
            throw fail("from no puede ser posterior a to");
        }

        range = {
            gte: startOfDayUtc(fromDate, timeZone),
            lte: endOfDayUtc(toDate, timeZone),
        };
    } else {
        const month = monthRangeUtc(undefined, timeZone);
        fromDate = `${month.key}-01`;
        toDate = lastDayOfMonth(month.key);
        range = { gte: month.from, lt: month.to };
    }

    const accounts = await prisma.account.findMany({
        where: { userId: uid, currency, deletedAt: null },
        select: { id: true },
    });
    const accountIds = accounts.map((account) => account.id);

    if (accountIds.length === 0) {
        return {
            from: fromDate,
            to: toDate,
            currency,
            totalMinor: 0n,
            count: 0,
            categories: [],
        };
    }

    const rows = await prisma.transaction.groupBy({
        by: ["categoryId"],
        where: {
            userId: uid,
            accountId: { in: accountIds },
            type: "egreso",
            status: "ejecutado",
            deletedAt: null,
            source: { not: "transfer" },
            date: range,
        },
        _sum: { amount: true },
        _count: { _all: true },
    });

    const categories = await prisma.category.findMany({
        where: { userId: uid },
        select: { id: true, name: true, color: true },
    });
    const byId = new Map(categories.map((category) => [category.id, category]));

    const items = rows
        .map((row) => {
            const category = row.categoryId
                ? byId.get(row.categoryId)
                : null;

            return {
                id: row.categoryId,
                name: category?.name ?? "Sin categoría",
                color: category?.color ?? "#94a3b8",
                count: row._count._all,
                totalMinor: row._sum.amount ?? 0n,
            };
        })
        .sort((a, b) => {
            if (a.totalMinor === b.totalMinor) {
                return a.name.localeCompare(b.name);
            }

            return a.totalMinor > b.totalMinor ? -1 : 1;
        });

    const totalMinor = items.reduce((sum, item) => sum + item.totalMinor, 0n);
    const count = items.reduce((sum, item) => sum + item.count, 0);

    return {
        from: fromDate,
        to: toDate,
        currency,
        totalMinor,
        count,
        categories: items,
    };
};

exports.getCardStatus = async (userId) => {
    const uid = Number(userId);

    const cards = await prisma.creditCard.findMany({
        where: { userId: uid, isActive: true, deletedAt: null },
        include: {
            accounts: { where: { deletedAt: null } },
        },
        orderBy: { id: "asc" },
    });

    const accounts = await accountService.getAll(uid);
    const balancesByAccount = new Map(
        accounts.map((account) => [account.id, account]),
    );

    const result = [];

    for (const card of cards) {
        const balances = card.accounts.map((account) => {
            const balance = balancesByAccount.get(account.id);
            const debt =
                balance?.debtMinor ?? balance?.currentBalanceMinor ?? 0n;
            const limit = account.creditLimit;

            return {
                accountId: account.id,
                currency: account.currency,
                debtMinor: debt,
                creditLimitMinor: limit ?? null,
                availableCreditMinor:
                    limit === null || limit === undefined ? null : limit - debt,
            };
        });

        const cycle = await prisma.billingCycle.findFirst({
            where: {
                creditCardId: card.id,
                deletedAt: null,
                status: "abierto",
            },
            orderBy: { dueDate: "asc" },
        });

        let nextCycle = null;

        if (cycle) {
            const summary = await billingCycleService.getSummary(cycle.id);

            nextCycle = {
                id: cycle.id,
                periodStart: cycle.periodStart,
                periodEnd: cycle.periodEnd,
                dueDate: cycle.dueDate,
                statementRegisteredAt: cycle.statementRegisteredAt,
                bankAmountMinor: cycle.bankAmount,
                bankAmountUsdMinor: cycle.bankAmountUsd,
                paidAmountMinor: cycle.paidAmountMinor,
                paidAmountUsdMinor: cycle.paidAmountUsdMinor,
                purchasesPenMinor: summary?.totalPenMinor ?? 0n,
                purchasesUsdMinor: summary?.totalUsdMinor ?? 0n,
                installmentsPenMinor: summary?.installmentsDuePenMinor ?? 0n,
                installmentsUsdMinor: summary?.installmentsDueUsdMinor ?? 0n,
                computedPenMinor: summary?.computedPenMinor ?? 0n,
                computedUsdMinor: summary?.computedUsdMinor ?? 0n,
                transactionCount: summary?.transactionCount ?? 0,
            };
        }

        result.push({
            id: card.id,
            name: card.name,
            bankCurrency: card.bankCurrency,
            balances,
            nextCycle,
        });
    }

    return { cards: result };
};
