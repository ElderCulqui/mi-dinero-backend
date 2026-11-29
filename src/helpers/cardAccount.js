const db = require("@/config/db");
const prisma = db.getClient();

const fail = (message, status = 400) =>
    Object.assign(new Error(message), { status });

const resolveCardAndAccount = async (userId, cardId, currency = null) => {
    const card = await prisma.creditCard.findFirst({
        where: { id: Number(cardId), userId: Number(userId) },
    });
    if (!card) {
        throw fail("La tarjeta no existe o no te pertenece");
    }

    const accountCurrency = currency || card.bankCurrency;
    if (!accountCurrency) {
        throw fail("La tarjeta no tiene bankCurrency definido");
    }

    const account = await prisma.account.findFirst({
        where: {
            creditCardId: card.id,
            currency: accountCurrency,
            deletedAt: null,
        },
    });
    if (!account) {
        throw fail(`La tarjeta no tiene cuenta en ${accountCurrency}`);
    }

    return { card, account };
};

module.exports = { resolveCardAndAccount, fail };
