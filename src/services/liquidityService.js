const db = require("@/config/db");
const { normalizeTimeZone } = require("@/helpers/timezone");
const { multiplyMinorByRate } = require("@/helpers/money");
const { getRateForDate } = require("@/services/exchangeRateService");
const contactDueService = require("@/services/contactDueService");
const accountService = require("@/services/accountService");
const prisma = db.getClient();

const { resolveMonth, monthBounds } = require("@/helpers/month");

const fail = (message, status = 400) =>
    Object.assign(new Error(message), { status });


const remaining = (amount, paidAmount) => {
    const value = amount - (paidAmount ?? 0n);
    return value > 0n ? value : 0n;
};

const addTo = (bucket, currency, amount) => {
    bucket.set(currency, (bucket.get(currency) ?? 0n) + amount);
};

const toCurrencyTotals = (bucket) =>
    [...bucket.entries()]
        .filter(([, amount]) => amount !== 0n)
        .map(([currency, amountMinor]) => ({ currency, amountMinor }))
        .sort((a, b) => a.currency.localeCompare(b.currency));

const getCurrencyTotal = (totals, currency) => {
    const found = totals.find((item) => item.currency === currency);
    return found ? found.amountMinor : 0n;
};

exports.getLiquidity = async (userId, month) => {
    const uid = Number(userId);
    const user = await prisma.user.findUnique({
        where: { id: uid },
        select: { timezone: true },
    });
    const timeZone = normalizeTimeZone(user?.timezone);
    const key = resolveMonth(month, timeZone);
    const { from, to } = monthBounds(key);
    const warnings = [];

    const cycle = await prisma.billingCycle.findFirst({
        where: {
            userId: uid,
            dueDate: { gte: from, lt: to },
            statementRegisteredAt: { not: null },
        },
        orderBy: { dueDate: "asc" },
    });

    if (!cycle) {
        warnings.push(
            "No hay un estado de cuenta registrado con vencimiento en el mes",
        );
    }

    const cardPenMinor = cycle
        ? remaining(cycle.bankAmount ?? 0n, cycle.paidAmountMinor)
        : 0n;
    const cardUsdMinor = cycle
        ? remaining(cycle.bankAmountUsd ?? 0n, cycle.paidAmountUsdMinor)
        : 0n;

    const loanRows = await prisma.loanPayment.findMany({
        where: {
            dueDate: { gte: from, lt: to },
            status: { not: "pagado" },
            loan: { userId: uid, deletedAt: null },
        },
        include: { loan: { select: { name: true, currency: true } } },
        orderBy: { dueDate: "asc" },
    });

    const loanPayments = loanRows
        .map((payment) => ({
            name: payment.loan.name,
            dueDate: payment.dueDate,
            currency: payment.loan.currency,
            amountMinor: remaining(payment.amount, payment.paidAmount),
        }))
        .filter((payment) => payment.amountMinor > 0n);

    const recurringRows = await prisma.recurringExpense.findMany({
        where: { userId: uid, isActive: true },
        include: { account: { select: { type: true, currency: true } } },
    });

    const recurring = [];
    for (const item of recurringRows) {
        if (item.account.type === "tarjeta_credito") continue;
        if (item.lastRunMonth === key) continue;
        recurring.push({
            name: item.name,
            currency: item.account.currency,
            amountMinor: item.amountMinor,
        });
    }

    const paymentsByCurrency = new Map();
    addTo(paymentsByCurrency, "PEN", cardPenMinor);
    addTo(paymentsByCurrency, "USD", cardUsdMinor);
    for (const payment of loanPayments) {
        addTo(paymentsByCurrency, payment.currency, payment.amountMinor);
    }
    for (const item of recurring) {
        addTo(paymentsByCurrency, item.currency, item.amountMinor);
    }
    const paymentTotals = toCurrencyTotals(paymentsByCurrency);

    const due = await contactDueService.getAll(uid, key);
    const collectionsByCurrency = new Map();
    for (const item of due.totals) {
        addTo(collectionsByCurrency, item.currency, item.amountMinor);
    }
    const collectionTotals = toCurrencyTotals(collectionsByCurrency);

    const accounts = await accountService.getAll(uid);
    const availableAccounts = accounts.filter(
        (account) =>
            account.type !== "tarjeta_credito" &&
            account.isActive !== false &&
            account.includeInLiquidity !== false,
    );

    const availableByCurrency = new Map();
    for (const account of availableAccounts) {
        addTo(
            availableByCurrency,
            account.currency,
            account.currentBalanceMinor ?? 0n,
        );
    }
    const availableTotals = toCurrencyTotals(availableByCurrency);

    const incomeRows = await prisma.monthlyIncome.findMany({
        where: { userId: uid, month: { gte: from, lt: to } },
        orderBy: { id: "asc" },
    });

    const incomeByCurrency = new Map();
    for (const income of incomeRows) {
        addTo(incomeByCurrency, income.currency, income.amountMinor);
    }
    const incomeTotals = toCurrencyTotals(incomeByCurrency);

    let rate = null;
    let rateDate = null;
    try {
        const row = await getRateForDate(
            "USD",
            "PEN",
            cycle ? cycle.dueDate : new Date(),
            "sell",
        );
        if (row) {
            rate = row.rate;
            rateDate = row.date;
        }
    } catch (error) {
        warnings.push(error.message);
    }

    const netPenMinor =
        getCurrencyTotal(paymentTotals, "PEN") -
        getCurrencyTotal(collectionTotals, "PEN");
    const netUsdMinor =
        getCurrencyTotal(paymentTotals, "USD") -
        getCurrencyTotal(collectionTotals, "USD");

    const totalNetPenMinor =
        rate === null ? null : netPenMinor + multiplyMinorByRate(netUsdMinor, rate);

    const availableTotalPenMinor =
        rate === null
            ? null
            : getCurrencyTotal(availableTotals, "PEN") +
              multiplyMinorByRate(getCurrencyTotal(availableTotals, "USD"), rate);

    const gapPenMinor =
        totalNetPenMinor === null
            ? null
            : totalNetPenMinor - availableTotalPenMinor;

    const incomePenMinor =
        rate === null
            ? null
            : getCurrencyTotal(incomeTotals, "PEN") +
              multiplyMinorByRate(getCurrencyTotal(incomeTotals, "USD"), rate);

    const surplusPenMinor =
        gapPenMinor === null ? null : incomePenMinor - gapPenMinor;

    return {
        month: key,
        timeZone,
        rate,
        rateDate,
        payments: {
            card: cycle
                ? {
                      cycleId: cycle.id,
                      dueDate: cycle.dueDate,
                      penMinor: cardPenMinor,
                      usdMinor: cardUsdMinor,
                  }
                : null,
            loans: loanPayments,
            recurring,
            totals: paymentTotals,
        },
        collections: {
            contacts: due.contacts.map((contact) => ({
                contactId: contact.contactId,
                name: contact.name,
                totals: contact.totals,
            })),
            totals: collectionTotals,
        },
        accounts: availableAccounts.map((account) => ({
            id: account.id,
            name: account.name,
            currency: account.currency,
            balanceMinor: account.currentBalanceMinor ?? 0n,
        })),
        available: {
            totals: availableTotals,
            totalPenMinor: availableTotalPenMinor,
        },
        income: {
            items: incomeRows.map((income) => ({
                id: income.id,
                description: income.description,
                currency: income.currency,
                amountMinor: income.amountMinor,
            })),
            totals: incomeTotals,
        },
        net: {
            penMinor: netPenMinor,
            usdMinor: netUsdMinor,
            totalPenMinor: totalNetPenMinor,
            availableTotalPenMinor,
            gapPenMinor,
            incomePenMinor,
            surplusPenMinor,
        },
        warnings,
    };
};
