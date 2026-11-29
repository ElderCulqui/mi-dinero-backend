const mockTx = {
    transaction: { create: jest.fn() },
    installmentCollection: { create: jest.fn() },
    installment: { update: jest.fn() },
};

const mockPrisma = {
    contact: { findFirst: jest.fn() },
    installmentPlan: {
        findFirst: jest.fn(),
        findMany: jest.fn(),
        update: jest.fn(),
    },
    installment: { findMany: jest.fn() },
    account: { findUnique: jest.fn() },
    $transaction: jest.fn(async (fn) => fn(mockTx)),
};

jest.mock("../../config/db", () => ({
    getClient: () => mockPrisma,
}));

const service = require("../../services/installmentPlanService");

const plan = {
    id: 9,
    userId: 1,
    creditCardId: 4,
    contactId: 10,
    description: "Laptop",
    currency: "PEN",
    totalAmount: 20000n,
    installments: 2,
    amountPerInstallment: 10000n,
    status: "activo",
    contact: { id: 10, name: "Rubby" },
    installments_: [
        {
            id: 100,
            number: 1,
            dueDate: new Date("2026-12-05"),
            amount: 10000n,
            paidAmount: 0n,
            contactPaidAmount: 0n,
        },
        {
            id: 101,
            number: 2,
            dueDate: new Date("2027-01-05"),
            amount: 10000n,
            paidAmount: 0n,
            contactPaidAmount: 0n,
        },
    ],
};

const bankAccount = {
    id: 24,
    userId: 1,
    type: "cuenta_bancaria",
    currency: "PEN",
};

describe("installmentPlanService.getByContact", () => {
    beforeEach(() => jest.clearAllMocks());

    it("calcula el pendiente del contacto por plan y por divisa", async () => {
        mockPrisma.contact.findFirst.mockResolvedValue({ id: 10 });
        mockPrisma.installmentPlan.findMany.mockResolvedValue([
            {
                ...plan,
                installments_: [
                    { ...plan.installments_[0], paidAmount: 10000n },
                    { ...plan.installments_[1], contactPaidAmount: 5000n },
                ],
            },
        ]);

        const result = await service.getByContact(1, 10);

        expect(mockPrisma.installmentPlan.findMany).toHaveBeenCalledWith(
            expect.objectContaining({
                where: { userId: 1, contactId: 10 },
            }),
        );
        expect(result.plans[0]).toMatchObject({
            id: 9,
            totalMinor: 20000n,
            cardPaidMinor: 10000n,
            contactPaidMinor: 5000n,
            contactPendingMinor: 15000n,
        });
        expect(result.plans[0].installments[0]).toMatchObject({
            contactPendingMinor: 10000n,
        });
        expect(result.plans[0].installments[1]).toMatchObject({
            contactPendingMinor: 5000n,
        });
        expect(result.summary).toEqual([
            { currency: "PEN", amountMinor: 15000n, count: 1 },
        ]);
    });

    it("no suma al resumen los planes ya cobrados", async () => {
        mockPrisma.contact.findFirst.mockResolvedValue({ id: 10 });
        mockPrisma.installmentPlan.findMany.mockResolvedValue([
            {
                ...plan,
                installments_: [
                    { ...plan.installments_[0], contactPaidAmount: 10000n },
                    { ...plan.installments_[1], contactPaidAmount: 10000n },
                ],
            },
        ]);

        const result = await service.getByContact(1, 10);

        expect(result.summary).toEqual([]);
        expect(result.plans[0].contactPendingMinor).toBe(0n);
    });

    it("devuelve 404 si el contacto no existe", async () => {
        mockPrisma.contact.findFirst.mockResolvedValue(null);

        await expect(service.getByContact(1, 10)).rejects.toMatchObject({
            status: 404,
        });
    });
});

