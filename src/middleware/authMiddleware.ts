import {NextFunction, Request, Response} from 'express';
import {authService} from '../services/AuthService';

const PUBLIC_PATHS = new Set(['/register', '/login', '/logout']);

function isApiPath(reqPath: string): boolean {
    return reqPath === '/items' || reqPath === '/item' || reqPath.startsWith('/item/');
}

export async function authMiddleware(req: Request, res: Response, next: NextFunction) {
    if (PUBLIC_PATHS.has(req.path)) {
        return next();
    }

    const cookieUid = req.cookies?.uid;
    const authenticatedUser = await authService.isAuthenticated(cookieUid);

    if (authenticatedUser) {
        res.locals.user = authenticatedUser;
        if (req.path === '/') {
            return res.redirect('/events');
        }
        return next();
    }

    if (isApiPath(req.path)) {
        return res.status(401).json({error: 'Authentication required'});
    }

    return res.render('login-page');
}
