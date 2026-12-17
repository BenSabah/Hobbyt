import {CookieOptions, Request, Response} from 'express';
import {authService} from '../services/AuthService';

function getSessionCookieOptions(req: Request): CookieOptions {
    return {
        maxAge: 3.6e+6,
        httpOnly: true,
        sameSite: 'lax',
        secure: req.secure,
    };
}

export class AuthController {
    async register(req: Request, res: Response) {
        const {username, password} = req.body ?? {};
        const result = await authService.register(username, password);

        if (result === 'created') {
            res.status(201).json({message: 'Registration successful'});
        } else if (result === 'duplicate') {
            res.status(409).json({error: 'Username already exists'});
        } else {
            res.status(400).json({error: 'Username and password are required'});
        }
    }

    async login(req: Request, res: Response) {
        const {username, password} = req.body ?? {};
        const sessionToken = await authService.login(username, password);

        if (sessionToken) {
            res.cookie('uid', sessionToken, getSessionCookieOptions(req));
            res.status(200).json({message: 'Login successful'});
        } else {
            res.status(401).json({error: 'Invalid username or password'});
        }
    }

    async logout(req: Request, res: Response) {
        await authService.logout(req.cookies?.uid);
        res.clearCookie('uid', getSessionCookieOptions(req));
        res.status(200).json({message: 'Logged out'});
    }
}

export const authController = new AuthController();