describe("installmentPlanService.collect", () => {
    beforeEach(() => {
        jest.clearAllMocks();
        mockPrisma.installmentPlan.findFirst.mockResolvedValue(plan);
        mockPrisma.account.findUnique.mockResolvedValue(bankAccount);
        mockTx.transaction.create.mockResolvedValue({ id: 900 });
        mockTx.installmentCollection.create.mockResolvedValue({ id: 70 });
        mockTx.installment.update.mockResolvedValue({});
    });

    it("cobra una parte y crea el ingreso y el registro de cobro", async () => {
        await service.collect(1, 9, 100, {
            accountId: 24,
            amountMinor: "5000",
            date: "2026-12-05",
        });

        expect(mockTx.transaction.create).toHaveBeenCalledWith(
            expect.objectContaining({
                data: expect.objectContaining({
                    type: "ingreso",
                    amount: 5000n,
                    source: "reimbursement",
                    accountId: 24,
                }),
            }),
        );
        expect(mockTx.installmentCollection.create).toHaveBeenCalledWith({
            data: expect.objectContaining({
                contactId: 10,
                installmentId: 100,
                accountId: 24,
                transactionId: 900,
                amountMinor: 5000n,
            }),
        });
        expect(mockTx.installment.update).toHaveBeenCalledWith({
            where: { id: 100 },
            data: { contactPaidAmount: 5000n, contactPaidDate: null },
        });
    });

    it("marca la fecha cuando la cuota queda completa", async () => {
        await service.collect(1, 9, 100, {
            accountId: 24,
            amountMinor: "10000",
            date: "2026-12-05",
        });

        expect(mockTx.installment.update).toHaveBeenCalledWith({
            where: { id: 100 },
            data: {
                contactPaidAmount: 10000n,
                contactPaidDate: new Date("2026-12-05"),
            },
        });
    });

    it("rechaza planes sin contacto", async () => {
        mockPrisma.installmentPlan.findFirst.mockResolvedValue({
            ...plan,
            contactId: null,
            contact: null,
        });

        await expect(
            service.collect(1, 9, 100, { accountId: 24, amountMinor: "1000" }),
        ).rejects.toMatchObject({ status: 400 });
    });

    it("rechaza cobrar más que el pendiente", async () => {
        await expect(
            service.collect(1, 9, 100, { accountId: 24, amountMinor: "20000" }),
        ).rejects.toMatchObject({ status: 400 });
    });

    it("rechaza una cuota ya cobrada", async () => {
        mockPrisma.installmentPlan.findFirst.mockResolvedValue({
            ...plan,
            installments_: [
                {
                    ...plan.installments_[0],
                    contactPaidAmount: 10000n,
                },
                plan.installments_[1],
            ],
        });

        await expect(
            service.collect(1, 9, 100, { accountId: 24, amountMinor: "1000" }),
        ).rejects.toMatchObject({ status: 400 });
    });

    it("rechaza una cuenta de otra divisa", async () => {
        mockPrisma.account.findUnique.mockResolvedValue({
            ...bankAccount,
            currency: "USD",
        });

        await expect(
            service.collect(1, 9, 100, { accountId: 24, amountMinor: "1000" }),
        ).rejects.toMatchObject({ status: 400 });
    });

    it("rechaza una cuenta de otro usuario", async () => {
        mockPrisma.account.findUnique.mockResolvedValue({
            ...bankAccount,
            userId: 2,
        });

        await expect(
            service.collect(1, 9, 100, { accountId: 24, amountMinor: "1000" }),
        ).rejects.toMatchObject({ status: 403 });
    });
});

describe("installmentPlanService.update contactId", () => {
    beforeEach(() => {
        jest.clearAllMocks();
        mockPrisma.installmentPlan.update.mockResolvedValue(plan);
    });

    it("permite asignar el contacto si no hay cobros", async () => {
        mockPrisma.installmentPlan.findFirst.mockResolvedValue(plan);
        mockPrisma.contact.findFirst.mockResolvedValue({ id: 11 });

        await service.update(1, 9, { contactId: 11 });

        expect(mockPrisma.installmentPlan.update).toHaveBeenCalledWith(
            expect.objectContaining({
                data: expect.objectContaining({ contactId: 11 }),
            }),
        );
    });

    it("bloquea cambiar el contacto cuando ya hay cobros", async () => {
        mockPrisma.installmentPlan.findFirst.mockResolvedValue({
            ...plan,
            installments_: [
                { ...plan.installments_[0], contactPaidAmount: 1000n },
                plan.installments_[1],
            ],
        });

        await expect(
            service.update(1, 9, { contactId: 11 }),
        ).rejects.toMatchObject({ status: 400 });
        expect(mockPrisma.installmentPlan.update).not.toHaveBeenCalled();
    });

    it("permite editar la descripción con cuotas pagadas", async () => {
        mockPrisma.installmentPlan.findFirst.mockResolvedValue({
            ...plan,
            installments_: [
                { ...plan.installments_[0], paidAmount: 10000n },
                plan.installments_[1],
            ],
        });

        await service.update(1, 9, { description: "Laptop nueva" });

        expect(mockPrisma.installmentPlan.update).toHaveBeenCalledWith(
            expect.objectContaining({
                data: expect.objectContaining({ description: "Laptop nueva" }),
            }),
        );
    });
});
