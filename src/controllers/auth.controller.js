// Authentication Controller & CRUD Routes

const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const prisma = require('../db');

function normalizeEmail(email) {
    return typeof email === 'string' ? email.trim().toLowerCase() : '';
}

function validateCredentials(email, password) {
    if (typeof email !== 'string' || typeof password !== 'string') {
        return 'Email and password are required';
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizeEmail(email))) {
        return 'A valid email address is required';
    }
    if (password.length < 8 || password.length > 128) {
        return 'Password must be between 8 and 128 characters';
    }
    return null;
}

function createAccountNumber() {
    return crypto.randomInt(1000000000, 10000000000).toString();
}

exports.register = async (req, res) => {
    try {
        const email = normalizeEmail(req.body?.email);
        const password = req.body?.password;
        const validationError = validateCredentials(email, password);
        if (validationError) {
            return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: validationError } });
        }

        const existing = await prisma.user.findUnique({ where: { email } });
        if (existing) return res.status(400).json({ message: 'User already exists' });

        const hashedPassword = await bcrypt.hash(password, 12);

        let user;
        for (let attempt = 0; attempt < 5; attempt += 1) {
            try {
                user = await prisma.user.create({
                    data: {
                        email,
                        password: hashedPassword,
                        accounts: {
                            create: { accountNum: createAccountNumber() }
                        }
                    },
                    include: { accounts: true }
                });
                break;
            } catch (err) {
                if (err.code !== 'P2002' || attempt === 4) throw err;
            }
        }

        res.status(201).json({ message: 'User registered successfully', userId: user.id });
    } catch (err) {
        console.error('User registration failed:', err);
        res.status(500).json({ error: { code: 'REGISTRATION_FAILED', message: 'Unable to register user' } });
    }
};

exports.login = async (req, res) => {
    try {
        const email = normalizeEmail(req.body?.email);
        const password = req.body?.password;
        const validationError = validateCredentials(email, password);
        if (validationError) {
            return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid credentials' } });
        }

        const user = await prisma.user.findUnique({ where: { email } });
        if (!user) return res.status(400).json({ message: 'Invalid credentials' });

        const isMatch = await bcrypt.compare(password, user.password);
        if (!isMatch) return res.status(400).json({ message: 'Invalid credentials' });

        const token = jwt.sign({ userId: user.id, email: user.email }, process.env.JWT_SECRET, { expiresIn: '1h' });
        res.json({ token });
    } catch (err) {
        console.error('User login failed:', err);
        res.status(500).json({ error: { code: 'LOGIN_FAILED', message: 'Unable to process login' } });
    }
};