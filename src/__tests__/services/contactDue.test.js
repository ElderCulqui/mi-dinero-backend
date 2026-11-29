const mockPrisma = {
    user: { findUnique: jest.fn() },
    contact: { findMany: jest.fn() },
    installmentPlan: { findMany: jest.fn() },
    transactionShare: { findMany: jest.fn() },
    contactDebt: { findMany: jest.fn() },
};

jest.mock("../../config/db", () => ({
    getClient: () => mockPrisma,
}));

const service = require("../../services/contactDueService");

const contact = { id: 10, name: "Rubby" };

describe("contactDueService", () => {
    beforeEach(() => {
        jest.clearAllMocks();
        mockPrisma.user.findUnique.mockResolvedValue({
            timezone: "America/Lima",
        });
        mockPrisma.contact.findMany.mockResolvedValue([contact]);
        mockPrisma.installmentPlan.findMany.mockResolvedValue([]);
        mockPrisma.transactionShare.findMany.mockResolvedValue([]);
        mockPrisma.contactDebt.findMany.mockResolvedValue([]);
    });

    it("suma cuotas del mes, repartos y deudas por contacto", async () => {
        mockPrisma.installmentPlan.findMany.mockResolvedValue([
            {
                contact,
                currency: "PEN",
                installments_: [
                    { amount: 17550n, contactPaidAmount: 475n },
                    { amount: 17075n, contactPaidAmount: 17075n },
                ],
            },
        ]);
        mockPrisma.transactionShare.findMany.mockResolvedValue([
            {
                amount: 3648n,
                contact,
                transaction: { account: { currency: "USD" } },
            },
        ]);
        mockPrisma.contactDebt.findMany.mockResolvedValue([
            { amountMinor: 3000n, currency: "PEN", contact },
        ]);

        const result = await service.getAll(1, "2026-12");

        expect(result.month).toBe("2026-12");
        expect(result.contacts[0].breakdown).toEqual({
            plans: [{ currency: "PEN", amountMinor: 17075n, count: 1 }],
            shares: [{ currency: "USD", amountMinor: 3648n, count: 1 }],
            debts: [{ currency: "PEN", amountMinor: 3000n, count: 1 }],
        });
        expect(result.contacts[0].totals).toEqual([
            { currency: "PEN", amountMinor: 20075n, count: 2 },
            { currency: "USD", amountMinor: 3648n, count: 1 },
        ]);
    });

    it("usa los límites del mes en UTC", async () => {
        await service.getAll(1, "2026-12");

        expect(mockPrisma.installmentPlan.findMany).toHaveBeenCalledWith(
            expect.objectContaining({
                include: expect.objectContaining({
                    installments_: {
                        where: {
                            deletedAt: null,
                            dueDate: {
                                gte: new Date("2026-12-01T00:00:00.000Z"),
                                lt: new Date("2027-01-01T00:00:00.000Z"),
                            },
                        },
                    },
                }),
            }),
        );
    });

    it("excluye contactos sin pendientes", async () => {
        const result = await service.getAll(1, "2026-12");

        expect(result.contacts).toEqual([]);
        expect(result.totals).toEqual([]);
    });

    it("devuelve 404 si el contacto no existe", async () => {
        mockPrisma.contact.findMany.mockResolvedValue([]);

        await expect(service.getOne(1, 99, "2026-12")).rejects.toMatchObject({
            status: 404,
        });
    });

    it("getOne devuelve totales vacíos si no hay pendientes", async () => {
        const result = await service.getOne(1, 10, "2026-12");

        expect(result.contact).toEqual({
            contactId: 10,
            name: null,
            totals: [],
            breakdown: { plans: [], shares: [], debts: [] },
        });
    });

    it("rechaza un mes inválido", async () => {
        await expect(service.getAll(1, "2026-13")).rejects.toMatchObject({
            status: 400,
        });
    });
});
