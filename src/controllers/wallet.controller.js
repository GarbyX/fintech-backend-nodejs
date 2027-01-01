const prisma = require('../db');
const { Prisma } = require('@prisma/client');

function parseAmount(value) {
    if (typeof value !== 'string' && typeof value !== 'number') return null;
    const text = typeof value === 'number' ? value.toString() : value.trim();
    if (!/^(?:0|[1-9]\d*)(?:\.\d{1,4})?$/.test(text)) return null;

    try {
        const amount = new Prisma.Decimal(text);
        if (amount.lte(0) || amount.gt(new Prisma.Decimal('99999999999999.9999'))) return null;
        return amount;
    } catch {
        return null;
    }
}

function validation(res, message) {
    return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message } });
}

exports.getAccounts = async (req, res) => {
    try {
        const accounts = await prisma.account.findMany({
            where: { userId: req.user.userId },
            orderBy: { createdAt: 'asc' }
        });
        res.json(accounts);
    } catch (err) {
        console.error('Failed to fetch accounts:', err);
        res.status(500).json({ error: { code: 'ACCOUNTS_FAILED', message: 'Unable to fetch accounts' } });
    }
};

exports.deposit = async (req, res) => {
    const { accountId } = req.body;
    const amount = parseAmount(req.body?.amount);
    const idempotencyKey = req.header('idempotency-key');

    if (!accountId || !amount) {
        return validation(res, 'A valid accountId and amount are required');
    }
    if (!idempotencyKey || idempotencyKey.length > 128) {
        return validation(res, 'A valid idempotency-key header is required');
    }

    try {
        const existing = await prisma.transaction.findUnique({
            where: { idempotencyKey },
            include: { receiver: true }
        });
        if (existing) {
            if (existing.receiver.userId !== req.user.userId) {
                return res.status(409).json({
                    error: { code: 'CONFLICT', message: 'Idempotency key is already in use by another account' }
                });
            }
            return res.json({ message: 'Deposit completed successfully', idempotent: true });
        }

        const updatedAccount = await prisma.$transaction(async (tx) => {
            const owned = await tx.account.findFirst({
                where: { id: accountId, userId: req.user.userId }
            });
            if (!owned) throw new Error('ACCOUNT_NOT_FOUND');

            const account = await tx.account.update({
                where: { id: accountId },
                data: { balance: { increment: amount } }
            });

            await tx.transaction.create({
                data: {
                    amount,
                    type: 'DEPOSIT',
                    receiverId: accountId,
                    idempotencyKey
                }
            });

            return account;
        });

        res.json({ message: 'Deposit successful', balance: updatedAccount.balance });
    } catch (err) {
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
            return res.status(409).json({
                error: { code: 'CONFLICT', message: 'A transaction with this idempotency key already exists' }
            });
        }
        if (err.message === 'ACCOUNT_NOT_FOUND') {
            return res.status(404).json({ error: { code: 'ACCOUNT_NOT_FOUND', message: 'Account not found' } });
        }
        console.error('Deposit failed:', err);
        res.status(500).json({ error: { code: 'DEPOSIT_FAILED', message: 'Unable to complete deposit' } });
    }
};

exports.transfer = async (req, res) => {
    const { senderAccountId, receiverAccountNum } = req.body;
    const amount = parseAmount(req.body?.amount);
    const idempotencyKey = req.header('idempotency-key');

    if (!senderAccountId || !receiverAccountNum || !amount) {
        return validation(res, 'A valid sender, receiver, and amount are required');
    }
    if (!idempotencyKey || idempotencyKey.length > 128) {
        return validation(res, 'A valid idempotency-key header is required');
    }

    try {
        const existing = await prisma.transaction.findUnique({
            where: { idempotencyKey },
            include: { sender: true }
        });
        if (existing) {
            if (!existing.sender || existing.sender.userId !== req.user.userId) {
                return res.status(409).json({
                    error: { code: 'CONFLICT', message: 'Idempotency key is already in use by another account' }
                });
            }
            return res.json({ message: 'Transfer completed successfully', idempotent: true });
        }

        await prisma.$transaction(async (tx) => {
            const receiver = await tx.account.findUnique({
                where: { accountNum: receiverAccountNum }
            });
            if (!receiver) throw new Error('RECEIVER_NOT_FOUND');
            if (receiver.id === senderAccountId) throw new Error('SAME_ACCOUNT');

            const senderUpdate = await tx.account.updateMany({
                where: {
                    id: senderAccountId,
                    userId: req.user.userId,
                    balance: { gte: amount }
                },
                data: { balance: { decrement: amount } }
            });
            if (senderUpdate.count === 0) {
                throw new Error('INSUFFICIENT_OR_UNAUTHORIZED');
            }

            await tx.account.update({
                where: { id: receiver.id },
                data: { balance: { increment: amount } }
            });

            await tx.transaction.create({
                data: {
                    amount,
                    type: 'TRANSFER',
                    senderId: senderAccountId,
                    receiverId: receiver.id,
                    idempotencyKey
                }
            });
        });

        res.json({ message: 'Transfer completed successfully' });
    } catch (err) {
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
            return res.status(409).json({
                error: { code: 'CONFLICT', message: 'A transaction with this idempotency key already exists' }
            });
        }
        if (err.message === 'RECEIVER_NOT_FOUND') {
            return res.status(404).json({ error: { code: 'RECEIVER_NOT_FOUND', message: 'Receiver account not found' } });
        }
        if (err.message === 'SAME_ACCOUNT') {
            return validation(res, 'Cannot transfer funds to the same account');
        }
        if (err.message === 'INSUFFICIENT_OR_UNAUTHORIZED') {
            return res.status(400).json({
                error: { code: 'INSUFFICIENT_FUNDS', message: 'Insufficient funds, account invalid, or unauthorized' }
            });
        }
        console.error('Transfer failed:', err);
        res.status(500).json({ error: { code: 'TRANSFER_FAILED', message: 'Unable to complete transfer' } });
    }
};
