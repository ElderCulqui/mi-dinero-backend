const mockPrisma = {
    user: { findUnique: jest.fn() },
    billingCycle: { findFirst: jest.fn() },
    loanPayment: { findMany: jest.fn() },
    recurringExpense: { findMany: jest.fn() },
    monthlyIncome: { findMany: jest.fn() },
};

jest.mock("../../config/db", () => ({
    getClient: () => mockPrisma,
}));

jest.mock("../../services/accountService", () => ({
    getAll: jest.fn(),
}));
jest.mock("../../services/contactDueService", () => ({
    getAll: jest.fn(),
}));
jest.mock("../../services/exchangeRateService", () => ({
    getRateForDate: jest.fn(),
}));

const accountService = require("../../services/accountService");
const contactDueService = require("../../services/contactDueService");
const exchangeRateService = require("../../services/exchangeRateService");
const service = require("../../services/liquidityService");

const baseSetup = () => {
    mockPrisma.user.findUnique.mockResolvedValue({ timezone: "America/Lima" });
    mockPrisma.billingCycle.findFirst.mockResolvedValue({
        id: 12,
        dueDate: new Date("2026-12-07T00:00:00.000Z"),
        bankAmount: 40000n,
        paidAmountMinor: 5000n,
        bankAmountUsd: 5000n,
        paidAmountUsdMinor: null,
    });
    mockPrisma.loanPayment.findMany.mockResolvedValue([
        {
            dueDate: new Date("2026-12-05T00:00:00.000Z"),
            amount: 10000n,
            paidAmount: 2000n,
            loan: { name: "Caja Piura", currency: "PEN" },
        },
    ]);
    mockPrisma.recurringExpense.findMany.mockResolvedValue([
        {
            name: "Internet",
            amountMinor: 3000n,
            lastRunMonth: null,
            account: { type: "cuenta_bancaria", currency: "PEN" },
        },
        {
            name: "Prime",
            amountMinor: 2590n,
            lastRunMonth: null,
            account: { type: "tarjeta_credito", currency: "PEN" },
        },
        {
            name: "Ya ejecutado",
            amountMinor: 1000n,
            lastRunMonth: "2026-12",
            account: { type: "cuenta_bancaria", currency: "PEN" },
        },
    ]);
    mockPrisma.monthlyIncome.findMany.mockResolvedValue([
        { id: 1, description: "Sueldo", currency: "PEN", amountMinor: 430000n },
    ]);

    accountService.getAll.mockResolvedValue([
        {
            id: 1,
            name: "Banco",
            type: "cuenta_bancaria",
            currency: "PEN",
            currentBalanceMinor: 95000n,
            isActive: true,
            includeInLiquidity: true,
        },
        {
            id: 2,
            name: "Tarjeta",
            type: "tarjeta_credito",
            currency: "PEN",
            currentBalanceMinor: 10000n,
            isActive: true,
            includeInLiquidity: true,
        },
        {
            id: 3,
            name: "Excluida",
            type: "cuenta_bancaria",
            currency: "PEN",
            currentBalanceMinor: 5000n,
            isActive: true,
            includeInLiquidity: false,
        },
    ]);

    contactDueService.getAll.mockResolvedValue({
        month: "2026-12",
        contacts: [{ contactId: 10, name: "Rubby", totals: [] }],
        totals: [{ currency: "PEN", amountMinor: 15000n, count: 3 }],
    });

    exchangeRateService.getRateForDate.mockResolvedValue({
        rate: 3.5,
        date: new Date("2026-12-07T00:00:00.000Z"),
    });
};

describe("liquidityService.getLiquidity", () => {
    beforeEach(() => {
        jest.clearAllMocks();
        baseSetup();
    });

    it("calcula pagos, cobros, disponible y sobrante", async () => {
        const result = await service.getLiquidity(1, "2026-12");

        expect(result.payments.card).toMatchObject({
            penMinor: 35000n,
            usdMinor: 5000n,
        });
        expect(result.payments.loans[0].amountMinor).toBe(8000n);
        expect(result.payments.recurring).toEqual([
            { name: "Internet", currency: "PEN", amountMinor: 3000n },
        ]);
        expect(result.payments.totals).toEqual([
            { currency: "PEN", amountMinor: 46000n },
            { currency: "USD", amountMinor: 5000n },
        ]);

        expect(result.collections.totals).toEqual([
            { currency: "PEN", amountMinor: 15000n },
        ]);
        expect(result.available.totals).toEqual([
            { currency: "PEN", amountMinor: 95000n },
        ]);

        expect(result.net.penMinor).toBe(31000n);
        expect(result.net.usdMinor).toBe(5000n);
        expect(result.net.totalPenMinor).toBe(48500n);
        expect(result.net.gapPenMinor).toBe(-46500n);
        expect(result.net.surplusPenMinor).toBe(476500n);
        expect(result.rate).toBe(3.5);
        expect(result.warnings).toEqual([]);
    });

    it("excluye las cuentas tarjeta y las marcadas fuera del disponible", async () => {
        const result = await service.getLiquidity(1, "2026-12");

        expect(result.accounts).toEqual([
            {
                id: 1,
                name: "Banco",
                currency: "PEN",
                balanceMinor: 95000n,
            },
        ]);
    });

    it("avisa cuando no hay estado de cuenta en el mes", async () => {
        mockPrisma.billingCycle.findFirst.mockResolvedValue(null);

        const result = await service.getLiquidity(1, "2026-12");

        expect(result.payments.card).toBeNull();
        expect(result.warnings.length).toBe(1);
        expect(result.net.penMinor).toBe(-4000n);
    });

    it("deja los consolidados en null si no hay tipo de cambio", async () => {
        exchangeRateService.getRateForDate.mockRejectedValue(
            new Error("No hay ningún tipo de cambio USD->PEN registrado"),
        );

        const result = await service.getLiquidity(1, "2026-12");

        expect(result.rate).toBeNull();
        expect(result.net.totalPenMinor).toBeNull();
        expect(result.net.gapPenMinor).toBeNull();
        expect(result.net.surplusPenMinor).toBeNull();
        expect(result.warnings).toContain(
            "No hay ningún tipo de cambio USD->PEN registrado",
        );
    });

    it("rechaza un mes inválido", async () => {
        await expect(service.getLiquidity(1, "2026-13")).rejects.toMatchObject({
            status: 400,
        });
    });
});
